import test from "node:test";
import assert from "node:assert/strict";
import { latestCompletedUsTradingSession, isEarlyClose, isUsTradingDay, watchPlan, cashCloseUtc, beijingMorningDeadline } from "../market-calendar.js";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateSnapshot, fetchYahooPrice, fetchNeosDividends, fetchNeosDistributionRate, fetchNeosPrice, fetchYieldMaxDividends, fetchYieldMaxDistributionRate, fetchYieldMaxPrice, fetchTappAlphaDividends, fetchTappAlphaDistributionRate, fetchTappAlphaPrice, assertTappAlphaTdaqIdentity, rollingWeeklyDistributionRate, snapshotIsPublishable, snapshotIsRecordable, run, runWatch, mergeDividends, buildRunSummary, SYMBOLS } from "../scripts/update-market-data.mjs";

const NOW = Date.parse("2026-09-15T22:00:00Z"); // Monday 18:00 New York, after close.
const response = (body) => ({ ok: true, json: async () => body, text: async () => String(body) });
const dayStamp = (day) => Math.floor(Date.parse(`${day}T20:00:00Z`) / 1000);
const neos = (rate = "14.39") => `<div>Distribution Information (as of 08/31/2026) Distribution Rate ${rate}%</div>`;
const chpyPage = ({ blank = false, ucits = false, rate = "40.96", close = "52.41", closeDate = "11/10/2026" } = {}) => `${ucits ? "UCITS ISIN IE000T8QD852" : "YieldMax Semiconductor Portfolio Option Income ETF"} Ticker CHPY Primary Exchange: NYSE Arca CUSIP: 88636R693 Fund Inception: 4/2/2025 weekly basis ${rate}% Distribution Rate As of ${closeDate} NAV: $52.33 Closing Price: $${close} As of ${closeDate} <table class="distributions-table"><tr><th>DISTRIBUTION PER SHARE</th><th>DECLARED DATE</th><th>EX DATE</th><th>RECORD DATE</th><th>PAYABLE DATE</th><th>ROC</th></tr><tr><td>$0.4127</td><td>11/10/2026</td><td>11/12/2026</td><td>11/12/2026</td><td>11/13/2026</td><td>21.42%</td></tr><tr><td>$0.5385</td><td>09/29/2026</td><td>09/30/2026</td><td>09/30/2026</td><td>10/01/2026</td><td>99.88%</td></tr><tr><td>${blank ? "" : "$0.4544"}</td><td>11/11/2025</td><td>11/12/2025</td><td>11/12/2025</td><td>11/13/2025</td><td>—</td></tr><tr><td>$0.3627</td><td>04/16/2025</td><td>04/17/2025</td><td>04/17/2025</td><td>04/21/2025</td><td>—</td></tr></table>`;
const stateStreet = ({ fundDistributionYield, noYield } = {}) => `<div>Yields as of Sep 15 2026 ${fundDistributionYield ? `Fund Distribution Yield ${fundDistributionYield}%` : noYield ? "Index Dividend Yield 0.58%" : "30 Day SEC Yield 0.44%"}</div>`;
const tdaqFund = { ticker: "TDAQ", name: "TappAlpha Innovation 100 Growth & Daily Income ETF", cusip: "26923N546", isin: "US26923N5462", exchange: "Cboe", inception_date: "2025-09-04" };
const tdaqLatest = (options = {}) => ({
  fund: tdaqFund,
  data: {
    ...tdaqFund,
    fund_name: tdaqFund.name,
    as_of_date: options.asOf || "2026-09-15",
    nav: options.nav ?? 22.94,
    market_price: options.marketPrice ?? 22.99,
    mp_change_usd: options.change ?? 0.5,
    mp_change_pct: options.changePct ?? 2.22,
    distribution_frequency: options.frequency || "monthly",
    distribution_rate: options.rate ?? 17.86,
    distribution_rate_as_of_date: options.rateDate || "2026-09-15",
    yields_as_of_date: options.rateDate || "2026-09-15",
  },
  mode: "live",
  fetched_at: "2026-09-15T22:00:00.000Z",
});
const tdaqDistributions = (options = {}) => ({
  fund: tdaqFund,
  distributions: options.rows || [
    { ticker: "TDAQ", declaration_date: "2026-12-14", record_date: "2026-12-15", ex_date: "2026-12-15", pay_date: "2026-12-16", amount: null },
    { ticker: "TDAQ", declaration_date: "2026-11-16", record_date: "2026-11-17", ex_date: "2026-11-17", pay_date: "2026-11-18", amount: 0.35153 },
    { ticker: "TDAQ", declaration_date: "2026-10-19", record_date: "2026-10-20", ex_date: "2026-10-20", pay_date: "2026-10-21", amount: 0.38252 },
    { ticker: "TDAQ", declaration_date: "2025-10-20", record_date: "2025-10-21", ex_date: "2025-10-21", pay_date: "2025-10-22", amount: 0.38142 },
  ],
  count: 4,
  mode: "live",
});

function fetcher(options = {}) {
  return async (url) => {
    const parsed = new URL(url); const symbol = parsed.pathname.split("/").filter(Boolean).at(-1);
    if (parsed.hostname.includes("alphavantage")) {
      const ticker = parsed.searchParams.get("symbol"); const fn = parsed.searchParams.get("function");
      if (options.alphaFails?.includes(ticker)) throw new Error("network");
      if (fn === "GLOBAL_QUOTE") return response({ "Global Quote": { "05. price": options.alphaPrice?.[ticker] || "100", "07. latest trading day": options.alphaDate?.[ticker] || "2026-09-15" } });
      return response({ data: options.shortHistory?.includes(ticker) ? [{ ex_dividend_date: "2026-08-01", amount: "1" }] : [{ ex_dividend_date: "2026-09-01", amount: "1" }, { ex_dividend_date: "2025-09-15", amount: "1" }] });
    }
    if (parsed.hostname.includes("query1.finance.yahoo.com")) {
      if (options.yahooFails?.includes(symbol)) throw new Error("network");
      if (parsed.searchParams.has("events")) return response({ chart: { result: [{ events: { dividends: { a: { date: dayStamp("2026-09-01"), amount: 1 }, b: { date: dayStamp("2025-09-15"), amount: 1 } } } }] } });
      const day = options.yahooDate?.[symbol] || "2026-09-15"; return response({ chart: { result: [{ timestamp: [dayStamp(day)], indicators: { quote: [{ close: [Number(options.yahooPrice?.[symbol] || 101)] }] } }] } });
    }
    if (parsed.hostname.includes("api.nasdaq.com") && parsed.pathname.endsWith("/info")) {
      const ticker = parsed.pathname.split("/").filter(Boolean).at(-2);
      if (options.nasdaqInfoFails?.includes(ticker)) throw new Error("network");
      const info = options.nasdaqInfo?.[ticker];
      if (!info) throw new Error("invalid_data");
      return response({ data: { secondaryData: info } });
    }
    if (parsed.hostname.includes("api.nasdaq.com") && parsed.pathname.endsWith("/historical")) {
      const ticker = parsed.pathname.split("/").filter(Boolean).at(-2);
      if (options.nasdaqHistoricalFails?.includes(ticker)) throw new Error("network");
      if (options.assertNasdaqHistoricalRange && ticker === "QNDX") {
        assert.equal(parsed.searchParams.get("fromdate"), "2026-09-11");
        assert.equal(parsed.searchParams.get("todate"), "2026-09-21");
        assert.equal(parsed.searchParams.get("limit"), "20");
      }
      return response({ data: { tradesTable: { rows: options.nasdaqHistorical?.[ticker] || null } } });
    }
    if (parsed.hostname.includes("api.nasdaq.com") && parsed.pathname.endsWith("/dividends")) {
      const ticker = parsed.pathname.split("/").filter(Boolean).at(-2);
      if (options.nasdaqDividendFails?.includes(ticker)) throw new Error("network");
      return response({ data: { dividends: { rows: options.nasdaqDividends?.[ticker] || null } } });
    }
    if (parsed.hostname.includes("neosfunds.com")) { if (options.neosFails) throw new Error("network"); return { ok: true, text: async () => neos(symbol === "spyi" ? "12.15" : "14.39") }; }
    if (parsed.hostname.includes("ssga.com")) { if (options.stateStreetFails) throw new Error("network"); return { ok: true, text: async () => stateStreet({ fundDistributionYield: options.stateStreetFundYield, noYield: options.stateStreetNoYield }) }; }
    if (parsed.hostname.includes("yieldmaxetfs.com")) {
      if (!parsed.pathname.includes("/chpy")) throw new Error("unexpected yieldmax path");
      if (options.yieldmaxFails) throw new Error("network");
      return { ok: true, text: async () => options.yieldmaxPage || chpyPage() };
    }
    if (parsed.hostname.includes("jdkfnvgkfwotjlyovbrk.supabase.co") && parsed.pathname.endsWith("/fund-public-api")) {
      if (parsed.searchParams.get("ticker") !== "TDAQ") throw new Error("unexpected tappalpha ticker");
      if (options.tappalphaFails) throw new Error("network");
      const view = parsed.searchParams.get("view") || "latest";
      if (view === "distributions") return response(options.tdaqDistributions || tdaqDistributions());
      if (view === "latest" || view === null) return response(options.tdaqLatest || tdaqLatest());
      throw new Error(`unexpected tappalpha view ${view}`);
    }
    if (parsed.hostname.includes("frankfurter")) { if (options.fxPrimaryFails) throw new Error("network"); return response({ rate: 7.2, date: "2026-09-15" }); }
    if (parsed.hostname.includes("open.er-api.com")) { if (options.fxBackupFails) throw new Error("network"); return response({ rates: { CNY: 7.21 }, time_last_update_unix: dayStamp("2026-09-15") }); }
    throw new Error(`unexpected ${url}`);
  };
}

test("NYSE calendar uses New York close, weekends, holidays and early closes", () => {
  assert.deepEqual(latestCompletedUsTradingSession(Date.parse("2026-09-15T22:00:00Z")).date, "2026-09-15");
  // Monday morning Beijing is Sunday in New York, so Friday is the last session.
  assert.equal(latestCompletedUsTradingSession(Date.parse("2026-09-14T00:00:00Z")).date, "2026-09-11");
  assert.equal(isUsTradingDay("2026-09-07"), false); // Labor Day
  assert.equal(latestCompletedUsTradingSession(Date.parse("2026-09-08T14:00:00Z")).date, "2026-09-04");
  assert.equal(isEarlyClose("2026-11-27"), true);
  assert.equal(isEarlyClose("2026-07-02"), false);
  assert.equal(isUsTradingDay("2026-07-03"), false);
  assert.equal(isEarlyClose("2026-07-03"), false);
  assert.equal(isEarlyClose("2026-12-24"), true);
  assert.equal(isUsTradingDay("2027-12-31"), true); // 2028 Jan 1 is Saturday.
  assert.equal(isUsTradingDay("2028-01-01"), false);
  assert.equal(isUsTradingDay("2023-01-02"), false); // Sunday New Year observed Monday.
  assert.equal(latestCompletedUsTradingSession(Date.parse("2027-12-31T21:00:00Z")).date, "2027-12-31");
  assert.equal(isEarlyClose("2027-07-02"), false);
  assert.equal(isEarlyClose("2027-12-23"), true);
  assert.equal(isEarlyClose("2027-12-24"), false);
  assert.equal(isEarlyClose("2028-07-03"), true);
  assert.equal(isUsTradingDay("2022-07-04"), false);
  assert.equal(isEarlyClose("2022-07-01"), true);
  assert.equal(isEarlyClose("2022-07-03"), false);
  assert.equal(latestCompletedUsTradingSession(Date.parse("2026-11-27T17:30:00Z")).date, "2026-11-25"); // 12:30 ET, not closed yet
  assert.equal(latestCompletedUsTradingSession(Date.parse("2026-11-27T18:10:00Z")).date, "2026-11-27"); // 13:10 ET, complete
});

test("stale primary quote automatically falls back only when backup has the completed session", async () => {
  const snapshot = await updateSnapshot({ apiKey: "test", now: NOW, fetcher: fetcher({ alphaDate: { QQQI: "2026-09-14" }, yahooPrice: { QQQI: 102.5 } }) });
  const price = snapshot.symbols.QQQI.price;
  assert.deepEqual({ symbol: price.symbol, price: price.price, price_date: price.price_date, source: price.source, fetched_at: price.fetched_at }, { symbol: "QQQI", price: 102.5, price_date: "2026-09-15", source: "Yahoo Finance Chart", fetched_at: new Date(NOW).toISOString() });
  assert.equal(snapshot.symbols.QQQI.price_status, "valid");
});

test("primary rate limit and a single-symbol data failure do not poison other ETFs or disguise stale data", async () => {
  const priorDates = { QQQI: "2026-09-14", SPYI: "2026-09-14", QNDX: "2026-09-14", SCHD: "2026-09-14" };
  const first = await updateSnapshot({ apiKey: "test", now: Date.parse("2026-09-14T22:00:00Z"), fetcher: fetcher({ alphaDate: priorDates, yahooDate: priorDates }) });
  const snapshot = await updateSnapshot({ previous: first, apiKey: "test", now: NOW, fetcher: fetcher({ alphaFails: ["SPYI"], yahooFails: ["SPYI"] }) });
  assert.equal(snapshot.symbols.QQQI.price_status, "valid");
  assert.equal(snapshot.symbols.SPYI.price_status, "stale");
  assert.equal(snapshot.symbols.SPYI.price.price_date, "2026-09-14");
  assert.equal(snapshot.symbols.SPYI.expected_price_date, "2026-09-15");
  assert.equal(snapshot.symbols.SPYI.price_error, "upstream_unavailable");
});

test("a failed retry retains a same-session close as valid instead of falsely marking it stale", async () => {
  const previous = { schemaVersion: 2, symbols: { QQQI: { price: { symbol: "QQQI", price: 100, price_date: "2026-09-15", source: "Nasdaq official close", fetched_at: "2026-09-15T22:00:00.000Z" } } } };
  const snapshot = await updateSnapshot({ previous, apiKey: "test", now: NOW, fetcher: fetcher({ alphaFails: ["QQQI"], yahooFails: ["QQQI"] }) });
  assert.equal(snapshot.symbols.QQQI.price_status, "valid");
  assert.equal(snapshot.symbols.QQQI.price.price_date, "2026-09-15");
  assert.equal(snapshot.symbols.QQQI.price_error, undefined);
});

test("Nasdaq historical close supplies the exact completed session when Alpha Vantage is stale", async () => {
  const now = Date.parse("2026-09-21T22:00:00Z");
  const snapshot = await updateSnapshot({ apiKey: "test", now, fetcher: fetcher({
    assertNasdaqHistoricalRange: true,
    alphaDate: { QNDX: "2026-09-18" },
    nasdaqHistorical: { QNDX: [
      { date: "09/18/2026", close: "$24.44" },
      { date: "09/21/2026", close: "$24.52" },
    ] },
  }) });
  const row = snapshot.symbols.QNDX;
  assert.equal(row.price.price, 24.52);
  assert.equal(row.price.price_date, "2026-09-21");
  assert.equal(row.price.source, "Nasdaq historical close");
  assert.equal(row.price_status, "valid");
  assert.equal(row.expected_price_date, "2026-09-21");
  assert.equal(row.price_error, undefined);
});

test("all price sources returning an older session retain the old price and mark it stale", async () => {
  const now = Date.parse("2026-09-21T22:00:00Z");
  const previous = { schemaVersion: 2, symbols: { QNDX: { price: { symbol: "QNDX", price: 24.44, price_date: "2026-09-18", source: "Yahoo Finance Chart", fetched_at: "2026-09-19T01:00:00.000Z" } } } };
  const snapshot = await updateSnapshot({ previous, apiKey: "test", now, fetcher: fetcher({
    alphaDate: { QNDX: "2026-09-18" },
    yahooDate: { QNDX: "2026-09-18" },
    nasdaqHistorical: { QNDX: [{ date: "09/18/2026", close: "$24.44" }] },
  }) });
  const row = snapshot.symbols.QNDX;
  assert.equal(row.price.price, 24.44);
  assert.equal(row.price.price_date, "2026-09-18");
  assert.equal(row.price_status, "stale");
  assert.equal(row.expected_price_date, "2026-09-21");
  assert.equal(row.price_error, "price_date_stale");
});

test("a verified current-session price remains valid when every remote price source fails", async () => {
  const now = Date.parse("2026-09-21T22:00:00Z");
  const previous = { schemaVersion: 2, symbols: { QNDX: { price: { symbol: "QNDX", price: 24.52, price_date: "2026-09-21", source: "Nasdaq historical close", fetched_at: "2026-09-21T22:00:00.000Z" } } } };
  const snapshot = await updateSnapshot({ previous, apiKey: "test", now, fetcher: fetcher({
    nasdaqHistoricalFails: ["QNDX"], alphaFails: ["QNDX"], yahooFails: ["QNDX"],
  }) });
  const row = snapshot.symbols.QNDX;
  assert.equal(row.price.price, 24.52);
  assert.equal(row.price.price_date, "2026-09-21");
  assert.equal(row.price_status, "valid");
  assert.equal(row.expected_price_date, "2026-09-21");
  assert.equal(row.price_error, undefined);
});

test("FX has a dated secondary source and preserves an explicit stale status when both fail", async () => {
  const secondary = await updateSnapshot({ apiKey: "", now: NOW, fetcher: fetcher({ fxPrimaryFails: true }) });
  assert.deepEqual(secondary.fx, { rate: 7.21, fx_date: "2026-09-15", source: "Open Exchange Rates", fetched_at: new Date(NOW).toISOString() });
  const failed = await updateSnapshot({ previous: secondary, apiKey: "", now: NOW + 3600000, fetcher: fetcher({ fxPrimaryFails: true, fxBackupFails: true }) });
  assert.equal(failed.fx.status, "stale"); assert.equal(failed.fx.fx_date, "2026-09-15");
});

test("NEOS remains an official Distribution Rate while QNDX uses a separately typed official yield", async () => {
  const snapshot = await updateSnapshot({ apiKey: "test", now: NOW, fetcher: fetcher({ shortHistory: ["QNDX"] }) });
  assert.deepEqual(snapshot.symbols.QQQI.dividend_rate, { rate: 0.1439, data_date: "2026-08-31", source: "NEOS official Distribution Rate", kind: "distribution_rate", fetched_at: new Date(NOW).toISOString() });
  assert.equal(snapshot.symbols.SPYI.dividend_rate.rate, 0.1215);
  assert.deepEqual(snapshot.symbols.QNDX.dividend_rate, { rate: 0.0044, data_date: "2026-09-15", source: "State Street official 30 Day SEC Yield", kind: "30_day_sec_yield", yield_type: "30 Day SEC Yield", coverage: "complete", fetched_at: new Date(NOW).toISOString(), status: "valid" });
  assert.equal(snapshot.symbols.SCHD.dividend_rate.coverage, "complete");
  assert.equal(snapshot.symbols.SCHD.dividend_rate.kind, "ttm_distribution_yield");
});

test("QNDX prefers State Street Fund Distribution Yield when the fund publishes one", async () => {
  const snapshot = await updateSnapshot({ apiKey: "test", now: NOW, fetcher: fetcher({ shortHistory: ["QNDX"], stateStreetFundYield: "1.23" }) });
  assert.deepEqual(snapshot.symbols.QNDX.dividend_rate, { rate: 0.0123, data_date: "2026-09-15", source: "State Street official Fund Distribution Yield", kind: "fund_distribution_yield", yield_type: "Fund Distribution Yield", coverage: "complete", fetched_at: new Date(NOW).toISOString(), status: "valid" });
});

test("QNDX falls back to a verified TTM Distribution Yield when State Street has no direct yield", async () => {
  const snapshot = await updateSnapshot({ apiKey: "test", now: NOW, fetcher: fetcher({ stateStreetNoYield: true }) });
  const rate = snapshot.symbols.QNDX.dividend_rate;
  assert.equal(rate.rate, 0.02);
  assert.equal(rate.kind, "ttm_distribution_yield");
  assert.equal(rate.yield_type, "TTM Distribution Yield");
  assert.equal(rate.data_date, "2026-09-01");
  assert.equal(rate.status, "valid");
});

test("QNDX uses Nasdaq official distributions before the existing Alpha Vantage/Yahoo fallback", async () => {
  const snapshot = await updateSnapshot({ apiKey: "test", now: NOW, fetcher: fetcher({ stateStreetNoYield: true, nasdaqDividends: { QNDX: [{ exOrEffDate: "09/01/2026", paymentDate: "09/10/2026", amount: "$1.50" }, { exOrEffDate: "09/15/2025", paymentDate: "09/25/2025", amount: "$0.50" }] } }) });
  const rate = snapshot.symbols.QNDX.dividend_rate;
  assert.equal(rate.rate, 0.02);
  assert.equal(rate.source, "Nasdaq official dividends");
  assert.equal(rate.yield_type, "TTM Distribution Yield");
  assert.equal(rate.data_date, "2026-09-01");
});

test("QNDX uses the ordinary ETF TTM fallback when State Street is unavailable", async () => {
  const snapshot = await updateSnapshot({ apiKey: "test", now: NOW, fetcher: fetcher({ stateStreetFails: true }) });
  assert.equal(snapshot.symbols.QNDX.dividend_rate.kind, "ttm_distribution_yield");
  assert.equal(snapshot.symbols.QNDX.dividend_rate.rate, 0.02);
  assert.equal(snapshot.symbols.QNDX.dividend_rate.status, "valid");
});

test("QNDX retains the last valid yield and marks it stale when every source fails", async () => {
  const previous = { schemaVersion: 2, symbols: { QNDX: { dividend_rate: { rate: 0.0044, data_date: "2026-09-15", source: "State Street official 30 Day SEC Yield", kind: "30_day_sec_yield", yield_type: "30 Day SEC Yield", coverage: "complete", fetched_at: "2026-09-15T22:00:00.000Z", status: "valid" } } } };
  const snapshot = await updateSnapshot({ previous, apiKey: "test", now: NOW + 3600000, fetcher: fetcher({ alphaFails: ["QNDX"], yahooFails: ["QNDX"], stateStreetFails: true }) });
  assert.equal(snapshot.symbols.QNDX.dividend_rate.rate, 0.0044);
  assert.equal(snapshot.symbols.QNDX.dividend_rate.data_date, "2026-09-15");
  assert.equal(snapshot.symbols.QNDX.dividend_rate.yield_type, "30 Day SEC Yield");
  assert.equal(snapshot.symbols.QNDX.dividend_rate.status, "stale");
});

test("NEOS failure keeps the last distribution rate and marks it stale", async () => {
  const previous = { schemaVersion: 2, symbols: { QQQI: { dividend_rate: { rate: 0.1428, data_date: "2026-09-30", source: "NEOS official Distribution Rate", kind: "distribution_rate", fetched_at: "2026-09-30T00:00:00.000Z" } } } };
  const snapshot = await updateSnapshot({ previous, apiKey: "test", now: NOW, fetcher: fetcher({ neosFails: true }) });
  assert.equal(snapshot.symbols.QQQI.dividend_rate.rate, 0.1428);
  assert.equal(snapshot.symbols.QQQI.dividend_rate.data_date, "2026-09-30");
  assert.equal(snapshot.symbols.QQQI.dividend_rate.kind, "distribution_rate");
  assert.equal(snapshot.symbols.QQQI.dividend_rate.status, "stale");
  assert.equal(snapshot.symbols.SPYI.dividend_rate.coverage, "insufficient");
  assert.equal(snapshot.symbols.SPYI.dividend_rate.status, "unavailable");
});


test("delayed publication retries only unresolved ETFs, with bounded delays and sanitized diagnostics", async () => {
  const base = fetcher({ alphaFails:["SPYI"], yahooFails:["SPYI"] });
  const calls = new Map(); const delays = []; const logs = [];
  const snapshot = await updateSnapshot({ now: NOW, apiKey: "SECRET-ONLY-TEST", priceAttempts: 3, retryDelays: [45000,90000], waiter: async ms => delays.push(ms), logger: entry => logs.push(entry), fetcher: async (url, opts) => {
    const match = /quote\/(\w+)\/historical/.exec(String(url));
    if (match) {
      const ticker = match[1]; calls.set(ticker, (calls.get(ticker)||0)+1);
      if (ticker === "SPYI" && calls.get(ticker) < 3) throw new Error("https://bad.test/?apikey=SECRET-ONLY-TEST");
      return response({ data: { tradesTable: { rows: [{date:"09/15/2026",close:"$100"}] } } });
    }
    return base(url, opts);
  } });
  assert.deepEqual(Object.fromEntries(calls), {QQQI:1,SPYI:3,QNDX:1,SCHD:1,XQQI:1,CHPY:1,TDAQ:1,GPIQ:1,GPIX:1});
  assert.deepEqual(delays, [45000,90000]);
  assert.equal(snapshot.refresh.summary.status, "complete");
  assert.equal(snapshot.refresh.summary.valid, SYMBOLS.length);
  assert.equal(JSON.stringify(logs).includes("SECRET-ONLY-TEST"), false);
  assert.equal(JSON.stringify(snapshot).includes("SECRET-ONLY-TEST"), false);
});

test("partial failure has an explicit summary and never rewrites the last valid price date", async () => {
  const previous = { symbols:{ SPYI:{price:{symbol:"SPYI",price:55,price_date:"2026-09-14",source:"test",fetched_at:"2026-09-14T22:00:00Z"}}}};
  const snapshot = await updateSnapshot({previous, now:NOW, apiKey:"test", fetcher:fetcher({alphaFails:["SPYI"],yahooFails:["SPYI"]})});
  assert.deepEqual(snapshot.refresh.summary, {status:"partial",valid:SYMBOLS.length-1,total:SYMBOLS.length,stale_symbols:["SPYI"],updated:SYMBOLS.length-1,failed_symbols:["SPYI"]});
  assert.equal(snapshot.symbols.CHPY.price_status, "valid");
  assert.equal(snapshot.symbols.QQQI.price_status, "valid");
  assert.equal(snapshot.symbols.SPYI.price.price_date,"2026-09-14");
  assert.equal(snapshot.symbols.SPYI.price.price,55);
});

test("Alpha Vantage rate limits stop further paid calls and the daily budget persists across runs", async () => {
  const base=fetcher(); let alphaCalls=0;
  const limited=async (url, opts)=>{
    if(String(url).includes("alphavantage")){alphaCalls++;return new Response(JSON.stringify({Information:"API rate limit reached with key SECRET"}));}
    return base(url,opts);
  };
  const snapshot=await updateSnapshot({now:NOW,apiKey:"SECRET",fetcher:limited,priceAttempts:3,waiter:async()=>{}});
  assert.equal(alphaCalls,1);
  assert.equal(snapshot.refresh.alpha_vantage_usage.count,1);
  alphaCalls=0;
  snapshot.refresh.alpha_vantage_usage.count=25;
  const next=await updateSnapshot({previous:snapshot,now:NOW+1000,apiKey:"SECRET",fetcher:limited});
  assert.equal(alphaCalls,0);
  assert.equal(next.refresh.alpha_vantage_usage.count,25);
  assert.equal(next.refresh.summary.valid,SYMBOLS.length); // Yahoo remains independent.
});

test("Yahoo daily rows select the completed session and cannot promote a live intraday row", async () => {
  const fetchedAt="2026-09-16T16:00:00Z";
  const price=await fetchYahooPrice("QQQI", async()=>response({chart:{result:[{timestamp:[dayStamp("2026-09-15"),dayStamp("2026-09-16")],indicators:{quote:[{close:[100,999]}]}}]}}),fetchedAt);
  assert.equal(price.price_date,"2026-09-15");
  assert.equal(price.price,100);
});


test("US daylight saving transitions validate the exchange close rather than a fixed UTC hour", () => {
  for (const [instant, expected] of [
    ["2026-03-09T19:59:00Z","2026-03-06"], ["2026-03-09T20:00:00Z","2026-03-09"],
    ["2026-11-02T20:59:00Z","2026-10-30"], ["2026-11-02T21:00:00Z","2026-11-02"],
    ["2026-11-26T23:00:00Z","2026-11-25"],
  ]) assert.equal(latestCompletedUsTradingSession(Date.parse(instant)).date,expected);
});

test("a delayed ordinary ETF close recalculates TTM with the accepted final close", async () => {
  const base=fetcher({alphaFails:["SCHD"],yahooFails:["SCHD"],nasdaqDividends:{SCHD:[{exOrEffDate:"09/01/2026",amount:"$1"},{exOrEffDate:"09/15/2025",amount:"$1"}]}}); let attempt=0;
  const previous={symbols:{SCHD:{price:{symbol:"SCHD",price:50,price_date:"2026-09-14",source:"test",fetched_at:"2026-09-14T22:00:00Z"}}}};
  const snapshot=await updateSnapshot({previous,now:NOW,apiKey:"test",priceAttempts:2,waiter:async()=>{},fetcher:async(url,opts)=>{
    if(String(url).includes("quote/SCHD/historical")) {
      if(++attempt===1) throw new Error("network");
      return response({data:{tradesTable:{rows:[{date:"09/15/2026",close:"$100"}]}}});
    }
    return base(url,opts);
  }});
  assert.equal(snapshot.symbols.SCHD.dividend_rate.rate,.02);
  assert.equal(snapshot.symbols.SCHD.price.price,100);
});


test("retaining same-session prices cannot disguise a failed fetch as a successful refresh", async () => {
  const previous={symbols:Object.fromEntries(["QQQI","SPYI","QNDX","SCHD","XQQI"].map(symbol=>[symbol,{price:{symbol,price:100,price_date:"2026-09-15",source:"test",fetched_at:"2026-09-15T21:00:00Z"}}]))};
  const snapshot=await updateSnapshot({previous,now:NOW,fetcher:async()=>{throw new Error("offline");}});
  assert.equal(snapshot.refresh.summary.status,"partial");
  assert.equal(snapshot.refresh.summary.updated,0);
  assert.equal(snapshot.refresh.summary.valid,5);
  assert.equal(snapshot.refresh.summary.failed_symbols.length,SYMBOLS.length);
  assert.equal(snapshot.refresh.freshness, "stale");
  for (const symbol of ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI"]) {
    assert.equal(snapshot.symbols[symbol].price_status, "valid");
    assert.equal(snapshot.symbols[symbol].price.fetched_at, "2026-09-15T21:00:00.000Z");
  }
  assert.equal(snapshot.symbols.CHPY.price_status, "stale");
  assert.equal(snapshot.symbols.CHPY.price, undefined);
  assert.equal(snapshot.symbols.CHPY.price_error, "upstream_unavailable");
});


const xqqiHistory = `<table><tr><th>Declaration Date</th><th>Ex-Div Date</th><th>Record Date</th><th>Payable Date</th><th>Amount ($)</th></tr><tr><td>10/06/2026</td><td>10/07/2026</td><td>10/07/2026</td><td>10/09/2026</td><td>$0.8823</td></tr><tr><td>11/03/2026</td><td>11/04/2026</td><td>11/04/2026</td><td>11/06/2026</td><td></td></tr></table>`;
test("XQQI official history reads real dates and amounts and ignores empty future calendar rows", async () => {
  const f = async () => ({ok:true,text:async()=>neos("21.04")+xqqiHistory});
  const history = await fetchNeosDividends("XQQI", f, new Date(NOW).toISOString());
  assert.deepEqual(history.data,[{ex_date:"2026-10-07",payment_date:"2026-10-09",amount:.8823,declaration_date:"2026-10-06",record_date:"2026-10-07"}]);
  assert.equal((await fetchNeosDistributionRate("XQQI", f, new Date(NOW).toISOString())).rate,.2104);
  await assert.rejects(fetchNeosDistributionRate("XQQI", async()=>({ok:true,text:async()=>"Annualized Distribution Target 19-23%"}),new Date(NOW).toISOString()));
});
test("XQQI failed sources preserve old price, official dividends, rate and their original timestamps", async () => {
  const base=fetcher();
  const first=await updateSnapshot({now:NOW,apiKey:"test",fetcher:async(url,opts)=>String(url).includes("neosfunds.com/xqqi")?{ok:true,text:async()=>neos("21.04")+xqqiHistory}:base(url,opts)});
  const old=first.symbols.XQQI;
  const failed=await updateSnapshot({previous:first,now:NOW+86400000,fetcher:async()=>{throw new Error("offline");}});
  const row=failed.symbols.XQQI;
  assert.deepEqual(row.price,old.price); assert.equal(row.price_status,"stale");
  assert.deepEqual(row.dividends.data,old.dividends.data); assert.equal(row.dividends.fetched_at,old.dividends.fetched_at); assert.equal(row.dividends.status,"stale");
  assert.equal(row.dividend_rate.rate,old.dividend_rate.rate); assert.equal(row.dividend_rate.fetched_at,old.dividend_rate.fetched_at); assert.equal(row.dividend_rate.status,"stale");
});

test("official stale XQQI close retains its true date and cannot count as a successful current fetch", async () => {
  const page="Annualized Distribution Target 19-23% Pricing Information Data as of 10/20/2026 Closing NAV Price Net Asset Value $47.89 Daily Change ($) $-0.11 Daily Change (%) -0.23% Closing Market Price Spacer column Market Price $47.87 Daily Change ($) $-0.14 Daily Change (%) -0.28%";
  const f=async url=>{if(String(url).includes("neosfunds.com/xqqi"))return {ok:true,text:async()=>page};throw new Error("offline");};
  const price=await fetchNeosPrice("XQQI",f,"2026-10-22T00:00:00.000Z");
  assert.equal(price.price,47.87); assert.notEqual(price.price,47.89); assert.equal(price.price_date,"2026-10-20");
  assert.equal(price.change,-0.14); assert.equal(price.change_percent,-0.0028);
  const snapshot=await updateSnapshot({now:Date.parse("2026-10-22T00:00:00Z"),fetcher:f});
  assert.deepEqual(snapshot.symbols.XQQI.price,price); assert.equal(snapshot.symbols.XQQI.price_status,"stale");
  assert.equal(snapshot.refresh.summary.updated,0);
  assert.equal(snapshotIsPublishable(snapshot),false);
});

test("XQQI quote refresh keeps the Nasdaq close, session change and price history", async () => {
  const now = Date.parse("2026-10-22T01:48:00Z");
  const snapshot = await updateSnapshot({ now, apiKey: "test", fetcher: fetcher({
    nasdaqHistorical: { XQQI: [{ date: "10/21/2026", close: "$48.57" }, { date: "10/20/2026", close: "$47.87" }, { date: "10/22/2026", close: "$99.99" }] },
    alphaFails: ["XQQI"], yahooFails: ["XQQI"],
  }) });
  const row = snapshot.symbols.XQQI;
  assert.equal(row.price.price, 48.57);
  assert.equal(row.price.price_date, "2026-10-21");
  assert.equal(row.price.source, "Nasdaq historical close");
  assert.equal(row.price.change, 0.7);
  assert.equal(row.price_status, "valid");
  assert.deepEqual(row.price_history.map(item => item.date), ["2026-10-21", "2026-10-20"]);
});

test("an incomplete refresh does not replace the last snapshot file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xqqi-"));
  const output = join(dir, "market.json");
  const original = "{\"schemaVersion\":2,\"keep\":true}\n";
  await writeFile(output, original);
  const snapshot = await run({ output, now: NOW, priceAttempts: 1, waiter: async () => {}, fetcher: async () => { throw new Error("offline"); } });
  assert.equal(snapshotIsPublishable(snapshot), false);
  assert.equal(snapshot.refresh.freshness, "stale");
  assert.equal(await readFile(output, "utf8"), original);
});

test("Nasdaq timeouts are retried before Alpha Vantage is called", async () => {
  let nasdaq = 0;
  let alphaQuotes = 0;
  const base = fetcher({ nasdaqHistorical: { QQQI: [{ date: "09/15/2026", close: "$100" }] } });
  const snapshot = await updateSnapshot({ now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: async (url, opts) => {
    const text = String(url);
    if (text.includes("alphavantage") && text.includes("function=GLOBAL_QUOTE") && text.includes("symbol=QQQI")) alphaQuotes++;
    if (text.includes("/QQQI/historical")) {
      nasdaq++;
      if (nasdaq < 3) { const error = new Error("timed out"); error.name = "TimeoutError"; throw error; }
    }
    return base(url, opts);
  } });
  assert.equal(nasdaq, 3);
  assert.equal(alphaQuotes, 0);
  assert.equal(snapshot.symbols.QQQI.price.source, "Nasdaq historical close");
  assert.equal(snapshot.symbols.QQQI.price.price_date, "2026-09-15");
  assert.equal(snapshot.refresh.freshness, "current");
});

test("an unresolved ETF gets a fourth price round", async () => {
  const delays = [];
  let calls = 0;
  const base = fetcher({ alphaFails: ["SPYI"], yahooFails: ["SPYI"] });
  const snapshot = await updateSnapshot({ now: NOW, apiKey: "test", priceAttempts: 4, retryDelays: [10, 20, 30], waiter: async (ms) => delays.push(ms), fetcher: async (url, opts) => {
    if (String(url).includes("/SPYI/historical")) {
      calls++;
      if (calls < 4) throw new Error("not ready");
      return response({ data: { tradesTable: { rows: [{ date: "09/15/2026", close: "$100" }] } } });
    }
    return base(url, opts);
  } });
  assert.equal(calls, 4);
  assert.deepEqual(delays, [10, 20, 30]);
  assert.equal(snapshot.symbols.SPYI.price.price, 100);
  assert.equal(snapshot.refresh.freshness, "current");
});

const withXqqiHistory = (options) => {
  const base = fetcher(options);
  return async (url, opts) => String(url).includes("neosfunds.com/xqqi") ? { ok: true, text: async () => neos("21.04") + xqqiHistory } : base(url, opts);
};

test("a missed session keeps last good quotes, marks them stale, and does not rewrite an unchanged stale file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stale-"));
  const output = join(dir, "market.json");
  const live = withXqqiHistory();
  const first = await run({ output, now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: live });
  assert.equal(snapshotIsPublishable(first), true);
  assert.equal(first.refresh.freshness, "current");
  const before = JSON.parse(await readFile(output, "utf8"));
  const older = Object.fromEntries(["QQQI", "SPYI", "QNDX", "SCHD", "XQQI"].map((symbol) => [symbol, "2026-09-15"]));
  const lagged = withXqqiHistory({
    alphaDate: older,
    yahooDate: older,
    nasdaqHistorical: Object.fromEntries(["QQQI", "SPYI", "QNDX", "SCHD", "XQQI"].map((symbol) => [symbol, [{ date: "09/15/2026", close: "$100" }]])),
  });
  const next = Date.parse("2026-09-16T22:00:00Z");
  const stale = await run({ output, now: next, apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: lagged });
  assert.equal(snapshotIsPublishable(stale), false);
  assert.equal(stale.refresh.freshness, "stale");
  assert.equal(stale.refresh.target_price_date, "2026-09-16");
  const written = JSON.parse(await readFile(output, "utf8"));
  assert.equal(written.refresh.freshness, "stale");
  assert.equal(written.symbols.QQQI.price_status, "stale");
  assert.equal(written.symbols.QQQI.price_error, "price_date_stale");
  assert.equal(written.symbols.QQQI.price.price_date, "2026-09-15");
  assert.equal(written.symbols.QQQI.price.price, before.symbols.QQQI.price.price);
  assert.equal(written.symbols.QQQI.price.fetched_at, before.symbols.QQQI.price.fetched_at);
  assert.ok(written.symbols.QQQI.dividends.data.length > 0);
  assert.equal(written.symbols.SCHD.price_status, "stale");
  assert.equal(written.symbols.XQQI.price_status, "stale");
  const marked = await readFile(output, "utf8");
  const again = await run({ output, now: next + 60000, apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: lagged });
  assert.equal(again.refresh.freshness, "stale");
  assert.equal(await readFile(output, "utf8"), marked);
});

test("a thinner Yahoo dividend feed does not replace a verified history for the same ex date", async () => {
  const previous = { schemaVersion: 2, symbols: { SCHD: { dividends: { data: [
    { ex_date: "2026-09-23", payment_date: "2026-09-28", amount: 0.2665, declaration_date: "2026-02-18", record_date: "2026-09-23" },
    { ex_date: "2026-06-24", payment_date: "2026-06-29", amount: 0.25, declaration_date: "2026-02-18", record_date: "2026-06-24" },
    ...Array.from({ length: 10 }, (_, index) => ({ ex_date: `2025-${String(12 - index).padStart(2, "0")}-24`, payment_date: `2025-${String(12 - index).padStart(2, "0")}-28`, amount: 0.2 })),
  ], source: "Alpha Vantage Dividends", fetched_at: "2026-09-15T21:00:00.000Z", status: "valid" } } } };
  const snapshot = await updateSnapshot({ previous, now: NOW, apiKey: "", priceAttempts: 1, waiter: async () => {}, fetcher: fetcher({ nasdaqDividendFails: ["SCHD"] }) });
  const row = snapshot.symbols.SCHD.dividends;
  assert.equal(row.source, "Alpha Vantage Dividends");
  assert.equal(row.data.length, 12);
  assert.equal(row.data[0].payment_date, "2026-09-28");
  assert.equal(row.data[0].amount, 0.2665);
  assert.equal(row.status, "stale");
  assert.equal(row.fetched_at, "2026-09-15T21:00:00.000Z");
});

test("a later run does not rewrite a snapshot whose market fields are unchanged", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fresh-"));
  const output = join(dir, "market.json");
  const live = withXqqiHistory();
  const first = await run({ output, now: NOW, apiKey: "", priceAttempts: 1, waiter: async () => {}, fetcher: live });
  assert.equal(first.refresh.freshness, "current");
  const original = await readFile(output, "utf8");
  const second = await run({ output, now: NOW + 3600000, apiKey: "", priceAttempts: 1, waiter: async () => {}, fetcher: live });
  assert.equal(snapshotIsPublishable(second), true);
  assert.equal(await readFile(output, "utf8"), original);
});

test("cash close and Beijing deadline follow New York daylight saving and early closes", () => {
  assert.equal(new Date(cashCloseUtc("2026-11-03").closeAt).toISOString(), "2026-11-03T21:00:00.000Z");
  assert.equal(new Date(beijingMorningDeadline(cashCloseUtc("2026-11-03").closeAt)).toISOString(), "2026-11-04T00:00:00.000Z");
  assert.equal(new Date(cashCloseUtc("2026-03-09").closeAt).toISOString(), "2026-03-09T20:00:00.000Z");
  assert.equal(new Date(beijingMorningDeadline(cashCloseUtc("2026-03-09").closeAt)).toISOString(), "2026-03-10T00:00:00.000Z");
  assert.equal(cashCloseUtc("2026-11-27").earlyClose, true);
  assert.equal(new Date(cashCloseUtc("2026-11-27").closeAt).toISOString(), "2026-11-27T18:00:00.000Z");
  const before = watchPlan(Date.parse("2026-11-03T18:24:00Z"));
  assert.equal(before.phase, "wait");
  assert.equal(before.targetDate, "2026-11-03");
  assert.equal(new Date(before.waitUntil).toISOString(), "2026-11-03T21:10:00.000Z");
  assert.equal(new Date(before.deadline).toISOString(), "2026-11-04T00:00:00.000Z");
  const summer = watchPlan(Date.parse("2026-07-15T18:00:00Z"));
  assert.equal(summer.phase, "wait");
  assert.equal(new Date(summer.waitUntil).toISOString(), "2026-07-15T20:10:00.000Z");
  const late = watchPlan(Date.parse("2026-11-04T00:48:00Z"));
  assert.equal(late.phase, "final");
  assert.equal(late.targetDate, "2026-11-03");
});

test("Nasdaq official close supplies the session when the historical table is still behind", async () => {
  const now = Date.parse("2026-11-03T21:20:00Z");
  const snapshot = await updateSnapshot({
    previous: { symbols: { QQQI: { price_history: [{ date: "2026-11-02", close: 51.05 }] } } },
    now, apiKey: "", priceAttempts: 1, waiter: async () => {}, fetcher: fetcher({
    nasdaqHistorical: { QQQI: [{ date: "11/02/2026", close: "$51.05" }] },
    nasdaqInfo: { QQQI: { lastSalePrice: "$51.31", lastTradeTimestamp: "Closed at Nov 3, 2026 4:00 PM ET" } },
    alphaFails: ["QQQI"],
  }) });
  const row = snapshot.symbols.QQQI;
  assert.equal(row.price.price, 51.31);
  assert.equal(row.price.price_date, "2026-11-03");
  assert.equal(row.price.source, "Nasdaq official close");
  assert.equal(row.price_status, "valid");
  assert.equal(row.price.change, 0.26);
  assert.equal(snapshot.refresh.price_attempts.some((entry) => entry.symbol === "QQQI" && entry.source === "Alpha Vantage"), false);
});

test("a pre-close run waits for the New York bell and does not publish the previous session as done", async () => {
  const dir = await mkdtemp(join(tmpdir(), "watch-"));
  const output = join(dir, "market.json");
  let clock = Date.parse("2026-11-03T18:24:00Z");
  const waits = [];
  const base = withXqqiHistory();
  const fetcherForClock = async (url, opts) => {
    const text = String(url);
    if (text.includes("/historical")) return response({ data: { tradesTable: { rows: [{ date: "11/02/2026", close: "$51.05" }] } } });
    if (text.includes("/info")) {
      const closed = clock >= Date.parse("2026-11-03T21:00:00Z");
      return response({ data: { secondaryData: { lastSalePrice: closed ? "$51.31" : "$51.05", lastTradeTimestamp: closed ? "Closed at Nov 3, 2026 4:00 PM ET" : "Closed at Nov 2, 2026 4:00 PM ET" } } });
    }
    return base(url, opts);
  };
  const result = await runWatch({
    output, apiKey: "test", pollMs: 60_000, priceAttempts: 1, retryDelays: [], alphaMinIntervalMs: 0,
    now: () => clock,
    waiter: async (ms) => { waits.push(ms); clock += ms; },
    fetcher: fetcherForClock,
  });
  assert.equal(waits.length, 1);
  assert.equal(waits[0], Date.parse("2026-11-03T21:10:00Z") - Date.parse("2026-11-03T18:24:00Z"));
  assert.equal(result.fresh, true);
  assert.equal(result.snapshot.refresh.target_price_date, "2026-11-03");
  assert.equal(result.snapshot.symbols.QQQI.price.price, 51.31);
  assert.equal(result.snapshot.symbols.SPYI.price.price_date, "2026-11-03");
  const written = JSON.parse(await readFile(output, "utf8"));
  assert.equal(written.refresh.freshness, "current");
  assert.equal(written.symbols.SCHD.price.price_date, "2026-11-03");
});

test("after the Beijing deadline a missing session is stale instead of a successful previous close", async () => {
  const dir = await mkdtemp(join(tmpdir(), "deadline-"));
  const output = join(dir, "market.json");
  const prior = withXqqiHistory({
    nasdaqInfo: Object.fromEntries(SYMBOLS.map((symbol) => [symbol, { lastSalePrice: "$10", lastTradeTimestamp: "Closed at Nov 2, 2026 4:00 PM ET" }])),
  });
  await run({ output, now: Date.parse("2026-11-03T18:00:00Z"), apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: prior });
  let clock = Date.parse("2026-11-04T00:48:00Z");
  const stalled = async (url, opts) => {
    if (String(url).includes("/info") || String(url).includes("/historical")) {
      if (String(url).includes("/info")) return response({ data: { secondaryData: { lastSalePrice: "$10", lastTradeTimestamp: "Closed at Nov 2, 2026 4:00 PM ET" } } });
      return response({ data: { tradesTable: { rows: [{ date: "11/02/2026", close: "$10" }] } } });
    }
    return prior(url, opts);
  };
  const result = await runWatch({
    output, apiKey: "", priceAttempts: 1, retryDelays: [], pollMs: 60_000,
    now: () => clock,
    waiter: async (ms) => { clock += ms; },
    fetcher: stalled,
  });
  assert.equal(result.fresh, false);
  assert.equal(result.plan.phase, "final");
  assert.equal(result.snapshot.refresh.freshness, "stale");
  assert.equal(result.snapshot.refresh.target_price_date, "2026-11-03");
  const written = JSON.parse(await readFile(output, "utf8"));
  assert.equal(written.symbols.QQQI.price_status, "stale");
  assert.equal(written.symbols.QQQI.price.price_date, "2026-11-02");
  assert.equal(written.refresh.freshness, "stale");
});

const verifiedHistory = {
  data: [
    { ex_date: "2026-10-07", payment_date: "2026-10-09", declaration_date: "2026-10-06", record_date: "2026-10-07", amount: 0.8823 },
    { ex_date: "2026-09-02", payment_date: "2026-09-04", declaration_date: "2026-09-01", record_date: "2026-09-02", amount: 0.8403 },
    { ex_date: "2026-02-04", payment_date: "2026-02-06", declaration_date: "2026-02-03", record_date: "2026-02-04", amount: 0.85 },
  ],
  source: "NEOS official Distribution History",
  fetched_at: "2026-10-08T00:00:00.000Z",
  status: "valid",
};

test("a shorter newer distribution list keeps older ex dates and can correct one amount", () => {
  const merged = mergeDividends(verifiedHistory, {
    data: [{ ex_date: "2026-11-04", payment_date: "2026-11-06", declaration_date: "2026-11-03", record_date: "2026-11-04", amount: 0.7548 }, { ex_date: "2026-10-07", amount: 0.88 }],
    source: "NEOS official Distribution History",
    fetched_at: "2026-11-10T01:05:37.000Z",
  });
  const amounts = Object.fromEntries(merged.dividends.data.map((row) => [row.ex_date, row.amount]));
  assert.equal(amounts["2026-11-04"], 0.7548);
  assert.equal(amounts["2026-10-07"], 0.88);
  assert.equal(amounts["2026-09-02"], 0.8403);
  assert.equal(amounts["2026-02-04"], 0.85);
  assert.equal(merged.dividends.data.find((row) => row.ex_date === "2026-10-07").amount_provenance[0].previous_amount, 0.8823);
  assert.ok(merged.notes.some((note) => note.kind === "preserved_absent" && note.ex_date === "2026-02-04"));
  const again = mergeDividends(merged.dividends, {
    data: [{ ex_date: "2026-11-04", amount: 0.7548 }, { ex_date: "2026-10-07", amount: 0.88 }],
    source: "NEOS official Distribution History",
    fetched_at: "2026-11-10T02:00:00.000Z",
  });
  assert.equal(again.dividends.data.filter((row) => row.ex_date === "2026-10-07").length, 1);
  assert.equal(again.dividends.data.find((row) => row.ex_date === "2026-10-07").amount_provenance.length, 1);
});

test("an empty distribution list and a blank amount keep the known non-zero row", () => {
  const empty = mergeDividends(verifiedHistory, { data: [], source: "NEOS official Distribution History", fetched_at: "2026-11-10T00:00:00.000Z" });
  assert.equal(empty.fresh, false);
  assert.equal(empty.dividends.data.length, 3);
  assert.equal(empty.dividends.data[0].amount, 0.8823);
  const blank = mergeDividends(verifiedHistory, {
    data: [{ ex_date: "2026-10-07", amount: "" }, { ex_date: "2026-12-02", amount: null }, { ex_date: "2026-11-04", amount: "0.7548" }],
    source: "NEOS official Distribution History",
    fetched_at: "2026-11-10T00:00:00.000Z",
  });
  assert.equal(blank.dividends.data.find((row) => row.ex_date === "2026-10-07").amount, 0.8823);
  assert.equal(blank.dividends.data.find((row) => row.ex_date === "2026-11-04").amount, 0.7548);
  assert.equal(blank.dividends.data.some((row) => row.ex_date === "2026-12-02"), false);
  assert.ok(blank.notes.some((note) => note.kind === "missing_amount" && note.ex_date === "2026-10-07"));
  assert.ok(blank.notes.some((note) => note.kind === "missing_amount" && note.ex_date === "2026-12-02"));
});

test("an explicit zero is stored and a lower-priority conflict does not override a known amount", () => {
  const zero = mergeDividends(null, { data: [{ ex_date: "2026-05-06", amount: "0", payment_date: "2026-05-08" }], source: "Nasdaq official dividends", fetched_at: "2026-05-08T00:00:00.000Z" });
  assert.equal(zero.dividends.data[0].amount, 0);
  const stillZero = mergeDividends(zero.dividends, { data: [{ ex_date: "2026-05-06", amount: "" }], source: "Nasdaq official dividends", fetched_at: "2026-05-09T00:00:00.000Z" });
  assert.equal(stillZero.fresh, false);
  assert.equal(stillZero.dividends.data[0].amount, 0);
  const distinct = mergeDividends(zero.dividends, {
    data: [
      { ex_date: "2026-05-06", amount: "0", payment_date: "2026-05-08" },
      { ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-08" },
    ],
    source: "Nasdaq official dividends",
    fetched_at: "2026-05-09T00:00:00.000Z",
  });
  // Same ex date + same payment date: one payment, the zero placeholder is
  // revised to the explicit amount instead of booking both rows.
  assert.deepEqual(distinct.dividends.data.map((row) => row.amount), [0.1]);
  assert.ok(distinct.notes.some((note) => note.kind === "distinct_amounts" && note.classification === "ambiguous_single_payment"));
  const conflict = mergeDividends(verifiedHistory, {
    data: [{ ex_date: "2026-10-07", amount: 0.1, payment_date: "2026-10-09" }],
    source: "Yahoo Finance Dividends",
    fetched_at: "2026-11-10T00:00:00.000Z",
  });
  assert.equal(conflict.dividends.data.find((row) => row.ex_date === "2026-10-07").amount, 0.8823);
  assert.ok(conflict.notes.some((note) => note.kind === "conflict" && note.incoming_amount === 0.1));
});

test("XQQI official November row is retained when a later table is only that row, and a blank December is not invented", async () => {
  const page = `<table><tr><th>Declaration Date</th><th>Ex-Div Date</th><th>Record Date</th><th>Payable Date</th><th>Amount ($)</th></tr>
    <tr><td>11/03/2026</td><td>11/04/2026</td><td>11/04/2026</td><td>11/06/2026</td><td>$0.7548</td></tr>
    <tr><td>10/06/2026</td><td>10/07/2026</td><td>10/07/2026</td><td>10/09/2026</td><td>$0.8823</td></tr>
    <tr><td>12/01/2026</td><td>12/02/2026</td><td>12/02/2026</td><td>12/04/2026</td><td></td></tr></table>`;
  const full = await fetchNeosDividends("XQQI", async () => ({ ok: true, text: async () => page }), "2026-11-10T01:05:37.000Z");
  assert.deepEqual(full.data.map((row) => [row.ex_date, row.amount]), [["2026-11-04", 0.7548], ["2026-10-07", 0.8823]]);
  const onlyLatest = `<table><tr><th>Declaration Date</th><th>Ex-Div Date</th><th>Record Date</th><th>Payable Date</th><th>Amount ($)</th></tr>
    <tr><td>11/03/2026</td><td>11/04/2026</td><td>11/04/2026</td><td>11/06/2026</td><td>$0.7548</td></tr></table>`;
  const previous = { schemaVersion: 2, symbols: { XQQI: { dividends: full } } };
  const snapshot = await updateSnapshot({ previous, now: Date.parse("2026-11-10T01:05:37Z"), fetcher: async (url) => String(url).includes("neosfunds.com/xqqi") ? { ok: true, text: async () => onlyLatest } : fetcher()(url) });
  const rows = snapshot.symbols.XQQI.dividends.data;
  assert.equal(rows.find((row) => row.ex_date === "2026-11-04").amount, 0.7548);
  assert.equal(rows.find((row) => row.ex_date === "2026-10-07").amount, 0.8823);
  assert.equal(rows.some((row) => row.ex_date === "2026-12-02"), false);
});

test("weekend keeps Friday as the completed session, and Monday after the close marks all five stale when sources are still Friday", async () => {
  const friday = "2026-11-06";
  const previous = { schemaVersion: 2, symbols: Object.fromEntries(SYMBOLS.map((symbol) => [symbol, {
    price: { symbol, price: 10 + symbol.length, price_date: friday, source: "Nasdaq official close", fetched_at: "2026-11-07T02:19:50.000Z" },
    dividends: { data: [{ ex_date: "2026-10-21", amount: 0.5, payment_date: "2026-10-23" }], source: symbol === "CHPY" ? "YieldMax official Distribution History" : "Nasdaq official dividends", fetched_at: "2026-11-07T02:19:50.000Z" },
  }])) };
  const older = Object.fromEntries(SYMBOLS.map((symbol) => [symbol, friday]));
  const sources = {
    alphaDate: older, yahooDate: older,
    nasdaqHistorical: Object.fromEntries(SYMBOLS.map((symbol) => [symbol, [{ date: "11/06/2026", close: "$10" }]])),
    nasdaqInfo: Object.fromEntries(SYMBOLS.map((symbol) => [symbol, { lastSalePrice: "$10", lastTradeTimestamp: "Closed at Nov 6, 2026 4:00 PM ET" }])),
  };
  const weekend = await updateSnapshot({ previous, now: Date.parse("2026-11-08T12:00:00Z"), apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: fetcher(sources) });
  assert.equal(weekend.refresh.target_price_date, friday);
  assert.equal(weekend.refresh.freshness, "current");
  const snapshot = await updateSnapshot({ previous, now: Date.parse("2026-11-09T22:40:00Z"), apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: fetcher(sources) });
  assert.equal(snapshot.refresh.target_price_date, "2026-11-09");
  assert.equal(snapshot.refresh.freshness, "stale");
  for (const symbol of SYMBOLS) {
    assert.equal(snapshot.symbols[symbol].price_status, "stale", symbol);
    assert.equal(snapshot.symbols[symbol].price.price_date, friday, symbol);
    assert.equal(snapshot.symbols[symbol].expected_price_date, "2026-11-09", symbol);
    assert.equal(snapshot.symbols[symbol].price_error, "price_date_stale", symbol);
    assert.ok(snapshot.symbols[symbol].dividends.data.length >= 1, symbol);
  }
  const beforeMondayClose = watchPlan(Date.parse("2026-11-09T18:05:00Z"));
  assert.equal(beforeMondayClose.phase, "wait");
  assert.equal(beforeMondayClose.targetDate, "2026-11-09");
  assert.equal(new Date(beforeMondayClose.waitUntil).toISOString(), "2026-11-09T21:10:00.000Z");
  assert.equal(new Date(beforeMondayClose.deadline).toISOString(), "2026-11-10T00:00:00.000Z");
  const compensation = watchPlan(Date.parse("2026-11-10T00:17:00Z"));
  assert.equal(compensation.phase, "final");
  assert.equal(compensation.targetDate, "2026-11-09");
  const early = watchPlan(Date.parse("2026-11-27T18:05:00Z"));
  assert.equal(early.phase, "wait");
  assert.equal(early.targetDate, "2026-11-27");
  assert.equal(early.earlyClose, true);
  assert.equal(new Date(early.waitUntil).toISOString(), "2026-11-27T18:10:00.000Z");
  const holiday = watchPlan(Date.parse("2026-11-26T18:05:00Z"));
  assert.equal(holiday.targetDate, "2026-11-25");
  assert.equal(isUsTradingDay("2026-11-26"), false);
  const report = buildRunSummary({ snapshot, plan: compensation, fresh: false });
  assert.equal(report.lines.length, SYMBOLS.length);
  assert.match(report.lines.join("\n"), /QQQI/);
  assert.match(report.lines.join("\n"), /XQQI/);
  assert.match(report.header, /2026-11-09/);
});

test("a malformed upstream response and a write failure both leave the last snapshot file in place", async () => {
  const dir = await mkdtemp(join(tmpdir(), "guard-"));
  const output = join(dir, "market.json");
  const original = `${JSON.stringify({ schemaVersion: 2, keep: true, symbols: { QQQI: { price: { price: 1, price_date: "2026-11-06" } } } })}\n`;
  await writeFile(output, original);
  const malformed = await run({ output, now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: async () => ({ ok: true, json: async () => { throw new SyntaxError("malformed"); }, text: async () => "not-html" }) });
  assert.equal(malformed.refresh.freshness, "stale");
  assert.equal(await readFile(output, "utf8"), original);
  await writeFile(join(dir, "not-a-directory"), "blocked");
  await assert.rejects(run({ output: join(dir, "not-a-directory", "market.json"), now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: fetcher() }));
  assert.equal(await readFile(output, "utf8"), original);
});

test("CHPY reader accepts the NYSE Arca fund and rejects the European UCITS share class", async () => {
  const fetchedAt = "2026-11-12T03:30:00.000Z";
  const history = await fetchYieldMaxDividends("CHPY", async () => ({ ok: true, text: async () => chpyPage() }), fetchedAt);
  assert.equal(history.source, "YieldMax official Distribution History");
  assert.equal(history.identity.cusip, "88636R693");
  assert.equal(history.identity.exchange, "NYSE Arca");
  assert.equal(history.identity.currency, "USD");
  assert.equal(history.identity.frequency, "weekly");
  assert.equal(history.identity.inception, "2025-04-02");
  assert.equal(history.data.some((row) => row.amount === 0.4572), false);
  const cross = history.data.find((row) => row.ex_date === "2026-09-30");
  assert.deepEqual(cross, { ex_date: "2026-09-30", declaration_date: "2026-09-29", record_date: "2026-09-30", payment_date: "2026-10-01", amount: 0.5385 });
  const blank = await fetchYieldMaxDividends("CHPY", async () => ({ ok: true, text: async () => chpyPage({ blank: true }) }), fetchedAt);
  assert.equal(blank.data.some((row) => row.ex_date === "2025-11-12"), false);
  await assert.rejects(fetchYieldMaxDividends("CHPY", async () => ({ ok: true, text: async () => chpyPage({ ucits: true }) }), fetchedAt), /invalid_data/);
  await assert.rejects(fetchYieldMaxPrice("CHPY", async () => ({ ok: true, text: async () => "YieldMax Semiconductor Option Income UCITS ETF IE000T8QD852 CHPY" }), fetchedAt), /invalid_data/);
  const price = await fetchYieldMaxPrice("CHPY", async () => ({ ok: true, text: async () => chpyPage() }), fetchedAt);
  assert.equal(price.price, 52.41);
  assert.equal(price.price_date, "2026-11-10");
  assert.equal(price.source, "YieldMax official Closing Price");
  const official = await fetchYieldMaxDistributionRate("CHPY", async () => ({ ok: true, text: async () => chpyPage() }), fetchedAt);
  assert.equal(official.rate, 0.4096);
  assert.equal(official.data_date, "2026-11-10");
});

test("weekly rolling yield uses a 365-day sum or a 52-week estimate, never a monthly multiplier", () => {
  const short = rollingWeeklyDistributionRate({
    data: [{ ex_date: "2026-09-08", amount: 2 }, { ex_date: "2026-09-01", amount: 1 }],
    source: "YieldMax official Distribution History",
  }, { price: 50 }, "2026-09-15", "2026-09-15T00:00:00.000Z");
  assert.equal(short.coverage, "estimate");
  assert.equal(short.method, "mean_of_available_weeks_times_52");
  assert.equal(short.annual_per_share, 78);
  assert.notEqual(short.annual_per_share, 18);
  assert.equal(short.sample_span_days, 7);
  const full = rollingWeeklyDistributionRate({
    data: [
      { ex_date: "2026-11-12", payment_date: "2026-11-13", amount: 5 },
      { ex_date: "2026-11-04", amount: 0.4 },
      { ex_date: "2025-11-12", amount: 0.5 },
      { ex_date: "2025-04-17", amount: 9 },
    ],
    source: "YieldMax official Distribution History",
  }, { price: 55.07 }, "2026-11-11", "2026-11-12T00:00:00.000Z");
  assert.equal(full.coverage, "complete");
  assert.equal(full.method, "trailing_365_day_sum");
  assert.equal(Number(full.annual_per_share.toFixed(4)), 0.9);
  assert.equal(full.sample_count, 2);
  assert.equal(full.sample_span_days, 357);
  assert.equal(full.data_date, "2026-11-04");
});

// Pin the release regression to its real historical snapshot. Live market data moves daily.
test("CHPY release fixture trailing year excludes future payable and full history", async () => {
  const snapshot = JSON.parse(await readFile(new URL("./fixtures/chpy-release-20261111.json", import.meta.url), "utf8"));
  const dividends = snapshot.symbols.CHPY.dividends;
  const price = snapshot.symbols.CHPY.price;
  assert.equal(price.price_date, "2026-11-11");
  assert.equal(price.price, 55.07);
  const future = dividends.data.find((row) => row.ex_date === "2026-11-12");
  assert.equal(future.payment_date, "2026-11-13");
  assert.equal(future.amount, 0.4127);
  const cutoff = Date.parse("2026-11-11T00:00:00Z") - 365 * 86400000;
  const sample = dividends.data.filter((row) => row.ex_date <= price.price_date && Date.parse(`${row.ex_date}T00:00:00Z`) >= cutoff);
  const exDates = sample.map((row) => row.ex_date);
  assert.equal(sample.length, 52);
  assert.equal(new Set(exDates).size, 52);
  assert.equal(sample.some((row) => row.payment_date === "2026-11-13" || row.ex_date === "2026-11-12"), false);
  const ordered = [...exDates].sort();
  assert.equal(ordered[0], "2025-11-12");
  assert.equal(ordered.at(-1), "2026-11-04");
  const span = Math.round((Date.parse(`${ordered.at(-1)}T00:00:00Z`) - Date.parse(`${ordered[0]}T00:00:00Z`)) / 86400000);
  assert.equal(span, 357);
  const sum = sample.reduce((total, row) => total + row.amount, 0);
  assert.equal(Number(sum.toFixed(4)), 27.6161);
  const rate = rollingWeeklyDistributionRate(dividends, price, price.price_date, dividends.fetched_at);
  assert.equal(rate.coverage, "complete");
  assert.equal(rate.method, "trailing_365_day_sum");
  assert.equal(rate.sample_count, 52);
  assert.equal(rate.sample_span_days, 357);
  assert.equal(rate.data_date, "2026-11-04");
  assert.equal(Number(rate.annual_per_share.toFixed(4)), 27.6161);
  assert.equal(snapshot.symbols.CHPY.dividend_rate.sample_span_days, 357);
  assert.equal(Number(snapshot.symbols.CHPY.dividend_rate.annual_per_share.toFixed(4)), 27.6161);
  for (const symbol of ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI"]) assert.equal(snapshot.symbols[symbol].dividend_rate.sample_span_days, undefined);
});

test("a failed CHPY refresh leaves the other five current and keeps CHPY's last close as stale", async () => {
  const previous = { schemaVersion: 2, symbols: Object.fromEntries(SYMBOLS.map((symbol) => [symbol, {
    price: { symbol, price: symbol === "CHPY" ? 52.41 : 10, price_date: "2026-09-14", source: "test", fetched_at: "2026-09-14T21:00:00.000Z" },
    dividends: { data: [{ ex_date: "2026-08-01", amount: 0.4, payment_date: "2026-08-03", declaration_date: "2026-07-31", record_date: "2026-08-01" }, { ex_date: "2026-07-25", amount: 0.3, payment_date: "2026-07-27" }], source: symbol === "CHPY" ? "YieldMax official Distribution History" : "Nasdaq official dividends", fetched_at: "2026-09-14T21:00:00.000Z", status: "valid" },
    dividend_rate: { rate: 0.2, data_date: "2026-08-01", source: "test", kind: "ttm_distribution_yield", coverage: "complete" },
    ...(symbol === "CHPY" ? { identity: { cusip: "88636R693", exchange: "NYSE Arca" } } : {}),
  }])) };
  const snapshot = await updateSnapshot({
    previous, now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {},
    fetcher: fetcher({
      nasdaqHistorical: Object.fromEntries(SYMBOLS.filter((symbol) => symbol !== "CHPY").map((symbol) => [symbol, [{ date: "09/15/2026", close: "$20" }]])),
      alphaFails: ["CHPY"], yahooFails: ["CHPY"], yieldmaxFails: true,
    }),
  });
  for (const symbol of ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI", "TDAQ"]) {
    assert.equal(snapshot.symbols[symbol].price_status, "valid", symbol);
    assert.equal(snapshot.symbols[symbol].price.price, 20, symbol);
    assert.equal(snapshot.symbols[symbol].price.price_date, "2026-09-15", symbol);
  }
  assert.equal(snapshot.symbols.CHPY.price_status, "stale");
  assert.equal(snapshot.symbols.CHPY.price.price, 52.41);
  assert.equal(snapshot.symbols.CHPY.price.price_date, "2026-09-14");
  assert.equal(snapshot.symbols.CHPY.price.fetched_at, "2026-09-14T21:00:00.000Z");
  assert.equal(snapshot.symbols.CHPY.price_error, "upstream_unavailable");
  assert.equal(snapshot.symbols.CHPY.dividends.status, "stale");
  assert.equal(snapshot.symbols.CHPY.dividends.data.length, 2);
  assert.equal(snapshot.symbols.CHPY.identity.cusip, "88636R693");
  assert.equal(snapshot.refresh.freshness, "stale");
  assert.equal(snapshot.refresh.summary.failed_symbols.includes("CHPY"), true);
  assert.equal(snapshot.refresh.summary.stale_symbols.includes("QQQI"), false);
  assert.equal(snapshotIsPublishable(snapshot), false);
  assert.equal(snapshotIsRecordable(snapshot), true);
});

test("a shorter CHPY table cannot delete an older ex-date or turn a blank into zero", async () => {
  const previous = { schemaVersion: 2, symbols: { CHPY: { dividends: { data: [
    { ex_date: "2026-10-07", amount: 0.5847, declaration_date: "2026-10-06", record_date: "2026-10-07", payment_date: "2026-10-08" },
    { ex_date: "2026-09-30", amount: 0.5385, declaration_date: "2026-09-29", record_date: "2026-09-30", payment_date: "2026-10-01" },
    { ex_date: "2025-11-12", amount: 0.4544, payment_date: "2025-11-13" },
    { ex_date: "2025-04-17", amount: 0.3627, payment_date: "2025-04-21" },
  ], source: "YieldMax official Distribution History", fetched_at: "2026-11-01T00:00:00.000Z", status: "valid" } } } };
  const onlyLatest = chpyPage().replace(/<tr><td>\$0\.5385[\s\S]*?<\/tr>/, "").replace(/<tr><td>\$0\.4544[\s\S]*?<\/tr>/, "").replace(/<tr><td>\$0\.3627[\s\S]*?<\/tr>/, "");
  const snapshot = await updateSnapshot({ previous, now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: fetcher({ yieldmaxPage: onlyLatest }) });
  const rows = snapshot.symbols.CHPY.dividends.data;
  assert.equal(rows.find((row) => row.ex_date === "2025-04-17").amount, 0.3627);
  assert.equal(rows.find((row) => row.ex_date === "2026-09-30").payment_date, "2026-10-01");
  assert.equal(rows.some((row) => row.amount === 0), false);
  assert.ok(rows.length >= 4);
});

// Independently validate the moving production snapshot without fixing a date/price.
test("published CHPY weekly yield equals its actual trailing-window distributions", async () => {
  const snapshot = JSON.parse(await readFile(new URL("../data/market.json", import.meta.url), "utf8"));
  const row = snapshot.symbols.CHPY;
  const cutoff = Date.parse(`${row.price.price_date}T00:00:00Z`) - 365 * 86400000;
  const sample = row.dividends.data.filter(d => d.ex_date <= row.price.price_date && Date.parse(`${d.ex_date}T00:00:00Z`) >= cutoff);
  assert.ok(sample.length >= 50, "published TTM must have a full weekly year");
  assert.equal(new Set(sample.map(d => d.ex_date)).size, sample.length);
  const sum = sample.reduce((total, d) => total + d.amount, 0);
  const rate = row.dividend_rate;
  assert.equal(rate.method, "trailing_365_day_sum");
  assert.equal(rate.frequency, "weekly");
  assert.equal(rate.sample_count, sample.length);
  assert.ok(Math.abs(rate.annual_per_share - sum) < 1e-8);
  assert.ok(Math.abs(rate.rate - sum / row.price.price) < 1e-10);
  assert.equal(rate.data_date, sample.map(d => d.ex_date).sort().at(-1));
  assert.ok(row.dividends.data.length > sample.length, "older distribution history remains protected");
});

test("TDAQ official history reads declared amounts and ignores empty future calendar rows", async () => {
  const fetched_at = new Date(NOW).toISOString();
  const history = await fetchTappAlphaDividends("TDAQ", fetcher(), fetched_at);
  assert.deepEqual(history.data, [
    { declaration_date: "2026-11-16", ex_date: "2026-11-17", record_date: "2026-11-17", payment_date: "2026-11-18", amount: 0.35153 },
    { declaration_date: "2026-10-19", ex_date: "2026-10-20", record_date: "2026-10-20", payment_date: "2026-10-21", amount: 0.38252 },
    { declaration_date: "2025-10-20", ex_date: "2025-10-21", record_date: "2025-10-21", payment_date: "2025-10-22", amount: 0.38142 },
  ]);
  assert.equal(history.source, "TappAlpha official Distribution History");
  assert.equal(history.data.some((row) => row.ex_date === "2026-12-15"), false);
  assert.equal(history.identity.cusip, "26923N546");
  assert.equal(history.identity.frequency, "monthly");
  const price = await fetchTappAlphaPrice("TDAQ", fetcher(), fetched_at);
  assert.equal(price.price, 22.99);
  assert.equal(price.price_date, "2026-09-15");
  assert.equal(price.source, "TappAlpha official Closing Market Price");
  assert.equal(price.change, 0.5);
  assert.equal(price.change_percent, 0.0222);
  const rate = await fetchTappAlphaDistributionRate("TDAQ", fetcher(), fetched_at);
  assert.equal(rate.data_date, "2026-09-15");
  assert.equal(rate.source, "TappAlpha official Distribution Rate");
  assert.equal(rate.kind, "distribution_rate");
  assert.equal(rate.fetched_at, fetched_at);
  assert.equal(Number(rate.rate.toFixed(6)), 0.1786);
  await assert.rejects(() => fetchTappAlphaDistributionRate("TDAQ", fetcher({ tdaqLatest: tdaqLatest({ frequency: "weekly" }) }), fetched_at));
  assert.throws(() => assertTappAlphaTdaqIdentity({ ticker: "TDAX", name: tdaqFund.name, cusip: "26923N546", isin: "US26923N5462", exchange: "Cboe" }));
  assert.doesNotThrow(() => assertTappAlphaTdaqIdentity({ ticker: "TDAQ", name: tdaqFund.name }));
  assert.throws(() => assertTappAlphaTdaqIdentity({ ticker: "TDAQ", name: tdaqFund.name, cusip: "000000000" }));
});

test("TDAQ official close is the market price, never NAV, and a stale official date cannot count as current", async () => {
  const fetched_at = new Date(NOW).toISOString();
  const official = await fetchTappAlphaPrice("TDAQ", fetcher({ tdaqLatest: tdaqLatest({ marketPrice: 22.99, nav: 50, asOf: "2026-09-15" }) }), fetched_at);
  assert.equal(official.price, 22.99);
  assert.notEqual(official.price, 50);
  const snapshot = await updateSnapshot({
    now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {},
    fetcher: fetcher({
      nasdaqHistoricalFails: ["TDAQ"], alphaFails: ["TDAQ"], yahooFails: ["TDAQ"],
      tdaqLatest: tdaqLatest({ marketPrice: 22.99, nav: 50, asOf: "2026-09-14" }),
    }),
  });
  assert.equal(snapshot.symbols.TDAQ.price_status, "stale");
  assert.notEqual(snapshot.symbols.TDAQ.price?.price_date, "2026-09-15");
  for (const symbol of ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI", "CHPY"]) {
    assert.equal(snapshot.symbols[symbol].price_status, "valid", symbol);
  }
});

test("a failed TDAQ refresh leaves the other six current and keeps TDAQ's last close as stale", async () => {
  const previous = { schemaVersion: 2, symbols: Object.fromEntries(SYMBOLS.map((symbol) => [symbol, {
    price: { symbol, price: symbol === "TDAQ" ? 22.99 : 10, price_date: "2026-09-14", source: "test", fetched_at: "2026-09-14T21:00:00.000Z" },
    dividends: { data: [{ ex_date: "2026-08-18", amount: 0.35, payment_date: "2026-08-19", declaration_date: "2026-08-17", record_date: "2026-08-18" }, { ex_date: "2026-07-21", amount: 0.34, payment_date: "2026-07-22" }], source: symbol === "TDAQ" ? "TappAlpha official Distribution History" : "Nasdaq official dividends", fetched_at: "2026-09-14T21:00:00.000Z", status: "valid" },
    dividend_rate: { rate: 0.1786, data_date: "2026-08-18", source: "test", kind: "distribution_rate" },
    ...(symbol === "TDAQ" ? { identity: { cusip: "26923N546", exchange: "Cboe", frequency: "monthly" } } : {}),
  }])) };
  const snapshot = await updateSnapshot({
    previous, now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {},
    fetcher: fetcher({
      nasdaqHistorical: Object.fromEntries(SYMBOLS.filter((symbol) => symbol !== "TDAQ").map((symbol) => [symbol, [{ date: "09/15/2026", close: "$20" }]])),
      alphaFails: ["TDAQ"], yahooFails: ["TDAQ"], tappalphaFails: true,
    }),
  });
  for (const symbol of ["QQQI", "SPYI", "QNDX", "SCHD", "XQQI", "CHPY"]) {
    assert.equal(snapshot.symbols[symbol].price_status, "valid", symbol);
    assert.equal(snapshot.symbols[symbol].price.price, 20, symbol);
    assert.equal(snapshot.symbols[symbol].price.price_date, "2026-09-15", symbol);
  }
  assert.equal(snapshot.symbols.TDAQ.price_status, "stale");
  assert.equal(snapshot.symbols.TDAQ.price.price, 22.99);
  assert.equal(snapshot.symbols.TDAQ.price.price_date, "2026-09-14");
  assert.equal(snapshot.symbols.TDAQ.price.fetched_at, "2026-09-14T21:00:00.000Z");
  assert.equal(snapshot.symbols.TDAQ.price_error, "upstream_unavailable");
  assert.equal(snapshot.symbols.TDAQ.dividends.status, "stale");
  assert.equal(snapshot.symbols.TDAQ.dividends.data.length, 2);
  assert.equal(snapshot.symbols.TDAQ.dividend_rate.status, "stale");
  assert.equal(snapshot.symbols.TDAQ.identity.cusip, "26923N546");
  assert.equal(snapshot.refresh.freshness, "stale");
  assert.equal(snapshot.refresh.summary.failed_symbols.includes("TDAQ"), true);
  assert.equal(snapshot.refresh.summary.stale_symbols.includes("QQQI"), false);
  assert.equal(snapshotIsPublishable(snapshot), false);
  assert.equal(snapshotIsRecordable(snapshot), true);
});

test("a shorter TDAQ table cannot delete an older ex-date or turn a blank into zero", async () => {
  const previous = { schemaVersion: 2, symbols: { TDAQ: { dividends: { data: [
    { ex_date: "2026-11-17", amount: 0.35153, declaration_date: "2026-11-16", record_date: "2026-11-17", payment_date: "2026-11-18" },
    { ex_date: "2026-10-20", amount: 0.38252, declaration_date: "2026-10-19", record_date: "2026-10-20", payment_date: "2026-10-21" },
    { ex_date: "2025-10-21", amount: 0.38142, payment_date: "2025-10-22" },
  ], source: "TappAlpha official Distribution History", fetched_at: "2026-11-01T00:00:00.000Z", status: "valid" } } } };
  const onlyLatest = tdaqDistributions({ rows: [
    { ticker: "TDAQ", declaration_date: "2026-12-14", record_date: "2026-12-15", ex_date: "2026-12-15", pay_date: "2026-12-16", amount: null },
    { ticker: "TDAQ", declaration_date: "2026-11-16", record_date: "2026-11-17", ex_date: "2026-11-17", pay_date: "2026-11-18", amount: 0.35153 },
  ] });
  const snapshot = await updateSnapshot({ previous, now: NOW, apiKey: "test", priceAttempts: 1, waiter: async () => {}, fetcher: fetcher({ tdaqDistributions: onlyLatest }) });
  const rows = snapshot.symbols.TDAQ.dividends.data;
  assert.equal(rows.find((row) => row.ex_date === "2025-10-21").amount, 0.38142);
  assert.equal(rows.find((row) => row.ex_date === "2026-10-20").payment_date, "2026-10-21");
  assert.equal(rows.some((row) => row.amount === 0 || row.ex_date === "2026-12-15"), false);
  assert.ok(rows.length >= 3);
});

test("Goldman Sachs ETFs use the ordinary ETF verified distribution and close path", async () => {
  const snapshot = await updateSnapshot({now: NOW, apiKey: "", fetcher: fetcher({
    yahooPrice: {GPIQ: 50, GPIX: 40},
    nasdaqDividends: {
      GPIQ: [{exOrEffDate:"09/01/2026",paymentDate:"09/08/2026",amount:"$0.50"},{exOrEffDate:"09/15/2025",paymentDate:"09/22/2025",amount:"$0.40"}],
      GPIX: [{exOrEffDate:"09/01/2026",paymentDate:"09/08/2026",amount:"$0.40"},{exOrEffDate:"09/15/2025",paymentDate:"09/22/2025",amount:"$0.30"}],
    },
  })});
  for (const [ticker, price, amount, expected] of [["GPIQ",50,.5,.018],["GPIX",40,.4,.0175]]) {
    const row = snapshot.symbols[ticker];
    assert.equal(row.price_status,"valid");
    assert.equal(row.price.price,price);
    assert.equal(row.dividends.data[0].amount,amount);
    assert.equal(row.dividends.data[0].payment_date,"2026-09-08");
    assert.equal(row.dividend_rate.kind,"ttm_distribution_yield");
    assert.ok(Math.abs(row.dividend_rate.rate-expected)<1e-10);
  }
});

test("different payment dates alone do not prove a multi-payment; extra evidence does", () => {
  const rowsIn = [
    { ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-08" },
    { ex_date: "2026-05-06", amount: "0.05", payment_date: "2026-05-20" },
  ];
  // No evidence: one flagged ambiguous row, never two bookable rows.
  const bare = mergeDividends(null, { data: rowsIn, source: "Nasdaq official dividends", fetched_at: "2026-05-09T00:00:00.000Z" });
  const bareRows = bare.dividends.data.filter((row) => row.ex_date === "2026-05-06");
  assert.equal(bareRows.length, 1);
  assert.equal(bareRows[0].ambiguous_amount, true);
  assert.ok(bare.notes.some((note) => note.classification === "ambiguous_single_payment"));
  // Distinct record dates are extra evidence of separate payments.
  const evidenced = mergeDividends(null, {
    data: rowsIn.map((row, i) => ({ ...row, record_date: i ? "2026-05-07" : "2026-05-06" })),
    source: "Nasdaq official dividends", fetched_at: "2026-05-09T00:00:00.000Z",
  });
  const evRows = evidenced.dividends.data.filter((row) => row.ex_date === "2026-05-06");
  assert.equal(evRows.length, 2);
  assert.ok(evRows.every((row) => row.multi_payment === true && !row.ambiguous_amount));
  assert.ok(evidenced.notes.some((note) => note.classification === "multi_payment" && note.evidence === "distinct_record_dates"));
  // Prior snapshot carrying the same multi rows confirms stability.
  const again = mergeDividends(evidenced.dividends, { data: rowsIn, source: "Nasdaq official dividends", fetched_at: "2026-05-10T00:00:00.000Z" });
  const againRows = again.dividends.data.filter((row) => row.ex_date === "2026-05-06");
  assert.equal(againRows.length, 2);
  assert.ok(againRows.every((row) => row.multi_payment === true));
  assert.ok(again.notes.some((note) => note.evidence === "prior_snapshot"));
  // Distinct sources are evidence too.
  const sourced = mergeDividends(null, {
    data: [
      { ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-08", source: "Nasdaq official dividends" },
      { ex_date: "2026-05-06", amount: "0.05", payment_date: "2026-05-20", source: "NEOS official Distribution History" },
    ],
    source: "Nasdaq official dividends", fetched_at: "2026-05-09T00:00:00.000Z",
  });
  assert.equal(sourced.dividends.data.filter((row) => row.ex_date === "2026-05-06" && row.multi_payment).length, 2);
});

test("same amount with a changed payment date is a date revision, jitter never duplicates", () => {
  let merged = mergeDividends(null, {
    data: [{ ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-08" }],
    source: "Nasdaq official dividends", fetched_at: "2026-05-09T00:00:00.000Z",
  });
  for (const pay of ["2026-05-20", "2026-05-08", "2026-05-20"]) {
    merged = mergeDividends(merged.dividends, {
      data: [{ ex_date: "2026-05-06", amount: "0.10", payment_date: pay }],
      source: "Nasdaq official dividends", fetched_at: "2026-05-21T00:00:00.000Z",
    });
    const rows = merged.dividends.data.filter((row) => row.ex_date === "2026-05-06");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].payment_date, pay);
    assert.notEqual(rows[0].multi_payment, true);
  }
  // Both dates in one payload: still one row with the latest date.
  const both = mergeDividends(null, {
    data: [
      { ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-08" },
      { ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-20" },
    ],
    source: "Nasdaq official dividends", fetched_at: "2026-05-21T00:00:00.000Z",
  });
  const bothRows = both.dividends.data.filter((row) => row.ex_date === "2026-05-06");
  assert.equal(bothRows.length, 1);
  assert.equal(bothRows[0].payment_date, "2026-05-20");
  assert.ok(both.notes.some((note) => note.kind === "payment_date_revision"));
  // Amount jitter across runs stays one row and resolves ambiguity.
  let jitter = mergeDividends(null, {
    data: [
      { ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-08" },
      { ex_date: "2026-05-06", amount: "0.12", payment_date: "2026-05-20" },
    ],
    source: "Nasdaq official dividends", fetched_at: "2026-05-21T00:00:00.000Z",
  });
  assert.equal(jitter.dividends.data[0].ambiguous_amount, true);
  jitter = mergeDividends(jitter.dividends, {
    data: [{ ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-08" }],
    source: "Nasdaq official dividends", fetched_at: "2026-05-22T00:00:00.000Z",
  });
  assert.equal(jitter.dividends.data.length, 1);
  assert.notEqual(jitter.dividends.data[0].ambiguous_amount, true);
});

test("same ex date ambiguous nonzero amounts without history keep one flagged row", () => {
  const merged = mergeDividends(null, {
    data: [
      { ex_date: "2026-05-06", amount: "0.10", payment_date: "2026-05-08" },
      { ex_date: "2026-05-06", amount: "0.12", payment_date: "2026-05-08" },
    ],
    source: "Nasdaq official dividends",
    fetched_at: "2026-05-09T00:00:00.000Z",
  });
  const rows = merged.dividends.data.filter((row) => row.ex_date === "2026-05-06");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ambiguous_amount, true);
  assert.deepEqual(rows[0].ambiguous_amounts.sort(), [0.1, 0.12]);
});

test("same ex date ambiguous amounts keep the previously known amount", () => {
  const merged = mergeDividends(verifiedHistory, {
    data: [
      { ex_date: "2026-10-07", amount: "0.8823", payment_date: "2026-10-09" },
      { ex_date: "2026-10-07", amount: "0.99", payment_date: "2026-10-09" },
    ],
    source: "Nasdaq official dividends",
    fetched_at: "2026-11-10T00:00:00.000Z",
  });
  const rows = merged.dividends.data.filter((row) => row.ex_date === "2026-10-07");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 0.8823);
  assert.equal(rows[0].ambiguous_amount, true);
});
