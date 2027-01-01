// Bitvest Plus: Row builder. Say what a purple row should do, for Slots, Plinko
// or Bit Spin, and it works one out inside Bitvest's limits (rows.js), shows
// its odds, and puts it in Bitvest's own "Customize prizes" boxes if you like.
// It never bets. No row beats the house edge: they differ in how often they
// pay, and how much.
(() => {
  "use strict";

  const B = BVPlus;
  const { el, actionRow, addRow, modal, rows } = B;

  const GOALS = [
    { value: "often", label: "Hit a multiplier as often as possible" },
    { value: "steady", label: "Win a little, as often as possible" },
    { value: "jackpot", label: "One prize as high as it goes" },
  ];
  const START = { slot: 50, bitdrop: 20, bitspin: 5 };
  const betting = () => /running/i.test(document.getElementById("auto-start-button")?.textContent || "");
  const percent = (v) => `${(v * 100).toFixed(v < 0.001 ? 3 : v < 0.1 ? 2 : 1).replace(/\.?0+$/, "")}%`;
  const oneIn = (p) => (p >= 0.5 ? percent(p) : `${percent(p)} (1 in ${Math.round(1 / p).toLocaleString("en-US")})`);

  function openBuilder() {
    const field = (label, control) => el("label", { className: "bvplus-field" }, el("span", { textContent: label }), control);
    const select = (list) => {
      const s = el("select", { className: "side-input input-sm bvplus-select" });
      s.append(...list.map((o) => el("option", { value: o.value, textContent: o.label })));
      return s;
    };
    const game = select(Object.entries(rows.GAMES).map(([value, g]) => ({ value, label: g.name })));
    game.classList.add("bvplus-rb-game");
    const goal = select(GOALS);
    goal.classList.add("bvplus-rb-goal");
    const x = el("input", { type: "number", min: "1", step: "0.01", className: "side-input input-sm bvplus-rb-x", value: String(START.slot) });
    const xRow = field("At least (x)", x);
    const facts = el("ul", { className: "bvplus-assist-list" });
    const cells = el("div", { className: "bvplus-rb-row" });
    const note = el("p", { className: "bvplus-card-total bvplus-rb-note" });
    const use = el("button", { type: "button", className: "side-input blue input-sm bvplus-rb-use", textContent: "Use as my purple row" });
    const back = el("button", { type: "button", className: "side-input blue input-sm bvplus-rb-back", textContent: "Put my old row back", hidden: true });
    let row = null;
    let before = null; // { game, values }: your own row, until the popup closes

    const show = () => {
      const g = game.value;
      const top = Math.max(...rows.GAMES[g].caps);
      const want = goal.value === "often" ? Number(x.value) : 0;
      xRow.hidden = goal.value !== "often";
      note.textContent = "";
      row = goal.value === "often" ? (want > 1 ? rows.often(g, want) : null) : goal.value === "steady" ? rows.steady(g) : rows.jackpot(g);
      use.disabled = !row;
      if (!row) {
        cells.replaceChildren();
        facts.replaceChildren(el("li", { textContent: want > top ? `${rows.GAMES[g].name} prizes go up to ${top}x.` : "Give a multiplier over 1x." }));
        return;
      }
      // Slots prizes go by item, 3, 4 and 5 of each.
      cells.classList.toggle("bvplus-rb-slots", g === "slot");
      cells.replaceChildren(...row.map((v) => el("span", { className: v >= Math.max(want, 1.0001) ? "bvplus-rb-win" : "", textContent: `${v}x` })));
      const what = { slot: "line", bitdrop: "ball", bitspin: "spin" }[g];
      const win = rows.stats(g, row, 1.0001);
      const line = (label, text) => el("li", {}, el("b", { textContent: `${label}: ` }), text);
      facts.replaceChildren(
        ...(want ? [line(`${want}x or more`, `${oneIn(rows.stats(g, row, want).hit)} of ${what}s`)] : []),
        ...(goal.value === "jackpot" ? [line(`${top}x`, `${oneIn(rows.stats(g, row, top).hit)} of ${what}s`)] : []),
        line("Any win", `${oneIn(win.hit)} of ${what}s pay more than the bet`),
        line("Payback", `${(win.payback * 100).toFixed(2)}%, so it loses about ${((1 - win.payback) * 100).toFixed(2)}% of what you bet over time, like every row`),
        line("Swing", win.sd < 1 ? "low" : win.sd < 4 ? "medium" : win.sd < 8 ? "high" : "very high")
      );
    };
    const apply = async (g, values, done) => {
      if (betting()) return void (note.textContent = "An Auto-Bet is running. Stop it first.");
      const old = rows.read(g);
      if (!old) return void (note.textContent = `Bitvest's ${rows.GAMES[g].name} prize boxes weren't found, so nothing was changed.`);
      if (await rows.write(g, values)) return done(old);
      await rows.write(g, old);
      note.textContent = "Bitvest didn't accept that row, so yours was put back.";
    };
    use.addEventListener("click", () => {
      const g = game.value;
      if (row)
        apply(g, row, (old) => {
          if (before?.game !== g) before = { game: g, values: old };
          back.hidden = false;
          note.textContent = `It's your ${rows.GAMES[g].name} purple row now. To keep your old one for later, save it in Bitvest's My Rows after putting it back.`;
        });
    });
    back.addEventListener("click", () => {
      if (!before) return;
      apply(before.game, before.values, () => {
        note.textContent = `Your old ${rows.GAMES[before.game].name} row is back.`;
        before = null;
        back.hidden = true;
      });
    });
    game.addEventListener("change", () => {
      x.value = String(START[game.value]);
      show();
    });
    goal.addEventListener("change", show);
    x.addEventListener("input", show);
    modal({
      title: "Row builder",
      body: el(
        "div",
        { className: "bvplus-rb" },
        B.card({ name: "What it should do" }, field("Game", game), field("Goal", goal), xRow),
        B.card({ name: "The row", sum: "Winning prizes are purple" }, cells, facts, el("div", { className: "bvplus-rb-buttons" }, use, back)),
        note
      ),
      okLabel: "Close",
    });
    show();
  }

  B.rowBuilder = { open: openBuilder };
  addRow(
    "money",
    () =>
      actionRow(
        "Row builder",
        { short: "Makes a purple row for the goal you pick.", full: "Pick a goal, such as hitting 50x as often as possible, and it works out a purple row for Slots, Plinko or Bit Spin within Bitvest's limits, with its odds and payback. It never bets." },
        "Build a row",
        openBuilder
      ),
    20
  );
})();
