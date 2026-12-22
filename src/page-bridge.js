// Bitvest Plus page helper. Runs in the page's own JavaScript world (the
// manifest's "world": "MAIN"), because that's the only place Bitvest's jQuery
// data can be read. It is read-only: it answers requests from the extension's
// other scripts with the exact convert amounts Bitvest stored on each
// .exchange-button, and changes nothing on the page.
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
})();
