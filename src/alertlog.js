// Bitvest Plus: Recent alerts. The Alerts category lists the last 20 alerts the
// extension showed, newest first: when, which feature, what it said, and
// which sound came with it, so any popup or sound can be traced to its
// reason. The background script keeps the list (alertLog in extension
// storage) as it shows each alert.
(() => {
  "use strict";

  const { ext, settings, define, set, el, addRow, onStart, SOUNDS } = BVPlus;

  // When you last had the list in view; the Alerts heading counts newer ones.
  define("alertsSeenAt", 0);
  let latest = [];
  const watchers = [];
  BVPlus.alertLog = {
    fresh: () => latest.filter((a) => a.at > settings.alertsSeenAt).length,
    seen: () => BVPlus.alertLog.fresh() && set("alertsSeenAt", Date.now()),
    onUpdate: (fn) => watchers.push(fn),
  };
  // First run: what's already there isn't news.
  onStart(() => settings.alertsSeenAt || set("alertsSeenAt", Date.now()));

  const soundName = (v) => SOUNDS.find((s) => s.value === v)?.label || v;

  function when(ts) {
    const d = new Date(ts);
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString()
      ? time
      : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
  }

  function entry(a) {
    const sounds = [];
    if (a.sound) sounds.push(`${soundName(a.sound)} sound`);
    if (a.systemSound) sounds.push("Windows alert sound");
    return el(
      "li",
      { className: "bvplus-alert-entry" },
      el(
        "div",
        { className: "bvplus-alert-head" },
        el("b", { textContent: a.title }),
        el("span", { className: "bvplus-alert-when", textContent: when(a.at) })
      ),
      a.message ? el("div", { textContent: a.message }) : "",
      el("small", {
        textContent: [a.feature, sounds.length ? `with ${sounds.join(" + ")}` : "no sound"].filter(Boolean).join(" · "),
      })
    );
  }

  addRow("alerts", () => {
    const list = el("ul", { className: "bvplus-alert-log" });
    const empty = el("div", { className: "bvplus-alert-empty", textContent: "No alerts yet." });
    const clear = el("button", { type: "button", className: "bvplus-link-button", textContent: "Clear" });
    clear.addEventListener("click", () => ext.storage.local.set({ alertLog: [] }));

    const render = (log = []) => {
      latest = log || [];
      watchers.forEach((fn) => fn());
      list.replaceChildren(...latest.map(entry));
      empty.hidden = latest.length > 0;
      clear.hidden = latest.length === 0;
    };
    ext.storage.local.get("alertLog").then(({ alertLog }) => render(alertLog), () => render());
    ext.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.alertLog) render(changes.alertLog.newValue);
    });

    return el(
      "div",
      { className: "bvplus-recent" },
      el("div", { className: "bvplus-setting-label", textContent: "Recent alerts" }),
      el("div", { className: "bvplus-alerts" }, empty, list, clear)
    );
  }, 90);
})();
