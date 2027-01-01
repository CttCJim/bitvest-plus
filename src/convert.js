// Bitvest Plus: Convert Comparison. On the Account tab, Bitvest converts TOK
// to BTC, ETH, LTC, BCH or DOGE. This works out which is worth the most in
// the user's currency:
// - a green glow on the best convert button and a red outline on the worst
//   (Bitvest's own tier colours stay as they are), with values in tooltips,
// - a "Compare converts" row under Exchange opening a popup with all five
//   values and a slider to compare at every exchange amount.
//
// Bitvest computes each button's amount as rate x TOK x a size multiplier
// and keeps the exact figure in jQuery data, which only page-bridge.js (in
// the page's own world) can read. Prices come from the background script.
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, settings, define, onChange, el, switchRow, selectRow, addRow, onStart } = B;

  define("convertOn", false); // master switch
  BVPlus.requires("convertOn", [
    [".exchange-button[data-exchange]", "the convert buttons"],
    ["#exchange-tokens", "the convert slider"],
  ]);
  define("convertHighlight", true);
  define("convertButton", true);
  define("priceSource", "coingecko");
  define("priceCurrency", "USD");

  const COINS = ["BTC", "ETH", "LTC", "BCH", "DOGE"];
  const PRICE_REFRESH_MS = 60 * 1000;

  const SOURCES = [
    { value: "coingecko", label: "CoinGecko" },
    { value: "coinbase", label: "Coinbase" },
    { value: "kraken", label: "Kraken" },
  ];
  const CURRENCIES = [
    ["USD", "US dollar"], ["EUR", "Euro"], ["GBP", "British pound"], ["CAD", "Canadian dollar"],
    ["AUD", "Australian dollar"], ["NZD", "New Zealand dollar"], ["JPY", "Japanese yen"],
    ["CHF", "Swiss franc"], ["SEK", "Swedish krona"], ["NOK", "Norwegian krone"],
    ["DKK", "Danish krone"], ["PLN", "Polish złoty"], ["CZK", "Czech koruna"],
    ["TRY", "Turkish lira"], ["ZAR", "South African rand"], ["NGN", "Nigerian naira"],
    ["BRL", "Brazilian real"], ["MXN", "Mexican peso"], ["ARS", "Argentine peso"],
    ["INR", "Indian rupee"], ["MYR", "Malaysian ringgit"], ["IDR", "Indonesian rupiah"],
    ["PHP", "Philippine peso"], ["THB", "Thai baht"], ["VND", "Vietnamese đồng"],
    ["KRW", "South Korean won"], ["CNY", "Chinese yuan"], ["HKD", "Hong Kong dollar"],
    ["SGD", "Singapore dollar"], ["AED", "UAE dirham"],
    ["BTC", "Bitcoin"], ["ETH", "Ethereum"],
  ];
  const KRAKEN_CURRENCIES = ["USD", "EUR", "GBP", "AUD"]; // all five coins listed

  const sourceLabel = () => SOURCES.find((s) => s.value === settings.priceSource)?.label || settings.priceSource;
  const currencySupported = (code = settings.priceCurrency) =>
    settings.priceSource !== "kraken" || KRAKEN_CURRENCIES.includes(code);

  let data = null; // { tokens, coins: { BTC: amount, ... } } from the page
  let prices = null; // { source, currency, at, prices: { BTC: price, ... } }
  let priceError = "";
  let exchangeRow = null;
  let compareRow = null;
  let rowObserver = null;
  let priceTimer = 0;
  let openPopup = null; // re-render hook while the popup is open
  const status = el("span", { className: "bvplus-status" });

  const active = () => settings.convertOn && exchangeRow;

  // ------------------------------------------------------------ numbers

  // Bitvest's size multiplier (from its own code): more TOK, better rate.
  const multiplier = (n) => (n >= 1e6 ? 1.1 : n >= 75e4 ? 1.04 : n >= 5e5 ? 1 : n >= 25e4 ? 0.96 : n >= 1e5 ? 0.6 : 0.18333);
  const bonusPct = (n) => Math.round((multiplier(n) / 0.18333) * 100 - 100);

  // Does our multiplier table still match what Bitvest's slider label says?
  function tiersMatch() {
    const m = /\+(\d+)%/.exec(document.getElementById("exchange-tokens-label")?.textContent || "");
    return !m || !data || Number(m[1]) === bonusPct(data.tokens);
  }

  // Coin per TOK before the size multiplier, from the page's exact amounts.
  function baseRates() {
    if (!data?.tokens) return null;
    const k = data.tokens * multiplier(data.tokens);
    return Object.fromEntries(COINS.map((c) => [c, data.coins[c] / k]));
  }

  const amountsAt = (n) => {
    const rates = baseRates();
    return rates && Object.fromEntries(COINS.map((c) => [c, rates[c] * n * multiplier(n)]));
  };

  const valuesOf = (amounts) =>
    prices && amounts && Object.fromEntries(COINS.map((c) => [c, amounts[c] * prices.prices[c]]));

  function formatMoney(v, cur = prices?.currency || "USD") {
    if (!Number.isFinite(v)) return "?";
    if (cur === "BTC" || cur === "ETH") return `${trimNumber(v.toFixed(8))} ${cur}`;
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: cur,
        maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2,
        // A satoshi or two: 2 real digits rather than a plain 0.00.
        ...(v && Math.abs(v) < 0.001 ? { maximumFractionDigits: 12, maximumSignificantDigits: 2 } : {}),
      }).format(v);
    } catch {
      return `${v.toFixed(2)} ${cur}`;
    }
  }

  const trimNumber = (s) => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);
  const formatAmount = (x) => (x >= 1000 ? x.toLocaleString(undefined, { maximumFractionDigits: 2 }) : trimNumber(x.toPrecision(6)));
  const formatTok = (n) => (n >= 1e6 ? `${n / 1e6}M` : `${n / 1e3}K`);

  // ------------------------------------------------------- page + prices

  // page-bridge.js answers with the exact amounts Bitvest stored.
  document.addEventListener("bvplus:convert-data", (e) => {
    let reply;
    try {
      reply = JSON.parse(e.detail);
    } catch {
      return;
    }
    if (!reply?.ok || !(reply.tokens > 0)) return;
    const coins = {};
    for (const c of COINS) if (Number(reply.coins?.[c]) > 0) coins[c] = Number(reply.coins[c]);
    if (Object.keys(coins).length !== COINS.length) return;
    data = { tokens: reply.tokens, coins };
    render();
  });

  // For values on hover: the most `tok` TOK is worth, converted at Bitvest's
  // rate for that many (its lowest one below the 25K it takes to convert).
  function bestForTok(tok, coinPrices) {
    const amounts = amountsAt(tok);
    if (!amounts) return null;
    const coin = COINS.reduce((a, c) => (amounts[c] * coinPrices[c] > amounts[a] * coinPrices[a] ? c : a));
    return { coin, value: amounts[coin] * coinPrices[coin] };
  }
  B.convert = { formatMoney, bestForTok, request: () => requestData() };

  const requestData = () => document.dispatchEvent(new CustomEvent("bvplus:convert-request"));

  async function refreshPrices() {
    if (!settings.convertOn || document.hidden) return;
    if (!currencySupported()) {
      prices = null;
      priceError = `${settings.priceCurrency} isn't available from ${sourceLabel()}`;
      render();
      return;
    }
    let reply;
    try {
      reply = await ext.runtime.sendMessage({ type: "prices", source: settings.priceSource, currency: settings.priceCurrency });
    } catch (err) {
      reply = { ok: false, error: String(err?.message || err) };
    }
    if (reply?.ok) {
      prices = reply;
      priceError = "";
    } else {
      priceError = reply?.error || "no answer";
      // Keep old prices only if they're for what's selected now.
      if (prices && (prices.source !== settings.priceSource || prices.currency !== settings.priceCurrency)) prices = null;
    }
    render();
  }

  // --------------------------------------------------------------- render

  function showStatus() {
    if (!settings.convertOn) return status.replaceChildren();
    const src = sourceLabel();
    if (!exchangeRow) status.textContent = "Log in to Bitvest to use this (it works on the Account tab).";
    else if (priceError && !prices) status.textContent = `Prices unavailable from ${src}: ${priceError}`;
    else if (prices)
      status.textContent = `Prices from ${src} in ${prices.currency}, updated ${new Date(prices.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
    else status.textContent = "Getting prices…";
  }

  function paintButtons() {
    const buttons = exchangeRow ? [...exchangeRow.querySelectorAll(".exchange-button[data-exchange]")] : [];
    const values = active() && settings.convertHighlight ? valuesOf(data?.coins) : null;
    let best = null;
    let worst = null;
    if (values) {
      best = COINS.reduce((a, c) => (values[c] > values[a] ? c : a));
      worst = COINS.reduce((a, c) => (values[c] < values[a] ? c : a));
    }
    for (const b of buttons) {
      const c = b.dataset.exchange;
      b.classList.toggle("bvplus-convert-best", !!values && c === best && best !== worst);
      b.classList.toggle("bvplus-convert-worst", !!values && c === worst && best !== worst);
      if (values && values[c] !== undefined) {
        const less = ((values[best] - values[c]) / values[best]) * 100;
        B.hint(b, `≈ ${formatMoney(values[c])}` + (c === best ? " (best)" : ` (${less.toFixed(1)}% less than ${best})`));
        b.dataset.bvplusTitle = "1";
      } else if (b.dataset.bvplusTitle) {
        B.hint(b, "");
        delete b.dataset.bvplusTitle;
      }
    }
  }

  function placeCompareRow() {
    const want = active() && settings.convertButton;
    if (!want) {
      compareRow?.remove();
      return;
    }
    if (!compareRow) {
      const button = el("button", { type: "button", className: "side-input blue input-sm bvplus-compare-btn", textContent: "Compare converts" });
      button.addEventListener("click", openComparison);
      const help = B.hint(el("i", { className: "icon-help" }), "See what each convert is worth in your currency, at every exchange amount.");
      compareRow = el("tr", { className: "bvplus-compare-row" }, el("td", {}, "Compare ", help), el("td", {}, button));
    }
    if (compareRow.previousElementSibling !== exchangeRow) exchangeRow.after(compareRow);
  }

  function render() {
    // Our own class/title changes would re-trigger the observer; drop them.
    paintButtons();
    placeCompareRow();
    showStatus();
    rowObserver?.takeRecords();
    openPopup?.();
  }

  // ---------------------------------------------------------------- popup

  function openComparison() {
    const site = document.getElementById("exchange-tokens");
    const slider = el("input", {
      type: "range",
      className: "bvplus-compare-slider",
      min: site?.min || 25000,
      max: site?.max || 1000000,
      step: site?.step || 25000,
      value: data?.tokens || site?.value || 500000,
    });
    const amountLabel = el("span", { className: "bvplus-compare-amount" });
    const table = el("table", { className: "bvplus-compare-table" });
    const note = el("p", { className: "bvplus-assist-note bvplus-compare-note" });

    const draw = () => {
      const ok = tiersMatch();
      slider.disabled = !ok;
      if (!ok && data) slider.value = data.tokens;
      const n = Number(slider.value);
      amountLabel.replaceChildren(
        el("b", { textContent: `${formatTok(n)} TOK` }),
        ` · size bonus +${bonusPct(n)}%`
      );
      const amounts = amountsAt(n);
      const values = valuesOf(amounts);
      const order = values ? [...COINS].sort((a, b) => values[b] - values[a]) : COINS;
      const best = values && values[order[0]];
      table.replaceChildren(
        el("tr", {}, ...["Coin", "You get", "Worth", "vs best"].map((h) => el("th", { textContent: h }))),
        ...order.map((c, i) =>
          el(
            "tr",
            { className: values && i === 0 ? "bvplus-compare-best" : values && i === order.length - 1 ? "bvplus-compare-worst" : "" },
            el("td", { textContent: c }),
            el("td", { textContent: amounts ? formatAmount(amounts[c]) : "?" }),
            el("td", { textContent: values ? formatMoney(values[c]) : "?" }),
            el("td", {
              textContent: !values ? "" : i === 0 ? "best" : `−${formatMoney(best - values[c])} (${(((best - values[c]) / best) * 100).toFixed(1)}%)`,
            })
          )
        )
      );
      const src = sourceLabel();
      note.textContent = !data
        ? "Waiting for Bitvest's convert rates… open the Account tab if this doesn't change."
        : !ok
          ? "Bitvest's size bonus tiers seem to have changed, so only your current amount is shown."
          : prices
            ? `Prices from ${src} in ${prices.currency}, updated ${new Date(prices.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Bitvest's final amount uses the rate when the exchange is processed.`
            : `Prices unavailable from ${src}${priceError ? `: ${priceError}` : ""}. Amounts are still Bitvest's.`;
    };
    slider.addEventListener("input", draw);
    draw();
    openPopup = draw;
    requestData();

    const body = el("div", { className: "bvplus-compare-body" }, B.card({ name: amountLabel }, slider, table), note);
    B.modal({ title: "Convert Comparison", body, okLabel: "Done", onClose: () => (openPopup = null) });
  }

  // ---------------------------------------------------------------- start

  function enable() {
    exchangeRow = document.querySelector(".exchange-button[data-exchange]")?.closest("tr") || null;
    if (exchangeRow && !rowObserver) {
      // Bitvest rewrites the buttons whenever the slider moves or rates update.
      rowObserver = new MutationObserver(requestData);
      rowObserver.observe(exchangeRow, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    }
    requestData();
    setTimeout(requestData, 1500); // in case page-bridge.js loaded after us
    clearInterval(priceTimer);
    priceTimer = setInterval(refreshPrices, PRICE_REFRESH_MS);
    refreshPrices();
    render();
  }

  function disable() {
    rowObserver?.disconnect();
    rowObserver = null;
    clearInterval(priceTimer);
    render();
  }

  const apply = () => (settings.convertOn ? enable() : disable());
  onStart(apply);
  onChange("convertOn", apply);
  onChange("convertHighlight", render);
  onChange("convertButton", render);
  const repriced = () => {
    prices = null;
    priceError = "";
    render();
    refreshPrices();
  };
  onChange("priceSource", () => {
    currencyRow?.refresh();
    paintCurrencyHint();
    repriced();
  });
  onChange("priceCurrency", () => {
    paintCurrencyHint();
    repriced();
  });
  document.addEventListener("visibilitychange", () => !document.hidden && settings.convertOn && refreshPrices());

  // ------------------------------------------------------------ panel rows

  // The switch with its own options, then the currency and price source, which
  // Values on hover and the session tracker use too.
  let currencyRow = null;
  const CURRENCY_HINT = "For converts, values on hover and the session tracker.";
  const paintCurrencyHint = () => {
    const hint = currencyRow?.querySelector(".bvplus-setting-hint");
    if (!hint) return;
    const missing = !currencySupported();
    hint.textContent = missing
      ? `${settings.priceCurrency} isn't available from ${sourceLabel()}. Pick another currency, or CoinGecko or Coinbase as the price source.`
      : CURRENCY_HINT;
    hint.classList.toggle("bvplus-hint-warning", missing);
  };
  const currencyBuild = () => {
    // Every currency stays listed; ones the source can't price are greyed out.
    currencyRow = selectRow("priceCurrency", "Currency", CURRENCY_HINT, () =>
      CURRENCIES.map(([code, name]) => {
        const ok = currencySupported(code);
        return { value: code, label: `${code} · ${name}${ok ? "" : ` (not available from ${sourceLabel()})`}`, disabled: !ok };
      })
    );
    paintCurrencyHint();
    return currencyRow;
  };
  addRow(
    "money",
    () =>
      B.nest(
        "convertOn",
        switchRow(
          "convertOn",
          "Convert Comparison",
          { short: "Shows which TOK convert is worth the most.", full: "On the Account tab, show which TOK convert is worth the most in your currency, and compare them at every amount." },
          status
        ),
        [
          () => switchRow("convertHighlight", "Highlight best convert", { short: "Green on the best button, red on the worst.", full: "Green glow on the best convert button, red outline on the worst." }),
          () => switchRow("convertButton", "Compare button on Account tab", { short: "A Compare converts row under Exchange.", full: "A Compare converts row under Exchange that opens the comparison." }),
        ]
      ),
    30
  );
  addRow("money", () => currencyBuild(), 40);
  addRow("money", () => selectRow("priceSource", "Price source", "Where coin prices come from.", SOURCES), 41);
})();
