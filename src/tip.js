// Bitvest Plus: a "Tip the author" button in the Plus panel's title bar, next
// to Patreon. It opens Bitvest's own tip form ("/tip DarkneSS") and leaves the
// rest to you: currency, amount, PIN and the Send button are all Bitvest's.
//
// We add a note to that form with a "Send a thank-you PM" box (remembered).
// If it's ticked and Bitvest confirms the tip to DarkneSS, we send one PM from
// you to CttCJim and DarkneSS with "/pm CttCJim,DarkneSS ...". The page helper
// (page-bridge.js) runs both commands and reports the confirmed tip.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, set, onChange, el, switchRow, addRow, corner, modal } = B;

  const TIP_TO = "DarkneSS";
  const THANK = ["CttCJim", "DarkneSS"];
  const FORM_WAIT_MS = 8000;

  define("tipButton", true);
  define("tipThanks", true);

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
    box.addEventListener("change", () => set("tipThanks", box.checked));
    const note = el(
      "div",
      { id: "bvplus-tip-note", className: "bvplus-tip-note" },
      el("div", { textContent: "Thank you for supporting Bitvest Plus! \u2764" }),
      el(
        "label",
        { className: "bvplus-tip-thanks" },
        box,
        el("span", { textContent: ` Send a thank-you PM: after the tip goes through, Bitvest Plus sends a PM from you to ${THANK.join(" and ")}.` })
      )
    );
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
    command(`/pm ${THANK.join(",")} I just tipped you${amount ? " " + amount : ""} from Bitvest Plus!`);
  });

  corner.push(() => {
    const button = el("button", {
      type: "button",
      className: "bvplus-icon-link bvplus-tip",
    });
    B.hint(button, `Tip the author (opens Bitvest's tip form for ${TIP_TO})`);
    button.setAttribute("aria-label", "Tip the author");
    button.innerHTML = COIN_SVG;
    button.addEventListener("click", openTip);
    const show = () => (button.hidden = !settings.tipButton);
    show();
    onChange("tipButton", show);
    return button;
  });

  addRow("settings", () =>
    switchRow("tipButton", "Tip button", `A \u20bf button by Patreon that opens Bitvest's tip form for ${TIP_TO}, the author.`), 80
  );
})();
