import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const base = process.env.MORROW_E2E_URL || "http://127.0.0.1:5188";
const browser = await chromium.launch({ headless: true });
const errors = [];
const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
page.on("pageerror", error => errors.push(error.message));
page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });

try {
  await page.goto(base, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.getByRole("button", { name: /create an account/i }).click();
  const username = "qa" + Date.now().toString(36);
  await page.getByLabel("Name").fill(username);
  await page.getByLabel("Password").fill("morrow-qa-password");
  await page.getByRole("button", { name: /create account/i }).click();
  await page.locator(".app-shell").waitFor({ state: "visible", timeout: 20000 });
  console.log("PASS registration and authenticated app boot");

  await page.getByRole("button", { name: "You", exact: true }).click();
  await page.locator(".settings-page").waitFor({ state: "visible" });
  const dimensions = await page.locator(".settings-page").evaluate(el => ({ client: el.clientHeight, content: el.scrollHeight }));
  assert.ok(dimensions.content > dimensions.client, "settings must have an independently scrollable content region");
  await page.locator(".settings-page").evaluate(el => { el.scrollTop = el.scrollHeight; });
  assert.ok(await page.locator(".settings-page").evaluate(el => el.scrollTop) > 0, "settings scroll position must advance");
  await page.locator(".settings-page").evaluate(el => { el.scrollTop = 0; });
  console.log("PASS settings page scrolls independently");

  for (const theme of ["prism", "meadow", "midnight"]) {
    await page.locator(`[data-theme-choice="${theme}"]`).last().click();
    await page.waitForFunction((id) => document.documentElement.dataset.theme === id && [...document.querySelectorAll(`[data-theme-choice="${id}"]`)].some(node => node.getAttribute("aria-pressed") === "true"), theme);
    await page.waitForTimeout(250);
    assert.equal(await page.locator("html").getAttribute("data-theme"), theme, `theme ${theme} should apply`);
    await page.screenshot({ path: `test-results/settings-${theme}.png`, fullPage: false });
    assert.equal(await page.evaluate(() => localStorage.getItem("morrow-theme")), theme, `theme ${theme} should persist`);
    console.log("PASS theme " + theme);
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".app-shell").waitFor({ state: "visible", timeout: 20000 });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "midnight");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "midnight");
  await page.getByRole("button", { name: "You", exact: true }).click();
  await page.locator(".settings-page").waitFor({ state: "visible" });
  console.log("PASS theme persists after reload");

  const bubbleStyles = await page.evaluate(() => {
    const panel = document.createElement("section");
    panel.className = "conversation-panel conversation-panel--sage";
    panel.innerHTML = '<div class="message-row message-row--me"><div class="message-bubble">sender</div></div><div class="message-row message-row--them"><div class="message-bubble">receiver</div></div>';
    document.body.append(panel);
    const values = [...panel.querySelectorAll(".message-bubble")].map(node => {
      const style = getComputedStyle(node);
      return style.backgroundImage + "|" + style.backgroundColor + "|" + style.color;
    });
    panel.remove();
    return values;
  });
  assert.notEqual(bubbleStyles[0], bubbleStyles[1], "sender and receiver bubbles must have distinct visual treatments");
  console.log("PASS sender and receiver bubble colors are distinct");

  await fs.mkdir("test-results", { recursive: true });
  for (const width of [320, 360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForTimeout(100);
    const size = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    assert.ok(size.document <= size.viewport && size.body <= size.viewport, `horizontal overflow at ${width}px: ${JSON.stringify(size)}`);
    if ([320, 390, 1280].includes(width)) await page.screenshot({ path: `test-results/settings-${width}.png`, fullPage: false });
    console.log(`PASS responsive width ${width}px`);
  }

  await page.getByRole("button", { name: "Chats" }).click();
  await page.locator(".inbox-panel").waitFor({ state: "visible" });
  console.log("PASS primary navigation");
  assert.deepEqual(errors, [], "browser errors: " + errors.join(" | "));
  console.log("PASS no browser runtime or console errors");
} finally {
  await browser.close();
}
