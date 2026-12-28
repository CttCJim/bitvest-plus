// Bitvest Plus: the maths of prize rows (Slots, Plinko, Bit Spin), and reading
// and setting Bitvest's purple ones. Used by Quest assist (setups, estimates)
// and the Row builder.
//
// A row's payback is worked out as Bitvest does (its min.js, checked
// 2026-12-28): each prize times its weight. A Slots line pays its best match
// only, so some outcomes pay the larger of two prizes ("either" below).
// Because of that, feeding the same sum 1 for "pays X or more" and 0 for the
// rest gives the chance of X or more, and squared prizes give the spread.
(() => {
  "use strict";

  // Slots: 8 items, each with a prize for 3, 4 and 5 of it. Weights per 2^30.
  const SLOT_W = [317440, 10080, 160, 1390080, 88328, 4344, 2308096, 293664, 36064, 4167680, 586080, 95904, 3746304, 585360, 108400, 4830208, 830192, 172304, 8173056, 1627600, 455728, 11264000, 2365440, 788480];
  // [prize, kind, weight]: pays that prize or the row's best for `kind` of an item.
  const SLOT_EITHER = [[-1, 5, 16], [5, 4, 32], [8, 4, 96], [11, 4, 128], [14, 4, 144], [17, 4, 160], [20, 4, 208], [23, 4, 240], [2, 3, 16], [1, 3, 1008], [5, 3, 144], [4, 3, 2928], [8, 3, 784], [7, 3, 6384], [11, 3, 1152], [10, 3, 7040], [14, 3, 1440], [13, 3, 7776], [17, 3, 1760], [16, 3, 8480], [20, 3, 2688], [19, 3, 9600], [23, 3, 3328], [22, 3, 9984]];
  const PLINKO_W = Array.from({ length: 17 }, (_, i) => {
    let c = 1;
    for (let k = 0; k < i; k++) c = (c * (16 - k)) / (k + 1);
    return c;
  });

  const GAMES = {
    slot: {
      name: "Slots",
      limit: 0.9825,
      caps: [100, 200, 999, 100, 200, 500, 100, 200, 200, 100, 200, 200, 100, 150, 150, 100, 125, 150, 75, 100, 125, 50, 75, 100],
      round: Math.floor,
      mean: (e) => {
        const best = [3, 4, 5].map((_, k) => Math.max(...e.filter((_, i) => i % 3 === k)));
        let sum = 0;
        SLOT_W.forEach((w, i) => (sum += w * e[i]));
        for (const [i, kind, w] of SLOT_EITHER) sum += w * Math.max(i < 0 ? 0 : e[i], best[kind - 3]);
        return sum / 2 ** 30;
      },
    },
    bitdrop: {
      name: "Plinko",
      limit: 0.983,
      caps: [1250, 200, 50, 20, 1250, 1250, 1250, 1250, 1250, 1250, 1250, 1250, 1250, 20, 50, 200, 1250],
      // Over 100 whole numbers, over 10 one decimal, else two.
      round: (v) => (v > 100 ? Math.floor(v + 1e-9) : v > 10 ? Math.floor(v * 10 + 1e-7) / 10 : Math.floor(v * 100 + 1e-7) / 100),
      mean: (e) => PLINKO_W.reduce((sum, w, i) => sum + w * e[i], 0) / 65536,
    },
    bitspin: {
      name: "Bit Spin",
      limit: 0.9825,
      caps: Array(16).fill(15.7),
      round: (v) => Math.floor(v * 100 + 1e-7) / 100,
      mean: (e) => e.reduce((a, b) => a + b, 0) / 16,
    },
  };

  // Bitvest's default rows that Quest assist bets on.
  const DEFAULTS = {
    slot: {
      green: [3, 9, 99, 100, 200, 500, 100, 200, 200, 90, 180, 200, 2, 4, 8, 2, 4, 8, 2, 4, 8, 2, 4, 8],
      orange: [64, 99, 999, 50, 150, 500, 40, 100, 200, 25, 80, 175, 20, 50, 150, 15, 35, 120, 12, 25, 100, 10, 20, 75],
    },
    bitdrop: {
      red: [1111, 111, 22.7, 7.77, 4, 2, 0.26, 0.25, 0.2, 0.25, 0.26, 2, 4, 7.77, 22.7, 111, 1111],
      teal: [33, 11, 3.3, 1.8, 1.3, 1.14, 1.11, 1.03, 0.4, 1.03, 1.11, 1.14, 1.3, 1.8, 3.3, 11, 33],
    },
    bitspin: {
      red: [15, 0, 0, 0, 0.11, 0, 0, 0, 0.5, 0, 0, 0, 0.11, 0, 0, 0],
      orange: [7, 0, 0.11, 0, 0.5, 0, 0.25, 0, 7, 0, 0.25, 0, 0.5, 0, 0.11, 0],
    },
  };

  // { payback, hit: chance of `x` or more, sd: spread of one bet's payout }.
  function stats(game, row, x = 0) {
    const { mean } = GAMES[game];
    const payback = mean(row);
    return {
      payback,
      hit: x > 0 ? mean(row.map((v) => (v >= x - 1e-9 ? 1 : 0))) : 0,
      sd: Math.sqrt(Math.max(0, mean(row.map((v) => v * v)) - payback ** 2)),
      top: Math.max(...row),
    };
  }

  // ---------------------------------------------------------------- building

  const fits = (game, row) => GAMES[game].mean(row) <= GAMES[game].limit + 1e-12;

  // Slots: 4 of an item may not pay less than 3 of it, nor 5 less than 4:
  // Bitvest's server refuses those rows.
  const slotOrder = (row) => row.every((v, i) => i % 3 === 0 || v >= row[i - 1]);

  // Raises prizes while the payback allows it, so none is given away: first
  // the prizes in `first`, then the others up to `most`.
  function fill(game, row, first, most) {
    const { caps, round } = GAMES[game];
    const steps = game === "slot" ? [1] : [0.5, 0.1, 0.01];
    const raise = (list, top) => {
      for (const step of steps)
        for (let moved = true, n = 0; moved && n < 2000; n++) {
          moved = false;
          for (const i of list) {
            const v = round(row[i] + step + (game === "slot" ? 0 : 1e-6));
            if (v <= row[i] || v > Math.min(caps[i], top)) continue;
            const next = row.with ? row.with(i, v) : Object.assign([...row], { [i]: v });
            if (!fits(game, next) || (game === "slot" && !slotOrder(next))) continue;
            row = next;
            moved = true;
          }
        }
    };
    raise(row.map((_, i) => i).filter((i) => !first.includes(i)), most);
    raise(first, Infinity);
    return row;
  }

  // The row that pays x or more as often as the payback limit allows. null if
  // no prize of the game can be that high.
  function often(game, x) {
    const { caps, limit, mean } = GAMES[game];
    x = GAMES[game].round(x);
    if (!(x > 0) || !caps.some((c) => c >= x)) return null;
    let best = null;
    const consider = (on) => {
      const hit = mean(on);
      if (hit > 0 && hit * x <= limit && (!best || hit > best.hit + 1e-12)) best = { hit, on };
    };
    if (game === "bitspin") {
      const k = Math.min(16, Math.floor((limit * 16) / x + 1e-9));
      const on = Array(16).fill(0);
      for (let i = 0; i < k; i++) on[Math.floor((i * 16) / k)] = 1; // spread around the wheel
      consider(on);
    } else if (game === "bitdrop") {
      for (let m = 1; m < 1 << 17; m++) {
        const on = caps.map((c, i) => (m >> i) & 1);
        if (!on.some((v, i) => v && caps[i] < x)) consider(on);
      }
    } else {
      // Per item: none, 5 of it, 4 and 5, or all three pay x.
      const options = Array.from({ length: 8 }, (_, item) => [0, 1, 2, 3].filter((n) => [2, 1, 0].slice(0, n).every((k) => caps[item * 3 + k] >= x)));
      const on = Array(24).fill(0);
      const pick = (item) => {
        if (item === 8) return consider([...on]);
        for (const n of options[item]) {
          for (let k = 0; k < 3; k++) on[item * 3 + k] = 2 - k < n ? 1 : 0;
          pick(item + 1);
        }
      };
      pick(0);
    }
    if (!best) return null;
    const chosen = best.on.flatMap((v, i) => (v ? [i] : []));
    return fill(game, best.on.map((v) => (v ? x : 0)), chosen, game === "slot" ? x - 1 : 1);
  }

  // One prize as high as the game allows; the rest as even as they can be.
  function jackpot(game) {
    const { caps } = GAMES[game];
    const top = Math.max(...caps);
    const at = game === "bitdrop" ? [0, 16] : [caps.indexOf(top)];
    const row = caps.map((_, i) => (at.includes(i) ? top : 0));
    return fill(game, row, at, Infinity);
  }

  const steady = (game) => (game === "slot" ? often("slot", 20) : often(game, game === "bitdrop" ? 1.05 : 1.04));

  // ---------------------------------------------------------- the purple row

  // Bitvest's "Customize prizes" inputs (.game.<g> input.prize) are the purple
  // row. Its own handlers check each value and the payback when one changes.
  const inputs = (game) => [...document.querySelectorAll(`.game.${game} input.prize`)];
  function read(game) {
    const list = inputs(game);
    return list.length ? list.map((i) => Number(i.value)) : null;
  }
  const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  // Resolves to true if Bitvest took it.
  async function write(game, values) {
    const list = inputs(game);
    if (list.length !== values.length) return false;
    list.forEach((input, i) => (input.value = String(values[i])));
    for (const input of list) input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 50));
    return same(read(game), values) && !document.querySelector(`.game.${game} .rtp.invalid`);
  }

  BVPlus.rows = { GAMES, DEFAULTS, stats, often, steady, jackpot, fits, slotOrder, read, write, same, count: (game) => inputs(game).length };
})();
