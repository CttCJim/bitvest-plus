// Bitvest Plus: Quest assist. An Assist button on each daily quest we know a
// low-risk way to finish. It explains what it will set, and on Start fills in
// Bitvest's own Auto-Bet and starts it: in TOK by default, or in BTC at one
// satoshi a bet (only TOK and BTC count for quests), never any other coin. Because we
// started that Auto-Bet, we also stop it the moment the quest turns complete
// (the ✗ turns into a ✓ right away; the numbers lag). An Auto-Bet you started
// yourself is never touched, and nothing starts while one is running.
//
// Bitvest's Auto-Bet tab (section.auto_bet) has plain controls:
//   #auto-game-select, #auto-currency-select (switching them switches the
//   game and currency), #auto-start (Start Bet), #auto-row (colour, or
//   high/low for Dice), #auto-win_def (profit | hit), #auto-games,
//   #auto-stop-wins, #auto-stop-losses, … and #auto-start-button /
//   #auto-stop-button. Its handlers are jQuery's, which also fire for the
//   ordinary DOM events we send. Dice's chance is #dice_chance ("input
//   change"). While Auto-Bet runs, the Start button reads "Running!".
//
// Each Auto-Bet round (Bitvest's L0) plays the active game with #auto-row as
// its row: Slots spins prize_slot[row] over #auto-bits lines, Plinko drops
// #auto-bits bits on .play.<row>, Bit Spin spins .spin.<row>, Keno plays the
// board as it's marked with #auto-row as the payline, Mines plays the marked
// tiles with #auto-row as the mine count, and Blackjack plays
// its own Auto-Bet strategy. So Quest assist sets the board first (Keno's
// mode and marks; a purple row, put back afterwards) and the rest through
// the Auto-Bet fields.
//
// Quest rows (BVPlus.questRows) are .quest-N with .quest-N-name and .quest-N-value
// ("12 / 42", "1.92M / 2.72M") and class complete / incomplete / expired.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, el, switchRow, selectRow, nest, addRow, onStart, notify } = B;

  const KEY = "questAssist";
  define(KEY, true);
  // "custom": Quest assist may set a purple row for a quest (and puts yours
  // back afterwards); "default": it only uses Bitvest's default rows.
  define("questAssistRows", "custom");

  // What 1 TOK becomes in each currency Quest assist may bet.
  const COINS = {
    // amount(n): n whole TOK, or n satoshis, as Bitvest's bet field takes it.
    tokens: { label: "TOK", bet: "1", betText: "1 TOK", many: (n) => `${n} TOK`, unit: "TOK", amount: (n) => String(n) },
    bitcoins: { label: "BTC", bet: "0.00000001", betText: "0.00000001 BTC (1 satoshi)", many: (n) => `${n} satoshi${String(n) === "1" ? "" : "s"}`, unit: "satoshis", amount: (n) => (n / 1e8).toFixed(8) },
  };
  const coinPick = () => {
    const pick = el("select", { className: "side-input input-sm bvplus-select bvplus-assist-coin" });
    pick.append(el("option", { value: "tokens", textContent: "Tokens (TOK)" }), el("option", { value: "bitcoins", textContent: "Bitcoin (BTC)" }));
    pick.value = "tokens"; // every time: a BTC pick is for this once, never remembered
    return pick;
  };
  // The same picker, locked, for a quest that counts one coin only.
  const coinLocked = (coin) => {
    const pick = el("select", { className: "side-input input-sm bvplus-select bvplus-assist-coin-only", disabled: true });
    pick.append(el("option", { value: coin, textContent: coin === "bitcoins" ? "Bitcoin (BTC) only" : "Tokens (TOK) only" }));
    return pick;
  };
  B.requires(KEY, [
    [B.QUEST_ROW, "the list of today's quests"],
    ["#auto-start-button", "the Auto-Bet Start button"],
    ["#auto-game-select", "the Auto-Bet game picker"],
    ["#auto-currency-select", "the Auto-Bet currency picker"],
  ]);

  // ---------------------------------------------------------------- recipes
  // match: the quest's name. plan(left, coin, o): what to set, for `left`
  // more; o = { choice, rows, purple, bet } (the recipe's own choice if it has
  // `choices`, the Custom rows setting, the purple rows as they are now, and
  // the bet size picked for a `betSize` recipe), and `also`: what is left of
  // the recipe's `partner` quest if one run is to do both.
  // A plan may come back as { unavailable: why } instead. `order`: lower runs first in
  // Run all, so each run leaves less for the ones after it. 1 to 6: amounts to
  // win or bet, as their many bets count for most of the rest (one game's own
  // before any game's, win before bet). Then stricter goals before looser ones,
  // whose hits they also are, and last the goals any other run may meet by luck.
  const DICE_MAX = "98.8";
  const LAG_MS = 3000; // Bitvest may mark a quest complete a moment after the last bet
  const s = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

  // Bitvest's own default purple Slots row: every prize is 20x or more.
  const SLOT_PURPLE = [20, 20, 20, 20, 20, 20, 20, 20, 20, 21, 21, 21, 25, 25, 25, 25, 25, 25, 25, 25, 25, 24, 25, 25];
  // Purple rows Quest assist may set (each within Bitvest's payback limit):
  // Slots prizes go in threes (3, 4 and 5 of an item), and Bitvest refuses a
  // row where fewer of an item pay more than more of it.
  const SLOT_50X = [0, 50, 70, 50, 50, 55, 0, 0, 0, 0, 50, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 50, 50, 50]; // 1.96% of lines hit 50x+, 98.25% payback
  const PLINKO_HIGH = [1250, 200, 50, 20, 5.8, 0, 0, 0, 0, 0, 0, 0, 5.8, 20, 50, 200, 1250]; // 2.13% of drops 20x+, 0.42% 50x+, 98.28% payback
  const BITSPIN_777 = [7.77, 0, 0, 0, 0.08, 0, 0, 0, 7.77, 0, 0, 0, 0.08, 0, 0, 0]; // 7.77x on 2 of 16 segments, 98.13% payback

  // Games to play as a safety limit, for runs with no native stop that fits:
  // enough for `k` hits at `p` hits a game with room to spare (over 4
  // standard deviations), so it only ends a run that's gone badly wrong.
  // Quest assist stops the run itself as soon as the quest is complete.
  const cap = (k, p) => Math.ceil((k + 4 * Math.sqrt(k / p) + 5) / p);
  const capLine = (n) => `Quest assist stops the Auto-Bet as soon as the quest is complete (Games to play is set to ${n.toLocaleString("en-US")} only as a safety limit)`;
  // Where every winning bet is a hit (all the row's other prizes are under
  // 1x), Bitvest's own Stop after wins ends the run exactly on the last one.
  const hitLine = (left) => `Auto-Bet stops after ${s(left, "win")} (on this row every win is a hit)`;
  const hitStop = (left) => ({ win_def: "profit", "stop-wins": left });
  // "Hit 20x (50x) or higher on Slots": Bitvest counts every line that pays that
  // much on its own bet, not the spin's total (the user checked 20x live,
  // 2026-12-28), so 20 lines a spin cost the same per hit and take a 20th of
  // the spins. Stop after wins counts spins, not lines, so it doesn't fit.
  // `p` is the hits per line, `edge` the share of each bet lost on average.
  const SLOT_LINES = 20;
  function slotHits(left, c, x, row, p, edge) {
    const games = cap(left, p * SLOT_LINES);
    const spins = Math.ceil(left / (p * SLOT_LINES));
    return {
      lines: [
        `Bet: ${c.betText} a line, ${SLOT_LINES} lines (${c.many(SLOT_LINES)} a spin); every line that pays ${x}x or more counts`,
        `About ${s(spins, "spin")} on average. ${capLine(games)}`,
        `Cost: about ${c.many(fmt(Math.max(1, (left / p) * edge)))} on average, ${(edge * 100).toFixed(1)}% of what's bet`,
      ],
      auto: { row, bits: SLOT_LINES, games },
      rounds: spins,
    };
  }
  const rowLine = (o, game, values, what) =>
    sameRow(o.purple[game], values) ? `Row: Purple (${what}; it's already set)` : `Row: Purple, set to ${values.join(",")} (${what}); your own purple row is put back afterwards`;
  const needsCustom = (what) => ({
    unavailable: `This one needs a custom purple row (${what}), and Custom rows is set to Bitvest's default rows only. Change that in the Plus panel to run it.`,
  });

  // Wagering quests (bet or win an amount: TOK, or satoshis in BTC) on Dice
  // at 98.8%. Bitvest pays 99/chance, so on average 1% of what's wagered is
  // lost whatever the bet size; the bet size only sets how far one run's
  // cost strays from that (and how long it takes). "Win" counts what a
  // winning bet pays back, stake included, not the profit.
  const DICE_P = 0.988;
  const DICE_M = 99 / 98.8;
  const fmt = (n) => Math.round(n).toLocaleString("en-US");
  // About 1/1000 of what's left (or 1/`parts`), rounded down to 1, 2 or 5
  // times a power of ten.
  const niceBet = (left, parts = 1000) => {
    const x = Math.max(1, left / parts);
    const k = 10 ** Math.floor(Math.log10(x));
    return [5, 2, 1].map((f) => f * k).find((v) => v <= x);
  };
  // An amount is bet in whole bets, then one last bet of just the remainder.
  // Bitvest rounds big quest numbers ("109.62K"), so `round` (one unit of the
  // last digit shown) may still be missing after that: a top-up covers it,
  // only if the quest isn't complete by then. `more` is the runs that follow
  // the first; `key` is the stop they use ("games" or "stop-wins").
  function splitBets(left, wanted, round, c, auto, key) {
    const bet = Math.min(wanted, left);
    const n = Math.floor(left / bet);
    const last = left % bet;
    const more = [];
    if (last) more.push({ bet: c.amount(last), auto: { ...auto, [key]: 1 }, wait: 1000 });
    if (round) {
      const b = Math.min(bet, round);
      more.push({ bet: c.amount(b), auto: { ...auto, [key]: Math.ceil(round / b) }, wait: LAG_MS });
    }
    return {
      bet,
      n,
      last,
      count: n + (last ? 1 : 0),
      spread: Math.sqrt(n * bet * bet + last * last), // bet x sqrt(n), for the standard deviation
      auto: { ...auto, [key]: n },
      more,
      then: last ? `, then one last ${key === "games" ? "bet" : "win"} at ${c.many(fmt(last))} for the rest` : "",
      lines: round ? [`Rounding: Bitvest shows this quest to the nearest ${c.many(fmt(round))}, so if it isn't complete by then, up to ${c.many(fmt(round))} more is ${key === "games" ? "bet" : "won"}`] : [],
    };
  }

  // The most losses 19 runs in 20 stay within: over `n` bets, or (`wins`) by
  // the time `n` bets have won. For short runs, where a loss or two is the
  // whole story and an average with a spread says nothing useful.
  function usualLosses(n, q, wins) {
    let p = (1 - q) ** n;
    let k = 0;
    for (let sum = p; sum < 0.95; sum += p) {
      k += 1;
      p *= wins ? (q * (n + k - 1)) / k : ((q / (1 - q)) * (n - k + 1)) / k;
    }
    return k;
  }
  // The cost line for a short run of bets split as `sp`: `gain` is what a win
  // makes, per unit bet. With it, `usual`: what 19 runs in 20 cost at most.
  function shortRun(what, sp, left, q, wins, gain, c) {
    const { count: n, bet } = sp;
    const k = usualLosses(n, q, wins);
    const usual = Math.max(0, k * bet - (wins ? left : Math.max(0, left - k * bet)) * gain);
    const line = `Risk: ${Math.round((1 - q) ** n * 100)}% chance of no losing ${what} at all (a small profit); each losing ${what} costs ${sp.last ? "up to " : ""}${c.many(fmt(bet))}${k ? `, and 19 runs in 20 cost ${c.many(fmt(usual))} or less` : ""}`;
    return { line, usual };
  }
  function wagerPlan(kind, left, c, o, only) {
    const q = 1 - DICE_P;
    const wins = kind !== "bet"; // each win pays back a little more than the bet
    const sp = splitBets(left, Math.max(1, Math.floor(Number(o.bet) || niceBet(left))), o.round, c, wins ? { row: "high", win_def: "profit" } : { row: "high" }, wins ? "stop-wins" : "games");
    const { n, bet } = sp;
    const mean = left * (wins ? q / DICE_P - (DICE_M - 1) : 1 - DICE_P * DICE_M);
    const sd = sp.spread * (wins ? Math.sqrt(q) / DICE_P : DICE_M * Math.sqrt(DICE_P * q));
    const stop = wins
      ? `Auto-Bet stops after ${fmt(n)} win${n === 1 ? "" : "s"} (about ${fmt(n / DICE_P)} bets)${sp.then}`
      : `Auto-Bet stops after ${fmt(n)} bet${n === 1 ? "" : "s"}${sp.then} (${c.many(fmt(left))} wagered)`;
    const clean = DICE_P ** sp.count; // chance of no losing bet at all
    const hi = mean + 2 * sd;
    const lo = mean - 2 * sd;
    const short = clean >= 0.05 ? shortRun("bet", sp, left, q, wins, DICE_M - 1, c) : null;
    return {
      game: "dice",
      usual: short?.usual ?? hi,
      coin: only || null,
      bet: c.amount(bet),
      lines: [
        only ? `Game: Dice, in ${c.label} (this quest counts ${c.label} only)` : `Game: Dice, in ${c.label}`,
        `Bet: ${c.many(fmt(bet))} a bet, no increase on win or loss`,
        `Win chance: ${DICE_MAX}% (the highest), betting High`,
        stop,
        `Cost: ${mean < 1 ? "under" : "about"} ${c.many(fmt(Math.max(1, mean)))} on average, 1% of what's wagered, whatever the bet size`,
        short?.line ??
          `Likely range: 19 runs in 20 cost between ${c.many(fmt(Math.max(0, lo)))} and ${c.many(fmt(hi))}. A smaller bet keeps it closer to the average; a bigger one finishes sooner`,
        ...sp.lines,
      ],
      dice: { chance: DICE_MAX },
      auto: sp.auto,
      more: sp.more,
    };
  }

  // The same quests on Keno: Top/Bottom, Blue, the best payback Keno has.
  // From Bitvest's paytable (Is.tb.blue; 8 to 11 hits of 20 pay nothing) and
  // 20 numbers drawn of 80, 40 marked: the average payout per bet and its
  // standard deviation. One bet swings about 40 times as much as at Dice's
  // 98.8%, so the recommended bet is a tenth of the Dice one. The deviation
  // leans on rare 2000x and 5000x prizes, so the 19-in-20 range errs on the
  // high side for costs, and the usual run costs a bit over the average.
  const KENO_PAYS = 0.98297;
  const KENO_SD = 4.36;
  const KENO_PARTS = 10000;
  function kenoWagerPlan(kind, left, c, o) {
    const nice = niceBet(left, KENO_PARTS);
    let bet = Math.max(1, Math.floor(Number(o.bet) || nice));
    let n, mean, sd, stop, games;
    let sp = null;
    if (kind === "bet") {
      sp = splitBets(left, bet, o.round, c, { row: "blue" }, "games");
      bet = sp.bet;
      n = games = sp.n;
      mean = left * (1 - KENO_PAYS);
      sd = sp.spread * KENO_SD;
      stop = `Auto-Bet stops after ${fmt(n)} bet${n === 1 ? "" : "s"}${sp.then} (${c.many(fmt(left))} wagered)`;
    } else {
      // Bitvest has no stop for a payout total: Games to play is a safety
      // limit, 5 standard deviations and 20 bets over the expected number.
      n = Math.ceil(left / (KENO_PAYS * bet));
      mean = n * bet * (1 - KENO_PAYS);
      sd = (bet * KENO_SD * Math.sqrt(n)) / KENO_PAYS;
      games = Math.ceil(n + (5 * KENO_SD * Math.sqrt(n)) / KENO_PAYS + 20);
      stop = `About ${fmt(n)} bet${n === 1 ? "" : "s"} on average. ${capLine(games)}`;
    }
    const lo = mean - 2 * sd;
    const hi = Math.min(mean + 2 * sd, sp ? left : games * bet); // can't lose more than is bet
    const times = bet / nice;
    const size =
      bet === nice
        ? "the recommended size"
        : `the recommended size is ${c.many(fmt(nice))}${times > 1 ? `; this swings about ${Math.sqrt(times).toFixed(1)} times as much` : ""}`;
    return {
      game: "keno",
      usual: hi,
      keno: { mode: "tb" },
      bet: c.amount(bet),
      lines: [
        `Game: Keno, in ${c.label}`,
        `Bet: ${c.many(fmt(bet))} a bet (${size}), no increase on win or loss`,
        "Board: Top/Bottom mode, top half marked, Blue payline (32% of bets win, 98.3% payback, the best Keno has)",
        stop,
        `Cost: about ${c.many(fmt(mean))} on average, 1.7% of what's wagered, whatever the bet size. Most runs cost a little more, as rare prizes of 2000x and up are part of that average`,
        `Likely range: about 19 runs in 20 end between ${lo < 0 ? `a profit of ${c.many(fmt(-lo))}` : `a cost of ${c.many(fmt(lo))}`} and a cost of ${c.many(fmt(hi))}. Keno swings far more than Dice: a smaller bet narrows this, a bigger one widens it but finishes sooner`,
        ...(sp ? sp.lines : []),
      ],
      auto: { row: "blue", games },
      rounds: sp ? null : n,
      more: sp?.more,
    };
  }

  // Mines. Every payout is 0.985 / the chance of the marked tiles all being
  // safe, rounded down to 3 decimals (read off Bitvest's pay tables for every
  // board and mine count), so each setup loses about 1.5% of what's bet, and
  // the likeliest win swings least: 1 mine on 7x7, 1 tile marked. (Blue, the
  // fewest-mines colour, is 2 mines on 7x7; 1 is a custom count there.)
  const MINES_SAFEST = { side: 7, mines: 1, tiles: 1 };
  const MINES_P = 48 / 49;
  const MINES_M = 1.005;
  const minesBoard = (m, extra) =>
    `Board: ${m.side}x${m.side}, ${s(m.mines, "mine")}, Marked mode with ${s(m.tiles, "tile")} marked (${extra})`;
  const minesRounds = (left, c, mines, extra, unit, auto) => ({
    game: "mines",
    mines,
    lines: [`Game: Mines, in ${c.label}`, `Bet: ${c.betText}, no increase on win or loss`, minesBoard(mines, extra), `Auto-Bet stops after ${s(left, unit)}`],
    auto,
  });

  // Reveal safe tiles. A round costs 1.5% of the bet however many tiles are
  // marked, so more tiles means fewer rounds and less lost, until losing rounds
  // swing the result more than that saves. 10 tiles on 7x7 with 1 mine is the
  // best of every board and tile count by average cost plus two standard
  // deviations. Only winning rounds surely count (all their tiles are safe), so
  // the stop is enough wins for the quest; if the tiles found before a mine
  // count too, the quest completes sooner and Quest assist stops the run then.
  function minesTilesPlan(left, c, o) {
    const need = left + (o.round || 0);
    const tiles = Math.min(10, need);
    const p = (49 - tiles) / 49;
    const pays = Math.floor(985 / p + 1e-6) / 1000;
    const wins = Math.ceil(need / tiles);
    const mean = wins * ((1 - p) / p - (pays - 1));
    const hi = mean + (2 * Math.sqrt(wins * (1 - p))) / p;
    return {
      game: "mines",
      mines: { side: 7, mines: 1, tiles },
      lines: [
        `Game: Mines, in ${c.label}`,
        `Bet: ${c.betText} a round, no increase on win or loss`,
        minesBoard({ side: 7, mines: 1, tiles }, `${Math.round(p * 100)}% of rounds win, paying ${pays.toFixed(3)}x and revealing ${s(tiles, "safe tile")}`),
        `Auto-Bet stops after ${s(wins, "win")} (about ${fmt(wins / p)} round${Math.round(wins / p) === 1 ? "" : "s"}), or as soon as the quest is complete`,
        `Cost: about ${c.many(mean < 1 ? "1" : fmt(mean))}${mean < 1 ? " or less" : ""} on average; most runs cost under ${c.many(Math.ceil(hi))}`,
      ],
      auto: { win_def: "profit", "stop-wins": wins },
    };
  }

  // Bet or win an amount on Mines: as wagerPlan does on Dice, and "win" counts
  // the same way (what a winning round pays back, stake included).
  function minesWagerPlan(kind, left, c, o) {
    const q = 1 - MINES_P;
    const win = kind === "win";
    const sp = splitBets(left, Math.max(1, Math.floor(Number(o.bet) || niceBet(left))), o.round, c, win ? { win_def: "profit" } : {}, win ? "stop-wins" : "games");
    const { n, bet } = sp; // n: rounds, or winning rounds
    const mean = left * (win ? q / MINES_P - (MINES_M - 1) : 1 - MINES_P * MINES_M);
    const sd = sp.spread * Math.sqrt(q) * (win ? 1 / MINES_P : MINES_M * Math.sqrt(MINES_P));
    const lo = mean - 2 * sd;
    const hi = mean + 2 * sd;
    const clean = MINES_P ** sp.count; // chance of no losing round at all
    const short = clean >= 0.05 ? shortRun("round", sp, left, q, win, MINES_M - 1, c) : null;
    return {
      game: "mines",
      usual: short?.usual ?? hi,
      mines: MINES_SAFEST,
      bet: c.amount(bet),
      lines: [
        `Game: Mines, in ${c.label}`,
        `Bet: ${c.many(fmt(bet))} a round, no increase on win or loss`,
        minesBoard(MINES_SAFEST, "98% of rounds win, the most Mines allows, paying 1.005x"),
        win ? `Auto-Bet stops after ${fmt(n)} win${n === 1 ? "" : "s"} (about ${fmt(n / MINES_P)} rounds)${sp.then}` : `Auto-Bet stops after ${fmt(n)} round${n === 1 ? "" : "s"}${sp.then} (${c.many(fmt(left))} wagered)`,
        `Cost: ${mean < 1 ? "under" : "about"} ${c.many(fmt(Math.max(1, mean)))} on average, 1.5% of what's wagered, whatever the bet size`,
        short?.line ??
          `Likely range: 19 runs in 20 cost between ${c.many(fmt(Math.max(0, lo)))} and ${c.many(fmt(hi))}. A smaller bet keeps it closer to the average; a bigger one finishes sooner`,
        ...sp.lines,
      ],
      auto: sp.auto,
      more: sp.more,
    };
  }

  // The same quests on Blackjack. Figures from 400 million simulated rounds
  // with Bitvest's rules and its standard strategy table (which is basic
  // strategy): 0.97% of the opening bet lost a round, 0.88% of everything
  // staked, as doubles and splits add 10% to the stake. Whether the quest
  // counts those isn't known, nor whether "win" counts payouts or profit, so
  // the stop covers either: a winning round always makes at least the bet.
  function blackjackWagerPlan(kind, left, c, o) {
    const win = kind === "win";
    const sp = splitBets(left, Math.max(1, Math.floor(Number(o.bet) || niceBet(left))), o.round, c, win ? { win_def: "profit" } : {}, win ? "stop-wins" : "games");
    const { n, bet } = sp;
    const mean = (win ? 0.0098 : 0.0088) * left;
    const sd = (win ? 1.13 : 1.06) * sp.spread;
    const lo = mean - 2 * sd;
    const hi = mean + 2 * sd;
    return {
      game: "blackjack",
      usual: hi,
      bet: c.amount(bet),
      lines: [
        `Game: Blackjack, in ${c.label}`,
        `Bet: ${c.many(fmt(bet))} a hand, no increase on win or loss. Doubles and splits can take one hand to 4 times that`,
        "Plays your Blackjack Auto-Bet strategy as it's set, without insurance; the costs here are for the standard one",
        `Quest assist stops the Auto-Bet as soon as the quest is complete (${win ? "Stop after wins" : "Games to play"} is set to ${fmt(n)} as a safety limit${sp.then})`,
        `Cost: about ${c.many(fmt(mean))} on average, ${win ? "1% of what's won back" : "0.9% of what's wagered"}, whatever the bet size`,
        `Likely range: about 19 runs in 20 end between ${lo < 0 ? `a profit of ${c.many(fmt(-lo))}` : `a cost of ${c.many(fmt(lo))}`} and a cost of ${c.many(fmt(hi))}. A smaller bet narrows this; a bigger one finishes sooner`,
        ...sp.lines,
      ],
      auto: sp.auto,
      more: sp.more,
    };
  }

  // Plinko plays and Bits dropped. Teal pays back 98.28% (the best default
  // row, Orange, is only 0.01% better) and swings least by far. A bit costs one
  // bet, so the cost follows the bits: plays alone go 1 bit each, bits alone
  // go up to 32 a play. With both open (o.also: what's left of the other one),
  // the bits are spread over the plays to finish both with no bit wasted: 430
  // bits in 369 plays is 61 plays of 2 bits, then 308 of 1.
  const PLINKO_MAX = 32;
  const PLINKO_LOSS = 0.0172;
  function plinkoPlan(kind, left, c, o) {
    const plays = kind === "plays" ? left : o.also;
    const bits = kind === "bits" ? left : o.also;
    const per = (n) => s(n, "bit");
    let runs; // [bits a play, plays]
    let covers = null;
    if (!o.also) {
      const drops = kind === "bits" ? Math.min(PLINKO_MAX, bits) : 1;
      runs = [[drops, kind === "bits" ? Math.ceil(bits / drops) : plays]];
    } else if (bits < plays) {
      // The bits run out first: 1 a play, up to the end of this quest.
      runs = [[1, left]];
      covers = kind === "plays" ? `this also finishes "Bits dropped" (${fmt(bits)} to go)` : `these also count as ${s(bits, "play")} for "Plinko plays"`;
    } else if (bits > plays * PLINKO_MAX) {
      runs = [[PLINKO_MAX, kind === "plays" ? plays : Math.ceil(bits / PLINKO_MAX)]];
      covers = kind === "plays" ? `this also drops ${fmt(plays * PLINKO_MAX)} of the ${fmt(bits)} bits left for "Bits dropped"` : `this also finishes "Plinko plays" (${fmt(plays)} to go)`;
    } else {
      const base = Math.floor(bits / plays);
      const extra = bits % plays;
      runs = extra ? [[base + 1, extra], [base, plays - extra]] : [[base, plays]];
      covers = `this also finishes "${kind === "plays" ? "Bits dropped" : "Plinko plays"}" (${fmt(o.also)} to go), with no extra bits`;
    }
    const total = runs.reduce((sum, [b, n]) => sum + b * n, 0);
    const autos = runs.map(([b, n]) => ({ row: "teal", bits: b, games: n }));
    const more = autos.slice(1).map((auto) => ({ auto, wait: 1000 }));
    // Bits shown rounded ("1.20K") may leave a few over after an exact run.
    if (kind === "bits" && o.also && o.round) {
      const b = Math.min(PLINKO_MAX, o.round);
      more.push({ auto: { row: "teal", bits: b, games: Math.ceil(o.round / b) }, wait: LAG_MS });
    }
    return {
      game: "bitdrop",
      lines: [
        `Game: Plinko, in ${c.label}`,
        `Bet: ${c.betText} a bit, ${runs.map(([b, n]) => (runs.length > 1 ? `${per(b)} a play for ${s(n, "play")}` : `${per(b)} a play`)).join(", then ")}`,
        "Row: Teal, the steadiest by far (98.28% payback, and it never pays less than 0.4x)",
        `Auto-Bet stops after ${s(runs.reduce((sum, [, n]) => sum + n, 0), "play")} (${s(total, "bit")})`,
        ...(covers ? [`Covers: ${covers}`] : []),
        `Cost: about ${c.many(fmt(total * PLINKO_LOSS))} on average, 1.7% of what's bet`,
      ],
      auto: autos[0],
      more,
    };
  }

  const RECIPES = [
    {
      // Stricter goals first: a 25x win also counts as a winning bet.
      name: "Hit 25x or higher on Dice",
      match: /^hit 25x or higher on dice$/i,
      order: 10,
      plan: (left, c) => ({
        game: "dice",
        lines: [
          `Game: Dice, in ${c.label}`,
          `Bet: ${c.betText}, no increase on win or loss`,
          "Win multiplier: 25x (a 3.96% win chance), betting High",
          `Auto-Bet stops after ${s(left, "win")}`,
        ],
        dice: { chance: "3.96" },
        auto: { row: "high", win_def: "profit", "stop-wins": left },
      }),
    },
    {
      name: "Winning bets on Dice",
      match: /^winning bets on dice$/i,
      order: 30,
      plan: (left, c) => ({
        game: "dice",
        lines: [
          `Game: Dice, in ${c.label}`,
          `Bet: ${c.betText}, no increase on win or loss`,
          `Win chance: ${DICE_MAX}% (the highest), betting High`,
          `Auto-Bet stops after ${s(left, "win")}`,
        ],
        dice: { chance: DICE_MAX },
        auto: { row: "high", win_def: "profit", "stop-wins": left },
      }),
    },
    {
      // Any game counts, so in Run all this goes last of all: the other quests'
      // bets count toward it first, and its progress is read again before it runs.
      name: "Games played",
      match: /^games played$/i,
      order: 90,
      plan: (left, c) => ({
        game: "dice",
        lines: [
          `Game: Dice, in ${c.label} (any game counts; this is the cheapest)`,
          `Bet: ${c.betText}, no increase on win or loss`,
          `Win chance: ${DICE_MAX}% (the highest), betting High`,
          `Auto-Bet stops after ${s(left, "game")}`,
        ],
        dice: { chance: DICE_MAX },
        auto: { row: "high", games: left },
      }),
    },
    {
      // Every Dice bet may roll one of these, so in Run all they go after
      // every other Dice quest (but Games played), with only what's still missing to do.
      name: "Roll a 2 or lower on Dice",
      match: /^roll an? 2 or lower on dice$/i,
      order: 85,
      plan: (left, c) => ({
        game: "dice",
        lines: [
          `Game: Dice, in ${c.label}`,
          `Bet: ${c.betText}, no increase on win or loss`,
          "Win chance: 98%, betting High, so only a roll of 2 or lower loses",
          `Auto-Bet stops after ${s(left, "loss", "losses")}, which is ${s(left, "roll")} of 2 or lower`,
        ],
        dice: { chance: "98" },
        auto: { row: "high", win_def: "profit", "stop-losses": left },
      }),
    },
    {
      name: "Roll a 98 or higher on Dice",
      match: /^roll an? 98 or higher on dice$/i,
      order: 85,
      plan: (left, c) => ({
        game: "dice",
        lines: [
          `Game: Dice, in ${c.label}`,
          `Bet: ${c.betText}, no increase on win or loss`,
          "Win chance: 98%, betting Low, so only a roll of 98 or higher loses",
          `Auto-Bet stops after ${s(left, "loss", "losses")}, which is ${s(left, "roll")} of 98 or higher`,
        ],
        dice: { chance: "98" },
        auto: { row: "low", win_def: "profit", "stop-losses": left },
      }),
    },

    // ------------------------------------------------------------ Slots
    {
      name: "Hit 50x or higher on Slots",
      match: /^hit 50x or higher on slots?$/i,
      order: 10,
      plan: (left, c, o) => {
        // Without a custom row, Green is the best default: 0.84% of spins.
        const custom = o.rows === "custom";
        const hits = custom ? slotHits(left, c, 50, "purple", 0.0196, 0.0175) : slotHits(left, c, 50, "green", 0.0084, 0.0177);
        return {
          game: "slot",
          custom: custom ? { game: "slot", values: SLOT_50X } : null,
          lines: [
            `Game: Slots, in ${c.label}`,
            hits.lines[0],
            custom
              ? rowLine(o, "slot", SLOT_50X, "1.96% of lines hit 50x or more, 98.25% payback")
              : "Row: Green (the default row with the most 50x hits: 0.84% of lines, 98.23% payback)",
            ...hits.lines.slice(1),
          ],
          auto: hits.auto,
          rounds: hits.rounds,
        };
      },
    },
    {
      name: "Hit 20x or higher on Slots",
      match: /^hit 20x or higher on slots?$/i,
      order: 12,
      plan: (left, c, o) => {
        // If the purple row is custom and may not be changed, Orange is the
        // best other row: 1.87% of lines hit 20x or more.
        const purple = o.rows === "custom" || sameRow(o.purple.slot, SLOT_PURPLE);
        const hits = purple ? slotHits(left, c, 20, "purple", 0.0413, 0.0176) : slotHits(left, c, 20, "orange", 0.0187, 0.0176);
        return {
          game: "slot",
          custom: purple ? { game: "slot", values: SLOT_PURPLE } : null,
          lines: [
            `Game: Slots, in ${c.label}`,
            hits.lines[0],
            purple
              ? rowLine(o, "slot", SLOT_PURPLE, "Bitvest's default purple row: every prize is 20x or more, on 4.1% of lines")
              : "Row: Orange (your purple row is custom; Orange hits 20x or more on 1.87% of lines, 98.24% payback)",
            ...hits.lines.slice(1),
          ],
          auto: hits.auto,
          rounds: hits.rounds,
        };
      },
    },
    {
      name: "Win 3+ of a kind payouts on Slots",
      match: /^win 3\+ of a kind payouts on slots?$/i,
      order: 30,
      plan: (left, c, o) => {
        const purple = o.rows === "custom" || sameRow(o.purple.slot, SLOT_PURPLE);
        // A spin of 20 lines pays out on at least one of them 57% of the time.
        const n = cap(left, 0.57);
        return {
          game: "slot",
          custom: purple ? { game: "slot", values: SLOT_PURPLE } : null,
          lines: [
            `Game: Slots, in ${c.label}`,
            `Bet: ${c.betText} a line, 20 lines (${c.many(20)} a spin), no increase on win or loss`,
            purple
              ? rowLine(o, "slot", SLOT_PURPLE, "Bitvest's default purple row: it loses least and swings least")
              : "Row: Orange (your purple row is custom, and Orange is the next steadiest)",
            capLine(n),
          ],
          auto: { row: purple ? "purple" : "orange", bits: 20, games: n },
          rounds: left / 0.83, // lines that pay per spin, on average
        };
      },
    },
    {
      name: "Slot plays",
      match: /^slot plays$/i,
      order: 60,
      plan: (left, c, o) => {
        const purple = o.rows === "custom" || sameRow(o.purple.slot, SLOT_PURPLE);
        return {
          game: "slot",
          custom: purple ? { game: "slot", values: SLOT_PURPLE } : null,
          lines: [
            `Game: Slots, in ${c.label}`,
            `Bet: ${c.betText}, 1 line (the least a spin can cost)`,
            purple
              ? rowLine(o, "slot", SLOT_PURPLE, "Bitvest's default purple row: it loses least and swings least")
              : "Row: Orange (your purple row is custom, and Orange is the next steadiest)",
            `Auto-Bet stops after ${s(left, "spin")}`,
          ],
          auto: { row: purple ? "purple" : "orange", bits: 1, games: left },
        };
      },
    },

    {
      // Every line of a spin counts, and each costs one bet, so 20 at a time
      // costs no more than 1 and is 20 times faster. Before Slot plays in Run
      // all: these spins count for that one too.
      name: "Slot lines played",
      match: /^slot lines played$/i,
      order: 55,
      plan: (left, c, o) => {
        const purple = o.rows === "custom" || sameRow(o.purple.slot, SLOT_PURPLE);
        const row = purple ? "purple" : "orange";
        const spins = Math.floor(left / 20);
        const rest = left % 20;
        const runs = [...(spins ? [[20, spins]] : []), ...(rest ? [[rest, 1]] : [])];
        const autos = runs.map(([bits, games]) => ({ row, bits, games }));
        const more = autos.slice(1).map((auto) => ({ auto, wait: 1000 }));
        // Lines shown rounded ("1.20K") may leave a few over after an exact run.
        if (o.round) {
          const bits = Math.min(20, o.round);
          more.push({ auto: { row, bits, games: Math.ceil(o.round / bits) }, wait: LAG_MS });
        }
        return {
          game: "slot",
          custom: purple ? { game: "slot", values: SLOT_PURPLE } : null,
          lines: [
            `Game: Slots, in ${c.label}`,
            `Bet: ${c.betText} a line, ${runs.map(([bits, games]) => `${s(games, "spin")} of ${s(bits, "line")}`).join(", then ")}`,
            purple
              ? rowLine(o, "slot", SLOT_PURPLE, "Bitvest's default purple row: it loses least and swings least")
              : "Row: Orange (your purple row is custom, and Orange is the next steadiest)",
            `Auto-Bet stops after ${s(spins + (rest ? 1 : 0), "spin")} (${s(left, "line")})`,
            `Cost: about ${c.many(fmt(left * 0.0176))} on average, 1.8% of what's bet`,
          ],
          auto: autos[0],
          more,
        };
      },
    },

    // ------------------------------------------------------------ Plinko
    // Partners: with both open, one run does both (see plinkoPlan). Plays
    // goes first in Run all, as its bits count for Bits dropped too.
    {
      name: "Plinko plays",
      match: /^plinko plays$/i,
      order: 35,
      partner: "Bits dropped",
      plan: (left, c, o) => plinkoPlan("plays", left, c, o),
    },
    {
      name: "Bits dropped",
      match: /^bits dropped$/i,
      order: 40,
      partner: "Plinko plays",
      plan: (left, c, o) => plinkoPlan("bits", left, c, o),
    },
    ...[
      [50, 10, 0.00418, 0.00052, "0.42%", "0.05%"],
      [20, 12, 0.02127, 0.00418, "2.13%", "0.42%"],
    ].map(([x, order, pCustom, pRed, tCustom, tRed]) => ({
      name: `Hit ${x}x or higher on Plinko`,
      match: new RegExp(`^hit ${x}x or higher on plinko$`, "i"),
      order,
      plan: (left, c, o) => {
        const custom = o.rows === "custom";
        const n = cap(left, custom ? pCustom : pRed);
        return {
          game: "bitdrop",
          custom: custom ? { game: "bitdrop", values: PLINKO_HIGH } : null,
          lines: [
            `Game: Plinko, in ${c.label}`,
            `Bet: ${c.betText}, 1 bit a play, so every hit is ${x}x on the whole bet`,
            custom
              ? rowLine(o, "bitdrop", PLINKO_HIGH, `${tCustom} of bits land on ${x}x or more, 98.28% payback`)
              : `Row: Red (the best default row for this: ${tRed} of bits land on ${x}x or more)`,
            capLine(n),
          ],
          auto: { row: custom ? "purple" : "red", bits: 1, games: n },
          rounds: left / (custom ? pCustom : pRed),
        };
      },
    })),

    // ---------------------------------------------------------- Bit Spin
    {
      name: "Hit 15x or higher on Bit Spin",
      match: /^hit 15x or higher on bit ?spin$/i,
      order: 10,
      plan: (left, c) => {
        return {
          game: "bitspin",
          lines: [`Game: Bit Spin, in ${c.label}`, `Bet: ${c.betText}, no increase on win or loss`, "Row: Red (its 15x prize comes up on 1 spin in 16)", hitLine(left)],
          auto: { row: "red", ...hitStop(left) },
        };
      },
    },
    {
      name: "Hit 7.77x exactly on Bit Spin",
      match: /^hit 7\.77x exactly on bit ?spin$/i,
      order: 15,
      plan: (left, c, o) => {
        if (o.rows === "default") return needsCustom("one with a 7.77x prize");
        return {
          game: "bitspin",
          custom: { game: "bitspin", values: BITSPIN_777 },
          lines: [`Game: Bit Spin, in ${c.label}`, `Bet: ${c.betText}, no increase on win or loss`, rowLine(o, "bitspin", BITSPIN_777, "7.77x on 1 spin in 8, 98.13% payback"), hitLine(left)],
          auto: { row: "purple", ...hitStop(left) },
        };
      },
    },
    {
      name: "Hit 7x or higher on Bit Spin",
      match: /^hit 7x or higher on bit ?spin$/i,
      order: 20,
      plan: (left, c) => {
        return {
          game: "bitspin",
          lines: [`Game: Bit Spin, in ${c.label}`, `Bet: ${c.betText}, no increase on win or loss`, "Row: Orange (its 7x prize comes up on 1 spin in 8)", hitLine(left)],
          auto: { row: "orange", ...hitStop(left) },
        };
      },
    },

    // -------------------------------------------------------------- Keno
    {
      // 2 spots, Blue pays 1x for no hits (56% of bets), 0 for one and 7x for
      // both (6.01%), so every win is a hit. Top/Bottom Blue hits a little
      // more often (6.92%) and pays back 98.3%, but 1.3% of that is prizes of
      // 143x and up that most runs never see: without them it costs more, and
      // it swings far more.
      name: "Hit 5x or higher on Keno",
      match: /^hit 5x or higher on keno$/i,
      order: 15,
      plan: (left, c) => ({
        game: "keno",
        keno: { mode: "spot", spots: 2 },
        lines: [
          `Game: Keno, in ${c.label}`,
          `Bet: ${c.betText}, no increase on win or loss`,
          "Board: Spot mode, 2 spots marked, Blue payline (7x on 6% of bets, your bet back on 56%, 98.1% payback)",
          `Auto-Bet stops after ${s(left, "win")} (every win is a 7x hit; break-even payouts don't count), about ${fmt(left / 0.0601)} bets`,
        ],
        auto: { row: "blue", even: "loss", ...hitStop(left) },
      }),
    },
    {
      name: "Winning bets on Keno",
      match: /^winning bets on keno$/i,
      order: 20,
      choices: [
        { value: "cheap", label: "Cheapest: Top/Bottom, Blue (32% of bets win, 98.3% payback)" },
        { value: "fast", label: "Fastest: 2 spots, Teal (44% of bets win, 94% payback)" },
      ],
      plan: (left, c, o) => {
        const fast = o.choice === "fast";
        return {
          game: "keno",
          keno: fast ? { mode: "spot", spots: 2 } : { mode: "tb" },
          lines: [
            `Game: Keno, in ${c.label}`,
            `Bet: ${c.betText}, no increase on win or loss`,
            fast
              ? "Board: Spot mode, 2 spots marked, Teal payline (about 2.3 bets a win, losing about 0.14 TOK a win)"
              : "Board: Top/Bottom mode, top half marked, Blue payline (about 3.2 bets a win, losing about 0.05 TOK a win)",
            `Auto-Bet stops after ${s(left, "win")} (break-even payouts don't count)`,
          ],
          auto: { row: fast ? "teal" : "blue", win_def: "profit", even: "loss", "stop-wins": left },
        };
      },
    },
    {
      name: "Hit numbers in Keno",
      match: /^hit numbers in keno$/i,
      order: 30,
      plan: (left, c) => {
        // 40 numbers marked, 20 drawn of 80: 10 hits a game on average.
        const n = Math.ceil((left / 10) * 1.3) + 20;
        return {
          game: "keno",
          keno: { mode: "tb" },
          lines: [
            `Game: Keno, in ${c.label}`,
            `Bet: ${c.betText}, no increase on win or loss`,
            "Board: Top/Bottom mode, top half marked (about 10 hits a game), Blue payline (98.3% payback, the steadiest)",
            capLine(n),
          ],
          auto: { row: "blue", games: n },
          rounds: left / 10,
        };
      },
    },
    {
      name: "Play games of Top Bottom Keno",
      match: /^play games of top ?\/? ?bottom keno$/i,
      order: 40,
      plan: (left, c) => ({
        game: "keno",
        keno: { mode: "tb" },
        lines: [
          `Game: Keno, in ${c.label}`,
          `Bet: ${c.betText}, no increase on win or loss`,
          "Board: Top/Bottom mode, top half marked, Blue payline (98.3% payback, the steadiest)",
          `Auto-Bet stops after ${s(left, "game")}`,
        ],
        auto: { row: "blue", games: left },
      }),
    },
    {
      name: "Mark 10 numbers in Keno",
      match: /^mark 10 numbers in keno$/i,
      order: 50,
      plan: (left, c) => ({
        game: "keno",
        keno: { mode: "spot", spots: 10 },
        lines: [
          `Game: Keno, in ${c.label}`,
          `Bet: ${c.betText}, no increase on win or loss`,
          "Board: Spot mode, 10 spots marked, Blue payline (98.3% payback, the steadiest with 10 spots)",
          `Auto-Bet stops after ${s(left, "game")}`,
        ],
        auto: { row: "blue", games: left },
      }),
    },
    // Like the Dice ones below: the player picks the bet size, and Win goes
    // before Bet in Run all.
    ...[
      ["Win satoshis or TOK on Keno", /^win satoshis or tok on keno$/i, "win", 1],
      ["Bet satoshis or TOK on Keno", /^bet satoshis or tok on keno$/i, "bet", 2],
    ].map(([name, match, kind, order]) => ({
      name,
      match,
      order,
      betSize: true,
      betParts: KENO_PARTS,
      plan: (left, c, o) => kenoWagerPlan(kind, left, c, o),
    })),

    // ---------------------------------------------------------- Roulette
    // Bitvest's Roulette has one zero and pays 97.3% (36 back for 37 numbers).
    {
      // One chip on each: at most one wins a spin, so "Stop after wins" fits.
      name: "Win straight 7, 17 or 27 bets on Roulette",
      match: /^win straight 7,? ?17 or 27 bets on roulette$/i,
      order: 10,
      plan: (left, c) => ({
        game: "roulette",
        roulette: { 7: 1, 17: 1, 27: 1 },
        bet: c.amount(3),
        lines: [
          `Game: Roulette, in ${c.label}`,
          `Board: cleared, then ${c.many(1)} on each of 7, 17 and 27 (Start Bet ${c.many(3)}, the board's total)`,
          "A spin wins 1 time in 12 or so (3 numbers in 37), paying 36 on the winning chip",
          `Auto-Bet stops after ${s(left, "win")}; on average each win costs about ${c.label === "TOK" ? "1 TOK" : "1 satoshi"}`,
        ],
        auto: { win_def: "profit", "stop-wins": left },
      }),
    },
    {
      // Red and black, 1 each: on every spin but a zero one of them wins
      // (back to even), so a break-even spin counts as a win here. The quest
      // name hasn't been seen yet, so this matches the likely wordings.
      name: "Win color bets on Roulette",
      match: /^(?=.*\bwin)(?=.*\broulette\b)(?=.*\b(colou?rs?|red|black)\b).*$/i,
      order: 20,
      plan: (left, c) => ({
        game: "roulette",
        roulette: { "1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36": 1, "2,4,6,8,10,11,13,15,17,20,22,24,26,28,29,31,33,35": 1 },
        bet: c.amount(2),
        lines: [
          `Game: Roulette, in ${c.label}`,
          `Board: cleared, then ${c.many(1)} on Red and ${c.many(1)} on Black (Start Bet ${c.many(2)}, the board's total)`,
          "One colour wins on every spin but a zero (36 in 37), so you only lose the 2 chips on a zero",
          `Auto-Bet stops after ${s(left, "colour win")} (a spin that comes back even counts)`,
        ],
        auto: { win_def: "profit", even: "win", "stop-wins": left },
      }),
    },

    {
      // One chip is the least a spin can cost; on Red it swings least. After
      // the two above in Run all: their spins count for this too.
      name: "Roulette plays",
      match: /^roulette plays$/i,
      order: 30,
      plan: (left, c) => ({
        game: "roulette",
        roulette: { "1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36": 1 },
        bet: c.amount(1),
        lines: [
          `Game: Roulette, in ${c.label}`,
          `Board: cleared, then ${c.many(1)} on Red (the least a spin can cost)`,
          "Red wins 18 times in 37 and pays 2x, so a spin costs under 3% of the bet on average",
          `Auto-Bet stops after ${s(left, "spin")}`,
        ],
        auto: { games: left },
      }),
    },

    // --------------------------------------------------------- Blackjack
    {
      // An ace and a ten-value card as the first two: 2 × 4/13 × 1/13 of
      // hands (about 4.7%), whatever the strategy. Before Doubles and Hands
      // played in Run all: its hands count for those too.
      name: "Natural Blackjacks",
      match: /^natural blackjacks?$/i,
      order: 20,
      plan: (left, c) => {
        const n = cap(left, 0.0473);
        return {
          game: "blackjack",
          lines: [
            `Game: Blackjack, in ${c.label}`,
            `Bet: ${c.betText}, no increase on win or loss`,
            "Plays your Blackjack Auto-Bet strategy as it's set; a natural (an ace and a ten-value card first) comes on about 1 hand in 21, whatever the strategy",
            capLine(n),
          ],
          auto: { games: n },
          rounds: left / 0.0473,
        };
      },
    },
    {
      // 5.44% of rounds with the standard strategy (simulated, as above).
      name: "Reach 21 with 3+ cards in Blackjack",
      match: /^reach 21 with 3\+ cards in blackjack$/i,
      order: 22,
      plan: (left, c) => {
        const n = cap(left, 0.0544);
        return {
          game: "blackjack",
          lines: [
            `Game: Blackjack, in ${c.label}`,
            `Bet: ${c.betText}, no increase on win or loss`,
            "Plays your Blackjack Auto-Bet strategy as it's set (the standard one makes 21 with 3 or more cards on about 1 hand in 18)",
            capLine(n),
          ],
          auto: { games: n },
          rounds: left / 0.0544,
        };
      },
    },
    {
      // 2.54% of rounds with the standard strategy (simulated, as above); a
      // hand can only be split once. Rarer than doubles, so it goes first.
      name: "Splits in Blackjack",
      match: /^splits in blackjack$/i,
      order: 25,
      plan: (left, c) => {
        const n = cap(left, 0.0254);
        return {
          game: "blackjack",
          lines: [
            `Game: Blackjack, in ${c.label}`,
            `Bet: ${c.betText}, no increase on win or loss`,
            "Plays your Blackjack Auto-Bet strategy as it's set (the standard one splits on about 1 hand in 39)",
            `About ${fmt(left / 0.0254)} hands on average, costing about ${c.many(fmt(Math.max(1, (left / 0.0254) * 0.0097)))}`,
            capLine(n),
          ],
          auto: { games: n },
          rounds: left / 0.0254,
        };
      },
    },
    {
      name: "Doubles in Blackjack",
      match: /^doubles in blackjack$/i,
      order: 30,
      plan: (left, c) => {
        const n = cap(left, 0.0759);
        return {
          game: "blackjack",
          lines: [
            `Game: Blackjack, in ${c.label}`,
            `Bet: ${c.betText}, no increase on win or loss`,
            "Plays your Blackjack Auto-Bet strategy as it's set (the standard one doubles on about 1 hand in 13)",
            capLine(n),
          ],
          auto: { games: n },
          rounds: left / 0.0759,
        };
      },
    },
    {
      name: "Blackjack hands played",
      match: /^blackjack hands played$/i,
      order: 40,
      plan: (left, c) => ({
        game: "blackjack",
        lines: [
          `Game: Blackjack, in ${c.label}`,
          `Bet: ${c.betText}, no increase on win or loss`,
          "Plays your Blackjack Auto-Bet strategy as it's set",
          `Auto-Bet stops after ${s(left, "hand")}`,
        ],
        auto: { games: left },
      }),
    },

    ...[
      ["Win satoshis or TOK on Blackjack", /^win satoshis or tok on blackjack$/i, "win", 1],
      ["Bet satoshis or TOK on Blackjack", /^bet satoshis or tok on blackjack$/i, "bet", 2],
    ].map(([name, match, kind, order]) => ({
      name,
      match,
      order,
      betSize: true,
      plan: (left, c, o) => blackjackWagerPlan(kind, left, c, o),
    })),

    // ------------------------------------------------------------- Mines
    {
      // 3x3 is the smallest board: with 1 mine, all 8 safe tiles come up 1
      // round in 9. Every win is a cleared board, so Stop after wins fits.
      name: "Clear a whole board on Mines",
      match: /^clear a whole board on mines$/i,
      order: 10,
      plan: (left, c) =>
        minesRounds(left, c, { side: 3, mines: 1, tiles: 8 }, "every safe tile: 1 round in 9 clears it, the best chance on any board, paying 8.865x", "cleared board", { win_def: "profit", "stop-wins": left }),
    },
    {
      // The likeliest of all setups paying 5x or more: 231 in 1,176. Every
      // win pays 5.014x, so Stop after wins counts only rounds that qualify.
      name: "Win at 5x or higher on Mines",
      match: /^win at 5x or higher on mines$/i,
      order: 12,
      plan: (left, c) =>
        minesRounds(left, c, { side: 7, mines: 27, tiles: 2, pays: 5 }, "19.6% of rounds win, paying 5.014x, the closest Mines gets to 5x from above", "win", { win_def: "profit", "stop-wins": left }),
    },
    {
      // Before the round quests: its 7x7 rounds and wins count for those too.
      name: "Reveal safe tiles on Mines",
      match: /^reveal safe tiles on mines$/i,
      order: 27,
      plan: minesTilesPlan,
    },
    // One per board size. 4x4, 5x5 and 7x7 have been seen; 3x3 and 6x6 are
    // guessed to be named the same way.
    ...[
      [3, "89%", "1.108x"],
      [4, "94%", "1.050x"],
      [5, "96%", "1.026x"],
      [6, "97%", "1.013x"],
      [7, "98%", "1.005x"],
    ].map(([side, wins, pays], i) => ({
      name: `Mines rounds on a ${side}x${side} board`,
      match: new RegExp(`^mines rounds on a ${side}x${side} board$`, "i"),
      order: 28 + i,
      plan: (left, c) => minesRounds(left, c, { side, mines: 1, tiles: 1 }, `${wins} of rounds win, paying ${pays}`, "round", { games: left }),
    })),
    {
      name: "Winning rounds on Mines",
      match: /^winning rounds on mines$/i,
      order: 36,
      plan: (left, c) => minesRounds(left, c, MINES_SAFEST, "98% of rounds win, the most Mines allows, paying 1.005x", "win", { win_def: "profit", "stop-wins": left }),
    },
    {
      name: "Mines rounds played",
      match: /^mines rounds played$/i,
      order: 45,
      plan: (left, c) => minesRounds(left, c, MINES_SAFEST, "98% of rounds win, the most Mines allows, paying 1.005x", "round", { games: left }),
    },
    ...[
      ["Win on Mines (TOK, satoshis if BTC is enabled)", /^win on mines \(tok, satoshis if btc is enabled\)$/i, "win", 1],
      ["Bet on Mines (TOK, satoshis if BTC is enabled)", /^bet on mines \(tok, satoshis if btc is enabled\)$/i, "bet", 2],
    ].map(([name, match, kind, order]) => ({
      name,
      match,
      order,
      betSize: true,
      plan: (left, c, o) => minesWagerPlan(kind, left, c, o),
    })),

    // Bet sizes go to the player: the popup has a Bet field (about 1/1000
    // of what's left to start with). Win before Bet in Run all: the bets made
    // winning count as wagered too.
    ...[
      ["Win satoshis or TOK on Dice", /^win satoshis or tok on dice$/i, "win", 1, null],
      ["Bet satoshis or TOK on Dice", /^bet satoshis or tok on dice$/i, "bet", 2, null],
      ["Tokens won", /^tokens won$/i, "win", 3, "tokens"],
      ["Satoshis won", /^satoshis won$/i, "win", 4, "bitcoins"],
      ["Tokens bet", /^tokens bet$/i, "bet", 5, "tokens"],
      ["Satoshis bet", /^satoshis bet$/i, "bet", 6, "bitcoins"],
    ].map(([name, match, kind, order, only]) => ({
      name,
      match,
      order,
      betSize: true,
      plan: (left, c, o) => wagerPlan(kind, left, only ? COINS[only] : c, o, only),
    })),
  ];

  // --------------------------------------------------------------- estimates
  // What a plan will likely take: { rounds, ms, cost, bad, coin }. cost is the
  // average in TOK or satoshis; bad is what about 1 run in 20 goes over. Both
  // come from the rounds expected and what one bet of that setup loses on
  // average (edge) and swings (sd), per unit bet. Sums of many bets spread
  // with the square root of their number, also when a run stops at so many wins.
  const minesOdds = ({ side, mines, tiles }) => {
    let p = 1;
    for (let i = 0; i < tiles; i++) p *= (side * side - mines - i) / (side * side - i);
    return p;
  };
  // { edge, sd, win: chance a round counts as a win for Stop after wins }.
  function odds(plan) {
    const { game, auto } = plan;
    const flat = (p, pays) => ({ edge: 1 - p * pays, sd: pays * Math.sqrt(p * (1 - p)), win: p });
    if (game === "dice") {
      const p = Number(plan.dice.chance) / 100;
      return flat(p, 0.99 / p);
    }
    if (game === "mines") {
      const p = minesOdds(plan.mines);
      return flat(p, Math.floor(985 / p + 1e-6) / 1000);
    }
    if (B.rows.GAMES[game]) {
      const row = plan.custom?.values || B.rows.DEFAULTS[game][auto.row] || SLOT_PURPLE;
      const x = B.rows.stats(game, row, 1.0001);
      return { edge: 1 - x.payback, sd: x.sd, win: x.hit };
    }
    if (game === "keno") {
      if (plan.keno.mode === "tb") return { edge: 1 - KENO_PAYS, sd: KENO_SD, win: 0.32 };
      if (plan.keno.spots === 2) return auto.row === "teal" ? { edge: 0.06, sd: 1.1, win: 0.44 } : { edge: 0.019, sd: 1.6, win: 0.0601 };
      return { edge: 0.017, sd: 4, win: 0.3 };
    }
    if (game === "roulette") {
      const chips = Object.values(plan.roulette);
      if (chips.length === 3) return { edge: 1 / 37, sd: 3.28, win: 3 / 37 };
      return chips.length === 2 ? { edge: 1 / 37, sd: 0.163, win: 36 / 37 } : { edge: 1 / 37, sd: 1, win: 18 / 37 };
    }
    return { edge: 0.0097, sd: 1.15, win: 0.433 }; // Blackjack, the standard strategy
  }
  // How long one Auto-Bet round takes, assuming Bitvest's speed slider is on
  // Instant (above 8), so without animations. Best is what your own Auto-Bets
  // really did (watchSpeed). Without that, two things are left and the slower
  // one decides: the bets a second Bitvest takes, and the time your connection
  // needs, as each bet waits for the reply to the last.
  //
  // Bitvest's limits by the whole stake of a round (TOK or satoshis), from its
  // own bet_rate_rule as of 2026-12-31: [stake from, bets per BET_WINDOW], 0 for
  // no limit. A stake of nothing gets one.
  const BET_WINDOW = 1050;
  const BET_RATES = {
    tokens: [[3000, 0], [1500, 14], [1000, 12], [500, 11], [100, 9], [50, 8], [25, 7], [10, 6], [0, 5]],
    bitcoins: [[1000, 0], [500, 14], [100, 10], [50, 8], [25, 7], [10, 6], [0, 5]],
  };
  const tierOf = (stake, coin) => BET_RATES[coin].find(([from]) => stake >= from);
  function limitMs(stake, coin) {
    if (!(stake > 0)) return BET_WINDOW;
    const rate = tierOf(stake, coin)[1];
    return rate ? BET_WINDOW / rate : 0;
  }

  // Your connection: how long Bitvest took over the page's own requests, as the
  // browser timed them (nothing is sent for this). Bets and the like go to
  // action.php. When there are none, the page's background updates show how the
  // connection is now: they take longer, but by about the same factor each time,
  // which is learned while you bet.
  const REPLY_GUESS = 250;
  const UPDATE_RATIO = 0.65; // a bet's time over an update's, until yours is known (190 and 300 ms, measured once)
  const REPLY_KEEP_MS = 10 * 60 * 1000; // older ones say little about now
  define("questReply", null); // the last known { bet, update }
  const replies = { action: [], update: [] };
  const part = (times, p) => [...times].sort((a, b) => a - b)[Math.floor(times.length * p)];
  const recent = (kind) => {
    const times = replies[kind].filter((r) => performance.now() - r.at < REPLY_KEEP_MS).map((r) => r.ms);
    return times.length >= 3 ? part(times, 0.5) : 0;
  };
  // What a bet's reply takes now, or 0 if nothing tells.
  const betReply = () => {
    const kept = settings.questReply;
    return recent("action") || recent("update") * (kept ? kept.bet / kept.update : UPDATE_RATIO) || kept?.bet || 0;
  };
  const replyMs = () => betReply() || REPLY_GUESS;
  function watchReplies() {
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          const kind = /^https:\/\/[^/]*\/(action|update)\.php/.exec(e.name)?.[1];
          if (!kind || !(e.duration > 0)) continue;
          replies[kind].push({ ms: e.duration, at: e.startTime + e.duration });
          if (replies[kind].length > 30) replies[kind].shift();
        }
        const now = { bet: Math.round(recent("action")), update: Math.round(recent("update")) };
        const kept = settings.questReply;
        if (now.bet && now.update && (!kept || ["bet", "update"].some((k) => Math.abs(now[k] - kept[k]) > kept[k] * 0.15))) B.set("questReply", now);
      }).observe({ type: "resource", buffered: true });
    } catch {} // the guess will do
  }

  // What your Auto-Bets did, by game, coin and stake tier (as the limit goes by
  // that): { "dice:tokens:10": { ms: per round, reply: betReply() then } }.
  define("questSpeed", {});
  const LIMITED = 1.15; // up to this far over Bitvest's limit, the limit is what held it back
  const REQUESTS = { blackjack: 3 }; // a deal and about two decisions a hand
  const speedKey = (game, stake, coin) => `${game}:${coin}:${stake > 0 ? tierOf(stake, coin)[0] : "none"}`;
  // A connection that has since got slower or faster moves it along.
  const forNow = (seen) => seen.ms * (betReply() && seen.reply ? Math.min(3, Math.max(1 / 3, betReply() / seen.reply)) : 1);
  function pace(game, stake, coin) {
    const limit = limitMs(stake, coin);
    const all = settings.questSpeed || {};
    const seen = all[speedKey(game, stake, coin)];
    if (seen && seen.ms <= limit * LIMITED) return seen.reply && betReply() > seen.reply * LIMITED ? Math.max(seen.ms, betReply() * (REQUESTS[game] || 1)) : seen.ms;
    if (seen) return Math.max(limit, forNow(seen));
    // Another stake on this game tells how long its rounds take, if it was the
    // connection that held it back.
    const waits = Object.entries(all)
      .filter(([key, v]) => {
        const [g, c, from] = key.split(":");
        return g === game && from !== "none" && v.ms > limitMs(Number(from) || 1, c) * LIMITED;
      })
      .map(([, v]) => forNow(v));
    return Math.max(limit, waits.length ? part(waits, 0.5) : replyMs() * (REQUESTS[game] || 1));
  }
  const paceKnown = (game) => !REQUESTS[game] || Object.keys(settings.questSpeed || {}).some((key) => key.startsWith(`${game}:`));

  // Counts the bets a second of any Auto-Bet, ours or yours, by Bitvest's Total
  // Plays: a first figure after SPEED_FIRST_MS, then a new one every
  // SPEED_NEXT_MS. Only where it says something about our runs: on Instant, a
  // flat bet in TOK or BTC, no delay between bets, and the tab in view
  // (browsers slow down the timers of hidden ones).
  const SPEED_FIRST_MS = 5000;
  const SPEED_NEXT_MS = 30000;
  const SPEED_PLAYS = 10;
  const atInstant = () => Number($id("game-speed")?.value) > 8;
  let clock = null; // { key, n, at, from: { n, at }, wait }
  function watchSpeed() {
    const value = (id) => Number($id(id)?.value) || 0;
    const coin = $id("auto-currency-select")?.value;
    const plays = Number((document.querySelector(".auto_bet .total_plays")?.textContent || "").replace(/,/g, ""));
    const flat = ["auto-win", "auto-loss"].every((id) => [0, 1].includes(value(id)));
    if (!settings[KEY] || document.hidden || !autoRunning() || !atInstant() || !BET_RATES[coin] || !flat || value("auto-delay") || !Number.isFinite(plays)) return clockEnd();
    const game = $id("auto-game-select").value;
    const lines = game === "slot" || game === "bitdrop" ? Math.max(1, value("auto-bits")) : 1;
    const stake = Math.round((value("auto-start") / (coin === "bitcoins" ? 1e-8 : 1)) * lines);
    const key = speedKey(game, stake, coin);
    if (clock && (clock.key !== key || plays < clock.n)) clockEnd();
    if (!clock) return void (clock = { key, n: plays, at: 0, from: null, wait: SPEED_FIRST_MS });
    if (plays === clock.n) return;
    clock.n = plays;
    clock.at = Date.now();
    clock.from ??= { n: plays, at: clock.at }; // the first change seen, as the count may have stood still before
    if (clock.at - clock.from.at >= clock.wait && clockSave()) Object.assign(clock, { from: { n: plays, at: clock.at }, wait: SPEED_NEXT_MS });
  }
  function clockSave() {
    const plays = clock.n - clock.from.n;
    const ms = (clock.at - clock.from.at) / plays;
    if (plays < SPEED_PLAYS || !(ms > 20 && ms < 60000)) return false;
    const old = settings.questSpeed?.[clock.key];
    const mix = (a, b) => Math.round(old ? (a + b) / 2 : b); // one odd stretch shouldn't decide it
    B.set("questSpeed", { ...settings.questSpeed, [clock.key]: { ms: mix(old?.ms, ms), reply: old?.reply && betReply() ? mix(old.reply, betReply()) : Math.round(betReply() || old?.reply || 0) } });
    return true;
  }
  // What's left of the last stretch counts too, if it was long enough.
  function clockEnd() {
    if (clock?.from && clock.at - clock.from.at >= SPEED_FIRST_MS) clockSave();
    clock = null;
  }
  function estimate(plan, coin) {
    const key = plan.coin || coin;
    const unit = key === "bitcoins" ? 1e-8 : 1;
    const o = odds(plan);
    // The runs, without the top-ups that only cover Bitvest's rounding.
    const runs = [plan, ...(plan.more || []).filter((m) => m.wait !== LAG_MS)];
    let rounds = 0;
    let ms = 0;
    let cost = 0;
    let spread = 0;
    let staked = 0;
    for (const [i, run] of runs.entries()) {
      const a = run.auto;
      const n =
        i === 0 && plan.rounds ? plan.rounds : a["stop-wins"] ? a["stop-wins"] / o.win : a["stop-losses"] ? a["stop-losses"] / (1 - o.win) : Number(a.games) || 0;
      const bet = Number(run.bet || plan.bet || COINS[key].bet) / unit;
      const lines = a.bits || 1;
      rounds += n;
      ms += n * pace(plan.game, lines * bet, key);
      staked += n * lines * bet;
      cost += n * lines * bet * o.edge;
      spread += n * lines * (bet * o.sd) ** 2;
    }
    return { rounds, ms, known: paceKnown(plan.game), cost, bad: Math.min(staked, cost + 1.65 * Math.sqrt(spread)), coin: key };
  }
  const amount = (n, coin) => (n < 1 ? `under ${coin === "bitcoins" ? "1 satoshi" : "1 TOK"}` : COINS[coin].many(fmt(n)));
  function spellMs(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    if (ms < 60000) return "under a minute";
    if (m < 60) return `about ${m} minute${m === 1 ? "" : "s"}`;
    const h = Math.floor(m / 60);
    const rest = Math.round((m % 60) / 5) * 5;
    return `about ${h + (rest === 60 ? 1 : 0)} hour${h + (rest === 60 ? 1 : 0) === 1 ? "" : "s"}${rest && rest !== 60 ? ` ${rest} min` : ""}`;
  }
  const estimateLines = (e, plan) => [
    ...(plan.lines.some((l) => /^Cost:/.test(l) || /costing about/.test(l)) ? [] : [`Cost: ${e.cost < 1 ? "" : "about "}${amount(e.cost, e.coin)} on average`]),
    ...(plan.lines.some((l) => /^(Likely range|Risk):|most runs cost under/.test(l)) ? [] : [`With bad luck: ${e.bad < 1 ? "" : "up to about "}${amount(e.bad, e.coin)} (1 run in 20 costs more)`]),
    `Time: ${spellMs(e.ms)} at Instant speed${e.known ? "" : " (a rough guess until a run on this game has been timed)"}`,
  ];

  // Everything still to do today, for the lines under the quests, the chain
  // alarm and the toolbar dashboard: { ms, known, costs: { coin: { cost, bad } },
  // open, noAssist }. A pair of quests one run can do together counts once.
  function outlook() {
    if (!settings[KEY]) return null;
    const open = B.questRows().filter((r) => r.matches(".incomplete:not(.expired)"));
    const list = runnable();
    const out = { ms: 0, known: true, costs: {}, open: open.length, noAssist: open.length - list.length };
    const paired = new Set();
    for (const q of list) {
      const left = questLeft(q.quest);
      if (!left || paired.has(q.recipe.name)) continue;
      const also = partnerLeft(q.recipe, list);
      if (also) paired.add(q.recipe.partner);
      const e = estimate(q.recipe.plan(left, COINS.tokens, context(q.recipe.choices?.[0].value, null, questRound(q.quest), also)), "tokens");
      out.ms += e.ms;
      out.known &&= e.known;
      const c = (out.costs[e.coin] ??= { cost: 0, bad: 0, over: 0 });
      c.cost += e.cost;
      c.over += (e.bad - e.cost) ** 2;
      c.bad = c.cost + Math.sqrt(c.over); // bad luck on every quest at once is far rarer
    }
    return out;
  }
  B.assist = { outlook, spellMs, amount };

  // Quest types seen so far with no low-risk setup known yet (none now): no
  // Assist button, only a line in the Quest guide.
  const NO_SETUP = [];

  const recipeFor = (name) => RECIPES.find((r) => r.match.test(name.trim()));

  // "1.92M / 2.72M" -> how many more, rounded up, or null.
  function remaining(text) {
    const num = (s) => {
      const m = /^([\d.,]+)\s*([KMB])?$/i.exec(s.trim());
      if (!m) return NaN;
      return parseFloat(m[1].replace(/,/g, "")) * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] || "").toUpperCase()] || 1);
    };
    const parts = (text || "").split("/");
    if (parts.length !== 2) return null;
    const left = Math.ceil(num(parts[1]) - num(parts[0]));
    return Number.isFinite(left) && left > 0 ? left : null;
  }

  // How far off those numbers can be: one unit of the last digit shown, in
  // "109.62K" 10; 0 when they're written out in full.
  function rounding(text) {
    return Math.max(
      0,
      ...(text || "").split("/").map((part) => {
        const m = /^[\d,]+(?:\.(\d+))?\s*([KMB])$/i.exec(part.trim());
        return m ? Math.round({ K: 1e3, M: 1e6, B: 1e9 }[m[2].toUpperCase()] / 10 ** (m[1] || "").length) : 0;
      })
    );
  }

  // ------------------------------------------------------------- Auto-Bet

  const $id = (id) => document.getElementById(id);
  const autoRunning = () => {
    const b = $id("auto-start-button");
    return !!b && (b.disabled || /running/i.test(b.textContent));
  };
  // Really betting. Bitvest also greys the button out at other times: while
  // Blackjack loads, or works out your table's house edge ("Checking…").
  const betting = () => /running/i.test($id("auto-start-button")?.textContent || "");
  const checkingEdge = () => /checking/i.test($id("auto-start-button")?.textContent || "");
  const activeGame = () => document.querySelector(".game.active")?.dataset.game || "";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function waitFor(test, ms = 3000) {
    for (let t = 0; t < ms; t += 100) {
      if (test()) return true;
      await sleep(100);
    }
    return test();
  }

  // While a game is still playing out (the last draw after our Stop, say),
  // Bitvest silently ignores a new game, coin, board or Start. So each step
  // asks again until it has taken, or `until` has passed.
  const BUSY_MS = 10 * 1000;
  async function keepTrying(until, act, ok) {
    for (;;) {
      act();
      if (await waitFor(ok, 500)) return true;
      if (Date.now() >= until) return false;
    }
  }
  // The same for a board that throws when it didn't take the setup.
  const notTaken = (message) => Object.assign(new Error(message), { retry: true });
  async function untilTaken(until, set) {
    for (;;) {
      try {
        return await set();
      } catch (err) {
        if (!err.retry || Date.now() >= until) throw err;
        await sleep(500);
      }
    }
  }

  function setValue(id, value, events = ["input", "change"]) {
    const node = $id(id);
    if (!node) throw new Error(`Bitvest's ${id} control is missing.`);
    node.value = String(value);
    for (const type of events) node.dispatchEvent(new Event(type, { bubbles: true }));
    return node;
  }

  // Blackjack. Opening it loads its rules and any hand left open, and until
  // that's in, Bitvest greys out its bet buttons and refuses Start, saying so
  // only in Blackjack's own message line. It refuses while a hand is open too.
  // Only the bet buttons ([data-bj-bet]) tell: the arrows beside the chips are
  // greyed out at either end of the chips, loaded or not.
  const BJ_LOAD_MS = 20 * 1000;
  const bjHandOpen = () => /^(act|ins)$/.test($id("bj-bar")?.dataset.layout || "");
  const bjReady = () => !bjHandOpen() && !$id("auto-start-button")?.disabled && !$id("bj-betrow")?.querySelector("[data-bj-bet]:disabled");
  const bjMessage = () => ($id("bj-message")?.textContent || "").trim();
  const BJ_NOT_YET = /finish or refresh|coming soon|unavailable|could not load|reconnecting|wait/i;

  // Purple rows: Bitvest's "Customize prizes" inputs (.game.<g> input.prize)
  // are the purple row of Slots, Plinko (bitdrop) and Bit Spin. Its own
  // handlers check each value and work out the payback when one changes.
  const GAME_NAMES = { dice: "Dice", slot: "Slots", bitdrop: "Plinko", bitspin: "Bit Spin", keno: "Keno", blackjack: "Blackjack", roulette: "Roulette", mines: "Mines" };
  const { read: readRow, same: sameRow } = B.rows;

  async function setRow(game, values) {
    if (B.rows.count(game) !== values.length) throw new Error(`Bitvest's ${GAME_NAMES[game]} custom row isn't what Quest assist expects, so nothing was started.`);
    if (!(await B.rows.write(game, values))) throw new Error(`Bitvest didn't accept the ${GAME_NAMES[game]} purple row, so nothing was started.`);
  }

  // Keno's board: the mode buttons clear it; Spot mode marks cells on
  // mousedown; Top/Bottom marks a half on click.
  async function setKeno(k) {
    const keno = document.querySelector(".game.keno");
    const mode = keno?.querySelector(`.keno-mode-select[data-mode="${k.mode}"]`);
    if (!mode) throw new Error("Bitvest's Keno board isn't what Quest assist expects, so nothing was started.");
    mode.click();
    await sleep(50);
    if (k.mode === "tb") keno.querySelector(".top-half")?.click();
    else
      for (const cell of [...keno.querySelectorAll(".keno-cell:not(.break)")].slice(0, k.spots)) {
        cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
        cell.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
      }
    await sleep(50);
    const ok =
      mode.classList.contains("selected") &&
      (k.mode === "tb" ? !!keno.querySelector(".top-half.marked") : keno.querySelectorAll(".keno-cell.marked").length === k.spots);
    if (!ok) throw notTaken("Bitvest's Keno board didn't take the setup, so nothing was started.");
  }

  // Roulette's board: Clear empties it; picking the "1" chip and clicking a
  // spot ([data-target], e.g. "7", or a colour's numbers) adds 1 TOK there
  // (1 satoshi in BTC). Auto-Bet bets what's on the board when it starts,
  // scaled so the whole board costs the Start Bet: so Start Bet is set to
  // the board's total, and every chip stays 1. Bitvest shows that total in
  // .roulette_bet, and only spins when it matches the board.
  async function setRoulette(board, coin) {
    const game = document.querySelector(".game.roulette");
    const fail = () => notTaken("Bitvest's Roulette board didn't take the chips, so nothing was started.");
    const clear = game?.querySelector(".clear");
    const one = game?.querySelector('.chips .chip[data-int="1"]');
    const spots = Object.keys(board).map((k) => [k, [...game.querySelectorAll(".board [data-target]")].find((e) => String(e.dataset.target) === k)]);
    if (!clear || !one || spots.some(([, e]) => !e)) throw new Error("Bitvest's Roulette board isn't what Quest assist expects, so nothing was started.");
    const chipBefore = game.querySelector(".chips .chip.selected");
    clear.click();
    one.click();
    for (const [k, spot] of spots) for (let i = 0; i < board[k]; i++) spot.click();
    if (chipBefore && chipBefore !== one) chipBefore.click(); // your chip, as you had it
    await sleep(50);
    const unit = coin === "tokens" ? 1 : 1e-8;
    const total = Object.values(board).reduce((a, b) => a + b, 0) * unit;
    const shown = Number((game.querySelector(".roulette_bet")?.textContent || "").replace(/^~/, "").replace(/,/g, ""));
    if (!(Math.abs(shown - total) < unit / 2)) throw fail();
    const placed = [...game.querySelectorAll("[data-receive].active")];
    if (placed.length && (placed.length !== spots.length || !spots.every(([k]) => placed.some((e) => e.dataset.receive === k)))) throw fail();
  }

  // Mines' board. In Marked mode a click on a tile only marks it, and
  // Auto-Bet then plays the marked tiles; but in Manual mode, or with a round
  // open, a click can bet or play a tile. So tiles are clicked only in the
  // same breath as seeing Marked on and no round open. Changing the board
  // clears the marks. The mine count is stepped with Bitvest's own - and +;
  // #mines-row then names it (a colour, or "purple" for a count with none),
  // and Auto-Bet plays the count its row stands for, so the rows must match.
  const minesNow = () => {
    const game = document.querySelector(".game.mines");
    const tiles = game.querySelectorAll(".mines-cell.marked").length;
    return {
      side: Math.sqrt(game.querySelectorAll(".mines-cell").length),
      mines: parseInt(game.querySelector(".mines-count-shown")?.textContent, 10),
      tiles,
      marked: !!game.querySelector('.mines-mode-btn[data-mode="marked"].active'),
      open: !!game.querySelector(".v-header.is-playing, .play-mines.cashing"),
      // What the marked tiles pay, once Bitvest has loaded this board's pay table.
      pays: parseFloat((game.querySelector(`.mines-paytable .row[data-step="${tiles}"] .right`)?.textContent || "").replace(/,/g, "")),
    };
  };
  const minesReady = (m) => {
    const now = minesNow();
    return now.marked && !now.open && now.side === m.side && now.mines === m.mines && now.tiles === m.tiles && now.pays >= (m.pays || 1);
  };
  const minesOpenError = () => new Error("You have a Mines round open. Finish it first, then start this again.");

  async function setMines(m, bet) {
    const game = document.querySelector(".game.mines");
    const size = game?.querySelector(`.v-seg-btn[data-side="${m.side}"]`);
    const mode = game?.querySelector('.mines-mode-btn[data-mode="marked"]');
    const fewer = game?.querySelector(".mines-less");
    const more = game?.querySelector(".mines-more");
    if (!size || !mode || !fewer || !more || !$id("mines-row") || !$id("mines_bet"))
      throw new Error("Bitvest's Mines board isn't what Quest assist expects, so nothing was started.");
    // Opening Mines asks Bitvest for a round left open; give that a moment.
    await sleep(500);
    const place = () => {
      if (minesNow().open) throw minesOpenError();
      mode.click();
      setValue("mines_bet", bet); // a big bet left here would limit the marks
      if (minesNow().side !== m.side) size.click();
      for (let i = 0; i < 50 && minesNow().mines !== m.mines; i++) (minesNow().mines > m.mines ? fewer : more).click();
      if (minesNow().tiles) game.querySelector(".mines-clear")?.click();
      const now = minesNow();
      if (!now.marked || now.open || now.tiles || now.side !== m.side || now.mines !== m.mines) return;
      for (const cell of [...game.querySelectorAll(".mines-cell")].slice(0, m.tiles)) cell.click();
    };
    // Bitvest ignores clicks for a second after a round, and loads a board's
    // pay table when it's picked: so try again until it has all taken.
    for (let i = 0; i < 6 && !minesReady(m); i++) {
      place();
      await waitFor(() => minesReady(m), 1000);
    }
    if (!minesReady(m)) throw new Error("Bitvest's Mines board didn't take the setup, so nothing was started.");
  }

  // Everything Quest assist sets, so nothing left over from your own
  // Auto-Bet settings (increases, stops, delays) changes the plan.
  const AUTO_DEFAULTS = {
    start: "1",
    max: "",
    win: "",
    loss: "",
    delay: "",
    bits: "1",
    even: "win",
    win_def: "profit",
    games: "",
    "stop-wins": "",
    "stop-losses": "",
    "stop-profit": "",
    "stop-loss": "",
    "stop-win_single": "",
    "stop-loss_single": "",
    "stop-multiplier": "",
  };

  // Sets everything up and starts the Auto-Bet. Resolves to the purple row
  // to put back afterwards ({ game, values }), or null.
  // wanted: asked right before anything is set or started, for a follow-up run
  // you may have aborted meanwhile.
  async function startPlan(plan, coin = "tokens", wanted = () => true) {
    coin = plan.coin || coin; // a quest that counts one currency only
    const bet = plan.bet || COINS[coin]?.bet;
    if (!(coin in COINS)) throw new Error("Quest assist only bets TOK or BTC.");
    if (plan.unavailable) throw new Error(plan.unavailable);
    // Greyed out but not betting: Blackjack is loading, so give it a moment.
    if (betting() || checkingEdge() || !(await waitFor(() => !autoRunning(), BUSY_MS))) throw new Error("An Auto-Bet is already running. Stop it first.");
    const blackjack = plan.game === "blackjack";
    const until = Date.now() + (blackjack ? BJ_LOAD_MS : BUSY_MS);
    const onGame = () => activeGame() === plan.game;
    if (!onGame() && !(await keepTrying(until, () => setValue("auto-game-select", plan.game, ["change"]), onGame)))
      throw new Error(`Bitvest didn't switch to ${GAME_NAMES[plan.game] || plan.game}, so nothing was started.`);
    const name = COINS[coin].label;
    // The picker alone could just be showing what we put in it. Bitvest names
    // the coin it will really bet in a class on <body>, so check that too: a
    // "1" meant as 1 TOK must never go in as 1 BTC.
    const onCoin = () => $id("auto-currency-select")?.value === coin && document.body.classList.contains(coin);
    if (!onCoin() && !(await keepTrying(until, () => setValue("auto-currency-select", coin, ["change"]), onCoin)))
      throw new Error(`Bitvest didn't switch to ${name}, so nothing was started.`);
    if (blackjack && !(await waitFor(bjReady, until - Date.now()))) {
      if (bjHandOpen()) throw new Error("You have a Blackjack hand open. Finish it first, then start this again.");
      throw new Error(bjMessage() || "Blackjack is still loading, so nothing was started. Try again in a moment.");
    }
    let restore = null;
    try {
      if (plan.custom) {
        const before = readRow(plan.custom.game);
        if (!sameRow(before, plan.custom.values)) {
          if (!before) throw new Error(`Bitvest's ${GAME_NAMES[plan.custom.game]} custom row is missing, so nothing was started.`);
          restore = { game: plan.custom.game, values: before };
          await setRow(plan.custom.game, plan.custom.values);
        }
      }
      if (plan.keno) await untilTaken(until, () => setKeno(plan.keno));
      if (plan.roulette) await untilTaken(until, () => setRoulette(plan.roulette, coin));
      if (plan.mines) await setMines(plan.mines, bet);
      // Blackjack's own Auto-Bet options: no insurance, flat bets.
      if (plan.game === "blackjack")
        for (const [id, v] of [["bj-auto-insurance", "no"], ["bj-auto-next-bet-from", "opening"]]) if ($id(id)) setValue(id, v);
      if (!wanted()) throw new Error("Aborted, so nothing was started.");
      if (plan.dice) setValue("dice_chance", plan.dice.chance);
      for (const [k, v] of Object.entries({ ...AUTO_DEFAULTS, start: bet, ...plan.auto })) setValue(`auto-${k}`, v);
      if (plan.mines) setValue("auto-row", $id("mines-row").value);
      await sleep(50);
      if (plan.mines && minesNow().open) throw minesOpenError();
      // Last look before betting: the chosen currency and bet, the right
      // game and row, nothing else running.
      const ready = () =>
        onCoin() &&
        $id("auto-start").value === bet &&
        onGame() &&
        (!plan.auto.row || $id("auto-row").value === plan.auto.row) &&
        (!plan.mines || (minesReady(plan.mines) && $id("auto-row").value === $id("mines-row").value)) &&
        (!plan.custom || sameRow(readRow(plan.custom.game), plan.custom.values)) &&
        !autoRunning();
      if (!ready())
        throw new Error("Something changed while setting up, so nothing was started.");
      if (!wanted()) throw new Error("Aborted, so nothing was started.");
      // So that afterwards it says why this run stopped, not an earlier one.
      if ($id("auto-stop-reason")) $id("auto-stop-reason").textContent = "";
      const whyNot = () => ($id("auto-stop-reason")?.textContent || "").trim() || (blackjack ? bjMessage() : "");
      let asked = false; // Bitvest asked you something first, and you said no
      const press = async () => {
        if (blackjack && $id("bj-message")) $id("bj-message").textContent = "";
        const at = Date.now();
        $id("auto-start-button").click();
        if (Date.now() - at > 500) asked = true; // its confirm boxes hold up the page
        if (await waitFor(() => betting() || checkingEdge(), 2000) && checkingEdge()) {
          await waitFor(() => !checkingEdge(), 30 * 1000);
          asked = true; // it's asked by now, or didn't need to
        }
        return waitFor(betting, 200);
      };
      let started = await press();
      // Press again if Bitvest ignored it (it gives no reason while a game is
      // still playing out) or, on Mines and Blackjack, said not yet; each time
      // only with everything still as set.
      const again = () => !asked && (!whyNot() || (!!plan.mines && /press start again in a moment/i.test(whyNot())) || (blackjack && BJ_NOT_YET.test(whyNot())));
      while (!started && again() && Date.now() < until + 4000 && wanted()) {
        if (blackjack) await waitFor(bjReady, 2000);
        if (!wanted() || !ready()) break;
        started = await press();
      }
      if (!started) {
        const why = whyNot();
        throw new Error(why || "Bitvest didn't start the Auto-Bet.");
      }
    } catch (err) {
      if (restore) await setRow(restore.game, restore.values).catch(() => {});
      throw err;
    }
    return restore;
  }

  // Puts your own purple row back once our Auto-Bet has really stopped.
  async function restoreRow(r) {
    await waitFor(() => !autoRunning(), 5000);
    try {
      await setRow(r.game, r.values);
    } catch {
      notify({
        key: `assist:row:${Date.now()}`,
        slot: "assist",
        title: "Quest assist",
        message: `Couldn't put your ${GAME_NAMES[r.game]} purple row back. It was: ${r.values.join(",")}`,
        feature: "Quest assist",
      });
    }
  }

  // ------------------------------------------------------- running total

  // Profit and loss of the current run (all of them, in Run all), shown under
  // the quest list. It counts your bets from Bitvest's own bet feed, as the
  // Session tracker does, in the games and coins this run bets: { since: the
  // newest bet id per game before it, plays: Set of "game:coin", coins:
  // { tok: { bets, wagered, profit } }, live }. It stays up after the run,
  // until the next one starts.
  const TALLY_GRACE_MS = 5000; // the last bets can reach the feed a bit late
  const FEED_COIN = { tokens: "tok", bitcoins: "btc" };
  const feedGame = (game) => (game === "bitdrop" ? "plinko" : game); // the one Bitvest's feed names differently
  let tally = null;
  // quests: for real quests, so the quest ledger counts it (not a try from the guide).
  function tallyStart(quests = true) {
    // Bets already in the feed are reported as we ask, so ask first.
    document.dispatchEvent(new CustomEvent("bvplus:bets-watch"));
    tally = { since: B.bets.baseline(), plays: new Set(), coins: {}, live: true, open: true, quests };
    paintTally();
  }
  function tallyEnd() {
    const mine = tally;
    if (!mine) return;
    mine.live = false;
    paintTally();
    setTimeout(() => {
      document.dispatchEvent(new CustomEvent("bvplus:bets-watch"));
      mine.open = false;
    }, TALLY_GRACE_MS);
  }
  document.addEventListener("bvplus:bets", (e) => {
    if (!tally?.open) return;
    let bets = [];
    try {
      bets = JSON.parse(e.detail);
    } catch {}
    const fresh = {};
    const add = (coins, b) => {
      const c = (coins[b.coin] ??= { bets: 0, wagered: 0, profit: 0 });
      c.bets += 1;
      c.wagered += b.bet;
      c.profit += b.payout - b.bet;
    };
    for (const b of bets) {
      if (!tally.plays.has(`${b.game}:${b.coin}`) || Number(b.id) <= (tally.since[b.game] || 0)) continue;
      add(tally.coins, b);
      add(fresh, b);
      if (tally.part) add(tally.part, b); // the quest of a Run all it was for
    }
    if (tally.quests && Object.keys(fresh).length) B.ledger?.addBets(fresh);
    paintTally();
    tally.onBets?.();
  });

  // { tok: { bets, wagered, profit } } -> a line per coin, TOK first.
  function profitLines(coins) {
    const amount = (coin, v, signed) =>
      coin === "tok" ? `${B.bets.tokAmount(v, signed)} TOK` : `${B.bets.coinAmount(v, signed)} ${coin.toUpperCase()}`;
    return Object.entries(coins)
      .sort(([a], [b]) => (b === "tok") - (a === "tok"))
      .map(([coin, c]) => {
        const profit = Math.abs(c.profit) < 5e-11 ? 0 : c.profit; // not a rounding crumb
        return { kind: B.bets.plClass(profit), profit: amount(coin, profit, true), rest: ` (${s(c.bets, "bet")}, ${amount(coin, c.wagered)} wagered)` };
      });
  }

  function paintTally() {
    let line = document.querySelector(".bvplus-tally");
    const table = questList();
    const rows = profitLines(tally?.coins || {});
    if (!settings[KEY] || !table || !tally || (!tally.live && !rows.length)) {
      line?.remove();
      return;
    }
    if (!line) line = el("div", { className: "bvplus-tally" });
    if (table.nextElementSibling !== line) table.after(line);
    // The quest panel is watched for changes, so only touch what changed.
    const key = JSON.stringify([tally.live, rows]);
    if (line.dataset.shown === key) return;
    line.dataset.shown = key;
    line.replaceChildren(
      el("b", { textContent: tally.live ? "Quest assist profit/loss so far: " : "Quest assist profit/loss, last run: " }),
      ...(rows.length ? rows.map((r) => el("span", {}, el("b", { className: r.kind, textContent: r.profit }), r.rest)) : ["no bets yet"])
    );
  }

  // ------------------------------------------------------------ our run

  // While our Auto-Bet runs: { quest: N, name, plan, coin, more, resolve,
  // restore }. more: the follow-up runs still to come (see splitBets).
  let run = null;
  let series = false; // Run all in progress
  let watchTimer = 0;
  // Bitvest says so when a run ended at its own count, and nothing when you
  // (or an error) stopped it: only the first may have a follow-up.
  const reachedCount = () => /(game count|number of wins) reached/i.test($id("auto-stop-reason")?.textContent || "");

  // Stops our Auto-Bet once the quest is complete. On Blackjack a Stop in the
  // middle of a hand leaves that hand open, and Bitvest then refuses the next
  // Blackjack run: so stop right as a hand is counted in Total Plays, which is
  // just before the next one is dealt.
  function stopOurs(mine) {
    const stop = () => {
      if (run === mine && autoRunning()) $id("auto-stop-button")?.click();
    };
    const plays = mine.plan.game === "blackjack" && document.querySelector(".auto_bet .total_plays");
    if (!plays) return stop();
    const end = () => {
      seen.disconnect();
      clearTimeout(late);
      stop();
    };
    const seen = new MutationObserver(end);
    seen.observe(plays, { childList: true, characterData: true, subtree: true });
    const late = setTimeout(end, 20 * 1000);
  }

  function watchRun() {
    clearInterval(watchTimer);
    watchTimer = setInterval(() => {
      if (!run) return clearInterval(watchTimer);
      const row = run.quest && questRow(run.quest);
      const done = !!row?.classList.contains("complete");
      if (done && autoRunning() && !run.stopping) {
        run.stopping = true;
        stopOurs(run);
      }
      if (done && run.stopping) {
        if (!autoRunning()) finish(`${run.name}: done. Quest assist stopped the Auto-Bet.`, true);
      } else if (!autoRunning() && !(run.starting && !done)) {
        run.endedAt ??= Date.now();
        if (!done && run.more.length && reachedCount()) {
          if (Date.now() - run.endedAt >= run.more[0].wait) startNext();
        } else if (done || !run.quest) finish(`${run.name}: done.`, true);
        else if (Date.now() - run.endedAt > LAG_MS) finish(`${run.name}: Auto-Bet stopped before the quest was complete.`, false);
      }
    }, 500);
  }

  // The next of the plan's follow-up runs: the same setup, another bet size.
  async function startNext() {
    const mine = run;
    const next = mine.more.shift();
    mine.starting = true;
    try {
      await startPlan({ ...mine.plan, ...next }, mine.coin, () => run === mine);
      mine.starting = false;
      mine.endedAt = null;
    } catch (err) {
      if (run === mine) finish(`${mine.name}: the last bet didn't start. ${err.message || err}`, false);
    }
  }

  // complete: whether the quest got done (a series goes on only then). A
  // purple row we changed is put back first.
  function finish(message, complete, quiet = false) {
    clearInterval(watchTimer);
    const ended = run;
    run = null;
    paint();
    if (ended && !quiet) notify({ key: `assist:${Date.now()}`, slot: "assist", title: "Quest assist", message, feature: "Quest assist" });
    (ended?.restore ? restoreRow(ended.restore) : Promise.resolve()).then(() => ended?.resolve?.(complete));
  }

  // The Abort button: stops our Auto-Bet at once. On its own that's the end of
  // it; in Run all, runSeries then asks whether to go on with the rest.
  function abortRun() {
    if (!run) return;
    if (autoRunning()) $id("auto-stop-button")?.click();
    finish("", "aborted", true);
  }

  // After an abort in Run all: resolves to true to go on with `next`. Closing
  // the popup any other way ends it all.
  const askContinue = (stopped, next) =>
    new Promise((resolve) => {
      B.modal({
        title: "Quest assist: stopped",
        body: el("p", { textContent: `The Auto-Bet for "${stopped}" is stopped. Go on with the next quest, "${next}", or abort the rest too?` }),
        okLabel: "Next quest",
        cancelLabel: "Abort all",
        onOk: () => resolve(true),
        onClose: () => setTimeout(() => resolve(false), 0), // after onOk, which runs next
      });
    });

  // Starts one quest's plan and resolves once it ends: true if done, false if
  // it stopped short, "aborted" if you pressed Abort.
  async function runQuest(quest, name, plan, coin) {
    tally?.plays.add(`${feedGame(plan.game)}:${FEED_COIN[plan.coin || coin]}`);
    const restore = await startPlan(plan, coin);
    return new Promise((resolve) => {
      run = { quest, name, plan, coin, more: [...(plan.more || [])], resolve, restore };
      paint();
      watchRun();
    });
  }

  // The last stop before betting: if any of `runs` ([{ name, plan }]) will bet
  // BTC, one more popup names them and asks. `go` starts them; Cancel doesn't.
  function confirmBtc(runs, coin, go) {
    const btc = runs.filter(({ plan }) => !plan.unavailable && (plan.coin || coin) === "bitcoins");
    if (!btc.length) return go();
    // The whole stake of one game: Slots bets each line, Plinko each bit.
    const sats = (plan) => Math.round(Number(plan.bet || COINS.bitcoins.bet) * 1e8) * (plan.auto?.bits || 1);
    const size = (n) => `${COINS.bitcoins.amount(n)} BTC (${n.toLocaleString("en-US")} satoshi${n === 1 ? "" : "s"}) a game`;
    B.modal({
      title: "Quest assist: bet real BTC?",
      body: el(
        "div",
        { className: "bvplus-assist-btc" },
        el("p", { textContent: "This will bet real bitcoin from your balance, not TOK, on:" }),
        el("ul", { className: "bvplus-assist-list" }, ...btc.map(({ name, plan }) => el("li", { textContent: `${name}: ${size(sats(plan))}${plan.game === "blackjack" ? ", up to 4 times that with doubles and splits" : ""}` }))),
        el("p", { textContent: "You can lose it. Cancel starts nothing." })
      ),
      okLabel: "Bet BTC",
      cancelLabel: "Cancel",
      onOk: go,
    });
  }

  // What a plan is worked out from, besides the quest and coin.
  const context = (choice, bet, round, also) => ({
    choice: choice ?? null,
    bet: bet ?? null,
    round: round || 0,
    also: also || 0,
    rows: settings.questAssistRows === "default" ? "default" : "custom",
    purple: { slot: readRow("slot"), bitdrop: readRow("bitdrop"), bitspin: readRow("bitspin") },
  });

  // What to show instead of running: why a recipe can't run with the current
  // settings. null if it can run.
  function tipOf(recipe) {
    const plan = recipe.plan(1, COINS.tokens, context(recipe.choices?.[0].value));
    return plan.unavailable ? [plan.unavailable] : null;
  }

  // "Cost: about 5 TOK" with its label in bold.
  function planLine(text) {
    const m = /^([A-Z][a-z]+(?: [a-z]+){0,2}:) (.*)$/s.exec(text);
    return m ? el("li", {}, el("b", { textContent: m[1] }), ` ${m[2]}`) : el("li", { textContent: text });
  }

  // One recipe's setup as a list, with its own choice (if it has one), kept
  // in step with the coin picker. left: a number, or a function giving one;
  // round: how far off it may be (see rounding), or a function giving that; also: gives what's left of
  // its partner quest, if that's to be done along with it.
  function planView(recipe, left, coin, round = 0, also = () => 0, onFill = null) {
    const list = el("ul", { className: "bvplus-assist-list" });
    let choice = null;
    let choiceRow = null;
    if (recipe.choices) {
      choice = el("select", { className: "side-input input-sm bvplus-select bvplus-assist-choice" });
      choice.append(...recipe.choices.map((o) => el("option", { value: o.value, textContent: o.label })));
      choiceRow = field("Setup", choice);
    }
    const leftNow = () => (typeof left === "function" ? left() : left);
    // Bet size, for wagering quests: starts at about 1/1000 of what's left
    // (or 1/`betParts`) and follows it until the player types their own.
    let bet = null;
    let betLabel = null;
    let betEdited = false;
    if (recipe.betSize) {
      bet = el("input", { type: "number", min: "1", step: "1", className: "side-input input-sm bvplus-assist-bet" });
      bet.value = String(niceBet(leftNow(), recipe.betParts));
      bet.addEventListener("input", () => {
        betEdited = true;
        fill();
      });
      betLabel = el("span");
      const row = el("label", { className: "bvplus-field" }, betLabel, bet);
      choiceRow = choiceRow ? el("div", {}, choiceRow, row) : row;
    }
    const betNow = () => (bet ? Math.max(1, Math.floor(Number(bet.value) || 1)) : null);
    const roundNow = () => (typeof round === "function" ? round() : round);
    const plan = () => recipe.plan(leftNow(), COINS[coin.value], context(choice?.value, betNow(), roundNow(), also()));
    // Pick a bet size or setup from outside; a null bet goes back to following what's left.
    const set = (to) => {
      if (bet) {
        betEdited = to.bet != null;
        if (betEdited) bet.value = String(to.bet);
      }
      if (choice && to.choice) choice.value = to.choice;
      fill();
    };
    const fill = () => {
      if (bet) {
        if (!betEdited) bet.value = String(niceBet(leftNow(), recipe.betParts));
        betLabel.textContent = `Bet (${plan().coin ? COINS[plan().coin].unit : COINS[coin.value].unit})`;
      }
      const p = plan();
      list.replaceChildren(...(p.unavailable ? [p.unavailable] : [...p.lines, ...estimateLines(estimate(p, coin.value), p)]).map(planLine));
      onFill?.();
    };
    choice?.addEventListener("change", fill);
    coin.addEventListener("change", fill);
    fill();
    return { list, choiceRow, fill, set, betInput: bet, plan, coinOnly: plan().coin || null, choice: () => choice?.value ?? null, bet: betNow };
  }

  // The open quests Quest assist can run, in the order to run them.
  function runnable() {
    const list = [];
    for (const row of B.questRows()) {
      const quest = questNumber(row);
      const name = quest && questName(row, quest);
      const recipe = name && recipeFor(name);
      if (!recipe || tipOf(recipe) || !row.classList.contains("incomplete") || row.classList.contains("expired")) continue;
      list.push({ quest, name, recipe });
    }
    return list.sort((a, b) => (a.recipe.order ?? 50) - (b.recipe.order ?? 50));
  }

  const questNumber = (row) => /\bquest-(\d)\b/.exec(row.className)?.[1];
  const questRow = (quest) => B.questRows().find((r) => questNumber(r) === String(quest));
  // What holds all the rows: the old table, or the new list.
  const questList = () => B.questRows()[0]?.closest("table, #dq-list");

  function questName(row, quest) {
    const cell = row.querySelector(`.quest-${quest}-name`);
    return cell ? [...cell.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim() : "";
  }
  const questValue = (quest) => questRow(quest)?.querySelector(`.quest-${quest}-value`)?.textContent;
  const questLeft = (quest) => remaining(questValue(quest));
  const questRound = (quest) => rounding(questValue(quest));

  // What's left of a recipe's partner among these quests, or 0.
  const partnerLeft = (recipe, quests) => {
    const other = recipe.partner && quests.find((q) => q.recipe.name === recipe.partner);
    return (other && questLeft(other.quest)) || 0;
  };

  // A quest in one line, under its name: "78,084 to go · about 7 minutes · about 781 satoshis".
  const sumUp = (left, est) => `${fmt(left)} to go · ${spellMs(est.ms)} · ${est.cost < 1 ? "" : "about "}${amount(est.cost, est.coin)}`;
  const questTitle = (name, ...under) => el("span", { className: "bvplus-cat-title" }, el("span", { className: "bvplus-runall-name", textContent: name }), ...under);
  // One quest by itself: the same bar and box, always open.
  const questCard = (name, sum, ...inside) =>
    el("div", { className: "bvplus-runall-item bvplus-assist-card" }, el("div", { className: "bvplus-runall-head" }, questTitle(name, ...(sum ? [sum] : []))), el("div", { className: "bvplus-runall-details" }, ...inside));

  // Run all: one popup for every quest Quest assist can do, each with a
  // tick box; then they run one after another, by their recipes' `order`. Each
  // quest's progress is read again just before its turn, so what an earlier
  // run already did (a 50x hit is also a 20x hit, a Top/Bottom game for one
  // Keno quest is one for the next) isn't done twice.
  function openRunAll() {
    const list = runnable();
    const pick = coinPick();
    const boxes = new Map(list.map((q) => [q, el("input", { type: "checkbox", checked: true })]));
    const total = el("p", { className: "bvplus-runall-total" });
    const items = [];
    const addUp = () => {
      if (items.length < list.length) return; // still being built
      for (const i of items) {
        i.est = estimate(i.view.plan(), pick.value);
        i.sum.textContent = sumUp(i.left, i.est);
        i.node.classList.toggle("bvplus-runall-off", !i.box.checked);
      }
      const est = items.filter((i) => i.box.checked).map((i) => i.est);
      const coins = ["tokens", "bitcoins"].flatMap((c) => {
        const own = est.filter((e) => e.coin === c);
        if (!own.length) return [];
        const cost = own.reduce((sum, e) => sum + e.cost, 0);
        const bad = cost + Math.sqrt(own.reduce((sum, e) => sum + (e.bad - e.cost) ** 2, 0));
        return [`about ${amount(cost, c)} on average, ${amount(bad, c)} with bad luck`];
      });
      total.replaceChildren(
        ...(est.length
          ? [el("b", { textContent: "All together: " }), `${spellMs(est.reduce((sum, e) => sum + e.ms, 0))} of betting${est.every((e) => e.known) ? "" : " (a rough guess)"}, costing ${coins.join(", plus ")}.`]
          : [])
      );
    };
    for (const q of list) {
      const box = boxes.get(q);
      const left = questLeft(q.quest) || 0;
      const view = planView(q.recipe, left, pick, questRound(q.quest), () => partnerLeft(q.recipe, list.filter((x) => boxes.get(x).checked)), addUp);
      box.addEventListener("change", addUp);
      // A folding section like the Plus panel's: closed, its heading sums it up.
      box.setAttribute("aria-label", `Run "${q.name}"`);
      const sum = el("span", { className: "bvplus-runall-sum" });
      const head = el(
        "button",
        { type: "button", className: "bvplus-cat-head" },
        questTitle(q.name, sum),
        el("span", { className: "bvplus-cat-arrow" })
      );
      const details = el("div", { className: "bvplus-runall-details", hidden: true }, view.list, view.choiceRow || "", view.coinOnly ? field("Bet in", coinLocked(view.coinOnly)) : "");
      const node = el("div", { className: "bvplus-cat bvplus-runall-item" }, el("div", { className: "bvplus-runall-head" }, el("label", { className: "bvplus-runall-tick" }, box), head), details);
      head.setAttribute("aria-expanded", "false");
      head.addEventListener("click", () => {
        details.hidden = !details.hidden;
        node.classList.toggle("bvplus-open", !details.hidden);
        head.setAttribute("aria-expanded", String(!details.hidden));
      });
      items.push({ q, left, box, view, sum, node });
    }
    addUp();
    // Unticking one of a pair changes the other's setup.
    for (const i of items) if (i.q.recipe.partner) i.box.addEventListener("change", () => items.forEach((x) => x.view.fill()));
    B.modal({
      title: "Quest assist: run all",
      body: el(
        "div",
        {},
        el("p", { textContent: "These run one after another, in this order. Untick any you don't want, or open one to see and change its setup." }),
        ...items.map((i) => i.node),
        total,
        items.every((i) => i.view.coinOnly)
          ? ""
          : el(
              "div",
              { className: "bvplus-runall-coin" },
              el("hr"),
              el(
                "label",
                { className: "bvplus-field" },
                el(
                  "span",
                  {},
                  "Default bet currency ",
                  B.hint(
                    el("i", { className: "icon-help" }),
                    "What to bet on quests that count either tokens or Bitcoin. Quests that count only one of them say so in their own Bet in box, and always use that."
                  )
                ),
                pick
              )
            ),
        el("p", {
          className: "bvplus-assist-note",
          textContent:
            "Each one starts straight after the last is done, with what's left of it then. If an Auto-Bet stops before its quest is complete (you pressed Stop, say), the rest are cancelled.",
        })
      ),
      okLabel: "Start",
      cancelLabel: "Cancel",
      onOk: () => {
        const coin = pick.value;
        const ticked = items.filter((i) => i.box.checked);
        const runs = ticked.map((i) => ({ ...i.q, choice: i.view.choice(), bet: i.view.bet() }));
        confirmBtc(ticked.map((i) => ({ name: i.q.name, plan: i.view.plan() })), coin, () => runSeries(runs, coin));
      },
    });
  }

  async function runSeries(list, coin) {
    series = true;
    tallyStart();
    paint();
    let done = 0;
    // For the summary: what each quest's own run took and bet.
    const reward = rewardEach();
    const log = list.map((q) => ({ q, ms: 0, est: 0, coins: {}, ran: false, done: false }));
    let stopped = ""; // why it ended early
    // Not there any more, or done along the way.
    const over = (q) => {
      const row = questRow(q.quest);
      return !row || row.classList.contains("complete");
    };
    try {
      for (const [i, q] of list.entries()) {
        if (over(q)) {
          log[i].done = !!questRow(q.quest);
          continue;
        }
        const left = questLeft(q.quest);
        if (!left) continue;
        await waitFor(() => !autoRunning(), 5000); // the last one's Stop takes a moment
        const plan = q.recipe.plan(left, COINS[coin], context(q.choice, q.bet, questRound(q.quest), partnerLeft(q.recipe, list.slice(i + 1).filter((x) => !over(x)))));
        const entry = log[i];
        document.dispatchEvent(new CustomEvent("bvplus:bets-watch")); // the last one's bets, before this one's
        tally.part = entry.coins;
        entry.est = estimate(plan, coin).ms;
        const from = Date.now();
        let ok;
        try {
          ok = await runQuest(q.quest, q.name, plan, coin);
          entry.ran = true;
          entry.done = ok === true; // noted now: a new set may have replaced the list by the end
        } finally {
          entry.ms = Date.now() - from;
        }
        if (ok === "aborted") {
          const next = list.slice(i + 1).find((x) => !over(x));
          if (next && (await askContinue(q.name, next.name))) continue;
          stopped = "You stopped it.";
          break;
        }
        if (!ok) throw new Error(`${q.name}: the Auto-Bet stopped before the quest was complete, so the rest were cancelled.`);
        done += 1;
      }
      if (!stopped) notify({ key: `assist:all:${Date.now()}`, slot: "assist", title: "Quest assist", message: `Run all finished: ${done} quest${done === 1 ? "" : "s"} done.`, feature: "Quest assist" });
    } catch (err) {
      stopped = String(err.message || err);
    } finally {
      series = false;
      tallyEnd();
      paint();
    }
    showSummary(log, stopped, reward);
  }

  // What each quest of today's set pays, in TOK.
  const rewardEach = () => Number((document.querySelector(".quest-full-reward")?.textContent || "").replace(/,/g, "")) || 0;

  // After a run, finished or not: what became of each quest, and the total.
  // single: one quest by itself, so its figures are only given once.
  function showSummary(log, stopped, reward, single = false) {
    const mine = tally;
    for (const e of log) {
      const row = questRow(e.q.quest);
      const same = !!row && questName(row, e.q.quest) === e.q.name;
      e.done ||= same && row.classList.contains("complete");
      e.left = e.done || !same ? 0 : questLeft(e.q.quest);
    }
    const ok = log.filter((e) => e.done).length;
    const all = ok === log.length;
    const body = el("div", { className: "bvplus-summary" });
    const figures = (coins) => profitLines(coins).flatMap((r) => [" · ", el("b", { className: r.kind, textContent: r.profit }), r.rest]);
    const fill = () => {
      const ms = log.reduce((sum, e) => sum + e.ms, 0);
      const total = profitLines(mine.coins);
      body.replaceChildren(
        el("p", {}, single && stopped && !all ? stopped : `${stopped ? `${stopped} ` : ""}${all ? ["", "Your quest is done.", "Both quests are done."][ok] || `All ${ok} quests are done.` : `${ok} of ${s(log.length, "quest")} ${ok === 1 ? "is" : "are"} done.`}`),
        ...log.map((e) => {
          const state = e.done ? (e.ran ? "Done" : "Done by the other quests' bets") : `${e.ran ? "Stopped" : "Not run"}${e.left ? `, ${fmt(e.left)} to go` : ""}`;
          const mark = el("span", { className: `bvplus-summary-mark ${e.done ? "bvplus-pl-up" : "bvplus-pl-down"}`, textContent: e.done ? "✓" : "✕" });
          const under = el("span", { className: "bvplus-runall-sum" }, state, ...(e.ran && !single ? [` · ${spellMs(e.ms)}`] : []), ...figures(e.coins));
          return el("div", { className: "bvplus-runall-item bvplus-assist-card" }, el("div", { className: "bvplus-runall-head" }, mark, questTitle(e.q.name, under)));
        }),
        el(
          "div",
          { className: "bvplus-runall-total" },
          single ? "" : el("b", { textContent: "All together" }),
          el("div", {}, `Time: ${spellMs(ms)}${all && ms ? ` (estimated: ${spellMs(log.reduce((sum, e) => sum + e.est, 0))})` : ""}`),
          ...(total.length ? total.map((r) => el("div", {}, "Profit/loss: ", el("b", { className: r.kind, textContent: r.profit }), r.rest)) : [el("div", { textContent: "No bets counted" })]),
          ...(reward && ok ? [el("div", { textContent: single ? `Quest reward: ${reward.toLocaleString("en-US")} TOK` : `Quest rewards: ${(ok * reward).toLocaleString("en-US")} TOK (${ok} × ${reward.toLocaleString("en-US")})` })] : [])
        )
      );
    };
    fill();
    // The last bets can come in a little later.
    mine.onBets = fill;
    B.modal({ title: `${single ? "Quest assist" : "Run all"}: ${stopped && !(single && all) ? "stopped" : "finished"}`, body, onClose: () => (mine.onBets = null) });
  }

  // ------------------------------------------------------------------ UI

  // Runs one plan by itself; whatever stops it from starting goes in a popup,
  // and so does how it went, for a real quest (not a try from the guide).
  async function startOne(quest, name, plan, coin) {
    tallyStart(!!quest);
    const reward = rewardEach();
    const est = estimate(plan, coin).ms;
    const from = Date.now();
    let ok = null;
    try {
      ok = await runQuest(quest, name, plan, coin);
    } catch (err) {
      B.modal({ title: "Quest assist", body: el("p", { textContent: String(err.message || err) }) });
    } finally {
      tallyEnd();
    }
    if (!quest || ok === null) return;
    const entry = { q: { quest, name }, ms: Date.now() - from, est, coins: {}, ran: true, done: ok === true };
    showSummary([entry], ok === true ? "" : ok === "aborted" ? "You stopped it." : "The Auto-Bet stopped before the quest was complete.", reward, true);
  }

  function openAssist(quest, name, recipe) {
    const tip = tipOf(recipe);
    if (tip) {
      B.modal({ title: "Quest assist", body: questCard(name, null, ...tip.map((t) => el("p", { textContent: t }))) });
      return;
    }
    const left = questLeft(quest);
    if (!left) return;
    const pick = coinPick();
    const sum = el("span", { className: "bvplus-runall-sum" });
    let view = null;
    const paintSum = () => view && (sum.textContent = sumUp(left, estimate(view.plan(), pick.value)));
    view = planView(recipe, left, pick, questRound(quest), () => partnerLeft(recipe, runnable()), paintSum);
    paintSum();
    const body = el(
      "div",
      {},
      el("p", { textContent: "To finish this quest, Quest assist will set Bitvest's Auto-Bet to:" }),
      questCard(name, sum, view.list, view.choiceRow || "", field("Bet in", view.coinOnly ? coinLocked(view.coinOnly) : pick)),
      el("p", {
        className: "bvplus-assist-note",
        textContent:
          "Start begins betting straight away. Quest assist stops it as soon as the quest is complete; you can also stop it yourself with Bitvest's Stop button.",
      })
    );
    B.modal({
      title: "Quest assist",
      body,
      okLabel: "Start",
      cancelLabel: "Cancel",
      onOk: () => {
        const plan = view.plan();
        const coin = pick.value;
        confirmBtc([{ name, plan }], coin, () => startOne(quest, name, plan, coin));
      },
    });
  }

  // Which game a quest type belongs to, for the guide's first dropdown.
  const GAMES = ["General", "Dice", "Keno", "Slots", "Plinko", "Roulette", "Bit Spin", "Mines", "Blackjack"];
  function gameOf(name) {
    if (/\bdice\b/i.test(name)) return "Dice";
    if (/\bkeno\b/i.test(name)) return "Keno";
    if (/\bslots?\b/i.test(name)) return "Slots";
    if (/\bplinko\b|bits dropped/i.test(name)) return "Plinko";
    if (/\broulette\b/i.test(name)) return "Roulette";
    if (/\bbit ?spin\b/i.test(name)) return "Bit Spin";
    if (/\bmines\b/i.test(name)) return "Mines";
    if (/\bblackjacks?\b/i.test(name)) return "Blackjack";
    return "General";
  }

  // A labelled row in a popup: the label in a fixed column, the control filling the rest.
  const field = (label, control, extra = "") => el("label", { className: `bvplus-field ${extra}` }, el("span", { textContent: label }), control);

  // The ways to do a quest that the guide compares: bet sizes for a quest to
  // bet or win an amount, or the recipe's own setups. The cost hardly changes
  // with the bet size; the time and the bad luck do. [] if there's only one way.
  function waysTo(recipe, left) {
    if (recipe.choices) return recipe.choices.map((o) => ({ name: o.label.split(":")[0], choice: o.value }));
    if (!recipe.betSize) return [];
    const parts = recipe.betParts || 1000;
    const best = niceBet(left, parts);
    const ways = [
      { name: "Steadiest", bet: niceBet(left, parts * 5) },
      { name: "Recommended", bet: best, best: true },
      { name: "Faster", bet: niceBet(left, parts / 5) },
      { name: "Fastest", bet: niceBet(left, parts / 20) },
    ].filter((w, i, all) => w.best || (w.bet !== best && all.findIndex((x) => x.bet === w.bet) === i));
    return ways.length > 1 ? ways : [];
  }

  // The plan as plain text to send someone, who may be setting it up by hand.
  // A line each, still ending in a full stop: a one-line chat box joins them up.
  const adviceText = (name, left, lines) =>
    [`"${name}", ${fmt(left)} to go`, ...lines]
      .map((l) =>
        l
          .replace("Quest assist stops the Auto-Bet", "Stop the Auto-Bet")
          .replace("; your own purple row is put back afterwards", "")
          .replace(/ \(a rough guess until.*\)$/, " (a rough guess)")
          .concat(".")
      )
      .join("\n");

  // The Quest guide: type in any quest, yours, a friend's or a made-up one, and
  // it works out how best to finish it. Nothing is read from today's quests.
  function openGuide() {
    const types = [
      ...RECIPES.map((r) => ({ name: r.name, recipe: r })),
      ...NO_SETUP.map((name) => ({ name, recipe: null })),
    ].sort((a, b) => a.name.localeCompare(b.name));
    const games = GAMES.filter((g) => types.some((t) => gameOf(t.name) === g));
    const game = el("select", { className: "side-input input-sm bvplus-select bvplus-guide-game" });
    game.append(...games.map((g) => el("option", { value: g, textContent: g })));
    const pick = el("select", { className: "side-input input-sm bvplus-select bvplus-guide-pick" });
    const number = (cls, placeholder) => el("input", { type: "text", inputMode: "decimal", autocomplete: "off", placeholder, className: `side-input input-sm ${cls}` });
    const goal = number("bvplus-guide-goal", "Such as 79543 or 79.54K");
    const done = number("bvplus-guide-done", "0");
    const coin = coinPick();
    const coinRow = field("Bet in", coin);
    const ways = el("div", { className: "bvplus-guide-ways" });
    const detail = el("div", { className: "bvplus-guide-detail" });
    const betSlot = el("div");
    const coinSlot = el("div");
    const start = el("button", { type: "button", className: "btn blue bvplus-guide-start", textContent: "Start" });
    B.hint(start, "Runs this on your own account, with your own balance.");
    const copy = el("button", { type: "button", className: "btn bvplus-guide-copy", textContent: "Copy advice" });
    B.hint(copy, "Copies these steps as text, to paste in a chat or PM.");
    const buttons = el("div", { className: "bvplus-guide-buttons" }, start, copy);
    // As Bitvest writes it: "12.5K / 79.54K". The goal box takes that whole, too.
    const progress = () => {
      const g = goal.value.replace(/\s/g, "");
      return g.includes("/") ? g : `${done.value.replace(/\s/g, "") || "0"}/${g}`;
    };
    const left = () => remaining(progress());
    let view = null;
    let way = null; // the picked way's name; null once the player types their own bet

    const fillQuests = () => {
      pick.replaceChildren(
        ...types.map((t, i) => [t, i]).filter(([t]) => gameOf(t.name) === game.value).map(([t, i]) => el("option", { value: String(i), textContent: t.name }))
      );
    };
    const current = () => types[Number(pick.value)];

    // The ways side by side: time, average cost, and what bad luck costs.
    function paintWays(recipe, list) {
      ways.replaceChildren();
      if (!list.length) return;
      const table = el("table");
      const rows = list.map((w) => {
        const plan = recipe.plan(left(), COINS[coin.value], context(w.choice, w.bet, rounding(progress()), 0));
        const e = estimate(plan, coin.value);
        const c = COINS[e.coin];
        const radio = el("input", { type: "radio", name: "bvplus-guide-way", value: w.name, checked: w.name === way });
        radio.addEventListener("change", () => {
          way = w.name;
          view.set(w);
          paintWays(recipe, list);
          ways.querySelector("input:checked")?.focus();
        });
        const cost = (n) => (n < 1 ? "under 1" : fmt(n));
        const row = el(
          "tr",
          { className: w.name === way ? "bvplus-guide-picked" : "" },
          el("td", {}, el("label", {}, radio, el("span", {}, el("b", { textContent: w.name }), ...(w.bet ? [el("small", { textContent: `${c.many(fmt(w.bet))} a bet` })] : [])))),
          el("td", { textContent: spellMs(e.ms).replace(/^about /, "") }),
          el("td", { textContent: cost(e.cost) }),
          el("td", { textContent: cost(plan.usual ?? e.bad) })
        );
        row.addEventListener("click", (ev) => !ev.target.closest("label") && radio.click());
        return { row, unit: c.unit };
      });
      table.append(
        el("thead", {}, el("tr", {}, ...["Way", "Time", "Average cost", "Bad luck"].map((h) => el("th", { textContent: h })))),
        el("tbody", {}, ...rows.map((r) => r.row))
      );
      ways.append(table, el("p", { className: "bvplus-assist-note", textContent: `Costs are in ${rows[0].unit}. About 1 run in 20 costs more than the bad luck figure. Times are rough.` }));
    }

    // Everything under the quest's own details, worked out again.
    function show() {
      const { recipe } = current();
      const tip = recipe ? tipOf(recipe) : null;
      const n = left();
      const ready = !!recipe && !tip && !!n;
      const list = ready ? waysTo(recipe, n) : [];
      ways.hidden = betSlot.hidden = buttons.hidden = !ready;
      if (!recipe) detail.replaceChildren(el("p", { textContent: "No low-risk setup is known for this one yet." }));
      else if (tip) detail.replaceChildren(...tip.map((t) => el("p", { textContent: t })));
      else if (!n) {
        const what = goal.value.trim() ? "Check the numbers: the goal has to be a number bigger than what's done so far." : "Type the quest's goal to see the best way to finish it.";
        detail.replaceChildren(el("p", { className: "bvplus-guide-ask", textContent: what }));
      } else {
        if (way !== null || !view.betInput) {
          const w = list.find((x) => x.name === way) || list.find((x) => x.best) || list[0];
          way = w?.name ?? "";
          view.set(w || {});
        } else view.fill();
        paintWays(recipe, list);
        detail.replaceChildren(el("p", { textContent: "Set Bitvest's Auto-Bet to this, or press Start to have Quest assist do it:" }), view.list);
      }
    }
    // Another quest type: its own bet field and coin, back to the recommended way.
    function pickQuest() {
      const { recipe } = current();
      const ok = recipe && !tipOf(recipe);
      way = "";
      view = ok ? planView(recipe, () => left() || 1, coin, () => rounding(progress())) : null;
      // Its choices are in the table; only a bet size needs a field here.
      betSlot.replaceChildren(...(view?.betInput ? [view.choiceRow] : []));
      view?.betInput?.addEventListener("input", () => {
        way = null;
        show();
      });
      coinSlot.replaceChildren(...(view?.coinOnly ? [field("Bet in", coinLocked(view.coinOnly))] : []));
      coinRow.hidden = !view || !!view.coinOnly;
      show();
    }
    game.addEventListener("change", () => {
      fillQuests();
      pickQuest();
    });
    pick.addEventListener("change", pickQuest);
    for (const input of [goal, done]) input.addEventListener("input", show);
    coin.addEventListener("change", show);
    const dialog = B.modal({
      title: "Quest guide",
      body: el(
        "div",
        { className: "bvplus-guide" },
        el("p", { className: "bvplus-assist-note", textContent: "Enter any quest to see the best way to finish it: one of yours, a friend's, or one you're just curious about." }),
        field("Game", game),
        field("Quest", pick),
        field("Goal", goal),
        field("Done so far", done),
        coinRow,
        coinSlot,
        ways,
        betSlot,
        detail,
        buttons
      ),
      okLabel: "Close",
    });
    start.addEventListener("click", () => {
      const { name } = current();
      if (!view || !left()) return;
      const plan = view.plan();
      const picked = coin.value;
      dialog.close();
      confirmBtc([{ name, plan }], picked, () => startOne(null, name, plan, picked));
    });
    copy.addEventListener("click", async () => {
      const text = adviceText(current().name, left(), [...view.list.children].map((li) => li.textContent));
      copy.dataset.text = text;
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = "Copied";
      } catch {
        copy.textContent = "Couldn't copy";
      }
      setTimeout(() => (copy.textContent = "Copy advice"), 2000);
    });
    fillQuests();
    pickQuest();
  }

  // Where a row's buttons go: after the name in the old table. A new row folds
  // open when clicked and keeps the full name in the folded part, so there they
  // go in the part that always shows, beside the game and goal (our clicks are
  // kept from folding it).
  function buttonPlace(row, quest) {
    const text = row.querySelector("summary .dq-game")?.parentElement;
    if (!text) return row.querySelector(`.quest-${quest}-name`);
    let place = text.querySelector(".bvplus-quest-buttons");
    if (!place) {
      place = el("span", { className: "bvplus-quest-buttons" });
      text.classList.add("bvplus-quest-text");
      text.append(place);
    }
    return place;
  }

  // Puts an Assist button on each open quest we have a recipe for, and a Run
  // all button above them when there are two or more.
  function paint() {
    paintRunAll();
    paintTally();
    for (const row of B.questRows()) {
      const quest = questNumber(row);
      const nameCell = quest && buttonPlace(row, quest);
      if (!nameCell) continue;
      const name = questName(row, quest);
      const recipe = name && recipeFor(name);
      const open = row.classList.contains("incomplete") && !row.classList.contains("expired");
      paintAbort(nameCell, !!run && run.quest === quest);
      let button = nameCell.querySelector(".bvplus-assist");
      if (!settings[KEY] || !recipe || !open) {
        button?.remove();
        continue;
      }
      if (!button) {
        button = el("button", { type: "button", className: "bvplus-assist blue" });
        button.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const r = button.closest("details, tr");
          const q = questNumber(r);
          const n = questName(r, q);
          if (run?.quest === q) return;
          openAssist(q, n, recipeFor(n));
        });
        nameCell.append(button);
        const abort = nameCell.querySelector(".bvplus-abort");
        if (abort) button.after(abort);
      }
      // Only touch what changed: the quest panel is watched for changes, and
      // rewriting our own button every time would set off another repaint.
      const mine = run?.quest === quest;
      const tip = !mine && !!tipOf(recipe);
      const label = tip ? "Tip" : mine ? "Assisting…" : "Assist";
      if (button.textContent === label) continue;
      button.textContent = label;
      button.className = `bvplus-assist ${tip ? "bvplus-assist-tip" : mine ? "bvplus-assist-running green" : "blue"}`;
      B.hint(button, tip ? "Why Quest assist can't run this one with your current settings." : mine ? "Quest assist's Auto-Bet is running for this quest." : "Let Quest assist finish this quest with a low-risk Auto-Bet.");
    }
  }

  // Next to "Assisting…" while our Auto-Bet runs for that quest.
  function paintAbort(nameCell, show) {
    let button = nameCell.querySelector(".bvplus-abort");
    if (!show) return button?.remove();
    if (button) return;
    button = el("button", { type: "button", className: "bvplus-abort red", textContent: "Abort" });
    B.hint(button, "Stop this Auto-Bet now. In Run all, it then asks whether to go on with the next quest.");
    button.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      abortRun();
    });
    nameCell.append(button);
  }

  function paintRunAll() {
    const table = questList();
    let bar = document.querySelector(".bvplus-runall");
    const show = settings[KEY] && !run && !series && runnable().length >= 2;
    if (!show || !table) {
      bar?.remove();
      return;
    }
    if (bar) return;
    const button = el("button", { type: "button", className: "bvplus-assist bvplus-runall-button blue", textContent: "Run all assists" });
    button.addEventListener("click", (e) => {
      e.preventDefault();
      openRunAll();
    });
    B.hint(button, "Run every quest Quest assist can do, one after another.");
    bar = el("div", { className: "bvplus-runall" }, button);
    table.before(bar);
  }

  onStart(() => {
    watchReplies();
    setInterval(watchSpeed, 250);
    const section = document.querySelector(".quest-section");
    if (section) new MutationObserver(paint).observe(section, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"], characterData: true });
    B.onChange(KEY, paint);
    B.onChange("questAssistRows", paint);
    paint();
  });

  addRow("quests", () => {
    const guide = el("button", { type: "button", className: "side-input blue input-sm bvplus-guide-open", textContent: "Quest guide" });
    guide.addEventListener("click", (e) => {
      e.preventDefault(); // inside the row's <label>: don't flip the switch
      openGuide();
    });
    B.hint(guide, "Enter any quest, yours or not, and see the best way to finish it.");
    return nest(KEY, switchRow(
      KEY,
      "Quest assist",
      { short: "Sets up low-risk bets to finish daily quests.", full: "An Assist button on daily quests with a known low-risk way to finish them. It sets up Bitvest's Auto-Bet in TOK (or BTC at 1 satoshi a bet), starts it when you press Start, and stops it once the quest is done." },
      guide
    ), [
      selectRow(
        "questAssistRows",
        "Custom rows",
        { short: "Purple rows that finish some quests faster.", full: "Some quests go much faster with a purple row built for them (Slots 50x, Plinko 20x and 50x, Bit Spin 7.77x). Quest assist can set your purple row for the run and put yours back afterwards, or stick to Bitvest's default rows." },
        [
          { value: "custom", label: "Set purple rows for quests" },
          { value: "default", label: "Default rows only" },
        ]
      ),
    ]);
  }, 20);
})();
