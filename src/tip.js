// Bitvest Plus: a "Tip the author" button in the Plus panel's title bar, next
// to Patreon. It opens Bitvest's own tip form ("/tip DarkneSS") and leaves the
// rest to you: currency, amount, PIN and the Send button are all Bitvest's.
//
// We add a note to that form with a "Send a thank-you PM" box, and a choice of
// the default message or your own (all remembered). If the box is ticked and
// Bitvest confirms the tip to DarkneSS, we send one PM from you to CttCJim and
// DarkneSS with "/pm CttCJim,DarkneSS ...", by itself. The page helper
// (page-bridge.js) runs both commands and reports the confirmed tip, with the
// message the form had when it was sent.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, set, onChange, el, switchRow, addRow, corner, modal } = B;

  const TIP_TO = "DarkneSS";
  const THANK = ["CttCJim", "DarkneSS"];
  const FORM_WAIT_MS = 8000;

  define("tipThanks", true);
  define("tipThanksMode", "default"); // or "custom"
  define("tipThanksText", "");

  const MAX_MESSAGE = 200;
  const defaultMessage = (amount) => `I just tipped you${amount ? " " + amount : ""} from Bitvest Plus!`;
  // One line, no leading "/" (so it can't become a chat command), not too long.
  const cleanMessage = (text) =>
    String(text || "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^\/+\s*/, "")
      .slice(0, MAX_MESSAGE);

  const COIN_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="19" text-anchor="middle" font-size="21" font-weight="700" font-family="Arial, sans-serif">\u20bf</text></svg>';

  const command = (text, tip = false) =>
    document.dispatchEvent(new CustomEvent("bvplus:chat-command", { detail: JSON.stringify({ text, tip }) }));

  const loggedIn = () => document.body.classList.contains("logged-in");

  function openTip() {
    if (!loggedIn() || !document.getElementById("nullChat")) {
      modal({ title: "Tip the author", body: el("p", { textContent: "Log in to Bitvest to send a tip." }) });
      return;
    }
    command(`/tip ${TIP_TO}`, true);
    const until = Date.now() + FORM_WAIT_MS;
    (function addNote() {
      const user = document.querySelector("#info-box #tip-username");
      if (user && user.value.toLowerCase() === TIP_TO.toLowerCase()) return placeNote(user.form);
      if (Date.now() < until) setTimeout(addNote, 150);
    })();
  }

  function placeNote(form) {
    if (!form || form.querySelector("#bvplus-tip-note")) return;
    const box = el("input", { type: "checkbox", checked: settings.tipThanks });
    const mode = el("select", { className: "side-input input-sm bvplus-select bvplus-tip-mode" });
    mode.append(el("option", { value: "default", textContent: "Default message" }), el("option", { value: "custom", textContent: "My own message" }));
    mode.value = settings.tipThanksMode === "custom" ? "custom" : "default";
    const text = el("input", {
      type: "text",
      maxLength: MAX_MESSAGE,
      placeholder: "Your message",
      className: "side-input input-sm bvplus-tip-text",
      value: settings.tipThanksText || "",
    });
    const preview = el("div", { className: "bvplus-tip-preview" });
    const amount = () => {
      const q = (form.querySelector("[name=quantity]")?.value || "").trim();
      const c = (form.querySelector("[name=currency]")?.value || "").toUpperCase();
      return q ? [q, c].filter(Boolean).join(" ") : "";
    };
    const note = el(
      "div",
      { id: "bvplus-tip-note", className: "bvplus-tip-note" },
      el("div", { textContent: "Thank you for supporting Bitvest Plus! \u2764" }),
      el(
        "label",
        { className: "bvplus-tip-thanks" },
        box,
        el("span", { textContent: ` Send a thank-you PM: after the tip goes through, Bitvest Plus sends it from you to ${THANK.join(" and ")} by itself.` })
      ),
      el("div", { className: "bvplus-tip-message" }, mode, text, preview)
    );
    // The custom message the PM will carry, or "" for the default one; the
    // page helper reads it off the note when the tip is sent.
    const paint = () => {
      const custom = mode.value === "custom";
      text.hidden = !custom;
      preview.hidden = custom;
      preview.textContent = `"${defaultMessage(amount())}"`;
      mode.disabled = text.disabled = !box.checked;
      note.dataset.message = custom ? cleanMessage(text.value) : "";
    };
    box.addEventListener("change", () => {
      set("tipThanks", box.checked);
      paint();
    });
    mode.addEventListener("change", () => {
      set("tipThanksMode", mode.value);
      paint();
      if (mode.value === "custom") text.focus();
    });
    text.addEventListener("input", () => {
      set("tipThanksText", text.value);
      paint();
    });
    form.addEventListener("input", paint); // amount and currency, for the preview
    form.addEventListener("change", paint);
    paint();
    const send = form.querySelector("button.submit");
    send ? send.before(note) : form.append(note);
  }

  document.addEventListener("bvplus:tip-sent", (e) => {
    let tip = {};
    try {
      tip = JSON.parse(e.detail);
    } catch {}
    if (!tip.ours || !tip.thanks || tip.rainbot) return;
    if (String(tip.username).toLowerCase() !== TIP_TO.toLowerCase()) return;
    const amount = [tip.quantity, String(tip.currency).toUpperCase()].filter(Boolean).join(" ");
    command(`/pm ${THANK.join(",")} ${cleanMessage(tip.message) || defaultMessage(amount)}`);
  });

  corner.push(() => {
    const button = el("button", {
      type: "button",
      className: "bvplus-icon-link bvplus-tip",
    });
    B.hint(button, `Tip the author (opens Bitvest's tip form for ${TIP_TO})`);
    button.dataset.placement = "bottom"; // title bar: tooltip below, not off screen
    button.setAttribute("aria-label", "Tip the author");
    button.innerHTML = COIN_SVG;
    button.addEventListener("click", openTip); // always shown
    return button;
  });
})();
