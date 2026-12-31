#!/usr/bin/env node
/**
 * Browser smoke test for the curviz web page.
 *
 * It does four things:
 *
 * 1. generates the demo export into `$TMPDIR/curviz-demo` unless it is already there;
 * 2. starts `uv run curviz <dir> --no-open --port 0` and reads the URL it prints. The token
 *    lives in the URL hash, so the page is opened exactly as printed; a dropped token shows up
 *    as a 403 from `/api`, which fails this test;
 * 3. for both themes (light and dark, driven through `colorScheme`) and both viewports
 *    (1440x900 and 1024x768) loads the page once per combination, then walks the tab bar:
 *    it reads every `role="tab"` button, clicks each in turn, waits for that tab's panel
 *    (and, where the tab has one, hovers the first chart so the tooltip is in the shot) and
 *    saves a full-page screenshot to `$TMPDIR/curviz-smoke/<tab-id>-<theme>-<viewport>.png`
 *    (and `<tab-id>-drilled-<theme>-<viewport>.png` for the drilled breakdown view, plus
 *    `export-<tab-id>-<theme>[-light]-<viewport>.png` for each PNG download), retaking the
 *    tab shot once if the tooltip goes away before the capture. Walking the rendered bar
 *    instead of importing the TS registry means the script needs no TypeScript loader and
 *    still covers exactly the tabs the page offers;
 * 4. fails on a console error, a page error, a `securitypolicyviolation` event, a click
 *    that does not select its tab, a missing panel or chart, a missing tooltip, a card button
 *    that something covers, or an `/api` response with a status of 400 or more.
 *
 * Playwright is installed for this machine, not for this repo: do not add it to package.json.
 *
 *     NODE_PATH="$HOME/.local/lib/node_modules" node scripts/smoke.mjs
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = process.env.TMPDIR || os.tmpdir();
const DEMO_DIR = path.join(TMP, "curviz-demo");
const SHOT_DIR = path.join(TMP, "curviz-smoke");

const THEMES = ["light", "dark"];
const VIEWPORTS = [
  { width: 1440, height: 900, name: "1440x900" },
  { width: 1024, height: 768, name: "1024x768" },
];

const DEMO_TIMEOUT_MS = 300_000;
const SERVER_TIMEOUT_MS = 300_000;
const LOAD_TIMEOUT_MS = 180_000;
const CHART_TIMEOUT_MS = 60_000;
const TOOLTIP_TIMEOUT_MS = 5_000;
const BUTTON_TIMEOUT_MS = 5_000;
const TAB_TIMEOUT_MS = 30_000;

function loadPlaywright() {
  try {
    return require("playwright");
  } catch (error) {
    throw new Error(
      "playwright is not resolvable. It is installed for this machine, not for this repo; run:\n" +
        '  NODE_PATH="$HOME/.local/lib/node_modules" node scripts/smoke.mjs\n' +
        `(${error.message})`,
    );
  }
}

/** The generator writes all 13 periods; one parquet file and one manifest mean it is usable. */
function hasDemoData(directory) {
  const data = path.join(directory, "data");
  const metadata = path.join(directory, "metadata");
  if (!existsSync(data) || !existsSync(metadata)) return false;
  const hasParquet = readdirSync(metadata).some((period) => {
    const folder = path.join(data, period);
    return existsSync(folder) && readdirSync(folder).some((file) => file.endsWith(".parquet"));
  });
  const hasManifest = readdirSync(metadata).some((period) => {
    const folder = path.join(metadata, period);
    return existsSync(folder) && readdirSync(folder).some((file) => file.endsWith("Manifest.json"));
  });
  return hasParquet && hasManifest;
}

function generateDemoData() {
  if (hasDemoData(DEMO_DIR)) {
    console.log(`smoke: reusing demo data in ${DEMO_DIR}`);
    return Promise.resolve();
  }
  console.log(`smoke: generating demo data in ${DEMO_DIR} (this takes a few seconds)`);
  rmSync(DEMO_DIR, { recursive: true, force: true });
  return new Promise((resolve, reject) => {
    const child = spawn("uv", ["run", "python", "scripts/make_demo_data.py", DEMO_DIR], {
      cwd: ROOT,
      stdio: ["ignore", "inherit", "inherit"],
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`the demo data generator did not finish within ${DEMO_TIMEOUT_MS / 1000}s`));
    }, DEMO_TIMEOUT_MS);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`could not run the demo data generator: ${error.message}`));
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`the demo data generator failed (${signal ?? `exit ${code}`})`));
    });
  });
}

/**
 * Start `curviz` and resolve with the URL it prints and a `stop` that also takes down the
 * Python process. `uv` may keep the interpreter in its own process group, so signal the group.
 */
function startServer() {
  const child = spawn("uv", ["run", "curviz", DEMO_DIR, "--no-open", "--port", "0"], {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const stop = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  };

  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      stop();
      reject(new Error(`curviz did not print a URL within ${SERVER_TIMEOUT_MS / 1000}s`));
    }, SERVER_TIMEOUT_MS);

    const fail = (message) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop();
      const tail = stderr.trim().split("\n").slice(-20).join("\n");
      reject(new Error(tail ? `${message}\n${tail}` : message));
    };

    child.on("error", (error) => fail(`could not run curviz: ${error.message}`));

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (settled) return;
      const match = stdout.match(/curviz is at (\S+)/);
      if (!match) return;
      settled = true;
      clearTimeout(timer);
      resolve({ url: match[1], stop });
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    child.on("exit", (code, signal) => {
      if (settled) return;
      fail(`curviz exited before printing a URL (${signal ?? `exit ${code}`})`);
    });
  });
}

/**
 * The tabs the page offers, in bar order, as `{id, label}`. The id is the button's
 * `tab-<id>` DOM id (the panel is `tabpanel-<id>`), so the screenshot names match the
 * registry entry without importing it.
 */
async function readTabs(page) {
  const buttons = page.locator('[role="tab"]');
  await buttons.first().waitFor({ state: "visible", timeout: TAB_TIMEOUT_MS });
  const count = await buttons.count();
  const tabs = [];
  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index);
    const raw = (await button.getAttribute("id")) ?? "";
    const label = (await button.innerText()).trim();
    tabs.push({ id: raw.replace(/^tab-/, "") || label.toLowerCase(), label });
  }
  return tabs;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Put the card menu's light-background checkbox item in the wanted state. The item is a
 * `role="menuitemcheckbox"` button that keeps the menu open; its aria-checked updates on
 * the next render, so click, then poll.
 */
async function tickOption(option, wanted) {
  const checked = async () => (await option.getAttribute("aria-checked")) === "true";
  if ((await checked()) === wanted) return;
  await option.click();
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if ((await checked()) === wanted) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `the Light background menu item did not become ${wanted ? "checked" : "unchecked"}`,
  );
}

/**
 * Open the "⋯" menu of the first chart card on the tab (when there is one), click its
 * "Download PNG" item and check the download is a PNG; keep it as
 * `export-<tab>-<theme>[-light]-<viewport>.png`. In dark mode the "Light background for
 * images" item is ticked for a second download, so both renderings are on disk.
 */
async function checkPngExport(page, panel, tab, theme, viewport) {
  const triggers = panel.getByRole("button", { name: /^Export / });
  const triggerCount = await triggers.count();
  let trigger = null;
  for (let index = 0; index < triggerCount; index += 1) {
    const candidate = triggers.nth(index);
    await candidate.click();
    const menu = page.getByRole("menu");
    await menu.waitFor({ state: "visible", timeout: TAB_TIMEOUT_MS });
    if ((await menu.getByRole("menuitem", { name: "Download PNG" }).count()) > 0) {
      trigger = candidate;
      break;
    }
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden", timeout: TAB_TIMEOUT_MS });
  }
  if (!trigger) return;

  const menu = page.getByRole("menu");
  const option = menu.getByRole("menuitemcheckbox", {
    name: "Light background for images",
  });
  const hasOption = (await option.count()) > 0;
  const variants = [{ suffix: "", light: false }];
  if (hasOption) variants.push({ suffix: "-light", light: true });

  for (const [index, variant] of variants.entries()) {
    if (index > 0) {
      await trigger.click();
      await menu.waitFor({ state: "visible", timeout: TAB_TIMEOUT_MS });
    }
    if (hasOption) await tickOption(option, variant.light);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: TAB_TIMEOUT_MS }),
      menu.getByRole("menuitem", { name: "Download PNG" }).click(),
    ]);
    await menu.waitFor({ state: "hidden", timeout: TAB_TIMEOUT_MS });
    const file = path.join(
      SHOT_DIR,
      `export-${tab.id}-${theme}${variant.suffix}-${viewport.name}.png`,
    );
    await download.saveAs(file);
    const bytes = readFileSync(file);
    if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
      throw new Error(`${download.suggestedFilename()} is not a PNG`);
    }
    if (!/^curviz-[a-z0-9-]+-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.png$/.test(download.suggestedFilename())) {
      throw new Error(`unexpected PNG name ${download.suggestedFilename()}`);
    }
  }
}

/** The header's Export menu opens with its two items and Escape closes it again (chunk 4.3). */
async function checkExportMenu(page) {
  const trigger = page.getByRole("button", { name: "Export", exact: true });
  await trigger.click();
  const items = await page.getByRole("menuitem").allTextContents();
  if (items.length !== 2 || !/Print/.test(items[0]) || !/CSV/.test(items[1])) {
    throw new Error(`the Export menu has unexpected items: ${JSON.stringify(items)}`);
  }
  await page.keyboard.press("Escape");
  if ((await page.getByRole("menuitem").count()) !== 0) {
    throw new Error("Escape did not close the Export menu");
  }
}

/**
 * The ways out of a menu and of a popover, on the header's Export menu and date range: Escape
 * returns focus to the button, a press outside only closes, and the arrow keys move and wrap.
 */
async function checkOverlayKeys(page) {
  const expect = async (what, locator, wanted) => {
    const has = await locator.evaluate((node) => node === document.activeElement);
    if (!has) throw new Error(`${what}: focus is not on ${wanted}`);
  };
  const overlays = [
    {
      name: "Export menu",
      trigger: page.getByRole("button", { name: "Export", exact: true }),
      overlay: page.getByRole("menu"),
      last: page.getByRole("menuitem").last(),
    },
    {
      name: "date range",
      trigger: page.locator(".date-range-button"),
      overlay: page.getByRole("dialog", { name: "Date range" }),
      last: page.getByRole("dialog", { name: "Date range" }).getByRole("radio").last(),
    },
  ];
  for (const { name, trigger, overlay, last } of overlays) {
    await trigger.click();
    await overlay.waitFor({ state: "visible", timeout: TAB_TIMEOUT_MS });
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowUp");
    await expect(`${name}: Up from the first item`, last, "the last item");
    await page.keyboard.press("Escape");
    await overlay.waitFor({ state: "hidden", timeout: TAB_TIMEOUT_MS });
    await expect(`${name}: Escape`, trigger, "its button");

    await trigger.click();
    await overlay.waitFor({ state: "visible", timeout: TAB_TIMEOUT_MS });
    await page.mouse.click(4, 4); // the empty corner of the header
    await overlay.waitFor({ state: "hidden", timeout: TAB_TIMEOUT_MS });
  }
}

/**
 * Breakdown: click a tile near the chart's top-left corner (a child of the biggest top-level
 * tile), check the breadcrumb grew a step, keep a screenshot of the drilled view as
 * `<tab-id>-drilled-<theme>-<viewport>.png`, then return through the root crumb.
 */
async function drillBreakdown(page, panel, tab, theme, viewport) {
  const crumbs = panel.locator(".breadcrumb-item");
  const before = await crumbs.count();
  const chart = panel.locator(".chart").first();
  const box = await chart.boundingBox();
  if (!box) throw new Error("the breakdown chart has no bounding box");
  await page.mouse.click(box.x + 60, box.y + 60);
  await page.waitForFunction(
    (count) => document.querySelectorAll(".breadcrumb-item").length > count,
    before,
    { timeout: TAB_TIMEOUT_MS },
  );
  await page.waitForTimeout(300);
  await page
    .locator(".status", { hasText: "Updating" })
    .waitFor({ state: "hidden", timeout: LOAD_TIMEOUT_MS });
  await chart.locator("canvas").first().waitFor({ state: "visible", timeout: CHART_TIMEOUT_MS });
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.waitForTimeout(1500);
  await page.screenshot({
    path: path.join(SHOT_DIR, `${tab.id}-drilled-${theme}-${viewport.name}.png`),
    fullPage: true,
  });
  await panel.locator(".breadcrumb-link").first().click();
  await page.waitForFunction(
    (count) => document.querySelectorAll(".breadcrumb-item").length === count,
    before,
    { timeout: TAB_TIMEOUT_MS },
  );
}

/** Every "⋯" and "Table" button of the tab's cards can be reached with the mouse. */
async function checkCardButtons(page, panel) {
  const buttons = await panel.locator(".card-actions button:enabled").all();
  for (const button of buttons) {
    try {
      // A trial click does every check of a real one, also that nothing covers the button.
      await button.click({ trial: true, timeout: BUTTON_TIMEOUT_MS });
    } catch (error) {
      const title = await button.evaluate(
        (node) => node.closest(".card")?.querySelector("h2")?.textContent,
      );
      const label = (await button.getAttribute("aria-label")) ?? (await button.textContent());
      throw new Error(`"${label}" of the card "${title}" cannot be clicked: ${error.message}`);
    }
  }
}

/** Click one tab, wait for its panel, hover the first chart if it has one, screenshot it. */
async function shootTab(page, tab, theme, viewport) {
  const active = page.locator('[role="tab"][aria-selected="true"]');
  if ((await active.getAttribute("id")) !== `tab-${tab.id}`) {
    await page.getByRole("tab", { name: tab.label, exact: true }).click();
  }

  const panel = page.locator(`#tabpanel-${tab.id}`);
  await panel.waitFor({ state: "visible", timeout: TAB_TIMEOUT_MS });

  // Exactly one panel is rendered: the tab bar must not leave the old tab's content behind.
  const panels = await page.locator('[role="tabpanel"]').count();
  if (panels !== 1) throw new Error(`${panels} panels are rendered, expected 1`);

  if ((await active.getAttribute("id")) !== `tab-${tab.id}`) {
    throw new Error(`clicking ${tab.label} did not select it`);
  }

  // A tab whose cards fetch after mounting has no chart yet; let its queries answer first.
  // The header's "Updating…" shows while any /api/query is in flight; give it a moment to
  // appear (queries start in an effect after the tab mounts), then wait for it to clear.
  await page.waitForTimeout(300);
  await page
    .locator(".status", { hasText: "Updating" })
    .waitFor({ state: "hidden", timeout: LOAD_TIMEOUT_MS });
  // On a busy machine a tab can still be waiting here; a screenshot of "Loading…" proves nothing.
  await panel
    .getByText("Loading…")
    .first()
    .waitFor({ state: "hidden", timeout: LOAD_TIMEOUT_MS });

  const tooltip = page.locator(".curviz-tooltip").first();
  let hoverPoint = null;
  const chart = panel.locator(".chart").first();
  if ((await chart.count()) > 0) {
    await chart.locator("canvas").first().waitFor({ state: "visible", timeout: CHART_TIMEOUT_MS });
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    if (!box) throw new Error(`the first chart of ${tab.label} has no bounding box`);
    // The treemap's centre can fall in a gap between tiles; its top-left corner is a tile.
    hoverPoint =
      tab.id === "breakdown"
        ? { x: box.x + 60, y: box.y + 60 }
        : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(hoverPoint.x, hoverPoint.y);
    await tooltip.waitFor({ state: "visible", timeout: TOOLTIP_TIMEOUT_MS });
  }

  const file = path.join(SHOT_DIR, `${tab.id}-${theme}-${viewport.name}.png`);
  await page.screenshot({ path: file, fullPage: true });

  // A late resize (tab mount, font load) can hide the tooltip between the wait and the
  // capture. The assert above already covers correctness, so this retake is only for the
  // artifact: hover once more and shoot again, but never fail the run over it.
  if (hoverPoint && !(await tooltip.isVisible())) {
    await page.mouse.move(hoverPoint.x, hoverPoint.y);
    const back = await tooltip
      .waitFor({ state: "visible", timeout: TOOLTIP_TIMEOUT_MS })
      .then(() => true)
      .catch(() => false);
    if (back) await page.screenshot({ path: file, fullPage: true });
  }
  await checkCardButtons(page, panel);
  await checkPngExport(page, panel, tab, theme, viewport);
  if (tab.id === "breakdown") await drillBreakdown(page, panel, tab, theme, viewport);
  return file;
}

/** Load the page in one theme and viewport, walk the tab bar and screenshot every tab. */
async function runTheme(browser, url, theme, viewport) {
  const problems = [];
  const shots = [];
  let where = `?/${theme}/${viewport.name}`;

  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    colorScheme: theme,
  });
  const page = await context.newPage();

  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const source = message.location()?.url ?? "";
    // The page has no favicon and Chromium asks for one; that 404 is not a page error.
    if (source.includes("favicon") || message.text().includes("favicon")) return;
    problems.push(`[${where}] console error: ${message.text()}${source ? ` (${source})` : ""}`);
  });
  page.on("pageerror", (error) => problems.push(`[${where}] page error: ${error.message}`));
  page.on("response", (response) => {
    let target;
    try {
      target = new URL(response.url());
    } catch {
      return;
    }
    if (!target.pathname.startsWith("/api/")) return;
    if (response.status() < 400) return;
    problems.push(
      `[${where}] /api ${response.status()}: ${target.pathname}${target.search}`,
    );
  });

  // Record CSP violations in the page: the console message alone does not say which directive.
  await page.addInitScript(() => {
    window.__curvizCspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      const directive = event.effectiveDirective || event.violatedDirective;
      const sample = event.sample ? ` sample: ${event.sample}` : "";
      window.__curvizCspViolations.push(
        `${directive} blocked ${event.blockedURI || "(inline)"}${sample}`,
      );
    });
  });

  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: LOAD_TIMEOUT_MS });

    const appliedTheme = await page.evaluate(
      () => document.documentElement.dataset.theme ?? "(none)",
    );
    if (appliedTheme !== theme) {
      problems.push(`[${where}] theme: asked for ${theme}, the page applied ${appliedTheme}`);
    }

    const tabs = await readTabs(page);
    if (tabs.length === 0) throw new Error("the tab bar is empty");

    for (const tab of tabs) {
      where = `${tab.id}/${theme}/${viewport.name}`;
      try {
        shots.push(await shootTab(page, tab, theme, viewport));
        console.log(`smoke: ${where} ok`);
      } catch (error) {
        problems.push(`[${where}] ${error.message}`);
        console.log(`smoke: ${where} failed`);
      }
    }

    where = `export-menu/${theme}/${viewport.name}`;
    try {
      await checkExportMenu(page);
      await checkOverlayKeys(page);
    } catch (error) {
      problems.push(`[${where}] ${error.message}`);
    }
  } catch (error) {
    problems.push(`[${where}] ${error.message}`);
  } finally {
    const violations = await page
      .evaluate(() => window.__curvizCspViolations ?? [])
      .catch(() => []);
    for (const violation of violations) problems.push(`[${where}] CSP violation: ${violation}`);
    await context.close().catch(() => {});
  }

  return { problems, shots };
}

async function main() {
  const { chromium } = loadPlaywright();

  rmSync(SHOT_DIR, { recursive: true, force: true });
  mkdirSync(SHOT_DIR, { recursive: true });

  await generateDemoData();
  const server = await startServer();

  const problems = [];
  const shots = [];
  let browser = null;
  try {
    browser = await chromium.launch();
    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        const result = await runTheme(browser, server.url, theme, viewport);
        problems.push(...result.problems);
        shots.push(...result.shots);
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.stop();
  }

  console.log("");
  console.log(`smoke: ${shots.length} screenshot(s) in ${SHOT_DIR}`);
  for (const shot of shots) console.log(`  ${shot}`);

  if (problems.length > 0) {
    console.error("");
    console.error(`smoke: ${problems.length} problem(s)`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }

  console.log("");
  console.log("smoke: ok");
  process.exit(0);
}

main().catch((error) => {
  console.error(`smoke: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
