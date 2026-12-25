# Kości

A touch-friendly scorekeeper for the Polish dice game *kości*, made for a tablet.
Players roll real dice; the app keeps score. It is a static site with no backend:
all data stays in the tablet's browser, and it works offline once opened.

Needs Safari 15.4+ or a recent Chrome.

## Hosting

`.github/workflows/pages.yml` tests every push and deploys `site/` to GitHub Pages from `main`.
Enable it once under **Settings → Pages → Source: GitHub Actions**.

On the tablet, open the page and add it to the home screen *before* playing.
On iPad, Safari may otherwise delete the data after about a week without use,
and the home-screen app does not share data with Safari.

## Development

No build step and no dependencies.

    npm start   # http://localhost:8000
    npm test

- `site/js/rules.js`: scoring rules, pure functions
- `site/js/store.js`: games, undo, history, backups
- `site/js/app.js`: user interface
- `site/js/theme.js`: light/dark choice, saved per device
- `site/sw.js`: offline cache; list any new file in `FILES`

## Scoring decisions

- PRG is shown in brackets until all six upper boxes are filled, and PRD until all
  eleven lower boxes are filled or one is crossed out. Bracketed bonuses are not in the totals.
- Typed scores are final, already doubled. Impossible ones are flagged but can be saved.
- The player to move is the first one with the fewest filled boxes.

Do not commit score backups, spreadsheets or player names: this repository is public.
