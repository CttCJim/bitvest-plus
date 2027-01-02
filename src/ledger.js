// Bitvest Plus: Quest ledger. Keeps a record of each daily quest set (reward,
// chain bonus, quests done, what Quest assist's bets made or lost) and shows it
// in a popup; and, under today's quests, how long the rest will take, what it
// will likely cost and what your chain is worth.
//
// All of it is read from Bitvest's own Daily Quests panel: the reward per quest
// with your chain bonus in it (.quest-full-reward), the bonus itself in percent
// (.quest-chain), the time left (BVPlus.questTimes) and the quests
// (BVPlus.questRows). A set lasts 23:59, so the time left also says when it
// started. The background script keeps the record ("questLedger"), so several
// tabs can't write over each other.
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, settings, define, onChange, el, switchRow, addRow, onStart, modal } = B;

  const KEY = "questLedger";
  const SET_MIN = 23 * 60 + 59;
  const BREAK_MS = 36 * 60 * 60 * 1000;
  const SETTLE_MS = 3000; // Bitvest fills the panel in steps; read it once it's still
  const DAY = 24 * 60 * 60 * 1000;
  define(KEY + "On", true);
  B.requires(KEY + "On", [
    [".quest-section .quest-time-remaining", "the quest Remaining timer"],
    [".quest-full-reward", "the quest reward"],
    [".quest-chain", "the chain bonus"],
  ]);
  const on = () => settings[KEY + "On"];

  let sets = []; // every set, oldest first (all accounts)
  let current = null; // today's set, as last read

  const text = (sel) => document.querySelector(sel)?.textContent.trim() || "";
  const number = (s) => {
    const n = parseFloat(String(s).replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const user = () => text(".self-username").toLowerCase();
  const tok = (n) => Math.round(n).toLocaleString("en-US");
  const signed = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${tok(Math.abs(n))}`;
  const kind = (n) => (n > 0 ? "bvplus-pl-up" : n < 0 ? "bvplus-pl-down" : "");

  // ---------------------------------------------------------------- reading

  const minutesLeft = () => (B.questTimes()?.finish ?? 0) / 60;

  function readSet() {
    if (!document.body.classList.contains("logged-in") || !user()) return null;
    const left = minutesLeft();
    const reward = number(text(".quest-full-reward"));
    if (!left || !reward) return null; // no set running, or not filled in yet
    const quests = B.questRows().map((row) => {
      const n = /\bquest-(\d)\b/.exec(row.className)?.[1];
      const name = row.querySelector(`.quest-${n}-name`);
      return {
        name: name ? [...name.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent).join("").trim() : "",
        goal: (row.querySelector(`.quest-${n}-value`)?.textContent.split("/")[1] || "").trim().split(/\s/)[0],
        done: row.classList.contains("complete"),
      };
    });
    if (quests.length !== 5 || quests.some((q) => !q.name || q.name === "None" || !q.goal)) return null;
    return { user: user(), start: Date.now() - (SET_MIN - left) * 60000, reward, chain: number(text(".quest-chain")) || 0, quests };
  }

  let settle = 0;
  let sent = "";
  function look() {
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (!on()) return;
      const now = readSet();
      current = now;
      if (!now) return;
      const key = JSON.stringify([now.user, now.reward, now.chain, now.quests]);
      if (key === sent) return;
      sent = key;
      ext.runtime.sendMessage({ type: "ledger", op: "set", set: now }).catch(() => {});
    }, SETTLE_MS);
  }

  // Quest assist's bets as they come in: { tok: { bets, wagered, profit } }.
  function addBets(coins) {
    if (on() && user()) ext.runtime.sendMessage({ type: "ledger", op: "bets", user: user(), coins }).catch(() => {});
  }

  // ------------------------------------------------------------- sums

  const mine = () => sets.filter((s) => s.user === user());
  const doneOf = (s) => s.quests.filter((q) => q.done);
  // TOK earned by a set, and how much of it is the chain bonus.
  const earned = (s) => doneOf(s).reduce((sum, q) => sum + (q.paid || s.reward), 0);
  const bonus = (s) => earned(s) * (s.chain / (100 + s.chain));
  const TOK = 1e8; // Bitvest's feed has TOK in hundred-millionths
  const assistTok = (s) => (s.bets?.tok?.profit || 0) * TOK;
  const assistBtc = (s) => Math.round((s.bets?.btc?.profit || 0) * 1e8);

  function totals(list) {
    const sum = (f) => list.reduce((a, s) => a + f(s), 0);
    return {
      sets: list.length,
      full: list.filter((s) => doneOf(s).length === 5).length,
      quests: sum((s) => doneOf(s).length),
      earned: sum(earned),
      bonus: sum(bonus),
      assistTok: sum(assistTok),
      assistBtc: sum(assistBtc),
    };
  }

  // Sets finished in a row up to now, each started in time after the last.
  // The set you're on counts once it's done, and doesn't break it before.
  function streak(list) {
    let n = 0;
    let next = null;
    for (const s of [...list].reverse()) {
      const full = doneOf(s).length === 5;
      if (next === null) {
        if (Date.now() - s.start > BREAK_MS) return 0;
        if (!full && Date.now() - s.start < DAY) {
          next = s;
          continue;
        }
      } else if (next.start - s.start > BREAK_MS + 60 * 60 * 1000) break;
      if (!full) break;
      n += 1;
      next = s;
    }
    return n;
  }

  // What losing the chain costs: the bonus on the sets it takes to build it
  // back. How much a set adds is read from your own ledger once the bonus has
  // grown in it; until then it's 200% in two weeks, as players report.
  function chainWorth(reward, chain, list) {
    if (!(chain > 0)) return null;
    const steps = list.slice(1).map((s, i) => (s.start - list[i].start < BREAK_MS ? s.chain - list[i].chain : 0)).filter((d) => d > 0);
    const step = steps.length ? Math.max(...steps) : 200 / 14;
    const base = (reward * 5) / (1 + chain / 100);
    const n = Math.ceil(chain / step - 1e-9);
    let lost = 0;
    for (let i = 0; i < n; i++) lost += (base * (chain - i * step)) / 100;
    return { perSet: (base * chain) / 100, lost, sets: n };
  }
  // Two figures are enough for an estimate: 219,643 reads as 220,000.
  const about = (n) => {
    const k = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1);
    return tok(Math.round(n / k) * k);
  };

  // ------------------------------------------------- under today's quests

  function paintInfo() {
    const list = B.questRows()[0]?.closest("table, #dq-list");
    let box = document.querySelector(".bvplus-quest-info");
    if (!on() || !list) return box?.remove();
    const lines = [];
    const todo = B.assist?.outlook();
    const left = minutesLeft();
    if (todo?.open && left) {
      const costs = ["tokens", "bitcoins"].flatMap((coin) => {
        const c = todo.costs[coin];
        return c ? [`about ${B.assist.amount(c.cost, coin)} (${B.assist.amount(c.bad, coin)} with bad luck)`] : [];
      });
      const late = todo.ms / 60000 > left;
      if (costs.length)
        lines.push([
          "Left to do: ",
          `${B.assist.spellMs(todo.ms)} of betting at Instant speed${todo.known ? "" : ", a rough guess"}, costing ${costs.join(" plus ")}.${todo.noAssist ? ` Not counting ${todo.noAssist} without an assist.` : ""}${late ? " That's more time than this set has left!" : ""}`,
          late ? "error" : "",
        ]);
    }
    const reward = number(text(".quest-full-reward"));
    const worth = reward && chainWorth(reward, number(text(".quest-chain")) || 0, mine());
    if (worth) lines.push(["Your chain: ", `adds ${tok(worth.perSet)} TOK a set. Losing it costs about ${about(worth.lost)} TOK while you build it back.`, ""]);
    if (!box) {
      box = el("div", { className: "bvplus-quest-info" });
      box.append(el("div", { className: "bvplus-quest-info-lines" }), openButton("Quest ledger"));
    }
    const after = document.querySelector(".bvplus-tally") || list;
    if (after.nextElementSibling !== box) after.after(box);
    // The quest panel is watched for changes, so only touch what changed.
    const key = JSON.stringify(lines);
    if (box.dataset.shown === key) return;
    box.dataset.shown = key;
    box.firstElementChild.replaceChildren(
      ...lines.map(([label, body, mark]) => {
        const p = el("p", {}, el("b", { textContent: label }), body);
        p.dataset.kind = mark;
        return p;
      })
    );
  }

  function openButton(label) {
    const button = el("button", { type: "button", className: "side-input blue input-sm bvplus-row-btn bvplus-ledger-open", textContent: label });
    button.addEventListener("click", (e) => {
      e.preventDefault(); // it may sit inside a switch's label
      openLedger();
    });
    return button;
  }

  // ----------------------------------------------------------------- popup

  const PERIODS = [
    { value: "7", label: "Last 7 days" },
    { value: "30", label: "Last 30 days" },
    { value: "all", label: "Everything" },
  ];
  const inPeriod = (list, value) => (value === "all" ? list : list.filter((s) => Date.now() - s.start < Number(value) * DAY));

  function openLedger() {
    const pick = el("select", { className: "side-input input-sm bvplus-select bvplus-ledger-period" });
    pick.append(...PERIODS.map((p) => el("option", { value: p.value, textContent: p.label })));
    const sums = el("div", { className: "bvplus-ledger-sums" });
    const rows = el("div", { className: "bvplus-ledger-sets" });
    const card = el("button", { type: "button", className: "side-input blue input-sm", textContent: "Recap card" });
    card.addEventListener("click", () => {
      dialog.close();
      B.recap.open("quests");
    });
    const clear = el("button", { type: "button", className: "bvplus-link-button", textContent: "Clear the ledger" });
    clear.addEventListener("click", () => {
      B.askFirst({
        title: "Clear the ledger?",
        text: "Its history can't be brought back.",
        okLabel: "Clear",
        onOk: () => {
          sent = "";
          ext.runtime.sendMessage({ type: "ledger", op: "clear", user: user() }).catch(() => {});
        },
      });
    });

    const fact = (label, value, cls = "") => el("div", {}, el("span", { textContent: label }), el("b", { className: cls, textContent: value }));
    const none = B.callout("Nothing here yet. Your sets are written down from now on, as long as a Bitvest tab is open while you do them.");
    const sections = new Map(); // a set's start -> its folding section
    const section = () => {
      const name = el("span");
      const sum = el("span", { className: "bvplus-card-sum" });
      const inside = el("div", { className: "bvplus-ledger-set" });
      const fill = (s) => {
        const n = earned(s) + assistTok(s);
        name.textContent = new Date(s.start).toLocaleDateString([], { month: "short", day: "numeric" });
        sum.replaceChildren(`${doneOf(s).length} of 5 done · chain bonus +${s.chain}% · `, el("b", { className: kind(n), textContent: `${signed(n)} TOK` }));
        inside.replaceChildren(
          ...s.quests.map((q) => el("div", { textContent: `${q.done ? "✓" : "✗"} ${q.name} (${q.goal})` })),
          el("div", {
            textContent: `${tok(s.reward)} TOK each. Quest assist's bets: ${signed(assistTok(s))} TOK${assistBtc(s) ? `, ${signed(assistBtc(s))} satoshis` : ""}.`,
          })
        );
      };
      return { fill, node: B.card({ name, sum, fold: true }, inside) };
    };
    const render = () => {
      const list = inPeriod(mine(), pick.value);
      const t = totals(list);
      const net = t.earned + t.assistTok;
      sums.replaceChildren(
        fact("Quests done", `${t.quests} in ${t.sets} set${t.sets === 1 ? "" : "s"}`),
        fact("Sets in a row", String(streak(mine()))),
        fact("Rewards", `${tok(t.earned)} TOK`),
        fact("…from your chain bonus", `${tok(t.bonus)} TOK`),
        fact("Quest assist's bets", `${signed(t.assistTok)} TOK${t.assistBtc ? `, ${signed(t.assistBtc)} satoshis` : ""}`, kind(t.assistTok)),
        fact("Net", `${signed(net)} TOK${t.assistBtc ? `, ${signed(t.assistBtc)} satoshis` : ""}`, kind(net))
      );
      // New figures go into the sections already there: with Quest assist running
      // they come every second or so, and new sections would all be closed.
      const now = [...list].reverse().map((s) => {
        const made = sections.get(s.start) || section();
        sections.set(s.start, made);
        made.fill(s);
        return made.node;
      });
      if (!now.length) now.push(none);
      if (now.length !== rows.children.length || now.some((n, i) => n !== rows.children[i])) rows.replaceChildren(...now);
      clear.hidden = !mine().length;
      card.hidden = !list.length;
    };
    pick.addEventListener("change", render);
    listeners.add(render);
    const dialog = modal({
      title: "Quest ledger",
      body: el(
        "div",
        { className: "bvplus-ledger" },
        el("div", { className: "bvplus-ledger-top" }, pick, card),
        B.card({ name: "Totals" }, sums),
        rows,
        el("p", { className: "bvplus-assist-note", textContent: "Only Quest assist's own bets are counted against your rewards, not bets you placed yourself. It's kept on this computer." }),
        clear
      ),
      okLabel: "Close",
      onClose: () => listeners.delete(render),
    });
    render();
  }

  const listeners = new Set();

  B.ledger = { addBets, open: openLedger, sets: mine, totals, streak, inPeriod, chainWorth: () => chainWorth(number(text(".quest-full-reward")) || 0, number(text(".quest-chain")) || 0, mine()), current: () => current };

  onStart(async () => {
    try {
      const { [KEY]: saved } = await ext.storage.local.get(KEY);
      sets = saved?.sets || [];
    } catch {}
    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[KEY]) return;
      sets = changes[KEY].newValue?.sets || [];
      listeners.forEach((fn) => fn());
      paintInfo();
    });
    const both = () => {
      paintInfo();
      look();
    };
    const section = document.querySelector(".quest-section");
    if (section) new MutationObserver(both).observe(section, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"], characterData: true });
    for (const k of [KEY + "On", "questAssist", "questAssistRows", "questSpeed", "questReply"]) onChange(k, both);
    both();
  });

  addRow("quests", () =>
    switchRow(
      "questLedgerOn",
      "Quest ledger",
      {
        short: "Time, cost and a record of your quests.",
        full: "Keeps a record of each quest set on this computer: rewards, chain bonus and what Quest assist's bets made or lost. Under today's quests it also shows how long the rest will take, the likely cost and what your chain is worth.",
      },
      openButton("Open ledger")
    ),
    25
  );
})();
