import { configureMarketEndpoint, refreshSnapshot, fetchUsdCnyRate, fetchAlphaQuote, fetchAlphaDividends, fetchAlphaMonthlyAdjustedDividends, fetchAlphaOverviewDividend, wait } from "./market-data.js?v=7.7.14";
import { latestCompletedUsTradingSession } from "./market-calendar.js?v=7.7.14";
import { APP_VERSION } from "./pwa-release.js?v=7.7.14";

const STORAGE_KEY = "tangping-dividend.v1";
const DELETE_BACKUP_KEY = "tangping-dividend.backup-before-delete";
const UPGRADE_BACKUP_KEY = "tangping-dividend.backup-before-upgrade";
const LOCAL_BACKUP_SLOTS_KEY = "tangping-dividend.local-backup-slots";
const LOCAL_BACKUP_SLOT_LIMIT = 3;
const BACKUP_REMINDER_DAYS = 30;
const INCOME_CHART_PLOT_HEIGHT = 80;
const FX_REFRESH_MS = 12 * 60 * 60 * 1000;
const MARKET_REFRESH_MS = 18 * 60 * 60 * 1000;
const DIVIDEND_REFRESH_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 30 * 60 * 1000;
const SNAPSHOT_POLL_MS = 60 * 1000;
const DEFAULT_DIVIDEND_TAX_PERCENT = 10;
const THEME_VALUES = ["system", "light", "dark"];
const THEME_LABELS = { system: "跟随系统", light: "浅色", dark: "深色" };
const THEME_COLORS = { light: "#f5f5f7", dark: "#000000" };

const defaultMilestones = [
  { id: "insurance", icon: "🛡️", name: "保费自由", amountCny: 1000 },
  { id: "meals", icon: "🍽", name: "三餐自由", amountCny: 2500 },
  { id: "semi-retired", icon: "🌴", name: "半步退休", amountCny: 6000 },
  { id: "journey", icon: "🏔", name: "诗和远方", amountCny: 12000 },
  { id: "life", icon: "✨", name: "人生自由", amountCny: 20000 },
];

const defaultState = {
  version: 1,
  settings: {
    displayCurrency: "CNY",
    theme: "system",
    exchangeRate: 7.2,
    exchangeRateUpdatedAt: null,
    exchangeRateDate: null,
    exchangeRateSource: "手动备用值",
    monthlyGoal: 1000,
    alphaVantageApiKey: "",
    marketDataEndpoint: "",
    marketDataMode: "snapshot",
    autoRefresh: true,
    lastMarketRefreshAt: null,
    lastMarketRefreshMessage: "尚未连接行情",
    apiUsageDate: null,
    apiUsageCount: 0,
    lastBackupAt: null,
    freedomMilestones: defaultMilestones,
  },
  assets: [
    { id: crypto.randomUUID(), ticker: "QQQI", apiSymbol: "QQQI", name: "NEOS Nasdaq-100 High Income ETF", type: "ETF", frequency: "monthly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "高现金流" },
    { id: crypto.randomUUID(), ticker: "SPYI", apiSymbol: "SPYI", name: "NEOS S&P 500 High Income ETF", type: "ETF", frequency: "monthly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "高现金流" },
    { id: crypto.randomUUID(), ticker: "QNDX", apiSymbol: "QNDX", name: "State Street SPDR Portfolio Nasdaq 100 ETF", type: "ETF", frequency: "quarterly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "资产增长" },
    { id: crypto.randomUUID(), ticker: "SCHD", apiSymbol: "SCHD", name: "Schwab U.S. Dividend Equity ETF", type: "ETF", frequency: "quarterly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "股息增长" },
    { id: crypto.randomUUID(), ticker: "XQQI", apiSymbol: "XQQI", name: "NEOS Boosted Nasdaq-100 High Income ETF", type: "ETF", frequency: "monthly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "高现金流" },
    { id: crypto.randomUUID(), ticker: "CHPY", apiSymbol: "CHPY", name: "YieldMax Semiconductor Portfolio Option Income ETF", type: "ETF", frequency: "weekly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "高现金流" },
    { id: crypto.randomUUID(), ticker: "TDAQ", apiSymbol: "TDAQ", name: "TappAlpha Innovation 100 Growth & Daily Income ETF", type: "ETF", frequency: "monthly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "高现金流" },
    { id: crypto.randomUUID(), ticker: "GPIQ", apiSymbol: "GPIQ", name: "Goldman Sachs Nasdaq-100 Premium Income ETF", type: "ETF", frequency: "monthly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "高现金流" },
    { id: crypto.randomUUID(), ticker: "GPIX", apiSymbol: "GPIX", name: "Goldman Sachs S&P 500 Premium Income ETF", type: "ETF", frequency: "monthly", currentPrice: 0, priceUpdatedAt: null, priceTradingDay: null, priceDate: null, priceSource: null, remoteDividends: [], dividendUpdatedAt: null, dividendSource: null, dividendRate: null, dividendRateDate: null, dividendRateKind: null, dividendRateYieldType: null, dividendRateStale: false, dividendCoverage: null, manualDividendYieldPercent: null, role: "高现金流" },
  ],
  migrations: { xqqi: true, chpy: true, tdaq: true, schd: true, gpiq: true, gpix: true },
  transactions: [],
  // Manual deletions of auto-booked dividends: sync must never resurrect
  // these sourceDividendKeys. Travels with backup export/import.
  deletedDividendTombstones: [],
  // Dividends whose ex-date holding cannot be determined from the ledger;
  // queued for manual confirmation instead of booking an estimate.
  dividendReviews: [],
};

let stateNeedsMigration = false;
let storageReadError = false;
let state = loadState();
let currentTab = "home";
let modal = null;
let transactionType = "buy";
let calendarCursor = new Date();
let selectedDate = isoDate(new Date());
let toastTimer = null;
let refreshInProgress = false;
let lastAutoCheck = 0;
let lastSnapshotVersion = "";
let autoCheckInProgress = false;
let autoRefreshRequested = false;
const expandedAssetIds = new Set();
// Presentation state only: never persisted with holdings or transactions.
let selectedIncomeMonth = null;
let selectedIncomeYear = null;
let renderedIncomeCalendarYear = null;
let renderedMarketSessionDate = null;
let renderedTab = null;
let renderedModalKey = "";
let animatePageEntry = false;
let countAnimationFrame = null;
const displayedNumbers = new Map();
let displayedFreedomProgress = null;

// Never replace an in-progress form when a background request completes.
function writeUpgradeBackupOnce(raw, migration = "tdaq") {
  try {
    const existing = localStorage.getItem(UPGRADE_BACKUP_KEY);
    if (existing) {
      const parsed = JSON.parse(existing);
      if (parsed && typeof parsed.raw === "string" && parsed.raw.length) return true;
    }
    localStorage.setItem(UPGRADE_BACKUP_KEY, JSON.stringify({
      createdAt: new Date().toISOString(),
      migration,
      appVersion: APP_VERSION,
      raw,
    }));
    const written = JSON.parse(localStorage.getItem(UPGRADE_BACKUP_KEY) || "");
    return written?.raw === raw;
  } catch {
    return false;
  }
}

function hasUpgradeBackup() {
  try {
    const parsed = JSON.parse(localStorage.getItem(UPGRADE_BACKUP_KEY) || "");
    return Boolean(parsed && typeof parsed.raw === "string" && parsed.raw.length);
  } catch {
    return false;
  }
}

function normalizeDividendTombstones(saved) {
  if (!Array.isArray(saved)) return [];
  const byKey = new Map();
  for (const item of saved) {
    const key = String(item?.sourceDividendKey || "").trim();
    if (!key) continue;
    byKey.set(key, {
      sourceDividendKey: key,
      deletedAt: String(item.deletedAt || ""),
      assetId: item.assetId || null,
      ticker: item.ticker || null,
      exDate: item.exDate || null,
    });
  }
  return [...byKey.values()];
}

function normalizeDividendReviews(saved) {
  if (!Array.isArray(saved)) return [];
  const byKey = new Map();
  for (const item of saved) {
    const key = String(item?.sourceDividendKey || "").trim();
    if (!key) continue;
    byKey.set(key, {
      sourceDividendKey: key,
      assetId: item.assetId || null,
      ticker: item.ticker || null,
      exDate: item.exDate || null,
      paymentDate: item.paymentDate || null,
      amount: number(item.amount),
      reason: String(item.reason || "unknown_historical_holding"),
      firstSeenAt: String(item.firstSeenAt || ""),
      lastSeenAt: String(item.lastSeenAt || ""),
    });
  }
  return [...byKey.values()];
}

function renderAfterSync() {
  if (modal || currentTab === "settings") return;
  render();
}

function loadState() {
  storageReadError = false;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return structuredClone(defaultState);
    const saved = JSON.parse(raw);
    if (!saved || saved.version !== 1 || !Array.isArray(saved.assets) || !Array.isArray(saved.transactions)) throw new Error("Unsupported data");
    stateNeedsMigration = saved.settings?.marketDataMode !== "snapshot" || saved.settings?.autoRefresh !== true || !Array.isArray(saved.settings?.freedomMilestones) || saved.settings.freedomMilestones.length !== defaultMilestones.length;
    const merged = { ...structuredClone(defaultState), ...saved, settings: { ...defaultState.settings, ...saved.settings } };
    merged.transactions = Array.isArray(saved.transactions) ? saved.transactions : [];
    merged.deletedDividendTombstones = normalizeDividendTombstones(saved.deletedDividendTombstones);
    merged.dividendReviews = normalizeDividendReviews(saved.dividendReviews);
    merged.settings.freedomMilestones = normalizeMilestones(saved.settings?.freedomMilestones);
    // V7.3 keeps automatic public snapshots as the only in-app data mode.
    // Old advanced values stay stored for backwards-compatible exports, but are never sent.
    merged.settings.marketDataMode = "snapshot";
    merged.settings.autoRefresh = true;
    merged.assets = (saved.assets || defaultState.assets).map((asset) => ({
      apiSymbol: asset.ticker,
      priceUpdatedAt: null,
      priceTradingDay: null,
      priceDate: null,
      priceSource: null,
      remoteDividends: [],
      dividendUpdatedAt: null,
      dividendSource: null,
      dividendDataQuality: null,
      dividendLastError: null,
      dividendNoData: false,
      snapshotAnnualDividendPerShare: 0,
      snapshotDividendYield: 0,
      dividendRate: null,
      dividendRateDate: null,
      dividendRateKind: null,
      dividendRateYieldType: null,
      dividendRateStale: false,
      dividendCoverage: null,
      ...asset,
      apiSymbol: asset.apiSymbol || asset.ticker,
      remoteDividends: Array.isArray(asset.remoteDividends) ? asset.remoteDividends : [],
    }));
    // One-time catalog additions. Once handled, a later deletion stays deleted.
    // Keep a copy of the original localStorage string before saving changes.
    merged.migrations = { ...saved.migrations };
    const catalog = [["xqqi", "XQQI"], ["chpy", "CHPY"], ["tdaq", "TDAQ"], ["schd", "SCHD"], ["gpiq", "GPIQ"], ["gpix", "GPIX"]];
    const pending = catalog.filter(([flag]) => !merged.migrations[flag]);
    if (pending.length && writeUpgradeBackupOnce(raw, pending.some(([flag]) => flag === "tdaq") ? "tdaq" : pending.map(([flag]) => flag).join("+"))) {
      for (const [flag, ticker] of pending) {
        if (!merged.assets.some(asset => [asset.ticker, asset.apiSymbol].some(value => String(value || "").trim().toUpperCase() === ticker))) {
          merged.assets.push({ dividendDataQuality: null, dividendLastError: null, dividendNoData: false, snapshotAnnualDividendPerShare: 0, snapshotDividendYield: 0, ...structuredClone(defaultState.assets.find(asset => asset.ticker === ticker)) });
        }
        merged.migrations[flag] = true;
      }
      stateNeedsMigration = true;
    }
    return merged;
  } catch {
    storageReadError = true;
    stateNeedsMigration = false;
    return structuredClone(defaultState);
  }
}

function normalizeMilestones(savedMilestones) {
  if (!Array.isArray(savedMilestones)) return structuredClone(defaultMilestones);
  // Match by id only. A removed level must not slide its name, icon, or amount onto another index.
  return defaultMilestones.map((fallback) => {
    const saved = savedMilestones.find((item) => item?.id === fallback.id) || {};
    return {
      id: fallback.id,
      icon: String(saved.icon || fallback.icon).trim().slice(0, 8) || fallback.icon,
      name: String(saved.name || fallback.name).trim().slice(0, 24) || fallback.name,
      amountCny: Math.max(1, number(saved.amountCny ?? saved.amount, fallback.amountCny)),
    };
  });
}

function saveState() {
  if (storageReadError) throw new Error("原有数据无法读取，已停止写入以保护原始数据；请先导出备份");
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function normalizeTheme(value) {
  return THEME_VALUES.includes(value) ? value : "system";
}

function currentThemeLabel() {
  return THEME_LABELS[normalizeTheme(state.settings.theme)];
}

function systemTheme() {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function resolvedTheme() {
  const preference = normalizeTheme(state.settings.theme);
  return preference === "system" ? systemTheme() : preference;
}

function syncThemeColor() {
  const meta = document.querySelector?.('meta[name="theme-color"]');
  if (meta) meta.content = THEME_COLORS[resolvedTheme()];
}

function applyTheme() {
  if (!document.documentElement) return;
  const preference = normalizeTheme(state.settings.theme);
  document.documentElement.dataset.theme = preference;
  document.documentElement.style.colorScheme = preference === "system" ? "light dark" : preference;
  syncThemeColor();
}

function setTheme(preference) {
  state.settings.theme = normalizeTheme(preference);
  saveState();
  applyTheme();
}

function initializeTheme() {
  applyTheme();
  const systemThemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
  systemThemeQuery?.addEventListener?.("change", () => {
    if (normalizeTheme(state.settings.theme) === "system") applyTheme();
  });
}

function money(amountUsd, forceCurrency) {
  const currency = forceCurrency || state.settings.displayCurrency;
  const amount = currency === "CNY" ? amountUsd * number(state.settings.exchangeRate, 7.2) : amountUsd;
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

function animatedMoney(key, amountUsd, forceCurrency) {
  const currency = forceCurrency || state.settings.displayCurrency;
  const value = number(amountUsd) * (currency === "CNY" ? number(state.settings.exchangeRate, 7.2) : 1);
  return `<span data-count-key="${key}" data-count-value="${value}" data-count-currency="${currency}" aria-label="${escapeHtml(money(amountUsd, currency))}">${money(amountUsd, currency)}</span>`;
}

function animateHomeValues() {
  if (countAnimationFrame !== null) cancelAnimationFrame(countAnimationFrame);
  countAnimationFrame = null;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const items = [...document.querySelectorAll("[data-count-key]")].map((element) => {
    const key = element.dataset.countKey;
    const target = number(element.dataset.countValue);
    const currency = element.dataset.countCurrency;
    const previous = displayedNumbers.get(key);
    const start = previous?.currency === currency ? previous.value : target;
    const formatter = new Intl.NumberFormat("zh-CN", { style: "currency", currency, maximumFractionDigits: 2 });
    return { element, key, target, start, currency, formatter };
  });
  const fill = document.querySelector("[data-progress-value]");
  const progress = fill ? Math.min(100, Math.max(0, number(fill.dataset.progressValue))) / 100 : null;
  const progressStart = displayedFreedomProgress ?? progress;
  const write = (fraction) => {
    for (const item of items) {
      const value = item.start + (item.target - item.start) * fraction;
      item.element.textContent = item.formatter.format(value);
      displayedNumbers.set(item.key, { value, currency: item.currency });
    }
    if (fill) {
      displayedFreedomProgress = progressStart + (progress - progressStart) * fraction;
      fill.style.transform = `scaleX(${displayedFreedomProgress})`;
    }
  };
  if (reduced?.matches || (!items.some((item) => Math.abs(item.target - item.start) > .005) && progress === progressStart)) {
    write(1);
    return;
  }
  write(0);
  const started = performance.now();
  const step = (now) => {
    const fraction = reduced?.matches ? 1 : Math.min(1, (now - started) / 360);
    write(1 - (1 - fraction) ** 3);
    countAnimationFrame = fraction < 1 ? requestAnimationFrame(step) : null;
  };
  countAnimationFrame = requestAnimationFrame(step);
}

function updateIncomeChartSelection({ animate = true } = {}) {
  const card = document.querySelector(".chart-card");
  if (!card) return;
  const groups = [...card.querySelectorAll("[data-chart-month]")];
  const group = groups.find((element) => Number(element.dataset.chartMonth) === selectedIncomeMonth);
  groups.forEach((element) => element.setAttribute("aria-pressed", String(element === group)));
  const tooltip = card.querySelector(".chart-tooltip");
  if (!group) {
    tooltip.classList.remove("is-visible");
    tooltip.setAttribute("aria-hidden", "true");
    setTimeout(() => { if (selectedIncomeMonth === null && tooltip.isConnected) tooltip.textContent = ""; }, 180);
    return;
  }
  const total = number(group.dataset.chartTotal);
  tooltip.innerHTML = `<div class="chart-tooltip-content"><strong>${money(total)}</strong><small>${selectedIncomeMonth + 1}月合计</small></div>`;
  tooltip.setAttribute("aria-hidden", "false");
  const plot = card.querySelector(".chart-plot").getBoundingClientRect();
  const bar = group.querySelector(".bar-growth");
  const slot = group.querySelector(".bar-slot").getBoundingClientRect();
  // One measurement per selection/render. Frames animate only transform/opacity.
  const half = tooltip.offsetWidth / 2;
  const center = group.getBoundingClientRect().left + group.offsetWidth / 2 - plot.left;
  const left = Math.max(half + 4, Math.min(plot.width - half - 4, center));
  const top = Math.max(2, slot.bottom - bar.offsetHeight - plot.top - tooltip.offsetHeight - 8);
  tooltip.style.transform = `translate3d(${left - half}px, ${top}px, 0)`;
  tooltip.classList.add("is-visible");
  const content = tooltip.firstElementChild;
  if (animate && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    content.animate?.([{ opacity: .2, transform: "translateY(4px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 180, easing: "ease-out" });
  }
}

function number(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function usdCents(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round((amount + Number.EPSILON) * 100);
}

function formatUsdCents(cents) {
  return (cents / 100).toFixed(2);
}

function calculatedNetDividendCents(grossValue, withholdingValue) {
  const grossCents = usdCents(grossValue);
  const withholdingCents = usdCents(withholdingValue);
  if (grossCents === null || withholdingCents === null) return null;
  return grossCents - withholdingCents;
}

function dividendTaxPercentFor(asset) {
  const explicit = asset?.dividendTaxPercent;
  if (explicit !== null && explicit !== undefined && String(explicit).trim() !== "" && Number.isFinite(Number(explicit))) {
    return Math.min(100, Math.max(0, Number(explicit)));
  }
  return DEFAULT_DIVIDEND_TAX_PERCENT;
}

function formatTaxPercent(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(DEFAULT_DIVIDEND_TAX_PERCENT);
  return Number.isInteger(amount) ? String(amount) : String(Number(amount.toFixed(2)));
}

function withholdingAmountsFromGross(grossDividend, taxPercent = DEFAULT_DIVIDEND_TAX_PERCENT) {
  const grossCents = usdCents(grossDividend);
  if (grossCents === null) return null;
  const rate = Math.min(100, Math.max(0, Number(taxPercent)));
  const taxCents = Math.round(grossCents * rate / 100);
  return {
    grossDividend: grossCents / 100,
    taxAndFees: taxCents / 100,
    netDividend: (grossCents - taxCents) / 100,
  };
}

function dividendGrossForWithholding(tx) {
  if (usdCents(tx.grossDividend) !== null && usdCents(tx.grossDividend) > 0) return number(tx.grossDividend);
  const computed = number(tx.shareCount) * number(tx.perShare);
  if (usdCents(computed) !== null && usdCents(computed) > 0) return computed;
  return null;
}

function isDefaultDeclaredNote(note) {
  const text = String(note || "").trim();
  return !text
    || text === "由动态股息数据自动生成，到账后请确认"
    || text === "由动态股息数据自动生成，到账后将按预扣税自动入账";
}

function autoBookNote(taxPercent) {
  return `到账后已按 ${formatTaxPercent(taxPercent)}% 预扣税自动入账`;
}

function declaredDividendNote() {
  return "由动态股息数据自动生成，到账后将按预扣税自动入账";
}

function confirmDividendDraftAmounts(tx, asset) {
  const taxPercent = dividendTaxPercentFor(asset);
  const grossSource = dividendGrossForWithholding(tx);
  if (grossSource === null) {
    return { taxPercent, grossDividend: null, taxAndFees: null, netDividend: null };
  }
  return { taxPercent, ...withholdingAmountsFromGross(grossSource, taxPercent) };
}

function syncConfirmDividendTaxFromGross(form) {
  const rawRate = Number(form.elements.taxPercent?.value);
  const taxPercent = Number.isFinite(rawRate) ? rawRate : DEFAULT_DIVIDEND_TAX_PERCENT;
  const amounts = withholdingAmountsFromGross(form.elements.grossDividend.value, taxPercent);
  if (!amounts) {
    form.elements.taxAndFees.value = "";
    form.elements.netDividend.value = "";
    return;
  }
  form.elements.taxAndFees.value = amounts.taxAndFees.toFixed(2);
  form.elements.netDividend.value = amounts.netDividend.toFixed(2);
}

function syncConfirmDividendNet(form) {
  const netCents = calculatedNetDividendCents(form.elements.grossDividend.value, form.elements.taxAndFees.value);
  form.elements.netDividend.value = netCents === null || netCents < 0 ? "" : formatUsdCents(netCents);
}

function confirmedDividendAmounts(data) {
  const grossCents = usdCents(data.grossDividend);
  const withholdingCents = usdCents(data.taxAndFees);
  const netCents = usdCents(data.netDividend);
  if (!String(data.actualDate || "").trim()) throw new Error("请选择实际到账日期");
  if (grossCents === null) throw new Error("请输入有效的实际税前股息");
  if (withholdingCents === null) throw new Error("请输入有效的预扣税与费用");
  if (netCents === null) throw new Error("请输入有效的实际净到账");
  if (withholdingCents > grossCents) throw new Error("预扣税与费用不能高于实际税前股息");
  if (netCents > grossCents) throw new Error("净到账不能高于实际税前股息");
  return {
    grossDividend: grossCents / 100,
    taxAndFees: withholdingCents / 100,
    netDividend: netCents / 100,
  };
}

function confirmDividendRecord(tx, data) {
  const amounts = confirmedDividendAmounts(data);
  Object.assign(tx, {
    status: "received",
    date: data.actualDate,
    actualDate: data.actualDate,
    ...amounts,
    isEstimatedNet: false,
    confirmedAt: new Date().toISOString(),
    manualConfirmed: true,
    manuallyEditedAt: new Date().toISOString(),
    note: String(data.note || "").trim(),
  });
  return tx;
}

function isStale(timestamp, maxAgeMs) {
  if (!timestamp) return true;
  const value = new Date(timestamp).getTime();
  return !Number.isFinite(value) || Date.now() - value > maxAgeMs;
}

function latestSessionDate() {
  return latestCompletedUsTradingSession().date;
}

function priceDateOf(asset) {
  return asset?.priceDate || asset?.priceTradingDay || "";
}

function hasUsableClose(asset) {
  return number(asset?.currentPrice) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(priceDateOf(asset));
}

function hasLatestValidPrice(asset) {
  return hasUsableClose(asset) && priceDateOf(asset) === latestSessionDate() &&
    (asset.priceSource === "手动" || asset.priceSnapshotStatus !== "stale" && asset.priceSnapshotStatus !== "invalid");
}

function usesPriorClose(asset) {
  return hasUsableClose(asset) && !hasLatestValidPrice(asset) && asset?.priceSource !== "手动";
}

function isSnapshotMode() {
  return state.settings.marketDataMode !== "direct" && state.settings.marketDataMode !== "proxy";
}

function incomeChartYear(now = new Date()) {
  return now.getFullYear();
}

// Include years represented in the dividend ledger and the current local year.
// Viewing another year never changes the ledger.
function incomeChartYears(now = new Date()) {
  const current = incomeChartYear(now);
  const years = new Set([current]);
  for (const tx of state.transactions) {
    const date = String(tx.date || "");
    if (tx.type !== "dividend" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const year = Number(date.slice(0, 4));
    if (year <= current && year > 0) years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

function displayedIncomeYear(now = new Date()) {
  const current = incomeChartYear(now);
  if (renderedIncomeCalendarYear !== current) {
    selectedIncomeYear = null;
    selectedIncomeMonth = null;
    renderedIncomeCalendarYear = current;
  }
  if (selectedIncomeYear !== null && !incomeChartYears(now).includes(selectedIncomeYear)) {
    selectedIncomeYear = null;
    selectedIncomeMonth = null;
  }
  return selectedIncomeYear ?? current;
}

// A suspended PWA may resume without a new market snapshot. Check the local
// calendar independently of market refresh, without replacing an open form.
function refreshIncomeChartYear(now = new Date()) {
  if (currentTab === "home" && !modal && renderedIncomeCalendarYear !== incomeChartYear(now)) render();
}

function selectIncomeYear(year, now = new Date()) {
  if (!incomeChartYears(now).includes(year)) return false;
  displayedIncomeYear(now);
  selectedIncomeYear = year === incomeChartYear(now) ? null : year;
  selectedIncomeMonth = null;
  return true;
}

// Recompute the UI on exchange-session rollover even when offline, auto refresh
// fails, or iPhone resumes a suspended PWA. Never replace an open form.
function refreshMarketSession() {
  if (!modal && currentTab !== "settings" && renderedMarketSessionDate !== latestSessionDate()) render();
}

function applyManualPrice(asset, price) {
  const sessionDate = latestSessionDate();
  asset.currentPrice = number(price);
  if (!(asset.currentPrice > 0)) return;
  asset.priceDate = sessionDate;
  asset.priceTradingDay = sessionDate;
  asset.priceSource = "手动";
  asset.priceSnapshotStatus = null;
  asset.priceUpdatedAt = new Date().toISOString();
  asset.priceLastError = null;
}

function hasFreshFx() {
  return number(state.settings.exchangeRate) > 0 && !isStale(state.settings.exchangeRateUpdatedAt, 36 * 60 * 60 * 1000);
}

function shortDataDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value.slice(5).replace("-", "/") : "—";
}

function formatUpdatedAt(timestamp, fallback = "尚未更新") {
  if (!timestamp) return fallback;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleString("zh-CN", {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

function todayKey() {
  return isoDate(new Date());
}

function resetApiCounterIfNeeded() {
  if (state.settings.apiUsageDate !== todayKey()) {
    state.settings.apiUsageDate = todayKey();
    state.settings.apiUsageCount = 0;
  }
}

function consumeApiRequest(count = 1) {
  if (getMarketEndpoint()) return;
  resetApiCounterIfNeeded();
  if (number(state.settings.apiUsageCount) + count > 25) throw new Error("今日 25 次请求预算已用完，明天自动重试");
  state.settings.apiUsageCount = number(state.settings.apiUsageCount) + count;
  saveState();
}

function getMarketEndpoint() {
  // V7.3's UI always persists snapshot mode. These branches only retain
  // backward-compatible import/export behavior for older saved settings.
  if (state.settings.marketDataMode === "direct") return "";
  if (state.settings.marketDataMode === "proxy") return state.settings.marketDataEndpoint || "";
  return "./data/market.json";
}

function getHistoricalRemoteDividends(asset) {
  const today = todayKey();
  return (asset.remoteDividends || [])
    .filter((row) => row.exDate && row.exDate <= today && number(row.amount) >= 0)
    .sort((a, b) => b.exDate.localeCompare(a.exDate));
}

function getTtmDividendPerShare(asset) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 365);
  const cutoffDate = isoDate(cutoff);
  const value = getHistoricalRemoteDividends(asset)
    .filter((row) => row.exDate >= cutoffDate)
    .reduce((sum, row) => sum + number(row.amount), 0);
  if (value > 0) return value;
  const snapshotPerShare = number(asset.snapshotAnnualDividendPerShare);
  if (snapshotPerShare > 0) return snapshotPerShare;
  const snapshotYield = number(asset.snapshotDividendYield);
  return snapshotYield > 0 && number(asset.currentPrice) > 0 ? snapshotYield * number(asset.currentPrice) : 0;
}

function frequencyPlan(frequency) {
  if (frequency === "weekly") return { sample: 13, multiplier: 52 };
  if (frequency === "monthly") return { sample: 3, multiplier: 12 };
  if (frequency === "quarterly") return { sample: 4, multiplier: 4 };
  if (frequency === "semiannual") return { sample: 2, multiplier: 2 };
  if (frequency === "annual") return { sample: 1, multiplier: 1 };
  return null;
}

function getForwardDividendPerShare(asset) {
  const rows = getHistoricalRemoteDividends(asset);
  if (!rows.length) {
    const snapshotPerShare = number(asset.snapshotAnnualDividendPerShare);
    if (snapshotPerShare > 0) return snapshotPerShare;
    const snapshotYield = number(asset.snapshotDividendYield);
    return snapshotYield > 0 && number(asset.currentPrice) > 0 ? snapshotYield * number(asset.currentPrice) : 0;
  }
  if (asset.frequency === "irregular") return getTtmDividendPerShare(asset);
  const plan = frequencyPlan(asset.frequency);
  if (!plan) return getTtmDividendPerShare(asset);
  const sample = rows.slice(0, plan.sample);
  const average = sample.reduce((sum, row) => sum + number(row.amount), 0) / sample.length;
  return average * plan.multiplier;
}

function isoWeekday(date) {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(parsed) ? new Date(parsed).getUTCDay() : null;
}

function modalPaymentWeekday(dates) {
  const counts = new Map();
  for (const date of dates) {
    const day = isoWeekday(date);
    if (day === null) continue;
    counts.set(day, (counts.get(day) || 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [day, count] of counts) {
    if (count > bestCount) { best = day; bestCount = count; }
  }
  return bestCount >= 4 ? best : null;
}

function weekdayCountInMonth(year, month, weekday) {
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  let count = 0;
  for (let day = 1; day <= days; day += 1) {
    if (new Date(Date.UTC(year, month, day)).getUTCDay() === weekday) count += 1;
  }
  return count;
}

function getNextDeclaredDividend(asset) {
  const today = todayKey();
  return (asset.remoteDividends || [])
    .filter((row) => row.canAutoCreate !== false && (row.paymentDate || row.exDate) >= today && number(row.amount) > 0)
    .sort((a, b) => (a.paymentDate || a.exDate).localeCompare(b.paymentDate || b.exDate))[0] || null;
}

function isAmbiguousDividendGroup(rows) {
  const candidates = (rows || []).filter((row) => number(row.amount) > 0);
  if (candidates.some((row) => row.ambiguousAmount || row.canAutoCreate === false)) return true;
  const distinct = [...new Map(candidates.map((row) => [`${row.amount}:${row.paymentDate || ""}`, row])).values()];
  if (distinct.length <= 1) return false;
  return !distinct.every((row) => row.multiPayment && row.paymentDate)
    || new Set(distinct.map((row) => row.paymentDate)).size !== distinct.length;
}

function mergeSnapshotDividendHistory(existingRows, incomingRows) {
  const byEx = new Map();
  for (const row of existingRows || []) {
    if (!row?.exDate) continue;
    const list = byEx.get(row.exDate) || [];
    list.push({ ...row });
    byEx.set(row.exDate, list);
  }
  const incomingByEx = new Map();
  for (const row of incomingRows || []) {
    if (!row?.exDate) continue;
    const text = row.amount === null || row.amount === undefined ? "" : String(row.amount).trim();
    if (!text || !Number.isFinite(Number(text)) || Number(text) < 0) continue;
    const list = incomingByEx.get(row.exDate) || [];
    list.push({ ...row, amount: Number(text) });
    incomingByEx.set(row.exDate, list);
  }
  for (const [exDate, rows] of incomingByEx) {
    const prior = byEx.get(exDate) || [];
    if (isAmbiguousDividendGroup(rows)) {
      // Preserve a visible warning, even if older cached rows were unflagged.
      const exemplar = prior[0] || rows[0];
      byEx.set(exDate, [{ ...exemplar, ambiguousAmount: true, canAutoCreate: false }]);
      continue;
    }
    const clean = rows.map((row) => {
      const match = prior.find((item) => Number(item.amount) === row.amount && (!row.multiPayment || item.paymentDate === row.paymentDate));
      const merged = { ...match, ...row };
      delete merged.ambiguousAmount;
      delete merged.ambiguousAmounts;
      if (row.canAutoCreate !== false) delete merged.canAutoCreate;
      if (!row.multiPayment) delete merged.multiPayment;
      return merged;
    });
    // The published snapshot already merges its source history. Replace just
    // this ex-date group so obsolete, pre-upgrade variants cannot coexist.
    byEx.set(exDate, clean);
  }
  return [...byEx.values()].flat().sort((a, b) => String(b.exDate || "").localeCompare(String(a.exDate || "")) || Number(b.amount) - Number(a.amount));
}

function mergeDividendRows(existingRows, fallbackRows) {
  const exactByMonth = new Set((existingRows || []).filter((row) => row.canAutoCreate !== false).map((row) => String(row.exDate || "").slice(0, 7)));
  const fallback = (fallbackRows || []).filter((row) => !exactByMonth.has(String(row.exDate || "").slice(0, 7)));
  return [...(existingRows || []).filter((row) => row.canAutoCreate !== false), ...fallback]
    .sort((a, b) => String(b.exDate || "").localeCompare(String(a.exDate || "")));
}

function getObservedNetFactor(item) {
  return 1 - dividendTaxPercentFor(item.asset) / 100;
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getAsset(assetId) {
  return state.assets.find((asset) => asset.id === assetId);
}

// Determine the holding on the ex date from the trade ledger only.
// known=false means the ledger cannot prove the historical holding
// (no trades before the ex date while later trades exist, sells exceed
// recorded buys, or malformed trade rows): callers must not fall back
// to the current holding to estimate a backfilled dividend.
function assessSharesBeforeExDate(assetId, exDate) {
  if (!exDate) return { shares: 0, known: false, reason: "missing_ex_date" };
  const trades = state.transactions.filter((tx) => tx.assetId === assetId && ["buy", "sell"].includes(tx.type));
  if (!trades.length) return { shares: 0, known: true, reason: "no_trades_recorded" };
  const malformed = trades.some((tx) => !/^\d{4}-\d{2}-\d{2}$/.test(String(tx.date || "")) || !Number.isFinite(Number(tx.shares)) || Number(tx.shares) < 0);
  if (malformed) return { shares: 0, known: false, reason: "malformed_trade_ledger" };
  const before = trades
    .filter((tx) => tx.date < exDate)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  if (!before.length) return { shares: 0, known: false, reason: "ex_date_before_first_trade" };
  let shares = 0;
  for (const tx of before) {
    if (tx.type === "buy") shares += number(tx.shares);
    else {
      if (number(tx.shares) > shares + 1e-8) return { shares: 0, known: false, reason: "sell_exceeds_recorded_buys" };
      shares -= number(tx.shares);
    }
  }
  return { shares: Math.max(0, shares), known: true, reason: "ledger" };
}

function getSharesBeforeExDate(assetId, exDate) {
  const assessed = assessSharesBeforeExDate(assetId, exDate);
  return assessed.known ? assessed.shares : 0;
}

function dividendTombstoneKeys() {
  return new Set((state.deletedDividendTombstones || []).map((item) => item.sourceDividendKey));
}

function isDividendTombstoned(rowKey, baseKey) {
  const keys = dividendTombstoneKeys();
  // Deleting the legacy (single-payment) record blocks every variant of
  // that ex date; deleting one multi-payment variant blocks only itself.
  return keys.has(rowKey) || keys.has(baseKey);
}

function addDividendTombstone(sourceDividendKey, tx = {}) {
  const key = String(sourceDividendKey || "").trim();
  if (!key) return false;
  state.deletedDividendTombstones = normalizeDividendTombstones(state.deletedDividendTombstones);
  if (state.deletedDividendTombstones.some((item) => item.sourceDividendKey === key)) return false;
  const asset = getAsset(tx.assetId);
  state.deletedDividendTombstones.push({
    sourceDividendKey: key,
    deletedAt: new Date().toISOString(),
    assetId: tx.assetId || null,
    ticker: asset?.ticker || tx.ticker || null,
    exDate: tx.exDate || null,
  });
  state.dividendReviews = (state.dividendReviews || []).filter((item) => item.sourceDividendKey !== key);
  return true;
}

function clearDividendTombstones() {
  const count = (state.deletedDividendTombstones || []).length;
  state.deletedDividendTombstones = [];
  return count;
}

function upsertDividendReview(asset, row, sourceDividendKey, reason) {
  state.dividendReviews = normalizeDividendReviews(state.dividendReviews);
  const now = new Date().toISOString();
  const existing = state.dividendReviews.find((item) => item.sourceDividendKey === sourceDividendKey);
  if (existing) {
    Object.assign(existing, { paymentDate: row.paymentDate || existing.paymentDate, amount: number(row.amount), reason, lastSeenAt: now });
    return existing;
  }
  const entry = {
    sourceDividendKey,
    assetId: asset.id,
    ticker: asset.ticker || null,
    exDate: row.exDate,
    paymentDate: row.paymentDate || null,
    amount: number(row.amount),
    reason,
    firstSeenAt: now,
    lastSeenAt: now,
  };
  state.dividendReviews.push(entry);
  return entry;
}

function clearDividendReview(sourceDividendKey) {
  state.dividendReviews = (state.dividendReviews || []).filter((item) => item.sourceDividendKey !== sourceDividendKey);
}

// A record the user entered or revised by hand. Automatic sync may fill
// in missing remote dates on it, but must never overwrite its amounts,
// dates, share count, status, or note.
function isManuallyProtectedDividend(tx) {
  if (!tx || tx.type !== "dividend") return false;
  if (tx.status === "received") return true;
  if (tx.manualEntry || tx.manualConfirmed || tx.manuallyEditedAt) return true;
  const note = String(tx.note || "").trim();
  return Boolean(note) && !isDefaultDeclaredNote(note) && !note.startsWith("到账后已按 ");
}

function deleteTransaction(transactionId) {
  const tx = state.transactions.find((item) => item.id === transactionId);
  if (!tx) return false;
  if (tx.type === "dividend") {
    let key = tx.sourceDividendKey || "";
    if (!key && tx.exDate) {
      const asset = getAsset(tx.assetId);
      if (asset) key = getRemoteDividendKey(asset, { exDate: tx.exDate, paymentDate: tx.paymentDate, multiPayment: Boolean(tx.multiPayment) });
    }
    if (key) addDividendTombstone(key, tx);
  }
  state.transactions = state.transactions.filter((item) => item.id !== transactionId);
  return true;
}

function getRemoteDividendKey(asset, row) {
  const base = `alpha:${asset.apiSymbol || asset.ticker}:${row.exDate}`;
  // Genuine multi-payments on one ex date are separate dividends; every
  // other row keeps the legacy key so existing records stay idempotent.
  return row.multiPayment && row.paymentDate ? `${base}:${row.paymentDate}` : base;
}

function syncDeclaredDividendTransactions(asset) {
  if (!getAsset(asset.id)) return { created: 0, updated: 0, booked: 0, skipped: 0, reviews: 0 };
  const taxPercent = dividendTaxPercentFor(asset);
  let created = 0;
  let updated = 0;
  let skipped = 0;
  // No fixed lookback window: the full dividend history can backfill.
  // Idempotency comes from sourceDividendKey (one transaction per key),
  // plus an in-run seen set so duplicate rows in one payload cannot
  // create or overwrite twice. Tombstoned keys (manually deleted) are
  // never resurrected, and rows whose ex-date holding cannot be proven
  // from the trade ledger are queued for manual review, not estimated
  // from the current holding.
  const seenKeys = new Set();
  const assessedByExDate = new Map();
  const rowsByEx = new Map();
  for (const row of asset.remoteDividends || []) {
    const list = rowsByEx.get(row.exDate) || [];
    list.push(row); rowsByEx.set(row.exDate, list);
  }

  (asset.remoteDividends || []).forEach((row) => {
    if (isAmbiguousDividendGroup(rowsByEx.get(row.exDate))) {
      if (row.exDate) upsertDividendReview(asset, row, getRemoteDividendKey(asset, { ...row, multiPayment: false }), "ambiguous_dividend_source");
      skipped += 1; return;
    }
    if (row.canAutoCreate === false || row.ambiguousAmount) { skipped += 1; return; }
    const eventDate = row.paymentDate || row.exDate;
    if (!row.exDate || !eventDate || number(row.amount) <= 0) return;
    const sourceDividendKey = getRemoteDividendKey(asset, row);
    const baseKey = `alpha:${asset.apiSymbol || asset.ticker}:${row.exDate}`;
    if (seenKeys.has(sourceDividendKey)) return;
    seenKeys.add(sourceDividendKey);
    if (isDividendTombstoned(sourceDividendKey, baseKey)) { skipped += 1; return; }

    let existing = state.transactions.find((tx) => tx.sourceDividendKey === sourceDividendKey);
    if (!existing) {
      existing = state.transactions.find((tx) =>
        tx.assetId === asset.id &&
        tx.type === "dividend" &&
        (tx.exDate === row.exDate || (!tx.exDate && tx.date === eventDate)) &&
        Math.abs(number(tx.perShare) - number(row.amount)) < 0.000001 &&
        (!row.multiPayment || (tx.paymentDate || tx.date) === eventDate)
      );
    }
    // An older hand-entered record may lack an idempotency key or differ in
    // amount. Do not create a second receipt on the same date: review first.
    if (!existing) {
      const possible = state.transactions.filter((tx) => tx.assetId === asset.id && tx.type === "dividend" &&
        (tx.exDate === row.exDate || (!tx.exDate && [tx.date, tx.paymentDate, tx.actualDate].includes(eventDate))));
      const uncertain = possible.some((tx) => !row.multiPayment ||
        !tx.multiPayment || (tx.paymentDate || tx.date) === eventDate || Math.abs(number(tx.perShare) - number(row.amount)) < 0.000001);
      if (uncertain) {
        upsertDividendReview(asset, row, sourceDividendKey, "possible_existing_dividend");
        skipped += 1;
        return;
      }
    }

    if (!assessedByExDate.has(row.exDate)) assessedByExDate.set(row.exDate, assessSharesBeforeExDate(asset.id, row.exDate));
    const assessed = assessedByExDate.get(row.exDate);
    if (!existing && !assessed.known) {
      upsertDividendReview(asset, row, sourceDividendKey, assessed.reason);
      skipped += 1;
      return;
    }
    const shareCount = assessed.known ? assessed.shares : number(existing?.shareCount);
    if (!existing && shareCount <= 0) {
      clearDividendReview(sourceDividendKey);
      return;
    }
    clearDividendReview(sourceDividendKey);

    const grossDividend = shareCount * number(row.amount);
    const amounts = withholdingAmountsFromGross(grossDividend, taxPercent) || {
      grossDividend,
      taxAndFees: 0,
      netDividend: grossDividend,
    };

    const remoteFields = {
      sourceDividendKey,
      source: "Alpha Vantage Dividends",
      isAutoGenerated: true,
      exDate: row.exDate,
      declarationDate: row.declarationDate || "",
      recordDate: row.recordDate || "",
      paymentDate: row.paymentDate || "",
      multiPayment: Boolean(row.multiPayment),
      shareCount,
      perShare: number(row.amount),
      grossDividend,
    };

    if (existing) {
      if (isManuallyProtectedDividend(existing)) {
        // Confirmed actuals and hand-entered/revised records are final:
        // sync only fills remote dates that are still missing and stamps
        // the idempotency key if absent. Amounts, dates, share count,
        // status, source, and note are never overwritten.
        if (!existing.sourceDividendKey) existing.sourceDividendKey = sourceDividendKey;
        if (!existing.exDate) existing.exDate = row.exDate;
        if (!existing.declarationDate && row.declarationDate) existing.declarationDate = row.declarationDate;
        if (!existing.recordDate && row.recordDate) existing.recordDate = row.recordDate;
        if (!existing.paymentDate && row.paymentDate) existing.paymentDate = row.paymentDate;
      } else {
        Object.assign(existing, remoteFields, {
          date: eventDate,
          status: "announced",
          taxAndFees: amounts.taxAndFees,
          netDividend: amounts.netDividend,
          grossDividend: amounts.grossDividend,
          isEstimatedNet: true,
          note: isDefaultDeclaredNote(existing.note) ? declaredDividendNote() : existing.note,
          updatedAt: new Date().toISOString(),
        });
      }
      updated += 1;
      return;
    }

    state.transactions.push({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      assetId: asset.id,
      type: "dividend",
      date: eventDate,
      status: "announced",
      taxAndFees: amounts.taxAndFees,
      netDividend: amounts.netDividend,
      isEstimatedNet: true,
      note: declaredDividendNote(),
      ...remoteFields,
      grossDividend: amounts.grossDividend,
    });
    created += 1;
  });

  const booked = autoBookDueDividends();
  return { created, updated, booked, skipped, reviews: (state.dividendReviews || []).filter((item) => item.assetId === asset.id).length };
}

function autoBookDueDividends() {
  const today = todayKey();
  let booked = 0;
  for (const tx of state.transactions) {
    if (tx.type !== "dividend" || tx.status !== "announced") continue;
    const remote = (getAsset(tx.assetId)?.remoteDividends || []).filter((row) => row.exDate === tx.exDate);
    if (isAmbiguousDividendGroup(remote)) continue;
    // Hand-entered or hand-revised announcements stay pending for the
    // user's own confirmation; only auto-generated estimates auto-book.
    if (tx.manualEntry || tx.manualConfirmed || tx.manuallyEditedAt) continue;
    const note = String(tx.note || "").trim();
    if (note && !isDefaultDeclaredNote(note) && !note.startsWith("到账后已按 ")) continue;
    if ((tx.paymentDate || tx.date) > today) continue;
    const gross = dividendGrossForWithholding(tx);
    if (gross === null) continue;
    const taxPercent = dividendTaxPercentFor(getAsset(tx.assetId));
    const amounts = withholdingAmountsFromGross(gross, taxPercent);
    if (!amounts) continue;
    const paymentDate = tx.paymentDate || tx.date || today;
    Object.assign(tx, {
      status: "received",
      date: paymentDate,
      actualDate: paymentDate,
      ...amounts,
      isEstimatedNet: true,
      autoWithheld: true,
      confirmedAt: new Date().toISOString(),
      note: isDefaultDeclaredNote(tx.note) ? autoBookNote(taxPercent) : tx.note,
    });
    booked += 1;
  }
  return booked;
}

function getPendingDividendTransactions() {
  const today = todayKey();
  return state.transactions
    .filter((tx) => tx.type === "dividend" && tx.status === "announced" && (tx.paymentDate || tx.date) <= today)
    .sort((a, b) => (a.paymentDate || a.date).localeCompare(b.paymentDate || b.date));
}

function getManualDividendYield(asset) {
  const raw = asset?.manualDividendYieldPercent;
  if (raw === null || raw === undefined || raw === "") return null;
  const percent = Number(raw);
  // Legacy devices may have stored 0 while automatic data was unavailable.
  // Zero is not a meaningful manual override and must not hide a verified rate.
  if (!Number.isFinite(percent) || percent <= 0) return null;
  return percent / 100;
}

function dividendYieldTypeLabel(item) {
  if (item.manualYield !== null) return "手动股息率";
  const labels = {
    distribution_rate: "Distribution Rate",
    ttm_distribution_yield: "TTM Distribution Yield",
    trailing_distribution_yield: "Trailing Distribution Yield",
    fund_distribution_yield: "Fund Distribution Yield",
    "30_day_sec_yield": "30 Day SEC Yield",
    rolling_weekly_estimate: "滚动周派息年化（样本不足一年）",
  };
  const publishedType = String(item.asset.dividendRateYieldType || "").trim();
  if (publishedType) return labels[publishedType] || publishedType;
  return labels[item.asset.dividendRateKind] || "股息率";
}

function calculatePortfolio() {
  const map = new Map(state.assets.map((asset) => [asset.id, {
    asset,
    shares: 0,
    cost: 0,
    receivedDividends: 0,
    announcedDividends: 0,
    forecastDividends: 0,
    dividendRecords: [],
  }]));

  [...state.transactions]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || "").localeCompare(b.createdAt || ""))
    .forEach((tx) => {
      const item = map.get(tx.assetId);
      if (!item) return;
      if (tx.type === "buy") {
        item.cost += number(tx.shares) * number(tx.price) + number(tx.fees);
        item.shares += number(tx.shares);
      }
      if (tx.type === "sell" && item.shares > 0) {
        const qty = Math.min(number(tx.shares), item.shares);
        const avg = item.cost / item.shares;
        item.cost = Math.max(0, item.cost - avg * qty);
        item.shares = Math.max(0, item.shares - qty);
      }
      if (tx.type === "dividend") {
        const net = number(tx.netDividend);
        if (tx.status === "received") item.receivedDividends += net;
        if (tx.status === "announced") item.announcedDividends += net;
        if (tx.status === "forecast") item.forecastDividends += net;
        if (number(tx.shareCount) > 0 && ["received", "announced"].includes(tx.status)) {
          item.dividendRecords.push({ date: tx.date, perShareNet: net / number(tx.shareCount) });
        }
      }
    });

  const positions = [...map.values()].map((item) => {
    const priceValid = hasUsableClose(item.asset);
    const marketValue = priceValid ? item.shares * number(item.asset.currentPrice) : 0;
    const pnl = marketValue - item.cost;
    const ttmPerShare = getTtmDividendPerShare(item.asset);
    const forwardPerShare = getForwardDividendPerShare(item.asset);
    const currentPrice = number(item.asset.currentPrice);
    const ttmYield = currentPrice > 0 ? ttmPerShare / currentPrice : 0;
    const forwardYield = currentPrice > 0 ? forwardPerShare / currentPrice : 0;
    const manualYield = getManualDividendYield(item.asset);
    const publishedRate = number(item.asset.dividendRate);
    const dividendYield = manualYield !== null ? manualYield : (publishedRate > 0 ? publishedRate : (forwardYield > 0 ? forwardYield : ttmYield));
    // Missing distributions are insufficient data, never evidence of a 0% long-term yield.
    const dividendKnownZero = false;
    const netFactor = getObservedNetFactor(item);
    const perShareGross = forwardPerShare || ttmPerShare;
    const annualGross = item.shares <= 0 ? 0 : manualYield !== null ? marketValue * manualYield : publishedRate > 0 ? marketValue * publishedRate : perShareGross > 0 ? perShareGross * item.shares : 0;
    const annualForecast = manualYield !== null || publishedRate > 0 ? annualGross * netFactor : estimateAnnualDividend(item, perShareGross);
    return {
      ...item,
      marketValue,
      pnl,
      annualGross,
      annualForecast,
      ttmPerShare,
      forwardPerShare,
      ttmYield,
      forwardYield,
      manualYield,
      dividendYield,
      dividendKnownZero,
      priceValid,
      priceFresh: hasLatestValidPrice(item.asset) && item.asset.priceSource !== "手动",
      priceCarried: usesPriorClose(item.asset),
      currentYield: marketValue > 0 ? annualForecast / marketValue : 0,
      yieldOnCost: item.cost > 0 ? annualForecast / item.cost : 0,
      nextDividend: getNextDeclaredDividend(item.asset),
      hasDividendEstimate: item.shares <= 0 || manualYield !== null || publishedRate > 0 || forwardPerShare > 0 || ttmPerShare > 0 || item.dividendRecords.length > 0,
    };
  });

  const totals = positions.reduce((acc, item) => {
    acc.marketValue += item.marketValue;
    acc.cost += item.cost;
    acc.pnl += item.pnl;
    acc.received += item.receivedDividends;
    acc.annualForecast += item.annualForecast;
    if (item.shares > 0) {
      acc.heldCount += 1;
      if (item.priceValid) acc.priceCoveredCount += 1;
      if (item.priceCarried) acc.carriedCloseCount += 1;
      if (item.hasDividendEstimate) acc.dividendCoveredCount += 1;
    }
    return acc;
  }, { marketValue: 0, cost: 0, pnl: 0, received: 0, annualForecast: 0, heldCount: 0, dividendCoveredCount: 0, priceCoveredCount: 0, carriedCloseCount: 0 });
  totals.dividendCoverageComplete = totals.heldCount > 0 && totals.dividendCoveredCount === totals.heldCount;
  totals.priceCoverageComplete = totals.heldCount === totals.priceCoveredCount;
  totals.fxValid = hasFreshFx();

  return { positions, totals };
}

function estimateAnnualDividend(item, remoteForwardPerShare = 0) {
  if (item.shares <= 0) return 0;
  if (remoteForwardPerShare > 0) {
    return remoteForwardPerShare * item.shares * getObservedNetFactor(item);
  }
  const records = [...item.dividendRecords].sort((a, b) => b.date.localeCompare(a.date));
  if (!records.length) return 0;
  const plan = frequencyPlan(item.asset.frequency);
  if (!plan) return 0;
  const sample = records.slice(0, plan.sample);
  const avgPerShare = sample.reduce((sum, row) => sum + row.perShareNet, 0) / sample.length;
  return avgPerShare * item.shares * plan.multiplier;
}

function monthlyIncomeData(year, now = new Date()) {
  const received = Array(12).fill(0);
  const announced = Array(12).fill(0);
  const forecast = Array(12).fill(0);
  state.transactions.forEach((tx) => {
    const date = String(tx.date || "");
    if (tx.type !== "dividend" || !date.startsWith(`${year}-`)) return;
    const month = Number(date.slice(5, 7)) - 1;
    if (!Number.isInteger(month) || month < 0 || month > 11) return;
    if (tx.status === "received") received[month] += number(tx.netDividend);
    if (tx.status === "announced") announced[month] += number(tx.netDividend);
    if (tx.status === "forecast") forecast[month] += number(tx.netDividend);
  });
  // Derived projections are never written to the user's transaction ledger.
  calculatePortfolio().positions.forEach((item) => {
    if (item.shares <= 0 || item.annualForecast <= 0 || item.asset.frequency === "irregular") return;
    if (item.asset.frequency === "weekly") {
      const payDates = [
        ...(item.asset.remoteDividends || []).map((row) => row.paymentDate),
        ...state.transactions.filter((tx) => tx.assetId === item.asset.id && tx.type === "dividend").map((tx) => tx.paymentDate || tx.date),
      ].filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date || ""));
      const weekday = modalPaymentWeekday(payDates);
      if (weekday === null) return;
      const weeklyNet = item.annualForecast / 52;
      for (let month = 0; month < 12; month += 1) {
        if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth())) continue;
        const expected = weekdayCountInMonth(year, month, weekday);
        const booked = state.transactions.filter((tx) => tx.assetId === item.asset.id && tx.type === "dividend" && String(tx.date || "").startsWith(`${year}-${String(month + 1).padStart(2, "0")}`) && ["received", "announced", "forecast"].includes(tx.status)).length;
        forecast[month] += weeklyNet * Math.max(0, expected - booked);
      }
      return;
    }
    const interval = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 }[item.asset.frequency];
    if (!interval) return;
    const dates = [...(item.asset.remoteDividends || []).map((row) => row.paymentDate || row.exDate),
      ...item.dividendRecords.map((row) => row.date)].filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date || "")).sort().reverse();
    // Without payment history, don't invent a quarterly/annual schedule.
    if (interval > 1 && !dates.length) return;
    const anchor = dates.length ? Number(dates[0].slice(5, 7)) - 1 : 0;
    for (let month = 0; month < 12; month += 1) {
      if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth())) continue;
      if (((month - anchor) % interval + interval) % interval !== 0) continue;
      const key = `${year}-${String(month + 1).padStart(2, "0")}`;
      const hasRecord = state.transactions.some((tx) => tx.assetId === item.asset.id && tx.type === "dividend" && String(tx.date).startsWith(key) && ["received", "announced", "forecast"].includes(tx.status));
      if (!hasRecord) forecast[month] += item.annualForecast * interval / 12;
    }
  });
  return { received, announced, forecast };
}

function getMonthlyPassiveIncomeUsd(totals) {
  return Math.max(0, totals.annualForecast / 12);
}

function displayCnyAmount(amountCny) {
  if (state.settings.displayCurrency === "CNY") {
    return new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", maximumFractionDigits: 2 }).format(amountCny || 0);
  }
  return money(number(amountCny) / number(state.settings.exchangeRate, 7.2), "USD");
}

function getFreedomStatus(monthlyIncomeCny) {
  const milestones = normalizeMilestones(state.settings.freedomMilestones)
    .map((item) => ({ ...item, unlocked: monthlyIncomeCny >= item.amountCny }))
    .sort((a, b) => a.amountCny - b.amountCny);
  const unlocked = milestones.filter((item) => item.unlocked);
  const current = unlocked.at(-1) || null;
  const next = milestones.find((item) => !item.unlocked) || null;
  const rangeStart = current?.amountCny || 0;
  const progress = next
    ? Math.min(100, Math.max(0, (monthlyIncomeCny - rangeStart) / Math.max(1, next.amountCny - rangeStart) * 100))
    : 100;
  return { milestones, current, next, progress };
}

function render() {
  renderedMarketSessionDate = latestSessionDate();
  const app = document.querySelector("#app");
  const modalKey = modal ? `${modal.type}:${modal.transactionId || modal.assetId || ""}` : "";
  const modalScroll = modalKey === renderedModalKey ? app.querySelector(".modal")?.scrollTop || 0 : 0;
  renderedModalKey = modalKey;
  animatePageEntry = renderedTab !== currentTab;
  renderedTab = currentTab;
  app.innerHTML = `
    <main class="app-shell">
      ${renderTopbar()}
      <section class="tab-page ${currentTab}-page ${animatePageEntry ? "is-entering" : ""}">
        ${storageReadError ? '<section class="card storage-warning"><p>原有数据暂时无法读取，已停止写入，未清空原始内容。</p><button class="btn" data-action="export-data">导出原始备份</button></section>' : ""}
        ${currentTab === "home" ? renderHome() : ""}
        ${currentTab === "portfolio" ? renderPortfolio() : ""}
        ${currentTab === "calendar" ? renderCalendar() : ""}
        ${currentTab === "settings" ? renderSettings() : ""}
      </section>
    </main>
    ${renderBottomNav()}
    ${modal ? renderModal() : ""}
  `;
  bindEvents();
  const panel = app.querySelector(".modal");
  if (panel) panel.scrollTop = modalScroll;
  animateHomeValues();
  updateIncomeChartSelection({ animate: false });
}

function renderTopbar() {
  const titles = {
    home: "躺平股息",
    portfolio: "投资组合",
    calendar: "股息日历",
    settings: "设置",
  };
  const title = titles[currentTab];
  return `
    <header class="topbar">
      <div class="brand">
        <h1>${title}</h1>
      </div>
      <div class="topbar-actions">
        ${currentTab === "home" ? renderDividendBell() : ""}
        <button class="icon-btn currency-switch" data-action="toggle-currency" aria-label="显示货币 ${state.settings.displayCurrency}，切换人民币/美元">${state.settings.displayCurrency === "CNY" ? "¥" : "$"}</button>
        ${currentTab !== "settings" ? `<button class="icon-btn floating-add" data-action="open-add" aria-label="新增记录">${uiIcon("plus")}</button>` : ""}
      </div>
    </header>
  `;
}

// Inline stroke icons match the existing bell; no network dependency for offline PWA.
function uiIcon(name) {
  const paths = {
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
    portfolio: '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v3h4v-3"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18M8 15h2M14 15h2"/>',
    settings: '<path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
  };
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ""}</svg>`;
}

function renderDividendBell() {
  const count = getPendingDividendTransactions().length;
  return `<button class="icon-btn dividend-bell" data-action="open-dividend-inbox" aria-label="待确认股息${count ? `，${count} 笔` : "，暂无待办"}" aria-haspopup="dialog">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
    ${count ? `<span class="bell-badge" aria-hidden="true">${count > 99 ? "99+" : count}</span>` : ""}
  </button>`;
}

function marketStatusText() {
  // Home is a neutral date caption, not a second freshness/error banner.
  // Never infer a price date from dividend/global timestamps or generatedAt.
  const usable = state.assets.filter(hasUsableClose);
  const dates = [...new Set(usable.map(priceDateOf))].sort();
  if (usable.length < state.assets.length || !dates.length) dates.push("—");
  return `行情收盘 ${dates.join(" / ")}`;
}

function blendedYieldFoot(positions) {
  const labels = new Set(positions
    .filter((item) => item.shares > 0 && (item.manualYield !== null || item.dividendYield > 0))
    .map((item) => dividendYieldTypeLabel(item)));
  if (labels.size === 1) return `口径：${[...labels][0]}`;
  if (labels.size > 1) return "各标的口径不同，不是统一股息率";
  return "尚无股息率";
}

function renderMarketCaption() {
  const evidence = state.assets.map(asset => `${asset.ticker} · 收盘 ${hasUsableClose(asset) ? priceDateOf(asset) : "—"} · 来源 ${asset.priceSource || "—"} · 抓取 ${formatUpdatedAt(asset.priceUpdatedAt, "—")}`);
  const detail = `${navigator.onLine ? "行情日期" : "离线缓存日期"}；已完成美国交易日 ${latestSessionDate()}；${evidence.join("；")}`;
  return `<p class="market-caption" title="${escapeHtml(detail)}">${escapeHtml(marketStatusText())}</p>`;
}

function renderHome() {
  const { positions, totals } = calculatePortfolio();
  const caveat = estimateCaveat(positions);
  const now = new Date();
  const year = displayedIncomeYear(now);
  const chart = monthlyIncomeData(year, now);
  const monthExpected = getMonthlyPassiveIncomeUsd(totals);
  const monthlyIncomeCny = monthExpected * number(state.settings.exchangeRate, 7.2);
  const monthlyGoalUsd = state.settings.monthlyGoal / number(state.settings.exchangeRate, 7.2);
  const currentYield = totals.marketValue > 0 ? totals.annualForecast / totals.marketValue : 0;
  const goalProgress = Math.min(100, Math.max(0, monthlyIncomeCny / Math.max(1, state.settings.monthlyGoal) * 100));

  if (!totals.heldCount) return `
    <section class="card hero income-hero empty-home">
      <div class="eyebrow">预计每月被动收入</div>
      <div class="hero-value">暂无持仓</div>
      <p>从第一笔持仓开始，自动汇总收益、里程碑和年度趋势。</p>
      <button class="btn primary" data-action="open-asset">添加第一笔持仓</button>
    </section>
    ${state.transactions.some((tx) => tx.type === "dividend") ? renderIncomeChart(chart, monthlyGoalUsd, year) : ""}
    ${renderMarketCaption()}
  `;

  return `
    <section class="card hero income-hero">
      <div class="hero-row"><div><div class="eyebrow">每月被动收入 <span class="currency-label">${state.settings.displayCurrency}</span></div><div class="hero-value">${!totals.dividendCoveredCount ? "待更新" : animatedMoney("monthly-income", monthExpected)}</div>${!totals.dividendCoverageComplete ? '<div class="hero-sub">部分标的待更新</div>' : ""}</div></div>
      <div class="income-goal"><button class="goal-edit" data-action="open-goal-settings" aria-label="编辑月收入目标">月目标 <strong>${displayCnyAmount(state.settings.monthlyGoal)}</strong></button><span>${goalProgress.toFixed(1)}%</span></div>
      <div class="progress-track income-progress" role="progressbar" aria-label="月收入目标进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${goalProgress.toFixed(1)}"><div class="progress-fill" style="width:${goalProgress}%"></div></div>
      <div class="income-facts"><div><span>累计股息</span><strong>${animatedMoney("received-income", totals.received)}</strong></div><div><span>预计年股息</span><strong>${animatedMoney("annual-forecast", totals.annualForecast)}</strong></div><div><span>预期现金流/市值</span><strong>${totals.marketValue > 0 && totals.dividendCoverageComplete && totals.priceCoverageComplete ? `${(currentYield * 100).toFixed(2)}%` : "待更新"}</strong></div></div>
      ${caveat ? `<p class="hero-sub">${escapeHtml(caveat)}</p>` : ""}
    </section>

    ${renderFreedomMilestones(monthlyIncomeCny)}
    ${renderIncomeChart(chart, monthlyGoalUsd, year)}
    ${renderMarketCaption()}
  `;
}

function renderFreedomMilestones(monthlyIncomeCny) {
  const { current, next, progress } = getFreedomStatus(monthlyIncomeCny);
  const incomeUsd = monthlyIncomeCny / number(state.settings.exchangeRate, 7.2);
  const heading = current?.name || next?.name || "自由里程碑";
  const nextStop = current && next ? ` <span>· 下一站 ${escapeHtml(next.name)}</span>` : "";
  const detail = next
    ? `${animatedMoney("freedom-next", incomeUsd)} / ${displayCnyAmount(next.amountCny)}${nextStop}`
    : "五个里程碑已全部解锁";
  return `
    <section class="card freedom-card">
      <div class="card-heading"><div><span class="eyebrow">自由里程碑</span><h2>${escapeHtml(heading)}</h2></div><button class="milestone-edit" data-action="open-milestone-settings" aria-label="编辑自由里程碑"><span>${progress.toFixed(1)}%</span>${uiIcon("chevron")}</button></div>
      <div class="freedom-next">${detail}</div>
      <div class="progress-track freedom-progress" role="progressbar" aria-label="下一自由里程碑进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.toFixed(1)}"><div class="progress-fill" data-progress-value="${progress}" style="transform:scaleX(${progress / 100})"></div></div>
    </section>`;
}

function renderPendingDividends(rows, { heading = true } = {}) {
  if (!rows.length) return "";
  return `
    ${heading ? `<div class="section-title"><h2>待确认到账</h2><small>${rows.length} 笔</small></div>` : ""}
    <section class="card pending-list">
      ${rows.map((tx) => {
        const asset = getAsset(tx.assetId);
        return `<div class="pending-dividend" data-pending-id="${escapeHtml(tx.id)}">
          <div class="pending-main">
            <div class="pending-title"><strong>${escapeHtml(asset?.ticker || "未知标的")}</strong><span class="tag warn">已宣布 · 待确认</span></div>
            <p>${Number(String(tx.paymentDate || tx.date).slice(5, 7))}月分红</p>
            <p>计划到账 ${escapeHtml(tx.paymentDate || tx.date)} · 除息 ${escapeHtml(tx.exDate || "—")}</p>
            <p>$${number(tx.perShare).toFixed(4)}/股 × ${number(tx.shareCount).toFixed(4).replace(/\.0+$/, "")} 股 · 税前 ${money(number(tx.grossDividend), "USD")}</p>
          </div>
          <div class="pending-side"><strong>${money(number(tx.netDividend))}</strong><small>预计净到账</small><button class="btn yellow compact" data-action="confirm-dividend" data-id="${escapeHtml(tx.id)}">确认收到</button></div>
        </div>`;
      }).join("")}
    </section>`;
}

function renderIncomeChart(chart, goalUsd, year = incomeChartYear()) {
  const plotHeight = INCOME_CHART_PLOT_HEIGHT;
  const values = chart.received.map((v, i) => v + chart.announced[i] + chart.forecast[i]);
  const max = Math.max(...values, 1) * 1.12;
  const annualTotal = values.reduce((sum, value) => sum + value, 0);
  const annualReceived = chart.received.reduce((sum, value) => sum + value, 0);
  const axisLabel = (value) => new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 }).format(value * (state.settings.displayCurrency === "CNY" ? number(state.settings.exchangeRate, 7.2) : 1));
  const heightFor = (value) => value > 0 ? Math.max(3, value / max * plotHeight) : 0;
  const bars = values.map((_, i) => {
    const r = heightFor(chart.received[i]);
    const a = heightFor(chart.announced[i]);
    const f = heightFor(chart.forecast[i]);
    const total = values[i];
    return `<button type="button" class="bar-group" data-chart-month="${i}" data-chart-total="${total}" aria-label="${i + 1} 月 ${money(total)}" aria-pressed="false" style="--bar-delay:${i * 10}ms"><div class="bar-slot"><div class="bar-growth"><div class="bar-stack ${total > 0 ? "has-value" : ""}"><div class="bar received" style="height:${r}px"></div><div class="bar announced" style="height:${a}px"></div><div class="bar forecast" style="height:${f}px"></div></div></div></div><span class="month-label">${i + 1}月</span></button>`;
  }).join("");
  const years = incomeChartYears();
  const yearPicker = years.length > 1
    ? `<select class="chart-year-select" data-income-year aria-label="切换股息统计年度">${years.map((item) => `<option value="${item}"${item === year ? " selected" : ""}>${item} 年</option>`).join("")}</select>`
    : "";
  return `
    <section class="card chart-card" data-chart-year="${year}">
      <div class="chart-head"><div class="chart-year-heading"><div class="eyebrow">${year} 年股息趋势</div>${yearPicker}</div><div class="chart-year-totals"><strong>${animatedMoney("chart-total", annualTotal)}</strong><small>已收到 ${animatedMoney("year-received", annualReceived)}</small></div></div>
      <div class="chart-plot"><div class="chart-grid-lines">${[1, .5, 0].map((ratio) => `<i><span>${axisLabel(max * ratio)}</span></i>`).join("")}</div><div class="chart-bars ${animatePageEntry ? "is-entering" : ""}">${bars}</div><div class="chart-tooltip" role="status" aria-live="polite" aria-hidden="true"></div></div>
      <div class="legend"><span class="l1">已收到</span><span class="l2">已宣布</span><span class="l3">预测</span></div>
    </section>
  `;
}

function renderPortfolio() {
  const { positions, totals } = calculatePortfolio();
  const yieldOnCost = totals.cost > 0 ? totals.annualForecast / totals.cost : 0;
  return `
    <section class="portfolio-summary summary-strip">
      <div class="summary-item"><strong>${totals.priceCoverageComplete && totals.fxValid ? money(totals.marketValue) : "待更新"}</strong><span>总市值</span></div>
      <div class="summary-item"><strong>${money(totals.received)}</strong><span>累计股息</span></div>
      <div class="summary-item"><strong>${money(totals.annualForecast / 12)}</strong><span>预计月均</span></div>
    </section>
    <section class="portfolio-cost-yield"><span>预期现金流/成本</span><strong>${totals.cost > 0 && totals.dividendCoverageComplete ? `${(yieldOnCost * 100).toFixed(2)}%` : "待更新"}</strong></section>
    <div class="section-title page-section-title"><h2>我的标的</h2><small>${positions.length} 只 · ${state.settings.displayCurrency}</small></div>
    <section class="portfolio-list" aria-label="持仓列表">
      ${positions.length ? positions.map(renderAssetCard).join("") : '<section class="card empty"><div class="big">☕</div><strong>暂无持仓</strong><p>添加第一笔持仓，开始记录你的股息计划。</p><button class="btn primary" data-action="open-asset">添加第一笔持仓</button></section>'}
    </section>
  `;
}

function priceStatusText(asset) {
  const dated = shortDataDate(priceDateOf(asset));
  const amount = number(asset.currentPrice) > 0 ? money(number(asset.currentPrice), "USD") : "—";
  if (asset.priceSource === "手动" && hasUsableClose(asset)) return `手动价格 · ${dated} · ${amount}`;
  if (hasLatestValidPrice(asset)) return `收盘价 · ${dated} · ${amount}`;
  if (hasUsableClose(asset) && priceDateOf(asset) === latestSessionDate()) return `收盘价待核验 · ${dated} · ${amount}`;
  if (hasUsableClose(asset)) return `沿用上一交易日收盘价 · ${dated} · ${amount} · 更新 ${formatUpdatedAt(asset.priceUpdatedAt)}`;
  return `数据截至 ${priceDateOf(asset) || "—"}`;
}

function knownFinite(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatPriceChange(asset) {
  const percent = knownFinite(asset?.changePercent);
  if (percent === null) return "";
  const dollars = knownFinite(asset?.priceChange);
  const percentText = `${percent > 0 ? "+" : ""}${(percent * 100).toFixed(2)}%`;
  if (dollars === null) return percentText;
  return `${dollars > 0 ? "+" : ""}${dollars.toFixed(2)} (${percentText})`;
}

function renderDistributionHistory(asset) {
  const rows = (asset.remoteDividends || []).filter((row) => number(row.amount) > 0);
  if (!rows.length) return "";
  return `<details class="distribution-history"><summary>已公布派息 ${rows.length} 笔</summary><ul>${rows.slice(0, 24).map((row) => {
    const facts = [row.declarationDate ? `宣布 ${row.declarationDate}` : "", `除息 ${row.exDate || "—"}`, row.recordDate ? `登记 ${row.recordDate}` : "", row.paymentDate ? `支付 ${row.paymentDate}` : ""].filter(Boolean).join(" · ");
    return `<li><span>${escapeHtml(facts)}</span><strong>$${number(row.amount).toFixed(4)}</strong></li>`;
  }).join("")}</ul></details>`;
}

function renderPriceHistory(asset) {
  const rows = (Array.isArray(asset.priceHistory) ? asset.priceHistory : []).filter((row) => number(row.close) > 0 && row.date);
  if (rows.length < 2) return "";
  return `<details class="price-history"><summary>收盘价记录 ${rows.length} 日</summary><ul>${rows.slice(0, 20).map((row) => `<li><span>${escapeHtml(row.date)}</span><strong>${money(number(row.close), "USD")}</strong></li>`).join("")}</ul></details>`;
}

function dividendRateCaption(item) {
  const asset = item.asset;
  const hasRate = item.manualYield !== null || item.dividendYield > 0;
  const weekly = asset.frequency === "weekly" ? (asset.dividendCoverage === "estimate" ? " · 样本不足一年 · 估算" : " · 每周") : "";
  if (!hasRate) return `数据不足${weekly}`;
  if (item.manualYield !== null) return "手动股息率";
  if (!asset.dividendRateDate) return `数据不足${weekly}`;
  return `${dividendYieldTypeLabel(item)} · ${shortDataDate(asset.dividendRateDate)}${weekly}${asset.dividendRateStale ? " · 已过期，沿用上次" : ""}`;
}

function estimateCaveat(positions) {
  const names = positions
    .filter((item) => item.shares > 0 && item.asset.frequency === "weekly" && item.asset.dividendCoverage === "estimate")
    .map((item) => item.asset.ticker);
  return names.length ? `${names.join("、")} 派息样本不足一年，年预测按已有周派息估算，不是已公告金额` : "";
}

function renderAssetCard(item) {
  const asset = item.asset;
  const hasDividendRate = item.manualYield !== null || item.dividendYield > 0;
  const dividendRate = hasDividendRate ? `${(item.dividendYield * 100).toFixed(2)}%` : "—";
  const avgCost = item.shares > 0 ? item.cost / item.shares : 0;
  const pnlText = item.priceValid ? money(item.pnl, "USD") : "待更新";
  const expanded = expandedAssetIds.has(asset.id);
  const price = number(asset.currentPrice) > 0 ? money(number(asset.currentPrice), "USD") : "待更新";
  const changeText = formatPriceChange(asset);
  const fresh = hasLatestValidPrice(asset);
  const status = asset.priceSource === "手动" && fresh ? "手动" : fresh ? "正常" : "过期";
  const detailsId = `asset-details-${escapeHtml(asset.id)}`;
  return `
    <article class="card asset-card asset-card-compact ${expanded ? "is-expanded" : ""}" data-asset-card="${escapeHtml(asset.id)}">
      <button class="asset-toggle" type="button" data-action="toggle-asset" data-id="${escapeHtml(asset.id)}" aria-expanded="${expanded}" aria-controls="${detailsId}" aria-label="${expanded ? "收起" : "展开"} ${escapeHtml(asset.ticker)} 详情">
        <span class="asset-compact-head"><strong class="asset-symbol">${escapeHtml(asset.ticker)}</strong><span class="asset-shares">${item.shares.toFixed(4).replace(/\.0+$/, "")} 股</span><span class="asset-compact-yield"><small>股息率</small><strong>${dividendRate}</strong><span class="asset-chevron" aria-hidden="true">⌄</span></span></span>
        <span class="asset-close-row"><span>收盘 <strong>${price}</strong></span>${changeText ? `<span class="price-change ${number(asset.priceChange) > 0 ? "positive" : number(asset.priceChange) < 0 ? "negative" : ""}">${changeText}</span>` : ""}<span>${shortDataDate(priceDateOf(asset))}</span><span class="price-state ${fresh ? "fresh" : "stale"}"><i class="status-dot ${fresh ? "fresh" : "stale"}"></i>${status}</span></span>
        <span class="asset-stat-grid"><span><label>已收分红 · USD</label><strong>${money(item.receivedDividends, "USD")}</strong></span><span><label>均价 · USD</label><strong>${item.shares > 0 ? money(avgCost, "USD") : "—"}</strong></span><span><label>净收益 · USD</label><strong class="${item.priceValid ? (item.pnl >= 0 ? "positive" : "negative") : ""}">${pnlText}</strong></span></span>
      </button>
      <div class="asset-expanded" id="${detailsId}" ${expanded ? "" : "hidden"}>
        <p class="asset-name">${escapeHtml(asset.name)}</p>
        <p class="asset-detail-caption">${escapeHtml(priceStatusText(asset))}<br>${escapeHtml(dividendRateCaption(item))}</p>
        <div class="asset-detail-summary"><div><span>市值</span><strong>${item.priceValid && hasFreshFx() ? money(item.marketValue) : "待更新"}</strong></div><div><span>成本</span><strong>${money(item.cost)}</strong></div><div><span>税前收入</span><strong>${item.shares > 0 && !item.hasDividendEstimate ? "—" : money(item.annualGross)}</strong></div><div><span>税后收入</span><strong>${item.shares > 0 && !item.hasDividendEstimate ? "—" : money(item.annualForecast)}</strong></div><div><span>下次分红</span><strong>${item.nextDividend ? escapeHtml(item.nextDividend.paymentDate || item.nextDividend.exDate) : "暂无已宣布记录"}</strong></div></div>
        <div class="btn-row"><button class="btn" data-action="asset-detail" data-id="${escapeHtml(asset.id)}">编辑标的</button><button class="btn" data-action="refresh-asset" data-id="${escapeHtml(asset.id)}" ${refreshInProgress ? "disabled" : ""}>更新行情</button></div>
        ${renderDistributionHistory(asset)}
        ${renderPriceHistory(asset)}
      </div>
    </article>
  `;
}

function renderCalendar() {
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return date;
  });
  const events = state.transactions.filter((tx) => tx.date === selectedDate);

  return `
    <section class="calendar-month card">
      <div class="calendar-head">
        <div><div class="year">${year}</div><div class="month">${month + 1}月</div></div>
        <div class="calendar-actions"><button class="icon-btn" data-action="prev-month" aria-label="上个月">‹</button><button class="icon-btn" data-action="next-month" aria-label="下个月">›</button></div>
      </div>
      <section class="calendar-grid">
        ${["周日","周一","周二","周三","周四","周五","周六"].map((w) => `<div class="weekday">${w}</div>`).join("")}
        ${days.map((date) => renderDay(date, month)).join("")}
      </section>
      <div class="legend calendar-legend"><span class="l1">已收到</span><span class="l2">已宣布</span><span class="l3">预测</span></div>
    </section>
    <section class="calendar-events-panel card">
      <div class="calendar-events-head"><div><span class="eyebrow">所选日期事件</span><h2>${selectedDate}</h2></div><small>${events.length} 条记录</small></div>
      <div class="calendar-events-scroll">${events.length ? events.map(renderEvent).join("") : `<div class="empty calendar-empty">这一天没有交易或股息记录</div>`}</div>
    </section>
  `;
}

function renderDay(date, activeMonth) {
  const dateString = isoDate(date);
  const events = state.transactions.filter((tx) => tx.date === dateString).slice(0, 3);
  const isToday = dateString === isoDate(new Date());
  const selected = dateString === selectedDate;
  return `<button class="day ${date.getMonth() !== activeMonth ? "muted" : ""} ${isToday ? "today" : ""} ${selected ? "selected" : ""}" data-action="select-date" data-date="${dateString}">${date.getDate()}<span class="dots">${events.map((event) => `<i class="dot ${event.type === "dividend" ? event.status : event.type}"></i>`).join("")}</span></button>`;
}

function renderEvent(tx) {
  const asset = getAsset(tx.assetId);
  const due = tx.type === "dividend" && tx.status === "announced" && (tx.paymentDate || tx.date) <= todayKey();
  const title = tx.type === "buy" ? "买入" : tx.type === "sell" ? "卖出" : tx.status === "received" ? "股息到账" : due ? "待确认到账" : tx.status === "announced" ? "已宣布股息" : "预测股息";
  const amount = tx.type === "dividend" ? money(number(tx.netDividend), "USD") : `${number(tx.shares)} 股 × ${money(number(tx.price), "USD")}`;
  const detail = tx.type === "dividend" && tx.exDate
    ? `除息 ${tx.exDate}${tx.paymentDate ? ` · 计划到账 ${tx.paymentDate}` : ""}`
    : tx.note || "无备注";
  return `<div class="event-item"><div><h4>${escapeHtml(asset?.ticker || "未知标的")} · ${title}</h4><p>${escapeHtml(detail)}</p></div><div class="event-actions"><strong>${amount}</strong>${due ? `<button class="btn yellow compact" data-action="confirm-dividend" data-id="${tx.id}">确认</button>` : ""}${tx.type === "dividend" ? `<button class="btn compact" data-action="delete-transaction" data-id="${escapeHtml(tx.id)}">删除</button>` : ""}</div></div>`;
}

function renderSettings() {
  return `
    <section class="card settings-menu">
      <button class="settings-menu-row" data-action="open-display-settings"><span><b>显示货币</b><small>${state.settings.displayCurrency === "CNY" ? "人民币 CNY" : "美元 USD"}</small></span><em>›</em></button>
      <button class="settings-menu-row" data-action="open-theme-settings"><span><b>外观</b><small>${currentThemeLabel()}</small></span><em>›</em></button>
      <button class="settings-menu-row" data-action="open-goal-settings"><span><b>月收入目标</b><small>¥${new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }).format(state.settings.monthlyGoal)}/月</small></span><em>›</em></button>
      <button class="settings-menu-row" data-action="open-milestone-settings"><span><b>自由里程碑</b><small>5 个等级</small></span><em>›</em></button>
    </section>
    <section class="card settings-menu" aria-label="数据与备份">
      <button class="settings-menu-row" data-action="export-data"><span><b>导出备份</b>${backupReminderDue() ? "<small>已超过30天未导出，浏览器存储被清理会丢数据，建议现在导出一份存到文件App</small>" : `<small>上次导出 ${String(state.settings.lastBackupAt || "").slice(0, 10) || "—"}</small>`}</span><em>›</em></button>
      ${hasUpgradeBackup() ? `<button class="settings-menu-row" data-action="restore-upgrade-backup"><span><b>恢复升级前本机副本</b><small>只恢复这次升级前的本地账本</small></span><em>›</em></button>` : ""}
      <button class="settings-menu-row" data-action="import-data"><span><b>导入备份</b></span><em>›</em></button>
      ${(state.dividendReviews || []).length ? `<div class="settings-menu-row"><span><b>待人工确认股息 ${(state.dividendReviews || []).length} 笔</b><small>历史持仓、派息来源或已有记录待核实，未自动入账；明确后下次同步自动处理</small></span></div>` : ""}
      ${(state.deletedDividendTombstones || []).length ? `<button class="settings-menu-row" data-action="clear-dividend-tombstones"><span><b>已删除股息墓碑 ${(state.deletedDividendTombstones || []).length} 条</b><small>手动删除的自动股息不会被同步恢复；点此清除墓碑后可重新补录</small></span><em>›</em></button>` : ""}
      <button class="settings-menu-row danger-row" data-action="reset-data"><span><b>清空数据</b></span><em>›</em></button>
    </section>
    <input class="file-input" id="importFile" type="file" accept="application/json" />

  `;
}

function renderBottomNav() {
  const items = [
    ["home", "首页"],
    ["portfolio", "持仓"],
    ["calendar", "日历"],
    ["settings", "设置"],
  ];
  return `<div class="navigation-dock"><nav class="bottom-nav" aria-label="主导航">${items.map(([tab, label]) => `<button class="nav-btn ${currentTab === tab ? "active" : ""}" data-tab="${tab}" ${currentTab === tab ? 'aria-current="page"' : ""}><span class="nav-icon">${uiIcon(tab)}</span><span class="nav-label">${label}</span></button>`).join("")}</nav></div>`;
}

function renderModal() {
  if (modal.type === "transaction") return renderTransactionModal();
  if (modal.type === "asset") return renderAssetModal(modal.assetId);
  if (modal.type === "price") return renderPriceModal(modal.assetId);
  if (modal.type === "confirm-dividend") return renderConfirmDividendModal(modal.transactionId);
  if (modal.type === "dividend-inbox") return renderDividendInboxModal();
  if (modal.type === "display-settings") return renderDisplaySettingsModal();
  if (modal.type === "theme-settings") return renderThemeSettingsModal();
  if (modal.type === "goal-settings") return renderGoalSettingsModal();
  if (modal.type === "milestone-settings") return renderMilestoneSettingsModal();
  return "";
}

function renderDividendInboxModal() {
  const rows = getPendingDividendTransactions();
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal dividend-inbox" data-modal-panel role="dialog" aria-modal="true" aria-labelledby="dividendInboxTitle"><div class="modal-handle"></div><div class="modal-head"><h3 id="dividendInboxTitle">待确认股息</h3><button class="icon-btn" data-action="close-modal" aria-label="关闭待确认股息">×</button></div>
    ${rows.length ? `<p class="settings-hint">${rows.length} 笔已宣布股息等待确认</p>${renderPendingDividends(rows, { heading: false })}` : '<div class="empty inbox-empty"><span class="inbox-check" aria-hidden="true">✓</span><strong>暂无待确认股息</strong><p>已宣布的股息到预计到账日后会按预扣税自动入账，默认扣除 10%。</p></div>'}
  </div></div>`;
}

function renderTransactionModal() {
  const defaultAssetId = modal.assetId || state.assets[0]?.id || "";
  const asset = getAsset(defaultAssetId);
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal" data-modal-panel><div class="modal-handle"></div><div class="modal-head"><h3>新增记录</h3><button class="icon-btn" data-action="close-modal">×</button></div>
    <div class="type-picker">${[["buy","买入"],["sell","卖出"],["dividend","股息"]].map(([type,label]) => `<button class="${transactionType === type ? "active" : ""}" data-action="pick-type" data-type="${type}">${label}</button>`).join("")}</div>
    <form id="transactionForm" class="form-grid">
      <div class="form-row"><label>标的</label><select name="assetId" id="txAsset">${state.assets.map((item) => `<option value="${item.id}" ${item.id === defaultAssetId ? "selected" : ""}>${escapeHtml(item.ticker)} · ${escapeHtml(item.name)}</option>`).join("")}</select></div>
      <div class="form-row"><label>日期</label><input class="input" type="date" name="date" value="${isoDate(new Date())}" required /></div>
      ${transactionType === "dividend" ? renderDividendFields(asset) : renderTradeFields()}
      <div class="form-row"><label>备注</label><textarea name="note" placeholder="可不填"></textarea></div>
      <button class="btn primary full" type="submit">保存记录</button>
    </form>
  </div></div>`;
}

function renderTradeFields() {
  return `
    <div class="form-row"><label>股数</label><input class="input" type="number" name="shares" step="0.0001" min="0.0001" required /></div>
    <div class="form-row"><label>成交单价（USD）</label><input class="input" type="number" name="price" step="0.0001" min="0" required /></div>
    <div class="form-row"><label>手续费（USD）</label><input class="input" type="number" name="fees" step="0.01" min="0" value="0" /></div>
  `;
}

function renderDividendFields(asset) {
  const portfolio = calculatePortfolio().positions.find((item) => item.asset.id === asset?.id);
  const shares = portfolio?.shares || 0;
  return `
    <div class="form-row"><label>状态</label><select name="status"><option value="received">已收到</option><option value="announced">已宣布</option><option value="forecast">预测</option></select></div>
    <div class="form-row"><label>对应股数</label><input class="input" type="number" name="shareCount" step="0.0001" min="0" value="${shares || ""}" /></div>
    <div class="form-row"><label>每股税前股息（USD，可选）</label><input class="input" type="number" name="perShare" step="0.000001" min="0" /></div>
    <div class="form-row"><label>税前股息（USD）</label><input class="input" type="number" name="grossDividend" step="0.01" min="0" /></div>
    <div class="form-row"><label>预扣税与费用（USD）</label><input class="input" type="number" name="taxAndFees" step="0.01" min="0" value="0" /></div>
    <div class="form-row"><label>实际到账净股息（USD）</label><input class="input" type="number" name="netDividend" step="0.01" min="0" required /></div>
  `;
}

function renderAssetModal(assetId) {
  const asset = assetId ? getAsset(assetId) : null;
  const item = asset ? calculatePortfolio().positions.find((position) => position.asset.id === asset.id) : null;
  const next = item?.nextDividend;
  const detail = item ? `
    <section class="asset-detail-summary">
      <div><span>市值</span><strong>${item.priceValid && hasFreshFx() ? money(item.marketValue) : "待更新"}</strong></div>
      <div><span>成本</span><strong>${money(item.cost)}</strong></div>
      <div><span>浮动盈亏</span><strong class="${item.priceValid && hasFreshFx() ? (item.pnl >= 0 ? "positive" : "negative") : ""}">${item.priceValid && hasFreshFx() ? money(item.pnl) : "待更新"}</strong></div>
      <div><span>已收股息</span><strong>${money(item.receivedDividends)}</strong></div>
      <div><span>税前收入</span><strong>${item.shares > 0 && !item.hasDividendEstimate ? "—" : money(item.annualGross)}</strong></div>
      <div><span>税后收入</span><strong>${item.shares > 0 && !item.hasDividendEstimate ? "—" : money(item.annualForecast)}</strong></div>
      <div><span>下次分红</span><strong>${next ? escapeHtml(next.paymentDate || next.exDate) : "暂无已宣布记录"}</strong></div>
    </section>
    <div class="btn-row modal-quick-actions"><button class="btn" data-action="refresh-asset" data-id="${asset.id}" ${refreshInProgress ? "disabled" : ""}>更新行情</button><button class="btn" data-action="quick-price" data-id="${asset.id}">手动价格</button></div>` : "";
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal" data-modal-panel><div class="modal-handle"></div><div class="modal-head"><h3>${asset ? "编辑标的" : "添加标的"}</h3><button class="icon-btn" data-action="close-modal">×</button></div>
    ${detail}
    <form id="assetForm" class="form-grid">
      <input type="hidden" name="assetId" value="${asset?.id || ""}" />
      <div class="form-row"><label>股票代码</label><input class="input" name="ticker" maxlength="12" value="${escapeHtml(asset?.ticker || "")}" placeholder="例如 QNDX" required /></div>
      <div class="form-row"><label>名称</label><input class="input" name="name" value="${escapeHtml(asset?.name || "")}" required /></div>
      <div class="form-row"><label>手动股息率（%）</label><input class="input" name="manualDividendYieldPercent" type="number" step="0.01" min="0" value="${asset?.manualDividendYieldPercent ?? ""}" placeholder="留空自动更新" /></div>
      <div class="form-row"><label>股息预扣税率（%）</label><input class="input" name="dividendTaxPercent" type="number" step="0.01" min="0" max="100" value="${asset?.dividendTaxPercent ?? ""}" placeholder="留空默认 10%" /></div>
      <p class="settings-hint">税率仅用于预计收入；实际到账以确认金额为准。Distribution Rate 为历史分配年化口径，不保证收益。</p>
      <details class="advanced-settings">
        <summary>更多设置</summary>
        <div class="form-grid advanced-grid">
          <div class="form-row"><label>行情代码</label><input class="input" name="apiSymbol" maxlength="24" value="${escapeHtml(asset?.apiSymbol || asset?.ticker || "")}" /></div>
          <div class="form-row"><label>类型</label><select name="assetType"><option ${asset?.type === "ETF" ? "selected" : ""}>ETF</option><option ${asset?.type === "Stock" ? "selected" : ""}>Stock</option><option ${asset?.type === "ADR" ? "selected" : ""}>ADR</option><option ${asset?.type === "Other" ? "selected" : ""}>Other</option></select></div>
          <div class="form-row"><label>分红频率</label><select name="frequency"><option value="weekly" ${asset?.frequency === "weekly" ? "selected" : ""}>每周</option><option value="monthly" ${asset?.frequency === "monthly" ? "selected" : ""}>每月</option><option value="quarterly" ${asset?.frequency === "quarterly" ? "selected" : ""}>每季度</option><option value="semiannual" ${asset?.frequency === "semiannual" ? "selected" : ""}>每半年</option><option value="annual" ${asset?.frequency === "annual" ? "selected" : ""}>每年</option><option value="irregular" ${asset?.frequency === "irregular" ? "selected" : ""}>不固定</option></select></div>
          <div class="form-row"><label>组合定位</label><select name="role"><option ${asset?.role === "高现金流" ? "selected" : ""}>高现金流</option><option ${asset?.role === "股息增长" ? "selected" : ""}>股息增长</option><option ${asset?.role === "资产增长" ? "selected" : ""}>资产增长</option><option ${asset?.role === "自定义" ? "selected" : ""}>自定义</option></select></div>
          <div class="form-row"><label>备用价格（USD）</label><input class="input" name="currentPrice" type="number" step="0.0001" min="0" value="${asset?.currentPrice || 0}" /></div>
        </div>
      </details>
      <button class="btn primary full" type="submit">保存标的</button>
      ${asset ? `<button class="btn danger full" type="button" data-action="delete-asset" data-id="${asset.id}">删除标的</button>` : ""}
    </form>
  </div></div>`;
}

function renderDisplaySettingsModal() {
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal modal-compact" data-modal-panel><div class="modal-handle"></div><div class="modal-head"><h3>显示</h3><button class="icon-btn" data-action="close-modal">×</button></div>
    <form id="displaySettingsForm" class="form-grid"><div class="form-row"><label>显示货币</label><select name="displayCurrency"><option value="CNY" ${state.settings.displayCurrency === "CNY" ? "selected" : ""}>人民币 CNY</option><option value="USD" ${state.settings.displayCurrency === "USD" ? "selected" : ""}>美元 USD</option></select></div><div class="form-row"><label>备用汇率（USD/CNY）</label><input class="input" name="exchangeRate" type="number" step="0.0001" min="0.0001" value="${state.settings.exchangeRate}" /></div><button class="btn primary full" type="submit">保存</button></form>
  </div></div>`;
}

function renderThemeSettingsModal() {
  const selectedTheme = normalizeTheme(state.settings.theme);
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal modal-compact" data-modal-panel><div class="modal-handle"></div><div class="modal-head"><h3>外观</h3><button class="icon-btn" data-action="close-modal">×</button></div>
    <div class="form-grid"><div class="form-row"><label>选择外观模式</label><div class="type-picker theme-picker">${THEME_VALUES.map((theme) => `<button class="${selectedTheme === theme ? "active" : ""}" data-action="set-theme" data-theme="${theme}">${THEME_LABELS[theme]}</button>`).join("")}</div></div><p class="settings-hint">跟随系统会在设备外观变化时自动更新。</p></div>
  </div></div>`;
}

function renderGoalSettingsModal() {
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal modal-compact" data-modal-panel><div class="modal-handle"></div><div class="modal-head"><h3>月收入目标</h3><button class="icon-btn" data-action="close-modal">×</button></div>
    <form id="goalSettingsForm" class="form-grid"><div class="form-row"><label>目标金额（人民币/月）</label><input class="input" name="monthlyGoal" type="number" step="100" min="0" value="${state.settings.monthlyGoal}" required /></div><button class="btn primary full" type="submit">保存目标</button></form>
  </div></div>`;
}

function renderMilestoneSettingsModal() {
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal" data-modal-panel><div class="modal-handle"></div><div class="modal-head"><h3>自由里程碑</h3><button class="icon-btn" data-action="close-modal">×</button></div>
    <form id="milestoneSettingsForm" class="form-grid">${normalizeMilestones(state.settings.freedomMilestones).map((item, index) => `<div class="milestone-setting-row" data-milestone-index="${index}"><input class="input milestone-icon-input" data-milestone-field="icon" maxlength="8" value="${escapeHtml(item.icon)}" aria-label="里程碑图标" /><input class="input" data-milestone-field="name" maxlength="24" value="${escapeHtml(item.name)}" aria-label="里程碑名称" /><label><span>¥</span><input class="input" data-milestone-field="amountCny" type="number" min="1" step="1" value="${item.amountCny}" aria-label="里程碑金额" /></label></div>`).join("")}<p class="settings-hint">始终按人民币月均收入判断解锁。</p><button class="btn primary full" type="submit">保存里程碑</button></form>
  </div></div>`;
}

function renderPriceModal(assetId) {
  const asset = getAsset(assetId);
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal" data-modal-panel><div class="modal-handle"></div><div class="modal-head"><h3>更新 ${escapeHtml(asset?.ticker || "")} 价格</h3><button class="icon-btn" data-action="close-modal">×</button></div>
    <form id="priceForm" class="form-grid"><input type="hidden" name="assetId" value="${assetId}" /><div class="form-row"><label>当前价格（USD）</label><input class="input" type="number" name="currentPrice" step="0.0001" min="0" value="${asset?.currentPrice || ""}" autofocus required /></div><button class="btn primary full" type="submit">保存价格</button></form>
  </div></div>`;
}

function renderConfirmDividendModal(transactionId) {
  const tx = state.transactions.find((item) => item.id === transactionId);
  const asset = tx ? getAsset(tx.assetId) : null;
  if (!tx) return "";
  const done = Boolean(modal?.confirmationDone);
  const draft = done
    ? {
        taxPercent: dividendTaxPercentFor(asset),
        grossDividend: number(tx.grossDividend),
        taxAndFees: number(tx.taxAndFees),
        netDividend: number(tx.netDividend),
      }
    : confirmDividendDraftAmounts(tx, asset);
  const moneyOrBlank = (value) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? "" : Number(value).toFixed(2));
  const grossValue = moneyOrBlank(draft.grossDividend);
  const taxValue = moneyOrBlank(draft.taxAndFees);
  const netValue = moneyOrBlank(draft.netDividend);
  const summaryGross = draft.grossDividend === null || draft.grossDividend === undefined ? number(tx.grossDividend) : draft.grossDividend;
  const summaryNet = draft.netDividend === null || draft.netDividend === undefined ? number(tx.netDividend) : draft.netDividend;
  return `<div class="modal-backdrop" data-action="close-modal"><div class="modal ${done ? "receipt-confirmed" : ""}" data-modal-panel role="dialog" aria-modal="true" aria-labelledby="confirmDividendTitle"><div class="modal-handle"></div><div class="modal-head"><h3 id="confirmDividendTitle">确认 ${escapeHtml(asset?.ticker || "")} 股息到账</h3><button class="icon-btn" data-action="close-modal" aria-label="关闭到账确认">×</button></div>
    <section class="confirm-summary">
      <div><span>除息日</span><strong>${escapeHtml(tx.exDate || "—")}</strong></div>
      <div><span>计划到账</span><strong>${escapeHtml(tx.paymentDate || tx.date)}</strong></div>
      <div><span>每股股息</span><strong>$${number(tx.perShare).toFixed(6)}</strong></div>
      <div><span>对应股数</span><strong>${number(tx.shareCount).toFixed(4).replace(/\.0+$/, "")}</strong></div>
      <div><span>预计税前</span><strong>${money(number(summaryGross), "USD")}</strong></div>
      <div><span>预计净到账</span><strong>${money(number(summaryNet), "USD")}</strong></div>
    </section>
    <form id="confirmDividendForm" class="form-grid">
      <input type="hidden" name="transactionId" value="${tx.id}" />
      <input type="hidden" name="taxPercent" value="${draft.taxPercent}" />
      <div class="form-row"><label>实际到账日期</label><input class="input" type="date" name="actualDate" value="${tx.actualDate || todayKey()}" required /></div>
      <div class="form-row"><label>实际税前股息（USD）</label><input class="input" type="number" name="grossDividend" step="0.01" min="0" value="${grossValue}" required /></div>
      <div class="form-row"><label>预扣税与费用（USD）</label><input class="input" type="number" name="taxAndFees" step="0.01" min="0" value="${taxValue}" /></div>
      <div class="form-row"><label>实际净到账（USD）</label><input class="input" type="number" name="netDividend" step="0.01" min="0" value="${netValue}" required /></div>
      <div class="form-row"><label>备注</label><textarea name="note" placeholder="例如：IBKR 实际到账">${escapeHtml(tx.note || "")}</textarea></div>
      <button class="btn primary full ${done ? "receipt-success" : ""}" type="submit" ${done ? "disabled" : ""}>${done ? "✓ 已收到" : "确认已到账"}</button>
    </form>
  </div></div>`;
}

function bindEvents() {
  document.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => {
    if (currentTab === button.dataset.tab) return;
    currentTab = button.dataset.tab;
    selectedIncomeMonth = null;
    window.scrollTo(0, 0);
    render();
  }));

  const chart = document.querySelector(".chart-card");
  chart?.querySelector("[data-income-year]")?.addEventListener("change", (event) => {
    if (!selectIncomeYear(Number(event.target.value))) return;
    const scroll = window.scrollY;
    render();
    document.querySelector("[data-income-year]")?.focus({ preventScroll: true });
    window.scrollTo(0, scroll);
  });
  chart?.addEventListener("click", (event) => {
    const bar = event.target.closest("[data-chart-month]");
    selectedIncomeMonth = bar ? Number(bar.dataset.chartMonth) : null;
    updateIncomeChartSelection();
  });
  chart?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { selectedIncomeMonth = null; updateIncomeChartSelection(); }
  });

  document.querySelectorAll("[data-action]").forEach((element) => element.addEventListener("click", (event) => {
    const action = element.dataset.action;
    if (action === "close-modal" && element.classList.contains("modal-backdrop") && event.target !== element) return;
    handleAction(action, element, event).catch((error) => showToast(error.message || "操作失败，请重试"));
  }));

  const txForm = document.querySelector("#transactionForm");
  if (txForm) txForm.addEventListener("submit", submitTransaction);
  const assetForm = document.querySelector("#assetForm");
  if (assetForm) assetForm.addEventListener("submit", submitAsset);
  const priceForm = document.querySelector("#priceForm");
  if (priceForm) priceForm.addEventListener("submit", submitPrice);
  const confirmDividendForm = document.querySelector("#confirmDividendForm");
  if (confirmDividendForm) {
    confirmDividendForm.addEventListener("submit", submitConfirmDividend);
    confirmDividendForm.elements.grossDividend.addEventListener("input", () => syncConfirmDividendTaxFromGross(confirmDividendForm));
    confirmDividendForm.elements.taxAndFees.addEventListener("input", () => syncConfirmDividendNet(confirmDividendForm));
  }
  const displaySettingsForm = document.querySelector("#displaySettingsForm");
  if (displaySettingsForm) displaySettingsForm.addEventListener("submit", submitDisplaySettings);
  const goalSettingsForm = document.querySelector("#goalSettingsForm");
  if (goalSettingsForm) goalSettingsForm.addEventListener("submit", submitGoalSettings);
  const milestoneSettingsForm = document.querySelector("#milestoneSettingsForm");
  if (milestoneSettingsForm) milestoneSettingsForm.addEventListener("submit", submitMilestoneSettings);

  const txAsset = document.querySelector("#txAsset");
  if (txAsset && transactionType === "dividend") txAsset.addEventListener("change", () => {
    modal.assetId = txAsset.value;
    render();
  });

  const importFile = document.querySelector("#importFile");
  if (importFile) importFile.addEventListener("change", importData);
}

async function handleAction(action, element) {
  if (action === "toggle-currency") {
    state.settings.displayCurrency = state.settings.displayCurrency === "CNY" ? "USD" : "CNY";
    saveState(); render();
  }
  if (action === "open-add") { transactionType = "buy"; modal = { type: "transaction" }; render(); }
  if (action === "close-modal") { modal = modal?.type === "confirm-dividend" && modal.returnToInbox ? { type: "dividend-inbox" } : null; render(); }
  if (action === "open-dividend-inbox") { modal = { type: "dividend-inbox" }; render(); }
  if (action === "pick-type") { transactionType = element.dataset.type; render(); }
  if (action === "open-asset") { modal = { type: "asset" }; render(); }
  if (action === "toggle-asset") {
    const id = element.dataset.id;
    if (expandedAssetIds.has(id)) expandedAssetIds.delete(id); else expandedAssetIds.add(id);
    const scroll = window.scrollY;
    render();
    document.querySelector(`[data-action="toggle-asset"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    window.scrollTo(0, scroll);
  }
  if (action === "asset-detail") { modal = { type: "asset", assetId: element.dataset.id }; render(); }
  if (action === "quick-price") { modal = { type: "price", assetId: element.dataset.id }; render(); }
  if (action === "confirm-dividend") { modal = { type: "confirm-dividend", transactionId: element.dataset.id, returnToInbox: modal?.type === "dividend-inbox" }; render(); }
  if (action === "prev-month") { calendarCursor.setMonth(calendarCursor.getMonth() - 1); render(); }
  if (action === "next-month") { calendarCursor.setMonth(calendarCursor.getMonth() + 1); render(); }
  if (action === "select-date") { selectedDate = element.dataset.date; render(); }
  if (action === "open-display-settings") { modal = { type: "display-settings" }; render(); }
  if (action === "open-theme-settings") { modal = { type: "theme-settings" }; render(); }
  if (action === "set-theme") { setTheme(element.dataset.theme); modal = null; render(); }
  if (action === "open-goal-settings") { modal = { type: "goal-settings" }; render(); }
  if (action === "open-milestone-settings") { modal = { type: "milestone-settings" }; render(); }
  if (action === "save-settings") { saveSettings(); }
  if (action === "refresh-all") { captureSettingsForm(); await refreshAllData(); }
  if (action === "refresh-fx") { captureSettingsForm(); await refreshFxOnly(); }
  if (action === "refresh-asset") { await refreshSingleAsset(element.dataset.id); }
  if (action === "export-data") { exportData(); }
  if (action === "restore-upgrade-backup") {
    if (!confirm("恢复升级前保存在这台设备上的账本副本？当前未导出的修改会被这份副本替换。")) return;
    try {
      restoreUpgradeBackup();
      modal = null;
      showToast("已恢复升级前账本");
      render();
    } catch (error) {
      showToast(error.message);
    }
  }
  if (action === "import-data") { document.querySelector("#importFile")?.click(); }
  if (action === "reset-data") { resetData(); }
  if (action === "delete-asset") { deleteAsset(element.dataset.id); }
  if (action === "delete-transaction") {
    if (!confirm("删除这笔股息记录？自动生成的股息删除后不会被同步恢复。")) return;
    if (deleteTransaction(element.dataset.id)) { saveState(); showToast("股息记录已删除"); render(); }
  }
  if (action === "clear-dividend-tombstones") {
    if (!confirm("清除全部已删除股息墓碑？清除后下次同步可能重新补录这些股息。")) return;
    clearDividendTombstones(); saveState(); showToast("墓碑已清除"); render();
  }
}

function submitTransaction(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const tx = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    assetId: data.assetId,
    type: transactionType,
    date: data.date,
    note: data.note || "",
    manualEntry: true,
    isAutoGenerated: false,
  };
  if (["buy", "sell"].includes(transactionType)) {
    Object.assign(tx, { shares: number(data.shares), price: number(data.price), fees: number(data.fees) });
    if (transactionType === "sell") {
      const position = calculatePortfolio().positions.find((item) => item.asset.id === data.assetId);
      if (!position || number(data.shares) > position.shares + 1e-8) return showToast("卖出股数超过当前持仓");
    }
  } else {
    let gross = number(data.grossDividend);
    const perShare = number(data.perShare);
    const shareCount = number(data.shareCount);
    if (!gross && perShare && shareCount) gross = perShare * shareCount;
    Object.assign(tx, {
      status: data.status,
      shareCount,
      perShare,
      grossDividend: gross,
      taxAndFees: number(data.taxAndFees),
      netDividend: number(data.netDividend),
    });
  }
  state.transactions.push(tx);
  saveState();
  modal = null;
  showToast("记录已保存");
  render();
}

function submitConfirmDividend(event) {
  event.preventDefault();
  if (modal?.confirmationDone) return;
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const tx = state.transactions.find((item) => item.id === data.transactionId);
  if (!tx || tx.type !== "dividend") return showToast("找不到这笔股息记录");
  if (tx.status !== "announced") return showToast("这笔股息已经确认，请在日历查看");
  const before = structuredClone(tx);
  try {
    confirmDividendRecord(tx, data);
    saveState();
  } catch (error) {
    Object.keys(tx).forEach((key) => delete tx[key]);
    Object.assign(tx, before);
    showToast(error.message);
    return;
  }
  const doneModal = { ...modal, confirmationDone: true };
  modal = doneModal;
  showToast("股息到账已确认");
  render();
  setTimeout(() => {
    if (modal !== doneModal) return;
    modal = doneModal.returnToInbox ? { type: "dividend-inbox" } : null;
    render();
  }, 420);
}

function submitDisplaySettings(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  state.settings.displayCurrency = data.displayCurrency === "USD" ? "USD" : "CNY";
  state.settings.exchangeRate = Math.max(0.0001, number(data.exchangeRate, 7.2));
  saveState(); modal = null; showToast("显示设置已保存"); render();
}

function submitGoalSettings(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  state.settings.monthlyGoal = Math.max(0, number(data.monthlyGoal, 1000));
  saveState(); modal = null; showToast("月目标已保存"); render();
}

function submitMilestoneSettings(event) {
  event.preventDefault();
  const rows = [...event.currentTarget.querySelectorAll(".milestone-setting-row")];
  state.settings.freedomMilestones = normalizeMilestones(rows.map((row, index) => ({
    id: defaultMilestones[index]?.id,
    icon: row.querySelector('[data-milestone-field="icon"]')?.value,
    name: row.querySelector('[data-milestone-field="name"]')?.value,
    amountCny: row.querySelector('[data-milestone-field="amountCny"]')?.value,
  })));
  saveState(); modal = null; showToast("自由里程碑已保存"); render();
}

function submitAsset(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const ticker = String(data.ticker).trim().toUpperCase();
  const existing = state.assets.find((asset) => asset.ticker === ticker && asset.id !== data.assetId);
  if (existing) return showToast("这个代码已经存在");
  const payload = {
    ticker,
    apiSymbol: String(data.apiSymbol || ticker).trim().toUpperCase(),
    name: String(data.name).trim(),
    type: data.assetType,
    frequency: data.frequency,
    role: data.role,
    dividendTaxPercent: String(data.dividendTaxPercent ?? "").trim() === "" ? null : Math.min(100, Math.max(0, number(data.dividendTaxPercent))),
    manualDividendYieldPercent: String(data.manualDividendYieldPercent ?? "").trim() === "" ? null : Math.max(0, number(data.manualDividendYieldPercent)),
    currentPrice: number(data.currentPrice),
  };
  if (data.assetId) {
    const asset = getAsset(data.assetId);
    const priceChanged = number(asset?.currentPrice) !== number(data.currentPrice);
    Object.assign(asset, payload);
    if (priceChanged) applyManualPrice(asset, data.currentPrice);
  } else {
    const asset = { id: crypto.randomUUID(), ...payload };
    if (number(data.currentPrice) > 0) applyManualPrice(asset, data.currentPrice);
    state.assets.push(asset);
  }
  saveState(); modal = null; showToast("标的已保存"); render();
}

function submitPrice(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const asset = getAsset(data.assetId);
  if (asset) applyManualPrice(asset, data.currentPrice);
  saveState(); modal = null; showToast("价格已更新"); render();
}

function captureSettingsForm() {
  const displayCurrency = document.querySelector("#displayCurrency");
  const exchangeRate = document.querySelector("#exchangeRate");
  const monthlyGoal = document.querySelector("#monthlyGoal");
  if (displayCurrency) state.settings.displayCurrency = displayCurrency.value;
  if (exchangeRate) state.settings.exchangeRate = number(exchangeRate.value, 7.2);
  if (monthlyGoal) state.settings.monthlyGoal = number(monthlyGoal.value, 1000);
  const milestoneRows = [...document.querySelectorAll(".milestone-setting-row")];
  if (milestoneRows.length) {
    state.settings.freedomMilestones = normalizeMilestones(milestoneRows.map((row, index) => ({
      id: defaultMilestones[index]?.id,
      icon: row.querySelector('[data-milestone-field="icon"]')?.value,
      name: row.querySelector('[data-milestone-field="name"]')?.value,
      amountCny: row.querySelector('[data-milestone-field="amountCny"]')?.value,
    })));
  }
  saveState();
}

function saveSettings() {
  try { captureSettingsForm(); } catch (error) { showToast(error.message); return; }
  showToast("设置已保存");
  render();
}

async function updateFxData() {
  const result = await fetchUsdCnyRate();
  state.settings.exchangeRate = result.rate;
  state.settings.exchangeRateDate = result.date;
  state.settings.exchangeRateUpdatedAt = result.fetchedAt || new Date().toISOString();
  state.settings.exchangeRateSource = result.source;
  return result;
}

function resourceDue(asset, resource) {
  const maxAge = resource === "price" ? MARKET_REFRESH_MS : DIVIDEND_REFRESH_MS;
  return isStale(asset[`${resource}UpdatedAt`], maxAge) && isStale(asset[`${resource}AttemptAt`], RETRY_MS);
}

function automaticResourceDue(asset, resource) {
  // Snapshot reads are free. While the stored close is not the latest
  // completed session, ignore the 18/24 hour budget and let the 60 second
  // poll re-read market.json. Direct key mode keeps the budget gate.
  if (isSnapshotMode() && !hasLatestValidPrice(asset)) return true;
  return resourceDue(asset, resource);
}

async function updateAssetMarketData(asset, options = {}) {
  const apiKey = String(state.settings.alphaVantageApiKey || "").trim();
  configureMarketEndpoint(getMarketEndpoint());
  if (!apiKey && !getMarketEndpoint()) throw new Error("备用直连模式需要个人 API Key；也可切回默认 Actions 快照");
  const updatePrice = options.snapshotChanged || !options.automatic || automaticResourceDue(asset, "price");
  const updateDividend = options.snapshotChanged || !options.automatic || automaticResourceDue(asset, "dividend");
  if (!updatePrice && !updateDividend) return { skipped: true };
  const symbol = asset.apiSymbol || asset.ticker;
  let quoteOk = false;
  let dividendOk = false;
  let dividendSync = { created: 0, updated: 0 };
  let lastError = null;
  const cannotRetry = (error) => /额度|预算|429|API Key/.test(error.message);

  if (updatePrice) {
    asset.priceAttemptAt = new Date().toISOString();
    try {
      consumeApiRequest();
      const quote = await fetchAlphaQuote(symbol, apiKey);
      if (getAsset(asset.id) !== asset) return { skipped: true };
      const quoteDate = quote.priceDate || quote.tradingDay;
      // A lagging CDN must never overwrite a newer verified close on the phone.
      if (priceDateOf(asset) > quoteDate && hasUsableClose(asset)) throw new Error("快照较旧，保留已验证收盘价");
      Object.assign(asset, { currentPrice: quote.price, priceTradingDay: quote.tradingDay, priceDate: quote.priceDate || quote.tradingDay,
        priceUpdatedAt: quote.fetchedAt || new Date().toISOString(), priceSource: quote.source,
        priceChange: knownFinite(quote.change),
        changePercent: knownFinite(quote.changePercent),
        priceHistory: Array.isArray(quote.history) ? quote.history : (asset.priceHistory || []),
        priceSnapshotStatus: quote.snapshotStatus || (quote.refreshWarning ? "stale" : "valid"),
        priceLastError: quote.refreshWarning || null });
      quoteOk = hasLatestValidPrice(asset);
      if (!quoteOk) asset.priceLastError = quote.refreshWarning || (hasUsableClose(asset) ? "沿用上一交易日收盘价" : `数据截至 ${quote.priceDate || quote.tradingDay || "—"}`);
    } catch (error) {
      lastError = error;
      asset.priceLastError = error.message;
    }
  }

  if (updateDividend && !(lastError && cannotRetry(lastError))) {
    asset.dividendAttemptAt = new Date().toISOString();
    const sources = [fetchAlphaDividends, fetchAlphaMonthlyAdjustedDividends, fetchAlphaOverviewDividend];
    for (let index = 0; index < sources.length; index += 1) {
      await wait(350);
      try {
        consumeApiRequest();
        const result = await sources[index](symbol, apiKey);
        if (getAsset(asset.id) !== asset) return { skipped: true };
        if (index < 2 && !result.dividends.length) throw new Error("接口没有返回有效股息记录");
        if (index === 0) {
          asset.remoteDividends = mergeSnapshotDividendHistory(asset.remoteDividends, result.dividends);
          asset.snapshotAnnualDividendPerShare = 0;
          asset.snapshotDividendYield = 0;
          asset.dividendNoData = false;
          dividendSync = syncDeclaredDividendTransactions(asset);
        } else if (index === 1) {
          asset.remoteDividends = mergeDividendRows(asset.remoteDividends, result.dividends);
        } else {
          asset.snapshotAnnualDividendPerShare = result.annualDividendPerShare;
          asset.snapshotDividendYield = result.dividendYield;
          asset.dividendNoData = false;
        }
        asset.dividendUpdatedAt = result.fetchedAt || new Date().toISOString();
        asset.dividendSource = result.source;
        asset.dividendDataQuality = result.quality || ["exact", "monthly", "snapshot"][index];
        asset.dividendLastError = result.refreshWarning || (index ? "精确日期暂不可用，已使用估算数据" : null);
        dividendOk = true;
        break;
      } catch (error) {
        asset.dividendLastError = error.message;
        lastError ||= error;
        if (cannotRetry(error)) break;
      }
    }
  }
  // Rate metadata is separate from distribution history. NEOS is an official
  // Distribution Rate; ordinary ETFs use the verified trailing distributions.
  try {
    const rate = await fetchAlphaOverviewDividend(symbol, apiKey);
    asset.dividendRate = rate.dividendYield;
    asset.dividendRateDate = rate.dataDate || null;
    asset.dividendRateKind = rate.quality || null;
    asset.dividendRateYieldType = rate.yieldType || rate.quality || null;
    asset.dividendRateStale = Boolean(rate.stale);
    asset.dividendCoverage = rate.coverage || "complete";
    asset.dividendSource = rate.source || asset.dividendSource;
  } catch {
    // A failed refresh must not turn the last verified dividend-rate record
    // into "insufficient". Preserve it and make its freshness explicit.
    if (Number.isFinite(Number(asset.dividendRate)) && Number(asset.dividendRate) > 0) {
      asset.dividendRateStale = true;
    } else {
      asset.dividendRate = null;
      asset.dividendCoverage = "insufficient";
      asset.dividendRateStale = false;
    }
  }
  // A missing source is insufficient data, not a verified 0% long-term yield.
  if (!dividendOk && !asset.remoteDividends?.length && !asset.snapshotAnnualDividendPerShare && !asset.snapshotDividendYield && !getManualDividendYield(asset)) {
    asset.dividendNoData = false;
    asset.dividendDataQuality = "none";
    asset.dividendSource = "股息数据不足";
  }
  if (!quoteOk && !dividendOk) throw lastError || new Error(`${symbol} 更新失败`);
  return { quoteOk, dividendOk, dividendSync, partialError: lastError };
}

async function refreshFxOnly(options = {}) {
  if (refreshInProgress) return;
  refreshInProgress = true;
  renderAfterSync();
  try {
    await updateFxData();
    saveState();
    if (!options.automatic) showToast("汇率已动态更新");
  } catch (error) {
    if (!options.automatic) showToast(`汇率更新失败：${error.message}`);
  } finally {
    refreshInProgress = false;
    saveState();
    renderAfterSync();
  }
}

async function refreshSingleAsset(assetId) {
  if (refreshInProgress) return;
  const asset = getAsset(assetId);
  if (!asset) return;
  refreshInProgress = true;
  renderAfterSync();
  try {
    const result = await updateAssetMarketData(asset);
    state.settings.lastMarketRefreshAt = new Date().toISOString();
    const createdText = result.dividendSync?.created ? `，新增 ${result.dividendSync.created} 笔股息` : "";
    state.settings.lastMarketRefreshMessage = `${asset.ticker} ${result.quoteOk && result.dividendOk ? "价格与股息已更新" : "部分数据已更新"}${createdText}`;
    saveState();
    showToast(state.settings.lastMarketRefreshMessage);
  } catch (error) {
    state.settings.lastMarketRefreshMessage = `${asset.ticker} 更新失败：${error.message}`;
    saveState();
    showToast(state.settings.lastMarketRefreshMessage);
  } finally {
    refreshInProgress = false;
    renderAfterSync();
  }
}

async function refreshAllData(options = {}) {
  if (refreshInProgress) return;
  refreshInProgress = true;
  renderAfterSync();
  const errors = [];
  let marketSuccess = 0;
  let createdDividendCount = 0;
  try {
    try {
      if (!options.automatic || isStale(state.settings.exchangeRateUpdatedAt, FX_REFRESH_MS)) await updateFxData();
    } catch (error) {
      errors.push(`汇率：${error.message}`);
    }

    const apiKey = String(state.settings.alphaVantageApiKey || "").trim();
    if (!apiKey && !getMarketEndpoint()) {
      errors.push("行情：尚未填写 Alpha Vantage API Key");
    } else {
      for (const asset of [...state.assets]) {
        if (!getAsset(asset.id)) continue;
        try {
          const result = await updateAssetMarketData(asset, options);
          if (result.skipped) continue;
          if (result.quoteOk) marketSuccess += 1;
          if (!result.quoteOk && !result.partialError) errors.push(`${asset.ticker}：收盘价未更新，保留原始日期`);
          createdDividendCount += number(result.dividendSync?.created);
          if (result.partialError) errors.push(`${asset.ticker}：${result.partialError.message}`);
        } catch (error) {
          errors.push(`${asset.ticker}：${error.message}`);
        }
        saveState();
        await wait(350);
      }
    }

    if (marketSuccess > 0) state.settings.lastMarketRefreshAt = new Date().toISOString();
    state.settings.lastMarketRefreshMessage = marketSuccess > 0
      ? `${marketSuccess}/${state.assets.length} 只收盘价有效${createdDividendCount ? `，新增 ${createdDividendCount} 笔股息` : ""}${errors.length ? "，部分失败" : ""}`
      : `0/${state.assets.length} 只收盘价更新成功，${errors[0] || "保留已有行情及原始日期"}`;
    saveState();
    if (!options.automatic) showToast(errors.length ? state.settings.lastMarketRefreshMessage : "汇率、价格和股息已更新");
  } finally {
    refreshInProgress = false;
    saveState();
    renderAfterSync();
  }
}

async function maybeAutoRefresh() {
  if (storageReadError || !state.settings.autoRefresh || !navigator.onLine || document.visibilityState === "hidden" || refreshInProgress || autoCheckInProgress || modal || currentTab === "settings") return;
  if (Date.now() - lastAutoCheck < SNAPSHOT_POLL_MS) return;
  lastAutoCheck = Date.now();
  autoCheckInProgress = true;
  const fxStale = !hasFreshFx();
  const marketStale = state.assets.some((asset) => !hasLatestValidPrice(asset) || resourceDue(asset, "price") || resourceDue(asset, "dividend"));
  try {
    let snapshotChanged = false;
    let snapshotVersion = lastSnapshotVersion;
    if (isSnapshotMode()) {
      configureMarketEndpoint(getMarketEndpoint());
      snapshotVersion = await refreshSnapshot();
      snapshotChanged = snapshotVersion !== lastSnapshotVersion;
    }
    if ((snapshotChanged || marketStale) && (state.settings.alphaVantageApiKey || getMarketEndpoint())) {
      await refreshAllData({ automatic: true, snapshotChanged });
      lastSnapshotVersion = snapshotVersion;
    }
    else if (fxStale) await refreshFxOnly({ automatic: true });
  } catch { showToast("自动更新未完成，原有数据仍保留"); }
  finally {
    autoCheckInProgress = false;
    if (autoRefreshRequested) {
      autoRefreshRequested = false;
      lastAutoCheck = 0;
      setTimeout(() => maybeAutoRefresh(), 0);
    }
  }
}

function restoreUpgradeBackup() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(UPGRADE_BACKUP_KEY) || ""); }
  catch { throw new Error("升级前副本无法读取，未改动当前账本"); }
  if (!saved || typeof saved.raw !== "string") throw new Error("没有可恢复的升级前副本");
  const imported = JSON.parse(saved.raw);
  if (!imported || imported.version !== 1 || !Array.isArray(imported.assets) || !Array.isArray(imported.transactions)) throw new Error("升级前副本格式无效，未改动当前账本");
  localStorage.setItem(STORAGE_KEY, saved.raw);
  state = loadState();
  saveState();
  applyTheme();
}


// ---- Backup envelope -------------------------------------------------------
// Exports are wrapped with format/version/time/checksum so a truncated or
// edited file is rejected on import instead of silently replacing the
// ledger. Legacy bare-state exports (version 1) are still accepted.
function backupChecksum(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function buildBackupEnvelope(payload, exportedAt = new Date().toISOString()) {
  const body = JSON.stringify(payload);
  return {
    backupFormat: "tangping-dividend-backup",
    backupVersion: 2,
    exportedAt,
    appVersion: APP_VERSION,
    checksum: backupChecksum(body),
    payload,
  };
}

function summarizeBackupState(payload) {
  const transactions = Array.isArray(payload?.transactions) ? payload.transactions : [];
  return {
    assets: Array.isArray(payload?.assets) ? payload.assets.length : 0,
    transactions: transactions.length,
    dividends: transactions.filter((tx) => tx.type === "dividend").length,
    receivedDividends: transactions.filter((tx) => tx.type === "dividend" && tx.status === "received").length,
    tombstones: Array.isArray(payload?.deletedDividendTombstones) ? payload.deletedDividendTombstones.length : 0,
    dividendReviews: Array.isArray(payload?.dividendReviews) ? payload.dividendReviews.length : 0,
  };
}

function parseBackupText(text) {
  const parsed = JSON.parse(text);
  if (parsed?.backupFormat === "tangping-dividend-backup") {
    if (parsed.backupVersion !== 2 || !parsed.payload) throw new Error("备份版本不支持，未覆盖现有数据");
    if (backupChecksum(JSON.stringify(parsed.payload)) !== parsed.checksum) throw new Error("备份校验失败，文件可能损坏，未覆盖现有数据");
    const payload = parsed.payload;
    if (payload.version !== 1 || !Array.isArray(payload.assets) || !Array.isArray(payload.transactions)) throw new Error("备份内容格式无效，未覆盖现有数据");
    return { payload, exportedAt: parsed.exportedAt || null, summary: summarizeBackupState(payload) };
  }
  if (parsed?.version === 1 && Array.isArray(parsed.assets) && Array.isArray(parsed.transactions)) {
    return { payload: parsed, exportedAt: null, summary: summarizeBackupState(parsed) };
  }
  throw new Error("文件格式不正确，未覆盖现有数据");
}

// Rotating on-device copies (newest first). These do not survive iOS
// clearing site storage; they protect against bad imports/deletes, while
// the exported file is the real off-device backup.
function rotateLocalBackup(reason) {
  try {
    const slots = JSON.parse(localStorage.getItem(LOCAL_BACKUP_SLOTS_KEY) || "[]");
    const list = Array.isArray(slots) ? slots : [];
    list.unshift({ createdAt: new Date().toISOString(), reason, raw: localStorage.getItem(STORAGE_KEY) });
    localStorage.setItem(LOCAL_BACKUP_SLOTS_KEY, JSON.stringify(list.slice(0, LOCAL_BACKUP_SLOT_LIMIT)));
    return true;
  } catch { return false; }
}

function backupReminderDue(now = new Date()) {
  if (!state.transactions.length) return false;
  const last = Date.parse(state.settings.lastBackupAt || "");
  if (!Number.isFinite(last)) return true;
  return now.getTime() - last > BACKUP_REMINDER_DAYS * 24 * 60 * 60 * 1000;
}

function exportData() {
  if (!storageReadError) { state.settings.lastBackupAt = new Date().toISOString(); saveState(); rotateLocalBackup("export"); }
  const blob = new Blob([storageReadError ? localStorage.getItem(STORAGE_KEY) : JSON.stringify(buildBackupEnvelope(state), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `躺平股息备份-${isoDate(new Date())}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("备份已导出");
}

async function importData(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const { payload: imported, exportedAt, summary } = parseBackupText(await file.text());
    const preview = `导入备份预览：标的 ${summary.assets} 个，记录 ${summary.transactions} 笔（股息 ${summary.dividends} 笔，其中已确认到账 ${summary.receivedDividends} 笔），删除墓碑 ${summary.tombstones} 条，待确认股息 ${summary.dividendReviews} 笔${exportedAt ? `，导出于 ${exportedAt.slice(0, 10)}` : "，旧格式备份"}。\n导入将覆盖当前账本，当前数据会先自动备份。确定导入吗？`;
    if (!confirm(preview)) return;
    rotateLocalBackup("before-import");
    const currentBackup = new Blob([JSON.stringify(buildBackupEnvelope(state), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(currentBackup);
    const link = document.createElement("a");
    link.href = url;
    link.download = `导入前自动备份-${isoDate(new Date())}.json`;
    link.click();
    URL.revokeObjectURL(url);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(imported));
    state = loadState();
    saveState();
    applyTheme();
    showToast("导入成功");
    render();
  } catch (error) {
    showToast(error?.message || "文件格式不正确，未覆盖现有数据");
  } finally {
    event.target.value = "";
  }
}

function resetData() {
  if (!confirm("确定清空全部交易和设置？此操作不可撤销。")) return;
  rotateLocalBackup("before-reset");
  state = structuredClone(defaultState);
  saveState();
  applyTheme();
  showToast("已恢复初始状态");
  render();
}

function deleteAsset(assetId) {
  const asset = getAsset(assetId);
  if (!asset) return showToast("找不到这个标的");
  const related = state.transactions.filter((tx) => tx.assetId === assetId);
  const counts = related.reduce((result, tx) => {
    if (tx.type === "buy") result.buy += 1;
    if (tx.type === "sell") result.sell += 1;
    if (tx.type === "dividend") result.dividend += 1;
    return result;
  }, { buy: 0, sell: 0, dividend: 0 });
  const message = related.length
    ? `${asset.ticker} 关联买入 ${counts.buy} 笔、卖出 ${counts.sell} 笔、股息 ${counts.dividend} 笔。\n\n继续将删除标的及全部 ${related.length} 笔相关记录。此操作会先自动备份，确定继续吗？`
    : `确定删除 ${asset.ticker} 吗？此操作会先自动备份。`;
  if (!confirm(message)) return;
  try {
    localStorage.setItem(DELETE_BACKUP_KEY, JSON.stringify({
      createdAt: new Date().toISOString(),
      deletedAssetId: assetId,
      state,
    }));
  } catch {
    return showToast("自动备份失败，已取消删除");
  }
  // Tombstone auto-booked dividends so re-adding the ticker later does
  // not resurrect records the user deleted with the asset.
  for (const tx of related) {
    if (tx.type === "dividend" && tx.sourceDividendKey) addDividendTombstone(tx.sourceDividendKey, tx);
  }
  state.assets = state.assets.filter((asset) => asset.id !== assetId);
  state.transactions = state.transactions.filter((tx) => tx.assetId !== assetId);
  state.dividendReviews = (state.dividendReviews || []).filter((item) => item.assetId !== assetId);
  saveState();
  modal = null;
  showToast(related.length ? `标的及 ${related.length} 笔相关记录已删除` : "标的已删除");
  render();
}

function showToast(message) {
  document.querySelector(".toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.remove(), 2300);
}

if ("serviceWorker" in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshingForUpdate = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    const refreshKey = `tangping-dividend.reloaded-${APP_VERSION}`;
    if (!hadController || refreshingForUpdate || sessionStorage.getItem(refreshKey)) return;
    if (modal || currentTab === "settings") { showToast("新版已就绪，完成编辑后重新打开即可更新"); return; }
    refreshingForUpdate = true;
    sessionStorage.setItem(refreshKey, "1");
    window.location.reload();
  });
  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register(`./sw.js?v=${APP_VERSION}`, { type: "module", updateViaCache: "none" });
      await registration.update();
    } catch {
      try {
        const registration = await navigator.serviceWorker.register(`./sw.js?v=${APP_VERSION}`, { type: "module" });
        await registration.update();
      } catch {
        // 离线启动时继续使用已缓存版本。
      }
    }
  });
}

initializeTheme();
if (!storageReadError) {
  const bookedDueDividends = autoBookDueDividends();
  if (stateNeedsMigration || bookedDueDividends) saveState();
}
render();
if (storageReadError) showToast("原有数据无法读取，已保护原始内容；请在设置导出备份");
setTimeout(() => maybeAutoRefresh(), 350);
function requestAutoRefresh() {
  refreshIncomeChartYear();
  refreshMarketSession();
  lastAutoCheck = 0;
  if (autoCheckInProgress) { autoRefreshRequested = true; return; }
  maybeAutoRefresh();
}
window.addEventListener("online", requestAutoRefresh);
window.addEventListener("offline", refreshMarketSession);
window.addEventListener("pageshow", requestAutoRefresh);
window.addEventListener("focus", requestAutoRefresh);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") requestAutoRefresh();
});
window.addEventListener("resize", () => updateIncomeChartSelection({ animate: false }));
setInterval(() => {
  refreshIncomeChartYear();
  refreshMarketSession();
  maybeAutoRefresh();
}, SNAPSHOT_POLL_MS);
