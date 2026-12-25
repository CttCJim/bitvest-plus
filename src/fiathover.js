// Bitvest Plus: Values on hover. Point at a coin amount on Bitvest and a small
// popup says what it's worth in your currency (Convert Comparison's price
// source and currency). It covers:
// - chat: rains, tips and shared bets, where Bitvest puts each amount in a
//   .chat-internal-<coin> span; the bet link itself (what it paid and made);
//   and amounts people type, like "0.01 ltc";
// - your wallet, investments and session stats ("0.0037 BTC" in one element);
// - the bet feed, the profile and bet result popups, whose amounts have the
//   coin elsewhere (an icon, a heading or the popup's own currency picker).
// TOK has no market price, so it's valued at Bitvest's best convert rate for
// that many TOK. Prices are only asked for when you point at an amount.
//
// Bitvest's profile and result popups are modal <dialog>s, which cover
// everything else on the page, so ours is a popover (it goes above them).
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, settings, define, onChange, el, switchRow, addRow, onStart } = B;

  const KEY = "fiatHover";
  define(KEY, true);

  const PRICE_MAX_AGE_MS = 60 * 1000;
  const RETRY_MS = 30 * 1000; // after a price request fails

  // ------------------------------------------------------ reading an amount

  const COIN_OF = {
    btc: "BTC", bitcoin: "BTC", bitcoins: "BTC", eth: "ETH", ether: "ETH", ethers: "ETH", ltc: "LTC", litecoin: "LTC",
    litecoins: "LTC", bch: "BCH", bcash: "BCH", doge: "DOGE", dogecoin: "DOGE", dogecoins: "DOGE", tok: "TOK", token: "TOK",
    tokens: "TOK",
  };
  const NUM = String.raw`[+\-−]?(?:\d[\d,]*(?:\.\d+)?|\.\d+)`;
  const UNIT = "btc|eth|ltc|bch|doge|tok|tokens?|satoshis?|sats?";
  const AMOUNT = new RegExp(String.raw`(${NUM})(\s*[kmb](?=\s))?\s*(${UNIT})(?![a-z])`, "gi");
  const ONLY_AMOUNT = new RegExp(String.raw`^[^\d]{0,24}?(${NUM})()\s*(${UNIT})(?![a-z])[^\d]{0,12}$`, "i");
  const BARE = new RegExp(String.raw`^\s*(${NUM})\s*$`);

  const number = (s) => Number(s.replace(/,/g, "").replace("−", "-"));
  function amount(num, unit, suffix = "") {
    let n = number(num) * ({ k: 1e3, m: 1e6, b: 1e9 }[suffix.trim().toLowerCase()] || 1);
    if (!Number.isFinite(n)) return null;
    if (/^sat/i.test(unit)) return { n: n / 1e8, coin: "BTC" };
    const coin = COIN_OF[unit.toLowerCase()];
    return coin ? { n, coin } : null;
  }
  const textOf = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();
  const bare = (node, coin) => {
    const m = coin && BARE.exec(textOf(node));
    return m ? amount(m[1], coin) : null;
  };

  // The text position under the pointer.
  function caretAt(x, y) {
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      return p && { node: p.offsetNode, at: p.offset };
    }
    const r = document.caretRangeFromPoint?.(x, y);
    return r && { node: r.startContainer, at: r.startOffset };
  }

  // An amount in plain chat text, if the pointer is right on it. In RainBot's
  // rain lines ("@a won 26,965, @b 9,991") the bare numbers are TOK.
  function typedAmount(msg, x, y) {
    const caret = caretAt(x, y);
    if (caret?.node?.nodeType !== 3 || !msg.contains(caret.node) || caret.node.parentElement.closest(".chat-time, .pm-participants")) return null;
    const text = caret.node.data;
    const under = (m, from, length) => {
      const range = document.createRange();
      range.setStart(caret.node, from);
      range.setEnd(caret.node, from + length);
      return [...range.getClientRects()].find((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) || null;
    };
    for (const m of text.matchAll(AMOUNT)) {
      if (/[\w.#]/.test(text[m.index - 1] || "")) continue; // part of a word or a bet id
      const rect = under(m, m.index, m[0].length);
      if (rect) return { rect, parts: [{ ...amount(m[1], m[3], m[2]) }] };
    }
    if ((msg.dataset.chatAuthor || "").toLowerCase() === "rainbot" && /\bwon\b/i.test(msg.textContent)) {
      for (const m of text.matchAll(/(@[\w.-]+\s+(?:won\s+)?)(\d[\d,]*(?:\.\d+)?)/g)) {
        const rect = under(m, m.index + m[1].length, m[2].length);
        if (rect) return { rect, parts: [amount(m[2], "TOK")] };
      }
    }
    return null;
  }

  // A shared bet's link: what the line after it says it paid and made.
  function sharedBet(link) {
    const line = link.closest(".chat-coin-rich");
    if (!line) return null;
    let text = "";
    for (let n = link.nextSibling; n && !(n.nodeType === 1 && n.matches("a[href^='#result,']")); n = n.nextSibling) text += n.textContent;
    const paid = new RegExp(String.raw`Paid\s+(${NUM})\s*(${UNIT})(?![a-z])`, "i").exec(text);
    if (!paid) return null;
    const parts = [{ ...amount(paid[1], paid[2]), label: "Paid" }];
    const made = new RegExp(String.raw`(${NUM})\s+(profit|loss)\b`, "i").exec(text);
    if (made) parts.push({ ...amount(made[1], paid[2]), label: made[2].toLowerCase() });
    return { node: link, parts };
  }

  function chatAmount(target, msg, x, y) {
    const span = target.closest('[class*="chat-internal-"]');
    const coin = span && COIN_OF[/\bchat-internal-(\w+)/.exec(span.className)?.[1]];
    if (coin) {
      // "24,007.04" and " tokens" can be two spans of the same colour.
      const node = /\d/.test(span.textContent) ? span : span.previousElementSibling;
      const m = node?.className === span.className && new RegExp(NUM).exec(node.textContent);
      if (m) return { node, parts: [amount(m[0], coin)] };
    }
    const link = target.closest('a[href^="#result,"]');
    if (link) return sharedBet(link);
    return typedAmount(msg, x, y);
  }

  // Bitvest's profile and bet result popups (#bv-player-profile).
  function popupAmount(target, popup) {
    const picked = popup.querySelector(".pp-coin select")?.value;
    const shown = textOf(popup.querySelector(".gr-amount")).split(" ").pop();
    const coin = picked || (COIN_OF[shown.toLowerCase()] ? shown : null);
    const cell = target.closest(".pp-cell");
    if (cell) {
      if (!/^(wagered|won|profit|bet|total bet|paid|payout|win|loss)\b/i.test(textOf(cell.querySelector(".pp-label")))) return null;
      const node = cell.querySelector(".pp-value");
      const got = bare(node, coin);
      return got && { node, parts: [got] };
    }
    const node = target.closest(".pp-games td:last-child, .pp-line > strong, .gr-row > .pp-gain, .gr-row > .pp-loss");
    const got = node && bare(node, coin);
    return got && { node, parts: [got] };
  }

  // One row of the bet feed: bet, paid and profit are its last three cells,
  // and the coin is an icon in the first.
  function feedAmount(target, row) {
    const cell = target.closest(".result-cell");
    const cells = [...row.querySelectorAll(":scope > .result-cell")];
    if (!cell || cells.length < 5 || cells.indexOf(cell) < cells.length - 3) return null;
    const icon = row.querySelector('i[class*="cur-"]');
    const got = bare(cell, /\bcur-(\w+)/.exec(icon?.className || "")?.[1]);
    return got && { node: cell, parts: [got] };
  }

  const BALANCE = ".balance, .token-balance, [class*='balance-']";
  function pageAmount(target) {
    // Inside a game only the balance: popups over the bet buttons and prize
    // tables would get in the way of playing.
    if (target.closest(".game") && !target.closest(BALANCE)) return null;
    if (target.closest("button, input, select, textarea, [contenteditable]") && !target.closest(BALANCE)) return null;
    for (let node = target, i = 0; node && node !== document.body && i < 3; node = node.parentElement, i++) {
      if (node.textContent.length > 200) break;
      const m = ONLY_AMOUNT.exec(textOf(node));
      const got = m && amount(m[1], m[3]);
      if (got) return { node, parts: [got] };
    }
    const node = target.closest(BALANCE);
    const own = /\bbalance-(\w+)/.exec(node?.className || "")?.[1];
    const got = node && bare(node, node.matches(".token-balance") ? "tok" : COIN_OF[own] ? own : node.matches(".balance") ? "btc" : null);
    return got && { node, parts: [got] };
  }

  // What's under the pointer: { node or rect, parts: [{ n, coin, label }] }.
  function find(target, x, y) {
    if (!(target instanceof Element)) return null;
    const msg = target.closest(".chat-container .msg");
    if (msg) return chatAmount(target, msg, x, y);
    const popup = target.closest("#bv-player-profile");
    if (popup) return popupAmount(target, popup) || pageAmount(target);
    const row = target.closest(".result-row");
    if (row) return feedAmount(target, row);
    return pageAmount(target);
  }

  // ----------------------------------------------------------------- prices

  let prices = null;
  let priceError = "";
  let triedAt = 0;
  let loading = false;
  const wanted = () => prices && prices.source === settings.priceSource && prices.currency === settings.priceCurrency;

  async function loadPrices() {
    if (loading || (wanted() && Date.now() - prices.at < PRICE_MAX_AGE_MS)) return;
    if (priceError && Date.now() - triedAt < RETRY_MS) return;
    loading = true;
    triedAt = Date.now();
    try {
      const reply = await ext.runtime.sendMessage({ type: "prices", source: settings.priceSource, currency: settings.priceCurrency });
      if (reply?.ok) {
        prices = reply;
        priceError = "";
      } else priceError = reply?.error || "no answer";
    } catch (err) {
      priceError = String(err?.message || err);
    } finally {
      loading = false;
    }
    refresh();
  }

  let convertedTo = ""; // the coin TOK was valued in, by the last valueText calls
  function valueText({ n, coin, label }) {
    const cur = settings.priceCurrency;
    let text;
    if (coin === "TOK") {
      const best = B.convert.bestForTok(Math.abs(n), prices.prices);
      if (!best) return null;
      text = B.convert.formatMoney(Math.sign(n) * best.value, cur);
      if (n) convertedTo = best.coin;
    } else {
      if (coin === cur) return null;
      text = B.convert.formatMoney(n * prices.prices[coin], cur);
    }
    return `${label ? `${label} ` : ""}≈ ${text}`;
  }

  // ------------------------------------------------------------------ popup

  const tip = el("div", { className: "bvplus-fiat-tip" });
  tip.setAttribute("role", "tooltip");
  tip.setAttribute("popover", "manual");
  let shown = null; // what `find` gave for the open popup
  let pointer = null; // last mouse position
  let timer = 0;

  function hide() {
    shown = null;
    clearInterval(timer);
    timer = 0;
    if (tip.isConnected) tip.remove();
  }

  function show(found) {
    const sameSpot = shown && found.node && shown.node === found.node && tip.isConnected;
    shown = found;
    if (found.parts.some((p) => p.coin === "TOK")) B.convert.request();
    loadPrices();
    convertedTo = "";
    const lines = wanted()
      ? found.parts.map(valueText).filter(Boolean)
      : priceError && !loading
        ? ["No price right now"]
        : ["Getting price…"];
    // Your currency is this very coin, or there's no convert rate for TOK.
    if (!lines.length) return hide();
    const text = lines.join(" · ") + (convertedTo ? ` if converted to ${convertedTo}` : "");
    if (tip.textContent !== text) tip.textContent = text;
    if (!sameSpot) {
      // Re-added each time, so it's above any popup opened since.
      tip.remove();
      document.body.append(tip);
      tip.showPopover?.();
    }
    const r = found.rect || found.node.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    tip.style.left = `${Math.max(4, Math.min(innerWidth - w - 4, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${r.top - h - 5 >= 0 ? r.top - h - 5 : r.bottom + 5}px`;
    // The amount can change, or its feed row or chat line move, under a still pointer.
    timer ||= setInterval(refresh, 1000);
  }

  function refresh() {
    if (!shown || !pointer) return;
    look(document.elementFromPoint(pointer.x, pointer.y));
  }

  // Scrolled under a still pointer.
  let scrolling = 0;
  const scrolled = () => {
    if (shown) scrolling ||= requestAnimationFrame(() => {
      scrolling = 0;
      refresh();
    });
  };

  function look(target) {
    const found = settings[KEY] && target ? find(target, pointer.x, pointer.y) : null;
    if (found) show(found);
    else if (shown) hide();
  }

  let frame = 0;
  let lastTarget = null;
  function moved(e) {
    pointer = { x: e.clientX, y: e.clientY };
    const target = e.target;
    // Only typed chat text depends on where in the element the pointer is.
    if (target === lastTarget && !target.closest?.(".chat-container .msg")) return;
    lastTarget = target;
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      look(lastTarget);
    });
  }
  const left = () => {
    lastTarget = null;
    hide();
  };

  function apply() {
    const change = settings[KEY] ? "addEventListener" : "removeEventListener";
    document[change]("mousemove", moved, { passive: true });
    document.documentElement[change]("mouseleave", left);
    document[change]("scroll", scrolled, { capture: true, passive: true });
    document[change]("pointerdown", left, { capture: true, passive: true });
    if (!settings[KEY]) left();
  }
  onStart(apply);
  onChange(KEY, apply);
  for (const k of ["priceSource", "priceCurrency"]) onChange(k, () => (priceError = ""));

  addRow(
    "money",
    () =>
      switchRow(
        KEY,
        "Values on hover",
        { short: "Point at a coin amount to see its value.", full: "Point at a coin amount (your wallet and stats, rains, tips and bets in chat, the bet feed) to see it in your currency. Currency and Price source are below." }
      ),
    20
  );
})();
