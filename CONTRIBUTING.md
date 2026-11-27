# Contributing

Thanks for taking a look. This is a small, deliberately simple project — plain
HTML, CSS and JavaScript, no build step, no dependencies beyond d3 from a CDN.
Please keep it that way.

## Run it

```bash
git clone https://github.com/RudrakshSugandhi/inception-map.git
cd inception-map
python3 -m http.server     # or: npx serve
```

Open the address it prints. Opening `index.html` straight from disk will not
work — browsers block it from reading `data/map.json`.

## Where things live

```
index.html          page structure
css/style.css       all styling; colours are CSS variables at the top
js/app.js           everything the page does
data/map.json       the map itself
scripts/check.js    validates data/map.json
AGENTS.md           how a coding assistant should edit the map
```

`js/app.js` is one file in labelled sections: config, helpers, structure,
loading and saving, actions, map, panels, controls. Add code to the section it
belongs to rather than the bottom.

## Before you open a pull request

- `node scripts/check.js` passes.
- The page loads with no console errors.
- You have clicked through the change in a browser. Screenshots in the PR are
  very welcome, especially for anything visual.
- Check it in **both light and dark** — there are two themes, and the toggle is
  behind the **Details** arrow on the right.
- Check it at phone width. The layout is responsive and easy to break.

## House style

- **No build step and no new dependencies.** If something needs npm, it almost
  certainly does not belong here.
- **Colours come from the CSS variables** at the top of `style.css`. Never
  hard-code a hex value in a rule; it will break one of the two themes.
- **Write comments that say why, not what.** The existing ones explain the
  reasoning behind a decision, not the mechanics of the line below.
- **Plain words in the interface.** "Got it, go back", not "Mark as complete".
  The app talks the way a person thinks about their own reading.
- Match the surrounding code. Two-space indent, double quotes, semicolons.

## Changing the data format

`data/map.json` is the whole product. If you add or change a field:

1. Update `normalize()` and `toFile()` in `js/app.js` so an old file still loads.
2. Update the validation in `scripts/check.js`.
3. Update the field reference in `AGENTS.md`.
4. Make sure an existing `map.json` without the new field still opens cleanly.

## Good first contributions

- Keyboard shortcuts for the common actions (go deeper, got it, park).
- Undo for status changes and deletes.
- Export a journey to Markdown.
- Better label placement when the sphere is turned side-on and captions crowd.
- Writing `data/map.json` straight to disk via the File System Access API,
  instead of downloading it and moving the file by hand.

## Reporting a bug

Open an issue with what you did, what you expected, what happened, your browser,
and the contents of `data/map.json` if it is relevant — a map that triggers the
bug is the fastest possible repro.

## Pull requests

Branch off `main`, keep the change focused on one thing, and describe what it
does in plain language. Small and obviously correct beats large and clever.
