import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../dist/index.mjs';

test('spork-action supports multipart local file upload for bg-remove', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spork-act-'));
  const inFile = path.join(dir, 'product.png');
  const outFile = path.join(dir, 'cutout.png');
  fs.writeFileSync(inFile, new Uint8Array([1, 2, 3, 4]));

  let captured;
  const mockFetch = async (url, init) => {
    captured = { url, isFormData: init.body instanceof FormData, auth: init.headers.Authorization };
    return new Response(new Uint8Array([9, 8, 7]), {
      status: 200,
      headers: { 'content-type': 'image/png', 'x-spork-credits-charged': '1' },
    });
  };

  const res = await run(
    {
      INPUT_TOOL: 'bg-remove',
      'INPUT_API-KEY': 'spork_live_test',
      'INPUT_INPUT-FILE': inFile,
      INPUT_PAYLOAD: '{"crop":true}',
      'INPUT_OUTPUT-PATH': outFile,
    },
    mockFetch
  );

  assert.equal(captured.url, 'https://api.spork.run/v1/bg-remove');
  assert.equal(captured.isFormData, true);
  assert.equal(captured.auth, 'Bearer spork_live_test');
  assert.equal(res.bytes, 3);
  assert.deepEqual(Array.from(fs.readFileSync(outFile)), [9, 8, 7]);
});

test('spork-action writes markdown text output in sandbox mode', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spork-md-'));
  const outFile = path.join(dir, 'page.md');
  const mockFetch = async (url) => {
    assert.equal(url, 'https://api.spork.run/v1/try/markdown');
    return new Response(
      JSON.stringify({ markdown: '# Example Domain\n\nHello', credits_used: 1, latency_ms: 310, job_id: 'try_md1' }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };
  const res = await run(
    {
      INPUT_TOOL: 'markdown',
      INPUT_SANDBOX: 'true',
      INPUT_PAYLOAD: '{"url":"https://example.com"}',
      'INPUT_OUTPUT-PATH': outFile,
    },
    mockFetch
  );
  assert.equal(fs.readFileSync(outFile, 'utf8'), '# Example Domain\n\nHello');
  assert.equal(res.jobId, 'try_md1');
});
