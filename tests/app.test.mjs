import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { APP_VERSION } from "../pwa-release.js";

const source = (await readFile(new URL("../app.js", import.meta.url), "utf8")).replace(/^(?:import[^\r\n]*\r?\n)+/, "").split('if ("serviceWorker" in navigator)')[0];
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : ["2026-09-05T12:00:00Z"])); }
  static now() { return new Date("2026-09-05T12:00:00Z").getTime(); }
}
function app(saved, { systemDark = false, now = "2026-09-05T12:00:00Z", backups = [] } = {}) {
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Date(now).getTime(); }
  }
  const storage = new Map([...backups, ...(saved ? [["tangping-dividend.v1", JSON.stringify(saved)]] : [])]);
  const themeColor = { content: "#f4f4f6" };
  const documentElement = { dataset: {}, style: {} };
  const mediaQuery = { matches: systemDark, addEventListener(type, listener) { if (type === "change") this.listener = listener; } };
  const context = vm.createContext({ Date: ClockDate, crypto: webcrypto, structuredClone, Intl, URL,
    FormData: class { constructor(target) { this.pairs = Object.entries(target?.fields || {}); } [Symbol.iterator]() { return this.pairs[Symbol.iterator](); } },
    localStorage: { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    navigator: { onLine: true }, window: { matchMedia: () => mediaQuery }, document: { visibilityState: "visible", documentElement, querySelector: (selector) => selector === 'meta[name="theme-color"]' ? themeColor : null }, setTimeout, clearTimeout,
    APP_VERSION,
    latestCompletedUsTradingSession: () => ({ date: "2026-09-04" }),
    configureMarketEndpoint() {}, refreshSnapshot: async () => "test-snapshot", wait: async () => {}, console });
  vm.runInContext(source, context);
  vm.runInContext('render = () => {}; showToast = () => {};', context);
  return { run: (code) => vm.runInContext(code, context), context, storage, themeColor, documentElement, mediaQuery, setNow: (value) => { now = value; } };
}
function fixture() {
  return { version: 1, migrations: { xqqi: true, chpy: true, tdaq: true, schd: true, gpiq: true, gpix: true }, settings: { marketDataMode: "direct", alphaVantageApiKey: "TEST-ONLY", exchangeRate: 7, autoRefresh: true, customSetting: "keep" },
    assets: [{ id: "a", ticker: "TEST", frequency: "monthly", currentPrice: 100, priceDate: "2026-09-04", manualDividendYieldPercent: 12, remoteDividends: [] }],
    transactions: [{ id: "b", assetId: "a", type: "buy", date: "2026-01-01", shares: 100, price: 90 }] };
}

test("v1 migration preserves assets, transactions, key and unknown settings", () => {
  const saved = fixture(); const a = app(saved);
  a.run("saveState()"); const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.deepEqual(stored.transactions, saved.transactions);
  assert.equal(stored.assets[0].currentPrice, 100);
  assert.equal(stored.settings.alphaVantageApiKey, "TEST-ONLY");
  assert.equal(stored.settings.customSetting, "keep");
  assert.equal(stored.settings.freedomMilestones.length, 5);
  assert.deepEqual(stored.settings.freedomMilestones.map((item) => item.id), ["insurance", "meals", "semi-retired", "journey", "life"]);
  assert.equal(stored.settings.freedomMilestones[0].name, "保费自由");
  assert.equal(stored.settings.freedomMilestones[0].amountCny, 1000);
});
test("future monthly projections are derived, not persisted; sold holdings project zero", () => {
  const a = app(fixture());
  const chart = a.run("monthlyIncomeData(2026)");
  assert.equal(chart.forecast.length, 12);
  assert.deepEqual(Array.from(chart.forecast), [0,0,0,0,0,0,0,0,90,90,90,90]);
  assert.equal(a.run("state.transactions.length"), 1);
  a.run('state.transactions.push({assetId:"a", type:"sell", date:"2026-09-01",shares:100})');
  assert.equal(a.run("monthlyIncomeData(2026).forecast.reduce((a,b)=>a+b,0)"), 0);
});
test("announcement replaces projection and annual total sums actual + announced + forecast", () => {
  const a = app(fixture());
  a.run('state.transactions.push({assetId:"a",type:"dividend",date:"2026-09-20",status:"announced",netDividend:90}, {assetId:"a",type:"dividend",date:"2026-04-01",status:"received",netDividend:50})');
  const chart = a.run("monthlyIncomeData(2026)");
  assert.equal(chart.forecast[8], 0); assert.equal(chart.announced[8], 90);
  assert.equal([...chart.received,...chart.announced,...chart.forecast].reduce((a,b)=>a+b), 410);
  assert.equal(a.run("getMonthlyPassiveIncomeUsd(calculatePortfolio().totals)"), 90);
});
test("quarterly schedule follows history, unknown schedule remains blank", () => {
  const a = app(fixture()); a.run('state.assets[0].frequency="quarterly"');
  assert.equal(a.run("monthlyIncomeData(2026).forecast.reduce((a,b)=>a+b,0)"), 0);
  a.run('state.assets[0].remoteDividends=[{exDate:"2026-06-20",paymentDate:"2026-06-30",amount:3}]');
  assert.deepEqual(Array.from(a.run("monthlyIncomeData(2026).forecast")), [0,0,0,0,0,0,0,0,270,0,0,270]);
});
test("milestone boundaries unlock on CNY monthly income, including ¥1000", () => {
  const a = app(fixture());
  for (const [i, value] of [1000, 2500, 6000, 12000, 20000].entries()) {
    assert.equal(a.run(`getFreedomStatus(${value}).milestones.filter(x=>x.unlocked).length`), i + 1);
    assert.equal(a.run(`getFreedomStatus(${value - 0.01}).milestones.filter(x=>x.unlocked).length`), i);
  }
  assert.equal(a.run("getFreedomStatus(1000).current.name"), "保费自由");
  assert.equal(a.run("getFreedomStatus(1000).next.name"), "三餐自由");
  assert.equal(a.run("getFreedomStatus(1000).progress"), 0);
  assert.equal(a.run("getFreedomStatus(500).progress"), 50);
  assert.equal(a.run("getFreedomStatus(1750).progress"), 50);
  a.run('state.settings.displayCurrency="USD"');
  assert.equal(a.run("getFreedomStatus(1000).current.name"), "保费自由");
  assert.equal(a.run("getFreedomStatus(999.99).current"), null);
  assert.equal(a.run("getMonthlyPassiveIncomeUsd(calculatePortfolio().totals)*state.settings.exchangeRate"), 630);
  assert.equal(a.run("getFreedomStatus(getMonthlyPassiveIncomeUsd(calculatePortfolio().totals)*state.settings.exchangeRate).current"), null);
  assert.match(a.run("renderFreedomMilestones(20000)"), /五个里程碑已全部解锁/);
  assert.doesNotMatch(a.run("renderFreedomMilestones(20000)"), /六个里程碑/);
});
test("home names the first milestone before it unlocks", () => {
  const a = app(fixture());
  const below = a.run("renderFreedomMilestones(598.81)");
  assert.match(below, /<h2>保费自由<\/h2>/);
  assert.match(below, /aria-valuenow="59.9"/);
  assert.match(below, /¥598\.81<\/span> \/ ¥1,000\.00/);
  assert.doesNotMatch(below, /从第一步开始|下一站/);
  const reached = a.run("renderFreedomMilestones(1500)");
  assert.match(reached, /<h2>保费自由<\/h2>/);
  assert.match(reached, /下一站 三餐自由/);
  const done = a.run("renderFreedomMilestones(20000)");
  assert.match(done, /<h2>人生自由<\/h2>/);
  assert.match(done, /五个里程碑已全部解锁/);
  assert.match(a.run("renderSettings()"), /5 个等级/);
  assert.doesNotMatch(a.run("renderSettings()"), /6 个等级/);
  const form = a.run("renderMilestoneSettingsModal()");
  assert.equal((form.match(/milestone-setting-row/g) || []).length, 5);
  assert.match(form, /保费自由/);
  assert.doesNotMatch(form, /奶茶自由|水电自由/);
});
test("old milestone customizations stay on their ids when milk-tea and utilities are removed", () => {
  const saved = fixture();
  saved.settings.freedomMilestones = [
    { id: "life", icon: "🌟", name: "自定义人生", amountCny: 18000 },
    { id: "utilities", icon: "💡", name: "自定义水电", amountCny: 888 },
    { id: "journey", icon: "✈️", name: "自定义远方", amountCny: 9000 },
    { id: "milk-tea", icon: "🧋", name: "自定义奶茶", amountCny: 99 },
    { id: "semi-retired", icon: "🏖️", name: "自定义半退", amountCny: 7000 },
    { id: "meals", icon: "🍜", name: "自定义三餐", amountCny: 3333 },
  ];
  const a = app(saved);
  const milestones = JSON.parse(a.run("JSON.stringify(state.settings.freedomMilestones)"));
  assert.deepEqual(milestones, [
    { id: "insurance", icon: "🛡️", name: "保费自由", amountCny: 1000 },
    { id: "meals", icon: "🍜", name: "自定义三餐", amountCny: 3333 },
    { id: "semi-retired", icon: "🏖️", name: "自定义半退", amountCny: 7000 },
    { id: "journey", icon: "✈️", name: "自定义远方", amountCny: 9000 },
    { id: "life", icon: "🌟", name: "自定义人生", amountCny: 18000 },
  ]);
  assert.equal(a.run("state.transactions[0].id"), "b");
  assert.equal(a.run("state.assets[0].ticker"), "TEST");
  assert.equal(a.run("state.settings.alphaVantageApiKey"), "TEST-ONLY");
  assert.equal(a.run("state.settings.customSetting"), "keep");
  a.run("saveState()");
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.deepEqual(stored.settings.freedomMilestones, milestones);
  assert.equal(stored.settings.freedomMilestones.some((item) => item.id === "milk-tea" || item.id === "utilities"), false);
  assert.equal(stored.transactions[0].shares, 100);
  assert.equal(stored.assets[0].currentPrice, 100);
});
test("delete cancellation and cascading deletion with backup", () => {
  const a = app(fixture());
  a.context.confirm = () => false; a.run('deleteAsset("a")'); assert.equal(a.run("state.assets.length"),1);
  a.context.confirm = (text) => { assert.match(text,/买入 1 笔/); return true; };
  a.run('deleteAsset("a")');
  assert.equal(a.run("state.assets.length"),0); assert.equal(a.run("state.transactions.length"),0);
  assert.equal(JSON.parse(a.storage.get("tangping-dividend.backup-before-delete")).state.transactions.length,1);
});
test("delete empty asset and failure to back up aborts deletion", () => {
  const a = app(fixture()); a.context.confirm = () => true;
  a.run('state.assets.push({id:"empty",ticker:"EMPTY"}); deleteAsset("empty")');
  assert.equal(a.run("state.assets.length"),1);
  a.context.localStorage.setItem = () => { throw new Error("quota"); };
  a.run('deleteAsset("a")'); assert.equal(a.run("state.assets.length"),1);
});
test("actual received amounts never overwritten by remote announcements; deleted assets cannot create orphans", () => {
  const a = app(fixture());
  a.run('state.transactions.push({assetId:"a",type:"dividend",date:"2026-09-20",exDate:"2026-09-10",status:"received",netDividend:42,perShare:1}); state.assets[0].remoteDividends=[{exDate:"2026-09-10",paymentDate:"2026-09-20",amount:1}]; syncDeclaredDividendTransactions(state.assets[0]);');
  assert.equal(a.run("state.transactions[1].netDividend"),42);
  a.run('const deleted=state.assets[0];state.assets=[];state.transactions=[];syncDeclaredDividendTransactions(deleted)');
  assert.equal(a.run("state.transactions.length"),0);
});
test("requests have a durable 25/day budget; proxy does not consume personal budget", () => {
  const a=app(fixture()); a.run('state.settings.marketDataMode="direct";state.settings.apiUsageDate=todayKey();state.settings.apiUsageCount=24;consumeApiRequest()');
  assert.throws(()=>a.run('consumeApiRequest()'),/预算/);
  assert.equal(JSON.parse(a.storage.get("tangping-dividend.v1")).settings.apiUsageCount,25);
  a.run('state.settings.marketDataMode="proxy";state.settings.marketDataEndpoint="https://example.com/api/market";consumeApiRequest()');
  assert.equal(a.run('state.settings.apiUsageCount'),25);
});
test("resource freshness ignores global success; failures back off independently", () => {
  const a=app(fixture());
  a.run('state.settings.lastMarketRefreshAt=new Date().toISOString();state.assets[0].priceUpdatedAt=new Date().toISOString()');
  assert.equal(a.run('resourceDue(state.assets[0],"price")'),false);
  assert.equal(a.run('resourceDue(state.assets[0],"dividend")'),true);
  a.run('state.assets[0].dividendAttemptAt=new Date().toISOString()');
  assert.equal(a.run('resourceDue(state.assets[0],"dividend")'),false);
});
test("automatic refresh requests only stale resources and can run again after reconnect", async () => {
  const a=app(fixture()); let quoteCalls=0, dividendCalls=0;
  a.context.fetchAlphaQuote=async()=>{quoteCalls++;return {price:101,tradingDay:"2026-09-04",priceDate:"2026-09-04",source:"test"};};
  a.context.fetchAlphaDividends=async()=>{dividendCalls++;return {dividends:[{exDate:"2026-08-01",amount:1}],source:"test"};};
  a.context.fetchUsdCnyRate=async()=>({rate:7,date:"2026-09-05"});
  a.run('state.assets[0].dividendUpdatedAt=new Date().toISOString()');
  await a.run('maybeAutoRefresh()'); assert.equal(quoteCalls,1); assert.equal(dividendCalls,0);
  a.run('state.assets[0].priceUpdatedAt=null; state.assets[0].priceAttemptAt=null; lastAutoCheck=0');
  await a.run('maybeAutoRefresh()'); assert.equal(quoteCalls,2);
});
test("background completion preserves modal/settings forms", () => {
  const a=app(fixture()); let renders=0; a.context.render=()=>{renders++;};
  a.run('modal={type:"asset"};renderAfterSync()'); assert.equal(renders,0);
  a.run('modal=null;currentTab="settings";renderAfterSync()'); assert.equal(renders,0);
  a.run('currentTab="home";renderAfterSync()'); assert.equal(renders,1);
});
test("chart uses the proportional visual pixel height and doesn't squash bars to an enormous goal", () => {
  const a=app(fixture()); const html=a.run('renderIncomeChart(monthlyIncomeData(2026),99999999)');
  assert.equal((html.match(/class="bar-group"/g)||[]).length,12);
  assert.match(html,/height:71\.428/);
});

test("chart months are accessible controls and start without a selected amount", () => {
  const a = app(fixture());
  const html = a.run("renderIncomeChart(monthlyIncomeData(2026), 100)");
  assert.equal((html.match(/data-chart-month=/g) || []).length, 12);
  assert.equal((html.match(/aria-pressed="false"/g) || []).length, 12);
  assert.match(html, /class="chart-tooltip"[^>]*aria-hidden="true"><\/div>/);
  assert.match(html, /data-count-key="year-received"/);
});

test("bell includes only announced receipts that are due, and opening the inbox does not book them", () => {
  const a = app(fixture());
  a.run(`state.transactions.push(
    { id: "due", assetId: "a", type: "dividend", status: "announced", date: "2026-09-01", netDividend: 50 },
    { id: "future", assetId: "a", type: "dividend", status: "announced", date: "2026-10-01", netDividend: 60 },
    { id: "forecast", assetId: "a", type: "dividend", status: "forecast", date: "2026-09-01", netDividend: 70 },
    { id: "received", assetId: "a", type: "dividend", status: "received", date: "2026-09-01", netDividend: 80 })`);
  const before = a.run("JSON.stringify(state.transactions)");
  assert.match(a.run("renderDividendBell()"), /待确认股息，1 笔/);
  assert.match(a.run("renderDividendInboxModal()"), /data-pending-id="due"/);
  assert.doesNotMatch(a.run("renderDividendInboxModal()"), /data-pending-id="future"|data-pending-id="forecast"|data-pending-id="received"/);
  assert.equal(a.run("JSON.stringify(state.transactions)"), before);
  assert.equal(a.run("modal"), null);
});

test("due dividends auto-book at 10% withholding and leave already received amounts unchanged", () => {
  const a = app(fixture());
  a.run(`state.transactions.push(
    { id: "due", assetId: "a", type: "dividend", status: "announced", date: "2026-09-01", paymentDate: "2026-09-01", grossDividend: 100, taxAndFees: 0, netDividend: 100, perShare: 1, shareCount: 100, note: "由动态股息数据自动生成，到账后请确认" },
    { id: "future", assetId: "a", type: "dividend", status: "announced", date: "2026-10-01", paymentDate: "2026-10-01", grossDividend: 80, taxAndFees: 0, netDividend: 80 },
    { id: "received", assetId: "a", type: "dividend", status: "received", date: "2026-08-01", grossDividend: 50, taxAndFees: 5, netDividend: 42 })`);
  assert.equal(a.run("autoBookDueDividends()"), 1);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").status'), "received");
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").grossDividend'), 100);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").taxAndFees'), 10);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").netDividend'), 90);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").isEstimatedNet'), true);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").autoWithheld'), true);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").actualDate'), "2026-09-01");
  assert.match(a.run('state.transactions.find(tx => tx.id === "due").note'), /已按 10% 预扣税自动入账/);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "future").status'), "announced");
  assert.equal(a.run('state.transactions.find(tx => tx.id === "future").netDividend'), 80);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "received").netDividend'), 42);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "received").taxAndFees'), 5);
  assert.equal(a.run("getPendingDividendTransactions().length"), 0);
  assert.equal(a.run("calculatePortfolio().totals.received"), 132);
  assert.equal(a.run("monthlyIncomeData(2026).received[8]"), 90);
  assert.equal(a.run("getObservedNetFactor({ asset: state.assets[0] })"), 0.9);
});

test("an explicit asset tax rate is used for auto-booking instead of the 10% default", () => {
  const a = app(fixture());
  a.run(`state.assets[0].dividendTaxPercent = 20;
    state.transactions.push({ id: "due", assetId: "a", type: "dividend", status: "announced", date: "2026-09-01", grossDividend: 55.15, taxAndFees: 0, netDividend: 55.15 });
    autoBookDueDividends();`);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").taxAndFees'), 11.03);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").netDividend'), 44.12);
  assert.match(a.run('state.transactions.find(tx => tx.id === "due").note'), /已按 20% 预扣税自动入账/);
  assert.equal(a.run("getObservedNetFactor({ asset: state.assets[0] })"), 0.8);
});

test("announced dividends without a gross amount stay pending so the user can still confirm them", () => {
  const a = app(fixture());
  a.run(`state.transactions.push({ id: "due", assetId: "a", type: "dividend", status: "announced", date: "2026-09-01", netDividend: 50 });
    autoBookDueDividends();`);
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").status'), "announced");
  assert.equal(a.run('state.transactions.find(tx => tx.id === "due").netDividend'), 50);
  assert.equal(a.run("getPendingDividendTransactions().length"), 1);
});

test("confirming saves one existing record, reduces the bell, updates received chart data and returns to the inbox", () => {
  const a = app(fixture());
  const timers = [];
  a.context.setTimeout = callback => { timers.push(callback); return 1; };
  a.run(`state.transactions.push({id:"due",assetId:"a",type:"dividend",status:"announced",date:"2026-09-04",grossDividend:100,taxAndFees:25,netDividend:75});
    modal={type:"confirm-dividend",transactionId:"due",returnToInbox:true};
    submitConfirmDividend({preventDefault(){},currentTarget:{fields:{transactionId:"due",actualDate:"2026-09-04",grossDividend:"100",taxAndFees:"30",netDividend:"70",note:"test"}}})`);
  assert.equal(a.run("getPendingDividendTransactions().length"), 0);
  assert.equal(a.run("calculatePortfolio().totals.received"), 70);
  assert.equal(a.run("monthlyIncomeData(2026).received[8]"), 70);
  assert.equal(a.run("monthlyIncomeData(2026).announced[8]"), 0);
  assert.equal(a.run("state.transactions.length"), 2);
  assert.equal(a.run("modal.confirmationDone"), true);
  assert.match(a.run('renderConfirmDividendModal("due")'), /✓ 已收到/);
  const saved = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.equal(saved.transactions.find(tx => tx.id === "due").netDividend, 70);
  assert.equal(saved.transactions.find(tx => tx.id === "due").status, "received");
  assert.equal(app(saved).run("calculatePortfolio().totals.received"), 70);
  timers[0]();
  assert.equal(a.run("modal.type"), "dividend-inbox");
  assert.match(a.run("renderDividendInboxModal()"), /暂无待确认股息/);
});

test("a failed receipt save preserves the announced record instead of showing false success", () => {
  const a = app(fixture());
  a.run(`state.transactions.push({id:"due",assetId:"a",type:"dividend",status:"announced",date:"2026-09-04",grossDividend:100,taxAndFees:25,netDividend:75});
    modal={type:"confirm-dividend",transactionId:"due"}`);
  const before = a.run('JSON.stringify(state.transactions.find(tx => tx.id === "due"))');
  a.context.localStorage.setItem = () => { throw new Error("quota"); };
  a.run('submitConfirmDividend({preventDefault(){},currentTarget:{fields:{transactionId:"due",actualDate:"2026-09-04",grossDividend:"100",taxAndFees:"30",netDividend:"70"}}})');
  assert.equal(a.run('JSON.stringify(state.transactions.find(tx => tx.id === "due"))'), before);
  assert.equal(a.run("Boolean(modal.confirmationDone)"), false);
});

test("unavailable dividend data is insufficient, not a false 0% forecast", () => {
  const saved = fixture();
  saved.assets[0].manualDividendYieldPercent = null;
  saved.assets[0].dividendLastError = "静态行情未提供有效股息";
  const a = app(saved);
  assert.equal(a.run("calculatePortfolio().positions[0].dividendKnownZero"), false);
  assert.equal(a.run("calculatePortfolio().positions[0].annualForecast"), 0);
  assert.equal(a.run("calculatePortfolio().totals.dividendCoverageComplete"), false);
  assert.match(a.run("renderPortfolio()"), /待更新/);
});

test("a failed dividend-rate refresh preserves the last valid rate and marks it stale", async () => {
  const a = app(fixture());
  a.run('Object.assign(state.assets[0], { dividendRate: 0.0044, dividendRateDate: "2026-09-17", dividendRateKind: "30_day_sec_yield", dividendRateYieldType: "30 Day SEC Yield", dividendCoverage: "complete", dividendRateStale: false })');
  a.context.fetchAlphaQuote = async () => ({ price: 101, tradingDay: "2026-09-04", priceDate: "2026-09-04", source: "test" });
  a.context.fetchAlphaDividends = async () => ({ dividends: [{ exDate: "2026-09-01", amount: 1 }], source: "test" });
  a.context.fetchAlphaMonthlyAdjustedDividends = async () => ({ dividends: [], source: "test" });
  a.context.fetchAlphaOverviewDividend = async () => { throw new Error("upstream unavailable"); };
  await a.run('updateAssetMarketData(state.assets[0])');
  assert.equal(a.run("state.assets[0].dividendRate"), 0.0044);
  assert.equal(a.run("state.assets[0].dividendRateStale"), true);
  assert.equal(a.run("state.assets[0].dividendRateYieldType"), "30 Day SEC Yield");
  a.run("state.assets[0].manualDividendYieldPercent = null");
  assert.match(a.run("renderAssetCard(calculatePortfolio().positions[0])"), /30 Day SEC Yield · 09\/17 · 已过期，沿用上次/);
});

test("a legacy zero manual yield cannot hide QNDX's verified 30 Day SEC Yield", () => {
  const saved = fixture();
  Object.assign(saved.assets[0], {
    ticker: "QNDX",
    name: "State Street SPDR Portfolio Nasdaq 100 ETF",
    manualDividendYieldPercent: 0,
    dividendRate: 0.0044,
    dividendRateDate: "2026-09-17",
    dividendRateKind: "30_day_sec_yield",
    dividendRateYieldType: "30 Day SEC Yield",
  });
  const a = app(saved);
  assert.equal(a.run("calculatePortfolio().positions[0].manualYield"), null);
  assert.equal(a.run("calculatePortfolio().positions[0].dividendYield"), 0.0044);
  const html = a.run("renderAssetCard(calculatePortfolio().positions[0])");
  assert.match(html, />0\.44%<\/strong>/);
  assert.match(html, /30 Day SEC Yield · 09\/17/);
  assert.doesNotMatch(html, />0\.00%<\/strong>/);
});

test("ETF cards preserve percentage units and render each published yield type", () => {
  const cases = [
    ["QQQI", 0.1439, "2026-08-31", "distribution_rate", "distribution_rate", "14.39%", "Distribution Rate · 08/31"],
    ["SPYI", 0.1215, "2026-08-31", "distribution_rate", "distribution_rate", "12.15%", "Distribution Rate · 08/31"],
    ["SCHD", 0.03111638954869359, "2026-06-24", "ttm_distribution_yield", "TTM Distribution Yield", "3.11%", "TTM Distribution Yield · 06/24"],
  ];
  for (const [ticker, rate, date, kind, yieldType, displayedRate, caption] of cases) {
    const saved = fixture();
    Object.assign(saved.assets[0], { ticker, manualDividendYieldPercent: null, dividendRate: rate, dividendRateDate: date, dividendRateKind: kind, dividendRateYieldType: yieldType });
    const a = app(saved);
    const html = a.run("renderAssetCard(calculatePortfolio().positions[0])");
    assert.match(html, new RegExp(`>${displayedRate.replace(".", "\\.")}</strong>`));
    assert.match(html, new RegExp(caption.replace(".", "\\.")));
    assert.match(html, /<small>股息率<\/small>/);
    assert.doesNotMatch(html, /收益率/);
  }
});

test("unreadable stored data is never overwritten by fallback defaults", () => {
  const a=app(fixture()); a.storage.set("tangping-dividend.v1","{broken-json");
  a.run("state=loadState()");
  assert.throws(()=>a.run("saveState()"),/停止写入/);
  assert.equal(a.storage.get("tangping-dividend.v1"),"{broken-json");
});
test("quota failure stops fallback waterfall and missing price doesn't create a complete valuation",async()=>{
  const a=app(fixture()); let calls=0;
  a.context.fetchAlphaQuote=async()=>{calls++;throw new Error("行情请求额度已用完");};
  a.context.fetchAlphaDividends=async()=>{calls++;throw new Error("should not call");};
  await assert.rejects(a.run("updateAssetMarketData(state.assets[0])"),/额度/);
  assert.equal(calls,1);
  a.run("state.assets[0].currentPrice=0");
  assert.equal(a.run("calculatePortfolio().totals.priceCoverageComplete"),false);
});

test("a prior close still values the holding, and a missing price stays out of the total", () => {
  const a = app(fixture());
  a.run(`state.settings.exchangeRateUpdatedAt=new Date().toISOString();
    Object.assign(state.assets[0], { currentPrice: 56.27, priceDate: "2026-09-03", priceTradingDay: "2026-09-03", priceSource: "Nasdaq historical close", manualDividendYieldPercent: null, dividendRate: 0.1428, dividendRateDate: "2026-08-31", dividendRateKind: "distribution_rate", dividendRateYieldType: "Distribution Rate", dividendCoverage: "complete" });
    state.assets.push({id:"none",ticker:"NONE",frequency:"monthly",currentPrice:0,priceDate:null,manualDividendYieldPercent:null,remoteDividends:[]});
    state.transactions.push({assetId:"none",type:"buy",date:"2026-01-01",shares:10,price:180})`);
  assert.equal(a.run("calculatePortfolio().totals.marketValue"), 5627);
  assert.equal(Number(a.run("calculatePortfolio().totals.annualForecast").toFixed(2)), Number((5627 * 0.1428 * 0.9).toFixed(2)));
  assert.equal(a.run("calculatePortfolio().totals.priceCoverageComplete"), false);
  assert.equal(a.run("calculatePortfolio().totals.carriedCloseCount"), 1);
  assert.match(a.run("renderPortfolio()"), /待更新/);
  const home = a.run("renderHome()");
  assert.match(home, /行情收盘 2026-09-03 \/ —/);
  assert.doesNotMatch(home, /行情暂未更新|沿用上一交易日收盘价/);
  assert.doesNotMatch(home, /按各标的自身口径估算/);
  assert.match(home, /部分标的待更新/);
  const card = a.run("renderAssetCard(calculatePortfolio().positions[0])");
  assert.match(card, /沿用上一交易日收盘价 · 09\/03/);
  assert.match(card, /status-dot stale/);
  assert.equal(a.run('priceStatusText(state.assets[0]).startsWith("沿用上一交易日收盘价")'), true);
  a.run('state.assets[0].priceDate="2026-09-04"; state.assets[0].priceTradingDay="2026-09-04"');
  assert.match(a.run("priceStatusText(state.assets[0])"), /^收盘价 · 09\/04/);
  assert.equal(a.run("usesPriorClose(state.assets[0])"), false);
  assert.match(a.run("renderAssetCard(calculatePortfolio().positions[0])"), /status-dot fresh/);
  assert.doesNotMatch(a.run("renderHome()"), /沿用上一交易日收盘价/);
});

test("compact settings keeps all seven actions without user-visible release information", () => {
  const a = app(fixture());
  const empty = a.run("renderSettings()");
  assert.doesNotMatch(empty, /settings-about|行情自动更新，实际到账需本人确认|升级前建议导出/);
  assert.doesNotMatch(empty, new RegExp(`v${APP_VERSION}`));
  for (const action of ["open-display-settings", "open-theme-settings", "open-goal-settings", "open-milestone-settings", "export-data", "import-data", "reset-data"]) assert.match(empty, new RegExp(`data-action="${action}"`));
  assert.equal((empty.match(/settings-menu-row/g) || []).length, 7);
  a.run('state.settings.lastBackupAt="2026-09-01T00:00:00.000Z"');
  assert.doesNotMatch(a.run("renderSettings()"), /升级前建议导出/);
});

test("compact home has three regions, complete money and a bounded monthly goal progress", () => {
  const a = app(fixture());
  const before = a.run("JSON.stringify(state)");
  const html = a.run("renderHome()");
  assert.equal((html.match(/<section class="card/g) || []).length, 3);
  assert.match(html, /income-facts/);
  assert.match(html, /预期现金流\/市值/);
  assert.doesNotMatch(html, /home-yield-grid|预期现金流\/成本|按各标的自身口径/);
  for (const key of ["monthly-income", "received-income", "annual-forecast", "chart-total", "year-received"]) assert.match(html, new RegExp(`data-count-key="${key}"`));
  a.run("state.settings.monthlyGoal=1");
  assert.match(a.run("renderHome()"), /aria-label="月收入目标进度"[^>]*aria-valuenow="100.0"/);
  a.run("state.settings.monthlyGoal=1000");
  assert.equal(a.run("JSON.stringify(state)"), before);
});

test("cash flow on cost moves to portfolio while retaining its exact formula", () => {
  const a = app(fixture());
  const rate = a.run("(calculatePortfolio().totals.annualForecast/calculatePortfolio().totals.cost*100).toFixed(2)");
  assert.match(a.run("renderPortfolio()"), new RegExp(`预期现金流/成本</span><strong>${rate}%`));
  a.run('state.settings.displayCurrency="USD"');
  assert.match(a.run("renderPortfolio()"), new RegExp(`预期现金流/成本</span><strong>${rate}%`));
});

test("clean topbars retain currency, bell and add controls with SVG navigation", () => {
  const a = app(fixture());
  assert.match(a.run("renderTopbar()"), /躺平股息/);
  assert.doesNotMatch(a.run("renderTopbar()"), /今天离海边|<p>/);
  for (const action of ["open-dividend-inbox", "toggle-currency", "open-add"]) assert.match(a.run("renderTopbar()"), new RegExp(action));
  assert.equal((a.run("renderBottomNav()").match(/<svg/g) || []).length, 4);
  assert.doesNotMatch(a.run("renderBottomNav()"), /open-add/);
});

test("currency display changes no stored values and milestone progress still uses CNY", () => {
  const a = app(fixture());
  const chart = JSON.stringify(a.run("monthlyIncomeData(2026)"));
  const progress = a.run("getFreedomStatus(700).progress");
  assert.equal(progress, 70);
  a.run('state.settings.displayCurrency="USD"');
  assert.match(a.run("renderHome()"), /data-count-key="monthly-income" data-count-value="90" data-count-currency="USD"/);
  assert.equal(a.run("getFreedomStatus(700).progress"), progress);
  assert.equal(JSON.stringify(a.run("monthlyIncomeData(2026)")), chart);
});

test("clear-data action still requires confirmation and cancellation never writes", () => {
  const a = app(fixture());
  const before = a.run("JSON.stringify(state)");
  let asked = 0;
  a.context.confirm = () => { asked++; return false; };
  a.run("resetData()");
  assert.equal(asked, 1);
  assert.equal(a.run("JSON.stringify(state)"), before);
  assert.equal(a.storage.get("tangping-dividend.v1"), JSON.stringify(fixture()));
});

test("release upgrade rewrites neither the storage key nor saved transactions", () => {
  const saved = fixture();
  const a = app(saved);
  a.run("saveState()");
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.equal(stored.transactions[0].id, "b");
  assert.equal(stored.assets[0].ticker, "TEST");
  assert.equal(a.storage.has("tangping-dividend.backup-before-delete"), false);
  assert.notEqual(`tangping-dividend-v${APP_VERSION}`, "tangping-dividend.v1");
});

test("legacy settings migrate to Actions default without deleting personal key or endpoint",()=>{
  const saved=fixture(); delete saved.settings.marketDataMode;
  saved.settings.marketDataEndpoint="https://example.com/api/market";
  const a=app(saved);a.run("saveState()");
  assert.equal(a.run("getMarketEndpoint()"),"./data/market.json");
  const stored=JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.equal(stored.settings.alphaVantageApiKey,"TEST-ONLY");
  assert.equal(stored.settings.marketDataEndpoint,saved.settings.marketDataEndpoint);
  assert.deepEqual(stored.transactions,saved.transactions);
});

test("system appearance follows the current system mode and updates when it changes", () => {
  const lightSystem = app(fixture(), { systemDark: false });
  lightSystem.run("applyTheme()");
  assert.equal(lightSystem.run("resolvedTheme()"), "light");
  assert.equal(lightSystem.documentElement.dataset.theme, "system");
  assert.equal(lightSystem.themeColor.content, "#f5f5f7");

  const darkSystem = app(fixture(), { systemDark: true });
  darkSystem.run("applyTheme()");
  assert.equal(darkSystem.run("resolvedTheme()"), "dark");
  assert.equal(darkSystem.themeColor.content, "#000000");
  darkSystem.run("initializeTheme()");
  darkSystem.mediaQuery.matches = false;
  darkSystem.mediaQuery.listener();
  assert.equal(darkSystem.run("resolvedTheme()"), "light");
  assert.equal(darkSystem.themeColor.content, "#f5f5f7");
});

test("forced appearance overrides system preference and synchronizes the status color", () => {
  const systemLight = app(fixture(), { systemDark: false });
  systemLight.run('setTheme("dark")');
  assert.equal(systemLight.run("resolvedTheme()"), "dark");
  assert.equal(systemLight.documentElement.style.colorScheme, "dark");
  assert.equal(systemLight.themeColor.content, "#000000");

  const systemDark = app(fixture(), { systemDark: true });
  systemDark.run('setTheme("light")');
  assert.equal(systemDark.run("resolvedTheme()"), "light");
  assert.equal(systemDark.documentElement.style.colorScheme, "light");
  assert.equal(systemDark.themeColor.content, "#f5f5f7");
});

test("appearance persists locally and unknown legacy values safely fall back to system", () => {
  const a = app(fixture());
  a.run('setTheme("dark")');
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.equal(stored.settings.theme, "dark");
  const reopened = app(stored, { systemDark: false });
  assert.equal(reopened.run("state.settings.theme"), "dark");
  assert.equal(reopened.run("currentThemeLabel()"), "深色");
  reopened.run('state.settings.theme="unexpected"');
  assert.equal(reopened.run("normalizeTheme(state.settings.theme)"), "system");
});

test("confirmed dividend net uses whole cents for the requested tax examples", () => {
  const a = app(fixture());
  const result = (grossDividend, taxAndFees) => Number(a.run(`calculatedNetDividendCents("${grossDividend}", "${taxAndFees}")`)) / 100;
  assert.equal(result("55.15", "5.52"), 49.63);
  assert.equal(result("55.16", "0"), 55.16);
  assert.equal(result("55.16", "5.52"), 49.64);
  assert.equal(a.run('formatUsdCents(calculatedNetDividendCents("55.15", "5.52"))'), "49.63");
  a.run('state.transactions.push({id:"confirm-default",assetId:"a",type:"dividend",status:"announced",grossDividend:55.15,taxAndFees:5.52,netDividend:55.16})');
  assert.match(a.run('renderConfirmDividendModal("confirm-default")'), /name="netDividend" step="0\.01" min="0" value="49\.63"/);
});

test("changing gross or withholding recalculates the editable confirmation net field", () => {
  const a = app(fixture());
  const net = a.run(`(() => {
    const form = { elements: { grossDividend: { value: "55.15" }, taxAndFees: { value: "5.52" }, netDividend: { value: "40.00" } } };
    syncConfirmDividendNet(form);
    const afterGross = form.elements.netDividend.value;
    form.elements.taxAndFees.value = "0";
    syncConfirmDividendNet(form);
    return [afterGross, form.elements.netDividend.value];
  })()`);
  assert.deepEqual(Array.from(net), ["49.63", "55.15"]);
});

test("CHPY confirmation drafts 10% withholding with cent rounding", () => {
  const a = app(fixture());
  a.run(`state.assets[0].ticker = "CHPY";
    state.transactions.push({
      id: "chpy-due", assetId: "a", type: "dividend", status: "announced",
      date: "2026-09-01", paymentDate: "2026-09-01",
      shareCount: 11, perShare: 0.3851,
      grossDividend: 11 * 0.3851, taxAndFees: 0, netDividend: 11 * 0.3851,
      note: "由动态股息数据自动生成，到账后请确认"
    });`);
  assert.deepEqual(JSON.parse(a.run('JSON.stringify(withholdingAmountsFromGross(11 * 0.3851, 10))')), {
    grossDividend: 4.24, taxAndFees: 0.42, netDividend: 3.82
  });
  assert.deepEqual(JSON.parse(a.run('JSON.stringify(confirmDividendDraftAmounts(state.transactions.find(tx => tx.id === "chpy-due"), state.assets[0]))')), {
    taxPercent: 10, grossDividend: 4.24, taxAndFees: 0.42, netDividend: 3.82
  });
  const html = a.run('renderConfirmDividendModal("chpy-due")');
  assert.match(html, /name="grossDividend"[^>]*value="4\.24"/);
  assert.match(html, /name="taxAndFees"[^>]*value="0\.42"/);
  assert.match(html, /name="netDividend"[^>]*value="3\.82"/);
  assert.match(html, /name="taxPercent" value="10"/);
});

test("editing pre-tax on confirmation recalculates tax and net; zero tax override stays valid", () => {
  const a = app(fixture());
  const values = JSON.parse(a.run(`(() => {
    const form = { elements: {
      taxPercent: { value: "10" },
      grossDividend: { value: "4.24" },
      taxAndFees: { value: "0.00" },
      netDividend: { value: "4.24" },
    } };
    syncConfirmDividendTaxFromGross(form);
    const afterDefault = [form.elements.taxAndFees.value, form.elements.netDividend.value];
    form.elements.grossDividend.value = "10.00";
    syncConfirmDividendTaxFromGross(form);
    const afterGross = [form.elements.taxAndFees.value, form.elements.netDividend.value];
    form.elements.taxAndFees.value = "0";
    syncConfirmDividendNet(form);
    const afterZeroTax = [form.elements.taxAndFees.value, form.elements.netDividend.value];
    form.elements.taxPercent.value = "0";
    form.elements.grossDividend.value = "8.88";
    syncConfirmDividendTaxFromGross(form);
    const afterZeroRate = [form.elements.taxAndFees.value, form.elements.netDividend.value];
    return JSON.stringify({ afterDefault, afterGross, afterZeroTax, afterZeroRate });
  })()`));
  assert.deepEqual(values.afterDefault, ["0.42", "3.82"]);
  assert.deepEqual(values.afterGross, ["1.00", "9.00"]);
  assert.deepEqual(values.afterZeroTax, ["0", "10.00"]);
  assert.deepEqual(values.afterZeroRate, ["0.00", "8.88"]);
});

test("expected announced estimates and confirmation drafts share the same 10% withholding math", () => {
  const a = app(fixture());
  a.run(`state.assets[0].remoteDividends = [{ exDate: "2026-08-10", paymentDate: "2026-09-01", amount: 0.3851 }];
    state.transactions = [{ id: "b", assetId: "a", type: "buy", date: "2026-01-01", shares: 11, price: 90 }];
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const tx = JSON.parse(a.run('JSON.stringify(state.transactions.find(item => item.type === "dividend"))'));
  assert.equal(tx.grossDividend, 4.24);
  assert.equal(tx.taxAndFees, 0.42);
  assert.equal(tx.netDividend, 3.82);
  assert.equal(a.run("getObservedNetFactor({ asset: state.assets[0] })"), 0.9);
  assert.deepEqual(JSON.parse(a.run(`JSON.stringify(confirmDividendDraftAmounts(state.transactions.find(item => item.type === "dividend"), state.assets[0]))`)), {
    taxPercent: 10, grossDividend: 4.24, taxAndFees: 0.42, netDividend: 3.82
  });
});

test("confirmation draft does not rewrite historically received dividend amounts", () => {
  const a = app(fixture());
  a.run(`state.transactions.push({
      id: "old", assetId: "a", type: "dividend", status: "received",
      date: "2026-08-01", actualDate: "2026-08-01",
      shareCount: 11, perShare: 0.3851,
      grossDividend: 4.24, taxAndFees: 0, netDividend: 4.24, note: "historical"
    });
    autoBookDueDividends();
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const old = JSON.parse(a.run('JSON.stringify(state.transactions.find(tx => tx.id === "old"))'));
  assert.equal(old.status, "received");
  assert.equal(old.taxAndFees, 0);
  assert.equal(old.netDividend, 4.24);
  assert.equal(old.note, "historical");
});

test("confirmation validates empty, invalid and over-withheld amounts before saving", () => {
  const a = app(fixture());
  const valid = '{actualDate:"2026-09-18",grossDividend:"55.15",taxAndFees:"5.52",netDividend:"49.63"}';
  assert.throws(() => a.run(`confirmedDividendAmounts({...${valid},taxAndFees:"55.16",netDividend:"0.00"})`), /预扣税/);
  assert.throws(() => a.run(`confirmedDividendAmounts({...${valid},grossDividend:"",netDividend:""})`), /实际税前/);
  assert.throws(() => a.run(`confirmedDividendAmounts({...${valid},taxAndFees:"not-a-number"})`), /预扣税/);
  assert.throws(() => a.run(`confirmedDividendAmounts({...${valid},actualDate:""})`), /到账日期/);
});

test("confirmed dividend persists the final displayed net amount used by receipt totals and chart", () => {
  const a = app(fixture());
  const saved = JSON.parse(a.run(`(() => {
    const tx = { id: "confirmed", assetId: "a", type: "dividend", status: "announced", date: "2026-09-10", grossDividend: 55.15, taxAndFees: 5.52, netDividend: 55.16 };
    state.transactions.push(tx);
    confirmDividendRecord(tx, { transactionId: "confirmed", actualDate: "2026-09-18", grossDividend: "55.15", taxAndFees: "5.52", netDividend: "49.63", note: "IBKR" });
    return JSON.stringify({ tx, received: calculatePortfolio().totals.received, september: monthlyIncomeData(2026).received[8] });
  })()`));
  assert.deepEqual(saved.tx, {
    id: "confirmed", assetId: "a", type: "dividend", status: "received", date: "2026-09-18", actualDate: "2026-09-18",
    grossDividend: 55.15, taxAndFees: 5.52, netDividend: 49.63, isEstimatedNet: false, note: "IBKR", confirmedAt: saved.tx.confirmedAt, manualConfirmed: true, manuallyEditedAt: saved.tx.manuallyEditedAt,
  });
  assert.equal(saved.received, 49.63);
  assert.equal(saved.september, 49.63);
});

test("snapshot mode rechecks a misaligned close about every 60 seconds and stays quiet once aligned", async () => {
  const a = app(fixture());
  let quoteCalls = 0;
  a.context.fetchAlphaQuote = async () => { quoteCalls += 1; return { price: 56.27, tradingDay: "2026-09-03", priceDate: "2026-09-03", source: "Nasdaq historical close", fetchedAt: "2026-09-04T09:00:00.000Z" }; };
  a.context.fetchAlphaDividends = async () => ({ dividends: [], source: "test" });
  a.context.fetchAlphaMonthlyAdjustedDividends = async () => ({ dividends: [] });
  a.context.fetchAlphaOverviewDividend = async () => ({ dividendYield: 0.1428, dataDate: "2026-08-31", quality: "distribution_rate", yieldType: "Distribution Rate", coverage: "complete" });
  a.context.fetchUsdCnyRate = async () => ({ rate: 7, date: "2026-09-05", fetchedAt: new Date().toISOString() });
  a.run(`state.settings.marketDataMode="snapshot";
    Object.assign(state.assets[0], { priceDate: "2026-09-03", priceUpdatedAt: new Date().toISOString(), dividendUpdatedAt: new Date().toISOString(), priceAttemptAt: new Date().toISOString(), dividendAttemptAt: new Date().toISOString() });
    lastAutoCheck = 0`);
  assert.equal(a.run("SNAPSHOT_POLL_MS"), 60000);
  assert.equal(a.run('automaticResourceDue(state.assets[0], "price")'), true);
  await a.run("maybeAutoRefresh()");
  assert.equal(quoteCalls, 1);
  a.run("lastAutoCheck = Date.now() - 1000");
  await a.run("maybeAutoRefresh()");
  assert.equal(quoteCalls, 1);
  a.run("lastAutoCheck = Date.now() - 60000");
  await a.run("maybeAutoRefresh()");
  assert.equal(quoteCalls, 2);
  a.run(`Object.assign(state.assets[0], { currentPrice: 56.27, priceDate: "2026-09-04", priceTradingDay: "2026-09-04", priceSource: "Nasdaq historical close", priceUpdatedAt: new Date().toISOString(), dividendUpdatedAt: new Date().toISOString() });
    lastAutoCheck = 0`);
  assert.equal(a.run('automaticResourceDue(state.assets[0], "price")'), false);
  await a.run("maybeAutoRefresh()");
  assert.equal(quoteCalls, 2);
});

test("direct mode keeps the 18 hour budget when the stored close is from a previous session", async () => {
  const a = app(fixture());
  let quoteCalls = 0;
  a.context.fetchAlphaQuote = async () => { quoteCalls += 1; return { price: 56.27, priceDate: "2026-09-04", tradingDay: "2026-09-04" }; };
  a.context.fetchUsdCnyRate = async () => ({ rate: 7, date: "2026-09-05", fetchedAt: new Date().toISOString() });
  a.run(`state.settings.marketDataMode="direct";
    Object.assign(state.assets[0], { priceDate: "2026-09-03", priceUpdatedAt: new Date().toISOString(), dividendUpdatedAt: new Date().toISOString(), priceAttemptAt: new Date().toISOString(), dividendAttemptAt: new Date().toISOString() });
    lastAutoCheck = 0`);
  assert.equal(a.run('automaticResourceDue(state.assets[0], "price")'), false);
  await a.run("maybeAutoRefresh()");
  assert.equal(quoteCalls, 0);
  assert.equal(a.run("state.assets[0].currentPrice"), 100);
});

test("manual price records the latest session date and a manual source", () => {
  const a = app(fixture());
  a.run(`Object.assign(state.assets[0], { currentPrice: 50, priceDate: "2026-09-03", priceSource: "Nasdaq historical close", priceUpdatedAt: "2026-09-03T20:00:00.000Z" });
    submitPrice({ preventDefault() {}, currentTarget: { fields: { assetId: "a", currentPrice: "56.5" } } })`);
  assert.equal(a.run("state.assets[0].currentPrice"), 56.5);
  assert.equal(a.run("state.assets[0].priceDate"), "2026-09-04");
  assert.equal(a.run("state.assets[0].priceTradingDay"), "2026-09-04");
  assert.equal(a.run("state.assets[0].priceSource"), "手动");
  const card = a.run("renderAssetCard(calculatePortfolio().positions[0])");
  assert.match(card, /手动价格 · 09\/04/);
  assert.doesNotMatch(card, /沿用上一交易日收盘价/);
  a.run(`Object.assign(state.assets[0], { currentPrice: 100, priceDate: "2026-09-03", priceTradingDay: "2026-09-03", priceSource: "Nasdaq historical close" });
    submitAsset({ preventDefault() {}, currentTarget: { fields: { assetId: "a", ticker: "TEST", apiSymbol: "TEST", name: "Test", assetType: "ETF", frequency: "monthly", role: "现金", manualDividendYieldPercent: "12", currentPrice: "100" } } })`);
  assert.equal(a.run("state.assets[0].priceSource"), "Nasdaq historical close");
  assert.equal(a.run("state.assets[0].priceDate"), "2026-09-03");
});

test("a prior-close refresh keeps confirmed dividends and the existing storage key", async () => {
  const a = app(fixture());
  a.context.fetchAlphaQuote = async () => ({ price: 100, tradingDay: "2026-09-03", priceDate: "2026-09-03", source: "Nasdaq historical close" });
  a.context.fetchAlphaDividends = async () => ({ dividends: [{ exDate: "2026-08-01", paymentDate: "2026-08-05", amount: 9 }], source: "Alpha Vantage Dividends" });
  a.context.fetchAlphaMonthlyAdjustedDividends = async () => ({ dividends: [] });
  a.context.fetchAlphaOverviewDividend = async () => ({ dividendYield: 0.12, dataDate: "2026-08-31", quality: "distribution_rate", yieldType: "Distribution Rate", coverage: "complete" });
  a.run(`state.transactions.push({ id: "recv", assetId: "a", type: "dividend", status: "received", date: "2026-08-01", exDate: "2026-08-01", netDividend: 42, grossDividend: 50, perShare: 0.5 });
    Object.assign(state.assets[0], { priceDate: "2026-09-03", manualDividendYieldPercent: null })`);
  const before = a.run('state.transactions.find((tx) => tx.id === "recv").netDividend');
  await a.run("updateAssetMarketData(state.assets[0])");
  assert.equal(before, 42);
  assert.equal(a.run('state.transactions.find((tx) => tx.id === "recv").netDividend'), 42);
  assert.equal(a.run('state.transactions.find((tx) => tx.id === "recv").status'), "received");
  a.run("saveState()");
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.equal(stored.transactions.find((tx) => tx.id === "recv").netDividend, 42);
  assert.equal(stored.transactions.filter((tx) => tx.type === "buy").length, 1);
  assert.equal(a.storage.has("tangping-dividend.v2"), false);
});

test("income chart year follows the calendar year instead of a fixed 2026", () => {
  const a = app(fixture());
  assert.equal(a.run("incomeChartYear()"), 2026);
  assert.equal(a.run("incomeChartYear(new Date(2027, 0, 3))"), 2027);
  assert.match(a.run("renderHome()"), /2026 年股息趋势/);
  assert.match(a.run("renderIncomeChart(monthlyIncomeData(2027), 1, 2027)"), /2027 年股息趋势/);
});

test("annual chart rolls over while open, retains past receipts and never writes the ledger", () => {
  const saved = fixture();
  saved.transactions.push(
    { id: "old", assetId: "a", type: "dividend", status: "received", date: "2025-12-31", netDividend: 20 },
    { id: "dec", assetId: "a", type: "dividend", status: "received", date: "2026-12-31", netDividend: 50 },
  );
  const a = app(saved, { now: "2026-12-31T23:59:59" });
  const original = a.storage.get("tangping-dividend.v1");
  const ledger = a.run("JSON.stringify(state.transactions)");
  const annualForecast = a.run("calculatePortfolio().totals.annualForecast");
  assert.match(a.run("renderHome()"), /data-chart-year="2026"/);
  assert.equal(a.run("monthlyIncomeData(2026).received[11]"), 50);
  assert.equal(a.run("selectIncomeYear(2025)"), true);
  assert.match(a.run("renderHome()"), /data-chart-year="2025"/);
  assert.equal(a.run("monthlyIncomeData(2025).forecast.reduce((a,b)=>a+b,0)"), 0);
  a.run("selectedIncomeMonth=11");
  a.setNow("2027-01-01T00:00:00");
  let renders = 0;
  a.context.render = () => { renders++; a.run("renderHome()"); };
  a.run('modal={type:"asset"};refreshIncomeChartYear()');
  assert.equal(renders, 0, "midnight must not replace an open form");
  a.run("modal=null;refreshIncomeChartYear()");
  assert.equal(renders, 1);
  assert.equal(a.run("selectedIncomeMonth"), null);
  assert.equal(a.run("displayedIncomeYear()"), 2027);
  assert.deepEqual(Array.from(a.run("incomeChartYears()")), [2027, 2026, 2025]);
  assert.equal(a.run("monthlyIncomeData(2027).received.reduce((a,b)=>a+b,0)"), 0);
  assert.ok(a.run("monthlyIncomeData(2027).forecast[0]") > 0);
  assert.equal(a.run("calculatePortfolio().totals.received"), 70);
  assert.equal(a.run("calculatePortfolio().totals.annualForecast"), annualForecast);
  assert.equal(a.run("selectIncomeYear(2026)"), true);
  assert.match(a.run("renderHome()"), /data-chart-year="2026"/);
  assert.equal(a.run("monthlyIncomeData(2026).received[11]"), 50);
  assert.equal(a.run("monthlyIncomeData(2026).forecast.reduce((a,b)=>a+b,0)"), 0);
  assert.equal(a.run("selectIncomeYear(2099)"), false);
  assert.equal(a.storage.get("tangping-dividend.v1"), original);
  assert.equal(a.run("JSON.stringify(state.transactions)"), ledger);
  a.setNow("2028-01-01T00:00:00");
  a.run("refreshIncomeChartYear()");
  assert.equal(a.run("displayedIncomeYear()"), 2028);
});

test("January receipts use the payment year, and history remains visible after selling all holdings", () => {
  const saved = fixture();
  saved.transactions.push(
    { id: "dec", assetId: "a", type: "dividend", status: "received", date: "2026-12-31", netDividend: 50 },
    { id: "jan", assetId: "a", type: "dividend", status: "received", date: "2027-01-02", actualDate: "2027-01-02", exDate: "2026-12-29", paymentDate: "2027-01-02", netDividend: 60 },
    { id: "sell", assetId: "a", type: "sell", date: "2027-01-03", shares: 100, price: 100 },
  );
  const a = app(saved, { now: "2027-01-04T12:00:00" });
  assert.equal(a.run("monthlyIncomeData(2027).received[0]"), 60);
  assert.equal(a.run("monthlyIncomeData(2026).received[11]"), 50);
  assert.equal(a.run("monthlyIncomeData(2027).forecast.reduce((a,b)=>a+b,0)"), 0);
  assert.match(a.run("renderHome()"), /暂无持仓/);
  assert.match(a.run("renderHome()"), /data-chart-year="2027"/);
  assert.equal(a.run("selectIncomeYear(2026)"), true);
  assert.match(a.run("renderHome()"), /data-chart-year="2026"/);
});

test("different published yield types stay labeled separately", () => {
  const a = app(fixture());
  a.run(`state.assets[0].manualDividendYieldPercent = null;
    Object.assign(state.assets[0], { dividendRate: 0.1428, dividendRateDate: "2026-08-31", dividendRateKind: "distribution_rate", dividendRateYieldType: "Distribution Rate", dividendCoverage: "complete" });
    state.assets.push({ id: "s", ticker: "SCHD", frequency: "quarterly", currentPrice: 33.04, priceDate: "2026-09-04", manualDividendYieldPercent: null, dividendRate: 0.0319, dividendRateDate: "2026-06-24", dividendRateKind: "ttm_distribution_yield", dividendRateYieldType: "TTM Distribution Yield", dividendCoverage: "complete", remoteDividends: [] });
    state.transactions.push({ assetId: "s", type: "buy", date: "2026-01-01", shares: 10, price: 30 })`);
  const home = a.run("renderHome()");
  assert.doesNotMatch(home, /各标的口径不同，不是统一股息率/);
  assert.match(home, /预期现金流\/市值/);
  assert.doesNotMatch(home, /价格股息率|成本股息率/);
  assert.match(a.run("renderAssetCard(calculatePortfolio().positions[0])"), /Distribution Rate · 08\/31/);
  assert.match(a.run("renderAssetCard(calculatePortfolio().positions[1])"), /TTM Distribution Yield · 06\/24/);
});


test("a newly published snapshot refreshes already aligned closes without waiting 18 hours", async () => {
  const a = app(fixture()); let version = "first"; let calls = 0;
  a.context.refreshSnapshot = async () => version;
  a.context.fetchAlphaQuote = async () => ({ price: ++calls + 100, priceDate: "2026-09-04", tradingDay: "2026-09-04", source: "test", fetchedAt: new Date().toISOString() });
  a.context.fetchAlphaDividends = async () => ({ dividends: [{exDate:"2026-09-01",amount:1}], source: "test" });
  a.context.fetchAlphaOverviewDividend = async () => ({ dividendYield: .12, coverage: "complete" });
  a.context.fetchAlphaMonthlyAdjustedDividends = async () => ({ dividends: [] });
  a.context.fetchUsdCnyRate = async () => ({ rate: 7, date: "2026-09-05", fetchedAt: new Date().toISOString() });
  a.run('state.settings.marketDataMode="snapshot"');
  await a.run('maybeAutoRefresh()'); assert.equal(calls, 1);
  a.run('lastAutoCheck=0'); await a.run('maybeAutoRefresh()'); assert.equal(calls, 1);
  version = "second";
  a.run('lastAutoCheck=0'); await a.run('maybeAutoRefresh()'); assert.equal(calls, 2);
  assert.equal(a.run('state.assets[0].currentPrice'), 102);
});

test("a lagging snapshot cannot replace a newer verified close or claim full price success", async () => {
  const a = app(fixture());
  a.context.fetchAlphaQuote = async () => ({ price: 1, priceDate: "2026-09-03", tradingDay: "2026-09-03" });
  a.context.fetchAlphaDividends = async () => ({ dividends: [{exDate:"2026-09-01",amount:1}], source: "test" });
  a.context.fetchAlphaOverviewDividend = async () => ({ dividendYield: .12, coverage: "complete" });
  a.context.fetchAlphaMonthlyAdjustedDividends = async () => ({ dividends: [] });
  a.context.fetchUsdCnyRate = async () => ({ rate: 7, date: "2026-09-05", fetchedAt: new Date().toISOString() });
  await a.run('refreshAllData()');
  assert.equal(a.run('state.assets[0].currentPrice'), 100);
  assert.equal(a.run('state.assets[0].priceDate'), "2026-09-04");
  assert.match(a.run('state.settings.lastMarketRefreshMessage'), /快照较旧/);
});


test("XQQI migration preserves original ledger and backup and runs only once", () => {
  const saved = fixture(); saved.migrations = { schd: true, gpiq: true, gpix: true };
  saved.assets[0].dividendTaxPercent = 10;
  const a = app(saved);
  a.storage.set("tangping-dividend.backup-before-delete", "original-backup");
  assert.equal(a.run("stateNeedsMigration"), true);
  a.run("saveState()");
  const migrated = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.deepEqual(migrated.transactions, saved.transactions);
  for (const [key, value] of Object.entries(saved.assets[0])) assert.deepEqual(migrated.assets[0][key], value);
  assert.equal(migrated.settings.customSetting, "keep");
  assert.equal(migrated.assets.filter(row => row.ticker === "XQQI").length, 1);
  assert.equal(migrated.assets.filter(row => row.ticker === "CHPY").length, 1);
  assert.equal(migrated.assets.filter(row => row.ticker === "TDAQ").length, 1);
  assert.equal(a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "XQQI").shares'), 0);
  assert.equal(a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "CHPY").shares'), 0);
  assert.equal(a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "TDAQ").shares'), 0);
  const again = app(migrated); again.run("saveState()");
  assert.deepEqual(JSON.parse(again.storage.get("tangping-dividend.v1")), migrated);
  assert.equal(a.storage.get("tangping-dividend.backup-before-delete"), "original-backup");
  migrated.assets = migrated.assets.filter(row => row.ticker !== "XQQI");
  assert.equal(app(migrated).run('state.assets.some(a => a.ticker === "XQQI")'), false);
});
test("manually added XQQI is recognized by normalized ticker or API symbol without changing its ID", () => {
  for (const fields of [{ticker:" xqqi "}, {ticker:"Custom", apiSymbol:"XQQI"}]) {
    const saved = fixture(); saved.migrations = { schd: true, gpiq: true, gpix: true };
    Object.assign(saved.assets[0], fields);
    const a = app(saved);
    assert.equal(a.run("state.assets.length"), 3);
    assert.equal(a.run("state.assets[0].id"), "a");
    assert.equal(a.run("state.transactions[0].assetId"), "a");
    assert.equal(a.run('state.assets.filter(asset => asset.ticker === "CHPY").length'), 1);
    assert.equal(a.run('state.assets.filter(asset => asset.ticker === "TDAQ").length'), 1);
  }
});
test("XQQI buys, sells and editable tax affect forecasts, never confirmed receipts", () => {
  const a = app();
  a.run(`const x = state.assets.find(a => a.ticker === "XQQI"); x.id="x";
    Object.assign(x, {currentPrice:50,priceDate:"2026-09-04",priceSource:"test",dividendRate:.2,dividendTaxPercent:10});
    state.transactions.push({id:"xb",assetId:"x",type:"buy",date:"2026-01-01",shares:10,price:40},
    {id:"xr",assetId:"x",type:"dividend",status:"received",date:"2026-04-01",grossDividend:10,netDividend:7,shareCount:10});`);
  const item = a.run('calculatePortfolio().positions.find(p=>p.asset.id==="x")');
  assert.equal(item.shares, 10); assert.equal(item.cost, 400); assert.equal(item.marketValue, 500);
  assert.equal(item.annualGross, 100); assert.equal(item.annualForecast, 90); assert.equal(item.receivedDividends, 7);
  const before = a.run("JSON.stringify(state.transactions)");
  a.run('x.dividendTaxPercent=20');
  assert.equal(a.run('calculatePortfolio().positions.find(p=>p.asset.id==="x").annualGross'),100);
  assert.equal(a.run('calculatePortfolio().positions.find(p=>p.asset.id==="x").annualForecast'),80);
  assert.equal(a.run("JSON.stringify(state.transactions)"), before);
  a.run('state.transactions.push({assetId:"x",type:"sell",date:"2026-09-01",shares:4,price:50})');
  assert.equal(a.run('calculatePortfolio().positions.find(p=>p.asset.id==="x").shares'),6);
  assert.equal(a.run('calculatePortfolio().positions.find(p=>p.asset.id==="x").annualGross'),60);
  assert.equal(a.run('calculatePortfolio().positions.find(p=>p.asset.id==="x").annualForecast'),48);
});

test("legacy four-ETF storage gains a zero XQQI holding and keeps the ledger", () => {
  const saved = {
    version: 1,
    settings: { displayCurrency: "USD", exchangeRate: 7.1, monthlyGoal: 1800, customSetting: "keep", theme: "dark" },
    assets: ["QQQI", "SPYI", "QNDX", "SCHD"].map((ticker, index) => ({ id: ticker, ticker, name: `${ticker} name`, currentPrice: 10 + index, priceDate: "2026-09-04", manualDividendYieldPercent: null, remoteDividends: [{ exDate: "2026-08-01", amount: 0.5 }] })),
    transactions: ["QQQI", "SPYI", "QNDX", "SCHD"].map((ticker) => ({ id: `buy-${ticker}`, assetId: ticker, type: "buy", date: "2026-01-02", shares: 3, price: 20 })),
  };
  const before = structuredClone(saved);
  const a = app(saved);
  assert.equal(a.run("stateNeedsMigration"), true);
  a.run("saveState()");
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.equal(a.storage.has("tangping-dividend.v7"), false);
  assert.deepEqual(stored.transactions, before.transactions);
  assert.equal(stored.settings.customSetting, "keep");
  assert.equal(stored.settings.monthlyGoal, 1800);
  assert.equal(stored.settings.theme, "dark");
  for (const asset of before.assets) {
    const next = stored.assets.find((row) => row.id === asset.id);
    for (const [key, value] of Object.entries(asset)) assert.deepEqual(next[key], value);
  }
  const xqqi = stored.assets.find((row) => row.ticker === "XQQI");
  assert.equal(xqqi.currentPrice, 0);
  assert.equal(a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "XQQI").shares'), 0);
  assert.deepEqual(stored.assets.filter((row) => !["XQQI","CHPY","TDAQ","GPIQ","GPIX"].includes(row.ticker)).map((row) => row.ticker), ["QQQI", "SPYI", "QNDX", "SCHD"]);
  assert.equal(stored.assets.find((row) => row.ticker === "CHPY").currentPrice, 0);
  assert.equal(stored.assets.find((row) => row.ticker === "CHPY").frequency, "weekly");
  assert.equal(stored.assets.find((row) => row.ticker === "TDAQ").currentPrice, 0);
  assert.equal(stored.assets.find((row) => row.ticker === "TDAQ").frequency, "monthly");
});

test("a missing session change stays blank and a real zero still renders", async () => {
  const a = app(fixture());
  a.context.fetchAlphaQuote = async () => ({ price: 54, priceDate: "2026-09-04", tradingDay: "2026-09-04", source: "Alpha Vantage EOD", fetchedAt: "2026-09-04T20:00:00.000Z", change: null, changePercent: null });
  a.context.fetchAlphaDividends = async () => ({ dividends: [{ exDate: "2026-09-01", amount: 1 }], source: "test", fetchedAt: "2026-09-04T20:00:00.000Z", quality: "exact" });
  a.context.fetchAlphaMonthlyAdjustedDividends = async () => ({ dividends: [], source: "test" });
  a.context.fetchAlphaOverviewDividend = async () => ({ dividendYield: 0.14, annualDividendPerShare: 0, dataDate: "2026-08-31", source: "test", quality: "distribution_rate", yieldType: "distribution_rate", coverage: "complete" });
  await a.run("updateAssetMarketData(state.assets[0])");
  assert.equal(a.run("state.assets[0].priceChange"), null);
  assert.equal(a.run("state.assets[0].changePercent"), null);
  assert.equal(a.run("formatPriceChange(state.assets[0])"), "");
  assert.doesNotMatch(a.run("renderAssetCard(calculatePortfolio().positions[0])"), /price-change|0\.00 \(0\.00%\)/);
  a.run('Object.assign(state.assets[0], { priceChange: 0, changePercent: 0 })');
  assert.equal(a.run("formatPriceChange(state.assets[0])"), "0.00 (0.00%)");
  a.run('Object.assign(state.assets[0], { priceChange: 0.7, changePercent: 0.014623 })');
  assert.equal(a.run("formatPriceChange(state.assets[0])"), "+0.70 (+1.46%)");
  assert.equal(a.run("state.transactions[0].id"), "b");
  assert.equal(a.run("state.assets[0].currentPrice"), 54);
});

test("XQQI quote refresh, distributions, tax edit and zero-share display", async () => {
  const saved = fixture();
  saved.migrations = { schd: true, gpiq: true, gpix: true };
  const a = app(saved);
  const original = JSON.parse(JSON.stringify(saved.assets[0]));
  a.context.fetchAlphaQuote = async (symbol) => symbol === "XQQI"
    ? { price: 48.57, priceDate: "2026-09-04", tradingDay: "2026-09-04", source: "Nasdaq historical close", fetchedAt: "2026-09-04T20:00:00.000Z", change: 0.7, changePercent: 0.014623, history: [{ date: "2026-09-04", close: 48.57 }, { date: "2026-09-03", close: 47.87 }] }
    : { price: 54, priceDate: "2026-09-04", tradingDay: "2026-09-04", source: "test", fetchedAt: "2026-09-04T20:00:00.000Z" };
  a.context.fetchAlphaDividends = async () => ({ dividends: [
    { exDate: "2026-08-05", declarationDate: "2026-08-04", recordDate: "2026-08-05", paymentDate: "2026-08-07", amount: 0.8236 },
    { exDate: "2026-10-07", declarationDate: "2026-10-06", recordDate: "2026-10-07", paymentDate: "2026-10-09", amount: 0.8823 },
  ], source: "NEOS official Distribution History", fetchedAt: "2026-09-04T20:00:00.000Z", quality: "exact" });
  a.context.fetchAlphaMonthlyAdjustedDividends = async () => { throw new Error("no monthly estimate"); };
  a.context.fetchAlphaOverviewDividend = async () => ({ dividendYield: 0.2104, annualDividendPerShare: 0, dataDate: "2026-09-30", source: "NEOS official Distribution Rate", quality: "distribution_rate", yieldType: "distribution_rate", coverage: "complete", fetchedAt: "2026-09-04T20:00:00.000Z" });
  await a.run('updateAssetMarketData(state.assets.find(asset => asset.ticker === "XQQI"))');
  const zero = a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "XQQI")');
  assert.equal(zero.shares, 0);
  assert.equal(zero.asset.currentPrice, 48.57);
  assert.equal(zero.asset.priceUpdatedAt, "2026-09-04T20:00:00.000Z");
  assert.equal(zero.asset.remoteDividends.length, 2);
  assert.equal(zero.annualGross, 0);
  assert.equal(zero.annualForecast, 0);
  const card = a.run('renderAssetCard(calculatePortfolio().positions.find(p => p.asset.ticker === "XQQI"))');
  assert.match(card, /\$48\.57/);
  assert.match(card, /\+0\.70 \(\+1\.46%\)/);
  assert.match(card, /0 股/);
  assert.match(card, /已公布派息 2 笔/);
  assert.match(card, /\$0\.8823/);
  assert.match(card, /宣布 2026-10-06/);
  assert.match(card, /登记 2026-10-07/);
  assert.doesNotMatch(card, /19-23|19%–23%/);
  a.run(`const x = state.assets.find(asset => asset.ticker === "XQQI");
    state.transactions.push({ id: "buy-x", assetId: x.id, type: "buy", date: "2026-02-01", shares: 10, price: 49 });
    syncDeclaredDividendTransactions(x);`);
  const booked = a.run('state.transactions.find(tx => tx.assetId === state.assets.find(asset => asset.ticker === "XQQI").id && tx.exDate === "2026-08-05")');
  assert.equal(booked.status, "received");
  assert.equal(booked.paymentDate, "2026-08-07");
  assert.equal(booked.perShare, 0.8236);
  assert.equal(booked.grossDividend, 8.24);
  assert.equal(booked.taxAndFees, 0.82);
  assert.equal(booked.netDividend, 7.42);
  assert.equal(booked.autoWithheld, true);
  assert.equal(a.run("getPendingDividendTransactions().length"), 0);
  const future = a.run('state.transactions.find(tx => tx.exDate === "2026-10-07")');
  assert.equal(future.status, "announced");
  assert.equal(future.isEstimatedNet, true);
  assert.equal(a.run('getPendingDividendTransactions().some(tx => tx.exDate === "2026-10-07")'), false);
  a.run(`submitAsset({ preventDefault() {}, currentTarget: { fields: { assetId: state.assets.find(asset => asset.ticker === "XQQI").id, ticker: "XQQI", apiSymbol: "XQQI", name: "NEOS Boosted Nasdaq-100 High Income ETF", assetType: "ETF", frequency: "monthly", role: "高现金流", manualDividendYieldPercent: "", dividendTaxPercent: "10", currentPrice: "48.57" } } })`);
  const held = a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "XQQI")');
  assert.equal(held.shares, 10);
  assert.equal(held.cost, 490);
  assert.equal(Number(held.marketValue.toFixed(2)), 485.7);
  assert.equal(Number(held.pnl.toFixed(2)), -4.3);
  assert.equal(held.asset.dividendTaxPercent, 10);
  assert.equal(Number(held.annualGross.toFixed(2)), Number((485.7 * 0.2104).toFixed(2)));
  assert.equal(Number(held.annualForecast.toFixed(2)), Number((held.annualGross * 0.9).toFixed(2)));
  const chart = a.run("monthlyIncomeData(2026)");
  assert.equal(chart.received[7], 7.42);
  assert.equal(chart.announced[7], 0);
  assert.ok(chart.forecast.reduce((sum, value) => sum + value, 0) > 0);
  assert.match(a.run('renderEvent(state.transactions.find(tx => tx.exDate === "2026-08-05"))'), /股息到账/);
  a.context.fetchAlphaQuote = async () => { throw new Error("offline"); };
  a.context.fetchAlphaDividends = async () => { throw new Error("offline"); };
  a.context.fetchAlphaOverviewDividend = async () => { throw new Error("offline"); };
  await assert.rejects(a.run('updateAssetMarketData(state.assets.find(asset => asset.ticker === "XQQI"))'));
  assert.equal(a.run('state.assets.find(asset => asset.ticker === "XQQI").currentPrice'), 48.57);
  assert.equal(a.run('state.assets.find(asset => asset.ticker === "XQQI").priceUpdatedAt'), "2026-09-04T20:00:00.000Z");
  assert.equal(a.run('state.assets.find(asset => asset.ticker === "XQQI").remoteDividends').length, 2);
  assert.equal(a.run('state.assets.find(asset => asset.id === "a").ticker'), original.ticker);
  assert.equal(a.run('state.assets.find(asset => asset.id === "a").currentPrice'), original.currentPrice);
  assert.equal(a.run('state.transactions.filter(tx => tx.assetId === "a").map(tx => tx.id).join(",")'), "b");
});

test("a shorter snapshot keeps holdings, custom milestones, older dividends and confirmed receipt amounts", () => {
  const saved = fixture();
  saved.settings.freedomMilestones = [
    { id: "insurance", name: "保费自定义", amountCny: 1000 },
    { id: "meals", name: "三餐自由", amountCny: 2500 },
    { id: "semi-retired", name: "半步退休", amountCny: 6000 },
    { id: "journey", name: "诗和远方", amountCny: 12000 },
    { id: "life", name: "人生自由", amountCny: 20000 },
  ];
  saved.assets[0].remoteDividends = [
    { exDate: "2026-08-01", amount: 0.5, paymentDate: "2026-08-05" },
    { exDate: "2026-09-01", amount: 0.7, paymentDate: "2026-09-05" },
  ];
  saved.transactions.push({ id: "recv", assetId: "a", type: "dividend", status: "received", date: "2026-08-05", exDate: "2026-08-01", netDividend: 42, grossDividend: 50, perShare: 0.5, shareCount: 100 });
  const a = app(saved);
  a.run(`state.assets[0].remoteDividends = mergeSnapshotDividendHistory(state.assets[0].remoteDividends, [{ exDate: "2026-09-01", amount: 0.71, paymentDate: "2026-09-05" }, { exDate: "2026-12-02", amount: "" }]);
    syncDeclaredDividendTransactions(state.assets[0]); saveState();`);
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.equal(stored.assets[0].currentPrice, 100);
  assert.equal(stored.transactions.find((tx) => tx.id === "b").shares, 100);
  assert.equal(stored.settings.freedomMilestones[0].name, "保费自定义");
  assert.equal(stored.assets[0].remoteDividends.find((row) => row.exDate === "2026-08-01").amount, 0.5);
  assert.equal(stored.assets[0].remoteDividends.some((row) => row.exDate === "2026-12-02"), false);
  assert.equal(stored.assets[0].remoteDividends.find((row) => row.exDate === "2026-09-01").amount, 0.71);
  const receipt = stored.transactions.find((tx) => tx.id === "recv");
  assert.equal(receipt.status, "received");
  assert.equal(receipt.netDividend, 42);
  assert.equal(receipt.perShare, 0.5);
});

test("CHPY upgrade stores one local pre-migration copy and restore keeps the original ledger", () => {
  const saved = {
    version: 1,
    migrations: { xqqi: true },
    settings: { displayCurrency: "CNY", exchangeRate: 7.1, monthlyGoal: 1800, customSetting: "keep", alphaVantageApiKey: "TEST-ONLY", theme: "dark" },
    assets: ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI"].map((ticker, index) => ({ id: ticker, ticker, name: `${ticker} name`, frequency: index < 3 ? "monthly" : "quarterly", currentPrice: 10 + index, priceDate: "2026-11-11", remoteDividends: [{ exDate: "2026-08-01", amount: 0.5 }] })),
    transactions: ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI"].map((ticker) => ({ id: `buy-${ticker}`, assetId: ticker, type: "buy", date: "2026-01-02", shares: 3, price: 20 })),
  };
  const raw = JSON.stringify(saved);
  const a = app(saved);
  assert.equal(a.run("stateNeedsMigration"), true);
  a.run("saveState()");
  const backup = JSON.parse(a.storage.get("tangping-dividend.backup-before-upgrade"));
  assert.equal(backup.migration, "tdaq");
  assert.equal(backup.raw, raw);
  assert.equal(a.storage.get("tangping-dividend.backup-before-delete") || null, null);
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.equal(stored.assets.find((row) => row.ticker === "CHPY").frequency, "weekly");
  assert.equal(stored.assets.find((row) => row.ticker === "CHPY").currentPrice, 0);
  assert.equal(stored.assets.find((row) => row.ticker === "TDAQ").frequency, "monthly");
  assert.equal(stored.assets.find((row) => row.ticker === "TDAQ").currentPrice, 0);
  assert.equal(stored.assets.find((row) => row.ticker === "TDAQ").name, "TappAlpha Innovation 100 Growth & Daily Income ETF");
  assert.deepEqual(stored.transactions, saved.transactions);
  for (const asset of saved.assets) assert.equal(stored.assets.find((row) => row.id === asset.id).currentPrice, asset.currentPrice);
  a.run("state = loadState(); if (stateNeedsMigration) saveState();");
  assert.equal(JSON.parse(a.storage.get("tangping-dividend.backup-before-upgrade")).raw, raw);
  a.run("restoreUpgradeBackup()");
  const restored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.deepEqual(restored.transactions, saved.transactions);
  assert.equal(restored.settings.customSetting, "keep");
  assert.equal(restored.settings.exchangeRate, 7.1);
  assert.equal(JSON.parse(a.storage.get("tangping-dividend.backup-before-upgrade")).raw, raw);
  assert.equal(restored.assets.find((row) => row.ticker === "QQQI").id, "QQQI");
  const removed = structuredClone(stored);
  removed.assets = removed.assets.filter((row) => row.ticker !== "CHPY");
  assert.equal(app(removed).run('state.assets.some(asset => asset.ticker === "CHPY")'), false);
});

test("CHPY weekly cash uses pay dates, entitled shares, and does not double-count a confirmation", () => {
  const pays = [
    ["2026-09-03", "2026-09-02", 0.51],
    ["2026-09-10", "2026-09-09", 0.52],
    ["2026-09-17", "2026-09-16", 0.53],
    ["2026-09-24", "2026-09-23", 0.54],
    ["2026-10-01", "2026-09-30", 0.5385],
    ["2026-10-08", "2026-10-07", 0.58],
    ["2026-10-15", "2026-10-14", 0.51],
    ["2026-10-22", "2026-10-21", 0.47],
    ["2026-10-29", "2026-10-28", 0.46],
  ];
  const saved = fixture();
  saved.settings.exchangeRate = 7;
  saved.settings.displayCurrency = "CNY";
  saved.assets = [{
    id: "chpy", ticker: "CHPY", apiSymbol: "CHPY", name: "YieldMax Semiconductor Portfolio Option Income ETF", frequency: "weekly",
    currentPrice: 55.07, priceDate: "2026-11-11", priceSource: "Nasdaq historical close", manualDividendYieldPercent: null,
    dividendRate: null, dividendCoverage: "estimate", remoteDividends: [
      ...pays.map(([paymentDate, exDate, amount]) => ({ exDate, paymentDate, recordDate: exDate, declarationDate: exDate, amount })),
      { exDate: "2026-11-19", paymentDate: "2026-11-20", amount: "" },
    ],
  }];
  saved.transactions = [
    { id: "buy-1", assetId: "chpy", type: "buy", date: "2026-09-01", shares: 10, price: 50 },
    { id: "sell-1", assetId: "chpy", type: "sell", date: "2026-09-20", shares: 2, price: 51 },
    { id: "buy-ex", assetId: "chpy", type: "buy", date: "2026-09-30", shares: 5, price: 52 },
  ];
  const a = app(saved, { now: "2026-11-12T12:00:00Z" });
  const before = a.run("state.transactions.length");
  a.run('syncDeclaredDividendTransactions(state.assets[0]); syncDeclaredDividendTransactions(state.assets[0]);');
  const rows = a.run('state.transactions.filter(tx => tx.type === "dividend")');
  assert.equal(rows.length, 9);
  assert.equal(a.run("state.transactions.length"), before + 9);
  const crossed = rows.find((row) => row.exDate === "2026-09-30");
  assert.equal(crossed.paymentDate, "2026-10-01");
  assert.equal(crossed.date, "2026-10-01");
  assert.equal(crossed.shareCount, 8);
  assert.equal(crossed.grossDividend, 4.31);
  assert.equal(crossed.taxAndFees, 0.43);
  assert.equal(crossed.netDividend, 3.88);
  assert.equal(crossed.status, "received");
  assert.equal(crossed.autoWithheld, true);
  assert.equal(rows.some((row) => row.exDate === "2026-11-19"), false);
  assert.equal(rows.filter((row) => row.status === "received").length, 9);
  a.run(`const tx = state.transactions.find(row => row.exDate === "2026-09-30");
    confirmDividendRecord(tx, { actualDate: "2026-10-01", grossDividend: "4.31", taxAndFees: "1.08", netDividend: "3.23", note: "券商到账" });
    confirmDividendRecord(tx, { actualDate: "2026-10-01", grossDividend: "4.31", taxAndFees: "1.08", netDividend: "3.23", note: "券商到账" });
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const confirmed = a.run('state.transactions.filter(tx => tx.exDate === "2026-09-30")');
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0].status, "received");
  assert.equal(confirmed[0].netDividend, 3.23);
  assert.equal(confirmed[0].grossDividend, 4.31);
  const chart = a.run("monthlyIncomeData(2026)");
  const september = rows.filter((row) => String(row.date).startsWith("2026-09"));
  const october = a.run('state.transactions.filter(tx => tx.type === "dividend" && String(tx.date).startsWith("2026-10"))');
  assert.equal(september.length, 4);
  assert.equal(october.length, 5);
  assert.equal(Number(chart.received[8].toFixed(2)), 17.93);
  assert.equal(Number(chart.received[9].toFixed(2)), 26.87);
  assert.equal(chart.announced[8], 0);
  assert.equal(chart.announced[9], 0);
  assert.equal(a.run('state.transactions.filter(tx => tx.status === "forecast").length'), 0);
  const position = a.run('calculatePortfolio().positions.find(item => item.asset.ticker === "CHPY")');
  assert.equal(position.shares, 13);
  assert.equal(Number(position.receivedDividends.toFixed(2)), 44.80);
  assert.match(a.run('money(calculatePortfolio().positions.find(item => item.asset.ticker === "CHPY").receivedDividends)'), /¥|CNY/);
  assert.match(a.run('renderAssetCard(calculatePortfolio().positions.find(item => item.asset.ticker === "CHPY"))'), /样本不足一年/);
  assert.equal(Number(a.run('getForwardDividendPerShare(state.assets[0])').toFixed(4)), Number((pays.slice(0, 13).reduce((sum, row) => sum + row[2], 0) / pays.length * 52).toFixed(4)));
});

test("weekly forecast counts four- and five-payment months without writing announcements", () => {
  const saved = fixture();
  saved.assets = [{
    id: "chpy", ticker: "CHPY", frequency: "weekly", currentPrice: 100, priceDate: "2026-01-02", priceSource: "test",
    manualDividendYieldPercent: null, dividendRate: 0.52, dividendRateDate: "2026-01-02", dividendRateKind: "rolling_weekly_estimate",
    dividendRateYieldType: "滚动周派息年化（样本不足一年）", dividendCoverage: "estimate",
    remoteDividends: ["2025-12-04", "2025-12-11", "2025-12-18", "2025-12-25"].map((paymentDate) => ({ exDate: paymentDate, paymentDate, amount: 1 })),
  }];
  saved.transactions = [{ id: "buy", assetId: "chpy", type: "buy", date: "2025-12-01", shares: 10, price: 40 }];
  const a = app(saved, { now: "2026-01-01T12:00:00Z" });
  const ledger = a.run("JSON.stringify(state.transactions)");
  const chart = a.run("monthlyIncomeData(2026)");
  assert.equal(a.run("JSON.stringify(state.transactions)"), ledger);
  const annual = a.run('calculatePortfolio().positions[0].annualForecast');
  assert.equal(chart.forecast[0], annual / 52 * 5);
  assert.equal(chart.forecast[1], annual / 52 * 4);
  assert.notEqual(chart.forecast[0], annual / 12);
  assert.match(a.run("renderHome()"), /样本不足一年/);
  assert.match(a.run("renderIncomeChart(monthlyIncomeData(2026), 1)"), /1月/);
});


function homeMarketApp({ date = "2026-11-23", emptyHoldings = true } = {}) {
  const a = app(undefined, { now: "2026-11-24T01:30:00Z" });
  a.context.latestCompletedUsTradingSession = () => ({ date: "2026-11-23" });
  a.run(`state.assets.forEach(asset => Object.assign(asset, {
    currentPrice: 100, priceDate: "${date}", priceTradingDay: "${date}", priceSource: "test close",
    priceUpdatedAt: "2026-11-12T00:00:00Z", dividendUpdatedAt: "2026-11-12T00:00:00Z",
    dividendLastError: "old dividend metadata", dividendRateStale: true
  })); state.settings.lastMarketRefreshAt="2026-11-12T00:00:00Z";
  state.settings.lastMarketRefreshMessage="行情暂未更新，继续使用上次数据";`);
  if (!emptyHoldings) a.run('state.transactions.push({assetId:state.assets[0].id,type:"buy",date:"2026-01-01",shares:1,price:90})');
  return a;
}
test("home fresh close date ignores old dividend/price-fetch/global metadata without hiding dividend warnings", () => {
  const a = homeMarketApp({ emptyHoldings: false });
  assert.equal(a.run("marketStatusText()"), "行情收盘 2026-11-23");
  assert.match(a.run("renderHome()"), /行情收盘 2026-11-23/);
  assert.doesNotMatch(a.run("renderHome()"), /行情暂未更新|沿用上一交易日收盘价|2026-11-12/);
  assert.equal(a.run("state.assets[0].dividendRateStale"), true);
  assert.equal(a.run("state.assets[0].dividendLastError"), "old dividend metadata");
});
test("empty-holdings home has no sample date and derives seven-watchlist freshness separately", () => {
  const initial = app(undefined, { now: "2026-11-24T01:30:00Z" });
  initial.context.latestCompletedUsTradingSession = () => ({ date: "2026-11-23" });
  assert.match(initial.run("renderHome()"), /暂无持仓/);
  assert.equal(initial.run("marketStatusText()"), "行情收盘 —");
  assert.doesNotMatch(initial.run("renderHome()"), /2026-11-12|行情收盘 2026-11-23/);
  const a = homeMarketApp();
  assert.match(a.run("renderHome()"), /暂无持仓/);
  assert.match(a.run("renderHome()"), /行情收盘 2026-11-23/);
  assert.equal(a.run("state.transactions.length"), 0);
});
test("home removes the stale banner but retains actual mixed/missing/future dates and internal checks", () => {
  const a = homeMarketApp();
  a.run('state.assets[5].priceDate="2026-11-20";state.assets[5].priceTradingDay="2026-11-20";state.settings.lastMarketRefreshAt=new Date().toISOString()');
  assert.equal(a.run("marketStatusText()"), "行情收盘 2026-11-20 / 2026-11-23");
  assert.equal(a.run("hasLatestValidPrice(state.assets[5])"), false);
  assert.equal(a.run("usesPriorClose(state.assets[5])"), true);
  assert.match(a.run("renderMarketCaption()"), /已完成美国交易日 2026-11-23/);
  a.run('state.assets[0].currentPrice=0');
  assert.match(a.run("marketStatusText()"), /2026-11-20 \/ 2026-11-23 \/ —/);
  a.run('state.assets[1].priceDate="2026-11-24"');
  assert.match(a.run("marketStatusText()"), /2026-11-24/);
  assert.equal(a.run("hasLatestValidPrice(state.assets[1])"), false);
  assert.doesNotMatch(a.run("marketStatusText()"), /行情暂未更新|行情待更新|沿用上一交易日|正在核验|最新|已更新/);
});
test("offline old cache keeps honest date and provenance without replacing the removed home warning", () => {
  const a = homeMarketApp({ date: "2026-11-12" });
  a.run("refreshInProgress=true");
  assert.equal(a.run("marketStatusText()"), "行情收盘 2026-11-12");
  a.run("navigator.onLine=false");
  assert.equal(a.run("marketStatusText()"), "行情收盘 2026-11-12");
  assert.match(a.run("renderMarketCaption()"), /离线缓存日期.*已完成美国交易日 2026-11-23.*收盘 2026-11-12.*来源 test close/);
  assert.equal(a.run("usesPriorClose(state.assets[0])"), true);
  a.run('state.assets.forEach(asset=>asset.priceDate="2026-11-23")');
  assert.equal(a.run("marketStatusText()"), "行情收盘 2026-11-23");
});
test("startup old prices synchronize while old dividend metadata cannot re-poison home after tab return", async () => {
  const a = homeMarketApp({ date: "2026-11-12" });
  a.context.fetchAlphaQuote = async () => ({price:100,priceDate:"2026-11-23",tradingDay:"2026-11-23",source:"test close",fetchedAt:"2026-11-24T01:28:13Z"});
  a.context.fetchAlphaDividends = async () => ({dividends:[{exDate:"2026-11-04",amount:.5}],source:"test dividends",fetchedAt:"2026-11-12T00:00:00Z"});
  a.context.fetchAlphaOverviewDividend = async () => ({dividendYield:.12,dataDate:"2026-10-31",coverage:"complete",stale:true});
  a.context.fetchUsdCnyRate = async () => ({rate:7,date:"2026-11-23",fetchedAt:"2026-11-24T01:28:13Z"});
  await a.run("refreshAllData({automatic:true,snapshotChanged:true})");
  assert.equal(a.run("state.assets.every(asset=>asset.priceDate==='2026-11-23')"), true);
  assert.equal(a.run("marketStatusText()"), "行情收盘 2026-11-23");
  a.run('currentTab="portfolio";renderAssetCard(calculatePortfolio().positions[0]);currentTab="home"');
  assert.match(a.run("renderHome()"), /行情收盘 2026-11-23/);
  assert.doesNotMatch(a.run("renderHome()"), /行情暂未更新|沿用上一交易日收盘价|2026-11-12/);
  a.run("saveState()");
  const restored = app(JSON.parse(a.storage.get("tangping-dividend.v1")), {now:"2026-11-24T01:30:00Z"});
  restored.context.latestCompletedUsTradingSession = () => ({date:"2026-11-23"});
  assert.equal(restored.run("marketStatusText()"), "行情收盘 2026-11-23");
});

test("user-requested removal applies to every home caption state, never to protection checks", () => {
  for (const date of ["2026-11-12", "2026-11-20", "2026-11-23", "2026-11-24"]) {
    const a = homeMarketApp({date});
    for (const online of [true,false]) {
      a.context.navigator.onLine=online;
      for (const loading of [true,false]) {
        a.run(`refreshInProgress=${loading}`);
        const caption=a.run("renderMarketCaption()");
        assert.doesNotMatch(caption,/行情暂未更新|行情待更新|继续使用上次数据|沿用上一交易日收盘价|正在核验行情/);
        assert.match(caption,new RegExp(date));
      }
    }
    assert.equal(a.run("hasLatestValidPrice(state.assets[0])"),date==="2026-11-23");
  }
});

test("TDAQ upgrade stores one local pre-migration copy and restore keeps the original ledger", () => {
  const saved = {
    version: 1,
    migrations: { xqqi: true, chpy: true },
    settings: { displayCurrency: "CNY", exchangeRate: 7.1, monthlyGoal: 1800, customSetting: "keep", alphaVantageApiKey: "TEST-ONLY", theme: "dark" },
    assets: ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI", "CHPY"].map((ticker, index) => ({ id: ticker, ticker, name: `${ticker} name`, frequency: ticker === "CHPY" ? "weekly" : index < 3 ? "monthly" : "quarterly", currentPrice: 10 + index, priceDate: "2026-11-24", remoteDividends: [{ exDate: "2026-08-01", amount: 0.5 }] })),
    transactions: ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI", "CHPY"].map((ticker) => ({ id: `buy-${ticker}`, assetId: ticker, type: "buy", date: "2026-01-02", shares: 3, price: 20 })),
  };
  const raw = JSON.stringify(saved);
  const a = app(saved);
  assert.equal(a.run("stateNeedsMigration"), true);
  a.run("saveState()");
  const backup = JSON.parse(a.storage.get("tangping-dividend.backup-before-upgrade"));
  assert.equal(backup.migration, "tdaq");
  assert.equal(backup.raw, raw);
  assert.equal(a.storage.get("tangping-dividend.backup-before-delete") || null, null);
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  const tdaq = stored.assets.find((row) => row.ticker === "TDAQ");
  assert.equal(tdaq.frequency, "monthly");
  assert.equal(tdaq.currentPrice, 0);
  assert.equal(tdaq.role, "高现金流");
  assert.equal(tdaq.name, "TappAlpha Innovation 100 Growth & Daily Income ETF");
  assert.equal(a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "TDAQ").shares'), 0);
  assert.deepEqual(stored.transactions, saved.transactions);
  for (const asset of saved.assets) assert.equal(stored.assets.find((row) => row.id === asset.id).currentPrice, asset.currentPrice);
  a.run("state = loadState(); if (stateNeedsMigration) saveState();");
  assert.equal(JSON.parse(a.storage.get("tangping-dividend.backup-before-upgrade")).raw, raw);
  a.run("restoreUpgradeBackup()");
  const restored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.deepEqual(restored.transactions, saved.transactions);
  assert.equal(restored.settings.customSetting, "keep");
  assert.equal(restored.settings.exchangeRate, 7.1);
  assert.equal(JSON.parse(a.storage.get("tangping-dividend.backup-before-upgrade")).raw, raw);
  assert.equal(restored.assets.find((row) => row.ticker === "QQQI").id, "QQQI");
  const removed = structuredClone(stored);
  removed.assets = removed.assets.filter((row) => row.ticker !== "TDAQ");
  assert.equal(app(removed).run('state.assets.some(asset => asset.ticker === "TDAQ")'), false);
});

test("TDAQ monthly cash uses pay dates, entitled shares, calendar, and chart without weekly math", () => {
  const saved = fixture();
  saved.settings.exchangeRate = 7;
  saved.settings.displayCurrency = "CNY";
  saved.assets = [{
    id: "tdaq", ticker: "TDAQ", apiSymbol: "TDAQ", name: "TappAlpha Innovation 100 Growth & Daily Income ETF", frequency: "monthly",
    currentPrice: 22.99, priceDate: "2026-11-24", priceSource: "test", manualDividendYieldPercent: null,
    dividendRate: 0.1786, dividendRateDate: "2026-11-17", dividendRateKind: "distribution_rate", dividendRateYieldType: "Distribution Rate", dividendCoverage: "complete",
    remoteDividends: [
      { declarationDate: "2026-10-19", exDate: "2026-10-20", recordDate: "2026-10-20", paymentDate: "2026-10-21", amount: 0.38252 },
      { declarationDate: "2026-11-16", exDate: "2026-11-17", recordDate: "2026-11-17", paymentDate: "2026-11-18", amount: 0.35153 },
      { declarationDate: "2026-12-14", exDate: "2026-12-15", recordDate: "2026-12-15", paymentDate: "2026-12-16", amount: "" },
    ],
  }];
  saved.transactions = [
    { id: "buy-1", assetId: "tdaq", type: "buy", date: "2026-10-01", shares: 10, price: 23 },
    { id: "sell-1", assetId: "tdaq", type: "sell", date: "2026-10-20", shares: 2, price: 24 },
  ];
  const a = app(saved, { now: "2026-11-20T12:00:00Z" });
  a.run('syncDeclaredDividendTransactions(state.assets[0]); syncDeclaredDividendTransactions(state.assets[0]);');
  const rows = a.run('state.transactions.filter(tx => tx.type === "dividend")');
  assert.equal(rows.length, 2);
  const october = rows.find((tx) => tx.exDate === "2026-10-20");
  const november = rows.find((tx) => tx.exDate === "2026-11-17");
  assert.equal(october.paymentDate, "2026-10-21");
  assert.equal(october.shareCount, 10);
  assert.equal(Number(october.perShare), 0.38252);
  assert.equal(november.paymentDate, "2026-11-18");
  assert.equal(november.shareCount, 8);
  assert.equal(a.run('state.transactions.some(tx => tx.exDate === "2026-12-15")'), false);
  const chart = a.run("monthlyIncomeData(2026)");
  assert.equal(october.status, "received");
  assert.equal(october.autoWithheld, true);
  assert.equal(october.grossDividend, 3.83);
  assert.equal(october.taxAndFees, 0.38);
  assert.equal(october.netDividend, 3.45);
  assert.equal(november.status, "received");
  assert.equal(november.netDividend, 2.53);
  assert.equal(chart.received[9], 3.45);
  assert.equal(chart.received[10], 2.53);
  assert.equal(chart.announced[9], 0);
  assert.equal(chart.announced[10], 0);
  assert.equal(chart.announced[11], 0);
  const annual = a.run('calculatePortfolio().positions.find(item => item.asset.ticker === "TDAQ").annualGross');
  assert.equal(Number(annual.toFixed(4)), Number((22.99 * 8 * 0.1786).toFixed(4)));
  assert.notEqual(chart.forecast[0], annual / 52);
  assert.ok(chart.forecast.some((value) => value > 0));
  a.run('selectedDate="2026-11-18"; calendarCursor=new Date("2026-11-18T12:00:00Z")');
  const calendar = a.run("renderCalendar()");
  assert.match(calendar, /TDAQ/);
  assert.match(calendar, /除息 2026-11-17/);
  assert.equal(a.run("getPendingDividendTransactions().length"), 0);
  a.run(`Object.assign(state.transactions.find(tx => tx.exDate === "2026-10-20"), { status: "received", netDividend: 3.06, grossDividend: 3.83, taxAndFees: 0.77 });`);
  assert.equal(a.run("monthlyIncomeData(2026).received[9]"), 3.06);
  assert.equal(a.run('state.transactions.filter(tx => tx.exDate === "2026-10-20" && tx.status === "received").length'), 1);
  assert.equal(a.run('state.assets[0].frequency'), "monthly");
  assert.match(a.run('renderAssetModal("tdaq")'), /每月/);
  assert.doesNotMatch(a.run('renderAssetCard(calculatePortfolio().positions.find(item => item.asset.ticker === "TDAQ"))'), /每周/);
});


test("SCHD upgrade restores the trade picker once with zero shares and preserves the ledger", () => {
  const saved = fixture();
  delete saved.migrations.schd;
  saved.assets[0].name = "Test asset";
  saved.transactions.push({ id: "received", assetId: "a", type: "dividend", date: "2026-04-02", status: "received", netDividend: 12 });
  const previous = app(saved);
  saved.settings = JSON.parse(previous.run("JSON.stringify(state.settings)"));
  const backups = [
    ["tangping-dividend.backup-before-upgrade", JSON.stringify({ raw: JSON.stringify(fixture()) })],
    ["tangping-dividend.backup-before-delete", JSON.stringify({ deletedAssetId: "schd-deleted", state: fixture() })],
  ];
  const a = app(saved, { backups });
  const key = "tangping-dividend.v1";
  a.run("saveState()");
  const current = JSON.parse(a.storage.get(key));
  assert.deepEqual(current.transactions, saved.transactions);
  assert.deepEqual(current.settings, saved.settings);
  for (const [k, v] of backups) assert.equal(a.storage.get(k), v);
  const schd = current.assets.find(asset => asset.ticker === "SCHD");
  assert.equal(schd.frequency, "quarterly");
  assert.equal(a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "SCHD").shares'), 0);
  assert.match(a.run("modal = {}; renderTransactionModal()"), /SCHD/);
  assert.equal(app(current).run('state.assets.filter(asset => asset.ticker === "SCHD").length'), 1);
  current.assets = current.assets.filter(asset => asset.ticker !== "SCHD");
  assert.equal(app(current).run('state.assets.some(asset => asset.ticker === "SCHD")'), false);
});

test("SCHD upgrade does not duplicate or overwrite an existing customized ticker", () => {
  const saved = fixture();
  delete saved.migrations.schd;
  saved.assets.push({ id: "keep-schd", ticker: "schd", name: "my custom SCHD", frequency: "quarterly", currentPrice: 29 });
  saved.transactions.push({ id: "schd-buy", assetId: "keep-schd", type: "buy", shares: 8, price: 20, date: "2026-01-02" });
  const a = app(saved);
  assert.equal(a.run('state.assets.filter(asset => asset.ticker.toUpperCase() === "SCHD").length'), 1);
  assert.equal(a.run('state.assets.find(asset => asset.id === "keep-schd").name'), "my custom SCHD");
  assert.equal(a.run('calculatePortfolio().positions.find(p => p.asset.id === "keep-schd").shares'), 8);
  assert.equal(a.run("state.migrations.schd"), true);
});

test("GPIQ and GPIX migrate once, preserve manual entries and leave the ledger intact", () => {
  const saved = fixture();
  delete saved.migrations.gpiq;
  delete saved.migrations.gpix;
  Object.assign(saved.assets[0], {ticker:" gpiq ", apiSymbol:"GPIQ"});
  const before = structuredClone(saved.transactions);
  const a = app(saved);
  a.run("saveState()");
  const stored = JSON.parse(a.storage.get("tangping-dividend.v1"));
  assert.deepEqual(stored.transactions, before);
  assert.equal(stored.assets.length, 2);
  assert.equal(stored.assets[0].id, "a");
  assert.equal(stored.assets[1].ticker, "GPIX");
  assert.equal(stored.assets[1].frequency, "monthly");
  assert.equal(stored.assets[1].currentPrice, 0);
  assert.equal(a.run('calculatePortfolio().positions.find(p => p.asset.ticker === "GPIX").shares'), 0);
  assert.equal(stored.migrations.gpiq, true);
  assert.equal(stored.migrations.gpix, true);
  assert.equal(JSON.parse(a.storage.get("tangping-dividend.backup-before-upgrade")).raw, JSON.stringify(saved));
  stored.assets = stored.assets.filter(asset => asset.ticker !== "GPIX");
  const restored = app(stored);
  assert.equal(restored.run("state.assets.length"), 1);
  assert.deepEqual(JSON.parse(restored.run("JSON.stringify(state.transactions)")), before);
  const fresh = app();
  for (const ticker of ["GPIQ","GPIX"]) {
    assert.equal(fresh.run(`state.assets.filter(asset => asset.ticker === "${ticker}").length`), 1);
    assert.equal(fresh.run(`calculatePortfolio().positions.find(p => p.asset.ticker === "${ticker}").shares`), 0);
  }
});

test("dividend backfill has no 120-day limit and repeated sync stays idempotent", () => {
  const a = app(fixture());
  a.run(`state.assets[0].remoteDividends=[
    {exDate:"2026-02-10",paymentDate:"2026-02-20",amount:1},
    {exDate:"2026-02-10",paymentDate:"2026-02-20",amount:1},
    {exDate:"2026-08-10",paymentDate:"2026-08-20",amount:2}];
    syncDeclaredDividendTransactions(state.assets[0]);
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const divs = a.run('state.transactions.filter(tx=>tx.type==="dividend")');
  assert.equal(divs.length, 2);
  const old = divs.find((tx) => tx.exDate === "2026-02-10");
  assert.equal(old.status, "received");
  assert.equal(old.isEstimatedNet, true);
  assert.equal(old.netDividend, 90);
});

test("confirmed received amount is never overwritten by remote revision", () => {
  const a = app(fixture());
  a.run(`state.transactions.push({id:"d1",assetId:"a",type:"dividend",date:"2025-03-20",exDate:"2025-03-10",paymentDate:"2025-03-20",status:"received",netDividend:88.5,perShare:1,sourceDividendKey:"alpha:TEST:2025-03-10"});
    state.assets[0].remoteDividends=[{exDate:"2025-03-10",paymentDate:"2025-03-20",amount:1.2}];
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const divs = a.run('state.transactions.filter(tx=>tx.type==="dividend")');
  assert.equal(divs.length, 1);
  assert.equal(divs[0].netDividend, 88.5);
  assert.equal(divs[0].status, "received");
});

test("announced estimate updates on revision, keeping announced/received distinct", () => {
  const a = app(fixture());
  a.run(`state.assets[0].remoteDividends=[{exDate:"2026-09-10",paymentDate:"2026-09-20",amount:1}];
    syncDeclaredDividendTransactions(state.assets[0]);
    state.assets[0].remoteDividends=[{exDate:"2026-09-10",paymentDate:"2026-09-20",amount:1.5}];
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const divs = a.run('state.transactions.filter(tx=>tx.type==="dividend")');
  assert.equal(divs.length, 1);
  assert.equal(divs[0].status, "announced");
  assert.equal(divs[0].isEstimatedNet, true);
  assert.equal(divs[0].netDividend, 135);
});

test("genuine multi-payment rows book separately; ambiguous rows never auto-book", () => {
  const a = app(fixture());
  a.run(`state.assets[0].remoteDividends=[
    {exDate:"2026-08-10",paymentDate:"2026-08-15",amount:1,multiPayment:true},
    {exDate:"2026-08-10",paymentDate:"2026-08-25",amount:0.5,multiPayment:true},
    {exDate:"2026-07-10",paymentDate:"2026-07-15",amount:1,ambiguousAmount:true,canAutoCreate:false}];
    syncDeclaredDividendTransactions(state.assets[0]);
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const divs = a.run('state.transactions.filter(tx=>tx.type==="dividend")');
  assert.equal(divs.length, 2);
  assert.equal(divs.map((tx) => tx.netDividend).sort((x, y) => x - y).join(","), "45,90");
  assert.equal(new Set(divs.map((tx) => tx.sourceDividendKey)).size, 2);
});

test("backup envelope round-trips, tampering is rejected, legacy backups still parse", () => {
  const a = app(fixture());
  const envelope = a.run('JSON.stringify(buildBackupEnvelope(state, "2026-09-05T00:00:00.000Z"))');
  const parsed = a.run(`parseBackupText(${JSON.stringify(envelope)})`);
  assert.equal(parsed.summary.assets, 1);
  assert.equal(parsed.exportedAt, "2026-09-05T00:00:00.000Z");
  const tampered = envelope.replace('"currentPrice":100', '"currentPrice":999');
  assert.throws(() => a.run(`parseBackupText(${JSON.stringify(tampered)})`), /校验失败/);
  const legacy = a.run('parseBackupText(JSON.stringify(state))');
  assert.equal(legacy.summary.transactions, 1);
  assert.equal(legacy.exportedAt, null);
});

test("backup reminder fires after 30 days and local slots rotate to three", () => {
  const a = app(fixture());
  assert.equal(a.run('backupReminderDue(new Date("2026-09-05T12:00:00Z"))'), true);
  a.run('state.settings.lastBackupAt="2026-08-20T00:00:00.000Z"');
  assert.equal(a.run('backupReminderDue(new Date("2026-09-05T12:00:00Z"))'), false);
  a.run('state.settings.lastBackupAt="2026-07-01T00:00:00.000Z"');
  assert.equal(a.run('backupReminderDue(new Date("2026-09-05T12:00:00Z"))'), true);
  a.run('saveState(); rotateLocalBackup("t1"); rotateLocalBackup("t2"); rotateLocalBackup("t3"); rotateLocalBackup("t4")');
  const slots = JSON.parse(a.storage.get("tangping-dividend.local-backup-slots"));
  assert.equal(slots.length, 3);
  assert.equal(slots[0].reason, "t4");
});

test("deleted auto dividend stays deleted across sync and backup restore; clearing tombstone allows backfill", () => {
  const a = app(fixture());
  a.run(`state.assets[0].remoteDividends=[{exDate:"2026-08-10",paymentDate:"2026-08-20",amount:1}];
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const id = a.run('state.transactions.find(tx=>tx.type==="dividend").id');
  assert.equal(a.run(`deleteTransaction(${JSON.stringify(id)})`), true);
  assert.equal(a.run("state.deletedDividendTombstones.length"), 1);
  assert.equal(a.run("state.deletedDividendTombstones[0].sourceDividendKey"), "alpha:TEST:2026-08-10");
  assert.ok(a.run("state.deletedDividendTombstones[0].deletedAt"));
  a.run("syncDeclaredDividendTransactions(state.assets[0]); syncDeclaredDividendTransactions(state.assets[0]);");
  assert.equal(a.run('state.transactions.filter(tx=>tx.type==="dividend").length'), 0);
  // Tombstone travels with the backup envelope and still blocks after restore.
  const envelope = a.run('JSON.stringify(buildBackupEnvelope(state))');
  const b = app(fixture());
  b.run(`(() => { const { payload } = parseBackupText(${JSON.stringify(envelope)});
    localStorage.setItem("tangping-dividend.v1", JSON.stringify(payload)); state = loadState(); })();
    state.assets[0].remoteDividends=[{exDate:"2026-08-10",paymentDate:"2026-08-20",amount:1}];
    syncDeclaredDividendTransactions(state.assets[0]);`);
  assert.equal(b.run("state.deletedDividendTombstones.length"), 1);
  assert.equal(b.run('state.transactions.filter(tx=>tx.type==="dividend").length'), 0);
  assert.match(b.run("renderSettings()"), /已删除股息墓碑 1 条/);
  b.run("clearDividendTombstones(); syncDeclaredDividendTransactions(state.assets[0]);");
  assert.equal(b.run('state.transactions.filter(tx=>tx.type==="dividend").length'), 1);
});

test("backfill uses ex-date ledger holding; unknown historical holding queues review, never current shares", () => {
  const a = app(fixture()); // buy 100 on 2026-01-01
  a.run(`state.transactions.push({id:"s1",assetId:"a",type:"sell",date:"2026-03-01",shares:40});
    state.assets[0].remoteDividends=[
      {exDate:"2025-06-10",paymentDate:"2025-06-20",amount:1},
      {exDate:"2026-02-10",paymentDate:"2026-02-20",amount:1},
      {exDate:"2026-04-10",paymentDate:"2026-04-20",amount:1}];
    syncDeclaredDividendTransactions(state.assets[0]);`);
  const divs = JSON.parse(a.run('JSON.stringify(state.transactions.filter(tx=>tx.type==="dividend"))'));
  assert.equal(divs.length, 2);
  assert.equal(divs.find((tx) => tx.exDate === "2026-02-10").shareCount, 100);
  assert.equal(divs.find((tx) => tx.exDate === "2026-04-10").shareCount, 60);
  const reviews = JSON.parse(a.run("JSON.stringify(state.dividendReviews)"));
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].exDate, "2025-06-10");
  assert.equal(reviews[0].reason, "ex_date_before_first_trade");
  // Repeated sync does not duplicate the review or book an estimate.
  a.run("syncDeclaredDividendTransactions(state.assets[0])");
  assert.equal(a.run("state.dividendReviews.length"), 1);
  assert.equal(a.run('state.transactions.filter(tx=>tx.type==="dividend").length'), 2);
  // Once the opening buy is recorded, the queued dividend backfills.
  a.run(`state.transactions.push({id:"open",assetId:"a",type:"buy",date:"2025-01-01",shares:50});
    syncDeclaredDividendTransactions(state.assets[0]);`);
  assert.equal(a.run("state.dividendReviews.length"), 0);
  assert.equal(a.run('state.transactions.find(tx=>tx.exDate==="2025-06-10").shareCount'), 50);
  // Sell exceeding recorded buys also means the ledger cannot prove holding.
  const c = app(fixture());
  c.run(`state.transactions.push({id:"s9",assetId:"a",type:"sell",date:"2026-02-01",shares:150});
    state.assets[0].remoteDividends=[{exDate:"2026-03-10",paymentDate:"2026-03-20",amount:1}];
    syncDeclaredDividendTransactions(state.assets[0]);`);
  assert.equal(c.run('state.transactions.filter(tx=>tx.type==="dividend").length'), 0);
  assert.equal(c.run("state.dividendReviews[0].reason"), "sell_exceeds_recorded_buys");
});

test("manual entries, manual revisions and confirmed actuals are never overwritten by sync", () => {
  const a = app(fixture());
  const before = a.run(`(() => {
    state.transactions.push(
      {id:"manual",assetId:"a",type:"dividend",date:"2026-08-21",exDate:"2026-08-10",paymentDate:"2026-08-21",status:"announced",shareCount:77,perShare:1,grossDividend:77,taxAndFees:3,netDividend:74,note:"我手动记的",manualEntry:true,isAutoGenerated:false},
      {id:"revised",assetId:"a",type:"dividend",date:"2026-07-21",exDate:"2026-07-10",paymentDate:"2026-07-21",status:"announced",shareCount:88,perShare:1,grossDividend:88,taxAndFees:2,netDividend:86,note:"人工修订过",isAutoGenerated:true,manuallyEditedAt:"2026-07-15T00:00:00.000Z",sourceDividendKey:"alpha:TEST:2026-07-10"},
      {id:"actual",assetId:"a",type:"dividend",date:"2026-06-22",actualDate:"2026-06-22",exDate:"2026-06-10",paymentDate:"2026-06-20",status:"received",shareCount:99,perShare:1,grossDividend:99,taxAndFees:9,netDividend:90,note:"券商实际",manualConfirmed:true,isEstimatedNet:false,sourceDividendKey:"alpha:TEST:2026-06-10"});
    return JSON.stringify(state.transactions);
  })()`);
  a.run(`state.assets[0].remoteDividends=[
      {exDate:"2026-08-10",paymentDate:"2026-08-20",amount:1},
      {exDate:"2026-07-10",paymentDate:"2026-07-20",amount:2},
      {exDate:"2026-06-10",paymentDate:"2026-06-20",amount:3}];
    syncDeclaredDividendTransactions(state.assets[0]);
    syncDeclaredDividendTransactions(state.assets[0]);
    autoBookDueDividends();`);
  const after = JSON.parse(a.run("JSON.stringify(state.transactions)"));
  const beforeRows = JSON.parse(before);
  for (const id of ["b", "manual", "revised", "actual"]) {
    const oldRow = beforeRows.find((tx) => tx.id === id);
    const newRow = after.find((tx) => tx.id === id);
    for (const field of ["date", "actualDate", "status", "shareCount", "perShare", "grossDividend", "taxAndFees", "netDividend", "note", "shares", "price"]) {
      assert.deepEqual(newRow[field], oldRow[field], `${id}.${field}`);
    }
  }
  assert.equal(after.filter((tx) => tx.type === "dividend").length, 3);
});

test("old-version state migrates, backup restores, repeated sync is idempotent, rollback restores prior ledger", () => {
  // Pre-7.7.13 bare state: no tombstones/reviews, partial migrations.
  const old = {
    version: 1,
    settings: { exchangeRate: 7.1 },
    assets: [{ id: "a", ticker: "TEST", frequency: "monthly", currentPrice: 90, remoteDividends: [] }],
    transactions: [
      { id: "buy1", assetId: "a", type: "buy", date: "2025-01-01", shares: 100, price: 80 },
      { id: "div1", assetId: "a", type: "dividend", date: "2025-06-20", exDate: "2025-06-10", status: "received", netDividend: 90, perShare: 1, shareCount: 100 },
    ],
    migrations: { xqqi: true },
  };
  const a = app(structuredClone(old));
  assert.deepEqual(JSON.parse(a.run("JSON.stringify(state.deletedDividendTombstones)")), []);
  assert.deepEqual(JSON.parse(a.run("JSON.stringify(state.dividendReviews)")), []);
  assert.equal(a.run("state.transactions.length"), 2);
  // Legacy bare backup parses; envelope backup round-trips into a fresh app.
  assert.equal(a.run(`parseBackupText(${JSON.stringify(JSON.stringify(old))}).summary.transactions`), 2);
  a.run(`state.assets[0].remoteDividends=[{exDate:"2025-06-10",paymentDate:"2025-06-20",amount:1},{exDate:"2025-09-10",paymentDate:"2025-09-20",amount:1}];
    syncDeclaredDividendTransactions(state.assets[0]);
    syncDeclaredDividendTransactions(state.assets[0]);`);
  assert.equal(a.run('state.transactions.filter(tx=>tx.type==="dividend").length'), 2);
  assert.equal(a.run('state.transactions.find(tx=>tx.id==="div1").netDividend'), 90);
  const envelope = a.run("JSON.stringify(buildBackupEnvelope(state))");
  const restored = app(fixture());
  restored.run(`(() => { const { payload } = parseBackupText(${JSON.stringify(envelope)});
    localStorage.setItem("tangping-dividend.v1", JSON.stringify(payload)); state = loadState(); })()`);
  assert.equal(restored.run("state.transactions.length"), a.run("state.transactions.length"));
  restored.run("syncDeclaredDividendTransactions(state.assets[0]); syncDeclaredDividendTransactions(state.assets[0]);");
  assert.equal(restored.run('state.transactions.filter(tx=>tx.type==="dividend").length'), 2);
  // Rollback: importing the old bare backup restores the prior ledger exactly.
  restored.run(`(() => { const { payload } = parseBackupText(${JSON.stringify(JSON.stringify(old))});
    localStorage.setItem("tangping-dividend.v1", JSON.stringify(payload)); state = loadState(); })()`);
  assert.equal(restored.run("state.transactions.length"), 2);
  assert.equal(restored.run('state.transactions.find(tx=>tx.id==="div1").netDividend'), 90);
  assert.deepEqual(JSON.parse(restored.run("JSON.stringify(state.deletedDividendTombstones)")), []);
});

test("legacy manual receipt with differing amount is not duplicated by full-history backfill", () => {
  const a = app(fixture());
  a.run(`state.transactions.push({id:"legacy",assetId:"a",type:"dividend",date:"2026-03-20",status:"received",netDividend:42,perShare:0.5,shareCount:100});
    state.assets[0].remoteDividends=[{exDate:"2026-03-10",paymentDate:"2026-03-20",amount:0.6}];
    syncDeclaredDividendTransactions(state.assets[0]); syncDeclaredDividendTransactions(state.assets[0]);`);
  assert.equal(a.run('state.transactions.filter(tx=>tx.type==="dividend").length'),1);
  assert.equal(a.run('state.transactions.find(tx=>tx.id==="legacy").netDividend'),42);
});

test("an ambiguous legacy history stays blocked until the exact snapshot resolves it", () => {
  const a = app(fixture());
  a.run(`state.assets[0].remoteDividends=[{exDate:"2026-03-10",paymentDate:"2026-03-20",amount:0.6},{exDate:"2026-03-10",paymentDate:"2026-03-21",amount:0.8}];
    syncDeclaredDividendTransactions(state.assets[0]);`);
  assert.equal(a.run('state.transactions.filter(tx=>tx.type==="dividend").length'),0);
  a.run(`state.assets[0].remoteDividends=mergeSnapshotDividendHistory(state.assets[0].remoteDividends,[{exDate:"2026-03-10",paymentDate:"2026-03-20",amount:0.6}]);
    syncDeclaredDividendTransactions(state.assets[0]); syncDeclaredDividendTransactions(state.assets[0]);`);
  assert.equal(a.run('state.assets[0].remoteDividends.length'),1);
  assert.equal(a.run('state.transactions.filter(tx=>tx.type==="dividend").length'),1);
  assert.equal(a.run('state.transactions.find(tx=>tx.type==="dividend").perShare'),0.6);
});

test("a previously announced estimate does not auto-book when snapshot marks the date ambiguous", () => {
  const a = app(fixture(),{now:"2026-09-01T12:00:00Z"});
  a.run(`state.assets[0].remoteDividends=[{exDate:"2026-08-25",paymentDate:"2026-09-10",amount:1}];syncDeclaredDividendTransactions(state.assets[0]);`);
  a.setNow("2026-09-12T12:00:00Z");
  a.run(`state.assets[0].remoteDividends=mergeSnapshotDividendHistory(state.assets[0].remoteDividends,[{exDate:"2026-08-25",paymentDate:"2026-09-10",amount:1,ambiguousAmount:true,canAutoCreate:false}]);syncDeclaredDividendTransactions(state.assets[0]);`);
  assert.equal(a.run('state.transactions.find(tx=>tx.type==="dividend").status'),"announced");
});

test("session rollover redraws price status offline without editing holdings or a draft", () => {
  const a = homeMarketApp({ date: "2026-11-23", emptyHoldings: false });
  a.run('currentTab="portfolio";renderedMarketSessionDate=latestSessionDate();let renders=0;render=()=>{renders++;renderedMarketSessionDate=latestSessionDate();};');
  assert.match(a.run("renderAssetCard(calculatePortfolio().positions[0])"), /price-state fresh/);
  const before = a.run("JSON.stringify(state.transactions)");
  a.context.navigator.onLine = false;
  a.context.latestCompletedUsTradingSession = () => ({date:"2026-11-24"});
  a.run('modal={type:"asset"};refreshMarketSession()');
  assert.equal(a.run("renders"), 0);
  a.run('modal=null;refreshMarketSession()');
  assert.equal(a.run("renders"), 1);
  assert.match(a.run("renderAssetCard(calculatePortfolio().positions[0])"), /price-state stale/);
  assert.equal(a.run("JSON.stringify(state.transactions)"), before);
  assert.equal(a.run("state.assets[0].priceDate"), "2026-11-23");
  a.run("refreshMarketSession()");
  assert.equal(a.run("renders"), 1);
});

test("same-session stale publication is not advertised as normal or counted as a successful quote", async () => {
  const a = homeMarketApp({date:"2026-11-23",emptyHoldings:false});
  a.context.fetchAlphaQuote = async () => ({price:100,priceDate:"2026-11-23",tradingDay:"2026-11-23",source:"test close",snapshotStatus:"stale",refreshWarning:"沿用上一交易日收盘价"});
  a.context.fetchAlphaDividends = async () => ({dividends:[{exDate:"2026-11-04",amount:.5}],source:"test dividends"});
  a.context.fetchAlphaMonthlyAdjustedDividends = async () => { throw new Error("not needed"); };
  a.context.fetchAlphaOverviewDividend = async () => ({dividendYield:.12,dataDate:"2026-10-31",coverage:"complete"});
  const result = await a.run('updateAssetMarketData(state.assets[0],{automatic:true,snapshotChanged:true})');
  assert.equal(result.quoteOk,false);
  assert.equal(a.run("state.assets[0].priceSnapshotStatus"),"stale");
  assert.match(a.run("renderAssetCard(calculatePortfolio().positions[0])"), /price-state stale/);
  a.run("saveState()");
  const restored = app(JSON.parse(a.storage.get("tangping-dividend.v1")), {now:"2026-11-24T01:30:00Z"});
  restored.context.latestCompletedUsTradingSession = () => ({date:"2026-11-23"});
  assert.equal(restored.run("hasLatestValidPrice(state.assets[0])"),false);
  restored.run("applyManualPrice(state.assets[0],101)");
  assert.equal(restored.run("hasLatestValidPrice(state.assets[0])"),true);
});
