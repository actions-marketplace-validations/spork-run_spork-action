# Spork Web & Media Tools Action

Run any of Spork's 8 web and media APIs directly inside GitHub Actions—zero dependencies, Node 24, native `fetch`, automatic secret masking, and zero-retention binary streaming.

Supported tools (`tool` input):
- `screenshot` — Website screenshots (desktop, mobile, OG, full-page, banner/ad blocking)
- `pdf` — HTML string, local `.html` file, or public URL → Chromium PDF
- `markdown` — JS-rendered webpage or PDF/DOCX/XLSX → clean Markdown
- `extract` — Structured JSON Schema extraction from live webpages
- `bg-remove` — BiRefNet background removal (URL or local `input-file`)
- `image` — Resize, convert (AVIF/WebP/PNG/JPEG), watermark, AI 2x upscale (URL or local `input-file`)
- `transcribe` — Zero-retention Whisper Large v3 Turbo transcription & SRT/VTT (URL or local `input-file`)
- `image-generate` — FLUX.2 image generation (`klein-4b`, `klein-9b`, `dev`)

## Examples

### Optimize a local product photo to WebP

```yaml
- uses: spork-run/spork-action@v1
  with:
    tool: image
    api-key: ${{ secrets.SPORK_API_KEY }}
    input-file: assets/hero.png
    payload: '{"format":"webp","width":1200,"quality":82}'
    output-path: dist/hero.webp
```

### Convert a docs page to Markdown (keyless sandbox)

```yaml
- id: md
  uses: spork-run/spork-action@v1
  with:
    tool: markdown
    sandbox: true
    payload: '{"url":"https://example.com","only_main_content":true}'
    output-path: docs/example.md
```

### Remove background from a local PNG

```yaml
- uses: spork-run/spork-action@v1
  with:
    tool: bg-remove
    api-key: ${{ secrets.SPORK_API_KEY }}
    input-file: assets/product.jpg
    payload: '{"crop":true,"format":"png"}'
    output-path: dist/product-cutout.png
```

## Dedicated Actions

Looking for typed inputs dedicated to a single task?
- [`spork-run/screenshot-action`](https://github.com/spork-run/screenshot-action) — Website screenshots in CI
- [`spork-run/html-to-pdf-action`](https://github.com/spork-run/html-to-pdf-action) — HTML / URL to PDF in CI

## Links

- Website & Docs: https://spork.run
- Get 1,000 Free Trial Credits: https://spork.run/signup
- All 7 SDKs & CLI: https://spork.run/sdk

## License

MIT
