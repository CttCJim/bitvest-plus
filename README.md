# Bitvest Plus

Browser extension (Chrome and Firefox, Manifest V3) that adds player features to
[bitvest.io](https://bitvest.io). For now it adds a **Plus** tab to the site's
side menu, just above Help, with GitHub and Patreon icon links in its title bar, and
swaps the page's favicon for the Bitvest Plus icon so you can see it's active
(switchable under Settings in the Plus panel; settings live in extension storage).

On desktop the side menu is sized for 13 tabs, so the extension shares its
height between 14 to keep Help visible (see `src/content.css`).

## Layout

```
manifest.json      Extension manifest (shared by Chrome and Firefox)
src/content.js     Injects the side-menu tab and its panel (links, brand marks, settings)
src/content.css    Styles for the tab and panel
icons/icon.svg     Source icon; icon-16/32/48/128.png are rendered from it
```

## How the side menu works

- Menu items are `.side-tabs > .tab[data-tab="NAME"]`.
- Each one shows the panel `.tab-container > .section.NAME`. Hidden panels have the `closed` class, and the active tab has `active`.
- The site binds its click handlers straight to its own tab elements, so the Plus tab does its own switching in `content.js`. When a native tab is clicked, the Plus panel closes before the site's handler runs.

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
