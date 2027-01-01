# Bitvest Plus

## Features must stay listed on the README and the website

`docs/features.json` is the one list of features. The README's feature list
(between the `features:start` / `features:end` markers) and the website's
feature cards in `docs/index.html` (between `cards:start` / `cards:end`) are
generated from it. Never edit those sections by hand.

Whenever a change adds, removes, renames or changes what a feature or setting
does (any `switchRow` / `selectRow` in `src/`), in the same change:

1. Update `docs/features.json`. Names must match the panel labels exactly. A new
   utility also needs a website card in `cards` (new, or added to an existing
   card's `covers`).
2. Run `node scripts/sync-features.mjs` to regenerate the README and site cards.
3. Run `node scripts/sync-features.mjs --check`. It must pass.

Each website card opens a popup with a short video and steps: its `id` and
`steps` in `features.json`, and `docs/demos/<id>.webm` and `.jpg`. The videos are
recorded, not edited: when a change alters what a demo shows, or adds a card,
update its scene in `scripts/demos/scenes.mjs`, run
`node scripts/demos/record.mjs <id>` (no id: all of them) and look at the result.
Only made-up names and numbers go in them.

On every push to `main`, `.github/workflows/site.yml` regenerates both lists,
commits any change, and deploys `docs/` to GitHub Pages. It fails if a panel row
isn't in `features.json`, so a missed entry shows up as a failed run.

## Bump the version when shipping

Installed copies check `version` in `manifest.json` on `main` to tell users an
update is out (`src/updates.js`). When a change to `src/`, `manifest.json` or
`icons/` is meant for users, raise the version in that change.

Raise only the last number, once per shipped batch (features or fixes alike):
1.0.1, 1.0.2, … The first and middle numbers go up only when the user decides a
batch is a milestone. The update check compares each part as a number, so 1.0.10
follows 1.0.9.
