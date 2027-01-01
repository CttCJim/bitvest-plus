#!/usr/bin/env node
// Records the website's feature demos: the real extension, on the tests'
// stand-in page with made-up names and numbers. Nothing touches bitvest.io
// but one download of its public stylesheets, so the demos look right; they
// are kept in the temp folder, not in this repo.
//
//   node scripts/demos/record.mjs             every demo, a few side by side
//   node scripts/demos/record.mjs quest-ledger recap-card    only these
//
// Writes docs/demos/<id>.webm and .jpg (the still shown before it plays).
// What each one does is in scenes.mjs. Needs Node 22+, Microsoft Edge and
// Playwright's small ffmpeg (npx playwright install ffmpeg), or any other
// named in FFMPEG.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { scenes } from "./scenes.mjs";
import { stageCss, stageJs } from "./stage.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const e2e = join(root, "tests/e2e");
const out = process.env.DEMO_OUT || join(root, "docs/demos");
const SIZE = 640;
const SCALE = 1.5;
const FPS = 25;
const WORKERS = 3;
const EDGE = process.env.EDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  const base = join(process.env.LOCALAPPDATA || "", "ms-playwright");
  const dir = existsSync(base) && readdirSync(base).filter((d) => d.startsWith("ffmpeg-")).sort().at(-1);
  if (!dir) throw new Error("No ffmpeg. Run: npx playwright install ffmpeg (or set FFMPEG).");
  return join(base, dir, "ffmpeg-win64.exe");
}

async function siteLook() {
  const dir = join(tmpdir(), "bitvest-plus-demo-look");
  mkdirSync(dir, { recursive: true });
  for (const [file, path] of [["min.css", "css/min.css"], ["late.css", "css/late.css"], ["fontello.woff2", "fonts/fontello.woff2"]]) {
    if (existsSync(join(dir, file))) continue;
    const r = await fetch(`https://bitvest.io/${path}`);
    if (!r.ok) throw new Error(`Couldn't get ${path}: ${r.status}`);
    writeFileSync(join(dir, file), Buffer.from(await r.arrayBuffer()));
  }
  const font = readFileSync(join(dir, "fontello.woff2")).toString("base64");
  // The filmed page is narrow, but it's Bitvest's desktop look we want.
  const desktop = (css) => css.replace(/max-width: ?1150(\.\d+)?px/g, "max-width:1px").replace(/min-width: ?1150(\.\d+)?px/g, "min-width:1px");
  return {
    site: desktop(readFileSync(join(dir, "min.css"), "utf8") + readFileSync(join(dir, "late.css"), "utf8")),
    ours: `@font-face{font-family:fontello;src:url(data:font/woff2;base64,${font})}${stageCss}`,
  };
}

// Alerts go to the page's drawn one, and prices are made up: no real requests.
const STUBS = `(() => {
  const api = chrome.notifications;
  if (!globalThis.__alerts) {
    globalThis.__alerts = [];
    api.create = (id, o) => { __alerts.push({ title: o.title, message: o.message }); return Promise.resolve(id); };
    api.create.ours = true;
    const ids = { bitcoin: 45373, ethereum: 1469.68, litecoin: 41.72, "bitcoin-cash": 176.29, dogecoin: 0.04739751 };
    globalThis.fetch = async (url) => String(url).includes("coingecko")
      ? new Response(JSON.stringify(Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, { usd: v }]))), { headers: { "content-type": "application/json" } })
      : new Response("", { status: 404 });
  }
  return !!chrome.notifications.create.ours;
})()`;

async function worker(n, queue, look, ffmpeg) {
  const WEB = 8470 + n;
  const CDP = 9370 + n;
  const profile = mkdtempSync(join(tmpdir(), "bvplus-demo-"));
  const server = spawn(process.execPath, [join(e2e, "server.js")], { env: { ...process.env, WEB_PORT: String(WEB) }, stdio: "ignore" });
  await sleep(500);
  const edge = spawn(EDGE, ["--headless=new", "--mute-audio", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, `--remote-debugging-port=${CDP}`,
    `--host-resolver-rules=MAP bitvest.io 127.0.0.1:${WEB}`, "--ignore-certificate-errors", `--load-extension=${root}`, `--force-device-scale-factor=${SCALE}`, "--window-size=900,900", "https://bitvest.io/"], { stdio: "ignore" });
  const failed = [];
  let send;
  try {
    let ver;
    for (let i = 0; i < 80 && !ver; i++) try { ver = await (await fetch(`http://127.0.0.1:${CDP}/json/version`)).json(); } catch { await sleep(250); }
    const ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let seq = 0;
    const pending = new Map();
    const contexts = []; // the page's JavaScript worlds: its own, and the extension's
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.method === "Runtime.executionContextsCleared") contexts.length = 0;
      else if (d.method === "Runtime.executionContextCreated") contexts.push(d.params.context);
      pending.get(d.id)?.(d);
      pending.delete(d.id);
    };
    send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); });
    let page, sw;
    for (let i = 0; i < 80 && !(page && sw); i++) {
      const all = (await send("Target.getTargets")).result.targetInfos;
      page = all.find((t) => t.type === "page" && t.url.includes("bitvest.io"));
      sw = all.find((t) => t.type === "service_worker" && t.url.endsWith("/src/background.js"));
      if (!(page && sw)) await sleep(250);
    }
    const attach = async (targetId) => (await send("Target.attachToTarget", { targetId, flatten: true })).result.sessionId;
    const s = await attach(page.targetId);
    const ss = await attach(sw.targetId);
    const evaluate = async (session, expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
      if (r.result?.exceptionDetails) throw new Error(`${expression.slice(0, 120)} → ${r.result.exceptionDetails.exception?.description?.slice(0, 200) || r.result.exceptionDetails.text}`);
      return r.result?.result?.value;
    };
    for (let i = 0; i < 40 && !(await evaluate(ss, STUBS).catch(() => false)); i++) await sleep(150);
    await send("Runtime.enable", {}, s);
    await send("Emulation.setDeviceMetricsOverride", { width: SIZE, height: SIZE, deviceScaleFactor: 0, mobile: false }, s);

    while (queue.length) {
      const id = queue.shift();
      const from = Date.now();
      try {
        await record(id, { send, s, ss, contexts, evaluate, attach, look, ffmpeg, extId: new URL(sw.url).host });
        console.log(`✓ ${id} (${((Date.now() - from) / 1000).toFixed(0)} s, ${(statSync(join(out, `${id}.webm`)).size / 1024).toFixed(0)} KB)`);
      } catch (err) {
        failed.push(id);
        console.log(`✗ ${id}: ${err.message}`);
      }
    }
    await send("Browser.close");
  } finally {
    await sleep(800);
    edge.kill();
    server.kill();
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {}
  }
  return failed;
}

async function record(id, x) {
  const P = (e) => x.evaluate(x.s, e);
  const ev = (e) => x.evaluate(x.ss, e);
  const q = JSON.stringify;
  const until = async (test, what, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await test()) return;
    throw new Error(`waited too long for ${what}`);
  };
  const load = async () => {
    await P("window.__old = true");
    await x.send("Page.reload", {}, x.s);
    await until(() => P("!window.__old && !!document.querySelector('[data-tab=bvplus]')").catch(() => false), "the page");
    await P(`(${stageJs})(${q(x.look.site)}, ${q(x.look.ours)}, ${q("data:image/png;base64," + readFileSync(join(root, "icons/icon-128.png")).toString("base64"))})`);
    await sleep(300);
  };

  // Filming: pictures as fast as they come, each with its time.
  const frames = [];
  let filming = false;
  let clock = 0;
  let resumed = 0;
  let loop = null;
  const now = () => clock + (filming ? Date.now() - resumed : 0);
  const film = () => {
    filming = true;
    resumed = Date.now();
    loop = (async () => {
      while (filming) {
        const at = now();
        const r = await x.send("Page.captureScreenshot", { format: "jpeg", quality: 95 }, x.s);
        if (r.result?.data) frames.push({ at, data: Buffer.from(r.result.data, "base64") });
        else await sleep(20);
      }
    })();
  };
  const cut = async () => {
    clock = now();
    filming = false;
    await loop;
  };

  // The pointer is drawn, and the real one goes with it.
  let px = 300, py = 340;
  const find = (sel, text) => `((list) => ${text === undefined ? "list.at(-1)" : `list.find((e) => e.textContent.trim() === ${q(text)}) || list.find((e) => e.textContent.includes(${q(text)}))`})([...document.querySelectorAll(${q(sel)})].filter((e) => e.getClientRects().length))`;
  const spot = async (sel, text, at = [0.5, 0.5]) => {
    const p = await P(`(() => { const e = ${find(sel, text)}; if (!e) return null; e.scrollIntoView({ block: "nearest", behavior: "instant" }); const r = e.getBoundingClientRect(); return [r.x + r.width * ${at[0]}, r.y + r.height * ${at[1]}] })()`);
    if (!p) throw new Error(`nothing to point at: ${sel} ${text ?? ""}`);
    return p;
  };
  const mouse = (type, more = {}) => x.send("Input.dispatchMouseEvent", { type, x: px, y: py, ...more }, x.s);
  const glide = async ([tx, ty], buttons = 0) => {
    const ms = Math.max(260, Math.min(900, Math.hypot(tx - px, ty - py) * 1.9));
    const [sx, sy] = [px, py];
    const t0 = Date.now();
    const drawn = P(`demo.glide(${tx}, ${ty}, ${ms})`);
    if (buttons)
      for (let k = 0; k < 1; ) {
        k = Math.min(1, (Date.now() - t0) / ms);
        const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2;
        [px, py] = [sx + (tx - sx) * e, sy + (ty - sy) * e];
        await mouse("mouseMoved", { button: "left", buttons: 1 });
        await sleep(15);
      }
    await drawn;
    [px, py] = [tx, ty];
    await mouse("mouseMoved", buttons ? { button: "left", buttons: 1 } : {});
  };

  const d = {
    P, ev, sleep, until, film, cut, load,
    store: (o) => ev(`chrome.storage.local.set(${q(o)}).then(() => true)`),
    caption: (text) => P(`demo.caption(${q(text)})`),
    point: async (sel, text, at) => glide(await spot(sel, text, at)),
    async click(sel, text, at) {
      await glide(await spot(sel, text, at));
      await sleep(180);
      await P("demo.press(true)");
      await mouse("mousePressed", { button: "left", clickCount: 1 });
      await sleep(110);
      await mouse("mouseReleased", { button: "left", clickCount: 1 });
      await P("demo.press(false)");
      await sleep(250);
    },
    async drag(sel, text, dx, dy) {
      await glide(await spot(sel, text, [0.3, 0.5]));
      await sleep(200);
      await P("demo.press(true)");
      await mouse("mousePressed", { button: "left", clickCount: 1 });
      await glide([px + dx, py + dy], 1);
      await mouse("mouseReleased", { button: "left", clickCount: 1 });
      await P("demo.press(false)");
      await sleep(200);
    },
    // The browser draws a list's choices outside the page, so they can't be
    // filmed: point, press, and the new choice is there.
    async choose(sel, value) {
      await glide(await spot(sel));
      await sleep(200);
      await P("demo.press(true)");
      await sleep(160);
      await P(`(() => { const s = ${find(sel)}; s.value = ${q(value)}; if (s.value !== ${q(value)}) throw new Error("no choice ${value}"); s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); demo.press(false) })()`);
      await sleep(400);
    },
    async type(sel, text) {
      await d.click(sel);
      await P(`${find(sel)}.select?.()`);
      for (const c of text) {
        await x.send("Input.insertText", { text: c }, x.s);
        await sleep(75);
      }
      await sleep(250);
    },
    // Moves a range slider in steps, as dragging does.
    async slide(sel, to) {
      await glide(await spot(sel));
      await P("demo.press(true)");
      const [from, min, max, step, left, width, y] = await P(`(() => { const s = ${find(sel)}, r = s.getBoundingClientRect(); return [+s.value, +s.min, +s.max, +s.step, r.x, r.width, r.y + r.height / 2] })()`);
      const at = (v) => left + 8 + ((v - min) / (max - min)) * (width - 16);
      await glide([at(from), y]);
      const n = 24;
      for (let i = 1; i <= n; i++) {
        const v = Math.round((from + ((to - from) * i) / n) / step) * step;
        await P(`(() => { const s = ${find(sel)}; if (+s.value !== ${v}) { s.value = ${v}; s.dispatchEvent(new Event("input", { bubbles: true })) } demo.put(${at(v)}, ${y}) })()`);
        px = at(v);
        await sleep(45);
      }
      await P("demo.press(false)");
      await sleep(250);
    },
    scroll: (sel, to, ms = 700) => P(`demo.scroll(${find(sel)}, ${to}, ${ms})`),
    tab: (name) => d.click(`.side-tabs .tab[data-tab="${name}"]`),
    openTab: (name) => P(`demo.tab(${q(name)})`),
    // The Plus panel with only these rows in it (all of them without a list).
    panel: (labels) => P(`demo.panel(${q(labels ?? null)})`),
    // Flips a setting without showing it.
    on: (label) => P(`demo.setting(${q(label)}).querySelector("input.bvplus-switch").click()`),
    flip: async (label) => {
      await P(`demo.mark(demo.setting(${q(label)}).querySelector("input.bvplus-switch"))`);
      await d.click(".demo-target", undefined, [0.5, 0.5]);
    },
    rowButton: async (label) => {
      await P(`demo.mark(demo.setting(${q(label)}).querySelector(".bvplus-row-btn"))`);
      await d.click(".demo-target");
    },
    // Waits for the extension's next desktop alert and draws it.
    async alert(match) {
      let a;
      await until(async () => (a = (await ev("__alerts.splice(0)")).find((n) => !match || match.test(`${n.title} ${n.message}`))), `an alert ${match ?? ""}`);
      await P(`demo.toast(${q(a)})`);
    },
    clearAlerts: () => ev("__alerts.length = 0"),
    poster: async () => {
      const r = await x.send("Page.captureScreenshot", { format: "jpeg", quality: 74 }, x.s);
      writeFileSync(join(out, `${id}.jpg`), Buffer.from(r.result.data, "base64"));
    },
    // A page of the extension's own, as a picture.
    async pageShot(path, width, ready) {
      const { result } = await x.send("Target.createTarget", { url: `chrome-extension://${x.extId}/${path}`, newWindow: true });
      const t = await x.attach(result.targetId);
      await until(() => x.evaluate(t, ready).catch(() => false), path);
      const height = await x.evaluate(t, "Math.ceil(document.body.getBoundingClientRect().height)");
      await x.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 0, mobile: false }, t);
      await sleep(200);
      const shot = await x.send("Page.captureScreenshot", { format: "png" }, t);
      await x.send("Target.closeTarget", { targetId: result.targetId });
      return { src: `data:image/png;base64,${shot.result.data}`, width, height };
    },
    // As if another tab were in front: the extension is told the page isn't
    // in focus. (Really leaving it would stop the filming.)
    async unfocus() {
      const inPage = x.contexts.filter((c) => c.origin.startsWith("chrome-extension://"));
      if (!inPage.length) throw new Error("the extension's side of the page wasn't found");
      for (const c of inPage) await x.send("Runtime.evaluate", { expression: "document.hasFocus = () => false", contextId: c.id }, x.s);
    },
  };

  // The bet feed under a drawn browser, for the demo of its tabs.
  d.feed = async () => {
    await P(`demo.inBrowser(); demo.feed()`);
    await sleep(1100); // the page hooks up its tabs a little late
  };

  const scene = scenes[id];
  await ev("chrome.storage.local.clear().then(() => chrome.storage.session.clear()).then(() => true)");
  await ev("__alerts.length = 0");
  await d.store({ alertWhenFocused: true, updateCheck: false, ...(scene.settings || {}) });
  await load();
  await scene.setup?.(d);
  await mouse("mouseMoved");
  await d.caption(scene.first || "");
  await sleep(350);
  film();
  try {
    await scene.play(d);
    await sleep(scene.hold ?? 2200);
  } catch (err) {
    await cut();
    if (process.env.DEMO_OUT && frames.length) writeFileSync(join(out, `${id}.failed.jpg`), frames.at(-1).data); // what it looked like
    if (process.env.DEMO_PROBE) console.log(await P(process.env.DEMO_PROBE)); // for working on a scene
    throw err;
  }
  await cut();
  if (!existsSync(join(out, `${id}.jpg`))) writeFileSync(join(out, `${id}.jpg`), frames.at(-1).data);
  await encode(frames, clock, join(out, `${id}.webm`), x.ffmpeg);
}

async function encode(frames, total, file, ffmpeg) {
  const ff = spawn(ffmpeg, ["-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "pipe:0", "-y", "-an",
    "-c:v", "libvpx-vp9", "-crf", "33", "-b:v", "0", "-deadline", "good", "-cpu-used", "3", "-row-mt", "1", "-threads", "4", "-g", "250", "-pix_fmt", "yuv420p", file], { stdio: ["pipe", "ignore", "inherit"] });
  const done = new Promise((r) => ff.on("close", r));
  ff.stdin.on("error", () => {});
  let j = 0;
  for (let t = 0; t < total; t += 1000 / FPS) {
    while (j + 1 < frames.length && frames[j + 1].at <= t) j++;
    if (!ff.stdin.write(frames[j].data)) await new Promise((r) => ff.stdin.once("drain", r));
  }
  ff.stdin.end();
  if (await done) throw new Error("ffmpeg failed");
}

const wanted = process.argv.slice(2);
const unknown = wanted.filter((id) => !scenes[id]);
if (unknown.length) throw new Error(`No such demo: ${unknown.join(", ")}. There are: ${Object.keys(scenes).join(", ")}`);
mkdirSync(out, { recursive: true });
if (!existsSync(join(e2e, "key.pem"))) execFileSync("bash", [join(e2e, "run.sh")], { env: { ...process.env, PART: "cert" } });
const look = await siteLook();
const ffmpeg = findFfmpeg();
const queue = wanted.length ? wanted : Object.keys(scenes);
const failed = (await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, (_, n) => worker(n, queue, look, ffmpeg)))).flat();
if (failed.length) {
  console.error(`Not recorded: ${failed.join(", ")}`);
  process.exit(1);
}
process.exit(0);
