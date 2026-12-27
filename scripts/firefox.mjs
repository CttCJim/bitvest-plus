#!/usr/bin/env node
// The signed Firefox version. See "Releasing" in README.md.
//
//   node scripts/firefox.mjs build            writes the package to upload to Mozilla
//   node scripts/firefox.mjs publish FILE     puts the signed .xpi on the website
//
// The package is the repo's extension files with two manifest changes: an
// update_url, so Firefox updates it by itself (src/updates.js then keeps out
// of the way), and no service_worker, which Firefox doesn't use.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://cttcjim.github.io/bitvest-plus/firefox";
const UPDATE_URL = `${SITE}/updates.json`;
const fail = (why) => {
  console.error(`✗ ${why}`);
  process.exit(1);
};

const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const gecko = manifest.browser_specific_settings.gecko;

const walk = (dir) =>
  readdirSync(join(root, dir))
    .sort()
    .flatMap((f) => (statSync(join(root, dir, f)).isDirectory() ? walk(`${dir}/${f}`) : `${dir}/${f}`));

// A plain .zip with fixed dates, so the same files always give the same package.
function zip(files) {
  const DATE = 0x5821; // 2024-01-01
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBytes = Buffer.from(name);
    const packed = deflateRawSync(data, { level: 9 });
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // version needed
    common.writeUInt16LE(0x800, 2); // names are UTF-8
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(nameBytes.length, 22);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), common, nameBytes, packed);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

// { name: () => contents } of a .zip, from its central directory.
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end < 0) fail("That file isn't an .xpi (or .zip).");
  const entries = {};
  let at = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    entries[buf.toString("utf8", at + 46, at + 46 + nameLength)] = () => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return method === 8 ? inflateRawSync(data) : data;
    };
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return entries;
}

function build() {
  gecko.update_url = UPDATE_URL;
  delete manifest.background.service_worker;
  const files = [
    ["manifest.json", Buffer.from(JSON.stringify(manifest, null, 2) + "\n")],
    ...[...walk("src"), ...walk("icons")].map((f) => [f, readFileSync(join(root, f))]),
  ];
  const out = `web-ext-artifacts/bitvest-plus-firefox-${manifest.version}.zip`;
  mkdirSync(join(root, "web-ext-artifacts"), { recursive: true });
  writeFileSync(join(root, out), zip(files));
  console.log(`✓ ${out} (${files.length} files). Upload it at https://addons.mozilla.org/developers/ ("On your own").`);
}

function publish(file) {
  if (!file) fail("Which file? node scripts/firefox.mjs publish path/to/signed.xpi");
  const buf = readFileSync(file);
  const entries = unzip(buf);
  if (!entries["manifest.json"]) fail("There's no manifest.json in that file.");
  const signed = JSON.parse(entries["manifest.json"]().toString("utf8"));
  const g = signed.browser_specific_settings?.gecko || {};
  if (g.id !== gecko.id) fail(`That's "${g.id}", not ${gecko.id}.`);
  if (!Object.keys(entries).some((n) => /^META-INF\/(mozilla\.rsa|cose\.sig)$/i.test(n))) fail("Mozilla hasn't signed that file. Download the signed .xpi, not the .zip you uploaded.");
  if (g.update_url !== UPDATE_URL) fail("That file has no update address, so Firefox would never update it. Build it with: node scripts/firefox.mjs build");
  const dir = join(root, "docs/firefox");
  const name = `bitvest-plus-${signed.version}.xpi`;
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (/^bitvest-plus-[\d.]+\.xpi$/.test(f) && f !== name) rmSync(join(dir, f)); // only the latest is offered
  writeFileSync(join(dir, name), buf);
  const update = {
    version: signed.version,
    update_link: `${SITE}/${name}`,
    update_hash: `sha256:${createHash("sha256").update(buf).digest("hex")}`,
    applications: { gecko: { strict_min_version: g.strict_min_version } },
  };
  writeFileSync(join(dir, "updates.json"), JSON.stringify({ addons: { [gecko.id]: { updates: [update] } } }, null, 2) + "\n");
  console.log(`✓ docs/firefox/${name} and updates.json are ready. Commit and push to publish ${signed.version}.`);
  if (signed.version !== manifest.version) console.log(`  Note: the repo is on ${manifest.version}, so Firefox players get an older version.`);
}

const [command, file] = process.argv.slice(2);
if (command === "build") build();
else if (command === "publish") publish(file);
else fail("Use: node scripts/firefox.mjs build | publish FILE");
