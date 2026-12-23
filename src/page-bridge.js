// Bitvest Plus page helper. Runs in the page's own JavaScript world (the
// manifest's "world": "MAIN"), because only there can it use Bitvest's jQuery.
// It does these things for the extension's other scripts, and only when asked:
// - reads the exact convert amounts Bitvest stored on each .exchange-button;
// - runs a chat command (like "/tip name") through Bitvest's own hidden chat
//   form, #nullChat, the same way the site's Friends-list tip button does;
// - after the tip button opened the tip form, reports a tip Bitvest confirmed;
// - after Quest Auto-Start clicked Start, reports Bitvest's answer;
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
    $(input).val(text);
    $(input).trigger($.Event("keydown", { keyCode: 13, which: 13 }));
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
