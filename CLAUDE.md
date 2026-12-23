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

On every push to `main`, `.github/workflows/site.yml` regenerates both lists,
commits any change, and deploys `docs/` to GitHub Pages. It fails if a panel row
isn't in `features.json`, so a missed entry shows up as a failed run.

## Bump the version when shipping

Installed copies check `version` in `manifest.json` on `main` to tell users an
update is out (`src/updates.js`). When a change to `src/`, `manifest.json` or
`icons/` is meant for users, raise the version in that change.

While Bitvest Plus is in alpha, raise only the last number, once per shipped
batch (features or fixes alike): 0.6.1, 0.6.2, … The middle number goes up only
when the user decides a batch is a milestone, and 1.0 is the user's call too.
The update check compares each part as a number, so 0.6.10 follows 0.6.9.
