# README graphics sources

Everything in `docs/media/` is generated from the files in this folder:

| Source | Output |
| --- | --- |
| `demo-server.ts` + `demo-media.html` | `screenshot-*.png` (real admin UI, fictional seeded data) |
| `hero.html` | `hero-dark.png`, `hero-light.png` (800×400 @2x, transparent corners) |
| `privacy-gate.html` | `privacy-gate.png` |
| `social-card.html` | `social-card.png` (1280×640) |
| `screens-showcase.html` | `screens-showcase.png` |
| `approval-flow.html` | `approval-flow.gif`, `approval-flow-poster.png` |
| `event-wake.html` | `event-wake.gif` |

`shared.css` / `shared.js` hold the brand tokens (copied from `src/admin/styles.ts`),
the logo mark, policy chips and the stylized phone. The approval card text in
`shared.js` mirrors `DraftService.postPreviewToApprovalsChat`; update both together.

## Regenerate

Needs Node 24, `ffmpeg`, the repo's dev dependencies (`npm ci`, for `tsx`) and network
access to Google Fonts. Playwright is installed ad hoc outside the repo:

```bash
cd "$(mktemp -d)"
npm init -y >/dev/null && npm i playwright && npx playwright install chromium
node /path/to/repo/docs/media/src/render.mjs            # everything
node /path/to/repo/docs/media/src/render.mjs stills     # or: screens | stills | gifs | approval-flow | event-wake
```

Set `CHROMIUM_PATH` to reuse an existing Chromium binary instead of `playwright install`.

`screens` starts `demo-server.ts` on port 18791 (`DEMO_PORT`) with a brand-new temporary
`DATA_DIR`, a fake `signal-cli` and fictional people and chats (+1 555 01xx numbers), takes
the screenshots and shuts it down. It never reads a real Hub's data. Run `screens` before
`stills`, since the hero and showcase embed the screenshots.

GIFs are rendered deterministically: each page exposes `setT(t)`, the script captures every
frame, then encodes with a two-pass `palettegen`/`paletteuse` (bayer dither).
