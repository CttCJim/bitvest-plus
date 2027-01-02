// Drives headless Edge (real unpacked extension, mock bitvest.io) over CDP.
// Started by run.sh; prints PASS/FAIL lines and exits non-zero if the driver fails.
const PORT = Number(process.env.CDP_PORT) || 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); if (process.env.PROGRESS) console.error(results.at(-1)); };

function finish(print = true) {
  if (print) console.log(results.join("\n"));
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} check(s) failed` : `\nAll ${results.filter((r) => r.startsWith("PASS")).length} checks passed`);
  process.exit(failed ? 1 : 0);
}

(async () => {
  let ver;
  for (let i = 0; i < 40 && !ver; i++) {
    try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch { await sleep(250); }
  }
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const pending = new Map();
  const worlds = []; // the JavaScript worlds of the page, once Runtime is on
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === "Runtime.executionContextCreated") worlds.push(d.params.context);
    // Accept the browser's own dialogs.
    if (d.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true }, d.sessionId);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  // Find the page and the extension's background service worker.
  let page, sw;
  for (let i = 0; i < 40 && !(page && sw); i++) {
    const { result } = await send("Target.getTargets");
    page = result.targetInfos.find((t) => t.type === "page" && t.url.includes("bitvest.io"));
    sw = result.targetInfos.find((t) => t.type === "service_worker" && t.url.startsWith("chrome-extension://") && t.url.endsWith("/src/background.js"));
    if (!(page && sw)) await sleep(250);
  }
  check("extension background service worker running", !!sw, sw?.url.split("/").slice(-2).join("/"));
  const attach = async (t) => (await send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).result.sessionId;
  const ps = await attach(page);
  const ss = sw && (await attach(sw));
  const ev = async (session, expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
    if (r.result?.exceptionDetails) return "EXC: " + JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  const P = (e) => ev(ps, e);
  // Record alerts instead of showing them, so test runs make no real
  // Windows notifications (or sounds).
  // Right after the browser starts, the background may not be ready to take
  // this yet, so make sure it has.
  let recording = false;
  for (let i = 0; i < 40 && !recording; i++) {
    recording = (await ev(ss, `(() => {
      const api = (globalThis.browser ?? chrome).notifications;
      if (api.create.recorded) return true;
      globalThis.__alerts = [];
      api.create = (id, options) => { __alerts.push({ id, options }); return Promise.resolve(id); };
      api.create.recorded = true;
      return false; // looked at again next time round
    })()`)) === true;
    if (!recording) await sleep(150);
  }
  if (!recording) throw new Error("Couldn't take over the background's notifications, so nothing was tested.");
  // Fake price APIs in the background: no real requests during tests.
  await ev(ss, `(() => {
    const usd = { BTC: 45373, ETH: 1469.68, LTC: 41.72, BCH: 176.29, DOGE: 0.04739751 };
    const fx = { USD: 1, CAD: 1.4, EUR: 0.9, GBP: 0.8, AUD: 1.5, MYR: 4.4, NGN: 1600 };
    globalThis.__priceCalls = [];
    globalThis.fetch = async (url) => {
      url = String(url); __priceCalls.push(url);
      const json = (o) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
      if (url.includes("coingecko")) {
        const cur = new URL(url).searchParams.get("vs_currencies");
        const ids = { BTC: "bitcoin", ETH: "ethereum", LTC: "litecoin", BCH: "bitcoin-cash", DOGE: "dogecoin" };
        return json(Object.fromEntries(Object.entries(ids).map(([c, id]) => [id, { [cur]: usd[c] * fx[cur.toUpperCase()] }])));
      }
      if (url.includes("coinbase")) {
        const cur = new URL(url).searchParams.get("currency");
        return json({ data: { currency: cur, rates: Object.fromEntries(Object.keys(usd).map((c) => [c, String(1 / (usd[c] * fx[cur]))])) } });
      }
      if (url.includes("kraken")) {
        const pairs = new URL(url).searchParams.get("pair").split(",");
        const name = { XBT: "BTC", ETH: "ETH", LTC: "LTC", BCH: "BCH", XDG: "DOGE" };
        return json({ error: [], result: Object.fromEntries(pairs.map((p) => [p, { c: [String(usd[name[p.slice(0, 3)]] * fx[p.slice(3)]), "1"] }])) });
      }
      if (url.startsWith("https://raw.githubusercontent.com/CttCJim/bitvest-plus/main/manifest.json")) {
        globalThis.__updateCalls = (globalThis.__updateCalls || 0) + 1;
        if (globalThis.__remoteStatus) return new Response("oops", { status: __remoteStatus });
        return json({ manifest_version: 3, version: globalThis.__remoteVersion || chrome.runtime.getManifest().version });
      }
      return new Response("not found", { status: 404 });
    };
    return true;
  })()`);
  const notes = async () => (await ev(ss, "__alerts.map(a => a.id)")) || [];
  const clearNotes = () => ev(ss, "__alerts.length = 0");

  const injected = async () => { for (let i = 0; i < 24; i++) { if (await P("!!document.querySelector('[data-tab=bvplus]')")) return true; await sleep(250); } return false; };
  // On a busy computer the page can open before the extension is ready, and
  // then never gets it: one reload settles that.
  if (!(await injected())) {
    results.push("      page opened before the extension: reloaded once");
    await send("Page.reload", {}, ps);
    await injected();
  }
  check("Plus tab injected", await P("!!document.querySelector('[data-tab=bvplus]')"));

  // PART=hover, extras and quests to quests4 run only their own checks (run.sh starts all parts).
  if (/^(hover|extras2?|quests\d?)$/.test(process.env.PART)) {
    await require({ hover: "./hover.js", extras: "./extras.js", extras2: "./extras.js" }[process.env.PART] || "./quests.js")({ P, ev, ss, ps, send, check, sleep, clearNotes, attach });
    finish();
  }

  // --- The Plus tab opens and closes the sidebar like Bitvest's own tabs
  const side = async (tab) => {
    if (tab) await P(`document.querySelector('.side-tabs [data-tab=${tab}]').click(), true`);
    return P("[document.body.classList.contains('hide-sidebar') ? 'hidden' : 'shown', document.querySelector('.side-tabs .tab.active')?.dataset.tab || 'none', [...document.querySelectorAll('.tab-container > .section:not(.closed)')].map(s => s.className.replace('section', '').trim()).join('+')].join(' ')");
  };
  const sideIs = async (label, tab, want) => { const got = await side(tab); check(label, got === want, got); };
  await sideIs("Plus tab opens its panel", "bvplus", "shown bvplus bvplus");
  await sideIs("…clicked again, it hides the sidebar", "bvplus", "hidden none bvplus");
  await sideIs("…and again, it brings it back", "bvplus", "shown bvplus bvplus");
  await side("bvplus");
  await sideIs("…a Bitvest tab brings back a sidebar Plus hid", "help", "shown help help");
  await sideIs("Bitvest's tab hides it…", "help", "hidden none help");
  await sideIs("…and Plus brings it back, on its own panel", "bvplus", "shown bvplus bvplus");
  await P("document.querySelector('.side-tabs').classList.add('active'), true");
  await side("help");
  await P("document.querySelector('.side-tabs').classList.add('active'), true");
  await side("bvplus");
  check("picking Plus closes the menu on small screens", !(await P("document.querySelector('.side-tabs').classList.contains('active')")));
  await sideIs("back to Chat", "chat", "shown chat chat");

  // --- Remember bet feed tab (on by default; the site's handler binds late)
  const activeFeed = () => P("document.querySelector('.bet-select .filter.active')?.dataset.filter");
  const realClick = async (sel) => {
    const [x, y] = await P(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, ps);
  };
  await sleep(1500);
  check("nothing saved yet: feed left on Bitvest's default", (await activeFeed()) === "all" && (await P("feedClicks.length")) === 0, await P("feedClicks.join()"));
  const savedFeed = () => ev(ss, "chrome.storage.local.get('feedTab').then(r => r.feedTab ?? '')");
  await P("document.querySelector('.bet-select .filter[data-filter=high]').click()");
  await sleep(200);
  check("a click Bitvest makes by itself isn't saved", (await savedFeed()) === "");
  await P("document.querySelector('.bet-select .filter[data-filter=high]').focus(); true");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, ps);
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, ps);
  await sleep(200);
  check("a pick made with the keyboard is saved", (await savedFeed()) === "high", await savedFeed());
  await realClick(".bet-select .filter[data-filter=self]");
  await sleep(300);
  check("your pick is saved", (await ev(ss, "chrome.storage.local.get('feedTab').then(r => r.feedTab)")) === "self");
  await send("Page.reload", {}, ps);
  for (let i = 0; i < 30 && !(await P("window.feedClicks?.length")); i++) await sleep(200);
  check("feed reopens on the saved tab (My Bets)", (await activeFeed()) === "self", await P("feedClicks.join()"));
  check("saved tab clicked once it took", (await P("feedClicks.length")) === 1, await P("feedClicks.join()"));
  // Logged in a moment after load, which puts the feed back on All Bets.
  const pageUrl = await P("location.href");
  await send("Page.navigate", { url: pageUrl.split("?")[0] + "?late-login" }, ps);
  await sleep(1500);
  for (let i = 0; i < 30 && !(await P("window.feedClicks !== undefined && document.readyState === 'complete'")); i++) await sleep(200);
  check("My Bets waits until you're logged in", (await activeFeed()) === "all", await activeFeed());
  for (let i = 0; i < 30 && !(await P("!!window.loggedInAt")); i++) await sleep(200);
  await sleep(600);
  check("My Bets opens once you're logged in, even after Bitvest resets the feed", (await activeFeed()) === "self", await activeFeed());
  check("Bitvest's reset didn't overwrite your pick", (await savedFeed()) === "self", await savedFeed());
  await send("Page.navigate", { url: pageUrl }, ps);
  await sleep(1000);
  for (let i = 0; i < 30 && !(await P("window.feedClicks?.length && document.readyState === 'complete'")); i++) await sleep(200);
  for (let i = 0; i < 40 && !(await P("!!document.querySelector('[data-tab=bvplus]')")); i++) await sleep(250);

  const rows = await P(`[...document.querySelectorAll('.section.bvplus .bvplus-cat-title, .section.bvplus .bvplus-setting-label')].map(e=>e.textContent)`);
  results.push("      panel: " + rows.join(" | "));
  const at = (name) => rows.indexOf(name);
  check("the menu's categories, and what's in them", rows.join("|") === [
    "Quests & faucet", "Quest Auto-Start", "Quest assist", "Custom rows", "Quest ledger", "Quest chain alarm", "Warn when under", "Earlier for long quests", "Alarm sound", "Highlight quests to do",
    "Faucet alerts", "Faucet ready alert", "Faucet full-size alert", "Highlight Rewards tab", "Alert sound", "Not while over 200 TOK",
    "Bets & money", "Session tracker", "Session limits", "Tokens lost", "Coins lost (USD)", "Minutes played", "Stop the Auto-Bet", "Recap card", "Row builder", "Values on hover", "Convert Comparison", "Highlight best convert", "Compare button on Account tab", "Currency", "Price source", "Remember bet feed tab",
    "Friends & chat", "PM notifications", "PM alerts", "Flash tab on new PMs", "Flash taskbar on new PMs", "PM count on toolbar button",
    "Tip & rain alerts", "Tips to you", "Rain to you", "Every rain in chat", "Tip alert sound", "Friend online alerts", "Eye icons in Friends list", "Chat watch", "Right-click menu item", "Player notes", "Word alerts", "Your username", "Chat timestamps",
    "Alerts", "Alert even when Bitvest is in focus", "Silent alerts", "Recent alerts",
    "General", "Bitvest Plus tab icon", "Toolbar dashboard", "Check for updates",
  ].join("|"), rows.join(" | "));
  await P("document.querySelector('.side-tabs [data-tab=bvplus]').click(), true");
  const cat = (id) => `document.querySelector('.bvplus-cat[data-cat=${id}]')`;
  const openCats = () => P("[...document.querySelectorAll('.bvplus-cat')].filter(c => c.querySelector('.bvplus-settings').offsetHeight > 0).map(c => c.dataset.cat).join()");
  const catCount = (id) => P(`${cat(id)}.querySelector('.bvplus-cat-count').textContent`);
  const catClick = async (id) => { await P(`${cat(id)}.querySelector('.bvplus-cat-head').click(), true`); await sleep(150); };
  check("only Quests & faucet starts open", (await openCats()) === "quests", await openCats());
  check("headings count the features that are on, not their options", (await catCount("quests")) === "4 on" && (await catCount("chat")) === "4 on" && (await catCount("general")) === "3 on", [await catCount("quests"), await catCount("chat"), await catCount("general")].join());
  await catClick("money");
  await catClick("quests");
  check("a heading opens and folds its category", (await openCats()) === "money" && (await P(`${cat("quests")}.querySelector('.bvplus-cat-head').getAttribute('aria-expanded')`)) === "false", await openCats());
  check("…and it's remembered", JSON.stringify(await ev(ss, "chrome.storage.local.get('panelCats').then(v => [v.panelCats.quests, v.panelCats.money])")) === "[false,true]");
  await catClick("money");
  await catClick("quests");
  const more = `[...document.querySelectorAll('.bvplus-setting')].find(r => r.querySelector('.bvplus-setting-label').textContent === 'Quest assist')`;
  check("a ? by the label has the full description", /^An Assist button on daily quests/.test(await P(`${more}.querySelector('.bvplus-more').title || ${more}.querySelector('.bvplus-more').dataset.originalTitle`)) && (await P(`${more}.querySelector('.bvplus-setting-hint').textContent`)) === "Sets up low-risk bets to finish daily quests.");
  await P(`${more}.querySelector('.bvplus-more').click(), true`);
  await P(`${more}.querySelector('.bvplus-caret').click(), true`);
  await sleep(100);
  check("clicking ? or Options doesn't flip the switch", (await P(`${more}.querySelector('input').checked`)) === true && !(await P(`${more}.closest('.bvplus-group').querySelector('.bvplus-group-children').hidden`)));
  await P(`${more}.querySelector('.bvplus-caret').click(), true`);
  await P("document.querySelector('.side-tabs [data-tab=chat]').click(), true");

  const toggle = (label) =>
    P(`(()=>{const r=[...document.querySelectorAll('.bvplus-setting')].find(r=>r.querySelector('.bvplus-setting-label').textContent===${JSON.stringify(label)});r.querySelector('input').click();return r.querySelector('input').checked})()`);
  const setSelect = (label, value) =>
    P(`(()=>{const r=[...document.querySelectorAll('.bvplus-setting')].find(r=>r.querySelector('.bvplus-setting-label').textContent===${JSON.stringify(label)});const s=r.querySelector('select');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change'));return s.value})()`);
  const statusOf = (label) =>
    P(`[...document.querySelectorAll('.bvplus-setting')].find(r=>r.querySelector('.bvplus-setting-label').textContent===${JSON.stringify(label)})?.querySelector('.bvplus-status')?.textContent`);

  const defaults = await P(`Object.fromEntries([...document.querySelectorAll('.bvplus-setting')].map(r=>[r.querySelector('.bvplus-setting-label').textContent,r.querySelector('input')?.checked ?? r.querySelector('select')?.value]))`);
  results.push("      defaults: " + JSON.stringify(defaults));

  for (const l of ["Alert even when Bitvest is in focus", "Friend online alerts", "Chat watch", "PM alerts", "Flash tab on new PMs", "Flash taskbar on new PMs", "PM count on toolbar button"]) await toggle(l);
  await sleep(200);

  // --- Friends: eyes
  check("eye icon beside each friend's PM icon", (await P("document.querySelectorAll('#accepted_friends .bvplus-eye').length")) === 3);
  check("rows marked for 4-icon layout", (await P("document.querySelectorAll('#accepted_friends .actions.bvplus-has-eye').length")) === 3);
  check("eye sits right after the PM icon", await P(`[...document.querySelectorAll('#accepted_friends .actions')].every(a=>a.children[1]?.classList.contains('bvplus-eye'))`));
  await P(`document.querySelector('#accepted_friends [data-username=Kody]').parentElement.querySelector('.bvplus-eye').click()`);
  await sleep(150);
  check("clicking Kody's eye opens it", await P(`document.querySelector('#accepted_friends [data-username=Kody]').parentElement.querySelector('.bvplus-eye').classList.contains('bvplus-eye-on')`));
  check("eye click never reaches the site's friend handler", (await P("siteLeaks.length")) === 0, await P("siteLeaks.join()"));
  check("friend status line", (await statusOf("Friend online alerts")) === "Watching 1 friend.", await statusOf("Friend online alerts"));

  await clearNotes();
  await P("mock.setFriend('Kody','active')");
  await sleep(500);
  check("eyes survive the site rebuilding the list", (await P("document.querySelectorAll('#accepted_friends .bvplus-eye').length")) === 3);
  let n = await notes();
  check("alert when watched friend Kody comes online", n.includes("bvplus:friend:kody"), n.join());
  await P("mock.setFriend('Alice','active')");
  await sleep(400);
  n = await notes();
  check("no alert for unwatched friend Alice", !n.includes("bvplus:friend:alice"), n.join());
  await P("mock.setFriend('Kody','away')");
  await sleep(300);
  await clearNotes();
  await P("mock.setFriend('Kody','busy')");
  await sleep(300);
  check("no alert for away → busy", !(await notes()).includes("bvplus:friend:kody"));

  // --- Right-click menu
  await P("mock.openMenu('Promo')");
  await sleep(150);
  check("menu item for non-friend", (await P("document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)')?.textContent")) === "Watch", await P("document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)')?.textContent"));
  await P("document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)').click()");
  await sleep(150);
  check("menu item adds Promo to chat watch", (await statusOf("Chat watch")) === "Watching 1 user.", await statusOf("Chat watch"));
  check("menu closes after click", (await P("document.querySelector('.contextMenu').style.display")) === "none");
  check("menu click never reaches the site's menu handler", (await P("siteLeaks.length")) === 0, await P("siteLeaks.join()"));
  await P("mock.openMenu('[TIP] Kody')");
  await sleep(150);
  check("menu tooltip says online alerts for friend", (await P("hintOf(document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)'))")) === "Stop online alerts for Kody", await P("hintOf(document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)'))"));
  check("menu item for friend (with [TIP] prefix)", (await P("document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)')?.textContent")) === "Unwatch", await P("document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)')?.textContent"));
  await P("document.querySelector('.contextMenu').style.display='none'");

  // --- Chat watch
  await clearNotes();
  await P("mock.chat(1, 200, 'Promo', 'promo starting now!')");
  await P("mock.chat(1, 201, 'Random', 'hi all')");
  await P("mock.chat(2, 202, 'promo', 'in family too')");
  await sleep(500);
  n = await notes();
  check("chat alert for watched Promo", n.includes("bvplus:chat:promo"), n.join());
  check("no chat alert for Random", !n.includes("bvplus:chat:random"));
  results.push("      chat alert: " + JSON.stringify(await ev(ss, "__alerts.find(a => a.id === 'bvplus:chat:promo')?.options")));
  const title = await ev(ss, `new Promise(r=>chrome.storage.session.get('seen',v=>r(Object.keys(v.seen||{}))))`);
  check("both Promo lines recorded (General + Family, case-insensitive)", title.includes("chat:200") && title.includes("chat:202"), title.join());

  // Same event reported twice at once (as two tabs would): only one gets through.
  const firsts = await ev(ss, "Promise.all([alreadySeen('dup:test'), alreadySeen('dup:test')]).then(r => r.filter((dup) => !dup).length)");
  check("same event from two tabs at once is let through only once", firsts === 1, String(firsts));

  // --- Popup
  await P(`[...document.querySelectorAll('.bvplus-row-btn')].find(b=>b.textContent==='Edit watch list').click()`);
  await sleep(150);
  check("watch-list popup opens", await P("!!document.querySelector('.bvplus-modal-back [role=dialog]')"));
  check("popup lists Promo", (await P("[...document.querySelectorAll('.bvplus-namelist li span')].map(s=>s.textContent).join()")) === "Promo");
  check("switch not toggled by the button", await P(`[...document.querySelectorAll('.bvplus-setting')].find(r=>r.textContent.includes('Chat watch')).querySelector('input').checked`));
  await P(`(()=>{const i=document.querySelector('.bvplus-name-input');i.value='Zed';i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))})()`);
  await sleep(150);
  await P(`[...document.querySelectorAll('.bvplus-namelist li')].find(li=>li.textContent.includes('Promo')).querySelector('button').click()`);
  await sleep(150);
  check("add Zed, remove Promo", (await P("[...document.querySelectorAll('.bvplus-namelist li span')].map(s=>s.textContent).join()")) === "Zed");
  await P("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await sleep(100);
  check("Escape closes popup", !(await P("!!document.querySelector('.bvplus-modal-back')")));

  // --- PMs (focused first, then in a background tab)
  await clearNotes();
  await P("mock.pm(300, 'Kody', 'hey there')");
  await P("mock.pm(301, 'Kody', 'my reply', true)");
  await sleep(500);
  n = await notes();
  check("PM alert for received PM", n.includes("bvplus:pm:kody"), n.join());
  check("alerts make sound by default", (await ev(ss, "__alerts.find(a => a.id === 'bvplus:pm:kody')?.options.silent")) === undefined);
  await toggle("Silent alerts");
  await sleep(150);
  await clearNotes();
  await P("mock.pm(310, 'Kody', 'quiet one')");
  await sleep(400);
  check("Silent alerts switch mutes alerts", (await ev(ss, "__alerts.find(a => a.id === 'bvplus:pm:kody')?.options.silent")) === true);
  const seen2 = await ev(ss, `new Promise(r=>chrome.storage.session.get('seen',v=>r(Object.keys(v.seen||{}))))`);
  check("no alert for my outgoing PM", !seen2.includes("pm:301"));
  check("no alert for backlog PM", !seen2.includes("pm:90"));

  const other = (await send("Target.createTarget", { url: "about:blank" })).result.targetId;
  await sleep(500);
  const hidden = await P("document.hidden || !document.hasFocus()");
  results.push("      page unfocused after opening another tab: " + hidden);
  await P("mock.pm(302, 'Alice', 'are you there?')");
  const titles = [];
  const icons = [];
  for (let i = 0; i < 5; i++) {
    titles.push(await P("document.title"));
    icons.push(await P(`(document.querySelector('link[rel~=icon]')?.href||'').includes('e53935')`));
    await sleep(450);
  }
  check("tab title always shows the unread count", titles.every((t) => t.startsWith("(1) ")), titles.join(" / "));
  check("tab title says who it's from", titles[0] === "(1) PM from Alice", titles[0]);
  const badgeText = () => P(`decodeURIComponent(document.querySelector('link[rel~=icon]')?.href || '').match(/<text[^>]*>([^<]*)</)?.[1] ?? null`);
  check("favicon shows count badge while unread", icons.every(Boolean), icons.join());
  check("favicon badge reads 1", (await badgeText()) === "1", await badgeText());
  const toolbar = () => ev(ss, "chrome.tabs.query({}).then(ts => Promise.all(ts.map(t => chrome.action.getBadgeText({ tabId: t.id })))).then(b => b.filter(Boolean).join())");
  check("toolbar button shows 1", (await toolbar()) === "1", await toolbar());
  await P("mock.pm(303, 'Bob', 'me too')");
  const titles2 = [];
  for (let i = 0; i < 10 && !titles2.includes("(2) PM from Bob"); i++) {
    await sleep(350);
    titles2.push(await P("document.title"));
  }
  check("count and sender update on the next PM", titles2.every((t) => t.startsWith("(2) ")) && titles2.includes("(2) PM from Bob"), titles2.join(" / "));
  check("favicon badge reads 2", (await badgeText()) === "2", await badgeText());
  check("toolbar button shows 2", (await toolbar()) === "2", await toolbar());
  await ev(ss, "chrome.storage.local.set({ updateInfo: { latest: '99.0.0', checkedAt: Date.now() } }).then(() => true)");
  await sleep(300);
  check("an update's dot doesn't hide the count", (await toolbar()).split(",").sort().join() === "2,•", await toolbar());
  await send("Target.closeTarget", { targetId: other });
  await send("Target.activateTarget", { targetId: page.targetId });
  await P("window.dispatchEvent(new Event('focus'))");
  await sleep(1200);
  check("the count makes way for the update dot on return", (await toolbar()) === "•", await toolbar());
  await ev(ss, "chrome.storage.local.remove('updateInfo').then(() => true)");
  await sleep(300);
  check("toolbar button is clear with no count or update", (await toolbar()) === "", await toolbar());
  check("flashing stops on return", (await P("document.title")) === "Bitvest Mock" && !(await P(`(document.querySelector('link[rel~=icon]')?.href||'').includes('e53935')`)), await P("document.title"));

  // --- Turning off injections
  await toggle("Eye icons in Friends list");
  await sleep(100);
  check("eye icons switch off", (await P("document.querySelectorAll('.bvplus-eye').length")) === 0);
  check("rows go back to 3-icon layout", (await P("document.querySelectorAll('.bvplus-has-eye').length")) === 0);
  await toggle("Right-click menu item");
  await sleep(100);
  check("menu item switches off", !(await P("!!document.querySelector('.bvplus-cm-item:not(.bvplus-cm-note)')")));
  await toggle("Bitvest Plus tab icon");
  await sleep(200);
  check("favicon swap switches off", (await P("document.querySelector('link[rel~=icon]')?.getAttribute('href')")) === "/favicon.ico");
  await toggle("Eye icons in Friends list");
  await sleep(100);
  check("eye icons come back", (await P("document.querySelectorAll('.bvplus-eye').length")) === 3);

  await toggle("Remember bet feed tab");
  await sleep(200);
  await send("Page.reload", {}, ps);
  await sleep(3000);
  check("with the switch off, the feed stays on All Bets", (await activeFeed()) === "all", await P("feedClicks.join()"));
  await realClick(".bet-select .filter[data-filter=high]");
  await sleep(300);
  check("with the switch off, picks aren't saved", (await ev(ss, "chrome.storage.local.get('feedTab').then(r => r.feedTab)")) === "self");

  // --- Faucet alerts (one switch, its options grouped under it)
  const glow = () => P("document.querySelector('[data-tab=faucet]').classList.contains('bvplus-faucet-ready')");
  const faucetRows = await P(`[...document.querySelectorAll('.section.bvplus .bvplus-setting-label')].map(e=>e.textContent)`);
  const fq = faucetRows.indexOf("Quest Auto-Start");
  check("faucet group sits after the quest rows", faucetRows.slice(fq, fq + 15).join("|") === "Quest Auto-Start|Quest assist|Custom rows|Quest ledger|Quest chain alarm|Warn when under|Earlier for long quests|Alarm sound|Highlight quests to do|Faucet alerts|Faucet ready alert|Faucet full-size alert|Highlight Rewards tab|Alert sound|Not while over 200 TOK", faucetRows.join(" | "));
  const group = (label) => `[...document.querySelectorAll('.bvplus-group')].find(g=>g.querySelector('.bvplus-group-head .bvplus-setting-label').textContent===${JSON.stringify(label)})`;
  check("group starts collapsed", await P(`${group("Faucet alerts")}.querySelector('.bvplus-group-children').hidden`));
  const seenKeys = () => ev(ss, "chrome.storage.session.get('seen').then(v => Object.keys(v.seen || {}))");
  const forget = () => ev(ss, "chrome.storage.session.remove('seen').then(() => true)");
  const faucetAlerts = () => ev(ss, "__alerts.filter(a => a.id === 'bvplus:faucet').map(a => a.options.title)");
  await ev(ss, "chrome.storage.local.set({ alertWhenFocused: true })");
  await clearNotes();
  await P("mock.setFaucet('<b>Now!</b>', '<b>100%</b>')");
  await sleep(300);
  check("master off: no faucet alerts, no glow", (await faucetAlerts()).length === 0 && !(await glow()));
  await P("mock.setFaucet('30 Seconds', '<b>62%</b> (Full in 20:00)')");
  await sleep(100);
  await toggle("Faucet alerts");
  await sleep(200);
  check("turning it on opens its options", !(await P(`${group("Faucet alerts")}.querySelector('.bvplus-group-children').hidden`)));
  check("not ready: no glow", !(await glow()));
  await P("mock.setFaucet('<b>Now!</b>')");
  await sleep(400);
  check("faucet ready alert (on by default)", JSON.stringify(await faucetAlerts()) === '["Faucet ready"]', JSON.stringify(await faucetAlerts()));
  check("Rewards tab glows while ready (on by default)", await glow());
  check("no sound by default", !(await seenKeys()).some((k) => k.startsWith("once:")));
  await P("mock.setFaucet('<b>Now!</b>')");
  await sleep(300);
  check("no repeat while it stays ready", (await faucetAlerts()).length === 1);
  await P("mock.setFaucet('59 Seconds')");
  await sleep(200);
  check("glow goes once claimed", !(await glow()));
  await P("mock.setFaucet(undefined, '<b>100%</b>')");
  await sleep(300);
  check("full-size alert off by default", (await faucetAlerts()).length === 1);
  await toggle("Faucet full-size alert");
  await P("mock.setFaucet(undefined, '<b>80%</b> (Full in 5:00)')");
  await sleep(100);
  await P("mock.setFaucet(undefined, '<b>100%</b>')");
  await sleep(400);
  check("faucet full-size alert", JSON.stringify(await faucetAlerts()) === '["Faucet ready","Faucet at 100%"]', JSON.stringify(await faucetAlerts()));

  // Sound: picked from a list, played in one tab per alert.
  await setSelect("Alert sound", "chime");
  await realClick(".section.bvplus > .title"); // a click lets the page play audio
  await forget();
  await P("mock.setFaucet('<b>Now!</b>')");
  await sleep(400);
  check("alert sound claimed once for the alert", (await seenKeys()).filter((k) => k.startsWith("once:faucet:ready:")).length === 1, (await seenKeys()).join());
  check("Play button shown with a sound picked", !(await P(`${group("Faucet alerts")}.querySelector('.bvplus-play').hidden`)));
  await setSelect("Alert sound", "none");
  check("Play button hidden with No sound", await P(`${group("Faucet alerts")}.querySelector('.bvplus-play').hidden`));

  // Bitvest centres text and puts a margin round its buttons and boxes.
  const crooked = await P(`(() => {
    const st = document.createElement("style");
    st.textContent = "body, .section, .section .content { text-align: center } .side-input { margin: 10px }";
    document.head.append(st);
    const bad = [...document.querySelectorAll(".section.bvplus .bvplus-setting")].filter((r) => getComputedStyle(r.querySelector(".bvplus-setting-text")).textAlign !== "left" || [...r.querySelectorAll(".side-input")].some((e) => parseFloat(getComputedStyle(e).marginLeft) > 0 || parseFloat(getComputedStyle(e).marginRight) > 0));
    st.remove();
    return bad.map((r) => r.querySelector(".bvplus-setting-label").textContent).join();
  })()`);
  check("every row's text and buttons keep to the left edge, whatever Bitvest does", crooked === "", crooked);

  // Over 200 TOK: Bitvest won't let you claim, so stay quiet.
  await P("mock.setFaucet('59 Seconds'); mock.setTokens('758,935.49')");
  await sleep(100);
  await forget();
  await clearNotes();
  await P("mock.setFaucet('<b>Now!</b>')");
  await sleep(400);
  check("over 200 TOK: no alert, no glow", (await faucetAlerts()).length === 0 && !(await glow()));
  await P("mock.setTokens('200.00')");
  await sleep(400);
  check("back to 200 TOK while ready (and full): both alerts and glow", JSON.stringify(await faucetAlerts()) === '["Faucet ready","Faucet at 100%"]' && (await glow()), JSON.stringify(await faucetAlerts()));
  await P("mock.setFaucet('59 Seconds'); mock.setTokens('1.2K')");
  await sleep(100);
  await toggle("Not while over 200 TOK");
  await sleep(400); // let the last alert's "seen" record land before clearing it
  await forget();
  await clearNotes();
  await P("mock.setFaucet('<b>Now!</b>')");
  await sleep(400);
  check("200-TOK check off: alerts whatever the balance", JSON.stringify(await faucetAlerts()) === '["Faucet ready"]', JSON.stringify(await faucetAlerts()));
  await toggle("Not while over 200 TOK");
  await P("mock.setTokens('150.00')");

  await toggle("Highlight Rewards tab");
  await sleep(100);
  check("highlight switch off removes the glow", !(await glow()));
  await toggle("Highlight Rewards tab");
  await sleep(100);
  await toggle("Faucet alerts");
  await sleep(100);
  check("master off removes the glow", !(await glow()));
  check("options fade while the switch is off", await P(`${group("Faucet alerts")}.classList.contains('bvplus-group-off')`));
  await P(`${group("Faucet alerts")}.querySelector('.bvplus-caret').click()`);
  await sleep(100);
  check("Options collapses the group", await P(`${group("Faucet alerts")}.querySelector('.bvplus-group-children').hidden`) && (await P(`${group("Faucet alerts")}.querySelector('.bvplus-caret').getAttribute('aria-expanded')`)) === "false");
  check("open groups are remembered", (await ev(ss, "chrome.storage.local.get('panelOpen').then(v => v.panelOpen.faucetAlerts)")) === false);
  check("Convert Comparison and PM notifications are groups too", await P(`!!(${group("Convert Comparison")} && ${group("PM notifications")})`));
  await forget();
  await clearNotes();

  // --- Notice and bug report
  check("the notice heads the panel", await P("document.querySelector('.section.bvplus > .title').nextElementSibling.classList.contains('bvplus-notice')"));
  check("notice wording", (await P("document.querySelector('.bvplus-notice').textContent")) === "If you encounter a bug, use the report button above to let the dev know. Bitvest Plus is presented as-is and its developer takes no responsibility for losses incurred.Bitvest Plus is an unofficial, fan-made extension. It isn't made by, endorsed by or affiliated with Bitvest.Bitvest Plus is free. If it's useful to you, you can tip the author or join the Patreon.", await P("document.querySelector('.bvplus-notice').textContent"));
  check("…its Patreon link opens in a new tab", await P("(() => { const a = document.querySelector('.bvplus-support a'); return a.href === 'https://www.patreon.com/CttCJim' && a.target === '_blank' && a.rel.includes('noopener') })()"));
  check("unofficial notice comes before the support line, and is there only once", await P("(() => { const all = document.querySelectorAll('.section.bvplus .bvplus-disclaimer'); const d = document.querySelector('.bvplus-support').previousElementSibling; return all.length === 1 && d === all[0] && d.textContent === \"Bitvest Plus is an unofficial, fan-made extension. It isn't made by, endorsed by or affiliated with Bitvest.\" })()"));
  check("Report a bug is a bug icon in the title bar, first in the row, then the website", await P("(() => { const b = document.querySelector('.bvplus-corner > .bvplus-bug-report'); return !!b && b.nextElementSibling.matches('.bvplus-home[href=\"https://cttcjim.github.io/bitvest-plus/\"][target=_blank]') && !!b.querySelector('svg') && document.querySelectorAll('.bvplus-notice button').length === 1 })()"));
  // The title bar at Bitvest's own sizes: [panel width, title font, title height].
  // 340 is a normal window, 490 a wide one, 591 the mobile layout, 325 with a scrollbar.
  const titleBar = (w, font, h) => P(`(() => {
    const s = document.querySelector(".section.bvplus"), was = s.getAttribute("style"), t = s.querySelector(":scope > .title");
    s.style.cssText = "position:relative;width:${w}px";
    t.style.cssText = "position:absolute;top:0;left:0;width:100%;height:${h}px;font:700 ${font}px/${h}px Arial;text-align:center";
    t.scrollIntoView({ block: "center" });
    const text = t.querySelector(".bvplus-title-text"), range = document.createRange();
    range.selectNodeContents(text);
    const bar = t.getBoundingClientRect(), name = range.getBoundingClientRect(), icons = [...t.querySelectorAll(".bvplus-corner > *")];
    const boxes = icons.map((i) => i.getBoundingClientRect());
    const out = {
      whole: text.scrollWidth <= text.clientWidth + 1 && name.left >= bar.left,
      apart: name.right <= boxes[0].left && boxes.every((b, i) => !i || b.left >= boxes[i - 1].right),
      inside: boxes.at(-1).right <= bar.right,
      clickable: icons.length === 5 && icons.every((i, n) => i.contains(document.elementFromPoint(boxes[n].x + boxes[n].width / 2, boxes[n].y + boxes[n].height / 2))),
      off: Math.abs((name.left + name.right) / 2 - (bar.left + bar.right) / 2),
    };
    was === null ? s.removeAttribute("style") : s.setAttribute("style", was);
    t.removeAttribute("style");
    return out;
  })()`);
  for (const [w, font, h] of [[325, 24, 40], [340, 24, 40], [355, 24, 40], [490, 24, 40], [591, 40, 80]]) {
    const b = await titleBar(w, font, h);
    check(`title bar at ${w}px: title whole, clear of five clickable icons`, b.whole && b.apart && b.inside && b.clickable, JSON.stringify(b));
    if (w === 490) check("…and the title is centred where there's room", b.off < 1, String(b.off));
  }
  const sentBefore = await P("chatCommands.length");
  await P("document.querySelector('.bvplus-bug-report').click(), true");
  await sleep(150);
  check("Report a bug starts a PM to DarkneSS in the chat box", (await P("document.activeElement.classList.contains('chat-message-box') && document.activeElement.value")) === "/pm DarkneSS ", await P("document.activeElement.className + ' / ' + document.activeElement.value"));
  check("…and sends nothing itself", (await P("chatCommands.length")) === sentBefore);
  check("…on the Chat tab", await P("!document.querySelector('.section.chat').classList.contains('closed') && document.querySelector('.section.bvplus').classList.contains('closed')"));
  await P("document.querySelector('.chat-section:not(.inactive) .chat-message-box').value = ''; document.querySelector('[data-tab=bvplus]').click(); true");

  // --- Quest Auto-Start
  const questStatus = () => statusOf("Quest Auto-Start");
  const starts = () => P("questStarts");
  const lookAgain = () => P("document.dispatchEvent(new Event('visibilitychange')), true"); // as when the tab comes back into view
  const freshClaim = () => ev(ss, "chrome.storage.local.remove('questLastStartedAt').then(() => true)");
  await freshClaim();
  check("Quest Auto-Start off by default, with no status line", (await questStatus()) === "", await questStatus());
  await toggle("Quest Auto-Start");
  await sleep(200);
  check("shows the time to the next quests", (await questStatus()) === "Next quests in 5:00.", await questStatus());
  await toggle("Quest Auto-Start");
  await P("document.body.classList.remove('logged-in'); mock.questReply = { success: 0, msg: 'not yet' }; true");
  await toggle("Quest Auto-Start");
  await sleep(200);
  check("before Bitvest marks you logged in, it waits", (await questStatus()) === "Log in to Bitvest to use this.", await questStatus());
  await P("document.body.classList.add('logged-in'); true");
  await sleep(200);
  check("and picks up as soon as Bitvest does", (await questStatus()) === "Next quests in 5:00.", await questStatus());
  // Before your quests load, Bitvest's page says 0:00 for both timers.
  await send("Runtime.enable", {}, ps);
  const ours = worlds.findLast((w) => w.auxData?.type === "isolated" && /Bitvest/.test(w.name));
  const later = (secs) => send("Runtime.evaluate", { expression: `globalThis.__now ??= Date.now; Date.now = () => __now() + ${secs * 1000}`, contextId: ours?.id }, ps); // the extension's own clock
  await P("mock.setQuestBreak('0:00'); mock.setQuestTimer('0:00'); true");
  await sleep(300);
  check("0:00 while Bitvest loads your quests: no start sent", (await starts()) === 0 && (await questStatus()) === "Waiting for Bitvest to load your quests…", await questStatus());
  await P("mock.setQuestTimer('5:00'); mock.setQuestBreak('35:00'); true");
  await sleep(200);
  check("…and the real timer is used once it's there", (await starts()) === 0 && (await questStatus()) === "Next quests in 5:00.", await questStatus());
  await P("mock.setQuestBreak('0:00'); mock.setQuestTimer('0:00'); true");
  // Bitvest's updates carry the exact seconds: those beat the page's timers.
  await P("mock.questUpdate([21356, 64616]); true");
  await sleep(200);
  check("exact times from Bitvest's update beat a page that says 0:00", (await questStatus()) === "Next quests in 5:56.", await questStatus());
  await later(120);
  await lookAgain();
  await sleep(200);
  check("…and count down by themselves, with no start sent", (await starts()) === 0 && (await questStatus()) === "Next quests in 5:54.", await questStatus());
  await later(0);
  await P("mock.questUpdate(null, 0); true");
  await sleep(200);
  check("an update that says you're logged out: not known, no start sent", (await starts()) === 0 && (await questStatus()) === "Waiting for Bitvest to load your quests…", await questStatus());
  await P("mock.setQuestTimer('5:00'); mock.questUpdate([3, 43263]); true");
  await sleep(1500);
  const early = await starts();
  await sleep(5000);
  check("started within seconds of the time running out, not before", early === 0 && (await starts()) === 1, `${early} ${await starts()}`);
  await toggle("Quest Auto-Start");
  await P("mock.questUpdate(null, 0); mock.setQuestTimer('0:00'); questStarts = 0; true");
  await toggle("Quest Auto-Start");
  await sleep(200);
  // The login drops for longer than that minute, on a page left open.
  await P("document.body.classList.remove('logged-in'); true");
  await sleep(200);
  await later(300);
  await P("document.body.classList.add('logged-in'); true");
  await sleep(300);
  check("logged in again, timers still at 0:00: the wait starts over, no start sent", (await starts()) === 0 && (await questStatus()) === "Waiting for Bitvest to load your quests…", await questStatus());
  await P("mock.setQuestTimer('5:00'); true");
  await later(0);
  await sleep(200);
  await P("mock.setQuestTimer('0:00'); true");
  await sleep(200);
  const counts = [];
  for (const secs of [0, 61, 90, 125, 190, 255, 500]) {
    await later(secs);
    await lookAgain();
    await sleep(300);
    counts.push(await starts());
  }
  check("still 0:00 after a minute: started; refused, tried again after 1, 1 and then 5 minutes", counts.join() === "0,1,1,2,3,3,4", counts.join());
  await toggle("Quest Auto-Start");
  await later(0);
  await send("Runtime.disable", {}, ps);
  await P("mock.setQuestTimer('5:00'); mock.setQuestBreak('35:00'); questStarts = 0; true");
  await toggle("Quest Auto-Start");
  await sleep(200);
  await P("document.documentElement.classList.add('bv-fast-login'); mock.setQuestTimer('0:00'); true");
  await sleep(300);
  check("waits while Bitvest finishes logging in", (await questStatus()).startsWith("Waiting for Bitvest to finish logging in") && (await starts()) === 0, await questStatus());
  // Login done, but the timer already reads 0:00, so Bitvest never writes it
  // again: only the regular look finds it.
  await P("document.documentElement.classList.remove('bv-fast-login'); mock.questReply = { success: 0, msg: 'You must wait <b>2</b> hours.' }; true");
  await lookAgain();
  await sleep(400);
  check("timer already at 0:00 still gets started", (await starts()) === 1, String(await starts()));
  check("Bitvest's refusal shown", (await questStatus()).startsWith('Couldn\'t start quests: Bitvest said "You must wait 2 hours."'), await questStatus());
  await lookAgain();
  await sleep(300);
  check("no retry straight after a refusal", (await starts()) === 1, String(await starts()));
  // Switch off and on to retry now; this time it works, but the timer resets late.
  await toggle("Quest Auto-Start");
  await freshClaim();
  await P("mock.questReply = { success: 1, msg: 'Your quests have started.' }; mock.questTimerLate = true; true");
  await toggle("Quest Auto-Start");
  await sleep(400);
  check("started on switching on", (await starts()) === 2, String(await starts()));
  check("waits for the timer after Bitvest said yes", (await questStatus()).startsWith("Quests started."), await questStatus());
  await lookAgain();
  await sleep(300);
  check("no second start while the timer catches up", (await starts()) === 2, String(await starts()));
  await P("mock.setQuestTimer('23:59'); true");
  await sleep(200);
  check("then shows the next time and when it started", /^Next quests in 23:59\. Last auto-started /.test(await questStatus()), await questStatus());
  // Bitvest replaced the timer element: found again on the next look.
  await P("(() => { const old = document.querySelector('.quest-time-remaining'); const n = old.cloneNode(); n.textContent = '1:02:30'; old.replaceWith(n); return true })()");
  await lookAgain();
  await sleep(200);
  check("finds a replaced timer and reads H:MM:SS", (await questStatus()).startsWith("Next quests in 1:03."), await questStatus());
  await P("mock.setQuestTimer('0:00:30'); true");
  await sleep(200);
  check("30 seconds left isn't ready yet", (await starts()) === 2 && (await questStatus()).startsWith("Next quests in 0:01."), await questStatus());
  await toggle("Quest Auto-Start");
  await P("mock.setQuestTimer('5:00'); mock.questTimerLate = false; true");
  await freshClaim();

  // --- Quest chain alarm (on by default)
  const chainStatus = () => statusOf("Quest chain alarm");
  const chainAlerts = () => ev(ss, "__alerts.filter(a => a.id === 'bvplus:chain').map(a => a.options.message)");
  const redTab = () => P("document.querySelector('.side-tabs .tab[data-tab=faucet]').classList.contains('bvplus-chain-risk')");
  await ev(ss, "chrome.storage.local.set({ alertWhenFocused: false }).then(() => chrome.storage.local.remove('chainAlarmSent')).then(() => true)");
  await clearNotes();
  await sleep(200);
  check("chain alarm on by default, chain safe", (await chainStatus()).startsWith("Chain safe."), await chainStatus());
  await P("mock.setQuestRows(['complete', 'incomplete', 'complete', 'incomplete', 'incomplete']); mock.setQuestTimer('1:45'); true");
  await sleep(400);
  results.push("      page focused during chain alarm: " + (await P("!document.hidden && document.hasFocus()")));
  check("warns when quests are left and time runs low", JSON.stringify(await chainAlerts()) === JSON.stringify(["3 quests left and 1 hour 45 min to finish, or you lose your 200.00% chain bonus."]), JSON.stringify(await chainAlerts()));
  check("chain alarm shows even with focus alerts off", (await ev(ss, "chrome.storage.local.get('alertWhenFocused').then(v => v.alertWhenFocused)")) === false && (await chainAlerts()).length === 1);
  check("Rewards tab glows red", await redTab());
  check("status says what's at stake", (await chainStatus()) === "3 quests left, 1 hour 45 min to finish!", await chainStatus());
  await P("document.querySelector('.quest-1').className = 'quest-1 complete x'; true");
  await sleep(200);
  check("same warning not repeated", (await chainAlerts()).length === 1, String((await chainAlerts()).length));
  await P("mock.setQuestTimer('0:29'); true");
  await sleep(400);
  check("warns again under 30 minutes", (await chainAlerts()).length === 2 && (await chainAlerts())[1].includes("29 minutes"), JSON.stringify(await chainAlerts()));
  await P("mock.setQuestRows(['complete', 'complete', 'complete', 'complete', 'complete']); true");
  await sleep(200);
  check("all done: safe, glow off", !(await redTab()) && (await chainStatus()).startsWith("Chain safe. All quests done"), await chainStatus());
  await P("mock.setQuestTimer('0:00'); mock.setQuestBreak('0:50'); true");
  await sleep(400);
  check("warns when the next set isn't started in time", (await chainAlerts()).at(-1) === "Start your next quests within 50 minutes, or you lose your 200.00% chain bonus.", JSON.stringify(await chainAlerts()));
  check("…and glows red", await redTab());
  const beforeZero = (await chainAlerts()).length;
  await P("mock.setQuestBreak('0:00'); true");
  await sleep(300);
  check("both timers at 0:00 (quests still loading): no alarm", (await chainAlerts()).length === beforeZero && !(await redTab()) && (await chainStatus()) === "Waiting for the quest timers…", (await chainStatus()) + JSON.stringify(await chainAlerts()));
  await P("mock.questUpdate([0, 0]); true");
  await sleep(300);
  check("…nor when Bitvest says there's no chain left to lose", (await chainAlerts()).length === beforeZero && !(await redTab()) && (await chainStatus()) === "No quest chain at risk.", await chainStatus());
  await P("mock.questUpdate(null, 0); true");
  await P("mock.setQuestBreak('35:59'); true");
  await sleep(200);
  check("a new set started: safe again", !(await redTab()) && (await chainStatus()).startsWith("Chain safe."), await chainStatus());
  await P("mock.setQuestBreak('0:40'); true");
  await sleep(200);
  await toggle("Quest chain alarm");
  await sleep(200);
  check("switched off: no glow", !(await redTab()) && (await chainStatus()) === "", await chainStatus());
  await toggle("Quest chain alarm");
  await P("mock.setQuestRows(['complete', 'complete', 'complete', 'complete', 'complete']); mock.setQuestTimer('5:00'); mock.setQuestBreak('35:00'); true");

  // --- Highlight quests to do (on by default)
  const goldTab = () => P("document.querySelector('.side-tabs .tab[data-tab=faucet]').classList.contains('bvplus-quests-todo')");
  const iconAnim = () => P("getComputedStyle(document.querySelector('.side-tabs .tab[data-tab=faucet] > i')).animationName");
  await sleep(200);
  check("quests all done: no quest glow", !(await goldTab()));
  await P("mock.setQuestRows(['complete', 'incomplete', 'complete', 'complete', 'complete']); true");
  await sleep(200);
  check("a quest left: Rewards tab glows gold, not red", (await goldTab()) && !(await redTab()) && (await iconAnim()) === "bvplus-quests-pulse", await iconAnim());
  await P("mock.questTable(true); mock.setQuestRows(['complete', 'incomplete', 'incomplete', 'complete', 'complete']); true");
  await sleep(200);
  check("the old quest table is still read: glow, and 2 quests left", (await goldTab()) && (await chainStatus()).startsWith("Chain safe. 2 quests left"), await chainStatus());
  await P("mock.questTable(false); mock.setQuestRows(['complete', 'incomplete', 'complete', 'complete', 'complete']); true");
  await sleep(200);
  await P("document.querySelector('.side-tabs .tab[data-tab=faucet]').classList.add('bvplus-faucet-ready'); true");
  check("faucet ready too: both colours take turns", (await iconAnim()) === "bvplus-both-pulse", await iconAnim());
  await P("document.querySelector('.side-tabs .tab[data-tab=faucet]').classList.add('bvplus-chain-risk'); true");
  check("chain at risk: red beats both", (await iconAnim()) === "bvplus-chain-pulse", await iconAnim());
  await P("document.querySelector('.side-tabs .tab[data-tab=faucet]').classList.remove('bvplus-chain-risk', 'bvplus-faucet-ready'); true");
  await toggle("Highlight quests to do");
  await sleep(200);
  check("quest glow has its own switch", !(await goldTab()));
  await toggle("Highlight quests to do");
  await sleep(200);
  check("back on: glows again", await goldTab());
  await P("document.body.classList.remove('logged-in'); true");
  await sleep(200);
  check("logged out: no quest glow", !(await goldTab()));
  await P("document.body.classList.add('logged-in'); mock.setQuestRows(['complete expired', 'incomplete expired']); true");
  await sleep(200);
  check("expired quests don't count", !(await goldTab()));
  await P("mock.setQuestTimer('0:00'); true");
  await sleep(200);
  check("a new set ready to start: glows", await goldTab());
  await P("mock.setQuestRows(['complete', 'complete', 'complete', 'complete', 'complete']); mock.setQuestTimer('5:00'); true");
  await sleep(200);
  check("all done again: glow gone", !(await goldTab()));

  // --- Recent alerts
  const logLines = () => P("[...document.querySelectorAll('.bvplus-alert-entry')].map(e => e.querySelector('b').textContent + ' | ' + e.querySelector('small').textContent)");
  const firstChain = (await logLines()).find((l) => l.startsWith("Quest chain at risk"));
  check("Recent alerts lists the chain alarm, its feature and its sounds", firstChain === "Quest chain at risk | Quest chain alarm · with Bell sound" + ((await ev(ss, "chrome.storage.local.get('alertSilent').then(v => !!v.alertSilent)")) ? "" : " + Windows alert sound"), JSON.stringify((await logLines()).slice(0, 4)));
  check("…with what it said", await P("[...document.querySelectorAll('.bvplus-alert-entry')].some(e => e.textContent.includes('Start your next quests within 50 minutes'))"));
  check("newest first", (await logLines())[0].startsWith("Quest chain at risk"), (await logLines())[0]);
  check("the folded Alerts heading counts the new ones", /^\d+ new$/.test(await catCount("alerts")), await catCount("alerts"));
  await P("(() => { const t = document.querySelector('[data-tab=bvplus]'); if (!t.classList.contains('active')) t.click(); return true; })()");
  check("…opening the panel with it folded doesn't clear that", /^\d+ new$/.test(await catCount("alerts")), await catCount("alerts"));
  await catClick("alerts");
  check("…opening it does", /^\d on$/.test(await catCount("alerts")), await catCount("alerts"));
  await catClick("alerts");
  await P("[...document.querySelectorAll('.bvplus-alerts .bvplus-link-button')].find(b => b.textContent === 'Clear').click(), true");
  await sleep(200);
  check("Clear empties it", (await logLines()).length === 0 && !(await P("document.querySelector('.bvplus-alert-empty').hidden")));

  // --- "Bitvest changed" warnings
  // Opens the panel afresh: a click on the open tab would only hide the sidebar.
  const openPlus = () => P("(() => { const t = document.querySelector('[data-tab=bvplus]'); if (t.classList.contains('active')) t.click(); t.click(); return true; })()");
  while ((await P("performance.now()")) < 16000) await sleep(500); // no checks while Bitvest builds the page
  const shownWarnings = () => P("[...document.querySelectorAll('.bvplus-warning')].filter(w => !w.hidden).map(w => w.closest('.bvplus-setting').querySelector('.bvplus-setting-label').textContent)");
  await openPlus();
  await sleep(200);
  check("no warnings while every page part is there", (await shownWarnings()).length === 0, JSON.stringify(await shownWarnings()));
  await P("window.__break = document.querySelector('.quest-time-break'); __break.remove(); true");
  await openPlus();
  await sleep(200);
  check("a missing part warns on its feature only", JSON.stringify(await shownWarnings()) === JSON.stringify(["Quest chain alarm"]), JSON.stringify(await shownWarnings()));
  const warnText = () => P("[...document.querySelectorAll('.bvplus-warning')].find(w => !w.hidden)?.textContent");
  const catWarns = () => P("[...document.querySelectorAll('.bvplus-cat')].filter(c => !c.querySelector('.bvplus-cat-warn').hidden).map(c => c.dataset.cat).join()");
  check("…and marks its category's heading", (await catWarns()) === "quests", await catWarns());
  check("the warning names the missing part", (await warnText()).includes("the quest Break timer not found"), await warnText());
  await P("[...document.querySelectorAll('.bvplus-warning')].find(w => !w.hidden).querySelector('button').click(), true");
  await sleep(150);
  const version = await ev(ss, "chrome.runtime.getManifest().version");
  check("its Report a bug starts a PM with the details", (await P("document.activeElement.value")) === `/pm DarkneSS Bitvest Plus ${version}: Quest chain alarm can't find the quest Break timer. `, await P("document.activeElement.value"));
  await P("document.activeElement.value = ''; true");
  await openPlus();
  check("…without flipping the switch", (await P("[...document.querySelectorAll('.bvplus-setting')].find(r => r.querySelector('.bvplus-setting-label').textContent === 'Quest chain alarm').querySelector('input').checked")) === true);
  await toggle("Quest chain alarm");
  await sleep(100);
  check("no warning while the feature is off", (await shownWarnings()).length === 0, JSON.stringify(await shownWarnings()));
  await toggle("Quest chain alarm");
  await P("document.querySelector('.quest-time-remaining').after(__break); true");
  await openPlus();
  await sleep(100);
  check("the heading's mark goes too", (await catWarns()) === "", await catWarns());
  check("warning goes once the part is back", (await shownWarnings()).length === 0, JSON.stringify(await shownWarnings()));
  await ev(ss, "chrome.storage.local.set({ alertWhenFocused: true }).then(() => true)");
  await clearNotes();

  // --- Tip & rain alerts
  const moneyAlerts = () => ev(ss, "__alerts.filter(a => /^bvplus:(tip|rain):/.test(a.id)).map(a => a.options.title)");
  const pmAlertCount = () => ev(ss, "__alerts.filter(a => a.id.startsWith('bvplus:pm:')).length");
  await clearNotes();
  await P("mock.pm(9001, '[TIP] Kody', '<span class=\"chat-coin-rich\"><span>Tipped you </span><span>0.00020000 BTC</span><span>!</span></span>')");
  await sleep(300);
  check("tip alerts off by default", (await moneyAlerts()).length === 0);
  await toggle("Tip & rain alerts");
  const pmWasOn = await P("[...document.querySelectorAll('.bvplus-setting')].find(r => r.querySelector('.bvplus-setting-label').textContent === 'PM alerts').querySelector('input').checked");
  if (!pmWasOn) await toggle("PM alerts");
  await clearNotes();
  await P("mock.pm(9002, '[TIP] Kody', '<span class=\"chat-coin-rich\"><span>Tipped you </span><span>0.00020000 BTC</span><span>!</span></span>')");
  await sleep(300);
  check("a tip to you alerts", JSON.stringify(await moneyAlerts()) === JSON.stringify(["Kody tipped you 0.00020000 BTC"]), JSON.stringify(await moneyAlerts()));
  check("…instead of a PM alert", (await pmAlertCount()) === 0, String(await pmAlertCount()));
  await P("mock.pm(9003, 'RainBot', 'Cool rained you 0.00100000 LTC!')");
  await sleep(300);
  check("a rain sent to you alerts", (await moneyAlerts()).at(-1) === "Cool rained on you: 0.00100000 LTC", JSON.stringify(await moneyAlerts()));
  await P("mock.pm(9004, 'Kody', 'Tipped you 5 BTC!', true)");
  await sleep(300);
  check("tips you send aren't alerts", (await moneyAlerts()).length === 2);
  await P("mock.chat(1, 9005, 'RainBot', '<b class=\"no-flag\">☔🌧️ @denny27 won 26,965, @Tester 9,991, @huu78 6,326! ☔🌧️</b>')");
  await sleep(800);
  check("RainBot's chat rain naming you alerts with your amount", (await moneyAlerts()).at(-1) === "You won 9,991 TOK in the rain", JSON.stringify(await moneyAlerts()));
  await P("mock.chat(1, 9006, 'RainBot', '<b class=\"no-flag\">☔🌧️ @denny27 won 26,965, @anel 9,991, @huu78 6,326, @ffison 4,4</b>')");
  await sleep(800);
  check("a rain without your name: quiet by default", (await moneyAlerts()).length === 3, JSON.stringify(await moneyAlerts()));
  await toggle("Every rain in chat");
  await P("mock.chat(1, 9007, 'RainBot', '<b class=\"no-flag\">☔🌧️ @denny27 won 26,965, @anel 9,991, @huu78 6,326, @ffison 4,4</b>')");
  await sleep(800);
  check("…or an alert that says the list may be cut short", (await moneyAlerts()).at(-1) === "Rain in chat" && (await ev(ss, "__alerts.at(-1).options.message")).includes("cut the list short"), JSON.stringify(await moneyAlerts()));
  // Rainbow and coin rains, as seen in Bitvest's chat on 2026-12-25.
  const rainbow = (id, name) => P(`mock.chat(1, ${id}, 'RainBot', '<span>Rainbow Rain! VIP bonuses included. </span><b>@BEWAT3R</b> won 107,428 (<b>+3,759</b>); <b>@huu78</b> won 14,272; ', 1798225${id}); mock.chat(1, ${id} + 1, 'RainBot', '<span>Double Rainbow! VIP bonuses included. </span><b>@Luckyman666</b> won 4,899 (<b>+277</b>); <b>@${name}</b> won 4,361; ', 1798225${id})`);
  const rainsBefore = (await moneyAlerts()).length;
  await rainbow(9020, "Tester");
  await sleep(800);
  check("a rainbow rain naming you in a later part: one alert", (await moneyAlerts()).slice(rainsBefore).join("|") === "You won 4,361 TOK in the rainbow rain", JSON.stringify(await moneyAlerts()));
  await rainbow(9030, "Jeffrey");
  await sleep(800);
  check("a rainbow rain without you: one alert", (await moneyAlerts()).slice(rainsBefore + 1).join("|") === "Rainbow rain in chat", JSON.stringify(await moneyAlerts()));
  await P("mock.chat(1, 9040, 'RainBot', 'Promo rained 0.03000000 ETH in total to: Aazzah, Beckham, ZeroWinz!')");
  await P("mock.chat(1, 9041, 'RainBot', 'Promo rained 0.03000000 ETH in total to: Aazzah, Tester!')");
  await sleep(800);
  check("a coin rain alerts, and one naming you is left to its PM", (await moneyAlerts()).slice(rainsBefore + 2).join("|") === "Promo rained 0.03000000 ETH in chat", JSON.stringify(await moneyAlerts()));
  // In focus: no desktop alert unless asked for, but the sound still plays.
  await ev(ss, "chrome.storage.local.set({ alertWhenFocused: false }).then(() => true)");
  await realClick(".section.bvplus > .title");
  await sleep(100);
  const inFocus = await P("!document.hidden && document.hasFocus()");
  const rainsShown = (await moneyAlerts()).length;
  await P("mock.pm(9050, '[TIP] Kody', 'Tipped you 1 DOGE!')");
  await sleep(400);
  check("in focus, a tip plays its sound without a desktop alert", inFocus && (await seenKeys()).includes("once:tip:9050") && (await moneyAlerts()).length === rainsShown, `${inFocus} ${(await seenKeys()).join()}`);
  await ev(ss, "chrome.storage.local.set({ alertWhenFocused: true }).then(() => true)");
  await toggle("Every rain in chat");
  await toggle("Tip & rain alerts");
  await P("mock.pm(9008, '[TIP] Bob', 'Tipped you 1 DOGE!')");
  await sleep(300);
  check("with the switch off, tips go back to PM alerts", (await pmAlertCount()) === 1 && (await moneyAlerts()).length === rainsShown, (await pmAlertCount()) + " / " + JSON.stringify(await moneyAlerts()));
  if (!pmWasOn) await toggle("PM alerts");
  await clearNotes();

  // --- Update check
  const updStatus = () => statusOf("Check for updates");
  const checkNow = async () => {
    await P(`[...document.querySelectorAll('.bvplus-link-button')].find(b=>b.textContent==='Check now').click()`);
    await sleep(400);
  };
  const mine = await ev(ss, "chrome.runtime.getManifest().version");
  const esc = (v) => v.replace(/\./g, "\\.");
  const newer = mine.split(".").map((n, i) => (i === 0 ? Number(n) + 1 : 0)).join(".");
  check("version compare", JSON.stringify(await ev(ss, "[isNewer('0.10.0','0.9.9'), isNewer('0.2','0.2.0'), isNewer('1.0.0','1.0.1'), isNewer('0.3.0','0.2.0')]")) === "[true,false,false,true]");
  await ev(ss, `__remoteVersion = '${mine}'; __remoteStatus = 0; true`);
  await checkNow();
  check("same version: up to date, no notice", new RegExp(`^Up to date \\(${esc(mine)}\\), checked `).test(await updStatus()) && (await P("document.querySelector('.bvplus-update').hidden")), await updStatus());
  const shared = () => ev(ss, "Promise.all([chrome.action.getBadgeText({}), chrome.action.getTitle({})]).then((a) => a.join('|'))");
  check("no dot on the toolbar button", (await shared()) === "|Bitvest Plus", await shared());
  check("no dot on the Plus tab", !(await P("document.querySelector('[data-tab=bvplus]').classList.contains('bvplus-update-dot')")));
  await ev(ss, `__remoteVersion = '${newer}'; true`);
  await checkNow();
  check("newer version: notice at the top of the panel", !(await P("document.querySelector('.bvplus-update').hidden")) && (await P("document.querySelector('.bvplus-update').textContent")).startsWith(`Update available: Bitvest Plus ${newer} (you have ${mine})`), await P("document.querySelector('.bvplus-update').textContent"));
  check("notice sits above the categories", await P("document.querySelector('.bvplus-update').nextElementSibling.dataset.cat === 'quests'"));
  check("download link is the GitHub zip", (await P("document.querySelector('.bvplus-update-download').href")) === "https://github.com/CttCJim/bitvest-plus/archive/refs/heads/main.zip");
  check("dot on the Plus tab", await P("document.querySelector('[data-tab=bvplus]').classList.contains('bvplus-update-dot')"));
  check("dot on the toolbar button", (await shared()) === "•|Bitvest Plus: update available", await shared());
  check("update status line", (await updStatus()) === `Version ${newer} is available (you have ${mine}).`, await updStatus());
  const calls1 = await ev(ss, "__updateCalls");
  const cached = await ev(ss, "checkUpdate({}).then(r => r.available)");
  check("background asks GitHub at most every 6 hours", cached === true && (await ev(ss, "__updateCalls")) === calls1);
  await ev(ss, "__remoteStatus = 503; true");
  await checkNow();
  check("GitHub error is shown, last answer kept", (await updStatus()) === "Couldn't check for updates: GitHub answered 503." && !(await P("document.querySelector('.bvplus-update').hidden")), await updStatus());
  await toggle("Check for updates");
  await sleep(100);
  check("switch off: notice, dot and status go", (await P("document.querySelector('.bvplus-update').hidden")) && !(await P("document.querySelector('[data-tab=bvplus]').classList.contains('bvplus-update-dot')")) && (await updStatus()) === "");
  check("switch off: toolbar dot goes", (await shared()) === "|Bitvest Plus", await shared());
  const calls2 = await ev(ss, "__updateCalls");
  await toggle("Check for updates");
  await sleep(300);
  check("switch back on shows the saved answer without asking GitHub", (await ev(ss, "__updateCalls")) === calls2 && !(await P("document.querySelector('.bvplus-update').hidden")));
  check("switch back on: toolbar dot is back", (await shared()).startsWith("•|"), await shared());
  await ev(ss, `__remoteVersion = '${mine}'; __remoteStatus = 0; true`);
  await checkNow();
  check("after updating, the toolbar dot goes", (await shared()) === "|Bitvest Plus", await shared());

  // --- Tip the author
  const pms = () => P("chatCommands.filter(c => c.startsWith('/pm '))");
  const tipForm = async (edit = "") => {
    await P("document.querySelector('.bvplus-tip').click()");
    await sleep(500);
    await P(`(()=>{const f=document.querySelector('#info-box form');f.quantity.value='0.0001';${edit}})()`);
  };
  check("tip button sits after Patreon", await P("document.querySelector('.bvplus-corner .bvplus-patreon + .bvplus-tip') !== null"));
  await tipForm();
  check("tip button opens Bitvest's form with /tip DarkneSS", (await P("chatCommands.at(-1)")) === "/tip DarkneSS" && (await P("document.getElementById('tip-username').value")) === "DarkneSS", await P("chatCommands.join()"));
  check("tip form gets our note, box ticked", await P("!!document.querySelector('#info-box form #bvplus-tip-note input:checked')"));
  check("note sits above Send Tip", await P("document.querySelector('#bvplus-tip-note').nextElementSibling.matches('button.submit')"));
  check("nothing sent before the tip", (await pms()).length === 0);
  await P("sendTip({ success: false, msg: 'Invalid PIN' })");
  await sleep(300);
  check("failed tip sends no PM", (await pms()).length === 0);
  await P("sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("confirmed tip sends one thank-you PM, to DarkneSS only", JSON.stringify(await pms()) === JSON.stringify(["/pm DarkneSS I just tipped you 0.0001 BTC from Bitvest Plus!"]), JSON.stringify(await pms()));
  await P("sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("a second send from the same form doesn't PM again", (await pms()).length === 1);

  await tipForm("f.querySelector('#bvplus-tip-note input').click()");
  await P("sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("unticked box: no PM", (await pms()).length === 1);
  await tipForm();
  check("unticked box is remembered", await P("!document.querySelector('#bvplus-tip-note input').checked"));
  await P("document.querySelector('#bvplus-tip-note input').click()");
  await tipForm("f.username.value='Bob'");
  await P("sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("tip to someone else: no PM", (await pms()).length === 1);
  await tipForm("f.rainbot.checked=true");
  await P("sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("tip to RainBot: no PM", (await pms()).length === 1);
  await P(`(()=>{const f=document.getElementById('nullChat');f.message.value='/tip DarkneSS';jQuery(f.message).trigger(jQuery.Event('keydown',{keyCode:13}))})()`);
  await sleep(300);
  await P("document.querySelector('#info-box form').quantity.value='1'; sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("tip form Bitvest opened itself: no note, no PM", !(await P("!!document.getElementById('bvplus-tip-note')")) && (await pms()).length === 1);
  // The thank-you message: Bitvest Plus's default one, or your own.
  const tipNote = (sel) => `document.querySelector('#bvplus-tip-note ${sel}')`;
  await tipForm();
  await P("document.querySelector('#info-box form').quantity.dispatchEvent(new Event('input', { bubbles: true })), true");
  check("default message shown, with the amount", (await P(`${tipNote(".bvplus-tip-preview")}.textContent`)) === '"I just tipped you 0.0001 BTC from Bitvest Plus!"' && (await P(`${tipNote(".bvplus-tip-text")}.hidden`)), await P(`${tipNote(".bvplus-tip-preview")}.textContent`));
  await P(`(()=>{const m=${tipNote(".bvplus-tip-mode")};m.value='custom';m.dispatchEvent(new Event('change',{bubbles:true}));const t=${tipNote(".bvplus-tip-text")};t.value='  /Thanks for   Quest assist!  ';t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  check("my own message: a text box in place of the preview", !(await P(`${tipNote(".bvplus-tip-text")}.hidden`)) && (await P(`${tipNote(".bvplus-tip-preview")}.hidden`)));
  await P("sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("…sent by itself as one line, never as a chat command", (await pms()).at(-1) === "/pm DarkneSS Thanks for Quest assist!", JSON.stringify(await pms()));
  await tipForm();
  check("…and remembered for the next tip", (await P(`${tipNote(".bvplus-tip-mode")}.value`)) === "custom" && (await P(`${tipNote(".bvplus-tip-text")}.value`)) === "  /Thanks for   Quest assist!  ");
  await P(`(()=>{const t=${tipNote(".bvplus-tip-text")};t.value='   ';t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  await P("sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("an empty own message sends the default one", (await pms()).at(-1) === "/pm DarkneSS I just tipped you 0.0001 BTC from Bitvest Plus!", JSON.stringify(await pms()));
  await ev(ss, "chrome.storage.local.set({ tipThanksMode: 'default', tipThanksText: '' }).then(() => true)");
  await P("document.getElementById('modal-back').style.display='none'");

  await P("document.body.classList.remove('logged-in'); document.querySelector('.bvplus-tip').click()");
  await sleep(200);
  check("logged out: asks you to log in, sends nothing", /Log in to Bitvest/.test(await P("document.querySelector('.bvplus-modal-box')?.textContent || ''")) && (await P("chatCommands.length")) === 11, await P("chatCommands.join(' | ')"));
  await P("document.querySelector('.bvplus-modal-ok').click(); document.body.classList.add('logged-in')");
  await P("document.body.classList.remove('logged-in'); document.querySelector('.bvplus-support button').click()");
  await sleep(200);
  check("the notice's tip link does the same as the button", /Log in to Bitvest to send a tip/.test(await P("document.querySelector('.bvplus-modal-box')?.textContent || ''")));
  await P("document.querySelector('.bvplus-modal-ok').click(); document.body.classList.add('logged-in')");
  check("title-bar buttons have hover text, shown below them", JSON.stringify(await P("[...document.querySelectorAll('.bvplus-corner > *')].map(b => [hintOf(b), b.dataset.placement])")) === JSON.stringify([["Report a bug (starts a PM to DarkneSS in chat; you write it and send it)", "bottom"], ["Bitvest Plus website", "bottom"], ["Bitvest Plus on GitHub", "bottom"], ["Support CttCJim on Patreon", "bottom"], ["Tip the author (opens Bitvest's tip form for DarkneSS)", "bottom"]]), JSON.stringify(await P("[...document.querySelectorAll('.bvplus-corner > *')].map(b => [hintOf(b), b.dataset.placement])")));
  check("Tip button always shown, with no switch for it", !(await P("document.querySelector('.bvplus-tip').hidden")) && !(await P("[...document.querySelectorAll('.bvplus-setting-label')].some(l => l.textContent === 'Tip button')")));

  // --- Convert Comparison
  const btn = (c) => `document.querySelector('.exchange-button[data-exchange=${c}]')`;
  check("convert buttons untouched while off", !(await P(`!!document.querySelector('.bvplus-convert-best, .bvplus-compare-row')`)));
  await toggle("Convert Comparison");
  for (let i = 0; i < 20 && !(await P(`${btn("DOGE")}.classList.contains('bvplus-convert-best')`)); i++) await sleep(200);
  check("best convert (DOGE) glows", await P(`${btn("DOGE")}.classList.contains('bvplus-convert-best')`));
  check("worst convert (BTC) outlined", await P(`${btn("BTC")}.classList.contains('bvplus-convert-worst')`));
  check("Bitvest's tier colour kept", await P(`${btn("DOGE")}.classList.contains('blue')`));
  check("glow is drawn", /46, 204, 113/.test(await P(`getComputedStyle(${btn("DOGE")}).boxShadow`)), await P(`getComputedStyle(${btn("DOGE")}).boxShadow`));
  check("best tooltip", /^≈ \$21\.30 \(best\)$/.test(await P(`hintOf(${btn("DOGE")})`)), await P(`hintOf(${btn("DOGE")})`));
  check("worst tooltip", /^≈ \$20\.62 \(3\.2% less than DOGE\)$/.test(await P(`hintOf(${btn("BTC")})`)), await P(`hintOf(${btn("BTC")})`));
  // Bitvest-style tooltips: built on first hover, as Bitvest does.
  const hover = async (sel) => {
    const [x, y] = await P(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 }, ps);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, ps);
    await sleep(150);
  };
  const shownTip = () => P("[...document.querySelectorAll('body > .tooltip')].map(t=>t.textContent).join(' | ')");
  check("help icon: plain title before any hover", (await P("document.querySelector('.bvplus-compare-row .icon-help').getAttribute('title')")).startsWith("See what each convert"));
  await hover(".bvplus-compare-row .icon-help");
  check("hover shows Bitvest's tooltip", (await shownTip()) === "See what each convert is worth in your currency, at every exchange amount.", await shownTip());
  check("no native title left to pop up as well", (await P("document.querySelector('.bvplus-compare-row .icon-help').hasAttribute('title')")) === false);
  await P("document.querySelector('.bvplus-compare-row .icon-help').click()");
  check("click hides the tooltip", (await shownTip()) === "");
  await hover(`.exchange-button[data-exchange=DOGE]`);
  check("convert button tooltip via Bitvest's", /^≈ \$21\.30 \(best\)$/.test(await shownTip()), await shownTip());
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 }, ps);
  await P(`document.querySelectorAll('body > .tooltip').forEach(t => t.remove())`);
  check("Compare row sits between Exchange and Privacy", await P(`(()=>{const r=document.querySelector('.bvplus-compare-row');return !!r&&r.previousElementSibling.textContent.includes('Exchange')&&r.nextElementSibling.textContent.includes('Privacy')})()`));
  check("convert status line", /^Prices from CoinGecko in USD, updated/.test(await statusOf("Convert Comparison")), await statusOf("Convert Comparison"));

  await P("mock.setExchange(1000000)");
  await sleep(300);
  check("tooltip text follows the amount after Bitvest took it over", /^≈ \$46\.85 \(best\)$/.test(await P(`document.querySelector('.exchange-button[data-exchange=DOGE]').getAttribute('data-original-title')`)) && !(await P(`document.querySelector('.exchange-button[data-exchange=DOGE]').hasAttribute('title')`)), await P(`hintOf(document.querySelector('.exchange-button[data-exchange=DOGE]'))`));
  check("highlight survives Bitvest re-colouring at 1M", (await P(`${btn("DOGE")}.className`)).includes("bvplus-convert-best") && (await P(`${btn("DOGE")}.className`)).includes("green"), await P(`${btn("DOGE")}.className`));

  await P("document.querySelector('.bvplus-compare-btn').click()");
  await sleep(300);
  const table = () => P(`[...document.querySelectorAll('.bvplus-compare-table tr')].slice(1).map(r=>[...r.cells].map(c=>c.textContent).join(' | '))`);
  let rowsNow = await table();
  results.push("      popup at 1M: " + rowsNow.join("  //  "));
  check("popup opens at the current amount", (await P("document.querySelector('.bvplus-compare-slider').value")) === "1000000");
  check("popup sorted best first, DOGE first", rowsNow[0]?.startsWith("DOGE | 988.") && rowsNow[4]?.startsWith("BTC"), rowsNow[0]);
  check("popup shows tier bonus", (await P("document.querySelector('.bvplus-compare-amount').textContent")) === "1M TOK · size bonus +500%", await P("document.querySelector('.bvplus-compare-amount').textContent"));
  await P(`(()=>{const s=document.querySelector('.bvplus-compare-slider');s.value=100000;s.dispatchEvent(new Event('input'))})()`);
  await sleep(100);
  rowsNow = await table();
  check("popup slider recomputes (100K, +227%)", (await P("document.querySelector('.bvplus-compare-amount').textContent")) === "100K TOK · size bonus +227%" && rowsNow[0].startsWith("DOGE | 53.9"), rowsNow[0]);
  check("popup slider leaves Bitvest's slider alone", (await P("document.getElementById('exchange-tokens').value")) === "1000000");
  await P("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");

  await P(`document.querySelector('#exchange-tokens-label small').textContent=' +999%'`);
  await P("document.querySelector('.bvplus-compare-btn').click()");
  await sleep(200);
  check("changed tiers: slider locked with a note", (await P("document.querySelector('.bvplus-compare-slider').disabled")) && /tiers seem to have changed/.test(await P("document.querySelector('.bvplus-compare-note').textContent")));
  await P("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await P("mock.setExchange(500000)");

  await setSelect("Currency", "MYR");
  await sleep(600);
  check("Malaysian ringgit offered and used", /^≈ RM\s?93\.7[0-9] \(best\)$|MYR\s?93\.7/.test(await P(`hintOf(${btn("DOGE")})`)), await P(`hintOf(${btn("DOGE")})`));
  await setSelect("Currency", "CAD");
  await sleep(500);
  await setSelect("Price source", "kraken");
  await sleep(500);
  const opts = await P(`[...[...document.querySelectorAll('.bvplus-setting')].find(r=>r.querySelector('.bvplus-setting-label').textContent==='Currency').querySelectorAll('option')].map(o=>o.value+(o.disabled?'!':''))`);
  check("Kraken: unsupported currencies greyed out, still listed", opts.includes("USD") && opts.includes("NGN!") && opts.includes("MYR!") && opts.includes("CAD!") && opts.length === 32, opts.join());
  check("Kraken: greyed label says why", (await P(`[...document.querySelectorAll('option[value=NGN]')].pop().textContent`)) === "NGN · Nigerian naira (not available from Kraken)");
  check("saved currency kept, with a warning", (await setSelect("Price source", "kraken")) && /CAD isn't available from Kraken/.test(await P(`[...document.querySelectorAll('.bvplus-hint-warning')].map(h=>h.textContent).join()`)));
  check("no Kraken request for an unsupported currency", !(await ev(ss, "__priceCalls.some(u => u.includes('kraken') && u.includes('CAD'))")));
  check("highlight cleared without prices", !(await P(`!!document.querySelector('.bvplus-convert-best')`)));
  await setSelect("Currency", "EUR");
  await sleep(600);
  check("Kraken prices in EUR", /^≈ €?\s?19\.1|19,1/.test(await P(`hintOf(${btn("DOGE")})`)), await P(`hintOf(${btn("DOGE")})`));
  await setSelect("Price source", "coinbase");
  await setSelect("Currency", "NGN");
  await sleep(600);
  check("Coinbase prices in Nigerian naira", /NGN|₦/.test(await P(`hintOf(${btn("DOGE")})`)), await P(`hintOf(${btn("DOGE")})`));

  await toggle("Highlight best convert");
  await sleep(200);
  check("highlight switch removes glow and tooltips", !(await P(`!!document.querySelector('.bvplus-convert-best, .bvplus-convert-worst')`)) && (await P(`hintOf(${btn("DOGE")})`)) === "");
  await toggle("Compare button on Account tab");
  await sleep(200);
  check("Compare row switch removes the row", !(await P(`!!document.querySelector('.bvplus-compare-row')`)));
  await toggle("Highlight best convert");
  await toggle("Compare button on Account tab");
  await toggle("Convert Comparison");
  await sleep(200);
  check("master switch removes everything", !(await P(`!!document.querySelector('.bvplus-convert-best, .bvplus-convert-worst, .bvplus-compare-row')`)));
  const calls = await ev(ss, "__priceCalls.length");
  results.push("      price requests made: " + calls);

  // --- Session tracker
  await send("Page.enable", {}, ps);
  const sess = (sel) => P(`document.querySelector('.section.bvplus .bvplus-session ${sel}')?.textContent ?? null`);
  const coinLine = (coin, root = ".section.bvplus") => P(`(() => { const d = [...document.querySelectorAll('${root} .bvplus-session-coin')].find(d => d.dataset.coin === '${coin}'); return d ? [...d.querySelector('summary').children].map(c => c.textContent).join(' ') : null })()`);
  const sessBtn = (label) => P(`[...document.querySelectorAll('.section.bvplus .bvplus-session button')].find(b => b.textContent === '${label}').click(), true`);
  await ev(ss, "chrome.storage.local.remove(['session', 'sessionPop']).then(() => true)");
  await send("Page.reload", {}, ps);
  for (let i = 0; i < 40 && !(await P("!!document.querySelector('.section.bvplus .bvplus-session')")); i++) await sleep(250);
  check("session tracker shown, not started", (await sess(".bvplus-session-state")) === "Not started", await sess(".bvplus-session-state"));
  await P("mock.bet('dice', 'btc', 0.0005, 0, 0, 100); true"); // before Start: never counted
  await sleep(1200);
  await sessBtn("Start");
  await sleep(300);
  check("Start runs it", (await sess(".bvplus-session-state")).startsWith("Running · 0:00:0"), await sess(".bvplus-session-state"));
  await P("mock.bet('dice', 'btc', 0.0001, 0, 0.000198, 101); mock.bet('keno', 'tok', 0.00001, 0, 0, 50); mock.bet('dice', 'ltc', 0.01, 0, 0, 102); mock.bet('slot', 'tok', 0.0000009, 20, 0.0000054, 7); true");
  await sleep(1800);
  check("a coin's bets, wagered and profit (earlier bets left out)", (await coinLine("btc")) === "BTC 1 bet 0.0001 wagered +0.000098", await coinLine("btc"));
  check("a loss shows as one", (await coinLine("ltc")) === "LTC 1 bet 0.01 wagered −0.01", await coinLine("ltc"));
  check("TOK kept apart, in tokens, lines counted", (await coinLine("tok")) === "TOK 2 bets 2,800 wagered −2,260", await coinLine("tok"));
  check("TOK under its own heading", await P("!!document.querySelector('.section.bvplus .bvplus-session-tokhead + .bvplus-session-coins [data-coin=tok]')"));
  await P("document.querySelector('.section.bvplus [data-coin=tok]').open = true; true");
  const games = await P("[...document.querySelectorAll('.section.bvplus [data-coin=tok] .bvplus-session-game')].map(g => [...g.children].map(c => c.textContent).join(' '))");
  check("breakdown by game", JSON.stringify(games) === JSON.stringify(["Slot 1 bet 1,800 wagered −1,260", "Keno 1 bet 1,000 wagered −1,000"]), JSON.stringify(games));
  await sleep(800);
  // 0.000098 BTC × 45,373 − 0.01 LTC × 41.72 = 4.0294 USD = 0.0000888 BTC
  check("combined profit/loss in BTC", /^\+0\.0000888\d* $/.test(await sess(".bvplus-session-total")), await sess(".bvplus-session-total"));
  const localCur = await ev(ss, "chrome.storage.local.get('priceCurrency').then(v => v.priceCurrency || 'USD')");
  await ev(ss, "chrome.storage.local.set({ priceCurrency: 'USD' }).then(() => true)");
  await sleep(800);
  await P("(() => { const s = document.querySelector('.section.bvplus .bvplus-session-unit'); s.value = 'USD'; s.dispatchEvent(new Event('change')); return true })()");
  await sleep(300);
  check("…or in your currency", (await sess(".bvplus-session-total")) === "+$4.03 ", await sess(".bvplus-session-total"));
  await ev(ss, `chrome.storage.local.set({ priceCurrency: '${localCur}' }).then(() => true)`);
  check("expanded breakdown stays open as totals update", await P("document.querySelector('.section.bvplus [data-coin=tok]').open"));
  await send("Page.reload", {}, ps);
  for (let i = 0; i < 40 && !(await P("!!document.querySelector('.section.bvplus .bvplus-session')")); i++) await sleep(250);
  await P("mock.betFromServer('dice', 'btc', 0.0001, 0, 0.000198, 101); true"); // the same bet, seen again after the reload
  await sleep(1500);
  check("still running after a reload, nothing counted twice", (await sess(".bvplus-session-state")).startsWith("Running") && (await coinLine("btc")) === "BTC 1 bet 0.0001 wagered +0.000098", (await sess(".bvplus-session-state")) + " / " + (await coinLine("btc")));
  await sessBtn("Stop");
  await sleep(300);
  await P("mock.bet('dice', 'btc', 0.0001, 0, 0, 103); true");
  await sleep(1500);
  check("stopped: bets aren't counted", (await sess(".bvplus-session-state")).startsWith("Stopped") && (await coinLine("btc")) === "BTC 1 bet 0.0001 wagered +0.000098", (await coinLine("btc")));
  await sessBtn("Start");
  await P("mock.bet('dice', 'btc', 0.0002, 0, 0.0004, 104); true");
  await sleep(1500);
  check("started again: counts on from there", (await coinLine("btc")) === "BTC 2 bets 0.0003 wagered +0.000298", await coinLine("btc"));
  await sessBtn("Reset");
  check("Reset asks first, in our own popup", /go back to zero/.test(await P("document.querySelector('.bvplus-modal-box')?.textContent || ''")));
  await P("document.querySelector('.bvplus-modal-ok').click(), true");
  await sleep(400);
  check("Reset clears the totals and keeps running", (await coinLine("btc")) === null && (await sess(".bvplus-session-state")).startsWith("Running · 0:00:0"), (await coinLine("btc")) + " / " + (await sess(".bvplus-session-state")));
  // Pop-out window: opens, drags, closes.
  await sessBtn("Pop out");
  await sleep(300);
  check("pops out into its own window", await P("!!document.querySelector('.bvplus-session-pop .bvplus-session')"));
  const before = await P("(() => { const r = document.querySelector('.bvplus-session-pophead').getBoundingClientRect(); return [r.x + 40, r.y + 10] })()");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: before[0], y: before[1], button: "left", clickCount: 1 }, ps);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: before[0] - 200, y: before[1] - 150, button: "left", buttons: 1 }, ps);
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: before[0] - 200, y: before[1] - 150, button: "left", clickCount: 1 }, ps);
  await sleep(300);
  const after = await P("(() => { const r = document.querySelector('.bvplus-session-pophead').getBoundingClientRect(); return [r.x + 40, r.y + 10] })()");
  check("the window can be dragged", Math.round(before[0] - after[0]) === 200 && Math.round(before[1] - after[1]) === 150, JSON.stringify([before, after]));
  check("…and resized (CSS resize)", (await P("getComputedStyle(document.querySelector('.bvplus-session-pop')).resize")) === "both");
  check("place remembered", (await ev(ss, "chrome.storage.local.get('sessionPop').then(v => v.sessionPop.open && Math.round(v.sessionPop.x))")) === Math.round(after[0] - 40));
  await P("document.querySelector('.bvplus-session-close').click(), true");
  await sleep(200);
  check("closes", !(await P("!!document.querySelector('.bvplus-session-pop')")) && (await ev(ss, "chrome.storage.local.get('sessionPop').then(v => v.sessionPop.open)")) === false);
  // Its own small browser window.
  await sessBtn("Stop");
  await P("mock.bet('dice', 'btc', 0.001, 0, 0, 300); true"); // made while stopped
  await sleep(1500);
  await sessBtn("Window");
  let win;
  for (let i = 0; i < 30 && !win; i++) {
    win = (await send("Target.getTargets")).result.targetInfos.find((t) => t.url.endsWith("/src/tracker.html"));
    if (!win) await sleep(200);
  }
  check("Window opens the tracker in its own window", !!win, win?.url);
  if (win) {
    const ws2 = await attach(win);
    const W = (e) => ev(ws2, e);
    for (let i = 0; i < 20 && !(await W("!!document.querySelector('.bvplus-session-state')")); i++) await sleep(200);
    check("…showing the same session", (await W("document.querySelector('.bvplus-session-state').textContent")).startsWith("Stopped"), await W("document.querySelector('.bvplus-session-state')?.textContent"));
    check("…without the Pop out and Window buttons", JSON.stringify(await W("[...document.querySelectorAll('.bvplus-session-buttons button')].map(b => b.textContent)")) === '["Start","Reset"]');
    await W("[...document.querySelectorAll('.bvplus-session-buttons button')].find(b => b.textContent === 'Start').click(), true");
    await sleep(300);
    await P("mock.bet('dice', 'btc', 0.0002, 0, 0.0004, 301); true");
    await sleep(1600);
    const wl = await W("(() => { const d = document.querySelector('.bvplus-session-coin[data-coin=btc]'); return d ? [...d.querySelector('summary').children].map(c => c.textContent).join(' ') : null })()");
    check("Start in the window: only later bets count, and it updates live", wl === "BTC 1 bet 0.0002 wagered +0.0002", wl);
    check("…and the Bitvest tab agrees", (await coinLine("btc")) === wl, await coinLine("btc"));
    await sessBtn("Window");
    await sleep(800);
    const wins = (await send("Target.getTargets")).result.targetInfos.filter((t) => t.url.endsWith("/src/tracker.html")).length;
    check("Window again brings the same one forward", wins === 1, String(wins));
    await send("Target.closeTarget", { targetId: win.targetId });
  }
  await sessBtn("Stop");

  // --- Silent alerts note: normal in Edge, greyed out with a note in Firefox
  const silent = () => P(`(()=>{const r=[...document.querySelectorAll('.bvplus-setting')].find(r=>r.querySelector('.bvplus-setting-label').textContent==='Silent alerts');return r&&{disabled:r.querySelector('input').disabled,hint:r.querySelector('.bvplus-setting-hint').textContent}})()`);
  let sr = await silent();
  check("Silent alerts usable in Edge", sr && !sr.disabled && !/Firefox/.test(sr.hint), JSON.stringify(sr));
  await send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0" }, ps);
  await send("Page.reload", {}, ps);
  for (let i = 0; i < 30 && !(await P("!!document.querySelector('[data-tab=bvplus]')")); i++) await sleep(200);
  sr = await silent();
  check("Silent alerts greyed out with a note in Firefox", sr && sr.disabled && /Not available in Firefox/.test(sr.hint), JSON.stringify(sr));

  console.log(results.join("\n"));
  // SHOT=path.png saves a picture of the Plus panel, groups open, for a look.
  if (process.env.SHOT) {
    await P(`(()=>{document.querySelector('[data-tab=bvplus]').click();document.querySelectorAll('.bvplus-cat:not(.bvplus-open) > .bvplus-cat-head').forEach(h=>h.click());document.querySelectorAll('.bvplus-group').forEach(g=>{if(g.querySelector('.bvplus-group-children').hidden)g.querySelector('.bvplus-caret').click()});return true})()`);
    await sleep(300);
    const r = await P(`(()=>{const b=document.querySelector('.section.bvplus').getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:Math.min(b.height,2400)}})()`);
    await send("Emulation.setDeviceMetricsOverride", { width: 1300, height: Math.ceil(r.y + r.height + 20), deviceScaleFactor: 1, mobile: false }, ps);
    const shot = await send("Page.captureScreenshot", { format: "png", clip: { ...r, scale: 1 }, captureBeyondViewport: true }, ps);
    require("fs").writeFileSync(process.env.SHOT, Buffer.from(shot.result.data, "base64"));
  }

  finish(false);
})().catch((e) => { console.log(results.join("\n")); console.error("DRIVER ERROR", e); process.exit(1); });
