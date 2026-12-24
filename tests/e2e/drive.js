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
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    // Accept confirm() dialogs (e.g. the session tracker's Reset).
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
  await ev(ss, `globalThis.__alerts = []; chrome.notifications.create = (id, options) => { __alerts.push({ id, options }); return Promise.resolve(id); }; true`);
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

  for (let i = 0; i < 40 && !(await P("!!document.querySelector('[data-tab=bvplus]')")); i++) await sleep(250);
  check("Plus tab injected", await P("!!document.querySelector('[data-tab=bvplus]')"));

  // PART=hover runs only the values-on-hover checks (run.sh starts both parts).
  if (process.env.PART === "hover") {
    await require("./hover.js")({ P, ev, ss, ps, send, check, sleep });
    finish();
  }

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

  const rows = await P(`[...document.querySelectorAll('.section.bvplus .bvplus-heading, .section.bvplus .bvplus-setting-label')].map(e=>e.textContent)`);
  results.push("      panel: " + rows.join(" | "));
  const at = (name) => rows.indexOf(name);
  check("Convert Comparison sits in Settings, just above its options",
    at("Convert Comparison") > at("Settings") &&
    rows.slice(at("Convert Comparison"), at("Convert Comparison") + 5).join("|") === "Convert Comparison|Highlight best convert|Compare button on Account tab|Price source|Currency",
    rows.join(" | "));

  check("chat features have their own Chat utilities section",
    at("Chat utilities") > at("Utilities") && at("Chat utilities") < at("Settings") &&
    ["Friend online alerts", "Chat watch", "PM notifications", "Tip & rain alerts"].every((n) => at(n) > at("Chat utilities") && at(n) < at("Settings")) &&
    at("Quest Auto-Start") < at("Chat utilities") && at("Faucet alerts") < at("Chat utilities"),
    rows.join(" | "));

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
  check("menu item for non-friend", (await P("document.querySelector('.bvplus-cm-item')?.textContent")) === "Watch", await P("document.querySelector('.bvplus-cm-item')?.textContent"));
  await P("document.querySelector('.bvplus-cm-item').click()");
  await sleep(150);
  check("menu item adds Promo to chat watch", (await statusOf("Chat watch")) === "Watching 1 user.", await statusOf("Chat watch"));
  check("menu closes after click", (await P("document.querySelector('.contextMenu').style.display")) === "none");
  check("menu click never reaches the site's menu handler", (await P("siteLeaks.length")) === 0, await P("siteLeaks.join()"));
  await P("mock.openMenu('[TIP] Kody')");
  await sleep(150);
  check("menu tooltip says online alerts for friend", (await P("hintOf(document.querySelector('.bvplus-cm-item'))")) === "Stop online alerts for Kody", await P("hintOf(document.querySelector('.bvplus-cm-item'))"));
  check("menu item for friend (with [TIP] prefix)", (await P("document.querySelector('.bvplus-cm-item')?.textContent")) === "Unwatch", await P("document.querySelector('.bvplus-cm-item')?.textContent"));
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
  await send("Target.closeTarget", { targetId: other });
  await send("Target.activateTarget", { targetId: page.targetId });
  await P("window.dispatchEvent(new Event('focus'))");
  await sleep(1200);
  check("toolbar count clears on return", (await toolbar()) === "", await toolbar());
  check("flashing stops on return", (await P("document.title")) === "Bitvest Mock" && !(await P(`(document.querySelector('link[rel~=icon]')?.href||'').includes('e53935')`)), await P("document.title"));

  // --- Turning off injections
  await toggle("Eye icons in Friends list");
  await sleep(100);
  check("eye icons switch off", (await P("document.querySelectorAll('.bvplus-eye').length")) === 0);
  check("rows go back to 3-icon layout", (await P("document.querySelectorAll('.bvplus-has-eye').length")) === 0);
  await toggle("Right-click menu item");
  await sleep(100);
  check("menu item switches off", !(await P("!!document.querySelector('.bvplus-cm-item')")));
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
  check("faucet group sits after the quest rows", faucetRows.slice(fq, fq + 12).join("|") === "Quest Auto-Start|Quest chain alarm|Warn when under|Alarm sound|Quest assist|Custom rows|Faucet alerts|Faucet ready alert|Faucet full-size alert|Highlight Rewards tab|Alert sound|Not while over 200 TOK", faucetRows.join(" | "));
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
  check("Play it button shown with a sound picked", !(await P(`[...${group("Faucet alerts")}.querySelectorAll('.bvplus-link-button')].find(b=>b.textContent==='Play it').hidden`)));
  await setSelect("Alert sound", "none");
  check("Play it button hidden with No sound", await P(`[...${group("Faucet alerts")}.querySelectorAll('.bvplus-link-button')].find(b=>b.textContent==='Play it').hidden`));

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
  check("caret collapses the group", await P(`${group("Faucet alerts")}.querySelector('.bvplus-group-children').hidden`) && (await P(`${group("Faucet alerts")}.querySelector('.bvplus-caret').getAttribute('aria-expanded')`)) === "false");
  check("open groups are remembered", (await ev(ss, "chrome.storage.local.get('panelOpen').then(v => v.panelOpen.faucetAlerts)")) === false);
  check("Convert Comparison and PM notifications are groups too", await P(`!!(${group("Convert Comparison")} && ${group("PM notifications")})`));
  await forget();
  await clearNotes();

  // --- Alpha notice and bug report
  check("alpha notice heads the panel", await P("document.querySelector('.section.bvplus > .title').nextElementSibling.classList.contains('bvplus-alpha')"));
  check("alpha notice wording", (await P("document.querySelector('.bvplus-alpha').textContent")) === "Alpha: All features are new and performance is not guaranteed. Everything should be working. If you encounter a bug, use the report button above to let the dev know. Bitvest Plus is presented as-is and its developer takes no responsibility for losses incurred.", await P("document.querySelector('.bvplus-alpha').textContent"));
  check("unofficial notice is the last thing in the panel", await P("(() => { const d = document.querySelector('.section.bvplus').lastElementChild; return d.classList.contains('bvplus-disclaimer') && d.textContent === \"Bitvest Plus is an unofficial, fan-made extension. It isn't made by, endorsed by or affiliated with Bitvest.\" })()"));
  check("Report a bug is a bug icon in the title bar, left of GitHub", await P("(() => { const b = document.querySelector('.bvplus-corner > .bvplus-bug-report'); return !!b && b.nextElementSibling.classList.contains('bvplus-github') && !!b.querySelector('svg') && !document.querySelector('.bvplus-alpha button') })()"));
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
      clickable: icons.length === 4 && icons.every((i, n) => i.contains(document.elementFromPoint(boxes[n].x + boxes[n].width / 2, boxes[n].y + boxes[n].height / 2))),
      off: Math.abs((name.left + name.right) / 2 - (bar.left + bar.right) / 2),
    };
    was === null ? s.removeAttribute("style") : s.setAttribute("style", was);
    t.removeAttribute("style");
    return out;
  })()`);
  for (const [w, font, h] of [[325, 24, 40], [340, 24, 40], [355, 24, 40], [490, 24, 40], [591, 40, 80]]) {
    const b = await titleBar(w, font, h);
    check(`title bar at ${w}px: title whole, clear of four clickable icons`, b.whole && b.apart && b.inside && b.clickable, JSON.stringify(b));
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
  check("Quest Auto-Start off by default", (await questStatus()) === "Off", await questStatus());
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
  check("finds a replaced timer and reads H:MM:SS", (await questStatus()).startsWith("Next quests in 1:02:30."), await questStatus());
  await P("mock.setQuestTimer('0:00:30'); true");
  await sleep(200);
  check("30 seconds left isn't ready yet", (await starts()) === 2 && (await questStatus()).startsWith("Next quests in 0:00:30."), await questStatus());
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
  await P("mock.setQuestBreak('35:59'); true");
  await sleep(200);
  check("a new set started: safe again", !(await redTab()) && (await chainStatus()).startsWith("Chain safe."), await chainStatus());
  await P("mock.setQuestBreak('0:40'); true");
  await sleep(200);
  await toggle("Quest chain alarm");
  await sleep(200);
  check("switched off: no glow", !(await redTab()) && (await chainStatus()) === "Off", await chainStatus());
  await toggle("Quest chain alarm");
  await P("mock.setQuestRows(['complete', 'complete', 'complete', 'complete', 'complete']); mock.setQuestTimer('5:00'); mock.setQuestBreak('35:00'); true");

  // --- Recent alerts
  const logLines = () => P("[...document.querySelectorAll('.bvplus-alert-entry')].map(e => e.querySelector('b').textContent + ' | ' + e.querySelector('small').textContent)");
  const firstChain = (await logLines()).find((l) => l.startsWith("Quest chain at risk"));
  check("Recent alerts lists the chain alarm, its feature and its sounds", firstChain === "Quest chain at risk | Quest chain alarm · with Bell sound" + ((await ev(ss, "chrome.storage.local.get('alertSilent').then(v => !!v.alertSilent)")) ? "" : " + Windows alert sound"), JSON.stringify((await logLines()).slice(0, 4)));
  check("…with what it said", await P("[...document.querySelectorAll('.bvplus-alert-entry')].some(e => e.textContent.includes('Start your next quests within 50 minutes'))"));
  check("newest first", (await logLines())[0].startsWith("Quest chain at risk"), (await logLines())[0]);
  await P("[...document.querySelectorAll('.bvplus-alerts .bvplus-link-button')].find(b => b.textContent === 'Clear').click(), true");
  await sleep(200);
  check("Clear empties it", (await logLines()).length === 0 && !(await P("document.querySelector('.bvplus-alert-empty').hidden")));

  // --- "Bitvest changed" warnings
  const openPlus = () => P("document.querySelector('[data-tab=bvplus]').click(), true");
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
  await sleep(300);
  check("RainBot's chat rain naming you alerts with your amount", (await moneyAlerts()).at(-1) === "You won 9,991 TOK in the rain", JSON.stringify(await moneyAlerts()));
  await P("mock.chat(1, 9006, 'RainBot', '<b class=\"no-flag\">☔🌧️ @denny27 won 26,965, @anel 9,991, @huu78 6,326, @ffison 4,4</b>')");
  await sleep(300);
  check("a rain without your name: quiet by default", (await moneyAlerts()).length === 3, JSON.stringify(await moneyAlerts()));
  await toggle("Every rain in chat");
  await P("mock.chat(1, 9007, 'RainBot', '<b class=\"no-flag\">☔🌧️ @denny27 won 26,965, @anel 9,991, @huu78 6,326, @ffison 4,4</b>')");
  await sleep(300);
  check("…or an alert that says the list may be cut short", (await moneyAlerts()).at(-1) === "Rain in chat" && (await ev(ss, "__alerts.at(-1).options.message")).includes("cut the list short"), JSON.stringify(await moneyAlerts()));
  await toggle("Every rain in chat");
  await toggle("Tip & rain alerts");
  await P("mock.pm(9008, '[TIP] Bob', 'Tipped you 1 DOGE!')");
  await sleep(300);
  check("with the switch off, tips go back to PM alerts", (await pmAlertCount()) === 1 && (await moneyAlerts()).length === 4, (await pmAlertCount()) + " / " + JSON.stringify(await moneyAlerts()));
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
  check("no dot on the Plus tab", !(await P("document.querySelector('[data-tab=bvplus]').classList.contains('bvplus-update-dot')")));
  await ev(ss, `__remoteVersion = '${newer}'; true`);
  await checkNow();
  check("newer version: notice at the top of the panel", !(await P("document.querySelector('.bvplus-update').hidden")) && (await P("document.querySelector('.bvplus-update').textContent")).startsWith(`Update available: Bitvest Plus ${newer} (you have ${mine})`), await P("document.querySelector('.bvplus-update').textContent"));
  check("notice sits above Utilities", await P("document.querySelector('.bvplus-update').nextElementSibling.textContent === 'Utilities'"));
  check("download link is the GitHub zip", (await P("document.querySelector('.bvplus-update-download').href")) === "https://github.com/CttCJim/bitvest-plus/archive/refs/heads/main.zip");
  check("dot on the Plus tab", await P("document.querySelector('[data-tab=bvplus]').classList.contains('bvplus-update-dot')"));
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
  const calls2 = await ev(ss, "__updateCalls");
  await toggle("Check for updates");
  await sleep(300);
  check("switch back on shows the saved answer without asking GitHub", (await ev(ss, "__updateCalls")) === calls2 && !(await P("document.querySelector('.bvplus-update').hidden")));
  await ev(ss, `__remoteVersion = '${mine}'; __remoteStatus = 0; true`);
  await checkNow();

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
  check("confirmed tip sends one thank-you PM to both", JSON.stringify(await pms()) === JSON.stringify(["/pm CttCJim,DarkneSS I just tipped you 0.0001 BTC from Bitvest Plus!"]), JSON.stringify(await pms()));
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
  check("…sent by itself as one line, never as a chat command", (await pms()).at(-1) === "/pm CttCJim,DarkneSS Thanks for Quest assist!", JSON.stringify(await pms()));
  await tipForm();
  check("…and remembered for the next tip", (await P(`${tipNote(".bvplus-tip-mode")}.value`)) === "custom" && (await P(`${tipNote(".bvplus-tip-text")}.value`)) === "  /Thanks for   Quest assist!  ");
  await P(`(()=>{const t=${tipNote(".bvplus-tip-text")};t.value='   ';t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  await P("sendTip({ success: true, msg: 'Tip sent' })");
  await sleep(300);
  check("an empty own message sends the default one", (await pms()).at(-1) === "/pm CttCJim,DarkneSS I just tipped you 0.0001 BTC from Bitvest Plus!", JSON.stringify(await pms()));
  await ev(ss, "chrome.storage.local.set({ tipThanksMode: 'default', tipThanksText: '' }).then(() => true)");
  await P("document.getElementById('modal-back').style.display='none'");

  await P("document.body.classList.remove('logged-in'); document.querySelector('.bvplus-tip').click()");
  await sleep(200);
  check("logged out: asks you to log in, sends nothing", /Log in to Bitvest/.test(await P("document.querySelector('.bvplus-modal-box')?.textContent || ''")) && (await P("chatCommands.length")) === 11, await P("chatCommands.join(' | ')"));
  await P("document.querySelector('.bvplus-modal-ok').click(); document.body.classList.add('logged-in')");
  check("title-bar buttons have hover text, shown below them", JSON.stringify(await P("[...document.querySelectorAll('.bvplus-corner > *')].map(b => [hintOf(b), b.dataset.placement])")) === JSON.stringify([["Report a bug (starts a PM to DarkneSS in chat; you write it and send it)", "bottom"], ["Bitvest Plus on GitHub", "bottom"], ["Support CttCJim on Patreon", "bottom"], ["Tip the author (opens Bitvest's tip form for DarkneSS)", "bottom"]]), JSON.stringify(await P("[...document.querySelectorAll('.bvplus-corner > *')].map(b => [hintOf(b), b.dataset.placement])")));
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

  // --- Quest assist
  const assistBtns = () => P("[1,2,3,4,5].map(n => document.querySelector(`.quest-${n} .bvplus-assist`)?.textContent ?? null)");
  const has = (o, sub) => !!o && Object.entries(sub).every(([k, v]) => JSON.stringify(o[k]) === JSON.stringify(v));
  const autoStartsNow = () => P("JSON.stringify(autoStarts)").then((j) => JSON.parse(j));
  const modalText = () => P("document.querySelector('.bvplus-modal-box')?.textContent ?? null");
  const btcWarning = () => P("!!document.querySelector('.bvplus-modal-box .bvplus-assist-btc')");
  const modalBtn = (cls) => P(`document.querySelector('.bvplus-modal-box ${cls}').click(), true`);
  await P(`mock.setQuestList([["Winning bets on Dice", "12 / 42", "incomplete"], ["Roll a 2 or lower on Dice", "0 / 5", "incomplete"], ["Satoshis bet", "0 / 8862", "incomplete"], ["Win at 9x or higher on Foo", "0 / 9", "incomplete"], ["Roll a 98 or higher on Dice", "3 / 3", "complete"]]); true`);
  await sleep(300);
  check("Assist on quests with a setup, nothing on others or done ones", JSON.stringify(await assistBtns()) === JSON.stringify(["Assist", "Assist", "Assist", null, null]), JSON.stringify(await assistBtns()));
  await P("document.querySelector('.quest-1 .bvplus-assist').click(), true");
  await sleep(150);
  check("the popup says what it will set", /Dice, in TOK.*1 TOK, no increase.*98\.8%.*High.*stops after 30 wins/s.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-cancel");
  await sleep(200);
  check("Cancel starts nothing", (await autoStartsNow()).length === 0);
  await P("document.querySelector('.quest-1 .bvplus-assist').click(), true");
  await sleep(150);
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 20 && !(await autoStartsNow()).length; i++) await sleep(150);
  const s1 = (await autoStartsNow())[0];
  check("a TOK run starts with no BTC warning", !!s1 && !(await btcWarning()));
  check("Start sets Dice, TOK, 1 TOK, 98.8% High, stop after 30 wins, and clears leftovers", has(s1, { game: "dice", currency: "tokens", chance: "98.8", start: "1", row: "high", win: "", loss: "", win_def: "profit", games: "", wins: "30", losses: "", bits: "1" }), JSON.stringify(s1));
  await sleep(200);
  check("its button shows it's running", (await assistBtns())[0] === "Assisting…", JSON.stringify(await assistBtns()));
  await P("document.querySelector('.quest-2 .bvplus-assist').click(), true");
  await sleep(150);
  await modalBtn(".bvplus-modal-ok");
  await sleep(400);
  check("no second start while an Auto-Bet runs", (await autoStartsNow()).length === 1 && /already running/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");
  await clearNotes();
  await P("mock.setQuestState(1, 'complete'); true");
  await sleep(900);
  check("stops its Auto-Bet the moment the quest turns complete", (await P("autoStops")) === 1 && (await assistBtns())[0] === null, (await P("autoStops")) + " " + JSON.stringify(await assistBtns()));
  check("…and says so", (await ev(ss, "__alerts.filter(a => a.id === 'bvplus:assist').map(a => a.options.message)")).some((m) => m.includes("Winning bets on Dice: done")));
  await P("document.querySelector('.quest-2 .bvplus-assist').click(), true");
  await sleep(150);
  await P("(() => { const s = document.querySelector('.bvplus-modal-box .bvplus-assist-coin'); s.value = 'bitcoins'; s.dispatchEvent(new Event('change')); return true })()");
  check("BTC option: 1 satoshi a bet", /in BTC.*0\.00000001 BTC \(1 satoshi\).*98%.*High.*stops after 5 losses/s.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");
  await sleep(400);
  check("BTC asks once more, naming the quest and the bet", (await btcWarning()) && /Roll a 2 or lower on Dice: 0\.00000001 BTC \(1 satoshi\) a game/.test(await modalText()) && (await autoStartsNow()).length === 1, await modalText());
  await modalBtn(".bvplus-modal-cancel");
  await sleep(600);
  check("…Cancel there starts nothing", (await autoStartsNow()).length === 1 && (await modalText()) === null && (await assistBtns())[1] === "Assist", await modalText());
  await P("document.querySelector('.quest-2 .bvplus-assist').click(), true");
  await sleep(150);
  await modalBtn(".bvplus-modal-ok"); // BTC is remembered from last time
  await sleep(150);
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 20 && (await autoStartsNow()).length < 2; i++) await sleep(150);
  const s2 = (await autoStartsNow())[1];
  check("…started in BTC at 0.00000001", s2 && s2.currency === "bitcoins" && s2.start === "0.00000001" && s2.chance === "98" && s2.row === "high" && s2.losses === "5", JSON.stringify(s2));
  await P("mock.autoFinish(); true");
  // it allows a moment for the quest to show complete
  for (let i = 0; i < 40 && (await assistBtns())[1] !== "Assist"; i++) await sleep(200);
  check("when Bitvest's own stop ends it, nothing more is clicked", (await P("autoStops")) === 1 && (await assistBtns())[1] === "Assist", (await P("autoStops")) + " " + JSON.stringify(await assistBtns()));
  check("the currency choice is remembered", (await ev(ss, "chrome.storage.local.get('questAssistCoin').then(v => v.questAssistCoin)")) === "bitcoins");
  await P("mock.autoRunMine(); mock.setQuestState(2, 'complete'); true");
  await sleep(900);
  check("never stops an Auto-Bet you started", (await P("autoStops")) === 1 && (await P("document.getElementById('auto-start-button').disabled")));
  await P("mock.autoFinish(); mock.setQuestState(2, 'incomplete'); window.mockCurrencyLocked = true; true");
  await sleep(300);
  await P("document.querySelector('.quest-2 .bvplus-assist').click(), true");
  await sleep(150);
  await P("(() => { const s = document.querySelector('.bvplus-modal-box .bvplus-assist-coin'); s.value = 'tokens'; s.dispatchEvent(new Event('change')); return true })()");
  await modalBtn(".bvplus-modal-ok");
  await sleep(3800);
  check("refuses to start if Bitvest won't switch to the chosen currency", (await autoStartsNow()).length === 2 && /didn't switch to TOK/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");
  await P("window.mockCurrencyLocked = false; true");
  await P("document.querySelector('.quest-3 .bvplus-assist').click(), true");
  await sleep(150);
  // TOK is picked here (just above), but this quest only counts BTC.
  check("Satoshis bet: 5 satoshis a bet in BTC even with TOK picked, with the cost", /in BTC \(this quest counts BTC only\).*5 satoshis a bet.*98\.8%.*1,773 bets.*about 89 satoshis on average/s.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");
  await sleep(400);
  check("…warns about BTC first", (await btcWarning()) && /Satoshis bet: 0\.00000005 BTC \(5 satoshis\) a game/.test(await modalText()) && (await autoStartsNow()).length === 2, await modalText());
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 25 && (await autoStartsNow()).length < 3; i++) await sleep(150);
  const sBet = (await autoStartsNow())[2];
  check("…confirmed: 1,773 bets of 0.00000005 BTC, no increase", has(sBet, { game: "dice", currency: "bitcoins", chance: "98.8", row: "high", start: "0.00000005", win: "", loss: "", games: "1773", wins: "" }), JSON.stringify(sBet));
  await P("mock.autoFinish(); true");
  for (let i = 0; i < 40 && (await assistBtns())[2] !== "Assist"; i++) await sleep(150);
  // Quest guide
  await P("document.querySelector('.bvplus-guide-open').click(), true");
  await sleep(150);
  const guidePick = (game, name) => P(`(() => { const g = document.querySelector('.bvplus-guide-game'); g.value = ${JSON.stringify(game)}; g.dispatchEvent(new Event('change')); const s = document.querySelector('.bvplus-guide-pick'); s.value = [...s.options].find(o => o.textContent === ${JSON.stringify(name)}).value; s.dispatchEvent(new Event('change')); return true })()`);
  const perGame = await P("(() => { const g = document.querySelector('.bvplus-guide-game'); return [...g.options].map(o => { g.value = o.value; g.dispatchEvent(new Event('change')); return [o.value, document.querySelectorAll('.bvplus-guide-pick option').length] }) })()");
  const typesListed = perGame.reduce((n, [, c]) => n + c, 0);
  check("Quest guide: pick a game, then one of its quests", perGame[0][0] === "Dice" && perGame.some(([g]) => g === "General") && perGame.every(([, c]) => c > 0), JSON.stringify(perGame));
  check("…every known quest type is there", typesListed >= 30, String(typesListed));
  check("…labels in their own column, so nothing wraps", await P("[...document.querySelectorAll('.bvplus-guide .bvplus-field > span')].every(s => s.getBoundingClientRect().height < 24)"));
  await guidePick("General", "Satoshis bet");
  check("…Satoshis bet can be tried there, in BTC", /counts BTC only/.test(await P("document.querySelector('.bvplus-guide-detail').textContent")) && !(await P("document.querySelector('.bvplus-guide-start').closest('.bvplus-field').hidden")));
  await guidePick("Keno", "Winning bets on Keno");
  check("…with the player's choice where a quest has one", (await P("document.querySelectorAll('.bvplus-guide .bvplus-assist-choice option').length")) === 2 && /Top\/Bottom mode.*Blue/s.test(await P("document.querySelector('.bvplus-guide-detail').textContent")));
  await guidePick("Dice", "Roll a 98 or higher on Dice");
  await P("(() => { const c = document.querySelector('.bvplus-guide-count'); c.value = '4'; c.dispatchEvent(new Event('input')); const s = document.querySelector('.bvplus-guide-coin, .bvplus-modal-box .bvplus-assist-coin'); s.value = 'tokens'; s.dispatchEvent(new Event('change')); return true })()");
  check("…with your own number", /Low.*stops after 4 losses/s.test(await P("document.querySelector('.bvplus-guide-detail').textContent")), await P("document.querySelector('.bvplus-guide-detail').textContent"));
  await P("document.querySelector('.bvplus-guide-start').click(), true");
  for (let i = 0; i < 20 && (await autoStartsNow()).length < 4; i++) await sleep(150);
  const s3 = (await autoStartsNow())[3];
  check("…and can start it to try it", s3 && s3.row === "low" && s3.losses === "4" && s3.currency === "tokens" && s3.start === "1", JSON.stringify(s3));
  await P("mock.autoFinish(); true");
  await sleep(900);
  // Run all
  const runAllShown = () => P("!!document.querySelector('.bvplus-runall-button')");
  await P(`mock.setQuestList([["Winning bets on Dice", "40 / 42", "incomplete"], ["Hit 25x or higher on Dice", "1 / 3", "incomplete"], ["Roll a 98 or higher on Dice", "0 / 2", "incomplete"], ["Win at 9x or higher on Foo", "0 / 9", "incomplete"]]); true`);
  await sleep(400);
  check("Run all shows with two or more assists", await runAllShown());
  await P("document.querySelector('.bvplus-runall-button').click(), true");
  await sleep(200);
  const order = await P("[...document.querySelectorAll('.bvplus-runall-item label')].map(l => l.textContent.trim())");
  check("…listing them stricter goals first, with what's left", JSON.stringify(order) === JSON.stringify(["Hit 25x or higher on Dice (2 to go)", "Roll a 98 or higher on Dice (2 to go)", "Winning bets on Dice (2 to go)"]), JSON.stringify(order));
  await P("document.querySelectorAll('.bvplus-runall-item input')[1].click(), true"); // untick the 98 one
  const before3 = (await autoStartsNow()).length;
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 20 && (await autoStartsNow()).length === before3; i++) await sleep(150);
  const r1 = (await autoStartsNow())[before3];
  check("Run all in TOK: no BTC warning", !!r1 && !(await btcWarning()));
  check("first: 25x on Dice (3.96% chance), stop after 2 wins", r1 && r1.chance === "3.96" && r1.wins === "2" && r1.row === "high", JSON.stringify(r1));
  check("Run all hides while it runs", !(await runAllShown()));
  await P(`(() => { document.querySelector('.quest-1-value').textContent = "41 / 42"; mock.setQuestState(2, 'complete'); return true })()`); // its 25x wins were winning bets too
  for (let i = 0; i < 30 && (await autoStartsNow()).length === before3 + 1; i++) await sleep(200);
  const r2 = (await autoStartsNow())[before3 + 1];
  check("then the next ticked one, reading its progress again (unticked one skipped)", r2 && r2.chance === "98.8" && r2.wins === "1", JSON.stringify(r2));
  await clearNotes();
  await P("mock.autoFinish(); mock.setQuestState(1, 'complete'); true");
  await sleep(1200);
  check("…and says when all are done", (await ev(ss, "__alerts.filter(a => a.id === 'bvplus:assist').map(a => a.options.message)")).some((m) => m === "Run all finished: 2 quests done."), JSON.stringify(await ev(ss, "__alerts.map(a => a.options.message)")));
  await P(`mock.setQuestList([["Hit 25x or higher on Dice", "0 / 3", "incomplete"], ["Winning bets on Dice", "0 / 5", "incomplete"]]); true`);
  await sleep(400);
  await P("document.querySelector('.bvplus-runall-button').click(), true");
  await sleep(200);
  const before4 = (await autoStartsNow()).length;
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 20 && (await autoStartsNow()).length === before4; i++) await sleep(150);
  await P("mock.autoFinish(); true"); // stopped, but the quest isn't complete
  await sleep(4500);
  check("an Auto-Bet that stops short cancels the rest", (await autoStartsNow()).length === before4 + 1 && /rest were cancelled/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");
  // Other games: purple rows, Keno boards, Plinko drops, Blackjack.
  const lastStart = async () => (await autoStartsNow()).slice(-1)[0];
  const startAssist = async (n, setup) => {
    const before = (await autoStartsNow()).length;
    await P(`document.querySelector('.quest-${n} .bvplus-assist').click(), true`);
    await sleep(150);
    if (setup) await P(`(() => { const s = document.querySelector('.bvplus-modal-box .bvplus-assist-choice'); s.value = ${JSON.stringify(setup)}; s.dispatchEvent(new Event('change')); return true })()`);
    const text = await modalText();
    await modalBtn(".bvplus-modal-ok");
    for (let i = 0; i < 25 && (await autoStartsNow()).length === before; i++) await sleep(150);
    return text;
  };
  const SLOT_50X = [0, 50, 70, 50, 50, 55, 0, 0, 0, 0, 50, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 50, 50, 50];
  const SLOT_PURPLE = [20, 20, 20, 20, 20, 20, 20, 20, 20, 21, 21, 21, 25, 25, 25, 25, 25, 25, 25, 25, 25, 24, 25, 25];
  const mySlotRow = await P("mock.row('slot')");
  await P(`mock.setQuestList([["Hit 50x or higher on Slots", "3 / 11", "incomplete"], ["Win 3+ of a kind payouts on Slots", "0 / 132", "incomplete"], ["Bits dropped", "0 / 430", "incomplete"], ["Winning bets on Keno", "5 / 25", "incomplete"], ["Hit 7x or higher on Bit Spin", "0 / 4", "incomplete"]]); true`);
  await sleep(400);
  check("Assist on Slots, Plinko, Keno and Bit Spin quests", JSON.stringify(await assistBtns()) === JSON.stringify(["Assist", "Assist", "Assist", "Assist", "Assist"]), JSON.stringify(await assistBtns()));
  let text = await startAssist(1);
  check("Slots 50x: the popup shows the purple row it sets, and that yours comes back", /1 line.*set to 0,50,70,50,50,55.*put back afterwards.*safety limit/s.test(text), text);
  let st = await lastStart();
  check("…a row Bitvest takes: 5 of an item never pays less than 4, nor 4 less than 3", st.purple.length === 24 && st.purple.every((v, i) => i % 3 === 0 || Number(v) >= Number(st.purple[i - 1])), JSON.stringify(st.purple));
  check("…sets that row, Purple, 1 line, a Games-to-play safety limit", has(st, { game: "slot", row: "purple", bits: "1", purple: SLOT_50X, currency: "tokens", start: "1" }) && Number(st.games) > 400, JSON.stringify(st));
  await P("mock.setQuestState(1, 'complete'); true");
  await sleep(1500);
  check("…and puts your own purple row back once it's done", (await P("autoStops")) >= 2 && JSON.stringify(await P("mock.row('slot')")) === JSON.stringify(mySlotRow), JSON.stringify(await P("mock.row('slot')")));
  text = await startAssist(2);
  st = await lastStart();
  check("3+ of a kind: Bitvest's default purple row, 20 lines", /20 lines \(20 TOK a spin\)/.test(text) && has(st, { game: "slot", row: "purple", bits: "20", purple: SLOT_PURPLE }), JSON.stringify(st));
  await P("mock.autoFinish(); true");
  await sleep(4200);
  check("…row put back even when it stops short", JSON.stringify(await P("mock.row('slot')")) === JSON.stringify(mySlotRow) && /stopped before the quest was complete/.test(JSON.stringify(await ev(ss, "__alerts.map(a => a.options.message)"))));
  await startAssist(3);
  st = await lastStart();
  check("Bits dropped: Plinko, Teal, 32 bits a play, 14 plays for 430", has(st, { game: "bitdrop", row: "teal", bits: "32", games: "14" }), JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(3, 'complete'); true");
  await sleep(900);
  text = await startAssist(4, "fast");
  st = await lastStart();
  check("Winning bets on Keno, fastest: 2 spots marked, Teal, stop after 20 wins, break-evens not wins", /2 spots marked, Teal/.test(text) && has(st, { game: "keno", row: "teal", wins: "20", even: "loss", keno: { mode: "spot", marked: 2, top: false } }), JSON.stringify(st));
  await P("mock.autoFinish(); true");
  await sleep(4200);
  await startAssist(4, "cheap");
  st = await lastStart();
  check("…cheapest: Top/Bottom with the top half marked, Blue", has(st, { game: "keno", row: "blue", wins: "20", keno: { mode: "tb", marked: 0, top: true } }), JSON.stringify(st));
  await P("mock.autoFinish(); true");
  await sleep(4200);
  await startAssist(5);
  st = await lastStart();
  check("Bit Spin 7x: Orange, with a safety limit", has(st, { game: "bitspin", row: "orange" }) && Number(st.games) > 32, JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(5, 'complete'); true");
  await sleep(900);
  // Refusals: Keno board won't take it; Bitvest refuses the purple row.
  await P("window.mockKenoStuck = true; true");
  let n0 = (await autoStartsNow()).length;
  await P("document.querySelector('.quest-4 .bvplus-assist').click(), true");
  await sleep(150);
  await P("(() => { const s = document.querySelector('.bvplus-modal-box .bvplus-assist-choice'); s.value = 'fast'; s.dispatchEvent(new Event('change')); return true })()"); // the board is still set for Top/Bottom
  await modalBtn(".bvplus-modal-ok");
  await sleep(1500);
  check("refuses if the Keno board doesn't take the setup", (await autoStartsNow()).length === n0 && /Keno board didn't take/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");
  await P("window.mockKenoStuck = false; window.mockRowInvalid = true; mock.setQuestState(1, 'incomplete'); true");
  await sleep(300);
  await P("document.querySelector('.quest-1 .bvplus-assist').click(), true");
  await sleep(150);
  await modalBtn(".bvplus-modal-ok");
  await sleep(1500);
  check("refuses if Bitvest won't take the purple row, and puts yours back", (await autoStartsNow()).length === n0 && /didn't accept the Slots purple row/.test(await modalText()) && JSON.stringify(await P("mock.row('slot')")) === JSON.stringify(mySlotRow), await modalText());
  await modalBtn(".bvplus-modal-ok");
  await P("window.mockRowInvalid = false; true");
  // Custom rows: default rows only.
  await ev(ss, "chrome.storage.local.set({ questAssistRows: 'default' }).then(() => true)");
  await P("mock.setQuestState(2, 'incomplete'); true");
  await sleep(600);
  check("Default rows only: Slots 50x still has an Assist", (await assistBtns())[0] === "Assist" && (await assistBtns())[1] === "Assist", JSON.stringify(await assistBtns()));
  await startAssist(1);
  st = await lastStart();
  check("…on Green, leaving your purple row alone", has(st, { game: "slot", row: "green", bits: "1", purple: mySlotRow }), JSON.stringify(st));
  await P("mock.autoFinish(); true");
  for (let i = 0; i < 40 && (await assistBtns())[0] !== "Assist"; i++) await sleep(200);
  await startAssist(2);
  st = await lastStart();
  check("…and 3+ of a kind uses Orange, leaving your purple row alone", has(st, { game: "slot", row: "orange", purple: mySlotRow }), JSON.stringify(st));
  await P("mock.autoFinish(); true");
  await sleep(4200);
  await ev(ss, "chrome.storage.local.set({ questAssistRows: 'custom' }).then(() => true)");
  await P(`mock.setQuestList([["Blackjack hands played", "10 / 50", "incomplete"], ["Mark 10 numbers in Keno", "0 / 79", "incomplete"], ["Natural Blackjacks", "0 / 8", "incomplete"]]); true`);
  await sleep(400);
  await startAssist(1);
  st = await lastStart();
  check("Blackjack hands played: Games to play 40", has(st, { game: "blackjack", games: "40", start: "1" }), JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(1, 'complete'); true");
  await sleep(900);
  text = await startAssist(3);
  st = await lastStart();
  check("Natural Blackjacks: 1 hand in 21, a safety limit of 1,375 hands", /1 hand in 21.*1,375 only as a safety limit/s.test(text) && has(st, { game: "blackjack", games: "1375" }), text + " " + JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(3, 'complete'); true");
  await sleep(900);
  await startAssist(2);
  st = await lastStart();
  check("Mark 10 in Keno: Spot mode, 10 marked, Blue, 79 games", has(st, { game: "keno", row: "blue", games: "79", keno: { mode: "spot", marked: 10, top: false } }), JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(2, 'complete'); true");
  await sleep(900);
  // Roulette: the board cleared, 1 chip on each spot, Start Bet = the board's total.
  await P(`mockRoulette.place("5", 10); mock.setQuestList([["Win straight 7, 17 or 27 bets on Roulette", "2 / 30", "incomplete"], ["Win red or black bets on Roulette", "0 / 40", "incomplete"]]); true`);
  await sleep(400);
  check("Assist on both Roulette quests", JSON.stringify((await assistBtns()).slice(0, 2)) === JSON.stringify(["Assist", "Assist"]), JSON.stringify(await assistBtns()));
  text = await startAssist(1);
  st = await lastStart();
  check("7/17/27: the popup says it clears the board, 1 on each, Start Bet 3", /cleared, then 1 TOK on each of 7, 17 and 27 \(Start Bet 3 TOK.*stops after 28 wins/s.test(text), text);
  check("…and bets exactly that: 3 TOK, your chips gone, Stop after 28 wins", has(st, { game: "roulette", currency: "tokens", start: "3", wins: "28" }) && JSON.stringify(st.roulette) === JSON.stringify({ 7: 1, 17: 1, 27: 1 }), JSON.stringify(st));
  check("…leaving your chip choice as it was", (await P("document.querySelector('.game.roulette .chip.selected').dataset.int")) === "5");
  await P("mock.autoFinish(); mock.setQuestState(1, 'complete'); true");
  await sleep(900);
  text = await startAssist(2);
  st = await lastStart();
  check("Colour bets: 1 on Red and 1 on Black, Start Bet 2, even spins count as wins", /1 TOK on Red and 1 TOK on Black \(Start Bet 2 TOK/.test(text) && has(st, { game: "roulette", start: "2", wins: "40", even: "win" }) && Object.values(st.roulette).join() === "1,1" && Object.keys(st.roulette).every((k) => k.split(",").length === 18), text + " " + JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(2, 'complete'); true");
  await sleep(900);
  await P("mock.setQuestState(2, 'incomplete'); mockRoulette.stuck = true; true");
  for (let i = 0; i < 30 && (await assistBtns())[1] !== "Assist"; i++) await sleep(200);
  let nR = (await autoStartsNow()).length;
  await P("document.querySelector('.quest-2 .bvplus-assist').click(), true");
  await sleep(150);
  await modalBtn(".bvplus-modal-ok");
  await sleep(1200);
  check("refuses if the board doesn't take the chips", (await autoStartsNow()).length === nR && /Roulette board didn't take the chips/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-ok");
  await P("mockRoulette.stuck = false; mock.setQuestState(2, 'complete'); true");
  await sleep(900);
  // Mines: the board size, mine count and marked tiles set first; tiles only
  // ever clicked in Marked mode with no round open (elsewhere a click bets).
  const endMines = async (n) => {
    await P(`mock.autoFinish(); mock.setQuestState(${n}, 'complete'); true`);
    await sleep(900);
  };
  await P(`mockMines.marks = [3, 4]; mockMines.paint(); mock.setQuestList([["Clear a whole board on Mines", "1 / 4", "incomplete"], ["Win at 5x or higher on Mines", "0 / 12", "incomplete"], ["Mines rounds on a 5x5 board", "0 / 394", "incomplete"], ["Mines rounds on a 7x7 board", "10 / 210", "incomplete"], ["Winning rounds on Mines", "0 / 90", "incomplete"]]); true`);
  await sleep(400);
  check("Assist on the Mines quests", JSON.stringify(await assistBtns()) === JSON.stringify(["Assist", "Assist", "Assist", "Assist", "Assist"]), JSON.stringify(await assistBtns()));
  text = await startAssist(1);
  st = await lastStart();
  check("Clear a board: 3x3, 1 mine, all 8 safe tiles marked, stop after 3 wins", /3x3, 1 mine, Marked mode with 8 tiles marked.*1 round in 9.*stops after 3 cleared boards/s.test(text) && has(st, { game: "mines", currency: "tokens", start: "1", win_def: "profit", wins: "3", games: "", mines: { side: 3, mines: 1, tiles: 8 } }), text + " " + JSON.stringify(st));
  await endMines(1);
  text = await startAssist(2);
  st = await lastStart();
  check("5x on Mines: 7x7, 27 mines, 2 tiles, stop after 12 wins", /7x7, 27 mines.*2 tiles marked.*5\.014x.*stops after 12 wins/s.test(text) && has(st, { row: "purple", win_def: "profit", wins: "12", mines: { side: 7, mines: 27, tiles: 2 } }), text + " " + JSON.stringify(st));
  await endMines(2);
  await startAssist(3);
  st = await lastStart();
  check("5x5 rounds: Blue (1 mine), 1 tile, 394 games", has(st, { row: "blue", games: "394", wins: "", mines: { side: 5, mines: 1, tiles: 1 } }), JSON.stringify(st));
  await endMines(3);
  await startAssist(4);
  st = await lastStart();
  check("7x7 rounds: 1 mine (not Blue's 2), 1 tile, 200 games", has(st, { row: "purple", games: "200", mines: { side: 7, mines: 1, tiles: 1 } }), JSON.stringify(st));
  await endMines(4);
  await P("mockMines.loading = 1; true");
  await startAssist(5);
  st = await lastStart();
  check("Winning rounds: 7x7, 1 mine, stop after 90 wins (pressing again if Mines is still loading)", has(st, { wins: "90", games: "", win_def: "profit", mines: { side: 7, mines: 1, tiles: 1 } }), JSON.stringify(st));
  await endMines(5);
  await P(`mock.setQuestList([["Mines rounds played", "0 / 60", "incomplete"], ["Bet on Mines (TOK, satoshis if BTC is enabled)", "0.00K / 474.28K", "incomplete"], ["Win on Mines (TOK, satoshis if BTC is enabled)", "0.00K / 300.00K", "incomplete"]]); true`);
  await sleep(400);
  await startAssist(1);
  st = await lastStart();
  check("Mines rounds played: 60 games on the safest board", has(st, { games: "60", mines: { side: 7, mines: 1, tiles: 1 } }), JSON.stringify(st));
  await endMines(1);
  text = await startAssist(2);
  st = await lastStart();
  check("Bet on Mines: 200 TOK a round for 2,372 rounds, costing about 1.5%", /200 TOK a round.*2,372 rounds \(474,400 TOK wagered\).*about 7,35\d TOK on average, 1\.5%/s.test(text) && has(st, { currency: "tokens", start: "200", games: "2372", wins: "", mines: { side: 7, mines: 1, tiles: 1 } }), text + " " + JSON.stringify(st));
  await endMines(2);
  text = await startAssist(3);
  st = await lastStart();
  check("Win on Mines: 200 TOK a round, stops after 1,500 wins", /1,500 wins \(about 1,531 rounds\).*about 4,750 TOK on average/s.test(text) && has(st, { start: "200", wins: "1500", games: "", mines: { side: 7, mines: 1, tiles: 1 } }), text + " " + JSON.stringify(st));
  await endMines(3);
  // Refusals: a board that won't take the marks; a round left open.
  const refuseMines = async (setup) => {
    await P(`${setup}; mock.setQuestState(1, 'incomplete'); true`);
    for (let i = 0; i < 30 && (await assistBtns())[0] !== "Assist"; i++) await sleep(200);
    const n = (await autoStartsNow()).length;
    await P("document.querySelector('.quest-1 .bvplus-assist').click(), true");
    await sleep(150);
    await modalBtn(".bvplus-modal-ok");
    for (let i = 0; i < 50 && !/nothing was started|round open/.test((await modalText()) || ""); i++) await sleep(200);
    const out = { text: await modalText(), started: (await autoStartsNow()).length - n };
    await modalBtn(".bvplus-modal-ok");
    return out;
  };
  let no = await refuseMines("mockMines.stuck = true; mockMines.marks = []; mockMines.paint()");
  check("refuses if the Mines board doesn't take the setup", no.started === 0 && /Mines board didn't take the setup/.test(no.text), JSON.stringify(no));
  no = await refuseMines("mockMines.stuck = false; mockMines.open = true; mockMines.paint()");
  check("refuses while you have a Mines round open", no.started === 0 && /Mines round open/.test(no.text), JSON.stringify(no));
  check("…and never clicked a tile where that would bet", (await P("mockMines.bets")) === 0, String(await P("mockMines.bets")));
  await P("mockMines.open = false; mockMines.paint(); mock.setQuestState(1, 'complete'); true");
  await sleep(900);
  await P(`mock.setQuestList([["Games played", "65 / 165", "incomplete"]]); true`);
  await sleep(400);
  await startAssist(1);
  st = await lastStart();
  check("Games played: Dice at the top win chance, 100 games", has(st, { game: "dice", games: "100" }), JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(1, 'complete'); true");
  await sleep(900);
  // Wagering quests: a bet size to pick, with the cost it means.
  await P(`mock.setQuestList([["Bet satoshis or TOK on Dice", "0.00K / 1.01M", "incomplete"], ["Win satoshis or TOK on Dice", "0.00K / 644.30K", "incomplete"], ["Tokens bet", "0 / 5000", "incomplete"]]); true`);
  await sleep(400);
  check("Assist on the Dice bet and win quests and Tokens bet", JSON.stringify((await assistBtns()).slice(0, 3)) === JSON.stringify(["Assist", "Assist", "Assist"]), JSON.stringify(await assistBtns()));
  await P("document.querySelector('.quest-1 .bvplus-assist').click(), true");
  await sleep(150);
  text = await modalText();
  check("Bet on Dice: 1/1000 of the target a bet, with the average cost", /1,000 TOK a bet.*98\.8%.*1,010 bets.*1,010,000 TOK wagered.*about 10,100 TOK on average/s.test(text), text);
  await P("(() => { const b = document.querySelector('.bvplus-modal-box .bvplus-assist-bet'); b.value = '100'; b.dispatchEvent(new Event('input')); return true })()");
  await sleep(100);
  text = await modalText();
  check("…a smaller bet: more bets, same average, a narrower range", /100 TOK a bet.*10,100 bets.*about 10,100 TOK on average.*19 runs in 20 cost between 7,9\d\d TOK and 12,\d{3} TOK/s.test(text), text);
  let n0w = (await autoStartsNow()).length;
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 25 && (await autoStartsNow()).length === n0w; i++) await sleep(150);
  st = await lastStart();
  check("…started at 100 TOK a bet for 10,100 bets", has(st, { game: "dice", currency: "tokens", chance: "98.8", row: "high", start: "100", games: "10100", wins: "" }), JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(1, 'complete'); true");
  await sleep(900);
  text = await startAssist(2);
  st = await lastStart();
  check("Win on Dice: 500 TOK a bet, stops after 1,289 wins", /500 TOK a bet.*1,289 wins/s.test(text) && has(st, { game: "dice", start: "500", "wins": "1289", games: "" }), text + " " + JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(2, 'complete'); true");
  await sleep(900);
  await P("document.querySelector('.quest-3 .bvplus-assist').click(), true");
  await sleep(150);
  await P("(() => { const s = document.querySelector('.bvplus-modal-box .bvplus-assist-coin'); s.value = 'bitcoins'; s.dispatchEvent(new Event('change')); return true })()");
  await sleep(100);
  text = await modalText();
  n0w = (await autoStartsNow()).length;
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 25 && (await autoStartsNow()).length === n0w; i++) await sleep(150);
  st = await lastStart();
  check("…so there's no BTC warning", !(await btcWarning()));
  check("Tokens bet stays in TOK even with BTC picked", /in TOK \(this quest counts TOK only\).*5 TOK a bet/s.test(text) && has(st, { currency: "tokens", start: "5", games: "1000" }), text + " " + JSON.stringify(st));
  await ev(ss, "chrome.storage.local.set({ questAssistCoin: 'tokens' }).then(() => true)");
  await P("mock.autoFinish(); mock.setQuestState(3, 'complete'); true");
  await sleep(900);
  // Tokens won and Satoshis won: like Win on Dice, each in its own coin.
  await P(`mock.setQuestList([["Tokens won", "0 / 5000", "incomplete"], ["satoshis won", "500 / 8,500", "incomplete"], ["Winning bets on Dice", "0 / 5", "incomplete"]]); true`);
  await sleep(400);
  check("Assist on Tokens won and Satoshis won, whatever the case", JSON.stringify((await assistBtns()).slice(0, 2)) === JSON.stringify(["Assist", "Assist"]), JSON.stringify(await assistBtns()));
  const pickCoin = (c) => P(`(() => { const s = document.querySelector('.bvplus-modal-box .bvplus-assist-coin'); s.value = '${c}'; s.dispatchEvent(new Event('change')); return true })()`);
  await P("document.querySelector('.quest-1 .bvplus-assist').click(), true");
  await sleep(150);
  await pickCoin("bitcoins");
  text = await modalText();
  n0w = (await autoStartsNow()).length;
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 25 && (await autoStartsNow()).length === n0w; i++) await sleep(150);
  st = await lastStart();
  check("Tokens won: 5 TOK a bet, 1,000 wins, with the cost, in TOK even with BTC picked", /counts TOK only.*5 TOK a bet.*1,000 wins.*about 51 TOK on average.*19 runs in 20/s.test(text) && has(st, { game: "dice", currency: "tokens", chance: "98.8", row: "high", start: "5", win_def: "profit", wins: "1000", games: "" }), text + " " + JSON.stringify(st));
  check("…and no BTC warning", !(await btcWarning()));
  await P("mock.autoFinish(); mock.setQuestState(1, 'complete'); true");
  await sleep(900);
  await P("document.querySelector('.quest-2 .bvplus-assist').click(), true");
  await sleep(150);
  await pickCoin("tokens");
  text = await modalText();
  n0w = (await autoStartsNow()).length;
  await modalBtn(".bvplus-modal-ok");
  await sleep(400);
  check("Satoshis won: warns about BTC even with TOK picked", (await btcWarning()) && /satoshis won: 0\.00000005 BTC \(5 satoshis\) a game/.test(await modalText()) && (await autoStartsNow()).length === n0w, await modalText());
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 25 && (await autoStartsNow()).length === n0w; i++) await sleep(150);
  st = await lastStart();
  check("…confirmed: 5 satoshis a bet, 1,600 wins, in BTC", /counts BTC only.*Bet \(satoshis\)/s.test(text) && has(st, { game: "dice", currency: "bitcoins", chance: "98.8", row: "high", start: "0.00000005", win_def: "profit", wins: "1600", games: "" }), text + " " + JSON.stringify(st));
  await P("mock.autoFinish(); true");
  for (let i = 0; i < 40 && (await assistBtns())[1] !== "Assist"; i++) await sleep(150);
  // Run all with one BTC quest in it, TOK picked for the rest.
  const openAll = async () => { await P("document.querySelector('.bvplus-runall-button').click(), true"); await sleep(200); };
  n0w = (await autoStartsNow()).length;
  await openAll();
  await modalBtn(".bvplus-modal-ok");
  await sleep(400);
  text = await modalText();
  check("Run all with a BTC quest: warns, naming only that one", (await btcWarning()) && /satoshis won: 0\.00000005 BTC/.test(text) && !/Winning bets on Dice/.test(text), text);
  await modalBtn(".bvplus-modal-cancel");
  await sleep(600);
  check("…Cancel starts none of them", (await autoStartsNow()).length === n0w && (await P("!!document.querySelector('.bvplus-runall-button')")));
  await openAll();
  await P("[...document.querySelectorAll('.bvplus-runall-item')].find(i => /satoshis won/.test(i.textContent)).querySelector('input').click(), true");
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 25 && (await autoStartsNow()).length === n0w; i++) await sleep(150);
  st = await lastStart();
  check("…unticked, there's no warning", !(await btcWarning()) && (await autoStartsNow()).length === n0w + 1 && has(st, { currency: "tokens", wins: "5" }), JSON.stringify(st));
  await P("mock.autoFinish(); mock.setQuestState(3, 'complete'); true");
  await sleep(1500);
  await P("mock.setQuestState(3, 'incomplete'); true");
  await sleep(400);
  n0w = (await autoStartsNow()).length;
  await openAll();
  await modalBtn(".bvplus-modal-ok");
  await sleep(300);
  await modalBtn(".bvplus-modal-ok");
  for (let i = 0; i < 25 && (await autoStartsNow()).length === n0w; i++) await sleep(150);
  const firstRun = await lastStart();
  await P(`mock.autoFinish(); mock.setQuestState(${firstRun.currency === "bitcoins" ? 2 : 3}, 'complete'); true`);
  for (let i = 0; i < 40 && (await autoStartsNow()).length === n0w + 1; i++) await sleep(150);
  const both = (await autoStartsNow()).slice(n0w).map((x) => x.currency).sort();
  check("…confirmed, it runs them all, asking only once", JSON.stringify(both) === '["bitcoins","tokens"]' && !(await btcWarning()), JSON.stringify(both));
  await P("mock.autoFinish(); mock.setQuestState(2, 'complete'); mock.setQuestState(3, 'complete'); true");
  await sleep(1500);
  // The guide's Start asks too.
  await P("document.querySelector('.bvplus-guide-open').click(), true");
  await sleep(150);
  await guidePick("General", "Satoshis won");
  n0w = (await autoStartsNow()).length;
  await P("document.querySelector('.bvplus-guide-start').click(), true");
  await sleep(400);
  check("the Quest guide's Start warns about BTC too", (await btcWarning()) && (await autoStartsNow()).length === n0w, await modalText());
  await modalBtn(".bvplus-modal-cancel");
  await sleep(400);
  check("…Cancel there starts nothing", (await autoStartsNow()).length === n0w && (await modalText()) === null);
  await P("document.querySelector('.bvplus-guide-open').click(), true");
  await sleep(150);
  await guidePick("Slots", "Win 3+ of a kind payouts on Slots");
  await pickCoin("bitcoins");
  await P("document.querySelector('.bvplus-guide-start').click(), true");
  await sleep(300);
  check("the BTC warning gives the whole stake: all 20 Slots lines", /0\.00000020 BTC \(20 satoshis\) a game/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-cancel");
  await ev(ss, "chrome.storage.local.set({ questAssistCoin: 'tokens' }).then(() => true)");
  // The same on Keno: Top/Bottom Blue, a smaller recommended bet, the range.
  await P(`mock.setQuestList([["Bet satoshis or TOK on Keno", "0.00K / 1.01M", "incomplete"], ["Win satoshis or TOK on Keno", "0.00K / 644.30K", "incomplete"], ["bet satoshis or tok on keno", "0 / 5000", "incomplete"]]); true`);
  await sleep(400);
  check("Assist on the Keno bet and win quests", JSON.stringify((await assistBtns()).slice(0, 3)) === JSON.stringify(["Assist", "Assist", "Assist"]), JSON.stringify(await assistBtns()));
  const tbTop = { mode: "tb", marked: 0, top: true };
  const openAssist = async (n) => {
    await P(`document.querySelector('.quest-${n} .bvplus-assist').click(), true`);
    await sleep(150);
    return modalText();
  };
  const setBet = async (v) => {
    await P(`(() => { const b = document.querySelector('.bvplus-modal-box .bvplus-assist-bet'); b.value = '${v}'; b.dispatchEvent(new Event('input')); return true })()`);
    await sleep(100);
    return modalText();
  };
  const okAssist = async () => {
    const n = (await autoStartsNow()).length;
    await modalBtn(".bvplus-modal-ok");
    await sleep(300);
    if (await btcWarning()) await modalBtn(".bvplus-modal-ok");
    for (let i = 0; i < 25 && (await autoStartsNow()).length === n; i++) await sleep(150);
    return lastStart();
  };
  const finishAssist = async (n) => {
    await P(`mock.autoFinish(); mock.setQuestState(${n}, 'complete'); true`);
    await sleep(900);
  };
  text = await openAssist(1);
  check("Bet on Keno: 1/10,000 of the target recommended", (await P("document.querySelector('.bvplus-modal-box .bvplus-assist-bet').value")) === "100" && /100 TOK a bet \(the recommended size\).*Top\/Bottom.*Blue.*10,100 bets \(1,010,000 TOK wagered\)/s.test(text), text);
  check("…with the average cost and the 19-in-20 range", /about 17,200 TOK on average, 1\.7%.*19 runs in 20 end between a profit of 70,435 TOK and a cost of 104,835 TOK/s.test(text), text);
  text = await setBet(1000);
  check("…a bigger bet: fewer bets, same average, a visibly wider range", /1,000 TOK a bet \(the recommended size is 100 TOK; this swings about 3\.2 times as much\).*1,010 bets.*about 17,200 TOK on average.*a profit of 259,926 TOK and a cost of 294,326 TOK/s.test(text), text);
  st = await okAssist();
  check("…started at 1,000 TOK a bet for 1,010 bets, Top/Bottom Blue", has(st, { game: "keno", currency: "tokens", row: "blue", start: "1000", games: "1010", wins: "", keno: tbTop }), JSON.stringify(st));
  await finishAssist(1);
  // 644,300 / (0.98297 x 50) = 13,110 bets expected; the limit is well over it.
  text = await openAssist(2);
  st = await okAssist();
  check("Win on Keno: 50 TOK a bet, about 13,110 bets, a safety limit of 15,670", /50 TOK a bet \(the recommended size\).*About 13,110 bets on average.*15,670 only as a safety limit.*about 11,163 TOK on average/s.test(text) && has(st, { game: "keno", row: "blue", start: "50", games: "15670", wins: "", keno: tbTop }), text + " " + JSON.stringify(st));
  await P("mock.setQuestState(2, 'complete'); true");
  await sleep(900);
  check("…and the run is stopped when the quest completes", !(await P("document.querySelector('#auto-start-button').disabled")));
  await P("mock.autoFinish(); mock.setQuestState(2, 'incomplete'); true");
  for (let i = 0; i < 30 && (await assistBtns())[1] !== "Assist"; i++) await sleep(200);
  await openAssist(2);
  text = await setBet(500);
  st = await okAssist();
  check("…at 500 TOK a bet: 1,311 expected, a limit of 2,135", /About 1,311 bets on average/.test(text) && has(st, { start: "500", games: "2135", row: "blue" }), text + " " + JSON.stringify(st));
  await finishAssist(2);
  await openAssist(3);
  await P("(() => { const s = document.querySelector('.bvplus-modal-box .bvplus-assist-coin'); s.value = 'bitcoins'; s.dispatchEvent(new Event('change')); return true })()");
  await sleep(100);
  text = await modalText();
  st = await okAssist();
  check("Bet on Keno in BTC: satoshis, never under 1 a bet", /Keno, in BTC.*1 satoshis a bet \(the recommended size\).*5,000 bets/s.test(text) && has(st, { game: "keno", currency: "bitcoins", start: "0.00000001", games: "5000" }), text + " " + JSON.stringify(st));
  await ev(ss, "chrome.storage.local.set({ questAssistCoin: 'tokens' }).then(() => true)");
  await finishAssist(3);
  // The same on Blackjack, and 21 with 3 or more cards.
  await P(`mock.setQuestList([["Bet satoshis or TOK on Blackjack", "0 / 662,530", "incomplete"], ["Win satoshis or TOK on Blackjack", "0 / 100,000", "incomplete"], ["Reach 21 with 3+ cards in Blackjack", "0 / 50", "incomplete"]]); true`);
  await sleep(400);
  check("Assist on the Blackjack bet, win and 21 quests", JSON.stringify((await assistBtns()).slice(0, 3)) === JSON.stringify(["Assist", "Assist", "Assist"]), JSON.stringify(await assistBtns()));
  text = await openAssist(1);
  st = await okAssist();
  check("Bet on Blackjack: 500 TOK a hand, at most 1,326 hands, with cost and range", /500 TOK a hand.*4 times.*Games to play is set to 1,326 as a safety limit.*about 5,834 TOK on average.*a profit of 32,765 TOK and a cost of 44,434 TOK/s.test(text) && has(st, { game: "blackjack", currency: "tokens", start: "500", games: "1326", wins: "", win: "", loss: "" }), text + " " + JSON.stringify(st));
  check("…without insurance, and flat bets", (await P("document.querySelector('#bj-auto-insurance').value + document.querySelector('#bj-auto-next-bet-from').value")) === "noopening");
  await finishAssist(1);
  await openAssist(2);
  text = await setBet(200);
  st = await okAssist();
  check("Win on Blackjack at 200 TOK: stop after 500 wins", /Stop after wins is set to 500 as a safety limit.*about 980 TOK on average/s.test(text) && has(st, { game: "blackjack", start: "200", games: "", wins: "500", win_def: "profit" }), text + " " + JSON.stringify(st));
  await finishAssist(2);
  text = await openAssist(3);
  st = await okAssist();
  check("Reach 21 with 3+ cards: 1 TOK, a safety limit of 3,241 hands", /1 hand in 18.*3,241 only as a safety limit/s.test(text) && has(st, { game: "blackjack", start: "1", games: "3241" }), text + " " + JSON.stringify(st));
  await finishAssist(3);
  await P("mock.setQuestState(1, 'incomplete'); true");
  await sleep(400);
  await openAssist(1);
  await pickCoin("bitcoins");
  n0w = (await autoStartsNow()).length;
  await modalBtn(".bvplus-modal-ok");
  await sleep(300);
  check("Blackjack in BTC: the warning says doubles and splits can cost more", (await btcWarning()) && /500 satoshis\) a game, up to 4 times that/.test(await modalText()), await modalText());
  await modalBtn(".bvplus-modal-cancel");
  await sleep(300);
  check("…Cancel starts nothing", (await autoStartsNow()).length === n0w);
  await ev(ss, "chrome.storage.local.set({ questAssistCoin: 'tokens' }).then(() => true)");
  // A quest type we've never seen: a Report button that PMs it to the author.
  const reportBtns = () => P("[1,2,3].map(n => !!document.querySelector(`.quest-${n} .bvplus-report`))");
  await P(`mock.setQuestList([["Win at 9x or higher on Foo", "0 / 52", "incomplete"], ["Satoshis won", "1 / 5", "incomplete"], ["Winning bets on Dice", "0 / 5", "incomplete"]]); true`);
  await sleep(400);
  check("Report button only on a quest type nobody has seen", JSON.stringify(await reportBtns()) === "[true,false,false]", JSON.stringify(await reportBtns()));
  // Bitvest's rows with no quests in them read "None", "0 / 0".
  await P("document.querySelector('.quest-1-name').firstChild.textContent = 'None'; document.querySelector('.quest-1-value').textContent = '0 / 0'; true");
  await sleep(300);
  check("…and it goes when the row becomes empty", JSON.stringify(await reportBtns()) === "[false,false,false]", JSON.stringify(await reportBtns()));
  await P(`mock.setQuestList([["None", "0 / 0", "incomplete"], ["None", "0 / 0", "incomplete"], ["None", "0 / 0", "incomplete"]]); true`);
  await sleep(300);
  check("no Report button on empty quest rows", JSON.stringify(await reportBtns()) === "[false,false,false]", JSON.stringify(await reportBtns()));
  await P("document.querySelector('.quest-1-name').firstChild.textContent = 'Win at 9x or higher on Foo'; document.querySelector('.quest-1-value').textContent = '0 / 52'; true");
  await sleep(300);
  check("…and it comes when an unknown quest fills the row", JSON.stringify(await reportBtns()) === "[true,false,false]", JSON.stringify(await reportBtns()));
  const pmsBefore = (await pms()).length;
  await P("document.querySelector('.quest-1 .bvplus-report').click(), true");
  await sleep(150);
  text = await modalText();
  check("…it asks first, showing the PM", /doesn't know "Win at 9x or higher on Foo".*DarkneSS.*new quest type: "Win at 9x or higher on Foo" \(0 \/ 52\)/s.test(text), text);
  await modalBtn(".bvplus-modal-cancel");
  await sleep(200);
  check("…Cancel sends nothing", (await pms()).length === pmsBefore);
  await P("document.querySelector('.quest-1 .bvplus-report').click(), true");
  await sleep(150);
  await modalBtn(".bvplus-modal-ok");
  await sleep(400);
  const sentPm = (await pms()).slice(pmsBefore);
  check("…Send PM sends one PM to DarkneSS with the name and progress", sentPm.length === 1 && /^\/pm DarkneSS Bitvest Plus [\d.]+, new quest type: "Win at 9x or higher on Foo" \(0 \/ 52\)$/.test(sentPm[0]), JSON.stringify(sentPm));
  await sleep(1400);
  check("…and the chat box doesn't stay in PM mode", (await P("document.querySelector('#nullChat input[name=message]').value")) === "", await P("document.querySelector('#nullChat input[name=message]').value"));
  check("…and the button goes once it's reported", JSON.stringify(await reportBtns()) === "[false,false,false]", JSON.stringify(await reportBtns()));
  await ev(ss, "chrome.storage.local.remove('questReported').then(() => true)");
  await P("mock.setQuestRows(['complete', 'complete', 'complete', 'complete', 'complete']); true");
  await sleep(700);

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
  await P("mock.bet('dice', 'btc', 0.0001, 0, 0.000198, 101); true"); // the same bet, seen again after the reload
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
    await P(`(()=>{document.querySelector('[data-tab=bvplus]').click();document.querySelectorAll('.bvplus-group').forEach(g=>{if(g.querySelector('.bvplus-group-children').hidden)g.querySelector('.bvplus-caret').click()});return true})()`);
    await sleep(300);
    const r = await P(`(()=>{const b=document.querySelector('.section.bvplus').getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:Math.min(b.height,2400)}})()`);
    await send("Emulation.setDeviceMetricsOverride", { width: 1300, height: Math.ceil(r.y + r.height + 20), deviceScaleFactor: 1, mobile: false }, ps);
    const shot = await send("Page.captureScreenshot", { format: "png", clip: { ...r, scale: 1 }, captureBeyondViewport: true }, ps);
    require("fs").writeFileSync(process.env.SHOT, Buffer.from(shot.result.data, "base64"));
  }

  finish(false);
})().catch((e) => { console.log(results.join("\n")); console.error("DRIVER ERROR", e); process.exit(1); });
