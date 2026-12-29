// Bitvest Plus background script: shows desktop alerts for the content
// scripts, drops duplicates when several bitvest tabs report the same event,
// brings the right tab forward when an alert is clicked, flashes the
// window's taskbar button, shows the unread PM count and an update dot on the
// toolbar button, and fetches coin prices for Convert Comparison.
//
// Runs as a service worker in Chrome and an event page in Firefox, so it can
// be unloaded at any time: anything that must survive lives in storage.session.
"use strict";

const ext = globalThis.browser ?? globalThis.chrome;

const SEEN_TTL_MS = 10 * 60 * 1000; // remember event keys this long
const IS_FIREFOX = typeof ext.runtime.getBrowserInfo === "function";

// Returns true if `key` was already alerted recently; records it if not.
// Calls are queued so two tabs reporting the same event at the same moment
// can't both read the list before either has written it.
let seenQueue = Promise.resolve();
function alreadySeen(key) {
  const run = async () => {
    const now = Date.now();
    const { seen = {} } = await ext.storage.session.get("seen");
    for (const [k, t] of Object.entries(seen)) if (now - t > SEEN_TTL_MS) delete seen[k];
    const dup = key in seen;
    if (!dup) seen[key] = now;
    await ext.storage.session.set({ seen });
    return dup;
  };
  const result = seenQueue.then(run);
  seenQueue = result.catch(() => {});
  return result;
}

// Recent alerts: the last ALERT_LOG_MAX alerts shown, for the Plus panel's
// list, so a sound or popup can always be traced to its reason.
const ALERT_LOG_MAX = 20;
let logQueue = Promise.resolve();
function logAlert(entry) {
  logQueue = logQueue
    .then(async () => {
      const { alertLog = [] } = await ext.storage.local.get("alertLog");
      alertLog.unshift(entry);
      await ext.storage.local.set({ alertLog: alertLog.slice(0, ALERT_LOG_MAX) });
    })
    .catch(() => {});
  return logQueue;
}

// ---------------------------------------------------------- session tracker
// One session for all tabs, kept in extension storage ("session"), changed
// only here, one change at a time, so tabs reporting the same bets can't
// count them twice: a bet counts once its id is above the newest id already
// counted for its game ("max"). "latest" is the newest id reported per game,
// running or not; Start and Reset raise "max" to it (and to what the page
// shows), so bets from before never count, wherever Start was pressed.
const emptySession = () => ({ running: false, elapsed: 0, runStart: 0, max: {}, latest: {}, coins: {} });
let sessionQueue = Promise.resolve();
function changeSession(change) {
  const run = async () => {
    const { session = emptySession() } = await ext.storage.local.get("session");
    change(session, Date.now());
    await ext.storage.local.set({ session });
    return session;
  };
  const result = sessionQueue.then(run);
  sessionQueue = result.catch(() => {});
  return result;
}
const raiseMax = (s, baseline = {}) => {
  for (const [game, id] of Object.entries(baseline)) s.max[game] = Math.max(s.max[game] || 0, Number(id) || 0);
};
function sessionOp(msg) {
  return changeSession((s, now) => {
    s.latest ??= {};
    if (msg.op === "start" && !s.running) {
      s.running = true;
      s.runStart = now;
      s.id ||= now; // tells this session from the one after Reset
      raiseMax(s, s.latest);
      raiseMax(s, msg.baseline);
    } else if (msg.op === "stop" && s.running) {
      s.elapsed += now - s.runStart;
      s.running = false;
    } else if (msg.op === "reset") {
      Object.assign(s, { elapsed: 0, runStart: now, max: {}, coins: {}, id: now });
      raiseMax(s, s.latest);
      raiseMax(s, msg.baseline);
    } else if (msg.op === "bets") {
      for (const b of msg.bets || []) {
        const id = Number(b.id);
        if (!Number.isFinite(id)) continue;
        s.latest[b.game] = Math.max(s.latest[b.game] || 0, id);
        if (!s.running || id <= (s.max[b.game] || 0)) continue;
        s.max[b.game] = id;
        const coin = (s.coins[b.coin] ??= { bets: 0, wagered: 0, profit: 0, games: {} });
        const game = (coin.games[b.game] ??= { bets: 0, wagered: 0, profit: 0 });
        for (const t of [coin, game]) {
          t.bets += 1;
          t.wagered += b.bet;
          t.profit += b.payout - b.bet;
        }
      }
    }
  });
}

// Brings your Bitvest tab forward, or opens one.
async function openBitvest() {
  const { dashTab } = await ext.storage.session.get("dashTab");
  if (dashTab) {
    try {
      await ext.tabs.update(dashTab.tabId, { active: true });
      await ext.windows.update(dashTab.windowId, { focused: true });
      return;
    } catch {} // it was closed
  }
  await ext.tabs.create({ url: "https://bitvest.io/" });
}
// A closed tab's number is never used again, but forget it all the same.
ext.tabs.onRemoved.addListener(async (tabId) => {
  const { dashTab } = await ext.storage.session.get("dashTab");
  if (dashTab?.tabId === tabId) await ext.storage.session.remove("dashTab");
});

// ----------------------------------------------------------- quest ledger
// { sets: [{ user, start, reward, chain, quests: [{ name, goal, done, paid }],
// bets }] }, oldest first, changed only here, one change at a time. The same
// five quests with the same goals within a day are the same set, whatever a
// slow timer says about when it started.
const LEDGER_MAX = 800;
let ledgerQueue = Promise.resolve();
function ledgerOp(msg) {
  const sameSet = (a, b) =>
    a.user === b.user && Math.abs(a.start - b.start) < 24 * 60 * 60 * 1000 && a.quests.every((q, i) => q.name === b.quests[i]?.name && q.goal === b.quests[i]?.goal);
  const run = async () => {
    const { questLedger } = await ext.storage.local.get("questLedger");
    let sets = questLedger?.sets || [];
    if (msg.op === "clear") sets = sets.filter((s) => s.user !== msg.user);
    else if (msg.op === "set") {
      let s = sets.findLast((x) => sameSet(x, msg.set));
      if (!s) {
        s = { ...msg.set, quests: msg.set.quests.map((q) => ({ name: q.name, goal: q.goal, done: false })) };
        sets.push(s);
      }
      s.reward = msg.set.reward;
      s.chain = msg.set.chain;
      s.quests.forEach((q, i) => {
        if (msg.set.quests[i].done && !q.done) Object.assign(q, { done: true, paid: msg.set.reward }); // what it paid when it was done
      });
    } else if (msg.op === "bets") {
      const s = sets.findLast((x) => x.user === msg.user);
      if (!s || Date.now() - s.start > 25 * 60 * 60 * 1000) return;
      s.bets ??= {};
      for (const [coin, b] of Object.entries(msg.coins || {})) {
        const c = (s.bets[coin] ??= { bets: 0, wagered: 0, profit: 0 });
        for (const k of ["bets", "wagered", "profit"]) c[k] += Number(b[k]) || 0;
      }
    }
    await ext.storage.local.set({ questLedger: { sets: sets.slice(-LEDGER_MAX) } });
  };
  const result = ledgerQueue.then(run);
  ledgerQueue = result.catch(() => {});
  return result;
}

// The session tracker in its own small window (no tabs or address bar). One
// at a time: asking again brings it forward.
async function openTrackerWindow() {
  const { trackerWindow } = await ext.storage.session.get("trackerWindow");
  if (trackerWindow) {
    try {
      await ext.windows.update(trackerWindow, { focused: true });
      return;
    } catch {} // it was closed
  }
  const { sessionWindowSize: size = { width: 400, height: 480 } } = await ext.storage.local.get("sessionWindowSize");
  const win = await ext.windows.create({ url: ext.runtime.getURL("src/tracker.html"), type: "popup", ...size });
  await ext.storage.session.set({ trackerWindow: win.id });
}

async function notify({ key, slot, title, message, feature = "", sound = "" }, tab) {
  if (key && (await alreadySeen(key))) return;
  // One notification per slot (e.g. per sender): a newer one replaces it.
  const id = `bvplus:${slot || key || Date.now()}`;
  const options = {
    type: "basic",
    iconUrl: ext.runtime.getURL("icons/icon-128.png"),
    title,
    message: message || "",
  };
  // "Silent alerts": Chrome and Edge can mute the system sound per alert.
  // Firefox rejects the option, so there it's up to Windows' settings.
  const { alertSilent = false } = await ext.storage.local.get("alertSilent");
  if (alertSilent && !IS_FIREFOX) options.silent = true;
  await ext.notifications.create(id, options);
  await logAlert({
    at: Date.now(),
    title,
    message: message || "",
    feature,
    sound: sound && sound !== "none" ? sound : "",
    systemSound: !options.silent, // Windows may play its own alert sound
  });
  if (tab) {
    const { targets = {} } = await ext.storage.session.get("targets");
    targets[id] = { tabId: tab.id, windowId: tab.windowId };
    await ext.storage.session.set({ targets });
  }
}

ext.notifications.onClicked.addListener(async (id) => {
  const { targets = {} } = await ext.storage.session.get("targets");
  const target = targets[id];
  ext.notifications.clear(id);
  if (!target) return;
  try {
    await ext.tabs.update(target.tabId, { active: true });
    await ext.windows.update(target.windowId, { focused: true });
  } catch {
    // The tab was closed since; nothing to bring forward.
  }
});

ext.notifications.onClosed.addListener(async (id) => {
  const { targets = {} } = await ext.storage.session.get("targets");
  if (id in targets) {
    delete targets[id];
    await ext.storage.session.set({ targets });
  }
});

// ----------------------------------------------------------------- prices
// For Convert Comparison: each coin's price in the user's chosen currency.
// Free sources that need no API key and allow cross-origin requests, so no
// extra permissions. Cached per source and currency for a minute in
// storage.session, shared by every open bitvest tab.

const PRICE_TTL_MS = 60 * 1000;
const COINS = ["BTC", "ETH", "LTC", "BCH", "DOGE"];

const PRICE_SOURCES = {
  coingecko: {
    url: (cur) =>
      `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,litecoin,bitcoin-cash,dogecoin&vs_currencies=${cur.toLowerCase()}`,
    parse: (j, cur) => {
      const ids = { BTC: "bitcoin", ETH: "ethereum", LTC: "litecoin", BCH: "bitcoin-cash", DOGE: "dogecoin" };
      return Object.fromEntries(COINS.map((c) => [c, j?.[ids[c]]?.[cur.toLowerCase()]]));
    },
  },
  coinbase: {
    // Rates are coins per 1 unit of the currency, so the price is the inverse.
    url: (cur) => `https://api.coinbase.com/v2/exchange-rates?currency=${cur}`,
    parse: (j, cur) =>
      Object.fromEntries(COINS.map((c) => [c, c === cur ? 1 : 1 / Number(j?.data?.rates?.[c])])),
  },
  kraken: {
    // Kraken calls BTC "XBT" and DOGE "XDG", and may prefix result keys
    // (e.g. XXBTZUSD); "c" is the last trade [price, volume]. It only lists
    // a few currencies, so the panel offers just those for Kraken.
    url: (cur) => {
      const pairs = ["XBT", "ETH", "LTC", "BCH", "XDG"].map((n) => n + cur).join(",");
      return `https://api.kraken.com/0/public/Ticker?pair=${pairs}`;
    },
    parse: (j, cur) => {
      const names = { BTC: "XBT", ETH: "ETH", LTC: "LTC", BCH: "BCH", DOGE: "XDG" };
      const result = j?.result || {};
      return Object.fromEntries(
        COINS.map((c) => {
          const key = Object.keys(result).find((k) => k.includes(names[c]) && k.endsWith(cur));
          return [c, Number(result[key]?.c?.[0])];
        })
      );
    },
  },
};

async function getPrices(source, currency) {
  const src = PRICE_SOURCES[source] ? source : "coingecko";
  const cur = /^[A-Z]{3,4}$/.test(currency || "") ? currency : "USD";
  const cacheKey = `prices:${src}:${cur}`;
  const { [cacheKey]: cached } = await ext.storage.session.get(cacheKey);
  if (cached && Date.now() - cached.at < PRICE_TTL_MS) return cached;

  const res = await fetch(PRICE_SOURCES[src].url(cur), { cache: "no-store", credentials: "omit" });
  if (!res.ok) throw new Error(`${src} answered ${res.status}`);
  const prices = PRICE_SOURCES[src].parse(await res.json(), cur);
  for (const c of COINS)
    if (!(Number.isFinite(prices[c]) && prices[c] > 0)) throw new Error(`${src} has no ${c} price in ${cur}`);
  const fresh = { source: src, currency: cur, at: Date.now(), prices };
  await ext.storage.session.set({ [cacheKey]: fresh });
  return fresh;
}

// ------------------------------------------------------------ update check
// Bitvest Plus is installed from GitHub, not a store, so nothing updates it.
// We read the version in manifest.json on GitHub's main branch (a public
// file; nothing is sent but the request itself) at most every 6 hours, and
// keep the answer in storage so every tab can show it.
const UPDATE_URL = "https://raw.githubusercontent.com/CttCJim/bitvest-plus/main/manifest.json";
const UPDATE_EVERY_MS = 6 * 60 * 60 * 1000;

function isNewer(latest, current) {
  const a = String(latest).split(".").map(Number);
  const b = String(current).split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

let updateFetch = null; // one request at a time, however many tabs ask
async function checkUpdate({ force = false, cachedOnly = false } = {}) {
  const current = ext.runtime.getManifest().version;
  const { updateInfo } = await ext.storage.local.get("updateInfo");
  const answer = (info, error) => ({
    current,
    latest: info?.latest || null,
    checkedAt: info?.checkedAt || null,
    available: !!info?.latest && isNewer(info.latest, current),
    ...(error ? { error } : {}),
  });
  const fresh = updateInfo?.checkedAt && Date.now() - updateInfo.checkedAt < UPDATE_EVERY_MS;
  if (cachedOnly || (fresh && !force)) return answer(updateInfo);
  updateFetch ??= (async () => {
    try {
      const res = await fetch(UPDATE_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const { version } = await res.json();
      if (!/^\d+(\.\d+){0,3}$/.test(String(version))) throw new Error("no version number in the file");
      const info = { latest: version, checkedAt: Date.now() };
      await ext.storage.local.set({ updateInfo: info });
      return info;
    } finally {
      updateFetch = null;
    }
  })();
  try {
    return answer(await updateFetch);
  } catch (err) {
    return answer(updateInfo, String(err.message || err));
  }
}

// A dot on the toolbar button in every tab while an update is waiting. A tab's
// own unread PM count takes its place there. Not in the signed Firefox version,
// which Firefox updates by itself.
async function showUpdateDot() {
  if (ext.runtime.getManifest().browser_specific_settings?.gecko?.update_url) return;
  const { updateCheck = true } = await ext.storage.local.get("updateCheck");
  const on = updateCheck && (await checkUpdate({ cachedOnly: true })).available;
  await ext.action.setBadgeBackgroundColor({ color: "#e53935" });
  await ext.action.setBadgeText({ text: on ? "•" : "" });
  await ext.action.setTitle({ title: on ? "Bitvest Plus: update available" : "Bitvest Plus" });
}
const refreshUpdateDot = () => showUpdateDot().catch((err) => console.warn("[Bitvest Plus] update dot failed", err));
// The browser forgets the dot when it closes, so it's set again at startup.
ext.runtime.onStartup.addListener(refreshUpdateDot);
ext.runtime.onInstalled.addListener(refreshUpdateDot);
ext.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.updateInfo || changes.updateCheck)) refreshUpdateDot();
});

ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "once") {
    alreadySeen(`once:${msg.key}`).then((seen) => sendResponse(!seen), () => sendResponse(false));
    return true;
  }
  if (msg?.type === "update") {
    checkUpdate(msg).then(sendResponse, (err) => sendResponse({ error: String(err.message || err) }));
    return true;
  }
  if (msg?.type === "trackerWindow") {
    openTrackerWindow().then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  if (msg?.type === "session") {
    sessionOp(msg).then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  // The toolbar dashboard's data, from the Bitvest tab that last sent some.
  if (msg?.type === "dash") {
    ext.storage.session.set({ dash: msg.data, ...(sender.tab ? { dashTab: { tabId: sender.tab.id, windowId: sender.tab.windowId } } : {}) }).catch(() => {});
    return false;
  }
  if (msg?.type === "openBitvest") {
    openBitvest().then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  if (msg?.type === "ledger") {
    ledgerOp(msg).then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  if (msg?.type === "prices") {
    getPrices(msg.source, msg.currency).then(
      (data) => sendResponse({ ok: true, ...data }),
      (err) => sendResponse({ ok: false, error: String(err.message || err) })
    );
    return true; // answering asynchronously
  }
  if (msg?.type === "notify") {
    notify(msg, sender.tab).catch((err) => console.warn("[Bitvest Plus] notify failed", err));
  } else if (msg?.type === "badge" && sender.tab) {
    // Unread PM count on the toolbar button, for that tab only. null hands the
    // tab back to the shared badge (the update dot, if there is one).
    const text = msg.count > 0 ? (msg.count > 99 ? "99+" : String(msg.count)) : null;
    ext.action.setBadgeBackgroundColor({ color: "#e53935", tabId: sender.tab.id }).catch(() => {});
    ext.action.setBadgeText({ text, tabId: sender.tab.id }).catch(() => {});
  } else if (msg?.type === "attention" && sender.tab) {
    // Flashes the taskbar button until the window is focused.
    ext.windows.update(sender.tab.windowId, { drawAttention: !!msg.on }).catch(() => {});
  }
  return false;
});
