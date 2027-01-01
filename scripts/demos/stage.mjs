// The demos' set: Bitvest's side menu with one tab open, a caption under it,
// a drawn pointer and desktop alert, and a drawn browser when one is needed.
export const stageCss = `
html, body { overflow: hidden !important; height: 100%; margin: 0; }
body > :not(#stage, #caption, #pointer, #toasts, .bvplus-modal-back, .bvplus-session-pop, .bvplus-fiat-tip, .contextMenu, .tooltip) { position: fixed !important; left: -9999px !important; top: 0 !important; }
#stage { position: fixed; inset: 0 0 56px; z-index: 5; display: flex; background: #e9edf5; font: 15px/1.45 "Open Sans", Arial, sans-serif; color: #2a3350; }
#stage .side-tabs { position: static !important; flex: none; display: flex !important; flex-direction: column; width: 84px; height: auto; margin: 0; padding: 8px 0 0; background: #2f4a9a; transform: none; overflow: visible; }
#stage .side-tabs .tab { position: relative; display: flex !important; flex-direction: column; align-items: center; justify-content: center; gap: 5px; width: 84px; height: 74px; max-height: none; margin: 0; padding: 0; text-indent: 0; box-sizing: border-box; border: 0; background: none; color: rgba(255,255,255,.7); font: 600 12px/1 "Open Sans", Arial, sans-serif; text-align: center; cursor: pointer; }
#stage .side-tabs .tab.active { background: #4060bc; color: #fff; }
#stage .side-tabs .tab > i { position: static; display: block; width: auto; height: 26px; margin: 0; font: 24px/26px fontello; }
#stage .side-tabs .tab > i::before { position: static; margin: 0; }
#stage .side-tabs .tab > svg { position: static; width: 24px; height: 24px; margin: 1px 0; fill: currentColor; }
#stage .tab-container { position: relative !important; inset: auto; padding: 0; visibility: visible !important; min-height: 0; max-height: none; flex: 1; width: 556px; max-width: none; height: auto; margin: 0; background: #f7f8fb; transform: none; overflow: hidden; }
#stage .tab-container > .section { position: absolute; inset: 0; width: auto; height: auto; max-height: none; margin: 0; padding: 0; box-sizing: border-box; overflow: hidden auto; scrollbar-width: none; background: none; font-size: 16px; opacity: 1; transform: none; }
#stage .tab-container > .section.closed { display: none !important; }
.demo-title { padding: 12px 18px; background: #4060bc; color: #fff; font-weight: 700; font-size: 18px; }
#stage .section.bvplus > .title { position: relative; height: 48px; line-height: 48px; font-size: 18px; }
.demo-hide, #stage .rewards-tabs.demo-hide { display: none !important; }

#stage .section.chat > .channel, #stage .section.chat form { display: none; }
#stage .section.chat .chat-section { position: static; width: auto; height: auto; }
#stage .section.chat .chat-section.inactive { display: none; }
#stage .section.chat .chat-container { position: static; width: auto; height: auto; max-height: none; padding: 12px 16px; overflow: visible; font: 16px/1.5 "Open Sans", Arial, sans-serif; }
#stage .chat-container .msg, #stage .chat-container .msg * { font-family: "Open Sans", Arial, sans-serif; }
#stage .chat-container .msg { padding-top: 5px; padding-bottom: 5px; }
.demo-new { animation: demo-new 1.4s; }
@keyframes demo-new { 0%, 60% { background: rgba(255, 196, 37, .35); } }

#stage .section.faucet, #stage .rewards-tabs { text-align: left; }
#stage .rewards-tabs { display: block !important; width: auto; margin: 14px 16px; padding: 0; background: none; }
#stage .quest-section { border-radius: 10px; overflow: hidden; background: #111d2c; color: #fff; }
.demo-quest-head { display: flex; align-items: center; gap: 18px; padding: 14px 18px; background: linear-gradient(90deg, #1c3552, #16283f); color: #b5d7fa; font-size: 14px; }
.demo-quest-head b { flex: 1; color: #fff; font-size: 19px; }
.demo-quest-head span span { color: #ffd879; font-weight: 700; }
#stage .quest-section form button { height: 38px; margin: 0; padding: 0 22px; border: 0; border-radius: 3px; background: #1e87d2; color: #fff; font: 700 16px "Open Sans", Arial, sans-serif; }
#stage .quest-section form { margin: 0; }
#stage .quest-section form button.demo-pressed { background: #ffc425; color: #222; box-shadow: 0 0 0 5px rgba(255,196,37,.35); }
#stage .dq-panel { container-type: inline-size; width: auto; max-width: none; font-size: 13.5px; padding: 4px 0; }
#stage .dq-panel .dq-crest { width: 40px; height: 40px; }
#stage .dq-panel .dq-crest::before { content: "\\e813"; color: #ffd879; font: 27px fontello; }
#stage .dq-panel .complete .dq-values span { color: #66f3cc; }
.demo-card { margin: 14px 16px; border-radius: 8px; overflow: hidden; background: #fff; box-shadow: 0 1px 4px rgba(20,34,74,.18); }
#stage .faucet-section table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 8px; font-size: 17px; }
#stage .faucet-section td { padding: 15px 18px; border-bottom: 1px solid #e3e7f0; }
#stage .faucet-section td:last-child { text-align: right; font-weight: 700; }

#stage .section.friends { font-size: 17px; }
#stage #accepted_friends > div { display: flex; align-items: center; height: auto; margin: 0; padding: 0 18px; border-bottom: 1px solid #dde2ee; background: none; }
#stage #accepted_friends .friend { flex: 1; width: auto; height: auto; padding: 17px 0; line-height: 1.3; font-size: 18px; text-align: left; }
#stage #accepted_friends .friend::before { content: ""; display: inline-block; width: 11px; height: 11px; margin-right: 12px; border-radius: 50%; background: #aab3c5; }
#stage #accepted_friends .active .friend::before { background: #2ebd62; box-shadow: 0 0 0 4px rgba(46,189,98,.22); }
#stage #accepted_friends .offline .friend b { opacity: .6; }
#stage #accepted_friends .actions { position: static; display: flex !important; width: auto; height: auto; gap: 8px; opacity: 1; background: none; }
#stage #accepted_friends .action { position: static; display: flex; align-items: center; justify-content: center; width: 46px; height: 42px; margin: 0; padding: 0; color: #4060bc; font-size: 23px; line-height: 1; cursor: pointer; }
#stage #accepted_friends .action svg { width: 26px; height: 26px; }

#stage .section.account table { width: calc(100% - 32px); margin: 16px; border-collapse: collapse; background: #fff; border-radius: 8px; }
#stage .section.account td { padding: 14px; vertical-align: middle; }
#stage .section.account td:first-child { width: 90px; font-weight: 700; }
#stage .section.account tr:last-child select { display: none; }
#stage .section.account .exchange-button { width: auto; min-width: 118px; height: 42px; margin: 6px; padding: 0 10px; font-size: 15px; }
#stage #exchange-tokens { width: 100%; margin: 10px 0; }
#stage #exchange-tokens-label { font-size: 18px; }

#caption { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483000; height: 56px; display: flex; align-items: center; justify-content: center; box-sizing: border-box; padding: 0 22px; background: #0b1328; color: #e8eefc; font: 600 17px/1.3 "Open Sans", Arial, sans-serif; text-align: center; }
#pointer { position: fixed; left: 0; top: 0; z-index: 2147483647; width: 27px; height: 27px; pointer-events: none; filter: drop-shadow(0 2px 2px rgba(0,0,0,.45)); }
#pointer.down { scale: .8; }
#toasts { position: fixed; right: 14px; bottom: 70px; z-index: 2147482000; display: flex; flex-direction: column; gap: 10px; }
.demo-toast { display: flex; gap: 13px; width: 350px; box-sizing: border-box; padding: 14px 16px; border-radius: 9px; background: #20242f; color: #fff; font: 15px/1.38 "Segoe UI", Arial, sans-serif; text-align: left; box-shadow: 0 10px 34px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.09); animation: demo-toast .35s cubic-bezier(.2,.9,.3,1); }
.demo-toast img { width: 46px; height: 46px; flex: none; }
.demo-toast b { display: block; font-size: 15.5px; }
.demo-toast small { display: block; margin-top: 5px; color: #aeb6c6; font-size: 12px; }
@keyframes demo-toast { from { transform: translateX(110%); } }
.bvplus-fiat-tip { padding: 6px 12px !important; font-size: 17px !important; }
.contextMenu { position: fixed !important; z-index: 2147481000 !important; min-width: 170px; }

/* The drawn browser. */
#browser { display: none; }
#stage.in-browser { top: 0; flex-wrap: wrap; align-content: flex-start; }
#stage.in-browser #browser { display: block; width: 100%; flex: none; }
#stage.in-browser .side-tabs, #stage.in-browser .tab-container { height: 494px; }
#browser .strip { display: flex; align-items: flex-end; gap: 4px; height: 44px; padding: 0 10px; background: #cfd6e4; }
#browser .btab { display: flex; align-items: center; gap: 9px; width: 240px; height: 35px; box-sizing: border-box; padding: 0 13px; border-radius: 9px 9px 0 0; color: #3a4257; font: 13.5px "Segoe UI", Arial, sans-serif; white-space: nowrap; overflow: hidden; }
#browser .btab.front { background: #fff; }
#browser .btab img, #browser .btab i { flex: none; width: 17px; height: 17px; border-radius: 3px; }
#browser .btab i { background: #8fa0bd; }
#browser .bar { display: flex; align-items: center; gap: 12px; height: 46px; padding: 0 14px; background: #fff; border-bottom: 1px solid #ccd3e0; color: #606a80; font: 14px "Segoe UI", Arial, sans-serif; }
#browser .url { flex: 1; padding: 7px 15px; border-radius: 16px; background: #eef1f7; }
#browser .plus { position: relative; width: 32px; height: 32px; padding: 3px; box-sizing: border-box; border-radius: 6px; cursor: pointer; }
#browser .plus img { width: 26px; height: 26px; }
#browser .badge { position: absolute; right: -3px; bottom: -2px; padding: 0 5px; border-radius: 4px; background: #d32f2f; color: #fff; font: 700 11px/16px "Segoe UI", Arial, sans-serif; }
#browser .badge:empty { display: none; }
#otherpage { display: none; position: absolute; inset: 90px 0 0; z-index: 10000; padding: 34px 44px; background: #fff; }
#otherpage i { display: block; height: 15px; margin: 0 0 17px; border-radius: 7px; background: #e4e8f0; }
#otherpage i:first-child { width: 55%; height: 30px; margin-bottom: 30px; background: #cfd6e4; }
#popupshot { position: absolute; top: 88px; right: 10px; z-index: 10002; border-radius: 8px; box-shadow: 0 14px 44px rgba(0,0,0,.45); animation: demo-drop .2s; }
@keyframes demo-drop { from { opacity: 0; transform: translateY(-8px); } }
#taskbar { display: none; position: absolute; left: 0; right: 0; bottom: 0; z-index: 10001; height: 50px; align-items: center; justify-content: center; gap: 12px; background: #dfe5f1; border-top: 1px solid #c3cbdb; }
#taskbar span { width: 38px; height: 38px; border-radius: 7px; background: #b9c3d6; display: grid; place-items: center; }
#taskbar span.flash { background: #ff9f43; box-shadow: 0 0 0 3px rgba(255,159,67,.4); }
#taskbar img { width: 24px; height: 24px; }
#stage .live-results-container { display: none; }
#stage.show-feed .side-tabs, #stage.show-feed .tab-container { display: none !important; }
#stage.show-feed .live-results-container { display: block; width: 100%; height: 494px; transform: none; }
#stage.show-feed .live-results, #stage.show-feed .bv-feed-tabs { width: 100%; margin: 0; }
#stage.show-feed .bv-feed-tabs { display: flex; background: #4060bc; }
#stage.show-feed .bv-feed-tabs .filter { flex: 1; height: 62px; font: 600 18px/62px "Open Sans", Arial, sans-serif; color: rgba(255,255,255,.7); text-align: center; cursor: pointer; background: none; display: block; }
#stage.show-feed .bv-feed-tabs .filter.active { background: #fcfcfc; color: #2a3350; }
#feedrows > div { display: grid; grid-template-columns: 1fr 1.2fr 1.3fr 1fr; padding: 14px 22px; border-bottom: 1px solid #e3e7f0; font-size: 17px; }
#feedrows > div span:last-child { text-align: right; font-weight: 700; }
#feedrows .up { color: #1c8f4a; }
#feedrows .down { color: #cf3a2b; }
`;

// Runs in the page once it has loaded. Kept as one function, sent as text.
export const stageJs = String(function build(siteCss, ourCss, icon) {
  const $ = (s, from = document) => from.querySelector(s);
  const make = (tag, props = {}, html) => {
    const n = Object.assign(document.createElement(tag), props);
    if (html) n.innerHTML = html;
    return n;
  };
  const site = make("style", { textContent: siteCss });
  document.head.prepend(site); // before the extension's own, as on the real site
  document.head.append(make("style", { textContent: ourCss }));
  document.body.className = "light bitcoins show-games show-coins logged-in";

  // Bitvest's own popup, whose colours ours take.
  const box = $("#info-box");
  Object.assign(box.style, { color: "rgb(51,51,51)", boxShadow: "rgba(0,12,24,.6) 0 0 35px 0, #000 0 0 2px 0 inset" });
  Object.assign($(".info-ok", box).style, { border: "1px solid rgb(51,51,51)" });

  const stage = make("div", { id: "stage" });
  const browser = make("div", { id: "browser" }, `<div class="strip"><div class="btab" id="bvtab"><img src="${icon}" alt=""><span></span></div><div class="btab" id="othertab"><i></i><span>Cat pictures</span></div></div><div class="bar"><span>←</span><span>→</span><span>⟳</span><span class="url">bitvest.io</span><span class="plus"><img src="${icon}" alt=""><span class="badge"></span></span></div>`);
  stage.append(browser, $(".side-tabs"), $(".tab-container"), make("div", { id: "otherpage" }, "<i></i>" + [96, 90, 94, 60, 92, 97, 88, 72].map((w) => `<i style="width:${w}%"></i>`).join("")), make("div", { id: "taskbar" }, `<span></span><span></span><span id="task"><img src="${icon}" alt=""></span><span></span>`), $(".live-results-container"));
  document.body.append(stage, make("div", { id: "toasts" }), make("div", { id: "caption" }), make("div", { id: "pointer" }, '<svg viewBox="0 0 24 24" width="27" height="27"><path d="M4 2v18l5-4.6 3 6.6 3-1.3-3-6.5h7z" fill="#fff" stroke="#111" stroke-width="1.5"/></svg>'));

  // The menu: the tabs the demos use, with Bitvest's icons.
  const tabs = $(".side-tabs", stage);
  for (const [tab, cls] of [["chat", "icon-chat"], ["friends", "icon-friend"], ["faucet", "icon-drop"], ["help", "icon-help"]]) $(`[data-tab=${tab}] > i`, tabs).className = cls;
  const title = (sel, text) => $(sel, stage).prepend(make("div", { className: "demo-title", textContent: text }));
  title(".section.chat", "Chat");
  title(".section.friends", "Friends");
  title(".section.faucet", "Rewards");
  mock.setQuestList([]);
  friends = [["CoinCat", "offline"], ["LuckyLeaf", "active"], ["PixelPete", "offline"], ["StarDust", "offline"]];
  renderFriends();
  title(".section.account", "Account");

  // The quest list's top line, around Bitvest's own timers and Start button.
  const quests = $(".quest-section", stage);
  const head = make("div", { className: "demo-quest-head" }, "<b>Daily quests</b><span>Chain +</span><span>Time left </span>");
  head.children[1].append($(".quest-chain", quests), "%");
  head.children[2].append($(".quest-time-remaining", quests));
  head.append($("form", quests));
  const spare = make("div", { className: "demo-hide" });
  spare.append($(".quest-time-break", quests), $(".quest-full-reward", quests));
  quests.prepend(head, spare);
  for (const n of [...quests.childNodes]) if (n.nodeType === 3) n.remove();
  $(".quest-chain", quests).textContent = "120.00";
  $("form", head).hidden = true;
  $(".faucet-section", stage).classList.add("demo-hide");
  $(".chat-1 .chat-container").replaceChildren();
  $(".chat-3 .chat-container").replaceChildren();
  const menu = $(".contextMenu");
  document.body.append(menu);

  let x = 300, y = 340;
  let msg = 20000;
  const pointer = $("#pointer");
  const demo = (window.demo = {
    put(a, b) {
      [x, y] = [a, b];
      pointer.style.transform = `translate(${x - 4}px, ${y - 2}px)`;
    },
    glide: (tx, ty, ms) =>
      new Promise((done) => {
        const [sx, sy, t0] = [x, y, performance.now()];
        const step = () => {
          const k = Math.min(1, (performance.now() - t0) / ms);
          const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2;
          demo.put(sx + (tx - sx) * e, sy + (ty - sy) * e);
          k < 1 ? setTimeout(step, 12) : done(true);
        };
        step();
      }),
    press: (on) => void pointer.classList.toggle("down", on),
    caption: (text) => void ($("#caption").textContent = text),
    scroll: (node, to, ms) =>
      new Promise((done) => {
        const [from, t0] = [node.scrollTop, performance.now()];
        const end = Math.min(to, node.scrollHeight - node.clientHeight);
        const step = () => {
          const k = Math.min(1, (performance.now() - t0) / ms);
          node.scrollTop = from + (end - from) * (k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2);
          k < 1 ? setTimeout(step, 12) : done(true);
        };
        step();
      }),
    tab(name) {
      const t = $(`.side-tabs .tab[data-tab="${name}"]`);
      if (!t.classList.contains("active")) t.click();
    },
    // Account isn't in our short menu: shown by itself.
    show(name) {
      for (const s of stage.querySelectorAll(".tab-container > .section")) s.classList.toggle("closed", !s.classList.contains(name));
      for (const t of stage.querySelectorAll(".side-tabs .tab")) t.classList.toggle("active", t.dataset.tab === name);
    },
    setting: (label) => [...document.querySelectorAll(".section.bvplus .bvplus-setting")].find((r) => $(".bvplus-setting-label", r).firstChild.textContent === label || $(".bvplus-setting-label", r).textContent === label),
    mark(node) {
      document.querySelectorAll(".demo-target").forEach((n) => n.classList.remove("demo-target"));
      node.classList.add("demo-target");
    },
    panel(labels) {
      const section = $(".section.bvplus");
      for (const n of section.children) if (!n.matches(".title, .bvplus-cat")) n.classList.add("demo-hide");
      for (const cat of section.querySelectorAll(".bvplus-cat")) {
        const rows = [...$(".bvplus-settings", cat).children];
        const keep = rows.filter((r) => !labels || labels.some((l) => r.contains(demo.setting(l))));
        rows.forEach((r) => r.classList.toggle("demo-hide", !keep.includes(r)));
        cat.classList.toggle("demo-hide", !keep.length);
        if (labels && keep.length && !cat.classList.contains("bvplus-open")) $(".bvplus-cat-head", cat).click();
      }
    },
    toast({ title, message }) {
      const t = make("div", { className: "demo-toast" }, `<img src="${icon}" alt=""><div><b></b><span></span><small>Bitvest Plus</small></div>`);
      $("b", t).textContent = title;
      $("span", t).textContent = message;
      $("#toasts").append(t);
    },
    clearToasts: () => $("#toasts").replaceChildren(),
    // A chat message; `html` is ours, from scenes.mjs.
    say(author, html, { room = 1, at = Date.now(), fresh = true } = {}) {
      const box = $(`.chat-${room} .chat-container`);
      const d = new Date(at);
      const clock = [d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
      const name = author.replace(/^\[TIP\] /, "");
      const row = make("div", { id: `chat_${++msg}`, className: `msg${fresh ? " demo-new" : ""}` }, `<span class="chat-time">${clock}</span><a href="#user,${name}" data-chat-sent-at="${Math.floor(at / 1000)}"><b data-name="${name}">${name}</b></a>: ${html}`);
      row.dataset.chatAuthor = author;
      box.append(row);
      return row.id;
    },
    pm(author, text) {
      const name = author.replace(/^\[TIP\] /, "");
      const row = make("div", { id: `chat_${++msg}`, className: "msg demo-new" }, `<span class="pm-participants" data-chat-sent-at="${Math.floor(Date.now() / 1000)}"><a href="#user,${name}"><b data-name="${name}" class="pm">From: ${name}:</b></a></span> <span class="pm-body">${text}</span>`);
      row.dataset.chatAuthor = author;
      $(".chat-3 .chat-container").append(row);
    },
    quests(list) {
      mock.setQuestList(list.map((q) => [q.name, `${q.now} / ${q.goal}`, q.now >= q.goal ? "complete" : "incomplete"]));
      list.forEach((q, i) => {
        const r = $(`.quest-rows .quest-${i + 1}`);
        $(".dq-game", r).textContent = q.game;
        $(".dq-goal", r).textContent = q.text;
        $(".dq-values", r).innerHTML = `<span><b>${q.now.toLocaleString("en-US")}</b> / ${q.goal.toLocaleString("en-US")}</span>`;
      });
    },
    progress(i, now, goal) {
      const r = $(`.quest-rows .quest-${i}`);
      $(".dq-values b", r).textContent = now.toLocaleString("en-US");
      $(`.quest-${i}-value`, r).textContent = `${now} / ${goal}`;
      if (now >= goal) r.className = `quest-${i} complete`;
    },
    menuAt(name) {
      mock.fillMenu();
      menu.style.left = `${x + 4}px`;
      menu.style.top = `${y + 4}px`;
      mock.openMenu(name);
    },
    // The bet feed in place of the menu and panel, with made-up bets.
    feed() {
      stage.classList.add("show-feed");
      const rows = (list) => list.map(([g, who, bet, win]) => `<div><span>${g}</span><span>${who}</span><span>${bet}</span><span class="${win[0] === "+" ? "up" : "down"}">${win}</span></div>`).join("");
      const lists = {
        all: [["Dice", "PixelPete", "0.0002 BTC", "+0.0002"], ["Slots", "StarDust", "500 TOK", "−500"], ["Keno", "LuckyLeaf", "0.05 LTC", "+0.11"], ["Plinko", "CoinCat", "1,200 TOK", "+840"], ["Dice", "Tester", "0.0001 BTC", "+0.0001"], ["Mines", "PixelPete", "90 DOGE", "−90"]],
        self: [["Dice", "Tester", "0.0001 BTC", "+0.0001"], ["Slots", "Tester", "500 TOK", "+4,500"], ["Dice", "Tester", "0.0001 BTC", "−0.0001"], ["Keno", "Tester", "250 TOK", "+310"], ["Plinko", "Tester", "800 TOK", "−240"], ["Dice", "Tester", "0.0002 BTC", "+0.0002"]],
        high: [["Dice", "StarDust", "0.5 BTC", "+0.5"]],
      };
      const list = make("div", { id: "feedrows" });
      $(".live-results").append(list);
      const paint = () => (list.innerHTML = rows(lists[$(".bv-feed-tabs .filter.active").dataset.filter]));
      new MutationObserver(paint).observe($(".bv-feed-tabs"), { subtree: true, attributes: true, attributeFilter: ["class"] });
      paint();
    },
    inBrowser(front = "bvtab") {
      stage.classList.add("in-browser");
      $("#bvtab").classList.toggle("front", front === "bvtab");
      $("#othertab").classList.toggle("front", front !== "bvtab");
      $("#otherpage").style.display = front === "bvtab" ? "none" : "block";
      $(".url").textContent = front === "bvtab" ? "bitvest.io" : "cat-pictures.example";
      const paint = () => {
        const text = document.title.replace("Bitvest Mock", "Bitvest");
        const at = $("#bvtab span");
        if (at.textContent !== text) at.textContent = text;
        const link = $("link[rel~=icon]")?.href;
        if (link && $("#bvtab img").src !== link) $("#bvtab img").src = link;
      };
      document.title = document.title === "Bitvest Mock" ? "Bitvest" : document.title;
      setInterval(paint, 60);
      paint();
    },
  });
  demo.put(x, y);
});
