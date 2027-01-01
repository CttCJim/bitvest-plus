// Bitvest Plus: Session tracker. Counts your bets from when you press Start
// until you press Stop, across tabs and page reloads, until you press Reset.
//
// The bets come from Bitvest's own bet feed (page-bridge.js reads its list of
// your bets); the totals live in the background script, one session for all
// tabs. It shows, per coin, bets, amount wagered and profit/loss, with a
// breakdown by game, TOK separately from real coins, and one combined
// profit/loss for the real coins in the coin or currency you pick (prices from
// Convert Comparison's price source and currency). The view can also pop out
// into a small window you can move and resize.
(() => {
  "use strict";

  const { ext, settings, define, set, onChange, el, switchRow, numberRow, nest, addRow, onStart, notify } = BVPlus;

  const KEY = "sessionOn";
  // Also runs in the tracker's own window (src/tracker.html), an extension
  // page: there it only shows the session; bets come from Bitvest tabs.
  const IN_WINDOW = /-extension:$/.test(location.protocol);
  define(KEY, true);
  define("sessionUnit", "BTC");
  define("sessionLimits", false);
  define("limitTok", 0); // TOK down
  define("limitMoney", 0); // real coins down, in your currency
  define("limitMinutes", 0);
  define("limitStop", true); // stop the Auto-Bet too
  BVPlus.requires(KEY, [[".bet-select .filter[data-filter=\"self\"]", "the My Bets feed"]]);

  const COINS = ["btc", "eth", "ltc", "bch", "doge"];
  const TOK_SCALE = 1e8; // Bitvest's feed has TOK in hundred-millionths
  const PRICE_REFRESH_MS = 5 * 60 * 1000;

  let session = { running: false, elapsed: 0, runStart: 0, max: {}, coins: {} };
  let prices = null;
  let priceError = "";
  let pricesAt = 0;
  const views = new Set(); // every rendered tracker view (panel and pop-out)

  // ------------------------------------------------------------- formatting

  const elapsed = () => session.elapsed + (session.running ? Date.now() - session.runStart : 0);

  function clock(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
    return `${h}:${m}:${String(s % 60).padStart(2, "0")}`;
  }

  function coinAmount(v, signed = false) {
    const abs = Math.abs(v).toFixed(8).replace(/\.?0+$/, "") || "0";
    const sign = signed ? (v > 0 ? "+" : v < 0 ? "−" : "") : v < 0 ? "−" : "";
    return sign + abs;
  }

  function tokAmount(v, signed = false) {
    const n = v * TOK_SCALE;
    const abs = Math.abs(n).toLocaleString([], { maximumFractionDigits: 2 });
    const sign = signed ? (n > 0 ? "+" : n < 0 ? "−" : "") : n < 0 ? "−" : "";
    return sign + abs;
  }

  const plClass = (v) => (v > 0 ? "bvplus-pl-up" : v < 0 ? "bvplus-pl-down" : "");

  // ---------------------------------------------------------------- actions

  // The newest bet id per game Bitvest shows now (from the page helper).
  function baseline() {
    let max = {};
    const take = (e) => {
      try {
        max = JSON.parse(e.detail);
      } catch {}
    };
    document.addEventListener("bvplus:bets-baseline-data", take, { once: true });
    document.dispatchEvent(new CustomEvent("bvplus:bets-baseline"));
    document.removeEventListener("bvplus:bets-baseline-data", take);
    return max;
  }

  // Also for Quest assist's running total.
  BVPlus.bets = { baseline, tokAmount, coinAmount, plClass };

  const send = (op, extra = {}) => ext.runtime.sendMessage({ type: "session", op, ...extra }).catch(() => {});
  const start = () => send("start", { baseline: baseline() });
  const stop = () => send("stop");
  function reset() {
    BVPlus.askFirst({
      title: "Reset the tracker?",
      text: "Its totals go back to zero.",
      okLabel: "Reset",
      onOk: () => send("reset", { baseline: baseline() }),
    });
  }

  // ----------------------------------------------------------------- prices

  async function loadPrices(force = false) {
    const real = COINS.some((c) => session.coins[c]);
    if (!real || (!force && Date.now() - pricesAt < PRICE_REFRESH_MS && prices?.currency === settings.priceCurrency)) return;
    pricesAt = Date.now();
    try {
      const reply = await ext.runtime.sendMessage({ type: "prices", source: settings.priceSource, currency: settings.priceCurrency });
      if (reply?.ok) {
        prices = reply;
        priceError = "";
      } else priceError = reply?.error || "no answer";
    } catch (err) {
      priceError = String(err?.message || err);
    }
    renderAll();
  }

  // Combined profit/loss of the real coins in `unit` (a coin, or the local
  // currency), or null without prices.
  function combined(unit) {
    const real = COINS.filter((c) => session.coins[c]);
    if (!real.length) return 0;
    if (real.length === 1 && real[0].toUpperCase() === unit) return session.coins[real[0]].profit;
    const p = prices?.prices;
    if (!p) return null;
    const fiat = real.reduce((sum, c) => sum + session.coins[c].profit * p[c.toUpperCase()], 0);
    return unit === settings.priceCurrency ? fiat : fiat / p[unit];
  }

  const units = () => [...COINS.map((c) => c.toUpperCase()), settings.priceCurrency];

  // ----------------------------------------------------------------- limits
  // A loss or time limit for the whole tracked session, over every game. Each
  // fires once a session (until Reset, or until you change that limit): an
  // urgent alert, once whatever the number of tabs, and in each tab a press of
  // Bitvest's own Stop if its Auto-Bet is running.

  const LIMITS = [
    { key: "limitTok", down: () => -Math.round((session.coins.tok?.profit || 0) * TOK_SCALE), say: (v) => `You're down ${v.toLocaleString("en-US")} TOK this session.` },
    {
      key: "limitMoney",
      down: () => -(combined(settings.priceCurrency) ?? 0),
      say: (v) => `You're down ${v.toLocaleString([], { style: "currency", currency: settings.priceCurrency })} in coins this session.`,
    },
    { key: "limitMinutes", down: () => Math.floor(elapsed() / 60000), say: (v) => `You've been playing for ${v} minute${v === 1 ? "" : "s"} this session.` },
  ];
  const limitId = (l) => `${session.id || 0}:${l.key}:${settings[l.key]}`;
  let limitsHit = null; // ids that have fired, from storage; null until read
  async function checkLimits() {
    if (IN_WINDOW || !limitsHit || !settings[KEY] || !settings.sessionLimits || !session.running) return;
    for (const l of LIMITS) {
      const value = l.down();
      const id = limitId(l);
      if (!(settings[l.key] > 0) || value < settings[l.key] || limitsHit.includes(id)) continue;
      limitsHit = [...limitsHit, id].slice(-20);
      ext.storage.local.set({ sessionLimitsHit: limitsHit }).catch(() => {});
      const button = document.getElementById("auto-stop-button");
      const running = /running/i.test(document.getElementById("auto-start-button")?.textContent || "");
      if (settings.limitStop && running) button?.click();
      notify({
        key: `limit:${id}`,
        slot: "limit",
        title: "Session limit reached",
        message: `${l.say(value)}${settings.limitStop ? " Any Auto-Bet running was stopped." : ""} Time for a break?`,
        urgent: true,
        feature: "Session limits",
      });
    }
  }

  // ------------------------------------------------------------------- view

  function coinBlock(code, data) {
    const tok = code === "tok";
    const fmt = tok ? tokAmount : coinAmount;
    const games = Object.entries(data.games).sort((a, b) => b[1].wagered - a[1].wagered);
    return el(
      "details",
      { className: "bvplus-session-coin" },
      el(
        "summary",
        {},
        el("b", { textContent: code.toUpperCase() }),
        el("span", { textContent: `${data.bets} bet${data.bets === 1 ? "" : "s"}` }),
        el("span", { textContent: `${fmt(data.wagered)} wagered` }),
        el("span", { className: plClass(data.profit), textContent: fmt(data.profit, true) })
      ),
      ...games.map(([game, g]) =>
        el(
          "div",
          { className: "bvplus-session-game" },
          el("span", { textContent: game[0].toUpperCase() + game.slice(1) }),
          el("span", { textContent: `${g.bets} bet${g.bets === 1 ? "" : "s"}` }),
          el("span", { textContent: `${fmt(g.wagered)} wagered` }),
          el("span", { className: plClass(g.profit), textContent: fmt(g.profit, true) })
        )
      )
    );
  }

  function createView({ popped = false } = {}) {
    const state = el("span", { className: "bvplus-session-state" });
    const startStop = el("button", { type: "button", className: "side-input blue input-sm" });
    startStop.addEventListener("click", (e) => {
      e.preventDefault();
      session.running ? stop() : start();
    });
    const resetBtn = el("button", { type: "button", className: "side-input blue input-sm", textContent: "Reset" });
    resetBtn.addEventListener("click", (e) => {
      e.preventDefault();
      reset();
    });
    const buttons = el("div", { className: "bvplus-session-buttons" }, startStop, resetBtn);
    if (!popped) {
      const popBtn = el("button", { type: "button", className: "side-input blue input-sm", textContent: "Pop out" });
      popBtn.addEventListener("click", (e) => {
        e.preventDefault();
        openPop();
      });
      BVPlus.hint(popBtn, "Show it in a small window over the page, which you can move and resize.");
      const winBtn = el("button", { type: "button", className: "side-input blue input-sm", textContent: "Window" });
      winBtn.addEventListener("click", (e) => {
        e.preventDefault();
        ext.runtime.sendMessage({ type: "trackerWindow" }).catch(() => {});
      });
      BVPlus.hint(winBtn, "Open it in its own small browser window.");
      buttons.append(popBtn, winBtn);
    }

    const unit = el("select", { className: "side-input input-sm bvplus-select bvplus-session-unit" });
    unit.addEventListener("change", () => set("sessionUnit", unit.value));
    const total = el("span", { className: "bvplus-session-total" });
    const coins = el("div", { className: "bvplus-session-coins" });
    const tokens = el("div", { className: "bvplus-session-coins" });
    const empty = el("div", { className: "bvplus-session-empty" });

    const node = el(
      "div",
      { className: "bvplus-session" },
      el("div", { className: "bvplus-session-top" }, state, buttons),
      el("div", { className: "bvplus-session-combined" }, el("span", { textContent: "Profit/loss " }), total, unit),
      empty,
      coins,
      el("div", { className: "bvplus-session-tokhead", textContent: "Tokens (TOK)" }),
      tokens
    );

    const open = new Set(); // which coins' breakdowns are expanded, kept across renders
    const view = {
      node,
      tick() {
        state.textContent = session.running
          ? `Running · ${clock(elapsed())}`
          : session.elapsed
            ? `Stopped · ${clock(elapsed())}`
            : "Not started";
        state.dataset.kind = session.running ? "ok" : "";
      },
      render() {
        view.tick();
        startStop.textContent = session.running ? "Stop" : "Start";
        const list = units();
        const chosen = list.includes(settings.sessionUnit) ? settings.sessionUnit : "BTC";
        unit.replaceChildren(...list.map((u) => el("option", { value: u, textContent: u })));
        unit.value = chosen;

        const v = combined(chosen);
        const fiat = chosen === settings.priceCurrency;
        total.className = `bvplus-session-total ${v === null ? "" : plClass(v)}`;
        total.textContent =
          v === null
            ? priceError
              ? `(no prices: ${priceError}) `
              : "(loading prices…) "
            : fiat
              ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString([], { style: "currency", currency: settings.priceCurrency })} `
              : `${coinAmount(v, true)} `;

        for (const d of node.querySelectorAll("details[open]")) open.add(d.dataset.coin);
        for (const d of node.querySelectorAll("details:not([open])")) open.delete(d.dataset.coin);
        const block = (c) => {
          const d = coinBlock(c, session.coins[c]);
          d.dataset.coin = c;
          d.open = open.has(c);
          return d;
        };
        coins.replaceChildren(...COINS.filter((c) => session.coins[c]).map(block));
        tokens.replaceChildren(...(session.coins.tok ? [block("tok")] : [el("div", { className: "bvplus-session-empty", textContent: "No TOK bets yet." })]));
        const anyReal = COINS.some((c) => session.coins[c]);
        empty.hidden = anyReal;
        empty.textContent = session.running ? "No coin bets yet." : "Press Start to count your bets from now on.";
      },
    };
    views.add(view);
    view.render();
    return view;
  }

  function renderAll() {
    for (const v of views) if (v.node.isConnected || v.popped) v.render();
  }

  // ---------------------------------------------------------------- pop-out
  // A small window over the page: drag it by its title, resize it from its
  // corner. Where it was and how big are remembered, and so is whether it
  // was open.

  let pop = null;
  function openPop() {
    if (pop) return;
    const view = createView({ popped: true });
    view.popped = true;
    const close = el("button", { type: "button", className: "bvplus-session-close", textContent: "×" });
    close.setAttribute("aria-label", "Close");
    const head = el("div", { className: "bvplus-session-pophead" }, el("b", { textContent: "Session tracker" }), close);
    const box = el("div", { className: "bvplus-session-pop" }, head, el("div", { className: "bvplus-session-popbody" }, view.node));
    document.body.append(box);
    pop = { box, view };

    ext.storage.local.get("sessionPop").then(({ sessionPop: p }) => {
      if (p?.w) Object.assign(box.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` });
      keepOnScreen();
    });
    const save = () => {
      const r = box.getBoundingClientRect();
      ext.storage.local.set({ sessionPop: { open: true, x: r.left, y: r.top, w: r.width, h: r.height } }).catch(() => {});
    };
    new ResizeObserver(() => pop && save()).observe(box);

    head.addEventListener("pointerdown", (e) => {
      if (e.target === close) return;
      const r = box.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (ev) => {
        box.style.left = `${Math.min(Math.max(0, ev.clientX - dx), innerWidth - 60)}px`;
        box.style.top = `${Math.min(Math.max(0, ev.clientY - dy), innerHeight - 30)}px`;
      };
      const up = () => {
        head.removeEventListener("pointermove", move);
        head.removeEventListener("pointerup", up);
        save();
      };
      head.addEventListener("pointermove", move);
      head.addEventListener("pointerup", up);
    });
    close.addEventListener("click", closePop);
    save();
  }

  function keepOnScreen() {
    if (!pop) return;
    const r = pop.box.getBoundingClientRect();
    if (r.left > innerWidth - 60 || r.top > innerHeight - 30) Object.assign(pop.box.style, { left: "", top: "" });
  }

  function closePop() {
    if (!pop) return;
    views.delete(pop.view);
    pop.box.remove();
    pop = null;
    ext.storage.local.get("sessionPop").then(({ sessionPop: p }) => ext.storage.local.set({ sessionPop: { ...p, open: false } }));
  }

  // ------------------------------------------------------------------ start

  function watchBets() {
    document.dispatchEvent(new CustomEvent("bvplus:bets-watch"));
  }
  // Bets go to the background even while stopped, so it knows the newest bet
  // when Start is pressed (maybe in the tracker window, away from the feed).
  document.addEventListener("bvplus:bets", (e) => {
    if (!settings[KEY]) return;
    let bets = [];
    try {
      bets = JSON.parse(e.detail);
    } catch {}
    if (bets.length) send("bets", { bets });
  });

  onStart(async () => {
    try {
      ({ session = session } = await ext.storage.local.get("session"));
    } catch {}
    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.session) return;
      session = changes.session.newValue || session;
      renderAll();
      checkLimits();
      loadPrices();
    });
    for (const k of ["sessionUnit", "priceCurrency", "priceSource"]) onChange(k, () => {
      if (k !== "sessionUnit") loadPrices(true);
      renderAll();
    });
    if (IN_WINDOW) {
      const view = createView({ popped: true });
      view.popped = true;
      document.body.append(view.node);
      setInterval(() => views.forEach((v) => v.tick()), 1000);
      loadPrices();
      const remember = () =>
        ext.storage.local.set({ sessionWindowSize: { width: window.outerWidth, height: window.outerHeight } }).catch(() => {});
      window.addEventListener("resize", () => {
        clearTimeout(remember.t);
        remember.t = setTimeout(remember, 400);
      });
      return;
    }
    if (settings[KEY]) watchBets();
    onChange(KEY, (on) => {
      if (on) watchBets();
      else closePop();
    });
    setInterval(() => {
      views.forEach((v) => v.tick());
      checkLimits();
      if (settings.sessionLimits && settings.limitMoney > 0 && session.running) loadPrices();
    }, 1000);
    loadPrices();
    limitsHit = (await ext.storage.local.get("sessionLimitsHit").catch(() => ({}))).sessionLimitsHit || [];
    const { sessionPop } = await ext.storage.local.get("sessionPop").catch(() => ({}));
    if (settings[KEY] && sessionPop?.open) openPop();
  });

  addRow("money", () =>
    nest(
      KEY,
      switchRow(
        KEY,
        "Session tracker",
        { short: "Your profit and loss from Start to Stop.", full: "Count your bets from Start to Stop, across tabs and reloads: wagered and profit/loss per coin and game, TOK separately, and one combined total." }
      ),
      [() => createView().node],
      "Tracker"
    ),
    10
  );

  addRow("money", () => {
    const money = numberRow("limitMoney", () => `Coins lost (${settings.priceCurrency})`, "All real coins together, at today's prices.", { step: 0.01 });
    onChange("priceCurrency", money.refresh);
    return nest(
      "sessionLimits",
      switchRow("sessionLimits", "Session limits", {
        short: "Tells you when you hit your loss or time limit.",
        full: "Set a loss or time limit for a whole tracked session, over every game, not just one Auto-Bet. You get an alert when you reach it, and it can stop the Auto-Bet. Needs the Session tracker running; Reset starts the count again.",
      }),
      [
        numberRow("limitTok", "Tokens lost", "TOK down since the session started."),
        money,
        numberRow("limitMinutes", "Minutes played", "While the Session tracker runs."),
        switchRow("limitStop", "Stop the Auto-Bet", "Presses Bitvest's own Stop when you reach a limit."),
      ]
    );
  }, 12);
})();
