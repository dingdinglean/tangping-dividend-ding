import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import http from "node:http";
import { pathToFileURL } from "node:url";
import { createMarketService, createServer } from "../server/server.mjs";
import { APP_VERSION as appVersion } from "../pwa-release.js";
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const server = createServer(await createMarketService());
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const base=`http://127.0.0.1:${server.address().port}`;
// Synthetic fixtures in disposable browser contexts. Never touch a personal profile.
const fixture={version:1,settings:{displayCurrency:"CNY",exchangeRate:7,autoRefresh:false,alphaVantageApiKey:"TEST-ONLY"},
 assets:[{id:"demo",ticker:"DEMO",name:"测试专用 · 月度股息 ETF",frequency:"monthly",type:"ETF",role:"测试数据",currentPrice:100,manualDividendYieldPercent:12,remoteDividends:[]}],
 transactions:[{id:"buy",assetId:"demo",type:"buy",date:"2026-01-01",shares:100,price:90},
 ...[4,5,6,7,8].map(m=>({id:`d${m}`,assetId:"demo",type:"dividend",status:"received",date:`2026-${String(m).padStart(2,"0")}-01`,netDividend:m*10,shareCount:100}))]};

async function testChpyLedger(browser, engine) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: "Asia/Shanghai" });
  await context.addInitScript(() => {
    const NativeDate = Date;
    window.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : ["2026-11-12T12:00:00Z"])); }
      static now() { return new NativeDate("2026-11-12T12:00:00Z").getTime(); }
    };
  });
  const page = await context.newPage();
  try {
    const ledger = {
      version: 1,
      migrations: { xqqi: true, chpy: true, tdaq: true, schd: true, gpiq: true, gpix: true },
      settings: { displayCurrency: "CNY", exchangeRate: 7, autoRefresh: false, marketDataMode: "snapshot", theme: "light", freedomMilestones: [
        { id: "insurance", name: "保费自由", amountCny: 1000 }, { id: "meals", name: "三餐自由", amountCny: 2500 },
        { id: "semi-retired", name: "半步退休", amountCny: 6000 }, { id: "journey", name: "诗和远方", amountCny: 12000 }, { id: "life", name: "人生自由", amountCny: 20000 },
      ] },
      assets: [{ id: "chpy", ticker: "CHPY", apiSymbol: "CHPY", name: "YieldMax Semiconductor Portfolio Option Income ETF", type: "ETF", frequency: "weekly", currentPrice: 55.07, priceDate: "2026-11-11", priceSource: "Nasdaq historical close", manualDividendYieldPercent: null, dividendRate: 0.5, dividendRateDate: "2026-11-04", dividendRateKind: "ttm_distribution_yield", dividendRateYieldType: "TTM Distribution Yield", dividendCoverage: "complete", remoteDividends: [
        { declarationDate: "2026-09-29", exDate: "2026-09-30", recordDate: "2026-09-30", paymentDate: "2026-10-01", amount: 0.5385 },
      ] }],
      transactions: [
        { id: "buy", assetId: "chpy", type: "buy", date: "2026-09-01", shares: 8, price: 50 },
        { id: "div", assetId: "chpy", type: "dividend", status: "announced", date: "2026-10-01", exDate: "2026-09-30", paymentDate: "2026-10-01", recordDate: "2026-09-30", declarationDate: "2026-09-29", perShare: 0.5385, shareCount: 8, grossDividend: 4.308, taxAndFees: 1.08, netDividend: 3.228, sourceDividendKey: "alpha:CHPY:2026-09-30" },
      ],
    };
    await page.goto(base);
    await page.evaluate((data) => localStorage.setItem("tangping-dividend.v1", JSON.stringify(data)), ledger);
    await page.reload();
    await page.waitForSelector(".income-hero");
    await page.locator('[data-tab="portfolio"]').click();
    await page.getByRole("button", { name: "展开 CHPY 详情", exact: true }).click();
    if (process.env.UI_SCREENSHOT_DIR) {
      await mkdir(process.env.UI_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/chpy-${engine.toLowerCase()}-portfolio.png`, fullPage: true });
    }
    assert.match(await page.locator(".asset-card-compact.is-expanded").innerText(), /每周/);
    await page.locator('[data-tab="calendar"]').click();
    for (let step = 0; step < 6 && await page.locator('[data-date="2026-10-01"]').count() === 0; step += 1) await page.locator('[data-action="prev-month"]').click();
    await page.locator('[data-date="2026-10-01"]').click();
    assert.match(await page.locator(".calendar-events-panel").innerText(), /股息到账/);
    assert.equal(await page.getByRole("button", { name: "确认" }).count(), 0);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tangping-dividend.v1")));
    const receipt = stored.transactions.find((tx) => tx.exDate === "2026-09-30");
    assert.equal(receipt.status, "received");
    assert.equal(receipt.grossDividend, 4.31);
    assert.equal(receipt.taxAndFees, 0.43);
    assert.equal(receipt.netDividend, 3.88);
    assert.equal(receipt.autoWithheld, true);
    assert.equal(stored.transactions.filter((tx) => tx.exDate === "2026-09-30" && tx.status === "received").length, 1);
    assert.equal(stored.transactions.find((tx) => tx.id === "buy").shares, 8);
    await page.locator('[data-tab="home"]').click();
    if (process.env.UI_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/chpy-${engine.toLowerCase()}-home.png`, fullPage: true });
    const shown = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("tangping-dividend.v1"));
      const receivedRows = saved.transactions.filter((tx) => tx.type === "dividend" && tx.status === "received");
      const receivedNets = receivedRows.reduce((sum, tx) => sum + Number(tx.netDividend || 0), 0);
      return {
        received: document.querySelector("[data-count-key='received-income']").dataset.countValue,
        rate: saved.settings.exchangeRate,
        net: saved.transactions.find((tx) => tx.exDate === "2026-09-30").netDividend,
        receivedNets,
        // Confirm page / auto-book keep after-tax nets; CNY hero must use that sum, never pre-tax gross.
        receivedGross: receivedRows.reduce((sum, tx) => sum + Number(tx.grossDividend || 0), 0),
        autoWithheldOk: receivedRows.filter((tx) => tx.autoWithheld).every((tx) => {
          const grossCents = Math.round(Number(tx.grossDividend) * 100);
          const taxCents = Math.round(Number(tx.taxAndFees) * 100);
          const netCents = Math.round(Number(tx.netDividend) * 100);
          return taxCents === Math.round(grossCents * 10 / 100) && netCents === grossCents - taxCents;
        }),
      };
    });
    assert.equal(shown.net, 3.88);
    assert.equal(shown.autoWithheldOk, true);
    // Startup may sync extra due CHPY rows from market.json; FX check must use all after-tax nets.
    assert.ok(shown.receivedNets >= shown.net);
    assert.ok(Math.abs(Number(shown.received) - shown.receivedNets * shown.rate) < 0.02);
    // Guard against regressing to pre-tax CNY when any withholding was applied.
    if (shown.receivedGross - shown.receivedNets > 0.005) {
      assert.ok(Math.abs(Number(shown.received) - shown.receivedGross * shown.rate) >= 0.02,
        "CNY received must follow after-tax nets, not pre-tax gross");
    }
    console.log(`PASS ${engine} CHPY: holding, auto 10% receipt, CNY conversion; viewport simulation is not an iPhone`);
  } finally { await context.close(); }
}

async function testStaticSnapshots(browser, engine) {
  let price=101;let requests=0;let fail=false;
  const sessionDate="2026-09-18";
  const snapshotServer=http.createServer(async(req,res)=>{
    const url=new URL(req.url,base);
    if(url.pathname==="/data/market.json") {
      requests++;res.writeHead(fail?503:200,{"Content-Type":"application/json","Cache-Control":"no-store"});
      res.end(JSON.stringify({schemaVersion:2,generatedAt:new Date().toISOString(),fx:{rate:7,fx_date:sessionDate,source:"test",fetched_at:new Date().toISOString()},symbols:{QQQI:{
        price:{symbol:"QQQI",price,price_date:sessionDate,source:"test",fetched_at:new Date().toISOString()},price_status:"valid",expected_price_date:sessionDate,
        dividends:{data:[{ex_date:sessionDate,payment_date:sessionDate,amount:1}],source:"test",fetched_at:new Date().toISOString()},
        dividend_rate:{rate:.12,data_date:sessionDate,source:"test",kind:"distribution_rate"},
      },XQQI:{
        price:{symbol:"XQQI",price:48.57,price_date:sessionDate,source:"test",fetched_at:new Date().toISOString(),change:0.7,change_percent:0.0146},price_status:"valid",expected_price_date:sessionDate,
        dividends:{data:[{declaration_date:"2026-08-04",ex_date:sessionDate,record_date:sessionDate,payment_date:sessionDate,amount:0.8236}],source:"NEOS official Distribution History",fetched_at:new Date().toISOString()},
        dividend_rate:{rate:.2104,data_date:sessionDate,source:"NEOS official Distribution Rate",kind:"distribution_rate"},
      }}}));return;
    }
    const upstream=await fetch(base+url.pathname+url.search);res.writeHead(upstream.status,Object.fromEntries(upstream.headers));res.end(Buffer.from(await upstream.arrayBuffer()));
  });
  await new Promise(r=>snapshotServer.listen(0,"127.0.0.1",r));
  const snapshotPort=snapshotServer.address().port;
  const context=await browser.newContext({viewport:{width:390,height:844}});
  try {
    await context.addInitScript(() => { const NativeDate=Date; window.Date=class extends NativeDate { constructor(...args){super(...(args.length?args:["2026-09-19T09:00:00Z"]));} static now(){return new NativeDate("2026-09-19T09:00:00Z").getTime();} }; });
    await context.route("https://api.frankfurter.dev/**",r=>r.fulfill({json:{rate:7,date:"2026-09-05"}}));
    const page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto(`http://127.0.0.1:${snapshotServer.address().port}`);
    // WebKit reports an aborted initial SW registration as a page error.
    // Finish installation before the fixture's first reload.
    await page.evaluate(async()=>{const registration=await navigator.serviceWorker.ready;await registration.update();});
    await page.evaluate(()=>localStorage.setItem("tangping-dividend.v1",JSON.stringify({version:1,settings:{autoRefresh:true,marketDataMode:"snapshot",freedomMilestones:[{id:"insurance",name:"保费自定义",amountCny:1000},{id:"meals",name:"三餐自由",amountCny:2500},{id:"semi-retired",name:"半步退休",amountCny:6000},{id:"journey",name:"诗和远方",amountCny:12000},{id:"life",name:"人生自由",amountCny:20000}]},assets:[{id:"test",ticker:"QQQI",frequency:"monthly",currentPrice:0,remoteDividends:[{exDate:"2026-08-01",amount:0.5,paymentDate:"2026-08-05"}]}],transactions:[{id:"buy",assetId:"test",type:"buy",date:"2026-01-01",shares:3,price:10},{id:"recv",assetId:"test",type:"dividend",status:"received",date:"2026-08-05",exDate:"2026-08-01",netDividend:1.2,grossDividend:1.5,perShare:0.5,shareCount:3}]})));
    await page.reload();
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).settings.alphaVantageApiKey),"");
    const snapshotPrice=()=>page.evaluate(async()=>{const response=await fetch("./data/market.json?snapshot="+Date.now(),{cache:"no-store"});return (await response.json()).symbols.QQQI.price.price;});
    assert.equal(await snapshotPrice(),101);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).assets[0].currentPrice===101);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).assets.find(asset=>asset.ticker==="XQQI")?.currentPrice===48.57);
    price=105;
    assert.equal(await snapshotPrice(),105);
    await page.evaluate(()=>window.dispatchEvent(new Event("online")));
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).assets[0].currentPrice===105);
    assert.ok(requests>=2);
    await page.evaluate(()=>navigator.serviceWorker.ready);
    await page.reload();
    assert.equal(await snapshotPrice(),105);
    // Finish the load-time SW check before deliberately removing the network.
    await page.evaluate(async()=>{const registration=await navigator.serviceWorker.ready;await registration.update();});
    await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    const snapshotCachePrice=()=>page.evaluate(async()=>{const cache=await caches.open("tangping-market-snapshots-v2");const response=await cache.match(new URL("./data/market.json",location.href).href);return (await response.json()).symbols.QQQI.price.price;});
    // Playwright's WebKit offline flag rejects SW responses before dispatch
    // (microsoft/playwright#42775). Stop the origin to test actual fallback.
    if(engine==="WebKit") await new Promise(r=>snapshotServer.close(r));
    else await context.setOffline(true);
    assert.equal(await snapshotPrice(),105);
    const cached=await snapshotCachePrice();
    assert.equal(cached,105);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).assets.find(asset=>asset.ticker==="XQQI").currentPrice),48.57);
    const cachedXqqi=await page.evaluate(async()=>{const cache=await caches.open("tangping-market-snapshots-v2");const response=await cache.match(new URL("./data/market.json",location.href).href);return (await response.json()).symbols.XQQI.price.price;});
    assert.equal(cachedXqqi,48.57);
    if(engine==="WebKit") await new Promise(r=>snapshotServer.listen(snapshotPort,"127.0.0.1",r));
    else await context.setOffline(false);
    fail=true;
    assert.equal(await snapshotPrice(),105);
    assert.equal(await snapshotCachePrice(),105);
    fail=false; price=107;
    await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).assets[0].currentPrice===107);
    const ledger = await page.evaluate(() => JSON.parse(localStorage.getItem("tangping-dividend.v1")));
    assert.equal(ledger.transactions.find((tx) => tx.id === "recv").netDividend, 1.2);
    assert.equal(ledger.transactions.find((tx) => tx.id === "recv").status, "received");
    assert.equal(ledger.transactions.find((tx) => tx.id === "buy").shares, 3);
    assert.equal(ledger.settings.freedomMilestones[0].name, "保费自定义");
    assert.equal(ledger.assets[0].remoteDividends.some((row) => row.exDate === "2026-08-01" && row.amount === 0.5), true);
    assert.deepEqual(errors,[]);
    console.log(`PASS ${engine} snapshot: initial/online/focus sync, query URL offline cache, no personal key, new network snapshot, offline/503 last-good fallback`);
  } finally {await context.close();await new Promise(r=>snapshotServer.close(r));}
}
let browser;
try {
  browser=await chromium.launch({headless:true, ...(process.env.BROWSER_CHANNEL ? {channel:process.env.BROWSER_CHANNEL} : {}), ...(process.env.CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]} : {})});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  const page=await context.newPage(); const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto(base);
  await page.evaluate(data=>localStorage.setItem("tangping-dividend.v1",JSON.stringify(data)),fixture);
  await page.reload(); await page.waitForSelector(".chart-bars");
  await page.waitForFunction(() => [...document.querySelectorAll(".bar.received")].some(el => el.getBoundingClientRect().height > 10));
  assert.equal(await page.locator(".bar-group").count(),12);
  assert.ok(await page.locator(".bar.received").evaluateAll(bars=>bars.some(el=>el.getBoundingClientRect().height>10)));
  assert.equal(await page.locator(".milestone").count(),0);
  assert.equal(await page.locator(".milestone-details").count(),0);
  assert.equal(await page.locator(".sync-bar").count(),0);
  assert.equal(await page.locator(".bottom-nav .nav-btn").count(),4);
  assert.equal(await page.locator(".add-btn").count(),0);
  assert.ok(await page.locator(".floating-add").isVisible());
  assert.ok(await page.evaluate(()=>{const fab=document.querySelector(".floating-add").getBoundingClientRect();const nav=document.querySelector(".bottom-nav").getBoundingClientRect();const separate=fab.right<=nav.left||fab.left>=nav.right||fab.bottom<=nav.top||fab.top>=nav.bottom;return fab.bottom<=innerHeight&&fab.right<=innerWidth&&separate;}));
  await page.locator(".floating-add").click();
  assert.ok(await page.locator("#transactionForm").isVisible());
  await page.locator('[data-action="close-modal"]').last().click();
  for(const width of [390,430,1280]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`home overflow at ${width}`);
    assert.ok(await page.evaluate(()=>{const head=document.querySelector('.topbar').getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();return head.top>=0&&head.bottom<nav.top;}),`home fixed header at ${width}`);
  }
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:"dark"});
  await page.emulateMedia({colorScheme:"light"});
  await page.locator('[data-tab="portfolio"]').click();
  assert.equal(await page.locator('[data-action="delete-asset"]').count(),0);
  assert.ok(await page.locator(".asset-card-compact").first().isVisible());
  assert.ok(await page.locator(".floating-add").isVisible());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(await page.evaluate(()=>{const head=document.querySelector('.topbar').getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();return head.top>=0&&head.bottom<nav.top;}));
  await page.locator(".asset-toggle").first().click();
  assert.equal(await page.locator(".asset-toggle").first().getAttribute("aria-expanded"), "true");
  await page.locator('[data-action="asset-detail"]').first().click();
  assert.ok(await page.locator(".modal .asset-detail-summary").isVisible());
  assert.ok(await page.locator('[data-action="delete-asset"]').isVisible());
  await page.locator('[data-action="close-modal"]').last().click();
  await page.locator('[data-tab="calendar"]').click();
  assert.ok(await page.locator(".calendar-month,.calendar-events-panel").count()===2);
  assert.ok(await page.evaluate(()=>{const head=document.querySelector('.topbar').getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();return head.top>=0&&head.bottom<nav.top;}));
  await page.locator('[data-action="next-month"]').click();
  await page.locator(".day").nth(10).click();
  assert.ok(await page.locator(".calendar-events-scroll").isVisible());
  await page.locator('[data-tab="settings"]').click();
  assert.equal(await page.locator(".floating-add").count(),0);
  assert.equal(await page.locator("#marketDataMode,#marketDataEndpoint,#alphaVantageApiKey,#autoRefresh").count(),0);
  assert.equal(await page.getByText("动态数据").count(),0);
  assert.equal(await page.locator(".settings-about").count(), 0);
  assert.equal(await page.getByText("尚未备份，升级前建议导出").count(), 0);
  assert.equal(await page.getByText(`v${appVersion}`).count(), 0);
  assert.ok(await page.locator('[data-action="export-data"]').isVisible());
  assert.equal(await page.locator(".settings-menu-row").count(),8);
  assert.ok(await page.evaluate(()=>{const head=document.querySelector('.topbar').getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();return head.top>=0&&head.bottom<nav.top;}));
  await page.locator('[data-action="open-milestone-settings"]').click();
  assert.ok(await page.locator("#milestoneSettingsForm").isVisible());
  await page.locator('[data-milestone-field="name"]').first().fill("咖啡自由");
  await page.locator("#milestoneSettingsForm [type=submit]").click();
  await page.reload();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("tangping-dividend.v1")).settings.freedomMilestones[0].name),"咖啡自由");
  for(const size of [{width:375,height:812},{width:390,height:844},{width:440,height:956},{width:768,height:1024},{width:1440,height:900},{width:844,height:390}]) {
    await page.setViewportSize(size);
    for(const tab of ["home","portfolio","calendar","settings"]) {
      await page.locator(`[data-tab="${tab}"]`).click();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${tab} horizontal overflow at ${size.width}x${size.height}`);
      assert.ok(await page.evaluate(()=>{const head=document.querySelector('.topbar').getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();return head.top>=0&&head.bottom<nav.top&&nav.bottom<=innerHeight;}),`${tab} fixed chrome at ${size.width}x${size.height}`);
    }
  }
  assert.deepEqual(errors,[]);
  console.log("PASS Chromium: mobile home/portfolio/calendar/settings, sheets, appearance, and no page errors");
  await context.close();
  const schdContext = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try {
    const schdPage = await schdContext.newPage();
    await schdPage.goto(base);
    await schdPage.evaluate(data => {
      data.migrations = { xqqi: true, chpy: true, tdaq: true };
      localStorage.setItem("tangping-dividend.v1", JSON.stringify(data));
      localStorage.setItem("tangping-dividend.backup-before-delete", '{"marker":"keep"}');
    }, fixture);
    for (let i = 0; i < 2; i++) {
      await schdPage.reload();
      await schdPage.locator(".floating-add").click();
      assert.equal(await schdPage.locator("#txAsset option").filter({hasText:/^SCHD ·/}).count(), 1);
    }
    const saved = await schdPage.evaluate(() => ({
      ledger: JSON.parse(localStorage.getItem("tangping-dividend.v1")),
      backup: localStorage.getItem("tangping-dividend.backup-before-delete"),
    }));
    assert.equal(saved.ledger.assets.find(asset => asset.ticker === "SCHD").frequency, "quarterly");
    assert.equal(saved.ledger.migrations.schd, true);
    assert.deepEqual(saved.ledger.transactions, fixture.transactions);
    assert.equal(saved.backup, '{"marker":"keep"}');
    console.log("PASS Chromium: SCHD trade picker migration is idempotent on mobile viewport");
  } finally { await schdContext.close(); }
  await testChpyLedger(browser, "Chromium");
  // Upgrade a controlled v6 cache to v7 and count real page navigations.
  let legacy=true;
  const sw=await readFile(new URL("../sw.js",import.meta.url),"utf8");
  const release=await readFile(new URL("../pwa-release.js",import.meta.url),"utf8");
  const legacyRelease=release.replaceAll(appVersion,"7.3.0");
  const upgradeServer=http.createServer(async(req,res)=>{
    const url=new URL(req.url,base);
    if(url.pathname==="/sw.js" || (url.pathname==="/pwa-release.js" && url.search==="")) {
      res.writeHead(200,{"Content-Type":"text/javascript","Cache-Control":"no-store"});
      res.end(url.pathname==="/sw.js" ? sw : (legacy ? legacyRelease : release));
      return;
    }
    const upstream=await fetch(base+url.pathname+url.search);res.writeHead(upstream.status,Object.fromEntries(upstream.headers));res.end(Buffer.from(await upstream.arrayBuffer()));
  });
  await new Promise(r=>upgradeServer.listen(0,"127.0.0.1",r));
  const updateContext=await browser.newContext();
  await updateContext.addInitScript(() => {
    if (sessionStorage.getItem("tangping-dividend.seeded") === "1") return;
    localStorage.setItem("tangping-dividend.v1", JSON.stringify({ version: 1, settings: {}, assets: [{ id: "keep", ticker: "KEEP" }], transactions: [{ id: "tx-keep", assetId: "keep", type: "buy", date: "2026-01-01", shares: 1, price: 1 }] }));
    localStorage.setItem("tangping-dividend.backup-before-delete", "{\"marker\":\"keep-backup\"}");
    sessionStorage.setItem("tangping-dividend.seeded", "1");
  });
  try {
    const updatePage=await updateContext.newPage();
    await updatePage.goto(`http://127.0.0.1:${upgradeServer.address().port}`);
    await updatePage.evaluate(()=>navigator.serviceWorker.ready);
    await updatePage.reload();
    await updatePage.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    let navigations=0; updatePage.on("framenavigated",frame=>{if(frame===updatePage.mainFrame())navigations++;});
    legacy=false;
    await updatePage.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration();await registration.update();});
    await updatePage.waitForFunction((version)=>sessionStorage.getItem(`tangping-dividend.reloaded-${version}`)==="1", appVersion);
    await updatePage.waitForSelector(".app-shell");
    assert.equal(navigations,1);
    const keys=await updatePage.evaluate(()=>caches.keys());
    assert.ok(keys.includes(`tangping-dividend-v${appVersion}`));
    assert.equal(keys.includes("tangping-dividend-v7.3.0"), false);
    const kept=await updatePage.evaluate(()=>({tx:JSON.parse(localStorage.getItem("tangping-dividend.v1")).transactions[0].id,backup:localStorage.getItem("tangping-dividend.backup-before-delete")}));
    assert.equal(kept.tx,"tx-keep");
    assert.equal(kept.backup,"{\"marker\":\"keep-backup\"}");
    console.log(`PASS PWA upgrade: legacy cache -> v${appVersion}, one reload, localStorage kept`);
  } finally {await updateContext.close(); await new Promise(r=>upgradeServer.close(r));}
  await testStaticSnapshots(browser,"Chromium");
  await browser.close(); browser=null;
  try { browser=await webkit.launch({headless:true, ...(process.env.WEBKIT_EXECUTABLE_PATH ? {executablePath:process.env.WEBKIT_EXECUTABLE_PATH} : {})}); }
  catch(error) { if(process.env.REQUIRE_WEBKIT) throw error; console.log("SKIP WebKit: browser binary unavailable (not a real iPhone verification)"); }
  if(browser) {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    await page.goto(base); await page.evaluate(data=>localStorage.setItem("tangping-dividend.v1",JSON.stringify(data)),fixture); await page.reload();
    await page.waitForFunction(() => [...document.querySelectorAll(".bar.received")].some(el => el.getBoundingClientRect().height > 10));
    assert.ok(await page.locator(".bar.received").evaluateAll(bars=>bars.some(el=>el.getBoundingClientRect().height>10)));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    for(const tab of ["home","portfolio","calendar","settings"]) { await page.locator(`[data-tab="${tab}"]`).click(); assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`WebKit horizontal overflow ${tab}`); }
    console.log("PASS WebKit: 390px tabs, nonzero chart bars and no horizontal overflow");
    for (const size of [{width:375,height:812},{width:390,height:844},{width:440,height:956},{width:768,height:1024},{width:1440,height:900},{width:844,height:390}]) {
      await page.setViewportSize(size);
      for (const tab of ["home","portfolio","calendar","settings"]) {
        await page.locator(`[data-tab="${tab}"]`).click();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `WebKit ${tab} overflow ${size.width}x${size.height}`);
      }
    }
    await testChpyLedger(browser, "WebKit");
    await testStaticSnapshots(browser,"WebKit");
  }
} finally { if(browser) await browser.close(); await new Promise(r=>server.close(r)); }
