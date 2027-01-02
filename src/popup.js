// Bitvest Plus: the toolbar dashboard. Shows what dash.js in a Bitvest tab last
// reported, and the session tracker's totals. It asks nothing of Bitvest.
"use strict";

const ext = globalThis.browser ?? globalThis.chrome;
const STALE_MS = 60 * 1000;
const TOK_SCALE = 1e8;
const REPO = "https://github.com/CttCJim/bitvest-plus";

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const left = (when) => {
  const m = Math.max(0, Math.round((when - Date.now()) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
const sign = (v) => (v > 0 ? "+" : v < 0 ? "−" : "");
const row = (a, b, cls = "") => el("div", { className: "row" }, el("span", { textContent: a }), el("span", { className: cls, textContent: b }));
const block = (title, aside, ...children) => el("section", {}, el("h2", {}, title, el("span", { textContent: aside })), ...children);

function quests(d) {
  const running = d.finishBy > Date.now() + 30000;
  const done = d.quests.filter((q) => q.done).length;
  const out = [];
  if (running) {
    out.push(...d.quests.map((q) => {
      const r = row(q.name, q.done ? "✓" : q.value);
      if (q.done) r.classList.add("done");
      return r;
    }));
    out.push(el("p", { textContent: done < d.quests.length ? `${left(d.finishBy)} left to finish.${d.betting ? ` Betting still to do: ${d.betting}.` : ""}` : `All done. The next set opens in ${left(d.finishBy)}.` }));
  } else if (d.finishBy == null) out.push(el("p", { textContent: "Bitvest is still loading your quests." }));
  else out.push(el("p", { className: "warn", textContent: d.startBy > Date.now() ? `A new set can be started. ${left(d.startBy)} left to keep your chain.` : "A new set can be started." }));
  if (d.reward) out.push(el("p", { textContent: `${d.reward} TOK each, with a +${parseFloat(d.chain) || 0}% chain bonus.` }));
  return block("Quests", running ? `${done} of ${d.quests.length}` : "", ...out);
}

function session(s) {
  const coins = Object.entries(s?.coins || {});
  if (!coins.length) return block("Session", s?.running ? "Running" : "", el("p", { textContent: s?.running ? "No bets yet." : "Start the Session tracker in the Plus tab to see your profit and loss here." }));
  return block(
    "Session",
    s.running ? "Running" : "Stopped",
    ...coins.map(([coin, c]) => {
      const v = coin === "tok" ? c.profit * TOK_SCALE : c.profit;
      const text = coin === "tok" ? Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 2 }) : Math.abs(v).toFixed(8).replace(/\.?0+$/, "");
      return row(`${coin.toUpperCase()} (${c.bets.toLocaleString("en-US")} bet${c.bets === 1 ? "" : "s"})`, `${sign(v)}${text}`, v > 0 ? "up" : v < 0 ? "down" : "");
    })
  );
}

// The same notice as at the top of the Plus panel (updates.js): it says what the
// dot on the toolbar button means. Firefox updates its signed version by itself.
async function updateNotice() {
  if (ext.runtime.getManifest().browser_specific_settings?.gecko?.update_url) return [];
  const { updateCheck = true } = await ext.storage.local.get("updateCheck");
  const info = updateCheck && (await ext.runtime.sendMessage({ type: "update", cachedOnly: true }).catch(() => null));
  if (!info?.available) return [];
  const link = (textContent, href) => el("a", { textContent, href, target: "_blank", rel: "noopener noreferrer" });
  return [
    el(
      "section",
      { className: "update" },
      el("h2", { textContent: `Update available: ${info.latest}` }),
      el("p", {}, `You have ${info.current}. `, link("Download", `${REPO}/archive/refs/heads/main.zip`), " · ", link("What's new", `${REPO}/commits/main`))
    ),
  ];
}

async function render() {
  const [{ dash }, { session: s, dashboard = true }] = await Promise.all([ext.storage.session.get("dash"), ext.storage.local.get(["session", "dashboard"])]);
  const main = document.getElementById("main");
  const age = document.getElementById("age");
  const parts = await updateNotice();
  age.textContent = "";
  if (!dashboard) parts.push(el("p", { textContent: "The dashboard is off. Turn on Toolbar dashboard in the Plus tab, under General." }));
  else if (!dash) parts.push(el("p", { textContent: "Open Bitvest to see your quests, faucet and PMs here." }));
  else if (!dash.loggedIn) parts.push(el("p", { textContent: "Log in to Bitvest to see your quests, faucet and PMs here." }));
  else {
    const old = Date.now() - dash.at;
    if (old > STALE_MS) age.textContent = `as of ${new Date(dash.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
    parts.push(quests(dash));
    const faucet = /^now/i.test(dash.faucet) ? "Ready" : dash.faucet;
    parts.push(block("Faucet and PMs", "", ...(faucet && old < STALE_MS ? [row("Faucet", `${faucet}${dash.faucetSize ? ` (${dash.faucetSize})` : ""}`, faucet === "Ready" ? "up" : "")] : []), row("Unread PMs", String(dash.pms), dash.pms ? "warn" : "")));
  }
  parts.push(session(s));
  main.replaceChildren(...parts);
}

document.getElementById("open").addEventListener("click", async () => {
  await ext.runtime.sendMessage({ type: "openBitvest" }).catch(() => {});
  window.close();
});
ext.storage.onChanged.addListener((changes) => (changes.dash || changes.session || changes.dashboard || changes.updateInfo || changes.updateCheck) && render());
setInterval(render, 15 * 1000);
render();
