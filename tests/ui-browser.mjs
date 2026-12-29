import assert from "node:assert/strict";
import http from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createMarketService, createServer } from "../server/server.mjs";
import { APP_VERSION } from "../pwa-release.js";

const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const appServer = createServer(await createMarketService());
let liveMarket = false;
const server = http.createServer((req, res) => {
  if (!liveMarket && new URL(req.url,"http://localhost").pathname === "/data/market.json") {
    const fetched_at = "2026-10-13T03:12:09.822Z";
    res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});
    res.end(JSON.stringify({schemaVersion:2,generatedAt:fetched_at,fx:{rate:7,fx_date:"2026-10-13",source:"test",fetched_at},symbols:{QQQI:{price:{price:100,price_date:"2026-10-12",source:"test",fetched_at},price_status:"valid",dividends:{data:[],source:"test",fetched_at},dividend_rate:{rate:.12,data_date:"2026-10-12",source:"test",kind:"distribution_rate"}}}}));
  } else appServer.emit("request",req,res);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const screenshots = process.env.UI_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const fresh = "2026-10-13T03:12:09.822Z";
// Receipt/chart assertions use a fixed public snapshot without live announcement inserts.
// The separate market case below verifies synchronization against the committed snapshot.
const fixture = {
  version: 1,
  migrations: { xqqi: true, chpy: true, tdaq: true, schd: true, gpiq: true, gpix: true },
  settings: { displayCurrency: "CNY", exchangeRate: 7, exchangeRateUpdatedAt: fresh, autoRefresh: true, lastMarketRefreshAt: fresh },
  assets: [{ id: "qqqi", ticker: "QQQI", name: "NEOS Nasdaq-100 High Income ETF", type: "ETF", frequency: "monthly", currentPrice: 100, priceDate: "2026-10-12", priceUpdatedAt: fresh, priceSource: "test", dividendUpdatedAt: fresh, manualDividendYieldPercent: 12, remoteDividends: [] }],
  transactions: [
    { id: "buy", assetId: "qqqi", type: "buy", date: "2026-01-02", shares: 100, price: 90 },
    { id: "sep", assetId: "qqqi", type: "dividend", status: "received", date: "2026-09-02", grossDividend: 25, netDividend: 25, shareCount: 100 },
    { id: "oct", assetId: "qqqi", type: "dividend", status: "received", date: "2026-10-02", grossDividend: 40, netDividend: 40, shareCount: 100 },
    { id: "due-a", assetId: "qqqi", type: "dividend", status: "announced", date: "2026-10-10", paymentDate: "2026-10-10", exDate: "2026-10-01", grossDividend: 100, taxAndFees: 25, netDividend: 75, perShare: 1, shareCount: 100 },
    { id: "due-b", assetId: "qqqi", type: "dividend", status: "announced", date: "2026-10-11", paymentDate: "2026-10-11", exDate: "2026-10-03", grossDividend: 70, taxAndFees: 20, netDividend: 50, perShare: .7, shareCount: 100 },
  ],
};
const cny = value => new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", maximumFractionDigits: 2 }).format(value);

async function contextFor(browser, data = fixture, { clock = "2026-10-13T03:30:00Z", online = true, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: "Asia/Shanghai", ...options });
  await context.addInitScript(({data, clock, online}) => {
    // The app deliberately migrates old autoRefresh=false settings to true.
    // Simulate network unavailability from the first app script, not that legacy flag.
    if (!online) Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => false });
    const NativeDate = Date;
    window.__uiClock = clock;
    window.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [window.__uiClock])); }
      static now() { return new NativeDate(window.__uiClock).getTime(); }
    };
    if (!sessionStorage.getItem("ui-fixture-seeded")) {
      localStorage.setItem("tangping-dividend.v1", JSON.stringify(data));
      sessionStorage.setItem("ui-fixture-seeded", "1");
    }
  }, { data, clock, online });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base);
  await page.waitForSelector(".chart-bars");
  // Finish startup synchronization before checking animated DOM nodes.
  if (online && data.settings.autoRefresh !== false) await page.waitForFunction(() => JSON.parse(localStorage.getItem("tangping-dividend.v1")).settings.lastMarketRefreshMessage.startsWith("1/1"));
  return { context, page, errors };
}

async function finishMotion(page) {
  await page.locator(".chart-card").evaluate(async element => {
    await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
}

// WebKit can report animation-name as none once the 240ms page-enter animation
// finishes. Sample it when the entering class is applied, not only afterward.
async function expectPageEnter(page, tab) {
  await page.evaluate(() => {
    window.__pageEnterSeen = false;
    const mark = () => {
      const el = document.querySelector(".tab-page.is-entering");
      if (!el) return;
      const style = getComputedStyle(el);
      const named = `${style.animationName} ${style.animation}`.includes("page-enter");
      const running = (el.getAnimations?.() || []).some((animation) => animation.animationName === "page-enter");
      if (named || running) window.__pageEnterSeen = true;
    };
    window.__pageEnterObserver?.disconnect();
    window.__pageEnterObserver = new MutationObserver(() => {
      mark();
      requestAnimationFrame(mark);
    });
    window.__pageEnterObserver.observe(document.querySelector("#app"), { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  });
  await page.locator(`[data-tab="${tab}"]`).click();
  await page.waitForFunction(() => window.__pageEnterSeen === true);
  assert.equal(await page.locator(`.tab-page.${tab}-page.is-entering`).count(), 1, tab);
}

async function checkSelection(page, month, amount) {
  await page.locator(`[data-chart-month="${month - 1}"]`).tap();
  await finishMotion(page);
  assert.equal(await page.locator('.bar-group[aria-pressed="true"]').count(), 1);
  assert.equal(await page.locator(".chart-tooltip strong").innerText(), cny(amount));
  assert.equal(await page.locator(".chart-tooltip").getAttribute("aria-hidden"), "false");
  assert.ok(await page.evaluate(() => {
    const tip = document.querySelector(".chart-tooltip").getBoundingClientRect();
    const card = document.querySelector(".chart-card").getBoundingClientRect();
    const heading = document.querySelector(".chart-head").getBoundingClientRect();
    return tip.left >= card.left + 3 && tip.right <= card.right - 3 && tip.top >= heading.bottom && tip.bottom < card.bottom;
  }), `${month}月 tooltip clipped or overlapping its heading`);
}

async function openEmptyInbox(page) {
  let navigations = 0;
  const navigation = frame => { if (frame === page.mainFrame()) navigations += 1; };
  page.on("framenavigated", navigation);
  await page.locator('[data-action="open-dividend-inbox"]').click();
  assert.equal(await page.locator(".pending-dividend").count(), 0);
  assert.match(await page.locator(".dividend-inbox").innerText(), /暂无待确认股息/);
  assert.match(await page.locator(".dividend-inbox").innerText(), /默认扣除 10%/);
  assert.equal(navigations, 0, "opening the dividend inbox must not reload the page");
  page.off("framenavigated", navigation);
}

async function runUi(browser, engine) {
  const { context, page, errors } = await contextFor(browser);
  try {
    assert.equal(await page.locator(".modal").count(), 0, "launch must not open an inbox");
    assert.equal(await page.locator(".bell-badge").count(), 0);
    assert.equal(await page.locator(".chart-tooltip").getAttribute("aria-hidden"), "true");
    assert.equal(await page.locator(".chart-tooltip").innerText(), "");
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : width === 375 ? 667 : 844 });
      await finishMotion(page);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${engine} overflow at ${width}px`);
      assert.ok(await page.evaluate(() => {
        const hero = document.querySelector(".income-hero").getBoundingClientRect();
        const milestone = document.querySelector(".freedom-card").getBoundingClientRect();
        return milestone.top - hero.bottom >= 9 && document.querySelectorAll(".income-facts > div").length === 3 && !document.querySelector(".home-yield-grid");
      }), `${engine} three-region compact spacing at ${width}px`);
      assert.ok(await page.locator(".chart-grid-lines i span").evaluateAll(elements => elements.every(element => element.scrollWidth <= element.clientWidth + 1)), `${engine} clipped chart axis at ${width}px`);
      await checkSelection(page, 1, 0);
      await checkSelection(page, 10, 1351);
      await checkSelection(page, 11, 630);
      await checkSelection(page, 12, 630);
      await page.locator(".chart-plot").click({ position: { x: 4, y: 8 } });
      await page.waitForFunction(() => !document.querySelector(".chart-tooltip").textContent);
      assert.equal(await page.locator('.bar-group[aria-pressed="true"]').count(), 0);
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await checkSelection(page, 10, 1351);
    if (screenshots) await page.screenshot({ path: `${screenshots}/${engine.toLowerCase()}-home-375.png`, fullPage: true });
    await page.emulateMedia({ colorScheme: "dark" });
    await finishMotion(page);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()), "#000000");
    if (screenshots) await page.screenshot({ path: `${screenshots}/${engine.toLowerCase()}-home-dark-375.png`, fullPage: true });
    await page.emulateMedia({ colorScheme: "light" });
    await openEmptyInbox(page);
    if (screenshots) await page.screenshot({ path: `${screenshots}/${engine.toLowerCase()}-inbox-375.png` });
    await page.locator('[aria-label="关闭待确认股息"]').click();
    await page.waitForFunction(() => document.querySelector('[data-count-key="received-income"]').textContent === "¥1,526.00");
    assert.equal(await page.locator('[data-count-key="year-received"]').innerText(), cny(1526));
    assert.equal(await page.locator('[data-count-key="monthly-income"]').innerText(), cny(630));
    assert.equal(await page.locator('[data-count-key="annual-forecast"]').innerText(), cny(7560));
    assert.equal(await page.locator('[data-count-key="chart-total"]').innerText(), cny(2786));
    await checkSelection(page, 10, 1351);
    await checkSelection(page, 11, 630);
    assert.ok(await page.locator('.bar-group[data-chart-month="9"] .bar.received').evaluate(el => el.clientHeight > 0));
    await page.reload();
    await page.waitForSelector(".chart-bars");
    assert.equal(await page.locator(".bell-badge").count(), 0);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("tangping-dividend.v1")));
    assert.equal(saved.transactions.find(tx => tx.id === "due-a").status, "received");
    assert.equal(saved.transactions.find(tx => tx.id === "due-a").netDividend, 90);
    assert.equal(saved.transactions.find(tx => tx.id === "due-a").taxAndFees, 10);
    assert.equal(saved.transactions.find(tx => tx.id === "due-b").status, "received");
    assert.equal(saved.transactions.find(tx => tx.id === "due-b").netDividend, 63);
    assert.equal(saved.transactions.find(tx => tx.id === "sep").netDividend, 25);
    assert.equal(saved.transactions.find(tx => tx.id === "oct").netDividend, 40);
    assert.equal(await page.locator(".chart-tooltip").getAttribute("aria-hidden"), "true");
    await page.locator('[data-chart-month="9"]').focus();
    await page.locator('[data-chart-month="9"]').press("Enter");
    assert.equal(await page.locator('.bar-group[aria-pressed="true"]').count(), 1);
    await page.locator('[data-chart-month="9"]').press("Escape");
    assert.equal(await page.locator('.bar-group[aria-pressed="true"]').count(), 0);
    for (const tab of ["portfolio", "calendar", "settings", "home"]) {
      await expectPageEnter(page, tab);
    }
    await page.evaluate(() => navigator.serviceWorker.ready);
    assert.ok(await page.evaluate(async version => (await caches.keys()).includes(`tangping-dividend-v${version}`), APP_VERSION));
    assert.deepEqual(errors, []);
    console.log(`PASS ${engine}: 320/375/390/430px, Oct/Nov/Dec selection and blank dismissal, spacing, dark mode, auto 10% receipts, empty inbox, all dashboard totals, reload persistence, tab motion and PWA cache`);
  } finally { await context.close(); }

  const reduced = await contextFor(browser, fixture, { reducedMotion: "reduce", viewport: { width: 320, height: 568 } });
  try {
    assert.equal(await reduced.page.locator(".bar-growth").first().evaluate(el => getComputedStyle(el).animationName), "none");
    assert.equal(await reduced.page.locator('[data-count-key="received-income"]').innerText(), cny(1526));
    assert.equal(await reduced.page.locator(".chart-tooltip").evaluate(el => getComputedStyle(el).transitionDuration), "0s");
    assert.deepEqual(reduced.errors, []);
    console.log(`PASS ${engine}: prefers-reduced-motion, immediate final amounts and no chart animation`);
  } finally { await reduced.context.close(); }

  const rolloverFixture = structuredClone(fixture);
  // Keep the October market fixture deliberately stale. Simulate an offline
  // resumed PWA, which must roll over the calendar independently of market/FX.
  const rollover = await contextFor(browser, rolloverFixture, { clock: "2026-12-31T15:59:59Z", online: false, viewport: { width: 320, height: 568 } });
  try {
    const { page } = rollover;
    const chart = page.locator(".chart-card");
    const annualReceived = page.locator('[data-count-key="year-received"]');
    const allReceived = page.locator('[data-count-key="received-income"]');
    const transactions = () => page.evaluate(() => JSON.parse(localStorage.getItem("tangping-dividend.v1")).transactions);
    assert.equal(await chart.getAttribute("data-chart-year"), "2026");
    const before = await annualReceived.getAttribute("data-count-value");
    const total = await allReceived.getAttribute("data-count-value");
    const ledger = await transactions();
    assert.equal(await page.evaluate(()=>navigator.onLine),false);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).settings.exchangeRate),7);
    assert.ok(Number(before) > 0);
    // Beijing midnight while the page is still open, with no new snapshot.
    await page.evaluate(() => {
      window.__uiClock = "2026-12-31T16:00:00Z";
      window.dispatchEvent(new Event("focus"));
    });
    await page.waitForFunction(() => document.querySelector(".chart-card").dataset.chartYear === "2027");
    assert.equal(await annualReceived.getAttribute("data-count-value"), "0");
    assert.equal(await allReceived.getAttribute("data-count-value"), total);
    const yearSelect = page.getByRole("combobox", { name: "切换股息统计年度" });
    assert.equal(await yearSelect.inputValue(), "2027");
    await yearSelect.selectOption("2026");
    assert.equal(await chart.getAttribute("data-chart-year"), "2026");
    assert.equal(await annualReceived.getAttribute("data-count-value"), before);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await yearSelect.selectOption("2027");
    assert.equal(await annualReceived.getAttribute("data-count-value"), "0");
    assert.deepEqual(await transactions(), ledger);
    const savedSettings = await page.evaluate(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).settings);
    assert.equal(savedSettings.exchangeRate,7);
    assert.equal(savedSettings.exchangeRateUpdatedAt,rolloverFixture.settings.exchangeRateUpdatedAt);
    assert.equal(savedSettings.lastMarketRefreshAt,rolloverFixture.settings.lastMarketRefreshAt);
    assert.deepEqual(rollover.errors, []);
    console.log(`PASS ${engine}: Beijing New Year rollover on focus, historic annual selection, 320px layout and unchanged ledger`);
  } finally { await rollover.context.close(); }

  const old = structuredClone(fixture);
  old.settings.autoRefresh = true;
  old.assets[0].priceDate = "2026-10-09";
  const source = JSON.parse(await readFile(new URL("../data/market.json", import.meta.url), "utf8"));
  liveMarket = true;
  const market = await contextFor(browser, old, {clock: source.generatedAt});
  try {
    await market.page.waitForFunction(expected => JSON.parse(localStorage.getItem("tangping-dividend.v1")).assets[0].currentPrice === expected, source.symbols.QQQI.price.price);
    const saved = await market.page.evaluate(() => JSON.parse(localStorage.getItem("tangping-dividend.v1")));
    assert.equal(saved.assets[0].priceDate, source.symbols.QQQI.price.price_date);
    const expectedCaption = `行情收盘 ${source.symbols.QQQI.price.price_date}`;
    await market.page.waitForFunction(expected => document.querySelector(".market-caption")?.textContent === expected, expectedCaption);
    assert.equal(await market.page.locator(".market-caption").innerText(), expectedCaption);
    for (const tab of ["portfolio", "home"]) await market.page.locator(`[data-tab="${tab}"]`).click();
    assert.equal(await market.page.locator(".market-caption").innerText(), expectedCaption);
    // Simulate an iPhone resuming after a new cash session with the server unavailable.
    // The cached price must be demoted immediately, while the existing ledger survives.
    await market.page.locator('[data-tab="portfolio"]').click();
    await market.page.waitForSelector(".asset-card-compact .price-state.fresh");
    const priorLedger = await market.page.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem("tangping-dividend.v1")).transactions));
    await market.context.setOffline(true);
    const afterNextSession = new Date(Date.parse(source.generatedAt) + 7 * 86400000).toISOString();
    await market.page.evaluate(clock=>{window.__uiClock=clock;window.dispatchEvent(new Event("pageshow"));},afterNextSession);
    await market.page.waitForSelector(".asset-card-compact .price-state.stale");
    assert.equal(await market.page.locator(".asset-card-compact .price-state.fresh").count(),0);
    const staleLedger = await market.page.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem("tangping-dividend.v1")).transactions));
    assert.equal(staleLedger,priorLedger);
    await market.context.setOffline(false);
    await market.page.evaluate(clock=>{window.__uiClock=clock;window.dispatchEvent(new Event("focus"));},source.generatedAt);
    await market.page.waitForSelector(".asset-card-compact .price-state.fresh");
    assert.equal(saved.assets[0].manualDividendYieldPercent, 12);
    assert.equal(saved.transactions.find(tx => tx.id === "oct").netDividend, 40);
    assert.deepEqual(market.errors, []);
    console.log(`PASS ${engine}: unchanged automatic snapshot path loads ${source.generatedAt} / close ${saved.assets[0].priceDate}, keeps holdings and confirmed receipts`);
  } finally { await market.context.close(); liveMarket = false; }

  liveMarket = true;
  const emptyContext = await browser.newContext({viewport:{width:390,height:844},timezoneId:"Asia/Shanghai"});
  try {
    await emptyContext.addInitScript(clock => {
      const NativeDate = Date;
      window.Date = class extends NativeDate { constructor(...args){super(...(args.length?args:[clock]));} static now(){return new NativeDate(clock).getTime();} };
    }, source.generatedAt);
    const page = await emptyContext.newPage(); const errors=[];
    page.on("pageerror", error=>errors.push(error.message));
    await page.goto(base);
    await page.waitForSelector(".empty-home");
    const expected = source.refresh.target_price_date;
    await page.waitForFunction(date => {
      const state = JSON.parse(localStorage.getItem("tangping-dividend.v1") || "null");
      return state?.assets.length === 9 && state.assets.every(asset=>asset.priceDate===date) && document.querySelector(".market-caption")?.textContent===`行情收盘 ${date}`;
    }, expected);
    assert.match(await page.locator(".empty-home").innerText(), /暂无持仓/);
    for (const tab of ["portfolio","home"]) await page.locator(`[data-tab="${tab}"]`).click();
    assert.equal(await page.locator(".market-caption").innerText(), `行情收盘 ${expected}`);
    const state = await page.evaluate(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")));
    assert.equal(state.transactions.length,0);
    assert.deepEqual(errors,[]);
    console.log(`PASS ${engine}: empty-holdings default home synchronizes all nine real close dates and keeps correct caption after tab return`);
  } finally { await emptyContext.close(); liveMarket = false; }

}

let browser;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {}) });
  await runUi(browser, "Chromium");
  await browser.close(); browser = null;
  try { browser = await webkit.launch({ headless: true, ...(process.env.WEBKIT_EXECUTABLE_PATH ? { executablePath: process.env.WEBKIT_EXECUTABLE_PATH } : {}) }); }
  catch (error) { if (process.env.REQUIRE_WEBKIT) throw error; console.log("SKIP WebKit: unavailable; this does not count as iPhone verification"); }
  if (browser) await runUi(browser, "WebKit");
} finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
