// HTTPS stand-in for bitvest.io: serves mock.html at every page path.
const https = require("https"), fs = require("fs"), path = require("path");
const dir = __dirname;
https
  .createServer({ key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) }, (req, res) => {
    if (req.url.startsWith("/favicon")) { res.statusCode = 404; return res.end(); }
    res.setHeader("content-type", "text/html");
    const wait = Number(/[?&]wait=(\d+)/.exec(req.url)?.[1]) || 0; // a slow reply, when a test asks for one
    setTimeout(() => res.end(fs.readFileSync(path.join(dir, "mock.html"))), wait);
  })
  .listen(Number(process.env.WEB_PORT) || 8443, "127.0.0.1", () => console.log("mock bitvest up"));
