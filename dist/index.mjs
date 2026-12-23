import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_TOOLS = new Set([
  'screenshot',
  'pdf',
  'markdown',
  'extract',
  'bg-remove',
  'image',
  'transcribe',
  'image-generate',
]);
const BINARY_TOOLS = new Set(['screenshot', 'pdf', 'bg-remove', 'image', 'image-generate']);
const MULTIPART_FIELD = {
  'bg-remove': 'image_file',
  image: 'image_file',
  transcribe: 'file',
};

export function getInput(name, env = process.env) {
  const key = `INPUT_${name.replace(/ /g, '_').toUpperCase()}`;
  return (env[key] ?? '').trim();
}

export function getBool(name, fallback, env = process.env) {
  const raw = getInput(name, env).toLowerCase();
  if (!raw) return fallback;
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  throw new Error(`Invalid boolean input "${name}": "${raw}" (expected "true" or "false").`);
}

export function maskSecret(value, write = (s) => process.stdout.write(s)) {
  if (!value) return;
  write(`::add-mask::${value}\n`);
}

export function setOutput(name, value, env = process.env) {
  const outFile = env.GITHUB_OUTPUT;
  const str = String(value ?? '');
  if (!outFile) return;
  const delim = `spork_eof_${Math.random().toString(36).slice(2, 10)}`;
  fs.appendFileSync(outFile, `${name}<<${delim}\n${str}\n${delim}\n`, 'utf8');
}

export function appendSummary(markdown, env = process.env) {
  const summaryFile = env.GITHUB_STEP_SUMMARY;
  if (!summaryFile) return;
  fs.appendFileSync(summaryFile, `${markdown}\n`, 'utf8');
}

export async function run(env = process.env, fetchImpl = globalThis.fetch) {
  const tool = getInput('tool', env).toLowerCase();
  if (!ALLOWED_TOOLS.has(tool)) {
    throw new Error(`Invalid tool "${tool}". Expected one of: ${Array.from(ALLOWED_TOOLS).join(', ')}.`);
  }

  const sandbox = getBool('sandbox', false, env);
  if (sandbox && tool === 'extract') {
    throw new Error('Tool "extract" requires an authenticated Spork account (not available in /v1/try sandbox).');
  }

  const apiKey = getInput('api-key', env) || (env.SPORK_API_KEY ?? '').trim();
  if (apiKey) maskSecret(apiKey);
  if (!apiKey && !sandbox) {
    throw new Error(
      'Missing Spork API key. Pass `api-key: ${{ secrets.SPORK_API_KEY }}` (or set SPORK_API_KEY), or explicitly set `sandbox: true` for the keyless /v1/try sandbox.'
    );
  }

  const baseUrl = (getInput('base-url', env) || 'https://api.spork.run').replace(/\/+$/, '');
  const payloadRaw = getInput('payload', env) || '{}';
  let payload;
  try {
    payload = JSON.parse(payloadRaw);
  } catch (e) {
    throw new Error(`Invalid JSON in "payload": ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Input "payload" must be a JSON object.');
  }

  const inputFile = getInput('input-file', env);
  const outputPath = getInput('output-path', env);
  const store = sandbox ? true : getBool('store', false, env);
  const idempotencyKey = getInput('idempotency-key', env);

  const isBinaryTool = BINARY_TOOLS.has(tool);
  const wantBinary = !sandbox && isBinaryTool && Boolean(outputPath) && !store;

  const endpoint = sandbox ? `${baseUrl}/v1/try/${tool}` : `${baseUrl}/v1/${tool}`;
  const headers = {
    'User-Agent': 'spork-action/1.0.0',
  };
  if (!sandbox) headers.Authorization = `Bearer ${apiKey}`;
  if (idempotencyKey && !sandbox) headers['Idempotency-Key'] = idempotencyKey;

  let body;
  if (inputFile && tool === 'pdf') {
    payload.html = fs.readFileSync(path.resolve(inputFile), 'utf8');
  }

  if (inputFile && MULTIPART_FIELD[tool]) {
    if (sandbox && tool === 'transcribe') {
      throw new Error('Sandbox transcribe only accepts JSON audio_url/audio_b64; pass api-key for multipart uploads.');
    }
    const form = new FormData();
    const resolved = path.resolve(inputFile);
    const fileBytes = fs.readFileSync(resolved);
    form.append(MULTIPART_FIELD[tool], new Blob([fileBytes]), path.basename(resolved));
    if (!sandbox) {
      if (wantBinary) {
        form.append('store', 'false');
        form.append('response', 'binary');
      } else if (isBinaryTool && payload.store === undefined) {
        form.append('store', String(store));
      }
    }
    for (const [k, v] of Object.entries(payload)) {
      if (v === undefined || v === null) continue;
      form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
    body = form;
  } else {
    if (!sandbox && wantBinary) {
      payload.store = false;
      payload.response = 'binary';
    } else if (!sandbox && isBinaryTool && payload.store === undefined) {
      payload.store = store;
    }
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(payload);
  }

  const started = Date.now();
  const res = await fetchImpl(endpoint, { method: 'POST', headers, body });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Spork ${tool} failed (${res.status}): ${errText.slice(0, 500)}`);
  }

  const contentType = res.headers.get('content-type') ?? '';
  let signedUrl = '';
  let jsonOut = '';
  let markdownOut = '';
  let creditsUsed = res.headers.get('x-spork-credits-charged') ?? '';
  let jobId = res.headers.get('x-spork-job-id') ?? '';
  let latencyMs = String(Date.now() - started);
  let bytesLen = 0;

  if (wantBinary || (!contentType.includes('application/json') && !contentType.includes('text/'))) {
    const buf = new Uint8Array(await res.arrayBuffer());
    bytesLen = buf.byteLength;
    if (outputPath) {
      const resolvedOut = path.resolve(outputPath);
      fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
      fs.writeFileSync(resolvedOut, buf);
    }
  } else if (contentType.includes('application/json')) {
    const data = await res.json();
    jsonOut = JSON.stringify(data);
    signedUrl = data.url ?? '';
    markdownOut = data.markdown ?? '';
    creditsUsed = String(data.credits_used ?? creditsUsed);
    jobId = String(data.job_id ?? jobId);
    latencyMs = String(data.latency_ms ?? latencyMs);
    bytesLen = Buffer.byteLength(jsonOut, 'utf8');

    if (outputPath) {
      const resolvedOut = path.resolve(outputPath);
      fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
      if (isBinaryTool && signedUrl) {
        const dl = await fetchImpl(signedUrl);
        if (!dl.ok) throw new Error(`Failed to download output from signed URL (${dl.status}).`);
        const buf = new Uint8Array(await dl.arrayBuffer());
        fs.writeFileSync(resolvedOut, buf);
        bytesLen = buf.byteLength;
      } else if (tool === 'markdown' && markdownOut) {
        fs.writeFileSync(resolvedOut, markdownOut, 'utf8');
        bytesLen = Buffer.byteLength(markdownOut, 'utf8');
      } else {
        fs.writeFileSync(resolvedOut, JSON.stringify(data, null, 2), 'utf8');
      }
    }
  } else {
    const text = await res.text();
    bytesLen = Buffer.byteLength(text, 'utf8');
    if (outputPath) {
      const resolvedOut = path.resolve(outputPath);
      fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
      fs.writeFileSync(resolvedOut, text, 'utf8');
    }
  }

  setOutput('path', outputPath, env);
  setOutput('url', signedUrl, env);
  setOutput('json', jsonOut, env);
  setOutput('markdown', markdownOut, env);
  setOutput('bytes', bytesLen, env);
  setOutput('credits-used', creditsUsed, env);
  setOutput('latency-ms', latencyMs, env);
  setOutput('job-id', jobId, env);

  const kb = (bytesLen / 1024).toFixed(1);
  appendSummary(
    [
      `### Spork Action (\`${tool}\`)`,
      '',
      '| Field | Value |',
      '| :--- | :--- |',
      `| Tool | \`${tool}\` (${sandbox ? 'sandbox' : 'authenticated'}) |`,
      ...(outputPath ? [`| Saved to | \`${outputPath}\` (${kb} KB) |`] : [`| Output size | ${kb} KB |`]),
      `| Credits / Latency | ${creditsUsed || '—'} cr · ${latencyMs} ms |`,
      ...(signedUrl ? [`| Signed URL | [Download output](${signedUrl}) |`] : []),
    ].join('\n'),
    env
  );

  return { path: outputPath, url: signedUrl, bytes: bytesLen, creditsUsed, latencyMs, jobId };
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isDirect) {
  run().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    process.stdout.write(`::error::${msg.replace(/\r?\n/g, '%0A')}\n`);
    process.exitCode = 1;
  });
}
