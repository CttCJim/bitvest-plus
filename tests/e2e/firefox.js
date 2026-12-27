// Loads the package from "node scripts/firefox.mjs build" in headless Firefox
// (a new, empty profile) on the stand-in bitvest.io, over WebDriver BiDi.
// Needs Node 22+ and Firefox; run run.sh once first (it makes the certificate).
const { spawn } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");
const WEB_PORT = 8450, BIDI_PORT = 9341;
const root = path.join(__dirname, "../..");
const { version } = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const pkg = path.join(root, "web-ext-artifacts", `bitvest-plus-firefox-${version}.zip`);
const exe = process.env.FIREFOX || "C:/Program Files/Mozilla Firefox/firefox.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "bvplus-ff-"));
  // Every host name goes to this computer, so nothing real is contacted.
  fs.writeFileSync(path.join(profile, "user.js"), 'user_pref("network.dns.forceResolve", "127.0.0.1");\nuser_pref("network.trr.mode", 5);\nuser_pref("media.volume_scale", "0.0");\n');
  const server = spawn(process.execPath, [path.join(__dirname, "server.js")], { env: { ...process.env, WEB_PORT } });
  const ff = spawn(exe, ["--headless", "--no-remote", "--profile", profile, `--remote-debugging-port=${BIDI_PORT}`, "about:blank"], { stdio: "ignore" });
  const timer = setTimeout(() => { console.log("FAIL  timed out"); process.exitCode = 1; stop(); }, 60000);
  let ws;
  const stop = async () => {
    clearTimeout(timer);
    try { ws.send(JSON.stringify({ id: 99999, method: "browser.close", params: {} })); } catch {}
    await sleep(1500);
    ff.kill();
    server.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
    process.exit(process.exitCode || (failed ? 1 : 0));
  };
  try {
    for (let i = 0; i < 80 && ws?.readyState !== 1; i++) {
      ws = new WebSocket(`ws://127.0.0.1:${BIDI_PORT}/session`);
      await new Promise((r) => { ws.onopen = ws.onerror = r; });
      if (ws.readyState !== 1) await sleep(250);
    }
    let seq = 0;
    const pending = new Map();
    const errors = [];
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.method === "log.entryAdded" && d.params.level === "error") errors.push(d.params.text);
      pending.get(d.id)?.(d);
      pending.delete(d.id);
    };
    const send = (method, params = {}) => new Promise((ok, no) => {
      const id = ++seq;
      pending.set(id, (d) => (d.type === "error" ? no(new Error(`${method}: ${d.message}`)) : ok(d.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send("session.new", { capabilities: { alwaysMatch: { acceptInsecureCerts: true } } });
    await send("session.subscribe", { events: ["log.entryAdded"] });
    const { extension } = await send("webExtension.install", { extensionData: { type: "archivePath", path: pkg } });
    check("Firefox takes the package", extension === "bitvest-plus@cttcjim", extension);
    const { contexts } = await send("browsingContext.getTree");
    const context = contexts[0].context;
    await send("browsingContext.navigate", { context, url: `https://bitvest.io:${WEB_PORT}/`, wait: "complete" });
    const P = async (expression) => {
      const r = await send("script.evaluate", { expression, target: { context }, awaitPromise: true });
      return r.type === "exception" ? `EXC: ${r.exceptionDetails.text}` : r.result.value;
    };
    for (let i = 0; i < 40 && !(await P("!!document.querySelector('[data-tab=bvplus]')")); i++) await sleep(250);
    check("the Plus tab is there, with its icon", (await P("document.querySelector('[data-tab=bvplus] > svg')?.getBoundingClientRect().width > 5")) === true);
    await P("document.querySelector('[data-tab=bvplus]').click(), true");
    await sleep(500);
    const text = await P("document.querySelector('.section.bvplus').textContent");
    check("the Plus panel has its features", /Quest assist/.test(text) && /Values on hover/.test(text));
    check("title-bar icons drawn", (await P("[...document.querySelectorAll('.bvplus-corner > *')].every((b) => b.querySelector('svg')) && document.querySelectorAll('.bvplus-corner > *').length >= 4")) === true);
    check("no update switch or notice: Firefox does the updating", !/Check for updates/.test(text) && (await P("!document.querySelector('.bvplus-update')")) === true);
    check("no errors from Bitvest Plus", !errors.some((e) => /bvplus|BVPlus|moz-extension/i.test(e)), errors.join(" | ").slice(0, 300));
  } catch (err) {
    check("the run finished", false, String(err.message || err));
  }
  await stop();
})();
