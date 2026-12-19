// End-to-end tests: loads the real extension into real Chromium and drives
// local test pages with real keystrokes.
//
//   cd tests && npm i playwright && npx playwright install chromium && node run_tests.js
//
// Env: HEADED=1 to watch it run.
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

const EXT = path.resolve(process.env.EXT_DIR || path.join(__dirname, "..", "extension"));
const PAGES = path.join(__dirname, "pages");
const results = [];

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const file = path.join(PAGES, path.basename(req.url.split("?")[0]) || "standard.html");
      if (!fs.existsSync(file)) { res.writeHead(404); return res.end("nope"); }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(fs.readFileSync(file));
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const focusedId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);
const val = (page, sel) => page.$eval(sel, (e) => e.value);

async function typeZip(page, sel, zip) {
  await page.click(sel);
  await page.keyboard.type(zip, { delay: 15 });
  await sleep(250); // background lookup round-trip
}

async function main() {
  const srv = await startServer();
  const base = "http://127.0.0.1:" + srv.address().port;
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "skipzip-"));
  const ctx = await chromium.launchPersistentContext(userDir, {
    channel: "chromium",
    headless: !process.env.HEADED,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  const extId = new URL(sw.url()).host;
  const setSettings = (obj) => sw.evaluate((o) => chrome.storage.local.set(o), obj);
  const reset = async () => {
    await setSettings({ enabled: true, jump: true, autofill: true, toast: true, disabledSites: [] });
    await sleep(100);
  };
  const open = async (name) => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => results.push({ name: "PAGE ERROR on " + name, ok: false, detail: String(e) }));
    await page.goto(`${base}/${name}`);
    await sleep(300); // content script settings load
    return page;
  };

  async function test(name, fn) {
    await reset();
    try { await fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, detail: e.message.split("\n")[0] }); }
  }
  const eq = (a, b, what) => { if (a !== b) throw new Error(`${what}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

  // ------------------------------------------------------------------ JUMP
  await test("Tab from Street with Apt next: normal Tab lands on Apt", async () => {
    const p = await open("standard.html");
    await p.click("#street"); await p.keyboard.type("123 Main St");
    await p.keyboard.press("Tab");
    eq(await focusedId(p), "apt", "focus"); await p.close();
  });
  await test("Tab from Apt (even empty) jumps over City/State to ZIP", async () => {
    const p = await open("standard.html");
    await p.click("#street"); await p.keyboard.type("123 Main St");
    await p.keyboard.press("Tab"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "zip", "focus"); await p.close();
  });
  await test("Tab from Street with no Apt jumps straight to ZIP (legacy ids/labels)", async () => {
    const p = await open("nolabels.html");
    await p.click("#addr1"); await p.keyboard.type("500 Elm");
    await p.keyboard.press("Tab");
    eq(await focusedId(p), "txtZip", "focus"); await p.close();
  });
  await test("Empty Street field: Tab behaves normally (no jump)", async () => {
    const p = await open("nolabels.html");
    await p.click("#addr1"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "txtCity", "focus"); await p.close();
  });
  await test("Empty Apt after EMPTY street: no jump", async () => {
    const p = await open("standard.html");
    await p.click("#apt"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "city", "focus"); await p.close();
  });
  await test("Shift+Tab is never hijacked", async () => {
    const p = await open("nolabels.html");
    await p.click("#addr1"); await p.keyboard.type("x");
    await p.click("#txtZip"); await p.keyboard.press("Shift+Tab");
    eq(await focusedId(p), "ddlState", "focus"); await p.close();
  });
  await test("Apt page: street -> Tab lands on Apt, Apt -> Tab jumps to ZIP", async () => {
    const p = await open("apt.html");
    await p.click("#street"); await p.keyboard.type("9 Oak Ave");
    await p.keyboard.press("Tab"); eq(await focusedId(p), "apt", "first tab");
    await p.keyboard.press("Tab"); eq(await focusedId(p), "zip", "second tab"); await p.close();
  });
  await test("Pages with no street field are left alone", async () => {
    const p = await open("noform.html");
    await p.click("#search"); await p.keyboard.type("hello"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "zipOnly", "focus"); await p.close();
  });

  // --------------------------------------------------------------- AUTOFILL
  await test("ZIP 76102 fills City, State (select), Country (select)", async () => {
    const p = await open("standard.html");
    await typeZip(p, "#zip", "76102");
    eq(await val(p, "#city"), "Fort Worth", "city");
    eq(await val(p, "#state"), "TX", "state");
    eq(await val(p, "#country"), "US", "country"); await p.close();
  });
  await test("West Virginia ZIP picks WV, not Virginia", async () => {
    const p = await open("standard.html");
    await typeZip(p, "#zip", "25301");
    eq(await val(p, "#state"), "WV", "state"); eq(await val(p, "#city"), "Charleston", "city"); await p.close();
  });
  await test("Virginia ZIP picks VA even though West Virginia is listed first", async () => {
    const p = await open("standard.html");
    await typeZip(p, "#zip", "22030");
    eq(await val(p, "#state"), "VA", "state"); eq(await val(p, "#city"), "Fairfax", "city"); await p.close();
  });
  await test("Legacy page: 'Texas (TX)' option and 'United States of America'", async () => {
    const p = await open("nolabels.html");
    await typeZip(p, "#txtZip", "76102");
    eq(await val(p, "#txtCity"), "Fort Worth", "city");
    eq(await val(p, "#ddlState"), "Texas (TX)", "state");
    eq(await val(p, "#ddlCountry"), "United States of America", "country"); await p.close();
  });
  await test("Oregon (OR) matched exactly", async () => {
    const p = await open("nolabels.html");
    await typeZip(p, "#txtZip", "97201");
    eq(await val(p, "#ddlState"), "Oregon (OR)", "state"); await p.close();
  });
  await test("Military ZIP 09001 -> APO / AE", async () => {
    const p = await open("standard.html");
    await typeZip(p, "#zip", "09001");
    eq(await val(p, "#city"), "APO", "city"); eq(await val(p, "#state"), "AE", "state"); await p.close();
  });
  await test("ZIP+4 (76102-1234) works", async () => {
    const p = await open("standard.html");
    await typeZip(p, "#zip", "76102-1234");
    eq(await val(p, "#city"), "Fort Worth", "city"); await p.close();
  });
  await test("Unknown ZIP 00000 and partial ZIP 7610 fill nothing", async () => {
    const p = await open("standard.html");
    await typeZip(p, "#zip", "00000"); eq(await val(p, "#city"), "", "city 00000");
    await p.fill("#zip", ""); await typeZip(p, "#zip", "7610"); eq(await val(p, "#city"), "", "city 7610");
    await p.close();
  });
  await test("Never overwrites what the user already has", async () => {
    const p = await open("prefilled.html");
    await typeZip(p, "#zip", "76102");
    eq(await val(p, "#city"), "Dallas", "city"); eq(await val(p, "#state"), "NY", "state"); await p.close();
  });
  await test("Changing ZIP re-fills values WE filled, but not ones the user typed", async () => {
    const p = await open("standard.html");
    await typeZip(p, "#zip", "76102");
    await p.fill("#zip", ""); await typeZip(p, "#zip", "10001");
    eq(await val(p, "#city"), "New York", "city refilled"); eq(await val(p, "#state"), "NY", "state refilled");
    await p.fill("#city", "My Own Town"); await p.fill("#zip", ""); await typeZip(p, "#zip", "60601");
    eq(await val(p, "#city"), "My Own Town", "user-typed city kept"); await p.close();
  });
  await test("React-style controlled inputs accept the fill (state really commits)", async () => {
    const p = await open("react_like.html");
    await typeZip(p, "#zip", "76102");
    const committed = JSON.parse(await p.$eval("#committed", (e) => e.textContent || "{}"));
    eq(committed.city, "Fort Worth", "committed city"); eq(committed.state, "TX", "committed state"); await p.close();
  });
  await test("Custom combobox State is left alone, City still filled", async () => {
    const p = await open("custom_dropdown.html");
    await typeZip(p, "#zip", "76102");
    eq(await val(p, "#city"), "Fort Worth", "city"); eq(await val(p, "#state"), "", "state untouched"); await p.close();
  });
  await test("Works inside an iframe", async () => {
    const p = await open("framed.html");
    const f = p.frameLocator("#fr");
    await f.locator("#zip").click(); await p.keyboard.type("76102", { delay: 15 }); await sleep(300);
    eq(await f.locator("#city").inputValue(), "Fort Worth", "city"); await p.close();
  });
  await test("A lone 'ZIP for delivery' box (no City/State) is ignored safely", async () => {
    const p = await open("noform.html");
    await typeZip(p, "#zipOnly", "76102"); eq(await val(p, "#zipOnly"), "76102", "unchanged"); await p.close();
  });

  // ----------------------------------------------------------------- SAFETY
  await test("Payment page: card/password/email untouched; billing address works", async () => {
    const p = await open("payment.html");
    await p.click("#card"); await p.keyboard.type("4242424242424242"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "pw", "card Tab is normal");
    await p.fill("#email", "a@b.co");
    await p.click("#street"); await p.keyboard.type("1 Main"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "zip", "billing jump");
    await p.keyboard.type("76102", { delay: 15 }); await sleep(250);
    eq(await val(p, "#city"), "Fort Worth", "billing city");
    eq(await val(p, "#card"), "4242424242424242", "card"); eq(await val(p, "#email"), "a@b.co", "email"); eq(await val(p, "#pw"), "", "password");
    await p.close();
  });

  // --------------------------------------------------------------- SETTINGS
  await test("Master OFF: no jump, no fill", async () => {
    await setSettings({ enabled: false }); await sleep(150);
    const p = await open("nolabels.html");
    await p.click("#addr1"); await p.keyboard.type("x"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "txtCity", "no jump");
    await typeZip(p, "#txtZip", "76102"); eq(await val(p, "#txtCity"), "", "no fill"); await p.close();
  });
  await test("Live toggle: turning ON again works without reloading the page", async () => {
    await setSettings({ enabled: false });
    const p = await open("nolabels.html");
    await setSettings({ enabled: true }); await sleep(200);
    await p.click("#addr1"); await p.keyboard.type("x"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "txtZip", "jump after re-enable"); await p.close();
  });
  await test("Jump off, autofill on", async () => {
    await setSettings({ jump: false }); await sleep(150);
    const p = await open("nolabels.html");
    await p.click("#addr1"); await p.keyboard.type("x"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "txtCity", "no jump");
    await typeZip(p, "#txtZip", "76102"); eq(await val(p, "#txtCity"), "Fort Worth", "fills"); await p.close();
  });
  await test("Autofill off, jump on", async () => {
    await setSettings({ autofill: false }); await sleep(150);
    const p = await open("nolabels.html");
    await p.click("#addr1"); await p.keyboard.type("x"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "txtZip", "jumps");
    await p.keyboard.type("76102", { delay: 15 }); await sleep(250); eq(await val(p, "#txtCity"), "", "no fill"); await p.close();
  });
  await test("Per-site disable (127.0.0.1) stops everything", async () => {
    await setSettings({ disabledSites: ["127.0.0.1"] }); await sleep(150);
    const p = await open("nolabels.html");
    await p.click("#addr1"); await p.keyboard.type("x"); await p.keyboard.press("Tab");
    eq(await focusedId(p), "txtCity", "no jump");
    await typeZip(p, "#txtZip", "76102"); eq(await val(p, "#txtCity"), "", "no fill"); await p.close();
  });
  await test("Per-site disable of a different site does not affect this one", async () => {
    await setSettings({ disabledSites: ["example.com"] }); await sleep(150);
    const p = await open("nolabels.html");
    await typeZip(p, "#txtZip", "76102"); eq(await val(p, "#txtCity"), "Fort Worth", "fills"); await p.close();
  });

  // ------------------------------------------------------- POPUP + BADGE
  await test("Popup toggle writes storage and sets the OFF badge", async () => {
    const pop = await ctx.newPage();
    await pop.goto(`chrome-extension://${extId}/popup.html`);
    await pop.waitForFunction(() => document.getElementById("status").textContent !== "Loading\u2026");
    eq(await pop.textContent("#status"), "On", "initial status");
    await pop.locator("label.switch").click(); await sleep(250);
    eq(await sw.evaluate(async () => (await chrome.storage.local.get("enabled")).enabled), false, "stored");
    eq(await sw.evaluate(() => chrome.action.getBadgeText({})), "OFF", "badge");
    eq(await pop.textContent("#status"), "Off everywhere", "status text");
    await pop.locator("label.switch").click(); await sleep(250);
    eq(await sw.evaluate(() => chrome.action.getBadgeText({})), "", "badge cleared"); await pop.close();
  });
  await test("Popup sub-options persist", async () => {
    const pop = await ctx.newPage();
    await pop.goto(`chrome-extension://${extId}/popup.html`);
    await pop.waitForFunction(() => document.getElementById("status").textContent !== "Loading\u2026");
    await pop.locator("label.row", { hasText: "Auto-fill from ZIP" }).click(); await sleep(200);
    eq(await sw.evaluate(async () => (await chrome.storage.local.get("autofill")).autofill), false, "autofill stored"); await pop.close();
  });

  // screenshots for a human sanity check
  await reset();
  const shot = await ctx.newPage();
  await shot.setViewportSize({ width: 360, height: 330 });
  await shot.goto(`chrome-extension://${extId}/popup.html`); await sleep(400);
  await shot.screenshot({ path: path.join(__dirname, "popup.png"), deviceScaleFactor: 2 });
  await shot.close();

  await ctx.close(); srv.close();

  let failed = 0;
  for (const r of results) {
    console.log((r.ok ? "PASS " : "FAIL ") + r.name + (r.ok ? "" : "\n       -> " + r.detail));
    if (!r.ok) failed++;
  }
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
