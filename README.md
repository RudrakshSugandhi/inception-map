<p align="center">
  <img src="assets/banner.png" alt="Inception Map" width="520">
</p>

You read one thing, don't get a word in it, go read that, and three levels later
you've lost the thread. This maps the maze.

## Run it

```bash
python3 -m http.server     # or: npx serve
```

Open the address it prints. Opening `index.html` directly won't work — browsers
block it from reading `data/map.json`.

## Use it

| | |
|---|---|
| **+ New origin** | What you set out to understand |
| **+ Go deeper** | Something confused you — note *what*, and it becomes a new dot |
| **Got it, go back** | Write what you understood; you pop up one level |
| **Park it** | Later. Shows under **Left open** |
| **Revise** | Replay a journey, as explored or basics first |

**Hover** a dot for the short version, **click** it for the full screen,
**drag** the map to turn it. Shift-drag pans, wheel zooms, **FIT** re-frames.
Search and settings live behind the **Details** arrow on the right.

## Your notes

One file: `data/map.json`. Browser edits stay in the browser until you click
**Save map file**, then drop it back into `data/`.

Or just tell an assistant what happened:

> I was reading about attention and didn't get softmax, so I opened a softmax explainer.

`AGENTS.md` tells it how to update the file. `node scripts/check.js` checks the
file for mistakes.

## Files

```
index.html          the page
css/style.css       look and feel (colors are variables at the top)
js/app.js           everything the page does
data/map.json       your map
scripts/check.js    checks map.json for mistakes
AGENTS.md           instructions for Codex, Claude and other assistants
```
