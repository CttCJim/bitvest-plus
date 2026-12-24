// Values on hover: run by drive.js when PART=hover (its own browser, so it
// runs beside the rest). The markup is copied from the live site.
module.exports = async ({ P, ev, ss, ps, send, check, sleep }) => {
  const store = (o) => ev(ss, `chrome.storage.local.set(${JSON.stringify(o)}).then(() => true)`);
  const calls = () => ev(ss, "__priceCalls.length");
  await P(`(() => {
    const chat = (id, author, html) => document.querySelector(".chat-1 .chat-container").insertAdjacentHTML("beforeend",
      '<div id="chat_' + id + '" data-chat-author="' + author + '" class="msg"><span class="chat-time">2:00</span><a href="#user,x"><b data-name="x">' + author + ':</b></a> ' + html + '</div>');
    document.querySelector(".chat-1 .chat-container").replaceChildren();
    chat(1, "RainBot", '<b class="viceadmin no-flag"><span class="chat-coin-rich"><span>Last anonymous rain: </span><span id="h-rain" class="chat-internal-ltc">0.00100000 LTC</span><span id="h-raintext"> to 10 users by X</span></span></b>');
    chat(2, "[TIP] Kody", '<span class="pm-body"><span class="chat-coin-rich"><span>Tipped you </span><span id="h-tip" class="chat-internal-doge">100.00000000 DOGE</span><span>!</span></span></span>');
    chat(3, "West", '<span class="chat-coin-rich"><a id="h-bet" class="chat-internal-link" href="#result,dice,6835773537"><strong><span class="chat-internal-cyan">Dice #6,835,773,537</span></strong></a><span> | Paid </span><span class="chat-internal-ltc">0.50000000 LTC</span><span> | </span><strong><span id="h-loss" class="chat-internal-ltc">0.25</span></strong><strong><span class="chat-internal-red"> loss</span></strong></span>');
    chat(4, "GameBot", '<span class="chat-coin-rich"><span>You have </span><span class="chat-internal-tok">500,000</span><span id="h-tokword" class="chat-internal-tok"> tokens</span></span>');
    chat(5, "Sam", '<span id="h-typed">I sent 0.01 ltc to him, bet #123</span>');
    chat(6, "RainBot", '<span id="h-won">\\u2614 @anel won 500,000, @bob 9,991 \\u2614</span>');
    chat(8, "West", '<span class="chat-coin-rich"><a id="h-tokbet" class="chat-internal-link" href="#result,plinko,1">Plinko #1</a><span> | Paid </span><span class="chat-internal-tok">500,000 tokens</span><span> | </span><strong><span class="chat-internal-tok">+500,000</span></strong><strong><span class="chat-internal-green"> profit</span></strong></span>');
    chat(7, "Sam", '<a id="h-plain" href="#result,dice,55">dice#55</a>');
    document.body.insertAdjacentHTML("afterbegin", '<div id="h-page" style="background:#fff;position:relative;z-index:5"><table><tr><td>Balance</td><td>' +
      '<div class="currency-bitcoin"><span id="h-bal" class="balance">0.10000000</span> BTC</div><div style="display:none"><span class="balance-ether">1.0</span> ETH</div></td></tr>' +
      '<tr><td>Investment Profits</td><td><div class="currency-litecoin"><span id="h-inv" class="self-invest-profit-total-litecoin">-0.08228746</span> LTC</div></td></tr>' +
      '<tr><td>Bets</td><td><span id="h-count">1,234</span></td></tr></table>' +
      '<div class="game dice"><div id="h-gamebal" class="currency-ether balance-ether" style="width:90px">0.01</div><span id="h-max"><span class="max-bet">0.0015</span> <span class="cur-name">BTC</span></span></div>' +
      '<div class="result-row"><div class="result-cell"><i class="cur-eth"></i><a>6,835</a></div><div class="result-cell"><b>S</b></div><div class="result-cell" id="h-roll">81.87</div><div class="result-cell" id="h-fbet">0.5</div><div class="result-cell">1.0</div><div class="result-cell"><span id="h-fwin" class="positive bold">0.50000000</span></div></div></div>');
    return true;
  })()`);
  const tipText = () => P("document.querySelector('.bvplus-fiat-tip')?.textContent ?? null");
  const move = async (x, y) => { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, ps); await sleep(250); };
  const away = () => move(1, 899);
  const over = async (sel) => {
    const [x, y] = await P(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e.closest("dialog"))e.scrollIntoView({block:"center"});const r=e.getClientRects()[0];return [r.x+r.width/2,r.y+r.height/2]})()`);
    await move(x - 1, y);
    await move(x, y);
    return tipText();
  };
  // Over a piece of an element's own text.
  const overText = async (sel, piece) => {
    const [x, y] = await P(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:"center"});const n=e.firstChild,i=n.data.indexOf(${JSON.stringify(piece)});const g=document.createRange();g.setStart(n,i);g.setEnd(n,i+${piece.length});const r=g.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await move(x, y);
    return tipText();
  };
  const is = async (name, got, want) => check(name, want === null ? got === null : want instanceof RegExp ? want.test(got) : got === want, JSON.stringify(got));

  check("hover: no price asked for before you point at an amount", (await calls()) === 0, String(await calls()));
  await is("hover: wallet balance", await over("#h-bal"), "≈ $4,537.30");
  const n = await calls();
  check("hover: …one price request, with nothing but coins and currency", n === 1 && (await ev(ss, "__priceCalls[0]")).endsWith("dogecoin&vs_currencies=usd"), await ev(ss, "__priceCalls[0]"));
  check("hover: it sits just above the amount, inside the window", await P("(()=>{const t=document.querySelector('.bvplus-fiat-tip').getBoundingClientRect(),b=document.querySelector('#h-bal').closest('div').getBoundingClientRect();return t.left>=0&&t.right<=innerWidth&&t.top>=0&&(t.bottom<=b.top||t.top>=b.bottom)})()"));
  await P("document.querySelector('#h-bal').textContent = '0.20000000'; true");
  await sleep(1300);
  await is("hover: follows the balance as it changes", await tipText(), "≈ $9,074.60");
  await away();
  await is("hover: goes when the pointer leaves", await tipText(), null);
  await is("hover: investment loss", await over("#h-inv"), "≈ -$3.43");
  await is("hover: a plain count has none", await over("#h-count"), null);
  await is("hover: balance inside a game", await over("#h-gamebal"), "≈ $14.70");
  await is("hover: nothing on a game's bet limits", await over("#h-max"), null);
  await is("hover: feed bet, by the row's coin icon", await over("#h-fbet"), "≈ $734.84");
  await is("hover: feed profit", await over("#h-fwin"), "≈ $734.84");
  await is("hover: not on the feed's roll", await over("#h-roll"), null);

  await is("hover: rain in chat", await over("#h-rain"), "≈ $0.0417");
  await is("hover: …not on the words after it", await over("#h-raintext"), null);
  await is("hover: tip", await over("#h-tip"), "≈ $4.74");
  await is("hover: shared bet's link: paid and lost", await over("#h-bet"), "Paid ≈ $20.86 · loss ≈ $10.43");
  await is("hover: shared bet's amount", await over("#h-loss"), "≈ $10.43");
  await is("hover: a bare bet link says nothing", await over("#h-plain"), null);
  await is("hover: TOK at the best convert rate", await over("#h-tokword"), /^≈ \$2\d\.\d\d if converted to DOGE$/);
  await is("hover: shared TOK bet, naming the convert once", await over("#h-tokbet"), /^Paid ≈ \$2\d\.\d\d · profit ≈ \$2\d\.\d\d if converted to DOGE$/);
  await is("hover: an amount someone typed", await overText("#h-typed", "0.01 ltc"), "≈ $0.4172");
  await is("hover: …not a bet number", await overText("#h-typed", "#123"), null);
  await is("hover: …nor the words beside it", await overText("#h-typed", "I sent"), null);
  await is("hover: TOK rain winner", await overText("#h-won", "500,000"), /^≈ \$2\d\.\d\d if converted to DOGE$/);
  await is("hover: …and the next one, below the smallest convert", await overText("#h-won", "9,991"), /^≈ \$0\.0\d+ if converted to DOGE$/);

  // Bitvest's popups: modal dialogs, which cover everything else.
  await P(`(() => { document.body.insertAdjacentHTML("beforeend", '<dialog id="bv-player-profile"><div class="pp-line"><h2>Lifetime Stats</h2><label class="pp-coin">LTC<select><option value="BTC">BTC</option><option value="LTC" selected>LTC</option></select></label></div><div class="pp-grid">' +
    '<div class="pp-cell"><span class="pp-label">Wagered</span> <span id="h-pw" class="pp-value ">10.5</span></div><div class="pp-cell"><span class="pp-label">Total plays</span> <span id="h-pp" class="pp-value ">3,841,710</span></div></div>' +
    '<table class="pp-games"><tr><td>Dice</td><td></td><td id="h-pg" class="pp-loss">-2.00</td></tr></table></dialog>');
    document.querySelector("#bv-player-profile").showModal(); return true })()`);
  await is("hover: profile stats, in the coin picked there", await over("#h-pw"), "≈ $438.06");
  check("hover: …shown above the modal popup", await P("document.querySelector('.bvplus-fiat-tip').matches(':popover-open')"));
  await is("hover: …not on the number of plays", await over("#h-pp"), null);
  await is("hover: …and profit by game", await over("#h-pg"), "≈ -$83.44");
  await P(`(() => { document.querySelector("#bv-player-profile").innerHTML = '<div><span id="h-ra" class="gr-amount pp-gain">+0.10000000 LTC</span></div><div class="pp-grid"><div class="pp-cell"><span class="pp-label">Bet (LTC)</span> <span id="h-rb" class="pp-value">0.05</span></div><div class="pp-cell"><span class="pp-label">Drops</span> <span id="h-rd" class="pp-value">1</span></div></div>'; return true })()`);
  await is("hover: bet popup: profit", await over("#h-ra"), "≈ $4.17");
  await is("hover: bet popup: bet", await over("#h-rb"), "≈ $2.09");
  await is("hover: bet popup: not the drops", await over("#h-rd"), null);
  await P("document.querySelector('#bv-player-profile').remove(); true");

  check("hover: still just one price request", (await calls()) === 1, String(await calls()));
  await store({ priceCurrency: "CAD" });
  await sleep(200);
  await over("#h-inv");
  await sleep(300);
  await is("hover: in your currency", await tipText(), /^≈ -(CA)?\$4\.81$/);
  await store({ priceCurrency: "BTC" });
  await away();
  await ev(ss, "globalThis.__realFetch = fetch; globalThis.fetch = async () => { __priceCalls.push('x'); return new Response('no', { status: 500 }) }; true");
  await over("#h-inv");
  await sleep(300);
  await is("hover: says so when there's no price", await tipText(), "No price right now");
  const failed = await calls();
  await sleep(2500);
  check("hover: …and doesn't keep asking", (await calls()) === failed);
  await ev(ss, "globalThis.fetch = __realFetch; true");
  await store({ priceCurrency: "USD" });
  await away();
  await is("hover: back once prices are", (await over("#h-inv")), "≈ -$3.43");
  await store({ fiatHover: false });
  await sleep(200);
  await is("hover: switching it off closes it", await tipText(), null);
  await is("hover: …and it stays off", await over("#h-rain"), null);
};
