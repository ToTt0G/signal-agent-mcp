#!/usr/bin/env node
/**
 * Renders docs/media/agent-chat.gif and docs/media/agent-chat-poster.png from
 * docs/media/src/agent-chat.html.
 *
 * Not a project dependency. Run from a scratch directory that has `playwright`
 * installed, pointing at this script:
 *
 *   mkdir -p /tmp/gif && cd /tmp/gif && npm i playwright
 *   node /path/to/repo/docs/media/src/render-agent-chat.mjs
 *
 * Env: CHROMIUM_PATH (Chromium executable, defaults to Playwright's own; same as render.mjs), FPS (default 15),
 *      WIDTH (output width, default 1200), FRAMES_DIR (temp dir, removed afterwards).
 * Needs ffmpeg on PATH and network access for Google Fonts.
 */
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const require = createRequire(join(process.cwd(), "noop.js"));
const { chromium } = require("playwright");

const here = dirname(fileURLToPath(import.meta.url));
const media = resolve(here, "..");
const src = pathToFileURL(join(here, "agent-chat.html")).href + "?static";
const FPS = Number(process.env.FPS ?? 15);
const WIDTH = Number(process.env.WIDTH ?? 1200);
const POSTER_T = 15.6; // inside the final hold
const frames = process.env.FRAMES_DIR ?? mkdtempSync(join(tmpdir(), "agent-chat-"));

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 750 }, deviceScaleFactor: 1 });
  await page.goto(src, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const fontsOk = await page.evaluate(() =>
    document.fonts.check('16px "Instrument Sans"') && document.fonts.check('12px "JetBrains Mono"'));
  if (!fontsOk) throw new Error("Web fonts did not load; refusing to render with fallbacks");

  const duration = await page.evaluate(() => window.DURATION);
  const count = Math.round(duration * FPS);
  for (let i = 0; i < count; i++) {
    await page.evaluate((t) => window.renderAt(t), i / FPS);
    await page.screenshot({ path: join(frames, `f${String(i).padStart(4, "0")}.png`) });
  }
  await page.evaluate((t) => window.renderAt(t), POSTER_T);
  await page.screenshot({ path: join(media, "agent-chat-poster.png") });

  const scale = `scale=${WIDTH}:-1:flags=lanczos`;
  const palette = join(frames, "palette.png");
  const input = ["-y", "-framerate", String(FPS), "-i", join(frames, "f%04d.png")];
  execFileSync("ffmpeg", [...input, "-vf", `${scale},palettegen=max_colors=128:stats_mode=diff`, palette], { stdio: "ignore" });
  execFileSync("ffmpeg", [...input, "-i", palette, "-lavfi",
    `${scale}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
    "-loop", "0", join(media, "agent-chat.gif")], { stdio: "ignore" });

  for (const f of ["agent-chat.gif", "agent-chat-poster.png"]) {
    console.log(f, statSync(join(media, f)).size, "bytes");
  }
  console.log(`${count} frames @ ${FPS} fps = ${(count / FPS).toFixed(2)} s`);
} finally {
  await browser.close();
  if (!process.env.FRAMES_DIR) rmSync(frames, { recursive: true, force: true });
}
