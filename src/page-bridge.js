// Bitvest Plus page helper. Runs in the page's own JavaScript world (the
// manifest's "world": "MAIN"), because only there can it use Bitvest's jQuery.
// It does these things for the extension's other scripts, and only when asked:
// - reads the exact convert amounts Bitvest stored on each .exchange-button;
// - runs a chat command (like "/tip name") through Bitvest's own hidden chat
//   form, #nullChat, the same way the site's Friends-list tip button does;
// - after the tip button opened the tip form, reports a tip Bitvest confirmed;
// - after Quest Auto-Start clicked Start, reports Bitvest's answer;
// - passes on the quest times in Bitvest's regular updates (questtimes.js);
// - reports your bets from Bitvest's own bet feed, for the session tracker;
// - gives our hover text Bitvest's own tooltips (Bootstrap's, as Bitvest sets
//   them up), built on first hover just as Bitvest builds its own.
//
// Messages are JSON strings on document events, which cross between the
// page's world and the extension's in both Chrome and Firefox.
(() => {
  "use strict";

  if (window.__bvplusBridge) return;
  window.__bvplusBridge = true;

  document.addEventListener("bvplus:convert-request", () => {
    let reply = { ok: false };
    try {
      const $ = window.jQuery;
      const slider = document.getElementById("exchange-tokens");
      const coins = {};
      if (typeof $ === "function" && slider) {
        for (const button of document.querySelectorAll(".exchange-button[data-exchange]")) {
          const quantity = Number($(button).data("quantity"));
          if (Number.isFinite(quantity)) coins[button.dataset.exchange] = quantity;
        }
        reply = { ok: Object.keys(coins).length > 0, tokens: Number(slider.value), coins };
      }
    } catch {
      reply = { ok: false };
    }
    document.dispatchEvent(new CustomEvent("bvplus:convert-data", { detail: JSON.stringify(reply) }));
  });

  // ------------------------------------------------------------ chat commands
  // Bitvest sends a form when Enter is pressed in it, so we fill #nullChat
  // and press Enter there through jQuery. A form that's still sending is
  // skipped by Bitvest, so wait for it.
  function chatCommand(text, tries = 10) {
    const $ = window.jQuery;
    const form = document.getElementById("nullChat");
    const input = form?.querySelector("input[name='message']");
    if (typeof $ !== "function" || !input) return false;
    if ($(form).data("bv-sending")) {
      if (tries > 0) setTimeout(() => chatCommand(text, tries - 1), 500);
      return true;
    }
    const before = input.value;
    $(input).val(text);
    $(input).trigger($.Event("keydown", { keyCode: 13, which: 13 }));
    // After a /pm, Bitvest leaves "/pm Name " in the chat box, so your next
    // chat message would go to them too: put back what was there before.
    if (/^\/pm /i.test(text))
      setTimeout(() => {
        if (/^\/pm \S+ $/i.test(input.value)) $(input).val(before);
      }, 1500);
    return true;
  }

  // Tips: only once the extension's tip button opened the form, and only for
  // a send that started while our note (#bvplus-tip-note) was in that form.
  let tipArmed = false;
  const pending = new WeakMap(); // jqXHR -> what the form said when it was sent
  function watchTips() {
    const $ = window.jQuery;
    if (watchTips.done || typeof $ !== "function" || typeof $(document).ajaxSend !== "function") return;
    watchTips.done = true;
    const fields = (data) => (typeof data === "string" ? new URLSearchParams(data) : new URLSearchParams());
    $(document).ajaxSend((e, xhr, opts) => {
      const f = fields(opts?.data);
      if (!tipArmed || f.get("act") !== "send_tip") return;
      const note = document.getElementById("bvplus-tip-note");
      pending.set(xhr, {
        ours: !!note,
        thanks: !!note?.querySelector("input[type=checkbox]")?.checked,
        message: note?.dataset.message || "",
        username: f.get("username") || "",
        currency: f.get("currency") || "",
        quantity: f.get("quantity") || "",
        rainbot: f.get("rainbot") === "1" || f.get("credit") === "1",
      });
    });
    $(document).ajaxSuccess((e, xhr, opts, reply) => {
      const sent = pending.get(xhr);
      if (!sent) return;
      pending.delete(xhr);
      const ok = reply && reply.success && reply.success !== -1 && reply.success !== "-1";
      if (!ok || !sent.ours) return;
      tipArmed = false;
      document.dispatchEvent(new CustomEvent("bvplus:tip-sent", { detail: JSON.stringify(sent) }));
    });
  }

  // Quests: Quest Auto-Start asks just before it clicks Start, and gets
  // Bitvest's reply to that start_quest request (success and message).
  let questArmed = false;
  function watchQuests() {
    const $ = window.jQuery;
    if (watchQuests.done || typeof $ !== "function" || typeof $(document).ajaxSuccess !== "function") return;
    watchQuests.done = true;
    const isQuest = (opts) =>
      typeof opts?.data === "string" && new URLSearchParams(opts.data).get("act") === "start_quest";
    const report = (reply) => {
      questArmed = false;
      document.dispatchEvent(new CustomEvent("bvplus:quest-reply", { detail: JSON.stringify(reply) }));
    };
    $(document).ajaxSuccess((e, xhr, opts, reply) => {
      if (!questArmed || !isQuest(opts)) return;
      const ok = !!(reply && reply.success && reply.success !== -1 && reply.success !== "-1");
      const msg = Array.isArray(reply?.msg) ? reply.msg[0] : reply?.msg;
      report({ ok, msg: typeof msg === "string" ? msg.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "" });
    });
    $(document).ajaxError((e, xhr, opts) => {
      if (questArmed && isQuest(opts)) report({ ok: false, msg: "no answer from Bitvest" });
    });
  }
  document.addEventListener("bvplus:quest-watch", () => {
    watchQuests();
    questArmed = true;
  });

  // How long your quests have left, in seconds, from any update of Bitvest's
  // that says so; null once an update says nobody is logged in.
  function watchQuestTimes(tries = 20) {
    const $ = window.jQuery;
    if (watchQuestTimes.done) return;
    if (typeof $ !== "function" || typeof $(document).ajaxSuccess !== "function") {
      if (tries > 0) setTimeout(() => watchQuestTimes(tries - 1), 1000);
      return;
    }
    watchQuestTimes.done = true;
    $(document).ajaxSuccess((e, xhr, opts, reply) => {
      const data = reply?.data;
      if (!data || typeof data !== "object") return;
      const tell = (times) => document.dispatchEvent(new CustomEvent("bvplus:quest-times", { detail: JSON.stringify(times) }));
      if ("self-user-id" in data && !(Number(data["self-user-id"]) > 0)) return tell(null);
      const times = data["quest-seconds"];
      if (Array.isArray(times) && times.length >= 2 && times.slice(0, 2).every((n) => Number.isFinite(n))) tell(times.slice(0, 2));
    });
  }
  document.addEventListener("bvplus:quest-times-watch", () => watchQuestTimes());

  // Your bets, for the session tracker and Quest assist's total: Bitvest keeps your recent bets in
  // result_store.self (newest last), one array per bet:
  //   [game, user, coin, bet per line, lines (0 = 1), payout, id, ...]
  // Rows Bitvest's server sent name the coin "tok", "btc", …; rows for bets
  // played on this page say "tokens", "bitcoins", … (and end differently, so
  // the id is only ever read from its own place).
  // Coins are in coin units; TOK in hundred-millionths, like satoshis.
  // Once asked, we report every bet there at first (the tracker skips the
  // ones it has already counted), then each new one, once a second.
  const COIN_CODES = { tokens: "tok", bitcoins: "btc", ethers: "eth", litecoins: "ltc", dogecoins: "doge", bcash: "bch", "bitcoin cash": "bch" };
  const betId = (r) => (/^[1-9]\d*$/.test(String(r[6])) ? String(r[6]) : "");
  let betsTimer = 0;
  const reported = new Set();
  function reportBets() {
    const self = window.result_store?.self;
    if (!Array.isArray(self)) return;
    const bets = [];
    for (const r of self) {
      if (!Array.isArray(r)) continue;
      const id = betId(r);
      const key = `${r[0]}:${id}`;
      if (!id || reported.has(key)) continue;
      reported.add(key);
      const lines = Math.max(1, Number(r[4]) || 0);
      const bet = Number(r[3]) * lines;
      const payout = Number(r[5]);
      if (!Number.isFinite(bet) || !Number.isFinite(payout)) continue;
      const coin = String(r[2]).toLowerCase();
      bets.push({ game: String(r[0]), coin: COIN_CODES[coin] || coin, bet, payout, id });
    }
    if (bets.length) document.dispatchEvent(new CustomEvent("bvplus:bets", { detail: JSON.stringify(bets) }));
  }
  document.addEventListener("bvplus:bets-watch", () => {
    reportBets(); // asked again: anything new, without waiting for the next look
    if (betsTimer) return;
    betsTimer = setInterval(reportBets, 1000);
  });
  // The current newest bet id per game, so a new session starts after them.
  document.addEventListener("bvplus:bets-baseline", () => {
    const max = {};
    for (const r of window.result_store?.self || []) {
      if (!Array.isArray(r)) continue;
      const id = Number(betId(r));
      if (id) max[r[0]] = Math.max(max[r[0]] || 0, id);
    }
    document.dispatchEvent(new CustomEvent("bvplus:bets-baseline-data", { detail: JSON.stringify(max) }));
  });

  // ----------------------------------------------------------------- tooltips
  const TOOLTIP = "[data-bvplus-tooltip]";
  function tooltipFor(e) {
    const $ = window.jQuery;
    if (typeof $ !== "function" || typeof $.fn?.tooltip !== "function") return; // plain titles stay
    const node = e.target?.closest?.(TOOLTIP);
    if (!node || $(node).data("bs.tooltip") || !node.getAttribute("title")) return;
    try {
      $(node).tooltip({ container: "body", trigger: "hover focus" });
      const from = e.relatedTarget;
      if (e.type === "mouseover" && from && node.contains(from)) return;
      $(node).data("bs.tooltip")?.enter($.Event(e.type === "focusin" ? "focusin" : "mouseenter", { currentTarget: node }));
    } catch {}
  }
  // A click usually hides or replaces what was clicked (menus, popups), so
  // don't leave its tooltip floating.
  function hideTooltip(e) {
    const $ = window.jQuery;
    const node = e.target?.closest?.(TOOLTIP);
    if (node && typeof $ === "function" && $(node).data("bs.tooltip")) {
      try {
        $(node).tooltip("hide");
      } catch {}
    }
  }
  document.addEventListener("mouseover", tooltipFor, true);
  document.addEventListener("focusin", tooltipFor, true);
  document.addEventListener("click", hideTooltip, true);

  document.addEventListener("bvplus:chat-command", (e) => {
    let req = {};
    try {
      req = JSON.parse(e.detail);
    } catch {}
    if (typeof req.text !== "string") return;
    if (req.tip) {
      watchTips();
      tipArmed = true;
    }
    chatCommand(req.text);
  });
})();
