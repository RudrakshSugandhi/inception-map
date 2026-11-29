<p align="center">
  <img src="assets/banner.png" alt="Inception Map" width="520">
</p>

You start reading something. A word or idea doesn't make sense, so you go read
about that. That opens up something else, and three levels later you have no
idea where you started. That is the maze; Inception Learning maps it.

Inception Learning keeps the map for you:

- **Origin**: the thing you set out to understand.
- **Go deeper**: when something confuses you and you open something else, you
  note *why*. That becomes a new level, wired to the one it came from.
- **You are here**: the trail from your origin down to where you are now,
  with the reason for every step.
- **Got it, go back**: write what you understood, and you are taken one level
  back up, to the thing you were reading before.
- **Park it**: not now, come back later. It shows up under **Left open**.
- **Revise**: step through a whole journey later, either in the order you
  explored it or basics first, and re-read what you understood at each level.
- **Connect the dots**: link any two items that turn out to be related.

## Run it in VS Code

1. Unzip and open the `inception-learning` folder in VS Code (**File > Open Folder**).
2. Install the **Live Server** extension.
3. Right-click `index.html` and choose **Open with Live Server**.

Or in a terminal inside the folder: `npx serve` (or `python3 -m http.server`)
and open the address it prints. Double-clicking `index.html` will not work,
because browsers block it from reading `data/map.json`.

## How to use it

The bar at the bottom of the map always shows where you are and the three
things you can do from there.

1. Click **+ New origin** and type what you want to understand.
2. Reading along, you hit something you don't get. Click **+ Go deeper**, write
   what you opened and why.
3. When it makes sense, click **Got it, go back** and write what you understood
   in a sentence or two. You land back on the level above.
4. Not worth it right now? **Park it, go back.**
5. Later, click any origin and **Revise this journey**.

Getting around the map:

- **Hover** a dot for the short version, **click** it for the full screen.
- **Drag** to turn the map by hand. Shift-drag pans, the wheel zooms, **FIT** re-frames.
- **Sphere** is a ball of points you can rotate; **Cloud** settles flat.
- Search, shape, appearance and your file are behind the **Details** arrow on the right.
- **What is this?** in the header explains the whole idea.

## Where your data lives

Each map is its own file in `data/maps/`, listed in `data/maps.json`. Switch
between them with the picker in the header, or start one with **+ New map** —
separate subjects stay completely separate, each remembering where you left off.

Edits you make in the browser are kept in that browser until you click **Save
map file**. That downloads that map's `.json`; put it in `data/maps/` and commit.

You can also skip the browser and just tell an assistant (Claude, Codex,
Copilot) in plain words, for example:

> I was reading about attention and didn't get softmax, so I opened a softmax explainer.

> Got it: softmax turns any list of scores into positive weights that add up to 1.

`AGENTS.md` tells the assistant exactly how to update the file. Run
`node scripts/check.js` any time to check the file for mistakes.

## Put it on GitHub

1. Create a new repository on github.com (for example `inception-learning`).
2. In this folder:
   ```bash
   git init
   git add .
   git commit -m "Inception Learning"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/inception-learning.git
   git push -u origin main
   ```
3. To host it: **Settings > Pages**, Source **Deploy from a branch**, Branch
   **main**, folder **/ (root)**. It goes live at
   `https://YOUR-NAME.github.io/inception-learning/` (free for public repos).

## Files

```
index.html          the page
css/style.css       look and feel (colors are variables at the top)
js/app.js           everything the page does
data/maps/          one file per map
data/maps.json      the list of maps
scripts/check.js    checks every map for mistakes
AGENTS.md           instructions for Codex, Claude and other assistants
```

The map starts with one origin, **Machine Unlearning**, and a single branch off
it. Build the rest as you actually read.

Sample items can be marked `"example": true`; when any are present the app shows
a **Remove examples** button that clears them in one click.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
