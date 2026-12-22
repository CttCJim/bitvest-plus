// Drives headless Edge (real unpacked extension, mock bitvest.io) over CDP.
// Started by run.sh; prints PASS/FAIL lines and exits non-zero if the driver fails.
const PORT = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);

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
  const notes = async () => (await ev(ss, "__alerts.map(a => a.id)")) || [];
  const clearNotes = () => ev(ss, "__alerts.length = 0");

  for (let i = 0; i < 40 && !(await P("!!document.querySelector('[data-tab=bvplus]')")); i++) await sleep(250);
  check("Plus tab injected", await P("!!document.querySelector('[data-tab=bvplus]')"));

  // --- My Bets default (on by default; the site's handler binds late)
  for (let i = 0; i < 20 && !(await P("feedClicks.length")); i++) await sleep(200);
  check("feed opens on My Bets", (await P("document.querySelector('.bet-select .filter.active')?.dataset.filter")) === "self", await P("feedClicks.join()"));
  check("My Bets clicked once it took", (await P("feedClicks.length")) === 1, await P("feedClicks.join()"));

  const rows = await P(`[...document.querySelectorAll('.section.bvplus .bvplus-heading, .section.bvplus .bvplus-setting-label')].map(e=>e.textContent)`);
  results.push("      panel: " + rows.join(" | "));

  const toggle = (label) =>
    P(`(()=>{const r=[...document.querySelectorAll('.bvplus-setting')].find(r=>r.querySelector('.bvplus-setting-label').textContent===${JSON.stringify(label)});r.querySelector('input').click();return r.querySelector('input').checked})()`);
  const statusOf = (label) =>
    P(`[...document.querySelectorAll('.bvplus-setting')].find(r=>r.querySelector('.bvplus-setting-label').textContent===${JSON.stringify(label)})?.querySelector('.bvplus-status')?.textContent`);

  const defaults = await P(`Object.fromEntries([...document.querySelectorAll('.bvplus-setting')].map(r=>[r.querySelector('.bvplus-setting-label').textContent,r.querySelector('input').checked]))`);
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
  check("menu tooltip says online alerts for friend", (await P("document.querySelector('.bvplus-cm-item')?.title")) === "Stop online alerts for Kody", await P("document.querySelector('.bvplus-cm-item')?.title"));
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
  await sleep(200);
  check("count and sender update on the next PM", (await P("document.title")) === "(2) PM from Bob", await P("document.title"));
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

  await toggle("Open My Bets by default");
  await sleep(200);
  await send("Page.reload", {}, ps);
  await sleep(3000);
  check("with the switch off, the feed stays on All Bets", (await P("document.querySelector('.bet-select .filter.active')?.dataset.filter")) === "all", await P("feedClicks.join()"));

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
  const failed = results.filter((r) => r.startsWith("FAIL")).length;
  console.log(failed ? `\n${failed} check(s) failed` : `\nAll ${results.filter((r) => r.startsWith("PASS")).length} checks passed`);
  ws.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log(results.join("\n")); console.error("DRIVER ERROR", e); process.exit(1); });
