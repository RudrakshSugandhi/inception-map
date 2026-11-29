# Instructions for coding assistants (Codex, Claude, Copilot and others)

Inception Learning maps the maze you wander into while studying. The user starts on an
**origin** (what they set out to understand). When something confuses them they
**go deeper** into another topic, page or video, and note **why**. When they
understand it they **go back** one level. The map shows every level, what was
understood at each one, and the way back to the origin.

## The only file you usually need to change: the map in `data/maps/`

```json
{
  "updated": "2026-11-21T20:30:00.000Z",
  "current": "softmax",
  "items": [
    {
      "id": "softmax",
      "title": "Softmax",
      "link": "",
      "status": "open",
      "opened": "2026-11-21T19:50",
      "cameFrom": "attention-mechanism",
      "why": "How do the scores become weights that add up to 1?",
      "understood": "",
      "stuck": "",
      "notes": "",
      "tags": ["math"],
      "related": []
    }
  ]
}
```

Fields:

- `current`: the id of the item the user is on right now ("you are here").
- `id`: lowercase words joined by hyphens, made from the title, unique.
- `status`: `open` (still working on it), `understood`, or `parked` (left for later).
- `opened`: when it was opened, `YYYY-MM-DDTHH:MM` in the user's local time.
- `cameFrom`: the id of the item that sent the user here. `""` means it is an origin.
- `why`: what the user did not understand that made them open this. Use their words.
- `understood`: what they understood, in their own words. Never invent this.
- `stuck`: anything still unclear.
- `related`: ids of other items the user connected this to later. Add the link
  on both items.
- Every field should be present; use `""` or `[]` when empty.
- Items with `"example": true` are sample data; remove them when the user asks.

## Common requests

**"I was reading X and didn't get Y, so I opened Z."**
Add Z with `cameFrom` = X's id, `why` = the thing they didn't get,
`status: "open"`, `opened` = now. Set `current` to Z's id.

**"Got it. Z is basically ..."**
Set Z's `status` to `understood` and `understood` to their explanation.
Set `current` to Z's `cameFrom` (one level back up).

**"Park this, I'll come back later."**
Set `status` to `parked` and `current` to its `cameFrom`.

**"I'm starting something new: ..."**
Add an item with `cameFrom: ""` and make it `current`.

**"Where did I start?" / "What's still open?"**
Follow `cameFrom` from `current` up to the origin; list items whose status is
`open` or `parked`.

After any change: set `updated` to the current time, run
`node scripts/check.js`, fix anything it reports, and commit with a short message
such as `Go deeper: Softmax (from Attention mechanism)`.

## Running it

Plain HTML, CSS and JavaScript, no build step. Serve the folder (VS Code Live
Server, `npx serve`, or `python3 -m http.server`) and open the printed address.
Opening `index.html` directly from disk will not load `data/map.json`.

## Code layout

- `index.html`: page structure
- `css/style.css`: styling (colors are CSS variables at the top, light and dark)
- `js/app.js`: loading and saving, the map (d3), the side panel, the form
- `scripts/check.js`: validates every map listed in `data/maps.json`

Each map is its own file in `data/maps/`, listed in `data/maps.json`:

```json
{ "maps": [ { "id": "machine-unlearning", "title": "Machine Unlearning", "file": "machine-unlearning.json" } ] }
```

Maps are kept apart on purpose — separate subjects, separate files, each with its
own `current`. Ask which map a change belongs to if it is not obvious. A single
`data/map.json` still works if there is no index.

The map draws each item as a circle whose size grows with how much it opened up,
labelled underneath. **Sphere** places each item one step out from its parent in
3D, fanned around the parent's direction, then projects it with perspective
(`n.k` is the depth scale, `n.z` the depth); **Cloud** is a flat force
simulation given a small per-level `dz`. Layouts write world coordinates
(`wx/wy/wz`); `project()` turns them into the drawn `px/py` using a per-view
rotation that dragging the canvas changes. There is no side panel: hovering a dot shows a
short card next to it, and "More details" (or clicking the dot) opens the item
on a full screen that also carries the trail and what is left open. Escape or
"Back to the map" closes it. The bar along the bottom holds the actions for
wherever you are. The header holds only the title, **What is this?** (an about
page) and **+ New origin**; search, map shape, appearance, the counts and the
save button are in a drawer behind the **Details** tab on the right edge.
