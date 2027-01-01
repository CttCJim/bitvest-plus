// Bitvest Plus: Recap card. Draws a picture of your session or your quests, to
// save or copy and share where you like. It's drawn here; nothing is uploaded.
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, el, actionRow, addRow, modal } = B;

  const W = 1000;
  const H = 560;
  const FONT = '"Open Sans", Arial, Helvetica, sans-serif';
  const UP = "#35c06d";
  const DOWN = "#ff7a70";
  const PURPLE = "#b98be0";
  const whole = (n) => Math.round(n).toLocaleString("en-US");
  const sign = (n) => (n > 0 ? "+" : n < 0 ? "−" : "");
  const color = (n) => (n > 0 ? UP : n < 0 ? DOWN : "#e8ecf2");
  const plural = (n, one) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

  const KINDS = [
    { value: "session", label: "This session" },
    { value: "7", label: "Quests, last 7 days" },
    { value: "30", label: "Quests, last 30 days" },
  ];

  // What goes on the card: { title, big, bigColor, bigNote, rows: [[label, value, color]] }, or null.
  async function content(what) {
    if (what === "session") {
      const { session } = await ext.storage.local.get("session");
      const coins = Object.entries(session?.coins || {});
      if (!coins.length) return null;
      const amount = (coin, v, signed) => {
        const n = coin === "tok" ? Math.abs(v * 1e8) : Math.abs(v);
        const text = coin === "tok" ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : n.toFixed(8).replace(/\.?0+$/, "") || "0";
        return `${signed ? sign(v) : ""}${text} ${coin.toUpperCase()}`;
      };
      coins.sort((a, b) => b[1].bets - a[1].bets);
      const [coin, first] = coins[0];
      const bets = coins.reduce((sum, [, c]) => sum + c.bets, 0);
      const games = {};
      for (const [, c] of coins) for (const [g, x] of Object.entries(c.games)) games[g] = (games[g] || 0) + x.bets;
      const most = Object.entries(games).sort((a, b) => b[1] - a[1])[0];
      const minutes = Math.round(((session.elapsed || 0) + (session.running ? Date.now() - session.runStart : 0)) / 60000);
      return {
        title: "Session recap",
        big: amount(coin, first.profit, true),
        bigColor: color(first.profit),
        bigNote: `${amount(coin, first.wagered)} wagered`,
        rows: [
          ["Bets", whole(bets)],
          ["Time", minutes < 60 ? plural(minutes, "minute") : `${Math.floor(minutes / 60)} h ${minutes % 60} min`],
          ...(most ? [["Most played", most[0][0].toUpperCase() + most[0].slice(1)]] : []),
          ...coins.slice(1, 4).map(([c, x]) => [c.toUpperCase(), amount(c, x.profit, true), color(x.profit)]),
        ],
      };
    }
    const list = B.ledger.inPeriod(B.ledger.sets(), what);
    if (!list.length) return null;
    const t = B.ledger.totals(list);
    return {
      title: `Daily quests, last ${what} days`,
      big: `${sign(t.earned + t.assistTok)}${whole(Math.abs(t.earned + t.assistTok))} TOK`,
      bigColor: color(t.earned + t.assistTok),
      bigNote: "after Quest assist's bets",
      rows: [
        ["Quests done", whole(t.quests)],
        ["Full sets", `${t.full} of ${t.sets}`],
        ["Sets in a row", whole(B.ledger.streak(B.ledger.sets()))],
        ["Chain bonus", `+${list.at(-1).chain}%`, PURPLE],
        ["Rewards", `${whole(t.earned)} TOK`],
      ],
    };
  }

  function draw(canvas, c, name) {
    const g = canvas.getContext("2d");
    const text = (s, x, y, size, fill = "#e8ecf2", weight = 400, align = "left", max) => {
      g.textAlign = align;
      g.fillStyle = fill;
      g.font = `${weight} ${size}px ${FONT}`;
      while (max && size > 14 && g.measureText(s).width > max) g.font = `${weight} ${(size -= 2)}px ${FONT}`;
      g.fillText(s, x, y);
    };
    g.fillStyle = "#1b2230";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#8e44ad";
    g.fillRect(0, 0, 12, H);
    text(c.title, 56, 76, 34, "#e8ecf2", 700, "left", 560);
    text(name || new Date().toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" }), W - 48, 76, 24, "#a9b4c4", 400, "right", 320);
    text(c.big, 56, 196, 84, c.bigColor, 700, "left", W - 104);
    text(c.bigNote, 58, 240, 24, "#a9b4c4", 400, "left", W - 104);
    c.rows.slice(0, 6).forEach(([label, value, fill], i) => {
      const x = 56 + (i % 3) * 304;
      const y = 326 + Math.floor(i / 3) * 96;
      text(label, x, y, 20, "#a9b4c4", 400, "left", 280);
      text(value, x, y + 36, 30, fill || "#e8ecf2", 700, "left", 280);
    });
    text("Bitvest Plus", 56, H - 28, 20, PURPLE, 700);
    text("Unofficial, fan-made", W - 48, H - 28, 18, "#7f8b9d", 400, "right");
  }

  function openRecap(start = "session") {
    const pick = el("select", { className: "side-input input-sm bvplus-select bvplus-recap-kind" });
    pick.append(...KINDS.map((k) => el("option", { value: k.value, textContent: k.label })));
    pick.value = start === "quests" ? "7" : start;
    const named = el("input", { type: "checkbox", className: "bvplus-recap-name" });
    const canvas = el("canvas", { width: W, height: H, className: "bvplus-recap-card" });
    canvas.setAttribute("role", "img");
    const note = el("p", { className: "bvplus-card-total bvplus-recap-note" });
    const button = (label) => el("button", { type: "button", className: "side-input blue input-sm", textContent: label });
    const save = button("Save image");
    const copy = button("Copy image");
    const render = async () => {
      const c = await content(pick.value);
      canvas.hidden = !c;
      save.disabled = copy.disabled = !c;
      note.textContent = c ? "" : pick.value === "session" ? "No bets in this session yet. Press Start in the Session tracker, then play." : "No quests in the ledger for those days yet.";
      if (!c) return;
      draw(canvas, c, named.checked ? document.querySelector(".self-username")?.textContent.trim() : "");
      canvas.setAttribute("aria-label", `${c.title}: ${c.big}, ${c.rows.map((r) => `${r[0]} ${r[1]}`).join(", ")}`);
    };
    const blob = () => new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    save.addEventListener("click", async () => {
      const url = URL.createObjectURL(await blob());
      el("a", { href: url, download: "bitvest-recap.png" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob() })]);
        note.textContent = "Copied. Paste it where you like.";
      } catch {
        note.textContent = "Your browser didn't allow copying. Use Save image instead.";
      }
    });
    pick.addEventListener("change", render);
    named.addEventListener("change", render);
    modal({
      title: "Recap card",
      body: el(
        "div",
        { className: "bvplus-recap" },
        B.card(
          { name: "Your picture", sum: "Made on this computer; nothing is uploaded" },
          el("div", { className: "bvplus-ledger-top" }, pick, el("label", {}, named, " Show my username")),
          canvas,
          el("div", { className: "bvplus-rb-buttons" }, save, copy)
        ),
        note
      ),
      okLabel: "Close",
    });
    render();
  }

  B.recap = { open: openRecap };
  addRow(
    "money",
    () =>
      actionRow(
        "Recap card",
        { short: "A picture of your session or quests to share.", full: "Makes a picture of your session, or of your quests over the last 7 or 30 days, to save or copy. Your username is left off unless you tick it. Nothing is uploaded." },
        "Make a card",
        () => openRecap()
      ),
    14
  );
})();
