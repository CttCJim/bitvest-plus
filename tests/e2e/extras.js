// The features of 0.7.3: run by drive.js when PART=extras or extras2, each in its
// own browser.
module.exports = async ({ P, ev, ss, ps, send, check, sleep, clearNotes, attach }) => {
  const modalText = () => P("document.querySelector('.bvplus-modal-box')?.textContent ?? null");
  const modalBtn = (cls) => P(`document.querySelector('.bvplus-modal-box ${cls}').click(), true`);
  const store = (o) => ev(ss, `chrome.storage.local.set(${JSON.stringify(o)}).then(() => true)`);
  const saved = (k) => ev(ss, `chrome.storage.local.get('${k}').then(r => r['${k}'] ?? null)`);
  const until = async (test, ms = 8000) => { for (let t = 0; t < ms; t += 150) { if (await test()) return true; await sleep(150); } return !!(await test()); };
  const alerts = () => ev(ss, "__alerts.map(a => a.options.title + ': ' + a.options.message)");
  const info = () => P("document.querySelector('.bvplus-quest-info')?.textContent ?? ''");
  await store({ alertWhenFocused: true });
  await send("Page.enable", {}, ps); // so drive.js can answer confirm boxes
  const day = 24 * 3600e3;
  const open = (label) => P(`[...document.querySelectorAll('.section.bvplus .bvplus-setting')].find(r => r.querySelector('.bvplus-setting-label').textContent === ${JSON.stringify(label)}).querySelector('.bvplus-row-btn').click(), true`);
  let t, a;
  if (process.env.PART === "extras2") return second();
  return first();

  async function first() {

  // --- Quest ledger: time, cost and chain under the quests
  await P("mock.setQuestTimer('20:00'); true");
  await P(`mock.setQuestList([["Hit 20x or higher on Slots", "0 / 111", "incomplete"], ["Hit 25x or higher on Dice", "0 / 17", "incomplete"], ["Doubles in Blackjack", "19 / 19", "complete"], ["Win at 9x or higher on Foo", "0 / 9", "incomplete"], ["Satoshis won", "0 / 97197", "incomplete"]]); true`);
  await until(async () => /Left to do/.test(await info()));
  t = await info();
  // Slots: 2,688 lines at 1.76% = 47 TOK; Dice: 429 bets at 1% = 4.
  check("under the quests: betting time and likely cost, TOK and satoshis apart", /Left to do: about \d+ .* of betting at Instant speed, costing about 52 TOK \([\d,]+ TOK with bad luck\) plus about 9\d\d satoshis \([\d,]+ satoshis with bad luck\)/.test(t), t);
  check("…saying which quests have no assist", /Not counting 1 without an assist/.test(t), t);
  check("…and what the chain is worth (200% in two weeks until the ledger knows)", /adds 29,287 TOK a set\. Losing it costs about 220,000 TOK/.test(t), t);
  await until(async () => (await saved("questLedger"))?.sets?.length);
  let led = await saved("questLedger");
  check("the set is written down with its reward, chain and goals", led?.sets.length === 1 && led.sets[0].user === "tester" && led.sets[0].reward === 8786 && led.sets[0].chain === 200 && led.sets[0].quests.map((q) => q.goal).join() === "111,17,19,9,97197" && led.sets[0].quests.map((q) => +q.done).join("") === "00100" && led.sets[0].quests[2].paid === 8786, JSON.stringify(led));
  check("…and when it started: 3:59 ago", Math.abs(Date.now() - 239 * 60000 - led.sets[0].start) < 90000, String((Date.now() - led.sets[0].start) / 60000));
  // An assist's bets go with it.
  await P("document.querySelector('.bvplus-summary')?.closest('.bvplus-modal-box').querySelector('.bvplus-modal-ok').click(); document.querySelector('.quest-1 .bvplus-assist').click(), true");
  await sleep(200);
  t = await modalText();
  check("the Assist popup gives cost, bad luck and time", /Cost: about 47 TOK.*With bad luck: up to about 4\d\d TOK \(1 run in 20 costs more\).*Time: under a minute at Instant speed$|Time: under a minute at Instant speed[^(]/s.test(t), t);
  await modalBtn(".bvplus-modal-ok");
  await until(() => P("autoStarts.length === 1"));
  await P("(() => { const s = document.createElement('input'); s.id = 'game-speed'; s.value = '8.25'; document.body.append(s); return true })()");
  await sleep(300);
  // 24 rounds, one every 300 ms, time the game.
  await P("(() => { const n = document.querySelector('.auto_bet .total_plays'); let i = 0; const t = setInterval(() => { n.textContent = String(++i); if (i === 1) mock.bet('slot', 'tok', 0.00000001, 20, 0.0000005, 900); if (i === 24) clearInterval(t); }, 300); return true })()");
  await until(async () => (await saved("questSpeed"))?.["slot:tokens:10"]);
  check("the run is timed while it's still going", /incomplete/.test(await P("document.querySelector('.quest-1').className")));
  await sleep(5200);
  await P("mock.setQuestState(1, 'complete'); true");
  await until(async () => (await saved("questLedger")).sets[0].quests[0].done);
  led = (await saved("questLedger")).sets;
  check("Quest assist's bets are counted with the set", led.length === 1 && led[0].bets?.tok?.bets === 1 && Math.round(led[0].bets.tok.profit * 1e8) === 30, JSON.stringify(led[0].bets));
  check("a finished quest is ticked off in the same set", led[0].quests.map((q) => +q.done).join("") === "10100");
  const pace = (await saved("questSpeed"))?.["slot:tokens:10"]?.ms;
  check("the run was timed, for the next estimate (20 TOK a spin, so its 10 TOK tier)", pace > 260 && pace < 340, String(pace));
  // A timer that lags doesn't make a second set; the next day's does.
  await P("mock.setQuestTimer('15:00'); mock.setQuestState(2, 'complete'); true");
  await until(async () => (await saved("questLedger")).sets[0].quests[1].done);
  check("a late timer still means the same set", (await saved("questLedger")).sets.length === 1);

  t = await modalText();
  check("one quest by itself ends with a summary too: time, profit and reward", /^Quest assist: finishedYour quest is done\.✓Hit 20x or higher on SlotsDoneTime: under a minute \(estimated: .*\)Profit\/loss: \+30 TOK \(1 bet, 20 TOK wagered\)Quest reward: 8,786 TOKOK$/.test(t), t);
  await modalBtn(".bvplus-modal-ok");

  // --- The popup, with a history
  const set = (ago, done, chain, extra = {}) => ({ user: "tester", start: Date.now() - ago * day, reward: 3000 + 30 * chain, chain, quests: [1, 2, 3, 4, 5].map((n) => ({ name: `Q${n}`, goal: String(ago), done: n <= done, paid: n <= done ? 3000 + 30 * chain : undefined })), ...extra });
  await store({ questLedger: { sets: [set(9, 5, 0), set(4, 4, 100), set(3, 5, 0), set(2, 5, 20, { bets: { tok: { bets: 5, wagered: 1e-5, profit: -5e-6 } } }), set(1.02, 5, 40), { ...set(0.1, 1, 60), user: "someone" }] } });
  await sleep(300);
  // 20 points a set, back to back: 10 sets to 200%. (The jump over a gap doesn't count.)
  check("once the ledger has seen the chain grow, it uses that", /Losing it costs about 160,000 TOK/.test(await info()), await info());
  await P("document.querySelector('.bvplus-quest-info .bvplus-ledger-open').click(), true");
  await sleep(200);
  t = await modalText();
  // Last 7 days: 4 sets, 19 quests: 4×6000 + 5×3000 + 5×3600 + 5×4200 = 78,000.
  check("the ledger adds up the last 7 days, this account only", /Quests done19 in 4 sets/.test(t) && /Rewards78,000 TOK/.test(t) && /Quest assist's bets−500 TOK/.test(t) && /Net\+77,500 TOK/.test(t), t);
  check("…the chain's part of it", /from your chain bonus21,000 TOK/.test(t), t);
  check("…and sets in a row, up to the one that broke", /Sets in a row3/.test(t), t);
  await P("(() => { const s = document.querySelector('.bvplus-ledger-period'); s.value = 'all'; s.dispatchEvent(new Event('change')); return true })()");
  check("Everything takes in the older ones", /24 in 5 sets/.test(await modalText()) && (await P("document.querySelectorAll('.bvplus-ledger-sets .bvplus-card').length")) === 5);
  const fold = await P("(() => { const c = document.querySelector('.bvplus-ledger-sets .bvplus-card'), b = c.querySelector('.bvplus-card-body'), was = b.offsetHeight; c.querySelector('.bvplus-cat-head').click(); return [was, b.offsetHeight > 20, c.querySelector('.bvplus-cat-head').getAttribute('aria-expanded'), c.querySelector('.bvplus-card-sum').textContent].join('|') })()");
  check("…each set folds open to its quests", /^0\|true\|true\|\d of 5 done · chain bonus \+\d+% · .* TOK$/.test(fold), fold);
  // New figures, as Quest assist's bets bring them: the same section, still open.
  await P("window.__card = document.querySelector('.bvplus-ledger-sets .bvplus-card'), true");
  await store({ questLedger: { ...(await saved("questLedger")), sets: (await saved("questLedger")).sets.map((s) => (s.user === "tester" ? { ...s, bets: { tok: { bets: 9, wagered: 1e-3, profit: 2e-5 } } } : s)) } });
  await sleep(300);
  const kept = await P("(() => { const c = document.querySelector('.bvplus-ledger-sets .bvplus-card'); return [c === window.__card, c.querySelector('.bvplus-card-body').offsetHeight > 20, c.querySelector('.bvplus-card-sum').textContent, c.querySelector('.bvplus-ledger-set').lastChild.textContent].join('|') })()");
  check("…and stays open when new bets change the figures", kept.startsWith("true|true|") && !kept.includes(fold.split("|").at(-1)) && /bets: \+[\d,]+ TOK\.$/.test(kept), fold + " then " + kept);
  const shade = () => P("getComputedStyle(document.querySelector('.bvplus-ledger-sets .bvplus-pl-up')).color");
  const light = await shade();
  await P("document.querySelector('.bvplus-modal-ok').click(); window.__was = document.querySelector('#info-box').style.backgroundColor; document.querySelector('#info-box').style.backgroundColor = 'rgb(27, 36, 54)'; document.querySelector('.bvplus-quest-info .bvplus-ledger-open').click(), true");
  await sleep(200);
  check("profits are a lighter green on a dark theme", light === "rgb(28, 143, 74)" && (await shade()) === "rgb(46, 204, 113)", light + " then " + (await shade()));
  await P("document.querySelector('#info-box').style.backgroundColor = window.__was, true");
  await P("[...document.querySelectorAll('.bvplus-ledger .bvplus-link-button')].at(-1).click(), true");
  const asks = () => P("[...document.querySelectorAll('.bvplus-modal-box')].map(b => b.getAttribute('aria-label')).join()");
  const asked = await asks();
  await P("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true");
  check("Clear asks first, in a popup over the ledger; Escape closes only that", asked === "Quest ledger,Clear the ledger?" && (await asks()) === "Quest ledger", asked + " then " + (await asks()));
  await P("[...document.querySelectorAll('.bvplus-ledger .bvplus-link-button')].at(-1).click(), true");
  await P("[...document.querySelectorAll('.bvplus-modal-ok')].at(-1).click(), true");
  await until(async () => (await saved("questLedger")).sets.length === 1);
  check("Clear removes this account's sets only", (await saved("questLedger")).sets.map((s) => s.user).join() === "someone" && /Nothing here yet/.test(await modalText()));
  await modalBtn(".bvplus-modal-ok");

  // --- Chain alarm: earlier when the quests left need longer
  await clearNotes();
  await store({ questSpeed: { "dice:tokens:0": { ms: 10000, reply: 0 } }, chainAlarmSent: {} });
  await P(`mock.setQuestTimer('6:00'); mock.setQuestList([["Winning bets on Dice", "0 / 1200", "incomplete"], ["Q", "1 / 1", "complete"]]); true`);
  await sleep(600);
  a = await alerts();
  // 1,215 bets at 10 s = 3 h 22 min; half as much again and 15 min = 5 h 19.
  check("6 hours left for 3½ hours of betting: no alarm yet", !a.some((x) => /chain/i.test(x)), a.join());
  await P("mock.setQuestTimer('5:00'); true");
  await until(async () => (await alerts()).some((x) => /Quest chain at risk/.test(x)));
  a = await alerts();
  check("5 hours left: it warns, before the usual 2 hours", a.some((x) => /1 quest left and 5 hours to finish.*They need about 3 hours 2\d min of betting/.test(x)), a.join());
  await clearNotes();
  await store({ chainAlarmBetting: false, chainAlarmSent: {} });
  await P("mock.setQuestTimer('4:59'); true");
  await sleep(700);
  check("…unless you turn that off", !(await alerts()).some((x) => /chain/i.test(x)), (await alerts()).join());
  await P("mock.setQuestTimer('2:00'); true");
  await sleep(400);
  await store({ chainAlarmBetting: true, questSpeed: {} });
  // --- Your own Auto-Bets tell how fast bets go, too
  const ownRun = async (bet, loss, every, rounds) => {
    await P(`(() => { const set = (id, v) => { document.getElementById(id).value = v; }; set("auto-start", "${bet}"); set("auto-win", ""); set("auto-loss", "${loss}"); set("auto-delay", "");
      document.querySelector(".auto_bet .total_plays").textContent = "0"; document.getElementById("auto-start-button").click(); return true })()`);
    await sleep(600);
    await P(`(() => { const n = document.querySelector(".auto_bet .total_plays"); let i = 0; const t = setInterval(() => { n.textContent = String(++i); if (i === ${rounds}) { clearInterval(t); mock.autoFinish(); } }, ${every}); return true })()`);
    await sleep(every * rounds + 900);
  };
  await P(`mock.setQuestTimer('20:00'); mock.setQuestList([["Winning bets on Dice", "0 / 6000", "incomplete"], ["Q", "1 / 1", "complete"]]); true`);
  await P("(() => { for (const [id, v] of [['auto-game-select', 'dice'], ['auto-currency-select', 'tokens']]) { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } return true })()");
  await until(async () => /Left to do: about 25 min/.test(await info()));
  check("nothing timed yet: 6,073 bets at a guessed 250 ms", /Left to do: about 25 minutes/.test(await info()), await info());
  await ownRun("1", "", 400, 16);
  let speed = await saved("questSpeed");
  const own = speed?.["dice:tokens:0"]?.ms;
  check("an Auto-Bet of your own is timed as well", own > 350 && own < 450, JSON.stringify(speed));
  await until(async () => /Left to do: about (3\d|4\d) min/.test(await info()));
  check("…and the estimate goes by it", /Left to do: about (3[6-9]|4[0-5]) minutes/.test(await info()), await info());
  await ownRun("25", "100", 200, 30);
  speed = await saved("questSpeed");
  check("…but not one that raises its bets, as its limit keeps changing", Object.keys(speed).join() === "dice:tokens:0", JSON.stringify(speed));
  await store({ questSpeed: {} });

  // --- Row builder
  const pick = (cls, v) => P(`(() => { const s = document.querySelector('${cls}'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change')); s.dispatchEvent(new Event('input')); return true })()`);
  const old = await P("mock.row('slot')");
  await open("Row builder");
  t = await modalText();
  check("Row builder: 50x on Slots as often as it goes, with its odds", /50x or more: 1\.96% \(1 in 51\) of lines/.test(t) && /Payback: 98\.25%/.test(t), t);
  await P("document.querySelector('.bvplus-rb-use').click(), true");
  await sleep(300);
  const built = (await P("mock.row('slot')")).map(Number);
  check("…Use puts it in Bitvest's prize boxes, in an order its server takes", built.filter((v) => v >= 50).length > 10 && built.every((v, i) => i % 3 === 0 || v >= built[i - 1]), JSON.stringify(built));
  await P("document.querySelector('.bvplus-rb-back').click(), true");
  await sleep(300);
  check("…and Put back restores yours", JSON.stringify(await P("mock.row('slot')")) === JSON.stringify(old));
  await P("window.mockRowInvalid = true");
  await P("document.querySelector('.bvplus-rb-use').click(), true");
  await sleep(400);
  check("…a row Bitvest refuses leaves yours alone", JSON.stringify(await P("mock.row('slot')")) === JSON.stringify(old) && /didn't accept/.test(await modalText()), await modalText());
  await P("window.mockRowInvalid = false");
  await pick(".bvplus-rb-game", "bitspin");
  await pick(".bvplus-rb-x", "20");
  check("…over the game's top prize: it says so", /go up to 15\.7x/.test(await modalText()) && (await P("document.querySelector('.bvplus-rb-use').disabled")), await modalText());
  await pick(".bvplus-rb-goal", "steady");
  check("…steady Bit Spin wins 15 spins in 16", /Any win: 93\.8% of spins/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");
  // Every goal gives a row within Bitvest's limits.
  const bad = await ev(ss, "true") && (() => {
    const g = { BVPlus: {} };
    new Function("BVPlus", "document", require("fs").readFileSync(require("path").join(__dirname, "../../src/rows.js"), "utf8"))(g.BVPlus, {});
    const R = g.BVPlus.rows;
    const out = [];
    for (const [game, { caps }] of Object.entries(R.GAMES))
      for (const x of [1.1, 2, 3.3, 7.77, 12.5, 20, 60, 125, 333, 999, "steady", "jackpot"]) {
        const row = typeof x === "string" ? R[x](game) : R.often(game, x);
        if (!row) { if (typeof x === "string" || caps.some((c) => c >= x)) out.push([game, x, "none"]); continue; }
        const { payback } = R.stats(game, row);
        if (!R.fits(game, row) || payback < 0.9 || row.some((v, i) => v > caps[i] || v < 0) || (game === "slot" && !R.slotOrder(row))) out.push([game, x, payback, row]);
      }
    return out;
  })();
  check("every goal gives a row within Bitvest's limits (payback 90% to 98.3%, prize caps, order)", bad.length === 0, JSON.stringify(bad));

  }

  async function second() {
  // --- Session limits
  await clearNotes();
  await store({ sessionLimits: true, limitTok: 100, limitStop: true });
  await P("[...document.querySelectorAll('.section.bvplus .bvplus-session-buttons button')].find(b => b.textContent === 'Start').click(), true");
  await sleep(400);
  await P("document.getElementById('auto-start-button').click(); window.stops0 = autoStops; mock.bet('dice', 'tok', 0.0000006, 0, 0, 950); true");
  await sleep(1500);
  check("60 TOK down, limit 100: nothing yet", (await P("autoStops - stops0")) === 0 && !(await alerts()).some((x) => /limit/i.test(x)));
  await P("mock.bet('dice', 'tok', 0.0000006, 0, 0, 951); true");
  await until(async () => (await alerts()).some((x) => /Session limit/.test(x)));
  a = await alerts();
  check("120 down: an alert, and Bitvest's Stop is pressed", a.some((x) => /Session limit reached: You're down 120 TOK this session\. Any Auto-Bet running was stopped/.test(x)) && (await P("autoStops - stops0")) === 1, a.join());
  await clearNotes();
  await P("document.getElementById('auto-start-button').click(); mock.bet('dice', 'tok', 0.0000006, 0, 0, 952); true");
  await sleep(1500);
  check("…once a session: carrying on is your call", !(await alerts()).some((x) => /limit/i.test(x)) && (await P("autoStops - stops0")) === 1);
  await store({ limitMinutes: 1, limitTok: 0 });
  await ev(ss, "chrome.storage.local.get('session').then(({ session }) => { session.runStart = Date.now() - 61000; return chrome.storage.local.set({ session }) }).then(() => true)");
  await until(async () => (await alerts()).some((x) => /playing for/.test(x)));
  check("a time limit works too", (await alerts()).some((x) => /playing for 1 minute this session/.test(x)), (await alerts()).join());
  await P("mock.autoFinish(); [...document.querySelectorAll('.section.bvplus .bvplus-session-buttons button')].find(b => b.textContent === 'Stop').click(), true");
  await store({ sessionLimits: false });

  // --- Player notes
  const menuItems = () => P("[...document.querySelectorAll('.contextMenu .context-content .item')].map((i) => i.textContent).join()");
  await P("mock.fillMenu(); mock.openMenu('Rival'); mock.fillMenu(); true");
  await sleep(150);
  check("Bitvest filling its menu again, open or not, keeps Watch and Note, once each", (await menuItems()) === "Send PM,Send Tip,Watch,Note", await menuItems());
  check("…and Watch still says who it is for", (await P("hintOf(document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)'))")) === "Alert me when Rival chats", await P("hintOf(document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)'))"));
  await P("window.siteItems = [...document.querySelectorAll('.contextMenu .item:not(.bvplus-cm-item)')]; window.siteHtml = siteItems.map((i) => i.outerHTML).join(); true");
  await store({ playerNotesOn: false, contextMenuItems: false });
  await sleep(200);
  await store({ playerNotesOn: true, contextMenuItems: true });
  await sleep(200);
  const same = await P("(() => { const now = [...document.querySelectorAll('.contextMenu .item:not(.bvplus-cm-item)')]; return now.length === siteItems.length && now.every((n, i) => n === siteItems[i]) && now.map((i) => i.outerHTML).join() === siteHtml && siteItems.length })()");
  check("Bitvest's own items are never touched: the same ones, unchanged and in order", same === 3, String(same));
  await P("siteLeaks.length = 0; siteItems.forEach((i) => i.click()); true");
  check("…and clicks on them still reach Bitvest", (await P("siteLeaks.join()")) === "contextMenu:mention,contextMenu:pm,contextMenu:tip", await P("siteLeaks.join()"));
  await P("siteLeaks.length = 0; true");
  await P("mock.chat(1, 5001, 'Rival', 'hello'); mock.openMenu('Rival'); true");
  await P("document.querySelector('.bvplus-cm-note').click(), true");
  await sleep(200);
  check("right-click, Note: a note for that player, and Bitvest's menu never hears of it", /Player note/.test(await modalText()) && /Rival/.test(await modalText()) && !(await P("siteLeaks.join()")).includes("contextMenu"), await P("siteLeaks.join()"));
  await P("(() => { document.querySelector('.bvplus-note-text').value = 'Owes me <b>5</b> TOK'; document.querySelector('.bvplus-swatch[data-color=\"#2f9e44\"]').click(); return true })()");
  await modalBtn(".bvplus-modal-ok");
  await sleep(300);
  const name = (id) => P(`(() => { const b = document.querySelector('#chat_${id} b[data-name]'); return [getComputedStyle(b).color, hintOf(b), b.classList.contains('bvplus-noted-text')].join('|') })()`);
  check("the name takes the colour, with the note on hover, as plain text", (await name(5001)) === "rgb(47, 158, 68)|Owes me <b>5</b> TOK|true", await name(5001));
  await P("mock.chat(1, 5002, '[TIP] rival', 'again'); mock.chat(1, 5003, 'Rivals', 'other'); true");
  await sleep(200);
  check("…also on new messages, whatever the capitals or a [TIP] before it; not on longer names", (await name(5002)).startsWith("rgb(47, 158, 68)|Owes") && (await name(5003)).endsWith("|false"), (await name(5002)) + " " + (await name(5003)));
  await store({ playerNotesOn: false });
  await sleep(200);
  check("switched off, names look as before and the menu item goes", (await name(5001)).endsWith("|false") && !(await name(5001)).includes("47, 158") && (await P("!document.querySelector('.bvplus-cm-note')")), await name(5001));
  await store({ playerNotesOn: true });
  await open("Player notes");
  await sleep(200);
  check("the list shows it, to edit", /Rival Owes me/.test(await modalText()), await modalText());
  await P("[...document.querySelectorAll('.bvplus-namelist .bvplus-link-button')][0].click(), true");
  await sleep(200);
  const shown = () => P("(() => { const c = document.querySelector('.bvplus-swatch-custom'), p = document.querySelector('.bvplus-note .bvplus-card-name b'); return [document.querySelectorAll('.bvplus-swatch[aria-pressed=true]').length, c.classList.contains('bvplus-swatch-on'), getComputedStyle(p).color].join('|') })()");
  check("a ready-made colour is marked, and the custom one isn't", (await shown()) === "1|false|rgb(47, 158, 68)", await shown());
  if (process.env.SHOTS) require("fs").writeFileSync(`${process.env.SHOTS}/note1.png`, Buffer.from((await send("Page.captureScreenshot", { format: "png" }, ps)).result.data, "base64"));
  await P("(() => { const i = document.querySelector('.bvplus-swatch-custom input'); i.value = '#12ab9f'; i.dispatchEvent(new Event('input', { bubbles: true })); return true })()");
  check("a custom colour is marked instead, and previewed", (await shown()) === "0|true|rgb(18, 171, 159)", await shown());
  if (process.env.SHOTS) require("fs").writeFileSync(`${process.env.SHOTS}/note2.png`, Buffer.from((await send("Page.captureScreenshot", { format: "png" }, ps)).result.data, "base64"));
  await modalBtn(".bvplus-modal-ok");
  await sleep(300);
  check("…and goes on the name in chat", (await name(5001)).startsWith("rgb(18, 171, 159)|Owes") && (await saved("playerNotes")).rival.color === "#12ab9f", await name(5001));
  await P("[...document.querySelectorAll('.bvplus-namelist .bvplus-link-button')][0].click(), true");
  await sleep(200);
  check("…and is still chosen when you edit the note", (await shown()) === "0|true|rgb(18, 171, 159)" && (await P("document.querySelector('.bvplus-swatch-custom input').value")) === "#12ab9f", await shown());
  await P("(() => { document.querySelector('.bvplus-note-text').value = ''; document.querySelector('.bvplus-swatch[data-color=\"\"]').click(); return true })()");
  await modalBtn(".bvplus-modal-ok");
  await sleep(300);
  check("…an empty note without a colour is removed, and the list comes back", JSON.stringify(await saved("playerNotes")) === "{}" && /None yet/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");

  // --- Chat timestamps (the browser's own clock says what the hour is)
  const stamps = () => P("[...document.querySelectorAll('#chat_100 .chat-time, #chat_90 .chat-time, #chat_5201 .chat-time')].map((n) => n.textContent).join()");
  const two = "((n) => String(n).padStart(2, '0'))";
  const at = (s) => P(`(() => { const d = new Date(${s}000); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(${two}).join(':') })()`);
  const [t1, t2] = [await at(1797970155), await at(1797973999)];
  const untouched = await stamps();
  await store({ chatTimeFormat: "hms" });
  await P("mock.chat(1, 5201, 'Bob', 'hi', 1797973999); true");
  await sleep(300);
  check("Chat timestamps: untouched at first, then HH:MM:SS on old and new messages", untouched === "1:00" && (await stamps()) === `${t1},${t2}`, `${untouched} ${await stamps()}`);
  await store({ chatTimeFormat: "hm" });
  await sleep(300);
  check("…HH:MM", (await stamps()) === `${t1.slice(0, 5)},${t2.slice(0, 5)}`, await stamps());
  await store({ chatTimeFormat: "ms" });
  await sleep(300);
  check("…and back to Bitvest's MM:SS", (await stamps()) === `${t1.slice(3)},${t2.slice(3)}`, await stamps());

  // --- Word alerts
  await store({ chatWordsOn: true, chatWords: ["trivia", "c++"], chatWatchOn: true, chatWatch: ["Kody"] });
  await clearNotes();
  await P("mock.chat(1, 5101, 'GameBot', 'TRIVIA time!'); mock.chat(1, 5102, 'Bob', 'nontrivial trivially'); mock.chat(2, 5103, 'Bob', 'hey @tester, hi'); mock.chat(1, 5104, 'Tester', 'trivia?'); mock.chat(1, 5105, 'Bob', 'I like C++.'); mock.chat(1, 5106, 'Kody', 'trivia!'); true");
  await sleep(700);
  a = await alerts();
  check("Word alerts: your word in any case, and your name", a.some((x) => /^"trivia" in General: GameBot: TRIVIA time!/.test(x)) && a.some((x) => /^Bob mentioned you in Family: hey @tester, hi/.test(x)) && a.some((x) => /^"c\+\+" in General/.test(x)), a.join(" / "));
  check("…not inside other words, not your own messages, and one alert a message", a.length === 4 && a.filter((x) => /Kody/.test(x)).length === 1, a.join(" / "));
  await store({ chatWordsName: false, tipAlerts: true });
  await clearNotes();
  await P("mock.chat(1, 5107, 'Bob', 'tester!'); true");
  await sleep(300);
  check("…your name only if you want", (await alerts()).length === 0, (await alerts()).join());
  await store({ chatWordsOn: false, chatWatchOn: false, tipAlerts: false });

  // --- Toolbar dashboard
  await P(`mock.setQuestTimer('20:00'); mock.setQuestList([["Winning bets on Dice", "12 / 42", "incomplete"], ["Doubles in Blackjack", "19 / 19", "complete"]]); true`);
  await until(async () => (await ev(ss, "chrome.storage.session.get('dash').then(r => r.dash?.quests?.length ?? 0)")) === 2);
  const id = await ev(ss, "chrome.runtime.id");
  check("the toolbar button opens the dashboard", (await ev(ss, "chrome.action.getPopup({})")).endsWith("/src/popup.html"));
  const { result: made } = await send("Target.createTarget", { url: `chrome-extension://${id}/src/popup.html`, background: true });
  const pop = await attach({ targetId: made.targetId });
  const D = (e) => ev(pop, e);
  await until(async () => (await D("/Quests/.test(document.body.innerText)")) === true); // an error while it loads is not a yes
  t = (await D("document.body.innerText")).replace(/\s+/g, " ");
  check("it shows quests and time left", /Quests 1 of 2 Winning bets on Dice 12 \/ 42 Doubles in Blackjack ✓ (20 h 0 min|19 h 59 min) left to finish\. Betting still to do: under a minute/.test(t) && /8,786 TOK each, with a \+200% chain bonus/.test(t), t);
  check("…faucet, PMs and the session", /Faucet 45 Seconds \(62%\) Unread PMs 0/.test(t) && /Session Stopped TOK \(3 bets\) −180/.test(t), t);
  check("no update, no notice in it", !/Update available/.test(t), t);
  await store({ updateInfo: { latest: "99.0.0", checkedAt: Date.now() } });
  await until(async () => (await D("/Update available/.test(document.body.innerText)")) === true);
  t = (await D("document.body.innerText")).replace(/\s+/g, " ");
  check("an update shows a notice with links", /Update available: 99\.0\.0 You have [\d.]+\. Download · What's new/.test(t) && (await D("document.querySelector('.update a').href")) === "https://github.com/CttCJim/bitvest-plus/archive/refs/heads/main.zip", t);
  if (process.env.SHOTS) {
    const s = await send("Page.captureScreenshot", { format: "png" }, pop);
    require("fs").writeFileSync(`${process.env.SHOTS}/popup.png`, Buffer.from(s.result.data, "base64"));
  }
  await store({ updateCheck: false });
  await until(async () => (await D("/Update available/.test(document.body.innerText)")) === false);
  check("…not with Check for updates off", (await D("/Update available/.test(document.body.innerText)")) === false);
  await store({ updateCheck: true, updateInfo: null });
  await store({ dashboard: false });
  await until(async () => (await D("/dashboard is off/.test(document.body.innerText)")) === true); // an error while it loads is not a yes
  check("switched off, it keeps nothing and says so", (await ev(ss, "chrome.storage.session.get('dash').then(r => r.dash ?? null)")) === null && (await D("/dashboard is off/.test(document.body.innerText)")));
  await send("Target.closeTarget", { targetId: made.targetId });

  // --- Recap card
  await store({ questLedger: { sets: [2, 1].map((n) => ({ user: "tester", start: Date.now() - n * day, reward: 6000, chain: 100, quests: [1, 2, 3, 4, 5].map((q) => ({ name: `Q${q}`, goal: `${n}`, done: true, paid: 6000 })), bets: { tok: { bets: 9, wagered: 1e-5, profit: -1e-5 } } })) } });
  await open("Recap card");
  await sleep(400);
  const card = () => P("(() => { const c = document.querySelector('.bvplus-recap-card'); return c.hidden ? null : c.getAttribute('aria-label') })()");
  check("Recap card: the session", (await card()) === "Session recap: −180 TOK, Bets 3, Time 1 minute, Most played Dice", await card());
  const plain = await P("document.querySelector('.bvplus-recap-card').toDataURL()");
  await P("document.querySelector('.bvplus-recap-name').click(), true");
  await sleep(300);
  check("…your username only if you tick it", plain !== (await P("document.querySelector('.bvplus-recap-card').toDataURL()")));
  await P("(() => { const s = document.querySelector('.bvplus-recap-kind'); s.value = '7'; s.dispatchEvent(new Event('change')); return true })()");
  await sleep(300);
  check("…and your week of quests", (await card()) === "Daily quests, last 7 days: +58,000 TOK, Quests done 10, Full sets 2 of 2, Sets in a row 2, Chain bonus +100%, Rewards 60,000 TOK", await card());
  if (process.env.SHOTS) require("fs").writeFileSync(`${process.env.SHOTS}/recap.png`, Buffer.from((await P("document.querySelector('.bvplus-recap-card').toDataURL()")).split(",")[1], "base64"));
  await modalBtn(".bvplus-modal-ok");
  }
};
