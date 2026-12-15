#!/usr/bin/env node
/**
 * look — open a page in headless Chromium, save a screenshot, and report what
 * went wrong while it loaded, so the agent can check UI work by eye instead of
 * guessing. The agent reads the PNG with its read tool; pi attaches it to the
 * conversation as an image.
 *
 *   look <url|file> [--out shot.png] [--mobile] [--width 1280] [--height 800]
 *        [--full] [--selector css] [--click css]... [--wait ms] [--timeout ms]
 *
 * A bare path or file:// URL opens a local HTML file. Prints a short report and
 * exits 1 only when the page could not be loaded at all.
 */
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const usage = `usage: look <url|file> [--out shot.png] [--mobile] [--width N] [--height N]
            [--full] [--selector css] [--click css]... [--wait ms] [--timeout ms]`;

const argv = process.argv.slice(2);
if (!argv.length || argv.includes("-h") || argv.includes("--help")) {
  console.log(usage);
  process.exit(argv.length ? 0 : 2);
}

const opts = { width: 1280, height: 800, full: false, wait: 500, timeout: 30000, clicks: [] };
let target;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const next = () => {
    if (i + 1 >= argv.length) { console.error(`${a} needs a value\n${usage}`); process.exit(2); }
    return argv[++i];
  };
  if (a === "--out") opts.out = next();
  else if (a === "--width") opts.width = Number(next());
  else if (a === "--height") opts.height = Number(next());
  else if (a === "--mobile") { opts.width = 390; opts.height = 844; opts.mobile = true; }
  else if (a === "--full") opts.full = true;
  else if (a === "--selector") opts.selector = next();
  else if (a === "--click") opts.clicks.push(next());
  else if (a === "--wait") opts.wait = Number(next());
  else if (a === "--timeout") opts.timeout = Number(next());
  else if (a.startsWith("--")) { console.error(`unknown option ${a}\n${usage}`); process.exit(2); }
  else target = a;
}
if (!target) { console.error(usage); process.exit(2); }

// A bare path is a local file; anything with a scheme is used as is.
const url = /^[a-z][a-z0-9+.-]*:/i.test(target)
  ? target
  : existsSync(target) ? pathToFileURL(resolve(target)).href : `http://${target}`;
const out = resolve(opts.out ?? `/tmp/look-${Date.now()}.png`);

const consoleMsgs = [];
const pageErrors = [];
const failed = [];

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  // The container runs as root, where Chromium's sandbox cannot start.
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
let code = 0;
try {
  const context = await browser.newContext({
    viewport: { width: opts.width, height: opts.height },
    isMobile: !!opts.mobile,
    hasTouch: !!opts.mobile,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") consoleMsgs.push(`${m.type()}: ${m.text()}`);
  });
  // Some errors (syntax errors in inline handlers) come with an empty stack.
  page.on("pageerror", (e) => pageErrors.push((e.stack || `${e.name}: ${e.message}`).split("\n").slice(0, 3).join(" | ")));
  page.on("requestfailed", (r) => failed.push(`${r.failure()?.errorText ?? "failed"} ${r.url()}`));
  page.on("response", (r) => { if (r.status() >= 400) failed.push(`HTTP ${r.status()} ${r.url()}`); });

  let status = "n/a";
  try {
    const res = await page.goto(url, { waitUntil: "load", timeout: opts.timeout });
    status = res ? String(res.status()) : "n/a";
    // Let client-side rendering and late network settle, without hanging on
    // pages that poll or hold a socket open.
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
  } catch (e) {
    console.log(`LOAD FAILED: ${url}\n  ${String(e.message).split("\n")[0]}`);
    console.log("  Is the dev server running, and listening on localhost or 0.0.0.0?");
    code = 1;
  }

  if (code === 0) {
    for (const sel of opts.clicks) {
      try { await page.click(sel, { timeout: 5000 }); await page.waitForTimeout(300); }
      catch (e) { pageErrors.push(`click ${sel} failed: ${String(e.message).split("\n")[0]}`); }
    }
    if (opts.wait > 0) await page.waitForTimeout(opts.wait);

    if (opts.selector) {
      await page.locator(opts.selector).first().screenshot({ path: out, timeout: 5000 });
    } else {
      await page.screenshot({ path: out, fullPage: opts.full });
    }

    const title = await page.title();
    const { scrollWidth, scrollHeight } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
    }));
    console.log(`url:        ${page.url()}`);
    console.log(`status:     ${status}`);
    console.log(`title:      ${title || "(none)"}`);
    console.log(`viewport:   ${opts.width}x${opts.height}${opts.mobile ? " (mobile)" : ""}, page ${scrollWidth}x${scrollHeight}`);
    if (scrollWidth > opts.width) console.log(`            horizontal overflow: page is ${scrollWidth - opts.width}px wider than the viewport`);
    console.log(`screenshot: ${out}`);
  }
  const section = (name, items) => {
    console.log(`${name}: ${items.length ? "" : "none"}`);
    for (const it of items.slice(0, 20)) console.log(`  - ${it.slice(0, 300)}`);
    if (items.length > 20) console.log(`  ... ${items.length - 20} more`);
  };
  section("page errors", pageErrors);
  section("console errors/warnings", consoleMsgs);
  section("failed requests", [...new Set(failed)]);
  if (code === 0) console.log(`\nNow read ${out} with the read tool to see the page.`);
} finally {
  await browser.close();
}
process.exit(code);
