# Bitvest Plus

Browser extension (Chrome and Firefox, Manifest V3) that adds player features to
[bitvest.io](https://bitvest.io). It adds a **Plus** tab to the site's side menu,
just above Help, with GitHub and Patreon links in its title bar.

## Features

**Utilities**
- **Quest Auto-Start** (off by default): starts your daily quests as soon as
  Bitvest allows it. It watches the quest timer the site already updates, so it
  makes no requests of its own, and it clicks only the site's own Start button.
  One open tab handles each start, a failed start waits 5 minutes before retrying,
  and a status line shows what it's doing.

**Settings**
- **Bitvest Plus tab icon** (on by default): shows the Bitvest Plus icon as the
  page's favicon.

Settings live in extension storage and stay in step across open bitvest tabs.

On desktop the side menu is sized for 13 tabs, so the extension shares its
height between 14 to keep Help visible (see `src/content.css`).

## Layout

```
manifest.json      Extension manifest (shared by Chrome and Firefox)
src/core.js        Shared settings and UI helpers (BVPlus); loaded first
src/favicon.js     Favicon swap
src/quests.js      Quest Auto-Start
src/panel.js       Side-menu tab and Plus panel, built from the features' rows; loaded last
src/content.css    Styles for the tab and panel
icons/icon.svg     Source icon; icon-16/32/48/128.png are rendered from it
```

A new feature is a new file between `core.js` and `panel.js` in the manifest. It
calls `BVPlus.define()` for its settings, `BVPlus.addRow("utilities" | "settings", ...)`
for its panel row, and `BVPlus.onStart()` to run once settings are loaded.

## How the side menu works

- Menu items are `.side-tabs > .tab[data-tab="NAME"]`.
- Each one shows the panel `.tab-container > .section.NAME`. Hidden panels have the `closed` class, and the active tab has `active`.
- The site binds its click handlers straight to its own tab elements, so the Plus tab does its own switching in `panel.js`. When a native tab is clicked, the Plus panel closes before the site's handler runs.

## Install for development

**Chrome / Edge**
1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder.

**Firefox**
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `manifest.json`.
3. If Firefox asks, allow the extension to access bitvest.io (MV3 host access is opt-in in Firefox).

After editing files, reload the extension and refresh the bitvest.io tab.

## Re-rendering the icon PNGs

Render `icons/icon.svg` at 512×512 with a transparent background (for example with
headless Chrome `--screenshot --default-background-color=00000000`), then scale it down
to 16, 32, 48 and 128 px.
