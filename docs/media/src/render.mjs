// Regenerates every README graphic in docs/media/.
// See README.md in this folder. Usage: node render.mjs [screens] [stills] [gifs | approval-flow | event-wake]
import { createRequire } from "node:module";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Playwright is installed ad hoc in the current directory, never in the repo.
const { chromium } = createRequire(join(process.cwd(), "/"))("playwright");

const SRC = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(SRC, "..");
const REPO = resolve(SRC, "../../..");
const PORT = Number(process.env.DEMO_PORT ?? 18791);
const tasks = process.argv.slice(2).length ? process.argv.slice(2) : ["screens", "stills", "gifs"];
const TMP = mkdtempSync(join(process.env.SCRATCH_DIR ?? tmpdir(), "sah-media-"));

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
);

async function openPage(file, { width, height, scale = 2, query = "" }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(join(SRC, file)).href + query);
  const fontsOk = await page.evaluate(() => window.__ready ?? true);
  if (!fontsOk) throw new Error(`${file}: Instrument Sans did not load (check network access to Google Fonts)`);
  return { ctx, page };
}

function report(file) {
  const p = join(OUT, file);
  console.log(`${file.padEnd(32)} ${(statSync(p).size / 1024).toFixed(0).padStart(6)} KB`);
}

// ---------------------------------------------------------------- screens
async function screens() {
  // 1. Fictional media for the Files library.
  const mediaDir = join(TMP, "media");
  mkdirSync(mediaDir);
  {
    const { ctx, page } = await openPage("demo-media.html", { width: 800, height: 600, scale: 1, query: "?scene=x" });
    for (const scene of await page.evaluate(() => window.SCENES)) {
      await page.goto(pathToFileURL(join(SRC, "demo-media.html")).href + `?scene=${scene}`);
      await page.screenshot({ path: join(mediaDir, scene), type: scene.endsWith(".png") ? "png" : "jpeg", quality: scene.endsWith(".png") ? undefined : 82 });
    }
    await ctx.close();
  }

  // 2. Our own demo server: fresh DATA_DIR, fake signal-cli, fictional data only.
  const server = spawn(join(REPO, "node_modules/.bin/tsx"), [join(SRC, "demo-server.ts")], {
    cwd: REPO,
    env: { ...process.env, DEMO_DATA_DIR: join(TMP, "data"), DEMO_MEDIA_DIR: mediaDir, DEMO_PORT: String(PORT), TZ: "America/New_York" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  const base = `http://127.0.0.1:${PORT}`;
  try {
    for (let i = 0; ; i++) {
      try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
      if (i > 60) throw new Error("demo server did not start");
      await new Promise((r) => setTimeout(r, 250));
    }

    async function shoot(file, { theme, width = 1280, height = 800, prepare }) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: theme, timezoneId: "America/New_York" });
      await ctx.addInitScript((t) => {
        try { localStorage.setItem("sah_star_prompt", "dismissed"); localStorage.setItem("sah_theme", t); } catch {}
      }, theme);
      const page = await ctx.newPage();
      await page.goto(`${base}/admin/login`);
      await page.fill('input[name="password"]', "demo-password");
      await Promise.all([page.waitForURL(/\/admin$/), page.press('input[name="password"]', "Enter")]);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      if (prepare) await prepare(page);
      await page.waitForTimeout(700);
      await page.screenshot({ path: join(OUT, file) });
      await ctx.close();
      report(file);
    }
    const tab = (name) => async (page) => {
      await page.locator(`[data-tab="${name}"]:visible`).first().click();
      await page.waitForLoadState("networkidle");
    };

    await shoot("screenshot-inbox-dark.png", { theme: "dark" });
    await shoot("screenshot-inbox-light.png", { theme: "light" });
    await shoot("screenshot-chats-dark.png", { theme: "dark", prepare: tab("chats") });
    await shoot("screenshot-files-dark.png", {
      theme: "dark",
      prepare: async (page) => {
        await page.locator("#inbox-panel-files, [data-inbox-panel]").first().waitFor({ state: "attached" });
        await page.locator('button:has-text("Files"):visible').first().click();
        await page.waitForLoadState("networkidle");
      },
    });
    await shoot("screenshot-mobile-dark.png", { theme: "dark", width: 390, height: 844, prepare: tab("chats") });
  } finally {
    server.kill("SIGTERM");
  }
}

// ---------------------------------------------------------------- stills
async function still(file, out, opts) {
  const { ctx, page } = await openPage(file, opts);
  await page.screenshot({ path: join(OUT, out), omitBackground: !!opts.transparent });
  await ctx.close();
  report(out);
}

async function stills() {
  await still("hero.html", "hero-dark.png", { width: 800, height: 400, query: "?theme=dark", transparent: true });
  await still("hero.html", "hero-light.png", { width: 800, height: 400, query: "?theme=light", transparent: true });
  await still("privacy-gate.html", "privacy-gate.png", { width: 800, height: 450, query: "?theme=dark" });
  await still("social-card.html", "social-card.png", { width: 1280, height: 640, scale: 1, query: "?theme=dark" });
  await still("screens-showcase.html", "screens-showcase.png", { width: 800, height: 470, query: "?theme=dark" });
}

// ---------------------------------------------------------------- gifs
// Each animation page exposes window.DURATION (s) and window.setT(t) to draw the frame at time t.
async function gif(file, out, { width, height, fps, poster, colors = 192 }) {
  const { ctx, page } = await openPage(file, { width, height, scale: 1, query: "?theme=dark" });
  const dur = await page.evaluate(() => window.DURATION);
  const dir = join(TMP, out.replace(/\W/g, "_"));
  mkdirSync(dir);
  const n = Math.round(dur * fps);
  for (let i = 0; i < n; i++) {
    await page.evaluate((t) => window.setT(t), i / fps);
    await page.screenshot({ path: join(dir, `f${String(i).padStart(4, "0")}.png`) });
  }
  if (poster) {
    await page.evaluate(() => window.setT(window.POSTER_T));
    await page.screenshot({ path: join(OUT, poster) });
    report(poster);
  }
  await ctx.close();
  const pal = join(dir, "palette.png");
  const input = ["-y", "-v", "error", "-framerate", String(fps), "-i", join(dir, "f%04d.png")];
  execFileSync("ffmpeg", [...input, "-vf", `palettegen=max_colors=${colors}:stats_mode=diff`, pal]);
  execFileSync("ffmpeg", [...input, "-i", pal, "-lavfi", "paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle", "-loop", "0", join(OUT, out)]);
  report(out);
}

async function gifs(only) {
  if (!only || only === "approval-flow") await gif("approval-flow.html", "approval-flow.gif", { width: 1200, height: 675, fps: 15, poster: "approval-flow-poster.png" });
  if (!only || only === "event-wake") await gif("event-wake.html", "event-wake.gif", { width: 960, height: 540, fps: 15 });
}

try {
  if (tasks.includes("screens")) await screens();
  if (tasks.includes("stills")) await stills();
  if (tasks.includes("gifs")) await gifs();
  for (const name of ["approval-flow", "event-wake"]) if (tasks.includes(name)) await gifs(name);
} finally {
  await browser.close();
  rmSync(TMP, { recursive: true, force: true });
}
