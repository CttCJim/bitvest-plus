#!/usr/bin/env node
// Keeps the README's feature list and the website's feature cards in step
// with docs/features.json, and features.json in step with the extension.
//
//   node scripts/sync-features.mjs          rewrite README.md and docs/index.html
//   node scripts/sync-features.mjs --check  change nothing; exit 1 if anything is out of date
//
// It fails (exit 1) when:
// - a row in the Plus panel (the label of a switchRow, selectRow, numberRow or
//   actionRow call in src/) isn't named in features.json, or a name there matches no row,
// - a utility isn't covered by any website card,
// - the categories differ from the panel's (CATEGORIES in src/core.js),
// - with --check, README.md or docs/index.html differ from what it would write.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const check = process.argv.includes("--check");
const problems = [];

const data = JSON.parse(read("docs/features.json"));

// ------------------------------------------------------------ panel labels
// switchRow(key, "Label", ...) / selectRow(key, "Label", ...); key may be a
// string or a constant, and the call may span lines.
const panel = new Map(); // label -> file
for (const f of readdirSync(join(root, "src"))) {
  if (!f.endsWith(".js")) continue;
  const src = read(`src/${f}`);
  for (const m of src.matchAll(/\b(?:switchRow|selectRow|soundRow)\(\s*(?:"[^"]*"|[\w.]+)\s*,\s*"([^"]+)"/g)) {
    panel.set(m[1], f);
  }
  // numberRow(key, "Label" or () => `Label (${unit})`, ...): the part before the unit.
  for (const m of src.matchAll(/\bnumberRow\(\s*"[^"]*"\s*,\s*(?:"([^"]+)"|\(\) => `([^`$]+?) \(\$\{)/g)) panel.set(m[1] || m[2], f);
  // actionRow("Label", ...)
  for (const m of src.matchAll(/\bactionRow\(\s*"([^"]+)"/g)) panel.set(m[1], f);
}

// The panel's categories, from CATEGORIES in src/core.js.
const titles = [...read("src/core.js").matchAll(/\{ id: "\w+", title: "([^"]+)"/g)].map((m) => m[1]);
if (titles.join("|") !== data.categories.map((c) => c.title).join("|")) {
  problems.push(`The categories in docs/features.json don't match the panel's (src/core.js): ${titles.join(", ")}.`);
}

// { name, details } is a utility; { names: [[name, default]], details } settings.
const features = data.categories.flatMap((c) => c.features);
const listed = new Set([
  ...features.flatMap((f) => (f.name ? [f.name] : f.names.map(([n]) => n))),
]);
for (const [label, file] of panel) {
  if (!listed.has(label)) problems.push(`"${label}" (src/${file}) is a panel row but isn't in docs/features.json.`);
}
for (const name of listed) {
  if (!panel.has(name)) problems.push(`"${name}" is in docs/features.json but no panel row has that label (renamed or removed?).`);
}
const covered = new Set(data.cards.flatMap((c) => c.covers));
for (const u of features.filter((f) => f.name)) {
  if (!covered.has(u.name)) problems.push(`Utility "${u.name}" isn't covered by any website card in docs/features.json.`);
}
for (const name of covered) {
  if (!listed.has(name)) problems.push(`Card covers "${name}", which isn't a feature in docs/features.json.`);
}

// ------------------------------------------------------------ README
function wrap(text, width = 80, indent = "  ") {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      lines.push(line);
      line = indent + word;
    } else line = next;
  }
  lines.push(line);
  return lines.join("\n");
}
const bullet = (head, details) => wrap(`- ${head}${details ? `: ${details}` : "."}`);

const readmeList = data.categories
  .map(({ title, features }) =>
    [
      `**${title}**`,
      ...features.map((f) => {
        if (f.name) return bullet(`**${f.name}**`, f.details);
        const heads = f.names.map(([n, d]) => `**${n}**${d ? ` (${d})` : ""}`);
        const head = heads.length > 1 ? `${heads.slice(0, -1).join(", ")} and ${heads.at(-1)}` : heads[0];
        return bullet(head, f.details);
      }),
    ].join("\n")
  )
  .join("\n\n");

// ------------------------------------------------------------ website
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cards = data.cards
  .map(
    (c) => `      <article class="card">
        <div class="ico">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${esc(c.icon)}"/></svg>
        </div>
        <h3>${esc(c.title)}</h3>
        <p>${esc(c.text)}</p>
      </article>`
  )
  .join("\n\n");

// ------------------------------------------------------------ write
function replaceBetween(file, start, end, body) {
  const text = read(file);
  const a = text.indexOf(start);
  const b = text.indexOf(end);
  if (a < 0 || b < a) {
    problems.push(`${file} is missing its ${start} … ${end} markers.`);
    return;
  }
  const next = `${text.slice(0, a + start.length)}\n${body}\n${text.slice(b)}`;
  if (next === text) return;
  if (check) problems.push(`${file} is out of date. Run: node scripts/sync-features.mjs`);
  else {
    writeFileSync(join(root, file), next);
    console.log(`updated ${file}`);
  }
}
// The site shows the version from manifest.json.
const version = JSON.parse(read("manifest.json")).version;
{
  const file = "docs/index.html";
  const text = read(file);
  const next = text.replace(/(<!-- version -->)[^<]*(<!-- \/version -->)/g, `$1${version}$2`);
  if (!/<!-- version -->/.test(text)) problems.push(`${file} is missing its <!-- version --> marker.`);
  else if (next !== text) {
    if (check) problems.push(`${file} shows an old version. Run: node scripts/sync-features.mjs`);
    else {
      writeFileSync(join(root, file), next);
      console.log(`updated ${file} (version ${version})`);
    }
  }
}
replaceBetween("README.md", "<!-- features:start (generated from docs/features.json) -->", "<!-- features:end -->", readmeList);
replaceBetween("docs/index.html", "<!-- cards:start (generated from docs/features.json) -->", "    <!-- cards:end -->", cards);

if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join("\n"));
  process.exit(1);
}
console.log(`✓ ${panel.size} panel rows, all listed; README and site cards ${check ? "up to date" : "in step"}.`);
