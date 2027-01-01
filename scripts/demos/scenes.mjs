// What each demo on the website does, by its card's `id` in docs/features.json.
// `d` is the kit in record.mjs; `demo.…` in P() is the page side, stage.mjs.
// Names, numbers and messages are made up.
//   settings  saved before the page loads        setup  before filming starts
//   first     the caption it opens on            play   the demo itself
//   hold      how long the end stays (ms)

const QUESTS = [
  { game: "Dice", text: "Win 30 bets", name: "Winning bets on Dice", now: 0, goal: 30 },
  { game: "Slots", text: "Hit 20x or higher 12 times", name: "Hit 20x or higher on Slots", now: 0, goal: 12 },
  { game: "Mines", text: "Play 40 rounds on a 4x4 board", name: "Mines rounds on a 4x4 board", now: 0, goal: 40 },
  { game: "General", text: "Play 900 games", name: "Games played", now: 0, goal: 900 },
];
const quests = (list = QUESTS) => `demo.quests(${JSON.stringify(list)})`;
const done = QUESTS.map((q) => ({ ...q, now: q.goal }));
const DAY = 24 * 3600e3;
const tok = (n) => n / 1e8;

// A few days of quests for the ledger and the recap card.
const ledger = () => ({
  questLedger: {
    sets: [10, 9, 8, 5, 4, 3, 2, 1].map((n, i) => {
      const chain = i * 20;
      const reward = 3000 + 30 * chain;
      return {
        user: "tester", start: Date.now() - n * DAY, reward, chain,
        quests: QUESTS.concat({ name: "Winning bets on Keno", goal: 25 }).map((q, k) => ({ name: q.name, goal: String(q.goal), done: !(n === 4 && k === 3), paid: n === 4 && k === 3 ? undefined : reward })),
        bets: { tok: { bets: 900 + 37 * n, wagered: tok(2400 + 90 * n), profit: -tok(160 + 41 * n) } },
      };
    }),
  },
});
const CHAT = [["PixelPete", "morning all"], ["CoinCat", "anyone playing Plinko today?"], ["LuckyLeaf", "just hit 41x on Slots"], ["PixelPete", "nice one!"]];
const chatter = (room = 1) => CHAT.map(([who, text], i) => `demo.say(${JSON.stringify(who)}, ${JSON.stringify(text)}, { room: ${room}, at: Date.now() - ${(CHAT.length - i) * 47000}, fresh: false })`).join(";");
const friends = (list) => `friends = ${JSON.stringify(list)}; renderFriends()`;

let bets = 50000;
const bet = (game, coin, amount, payout) => `mock.bet(${JSON.stringify(game)}, ${JSON.stringify(coin)}, ${amount}, 0, ${payout}, ${++bets})`;

export const scenes = {
  "quest-auto-start": {
    first: "Turn on Quest Auto-Start",
    async setup(d) {
      await d.P(`${quests(done)}; mock.setQuestTimer("0:01"); mock.questTimerLate = true; demo.tab("bvplus"); demo.panel(["Quest Auto-Start"])`);
    },
    async play(d) {
      await d.sleep(600);
      await d.flip("Quest Auto-Start");
      await d.sleep(1400);
      await d.caption("It waits for Bitvest's own quest timer");
      await d.tab("faucet");
      await d.sleep(1500);
      await d.P(`(() => { const f = document.querySelector(".demo-quest-head form"); f.hidden = false; f.addEventListener("click", () => f.querySelector("button").classList.add("demo-pressed")) })()`);
      await d.P(`mock.setQuestTimer("0:00")`);
      await d.caption("The moment a new set is ready, it presses Start");
      await d.poster();
      await d.sleep(1300);
      await d.P(`document.querySelector(".demo-quest-head form").hidden = true; mock.setQuestTimer("24:00"); ${quests()}`);
      await d.caption("Your quests are running, and you did nothing");
    },
  },

  "quest-assist": {
    first: "Press Assist on a quest",
    async setup(d) {
      await d.P(`demo.tab("faucet"); mock.setQuestTimer("21:40"); ${quests()}`);
      await d.sleep(400);
    },
    async play(d) {
      await d.sleep(900);
      await d.click(".quest-1 .bvplus-assist");
      await d.caption("See the setup, the cost and the time first");
      await d.sleep(500);
      await d.poster();
      await d.sleep(2600);
      await d.click(".bvplus-modal-ok");
      await d.caption("It sets up Bitvest's Auto-Bet and starts it");
      await d.until(() => d.P("autoStarts.length > 0"), "the Auto-Bet");
      await d.P(bet("dice", "tok", tok(1), 0));
      for (let n = 1; n <= 30; n++) {
        await d.P(`${bet("dice", "tok", tok(1), tok(1.002))}; demo.progress(1, ${n}, 30)`);
        await d.sleep(110);
      }
      await d.caption("It stops the moment the quest is done");
      await d.P("mock.autoReach()");
      await d.until(() => d.P("!!document.querySelector('.bvplus-summary')"), "the summary");
    },
    hold: 3000,
  },

  "quest-ledger": {
    first: "What's left today, and what it will cost",
    settings: ledger(),
    async setup(d) {
      await d.P(`demo.tab("faucet"); mock.setQuestTimer("18:20"); ${quests([{ ...QUESTS[0], now: 30 }, ...QUESTS.slice(1)])}`);
      await d.sleep(900);
    },
    async play(d) {
      await d.point(".bvplus-quest-info");
      await d.sleep(2300);
      await d.caption("Open the ledger for the full story");
      await d.click(".bvplus-ledger-open");
      await d.sleep(600);
      await d.poster();
      await d.sleep(1900);
      await d.caption("Open any day to see its quests");
      await d.click(".bvplus-ledger-sets .bvplus-cat-head", "+");
      await d.sleep(2000);
      await d.caption("Or look at everything so far");
      await d.choose(".bvplus-ledger-period", "all");
    },
  },

  "quest-chain-alarm": {
    first: "You have quests left and get busy chatting…",
    settings: { chainAlarm: true, questTabGlow: true },
    async setup(d) {
      await d.P(`demo.tab("chat"); ${chatter()}; ${quests([{ ...QUESTS[0], now: 30 }, { ...QUESTS[1], now: 12 }, ...QUESTS.slice(2)])}; mock.setQuestTimer("2:01")`);
      await d.sleep(600);
      await d.clearAlerts();
    },
    async play(d) {
      await d.sleep(1200);
      await d.P(`demo.say("CoinCat", "one more round and I'm off")`);
      await d.sleep(1300);
      await d.P(`mock.setQuestTimer("2:00")`);
      await d.alert(/chain/i);
      await d.caption("The alarm sounds and the Rewards tab glows red");
      await d.sleep(500);
      await d.poster();
      await d.sleep(2900);
      await d.caption("Plenty of time to finish and keep your bonus");
      await d.P("demo.clearToasts()");
      await d.tab("faucet");
    },
  },

  "session-tracker": {
    first: "Press Start before you play",
    settings: { panelOpen: { sessionOn: true } },
    async setup(d) {
      await d.P(`demo.tab("bvplus"); demo.panel(["Session tracker"])`);
      if (!(await d.P(`demo.setting("Session tracker").querySelector(".bvplus-switch").checked`))) await d.on("Session tracker");
      await d.P(`(() => { const w = demo.setting("Session tracker").closest(".bvplus-group"); if (!w.classList.contains("bvplus-open")) w.querySelector(".bvplus-caret").click() })()`);
      await d.sleep(300);
    },
    async play(d) {
      await d.sleep(600);
      await d.click(".section.bvplus .bvplus-session-buttons button", "Start");
      await d.caption("Every bet counts, per coin and per game");
      await d.sleep(500);
      const plays = [["dice", "btc", 0.0002, 0.000396], ["slot", "tok", tok(500), 0], ["keno", "ltc", 0.01, 0.031], ["dice", "btc", 0.0002, 0], ["bitdrop", "tok", tok(800), tok(2400)], ["dice", "btc", 0.0003, 0.000594]];
      for (const p of plays) {
        await d.P(bet(...p));
        await d.sleep(620);
      }
      await d.sleep(900);
      await d.P(`document.querySelectorAll(".section.bvplus .bvplus-session-coin").length || (() => { throw new Error("no coins") })()`);
      await d.caption("Open a coin to see its games");
      await d.click('.section.bvplus .bvplus-session-coin[data-coin="btc"] summary');
      await d.sleep(600);
      await d.poster();
      await d.sleep(1100);
      await d.caption("Pop it out and put it where you like");
      await d.click(".section.bvplus .bvplus-session-buttons button", "Pop out");
      await d.sleep(500);
      const r = await d.P(`(() => { const r = document.querySelector(".bvplus-session-pop").getBoundingClientRect(); return [r.x, r.y] })()`);
      await d.drag(".bvplus-session-pophead", undefined, 110 - r[0], 60 - r[1]);
      await d.P(bet("keno", "btc", 0.0004, 0.0016));
    },
  },

  "session-limits": {
    first: "Set a limit for your session",
    async setup(d) {
      await d.P(`demo.tab("bvplus"); demo.panel(["Session limits"])`);
      await d.on("Session limits");
      await d.P(`[...document.querySelectorAll(".section.bvplus .bvplus-session-buttons button")].find((b) => b.textContent === "Start").click();
        (() => { const b = document.createElement("div"); b.id = "autobox"; b.style.cssText = "display:block;position:absolute;left:16px;right:16px;bottom:14px;padding:13px 16px;border-radius:8px;background:#fff;box-shadow:0 1px 6px #14224a40;font-size:16px;z-index:3";
          b.innerHTML = '<b>Bitvest\\'s Auto-Bet</b> <span style="float:right;font-weight:700;color:#2e9d4f" class="st">Running</span><div style="margin-top:5px">Session so far: <b class="pl">0 TOK</b></div>';
          document.querySelector(".tab-container").append(b);
          new MutationObserver(() => { const on = document.getElementById("auto-start-button").disabled; b.querySelector(".st").textContent = on ? "Running" : "Stopped"; b.querySelector(".st").style.color = on ? "#2e9d4f" : "#cf3a2b" }).observe(document.getElementById("auto-start-button"), { attributes: true }) })();
        mock.autoRunMine(); document.getElementById("toasts").style.bottom = "158px"`);
      await d.sleep(700);
      await d.clearAlerts();
    },
    async play(d) {
      await d.sleep(500);
      await d.P(`demo.mark(demo.setting("Tokens lost").querySelector("input"))`);
      await d.type(".demo-target", "500");
      await d.P(`document.activeElement.blur()`);
      await d.caption("Then play as usual, on any game");
      let sum = 0;
      for (const n of [-90, 40, -120, -80, 60, -150, -70, -110]) {
        sum += n;
        await d.P(`${bet("dice", "tok", tok(150), tok(150 + n))}; document.querySelector("#autobox .pl").textContent = "${sum > 0 ? "+" : "−"}${Math.abs(sum)} TOK"`);
        await d.sleep(560);
      }
      await d.alert(/limit/i);
      await d.caption("At your limit: an alert, and the Auto-Bet stops");
      await d.sleep(500);
      await d.poster();
    },
    hold: 3000,
  },

  "row-builder": {
    first: "Say what you want the row to do",
    async setup(d) {
      await d.P(`demo.tab("bvplus"); demo.panel(["Row builder"])`);
    },
    async play(d) {
      await d.sleep(500);
      await d.rowButton("Row builder");
      await d.sleep(900);
      await d.caption("Here: hit 20x as often as possible on Slots");
      await d.type(".bvplus-rb-x", "20");
      await d.sleep(700);
      await d.scroll(".bvplus-modal-content", 400);
      await d.caption("You see its odds and payback");
      await d.sleep(400);
      await d.poster();
      await d.sleep(2000);
      await d.caption("One click puts it in Bitvest's purple row");
      await d.click(".bvplus-rb-use");
      await d.sleep(600);
      await d.scroll(".bvplus-modal-content", 900, 400);
    },
  },

  "recap-card": {
    first: "Make a picture of your session or quests",
    settings: ledger(),
    async setup(d) {
      await d.P(`[...document.querySelectorAll(".section.bvplus .bvplus-session-buttons button")].find((b) => b.textContent === "Start").click()`);
      await d.sleep(400);
      for (const p of [["dice", "tok", tok(900), tok(1780)], ["slot", "tok", tok(700), tok(2950)], ["keno", "tok", tok(500), 0], ["dice", "tok", tok(900), tok(1780)]]) await d.P(bet(...p));
      await d.sleep(1500);
      await d.P(`demo.tab("bvplus"); demo.panel(["Recap card"])`);
    },
    async play(d) {
      await d.sleep(500);
      await d.rowButton("Recap card");
      await d.sleep(2300);
      await d.caption("Your quests make a card, too");
      await d.choose(".bvplus-recap-kind", "7");
      await d.sleep(500);
      await d.poster();
      await d.sleep(1500);
      await d.caption("Your name stays off unless you add it");
      await d.click(".bvplus-recap-name");
      await d.sleep(1600);
      await d.caption("Then save it or copy it to share");
      await d.point(".bvplus-rb-buttons button", "Copy image");
    },
  },

  "tip-rain-alerts": {
    first: "Someone sends you a tip…",
    settings: { tipAlerts: true, tipAlertSound: "none" },
    async setup(d) {
      await d.P(`demo.tab("chat"); ${chatter()}`);
      await d.sleep(300);
      await d.clearAlerts();
    },
    async play(d) {
      await d.sleep(900);
      await d.P(`demo.pm("[TIP] CoinCat", '<span class="chat-coin-rich"><span>Tipped you </span><span>0.00020000 BTC</span><span>!</span></span>')`);
      await d.alert(/tipped/i);
      await d.caption("…and you know at once");
      await d.sleep(2300);
      await d.caption("Or your name comes up in the rain");
      await d.P(`demo.say("RainBot", '<b class="no-flag">☔🌧️ @PixelPete won 26,965, @Tester 9,991, @LuckyLeaf 6,326! ☔🌧️</b>')`);
      await d.alert(/rain/i);
      await d.sleep(500);
      await d.poster();
      await d.sleep(1200);
      await d.caption("With a sound, if you like");
    },
  },

  "values-on-hover": {
    first: "Point at any coin amount",
    settings: { fiatHover: true },
    async setup(d) {
      await d.P(`demo.tab("chat"); demo.say("PixelPete", "good luck everyone", { fresh: false, at: Date.now() - 200000 });
        demo.say("CoinCat", '<span class="chat-coin-rich"><a class="chat-internal-link v-bet" href="#result,dice,6835"><strong><span class="chat-internal-cyan">Dice #6,835,773</span></strong></a><span> | Paid </span><span class="chat-internal-ltc v-paid">0.50000000 LTC</span></span>', { fresh: false, at: Date.now() - 160000 });
        demo.say("RainBot", '<b class="no-flag"><span class="chat-coin-rich"><span>Last rain: </span><span class="chat-internal-doge v-rain">120.00000000 DOGE</span><span> to 10 users</span></span></b>', { fresh: false, at: Date.now() - 90000 });
        demo.say("LuckyLeaf", '<span class="chat-coin-rich"><span>I have </span><span class="chat-internal-tok v-tok">500,000</span><span class="chat-internal-tok v-tok"> tokens</span></span>', { fresh: false, at: Date.now() - 30000 });
        (() => { const b = document.createElement("div"); b.className = "demo-card"; b.style.cssText = "padding:16px 20px;font-size:19px"; b.innerHTML = '<span>Your balance</span><div class="currency-bitcoin" style="float:right;font-weight:700"><span class="balance v-bal">0.01250000</span> BTC</div>'; document.querySelector(".section.chat .demo-title").after(b) })()`);
      await d.P(`document.dispatchEvent(new CustomEvent("bvplus:convert-request"))`); // so TOK's value is there at once
    },
    async play(d) {
      await d.sleep(700);
      await d.point(".v-bal");
      await d.sleep(1700);
      await d.caption("It works on shared bets…");
      await d.point(".v-paid");
      await d.sleep(1700);
      await d.caption("…on rains and tips…");
      await d.point(".v-rain");
      await d.sleep(1700);
      await d.caption("…and on TOK, at your best convert");
      await d.point(".v-tok");
      await d.sleep(700);
      await d.poster();
    },
  },

  "convert-comparison": {
    first: "The best convert glows green, the worst is red",
    settings: { convertOn: true },
    async setup(d) {
      await d.P(`demo.show("account"); document.querySelector(".side-tabs [data-tab=chat]").classList.remove("active")`);
      await d.until(() => d.P("!!document.querySelector('.bvplus-convert-best')"), "the best convert");
      await d.sleep(300);
    },
    async play(d) {
      await d.point(".bvplus-convert-best");
      await d.sleep(2000);
      await d.caption("Compare all five, in your own currency");
      await d.click(".bvplus-compare-btn");
      await d.sleep(600);
      await d.poster();
      await d.sleep(1600);
      await d.caption("Try any amount without touching Bitvest's slider");
      await d.slide(".bvplus-compare-slider", 1000000);
      await d.sleep(900);
      await d.slide(".bvplus-compare-slider", 100000);
    },
  },

  "faucet-alerts": {
    first: "Your faucet is still counting down…",
    settings: { faucetAlerts: true, questTabGlow: false },
    async setup(d) {
      await d.P(`document.querySelector(".quest-section").classList.add("demo-hide"); document.querySelector(".faucet-section").classList.remove("demo-hide"); mock.setFaucet("5 Seconds", "<b>100%</b>"); demo.tab("faucet")`);
      await d.sleep(400);
      await d.clearAlerts();
    },
    async play(d) {
      await d.sleep(900);
      await d.P(`mock.setFaucet("4 Seconds")`);
      await d.tab("chat");
      await d.P(chatter());
      await d.caption("…so you go and chat");
      await d.sleep(1900);
      await d.P(`mock.setFaucet("Now")`);
      await d.alert(/faucet/i);
      await d.caption("An alert, and the Rewards tab glows green");
      await d.sleep(600);
      await d.poster();
      await d.sleep(2500);
      await d.P("demo.clearToasts()");
      await d.tab("faucet");
      await d.caption("Ready to claim");
    },
  },

  "friend-online-alerts": {
    first: "Click the eye next to a friend",
    settings: { friendAlerts: true },
    async setup(d) {
      await d.P(`${friends([["CoinCat", "offline"], ["LuckyLeaf", "active"], ["PixelPete", "offline"], ["StarDust", "offline"]])}; demo.tab("friends")`);
      await d.sleep(500);
      await d.clearAlerts();
    },
    async play(d) {
      await d.sleep(700);
      await d.P(`demo.mark([...document.querySelectorAll("#accepted_friends > div")].find((r) => r.textContent.includes("CoinCat")).querySelector(".bvplus-eye"))`);
      await d.click(".demo-target");
      await d.sleep(1300);
      await d.caption("Get on with your day…");
      await d.point(".section.friends .demo-title", undefined, [0.5, 7]);
      await d.sleep(1700);
      await d.P(friends([["CoinCat", "active"], ["LuckyLeaf", "active"], ["PixelPete", "offline"], ["StarDust", "offline"]]));
      await d.alert(/CoinCat/);
      await d.caption("…and know the moment they log in");
      await d.sleep(600);
      await d.poster();
    },
    hold: 2800,
  },

  "chat-watch": {
    first: "Edit your watch list",
    settings: { chatWatchOn: true, chatWatch: ["LuckyLeaf"] },
    async setup(d) {
      await d.P(`${chatter()}; demo.tab("bvplus"); demo.panel(["Chat watch"])`);
      await d.sleep(300);
      await d.clearAlerts();
    },
    async play(d) {
      await d.sleep(500);
      await d.rowButton("Chat watch");
      await d.sleep(400);
      await d.caption("Add anyone you don't want to miss");
      await d.type(".bvplus-name-input", "CoinCat");
      await d.click(".bvplus-name-add");
      await d.sleep(800);
      await d.click(".bvplus-modal-ok");
      await d.tab("friends");
      await d.sleep(700);
      await d.P(`demo.say("CoinCat", "anyone up for a race on Plinko?")`);
      await d.alert(/CoinCat/);
      await d.caption("When they talk, you get a ping");
      await d.sleep(600);
      await d.poster();
      await d.sleep(1700);
      await d.P("demo.clearToasts()");
      await d.tab("chat");
    },
  },

  "player-notes": {
    first: "Right-click a name in chat",
    async setup(d) {
      await d.P(`demo.tab("chat"); ${chatter()}`);
    },
    async play(d) {
      await d.sleep(500);
      await d.point('.chat-1 b[data-name="CoinCat"]');
      await d.sleep(250);
      await d.P(`demo.menuAt("CoinCat")`);
      await d.sleep(800);
      await d.click(".bvplus-cm-note");
      await d.P(`document.querySelector(".bvplus-note-text").spellcheck = false`);
      await d.caption("Write a note and pick a colour");
      await d.type(".bvplus-note-text", "Great at Plinko, ask for tips");
      await d.click('.bvplus-swatch[data-color="#2f9e44"]');
      await d.sleep(400);
      await d.poster();
      await d.sleep(600);
      await d.click(".bvplus-modal-ok");
      await d.caption("Only you see it: point at the name to read it");
      await d.P(`demo.say("CoinCat", "gg everyone")`);
      await d.sleep(900);
      await d.P(`(() => { const b = [...document.querySelectorAll('.chat-1 b[data-name="CoinCat"]')].at(-1); const r = b.getBoundingClientRect(); window.__tip = [r.x, r.bottom, hintOf(b)] })()`);
      await d.point('.chat-1 b[data-name="CoinCat"]');
      await d.P(`(() => { const [x, y, text] = __tip; if (!text) throw new Error("no note on the name"); document.querySelectorAll("body > .tooltip").forEach((n) => n.remove()); const t = document.createElement("div"); t.id = "toasts2"; t.textContent = text; t.style.cssText = "position:fixed!important;left:" + x + "px!important;top:" + (y + 8) + "px!important;z-index:10000;padding:8px 13px;border-radius:5px;background:#000d;color:#fff;font:15px 'Open Sans',Arial,sans-serif"; document.getElementById("stage").append(t) })()`);
    },
    hold: 2800,
  },

  "word-alerts": {
    first: "Pick the words you care about",
    settings: { chatWordsOn: true, chatWords: ["rain"] },
    async setup(d) {
      await d.P(`${chatter()}; demo.tab("bvplus"); demo.panel(["Word alerts"])`);
      await d.sleep(300);
      await d.clearAlerts();
    },
    async play(d) {
      await d.sleep(400);
      await d.rowButton("Word alerts");
      await d.sleep(400);
      await d.type(".bvplus-name-input", "trivia");
      await d.click(".bvplus-name-add");
      await d.sleep(800);
      await d.click(".bvplus-modal-ok");
      await d.tab("friends");
      await d.sleep(700);
      await d.P(`demo.say("GameBot", "Trivia starts in one minute!")`);
      await d.alert(/trivia/i);
      await d.caption("When chat says one, you get a ping");
      await d.sleep(600);
      await d.poster();
      await d.sleep(2200);
      await d.P(`demo.say("PixelPete", "hey @Tester, are you in?")`);
      await d.alert(/mentioned/i);
      await d.caption("Your own name counts, too");
    },
  },

  "chat-timestamps": {
    first: "Bitvest shows only minutes and seconds",
    async setup(d) {
      await d.P(`document.body.classList.add("chat-times-on"); demo.tab("chat"); ${[["PixelPete", "morning all", 9 * 3600], ["CoinCat", "anyone playing Plinko today?", 3 * 3600 + 400], ["LuckyLeaf", "just hit 41x on Slots", 3900], ["PixelPete", "nice one!", 250]].map(([w, t, ago]) => `demo.say(${JSON.stringify(w)}, ${JSON.stringify(t)}, { at: new Date(new Date().setHours(20, 14, 37)).getTime() - ${ago * 1000}, fresh: false })`).join(";")}`);
      await d.P(`demo.panel(["Chat timestamps"])`);
    },
    async play(d) {
      await d.point(".chat-1 .chat-time", undefined, [0.5, 2.2]);
      await d.sleep(1900);
      await d.caption("Choose how you'd like it");
      await d.tab("bvplus");
      await d.sleep(400);
      await d.P(`demo.mark(demo.setting("Chat timestamps").querySelector("select"))`);
      await d.choose(".demo-target", "hms");
      await d.sleep(700);
      await d.caption("Now you can tell this morning from just now");
      await d.tab("chat");
      await d.sleep(700);
      await d.poster();
    },
    hold: 2600,
  },

  "pm-alerts": {
    first: "You're in another tab when a PM arrives…",
    settings: { pmOn: true, pmAlerts: true, pmFlashTab: true, pmFlashTaskbar: false, pmBadge: true },
    async setup(d) {
      await d.P(`demo.inBrowser("othertab"); document.getElementById("taskbar").style.display = "flex"; document.getElementById("toasts").style.bottom = "122px"`);
      await d.unfocus();
      await d.clearAlerts();
    },
    async play(d) {
      await d.sleep(1300);
      await d.P(`demo.pm("CoinCat", "are you there? I found a great row")`);
      await d.alert(/PM from/);
      await d.P(`window.__task = setInterval(() => document.getElementById("task").classList.toggle("flash"), 500)`);
      const badge = async () => d.P(`document.querySelector("#browser .badge").textContent = ${JSON.stringify(await d.ev("chrome.tabs.query({}).then((t) => Promise.all(t.map((x) => chrome.action.getBadgeText({ tabId: x.id })))).then((b) => b.find(Boolean) || '')"))}`);
      await d.sleep(300);
      await badge();
      await d.caption("The tab, its icon and the taskbar all flash");
      await d.sleep(500);
      await d.poster();
      await d.sleep(2600);
      await d.P(`demo.pm("LuckyLeaf", "me too!")`);
      await d.alert(/LuckyLeaf/);
      await d.sleep(900);
      await badge();
      await d.caption("The toolbar button counts what you haven't read");
      await d.point("#browser .plus", undefined, [0.3, 1.5]);
    },
    hold: 2600,
  },

  "bet-feed-tab": {
    first: "Pick a tab in the bet feed",
    async setup(d) {
      await d.feed();
    },
    async play(d) {
      await d.sleep(600);
      await d.click(".bv-feed-tabs .filter", "My Bets");
      await d.sleep(1300);
      await d.caption("Close Bitvest or reload it…");
      await d.P(`document.querySelector("#browser .bar span:nth-child(3)").id = "reload"`);
      await d.click("#reload");
      await d.P(`document.querySelector(".live-results-container").style.visibility = "hidden"`);
      await d.sleep(600);
      await d.cut();
      await d.load();
      await d.feed();
      await d.until(() => d.P(`document.querySelector(".bv-feed-tabs .filter.active").dataset.filter === "self"`), "My Bets to come back");
      await d.caption("…and it opens on My Bets again");
      await d.film();
      await d.sleep(700);
      await d.poster();
    },
  },

  "toolbar-dashboard": {
    first: "Click the Bitvest Plus button in your browser",
    async setup(d) {
      await d.P(`mock.setQuestTimer("18:20"); mock.setFaucet("12 Minutes"); ${quests([{ ...QUESTS[0], now: 30 }, { ...QUESTS[1], now: 5 }, ...QUESTS.slice(2)])}; [...document.querySelectorAll(".section.bvplus .bvplus-session-buttons button")].find((b) => b.textContent === "Start").click()`);
      await d.sleep(400);
      await d.P(`${bet("dice", "btc", 0.0002, 0.000396)}; ${bet("slot", "tok", tok(500), tok(1900))}`);
      await d.sleep(1800);
      await d.until(() => d.ev("chrome.storage.session.get('dash').then((r) => r.dash?.quests?.length > 3)"), "the dashboard's news", 15000);
      d.shot = await d.pageShot("src/popup.html", 320, "/Session/.test(document.body.innerText) && /Dice/.test(document.body.innerText)");
      await d.P(`demo.inBrowser("othertab")`);
    },
    async play(d) {
      await d.sleep(1000);
      await d.click("#browser .plus");
      await d.P(`(() => { const i = new Image(); i.id = "popupshot"; i.src = ${JSON.stringify(d.shot.src)}; i.width = ${d.shot.width}; document.getElementById("stage").append(i) })()`);
      await d.caption("Quests, faucet, PMs and session at a glance");
      await d.sleep(700);
      await d.poster();
      await d.sleep(1900);
      await d.point("#popupshot", undefined, [0.5, 0.3]);
      await d.sleep(900);
      await d.point("#popupshot", undefined, [0.5, 0.8]);
      await d.caption("All without finding the Bitvest tab");
    },
  },

  "every-switch": {
    first: "Everything lives in the Plus tab",
    async setup(d) {
      await d.P(`demo.tab("chat"); ${chatter()}; demo.panel()`);
    },
    async play(d) {
      await d.sleep(500);
      await d.tab("bvplus");
      await d.sleep(900);
      await d.caption("Each feature has its own switch");
      await d.flip("Quest Auto-Start");
      await d.sleep(500);
      await d.flip("Quest assist");
      await d.sleep(600);
      await d.poster();
      await d.sleep(400);
      await d.click(".section.bvplus .bvplus-cat.bvplus-open .bvplus-cat-head");
      await d.caption("Open a group to see the rest");
      await d.click(".section.bvplus .bvplus-cat-head", "Friends & chat");
      await d.sleep(700);
      await d.flip("Chat watch");
      await d.sleep(500);
      await d.caption("Keep what you like, switch off the rest");
      await d.scroll(".section.bvplus", 420, 900);
    },
  },
};
