<p align="center">
  <a href="https://cttcjim.github.io/bitvest-plus/">
    <img src="docs/banner.svg" alt="Bitvest Plus: extra player features for bitvest.io" width="100%">
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/manifest-json/v/CttCJim/bitvest-plus?style=flat-square&label=version&color=ffc425" alt="Current version">
  <img src="https://img.shields.io/badge/Chrome%20%C2%B7%20Edge-supported-5476d6?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome and Edge supported">
  <img src="https://img.shields.io/badge/Firefox%20140%2B-supported-5476d6?style=flat-square&logo=firefoxbrowser&logoColor=white" alt="Firefox 140+ supported">
  <img src="https://img.shields.io/badge/Manifest-V3-3a5ea6?style=flat-square" alt="Manifest V3">
  <a href="https://www.patreon.com/CttCJim"><img src="https://img.shields.io/badge/Patreon-support-ff424d?style=flat-square&logo=patreon&logoColor=white" alt="Support on Patreon"></a>
</p>

<p align="center">
  <a href="https://cttcjim.github.io/bitvest-plus/"><b>Website</b></a> ·
  <a href="https://cttcjim.github.io/bitvest-plus/#install"><b>Install</b></a> ·
  <a href="https://www.patreon.com/CttCJim"><b>Support on Patreon</b></a>
</p>

---

# Bitvest Plus

Browser extension (Chrome and Firefox, Manifest V3) that adds player features to
[bitvest.io](https://bitvest.io). It adds a **Plus** tab to the site's side menu,
just above Help, with website, GitHub and Patreon links in its title bar.

> Bitvest Plus is an unofficial, fan-made extension. It is not made by, endorsed
> by or affiliated with Bitvest.

## Support development

Bitvest Plus is free and built in spare time. If it's useful to you, you can
**[support it on Patreon](https://www.patreon.com/CttCJim)**, send crypto to
the author's wallet, or tip on Bitvest itself with the **₿** button in the Plus
panel's title bar.

| Coin | Address |
|---|---|
| Bitcoin (BTC) | `bc1qvpps6u463zgkfhsvj8022q8kk2sn9gr7j7p3f2` |
| Litecoin (LTC) | `ltc1qt3y5mced8ltr7686ngtf4lyge3cuxp445rwj9y` |

## Features

Every feature, and every change Bitvest Plus makes to Bitvest's own pages, has
its own switch in the Plus panel, so anything that clashes with a Bitvest update
can be turned off on its own. If an element a feature relies on is missing, the
feature stays out of the way instead of erroring.

<!-- features:start (generated from docs/features.json) -->
**Quests & faucet**
- **Quest Auto-Start**: starts your daily quests as soon as Bitvest allows it.
  It reads the exact time left from the updates the site already gets (no
  requests of its own) and clicks only the site's own Start button. It also
  checks every 30 seconds, so quests already waiting when the page opens get
  started. Every open tab may click Start (a duplicate start does no harm, a
  missed one can cost your chain), a failed start is tried again after a minute,
  then every 5 minutes, and a status line shows progress and Bitvest's answer.
- **Quest assist**: an Assist button on daily quests with a known low-risk way
  to finish them. It explains what it will set, and on Start fills in Bitvest's
  own Auto-Bet (in TOK by default, or BTC; never another coin) and starts it,
  sized to what's left of the quest. It stops that Auto-Bet the moment the quest
  turns complete, an Abort button next to a running quest stops it sooner (in
  Run all, it then asks whether to go on with the next quest), and it never
  touches an Auto-Bet you started. It covers Dice, Slots, Plinko, Bit Spin,
  Keno, Roulette, Mines and Blackjack quests (on Roulette it clears the board
  and places the chips itself, and on Mines it sets the board size and mine
  count and marks the tiles), and lets you pick where a quest trades speed for
  cost (Keno winning bets: fastest or cheapest), and for quests to bet or win an
  amount (on Dice, Keno, Mines or Blackjack, or Tokens bet, Tokens won, Satoshis
  bet and Satoshis won) it lets you pick the bet size, showing what the run will
  likely cost and making the last bet just what is left (Keno swings far more,
  so it recommends a much smaller bet there). Satoshis bet and Satoshis won
  always bet BTC, and Tokens bet and Tokens won always bet TOK. Before anything
  bets real BTC, one more popup names the quests and bet sizes and asks you to
  confirm. Run all does every assistable quest in a row, in the order that
  leaves the least to do: amounts to win or bet first (their bets count for many
  of the others), then stricter goals before easier ones, Dice's "98 or higher"
  and "2 or lower" rolls after the other Dice quests (whose bets may roll them),
  and Games played last of all (every quest's bets count for it), with tick
  boxes, reading each one's progress again before its turn. When a quest or Run
  all finishes or is stopped, a summary shows what became of each quest, the
  time it took, the profit or loss and the quest rewards. While it bets, a
  running profit and loss total shows under the quest list (for the whole set in
  Run all, with TOK and BTC apart). Its time estimates assume Instant speed and
  tune themselves: it watches how quickly Bitvest answers you and how many bets
  a second your own Auto-Bets make (kept on your computer, never sent). A Tip
  button says why when your settings keep it from running a quest, and the Quest
  guide works out any quest you type in, yours, a friend's or a made-up one:
  pick the quest type, enter its goal and what's done so far, and it compares
  the ways to finish it by time, average cost and bad luck, recommends one, and
  lists the steps, with a button to copy them as text for a friend.
- **Custom rows**: (set purple rows, under Quest assist) some quests go much
  faster with a purple row built for them (Slots 50x, Plinko 20x and 50x, Bit
  Spin 7.77x). Quest assist can set your purple row for the run and put yours
  back afterwards, or stick to Bitvest's default rows.
- **Quest ledger**: (on) a record of every quest set, kept on your computer:
  rewards, chain bonus, sets in a row, and what Quest assist's bets made or
  lost, with totals for 7 days, 30 days or everything. Under today's quests it
  also shows how much betting time is left (with Bitvest's speed on Instant),
  the likely cost (and the cost with bad luck), and what your quest chain is
  worth. Times get accurate once it has timed your own runs.
- **Quest chain alarm**: warns before you lose your quest chain bonus: quests
  still unfinished as Bitvest's Remaining time runs low, or the next set not
  started as its Break time runs low. The alert shows even while Bitvest is in
  focus, comes again at 30 and 10 minutes, and the Rewards tab glows red until
  it's resolved. On by default, with these options under it.
- **Warn when under**: how long before the deadline the first warning comes: 1,
  2 (default), 4 or 8 hours.
- **Earlier for long quests**: (on, under Quest chain alarm) if your unfinished
  quests need more betting time than that, the first warning comes sooner, going
  by Quest assist's estimate, which assumes Bitvest's speed is on Instant.
- **Alarm sound**: a sound with each chain alarm (Bell by default), played in
  one Bitvest tab, with a play button to hear it.
- **Highlight quests to do**: the Rewards tab's drop icon glows gold while you
  have quests left to finish, or a new set ready to start. It has its own
  switch, on by default, apart from the faucet's green glow: when both apply,
  the icon alternates green and gold, and the Quest chain alarm's red beats
  both.
- **Faucet alerts**: one switch for knowing when your faucet can be claimed,
  with these options under it. It watches Bitvest's own Next Faucet countdown,
  Faucet Size and TOK balance, so it sends no requests.
- **Faucet ready alert**: (on, under Faucet alerts) a desktop alert when your
  faucet can be claimed.
- **Faucet full-size alert**: (off, under Faucet alerts) a desktop alert when
  your faucet is back to 100% size.
- **Highlight Rewards tab**: (on, under Faucet alerts) the Rewards tab's drop
  icon glows green while your faucet can be claimed.
- **Alert sound**: (under Faucet alerts) No sound, Chime, Bell or Coin, played
  with faucet alerts in one Bitvest tab. The play button previews it. Browsers
  only let a page play sound after you've clicked on it once.
- **Not while over 200 TOK**: (on, under Faucet alerts) Bitvest won't let you
  claim the faucet with more than 200 TOK, so there are no faucet alerts or glow
  until you're back to 200 or less.

**Bets & money**
- **Session tracker**: counts your bets from Start to Stop, across tabs and page
  reloads, until you press Reset: bets, amount wagered and profit/loss for each
  coin, with a breakdown by game, TOK kept separate from real coins, and one
  combined profit/loss in BTC, ETH, LTC, BCH, DOGE or your currency (prices from
  your Price source). It reads your bets from Bitvest's own bet feed. Pop out
  shows it in a small window over the page that you can move and resize; Window
  opens it in its own small browser window
- **Session limits**: (off) a loss or time limit for a whole tracked session,
  over every game. When you reach one you get an alert, even while Bitvest is in
  focus, once per session. It needs the Session tracker running. With these
  options under it.
- **Tokens lost**: how many TOK down counts as the limit; empty is off.
- **Coins lost**: the same for all real coins together, in your currency at
  today's prices.
- **Minutes played**: a time limit, counted while the Session tracker runs.
- **Stop the Auto-Bet**: (on, under Session limits) also presses Bitvest's own
  Stop when you reach a limit.
- **Recap card**: makes a picture of your session, or of your quests over the
  last 7 or 30 days, to save or copy and share. Your username is left off unless
  you tick it, and nothing is uploaded.
- **Row builder**: pick a goal, such as hitting 50x as often as possible,
  winning a little often, or one prize as high as it goes, and it works out a
  purple row for Slots, Plinko or Bit Spin within Bitvest's limits, with its
  odds and payback. It can put the row in Bitvest's prize boxes, and put your
  old one back. It never bets, and no row beats the house edge.
- **Values on hover** (on): point at a coin amount to see what it's worth in
  your currency: your wallet, investments and stats, profile and bet popups, the
  bet feed, and in chat rains, tips, shared bets (on the link too) and amounts
  people type. TOK has no market price, so it's valued at Bitvest's best convert
  rate for that many TOK. It uses the Currency and Price source below, and asks
  for prices only when you point at an amount.
- **Convert Comparison** (off): on the Account tab, the token convert worth the
  most at the current amount gets a green glow and the one worth the least a red
  outline (Bitvest's own tier colours stay), with the value in your currency on
  hover. A **Compare converts** row under Exchange opens a popup with all five
  converts and its own slider, so you can compare at any amount without moving
  Bitvest's. It only reads the amounts Bitvest has already worked out; it never
  presses a convert button. Prices are fetched by the extension at most once a
  minute.
- **Highlight best convert** (on) and **Compare button on Account tab** (on).
- **Currency**: 32 currencies, including Malaysian ringgit and Nigerian naira,
  or BTC/ETH. Currencies the chosen source doesn't offer (Kraken has only USD,
  EUR, GBP and AUD for all five coins) are greyed out with "(not available from
  …)", and a warning shows if your saved currency isn't offered by the source
  you pick.
- **Price source**: CoinGecko (default), Coinbase or Kraken. These need no API
  key. Only the coin prices are requested; nothing about you or your account is
  sent.
- **Remember bet feed tab** (on): the bet feed in the footer opens on the tab
  you last picked (All Bets, My Bets, High Rollers…). The choice is kept in the
  extension's own storage, not a Bitvest cookie, so it isn't sent to Bitvest.

**Friends & chat**
- **PM notifications**: (on) the switch for the four PM options below, which sit
  under it; turn it off to stop them all at once.
- **PM alerts**: a desktop alert for a PM while the Bitvest tab isn't in focus.
- **Flash tab on new PMs**: the tab title alternates with "(N) PM from X" and
  the favicon shows a red unread-count badge until you come back.
- **Flash taskbar on new PMs**: flashes the browser's taskbar button.
- **PM count on toolbar button**: the unread count on the Bitvest Plus button.
- **Tip & rain alerts**: know when someone tips you or it rains on you, read
  from the tip and RainBot messages Bitvest already shows (no requests of its
  own). While it's on, PM alerts leave those messages to it. With these options
  under it.
- **Tips to you**: an alert when a tip arrives, e.g. "Kody tipped you 0.0002
  BTC".
- **Rain to you**: an alert when someone rains on you, or RainBot's rain in chat
  names you, with your amount. Rainbow rains, which come as several messages,
  count as one.
- **Every rain in chat**: also alert for rains in chat that don't show your
  name: regular, rainbow and coin rains (off by default). Long lists get cut
  short in chat, so the alert says you may still have won.
- **Tip alert sound**: a sound for tips and rains (Coin by default), played in
  one Bitvest tab, even while Bitvest is in focus, with a play button. Browsers
  only let a page play sound after you've clicked on it once.
- **Friend online alerts**: a desktop alert when a friend you're watching comes
  online. Pick friends with the eye beside their PM icon in Friends, or with
  Watch / Unwatch in the chat right-click menu.
- **Eye icons in Friends list** (on) and **Right-click menu item** (on).
- **Chat watch**: a desktop alert when someone on your watch list chats in a
  public room. Edit the list in a Bitvest-style popup, or right-click a name in
  chat.
- **Player notes**: (on) your own note and name colour for anyone: right-click a
  name in chat and pick Note. Use one of the ready-made colours or pick any
  other. The colour shows on their name in chat, and the note when you point at
  it. Only you see them.
- **Word alerts**: (off) a desktop alert when a public chat message has one of
  your words in it, such as "trivia". Whole words only, in capitals or not.
- **Your username**: (on, under Word alerts) also when someone says your name in
  chat.
- **Chat timestamps**: how the time before each chat message looks: MM:SS
  (Bitvest's own, the default), HH:MM:SS or HH:MM, in your computer's time zone.
  Shown when Bitvest's own Chat Times setting is on Always.

**Alerts**
- **Alert even when Bitvest is in focus** (off).
- **Silent alerts** (off): no Windows sound with alerts in Chrome and Edge.
  Firefox can't silence a single alert, so there the switch is greyed out with a
  note on muting Firefox in Windows' notification settings.

**General**
- **Toolbar dashboard**: (on) the Bitvest Plus button in your browser's toolbar
  opens a small dashboard: quest progress and time left, faucet, unread PMs and
  your session's profit or loss, with a button to your Bitvest tab. It shows
  what your open Bitvest tab last showed and sends no requests.
- **Bitvest Plus tab icon** (on): the Bitvest Plus icon as the page's favicon.
- **Check for updates** (on): Bitvest Plus isn't in an extension store, so it
  checks GitHub for a newer version every 6 hours (reading the public
  manifest.json; nothing about you is sent). A newer version puts a red dot on
  the Plus tab and on the toolbar button, and a notice with Download and What's
  new links at the top of the panel and the toolbar dashboard. **Check now**
  checks straight away. Firefox updates its signed version by itself, so this
  switch isn't shown there
<!-- features:end -->

Alerts go through a background script that drops duplicates, so several open
Bitvest tabs give one alert per event, and clicking an alert brings that tab forward.
Settings live in extension storage and stay in step across open bitvest tabs.

On desktop the side menu is sized for 13 tabs, so the extension shares its
height between 14 to keep Help visible (see `src/content.css`).

## Layout

```
manifest.json        Extension manifest (shared by Chrome and Firefox)
src/background.js    Desktop alerts, duplicate filter, taskbar flash, toolbar badge, coin prices, update check
src/core.js          Shared settings, alerts, popup and UI helpers (BVPlus); loaded first
src/favicon.js       Favicon swap and unread-count badge
src/quests.js        Quest Auto-Start
src/questtimes.js    How long your quests have left, for every quest feature
src/rows.js          Payback maths of prize rows; reads and sets the purple ones
src/ledger.js        Quest ledger, and the lines under today's quests
src/rowbuilder.js    Row builder popup
src/recap.js         Recap card
src/faucet.js        Faucet alerts and the Rewards tab glow
src/feedtab.js       Remember the bet feed tab
src/convert.js       Convert Comparison (highlight, Compare row and popup)
src/fiathover.js     Values on hover
src/page-bridge.js   Runs in the page itself: reads convert amounts, runs /tip and /pm, sees confirmed tips, passes on the quest times
src/friends.js       Friend online alerts and the Friends-list eyes
src/chatwatch.js     Chat watch and its watch-list popup
src/chatwords.js     Word alerts
src/playernotes.js   Player notes and name colours in chat
src/pms.js           PM alerts, tab/taskbar flashing, toolbar count
src/contextmenu.js   Watch / Unwatch in the chat right-click menu
src/tip.js           Tip button and thank-you PM
src/updates.js       Update check notice
src/dash.js          Tells the toolbar dashboard what Bitvest shows
src/popup.html       The toolbar dashboard (with popup.js and popup.css)
src/panel.js         Side-menu tab and Plus panel, built from the features' rows; loaded last
src/content.css      Styles
icons/icon.svg       Source icon; icon-16/32/48/128.png are rendered from it
tests/e2e/           End-to-end test (see below)
docs/                GitHub Pages site (index.html, style.css, banner.svg)
docs/privacy.html    Privacy page
docs/firefox/        The signed Firefox version and updates.json, which Firefox reads to update it
docs/features.json   The feature list; the README list and site cards are generated from it
docs/demos/          The site's feature videos, and the still shown before each plays
scripts/sync-features.mjs  Regenerates both, and checks every panel row is listed
scripts/demos/       Records those videos: the real extension on the tests' stand-in page
scripts/firefox.mjs  Builds the Firefox package, and publishes the signed one
.github/workflows/   Runs the sync on push to main and deploys the site
```

A new feature is a new file between `core.js` and `panel.js` in the manifest. It
calls `BVPlus.define()` for its settings, `BVPlus.addRow("utilities" | "settings", ...)`
for its panel row, and `BVPlus.onStart()` to run once settings are loaded.
Then add it to `docs/features.json` and run `node scripts/sync-features.mjs`:
that rewrites the feature list above and the website's feature cards. The
GitHub Action does the same on every push to `main`, and fails if a panel row
is missing from `features.json`.

## Testing

```
bash tests/e2e/run.sh
```

Loads the real unpacked extension in headless Microsoft Edge, points `bitvest.io`
at a local stand-in page with Bitvest's structure (`tests/e2e/mock.html`), and
drives it over the DevTools protocol: friend logins, chat lines, PMs, the menu,
the popup, the Account tab's convert buttons, and every switch. Alerts are recorded
rather than shown and price requests get fake answers, so a run makes no real
notifications, sounds or network calls. Needs Node 22+, openssl and Edge.

```
node tests/e2e/firefox.js
```

A quick check of the package from `scripts/firefox.mjs build` in headless
Firefox (its own empty profile), on the same stand-in page.

## How the side menu works

- Menu items are `.side-tabs > .tab[data-tab="NAME"]`.
- Each one shows the panel `.tab-container > .section.NAME`. Hidden panels have the `closed` class, and the active tab has `active`.
- The site binds its click handlers straight to its own tab elements, so the Plus tab does its own switching in `panel.js`. When a native tab is clicked, the Plus panel closes before the site's handler runs. Clicking the open tab hides the sidebar (`hide-sidebar` on `<body>`), on Bitvest's tabs and ours.

## Install for development

**Chrome / Edge**
1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder.

**Firefox** (140 or newer)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `manifest.json`.
3. If Firefox asks, allow the extension to access bitvest.io (MV3 host access is opt-in in Firefox).

After editing files, reload the extension and refresh the bitvest.io tab.

## Releasing

The update check compares the installed version with `version` in
`manifest.json` on `main`. Bump it (for example 0.7.0 → 0.7.1) in the commit
that ships a change users should download; without a bump nobody is told.

**The signed Firefox version.** Firefox only keeps extensions Mozilla has
signed, and each version is signed separately:

1. `node scripts/firefox.mjs build` writes
   `web-ext-artifacts/bitvest-plus-firefox-VERSION.zip`.
2. Upload it at <https://addons.mozilla.org/developers/>, choosing **On your
   own** for distribution, and download the signed `.xpi`.
3. `node scripts/firefox.mjs publish path/to/signed.xpi` checks it, copies it to
   `docs/firefox/` and updates `docs/firefox/updates.json`.
4. Commit and push. The website's Firefox tab then offers that version, and
   installed copies update by themselves (Firefox checks about once a day).

The `.zip` install and its update notice are not affected.

## Re-rendering the icon PNGs

Render `icons/icon.svg` at 512×512 with a transparent background (for example with
headless Chrome `--screenshot --default-background-color=00000000`), then scale it down
to 16, 32, 48 and 128 px.
