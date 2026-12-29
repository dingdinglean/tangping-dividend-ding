import test from "node:test";
import assert from "node:assert/strict";
import { configureMarketEndpoint, fetchAlphaQuote, normalizeSnapshotDividends, parseSnapshot, snapshotUrls, refreshSnapshot } from "../market-data.js";
import { latestCompletedUsTradingSession } from "../market-calendar.js";

const snapshot = { schemaVersion: 2, generatedAt: "2026-09-15T22:00:00.000Z", fx: { rate: 7.2, fx_date: "2026-09-15", source: "Frankfurter", fetched_at: "2026-09-15T22:00:00.000Z" }, symbols: { QQQI: { price: { symbol: "QQQI", price: 100, price_date: "2026-09-15", source: "Yahoo Finance Chart", fetched_at: "2026-09-15T22:00:00.000Z" }, price_status: "valid", expected_price_date: "2026-09-15", dividends: { data: [{ ex_date: "2026-09-01", amount: 1 }], source: "test", fetched_at: "2026-09-15T22:00:00.000Z" }, dividend_rate: { rate: .14, data_date: "2026-08-31", kind: "distribution_rate", source: "NEOS official Distribution Rate" } } } };

test("v2 snapshot exposes dated price, FX and dividend-rate records", () => {
  assert.equal(parseSnapshot(snapshot, "QQQI", "PRICE").price_date, "2026-09-15");
  assert.equal(parseSnapshot(snapshot, "QQQI", "DIVIDEND_RATE").kind, "distribution_rate");
  assert.equal(parseSnapshot(snapshot, "", "FX").fx_date, "2026-09-15");
  assert.throws(() => parseSnapshot({ schemaVersion: 1 }, "QQQI", "PRICE"), /格式无效/);
});
test("Pages reads both deployment and repository copies", () => {
  assert.deepEqual(snapshotUrls({ hostname: "dingdinglean.github.io", pathname: "/tangping-dividend-ding/" }), [
    "./data/market.json",
    "https://raw.githubusercontent.com/dingdinglean/tangping-dividend-ding/main/data/market.json",
  ]);
  assert.deepEqual(snapshotUrls({ hostname: "localhost", pathname: "/" }), ["./data/market.json"]);
});

test("QNDX normalization preserves the decimal yield unit and published type", () => {
  const qndxSnapshot = {
    schemaVersion: 2,
    symbols: {
      QNDX: {
        dividend_rate: {
          rate: 0.0044,
          data_date: "2026-09-17",
          source: "State Street official 30 Day SEC Yield",
          kind: "30_day_sec_yield",
          yield_type: "30 Day SEC Yield",
          status: "valid",
        },
      },
    },
  };
  const row = parseSnapshot(qndxSnapshot, "QNDX", "DIVIDEND_RATE");
  assert.equal(row.rate, 0.0044);
  assert.equal(row.yield_type, "30 Day SEC Yield");
  assert.equal(row._status, "valid");
});

test("snapshot dividends keep an explicit zero and drop a blank instead of inventing one", () => {
  const rows = normalizeSnapshotDividends([
    { ex_date: "2026-11-04", amount: 0.7548, payment_date: "2026-11-06" },
    { ex_date: "2026-12-02", amount: "" },
    { ex_date: "2026-12-03", amount: null },
    { ex_date: "2026-01-02", amount: 0 },
  ]);
  assert.deepEqual(rows.map((row) => [row.exDate, row.amount]), [["2026-11-04", 0.7548], ["2026-01-02", 0]]);
});

test("browser quote reader uses the snapshot and does not call Nasdaq or Yahoo", async () => {
  const session = latestCompletedUsTradingSession().date;
  const urls = [];
  const original = globalThis.fetch;
  const staleSnapshot = {
    schemaVersion: 2,
    generatedAt: "2026-10-12T01:48:45.340Z",
    symbols: { QQQI: { price: { symbol: "QQQI", price: 56.27, price_date: "2020-01-02", source: "Nasdaq historical close", fetched_at: "2026-10-12T01:48:45.340Z" }, price_status: "stale", expected_price_date: session } },
  };
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return { ok: true, json: async () => staleSnapshot };
  };
  const resetCache = () => { configureMarketEndpoint("./data/market.json"); configureMarketEndpoint(""); };
  try {
    resetCache();
    const stale = await fetchAlphaQuote("QQQI");
    assert.equal(stale.price, 56.27);
    assert.equal(stale.priceDate, "2020-01-02");
    assert.equal(stale.refreshWarning, "沿用上一交易日收盘价");
    assert.equal(stale.change, null);
    assert.equal(stale.changePercent, null);
    assert.equal(urls.some((url) => /nasdaq|yahoo/i.test(url)), false);
    assert.ok(urls.length > 0);
  } finally {
    globalThis.fetch = original;
    resetCache();
  }
});


test("snapshot revalidation bypasses CDN URLs, observes same-day publications, and refuses to regress", async () => {
  const original=globalThis.fetch; let current=structuredClone(snapshot); const urls=[];
  const reset=()=>{configureMarketEndpoint("./data/market.json");configureMarketEndpoint("");};
  globalThis.fetch=async url=>{urls.push(String(url));return {ok:true,json:async()=>structuredClone(current)};};
  try {
    reset();
    assert.equal(await refreshSnapshot(),snapshot.generatedAt);
    current.generatedAt="2026-09-15T23:00:00.000Z"; current.symbols.QQQI.price.price=105;
    assert.equal(await refreshSnapshot(),current.generatedAt);
    assert.equal((await fetchAlphaQuote("QQQI")).price,105);
    current=structuredClone(snapshot);
    assert.equal(await refreshSnapshot(),"2026-09-15T23:00:00.000Z");
    assert.equal((await fetchAlphaQuote("QQQI")).price,105);
    assert.ok(urls.every(url=>url.includes("?snapshot=")));
  } finally {globalThis.fetch=original;reset();}
});

test("publication-time valid becomes stale after a later completed session without editing the cached snapshot", () => {
  const saved = structuredClone(snapshot);
  const row = saved.symbols.QQQI;
  row.price.price_date = row.expected_price_date = "2026-12-24";
  const before = JSON.stringify(saved);
  for (const now of ["2026-12-24T18:00:00Z", "2026-12-25T23:00:00Z", "2026-12-27T20:00:00Z", "2026-12-28T20:59:00Z"]) {
    const quote = parseSnapshot(saved, "QQQI", "PRICE", Date.parse(now));
    assert.equal(quote._status, "valid", now);
    assert.equal(quote._expectedDate, "2026-12-24", now);
  }
  const stale = parseSnapshot(saved, "QQQI", "PRICE", Date.parse("2026-12-28T21:00:00Z"));
  assert.equal(stale._status, "stale");
  assert.equal(stale._expectedDate, "2026-12-28");
  assert.equal(stale.price_date, "2026-12-24");
  assert.equal(JSON.stringify(saved), before);
  row.price.price_date = "2026-12-29";
  assert.equal(parseSnapshot(saved, "QQQI", "PRICE", Date.parse("2026-12-28T21:00:00Z"))._status, "invalid");
  row.price.price_date = "2026-12-28";
  row.price_status = "stale";
  assert.equal(parseSnapshot(saved, "QQQI", "PRICE", Date.parse("2026-12-28T21:00:00Z"))._status, "stale");
  row.price_status = "valid";
  assert.equal(parseSnapshot(saved, "QQQI", "PRICE", Date.parse("2026-12-28T21:00:00Z"))._status, "valid");
});
