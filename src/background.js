// Bitvest Plus background script: shows desktop alerts for the content
// scripts, drops duplicates when several bitvest tabs report the same event,
// brings the right tab forward when an alert is clicked, flashes the
// window's taskbar button, and shows the unread PM count on the toolbar button.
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

async function notify({ key, slot, title, message }, tab) {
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

ext.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === "notify") {
    notify(msg, sender.tab).catch((err) => console.warn("[Bitvest Plus] notify failed", err));
  } else if (msg?.type === "badge" && sender.tab) {
    // Unread PM count on the toolbar button, for that tab only.
    const text = msg.count > 0 ? (msg.count > 99 ? "99+" : String(msg.count)) : "";
    ext.action.setBadgeBackgroundColor({ color: "#e53935", tabId: sender.tab.id }).catch(() => {});
    ext.action.setBadgeText({ text, tabId: sender.tab.id }).catch(() => {});
  } else if (msg?.type === "attention" && sender.tab) {
    // Flashes the taskbar button until the window is focused.
    ext.windows.update(sender.tab.windowId, { drawAttention: !!msg.on }).catch(() => {});
  }
  return false;
});
