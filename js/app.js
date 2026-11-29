/* Inception Learning: a map of how one question leads you to the next.
 *
 * You start on an ORIGIN (the thing you set out to understand). When something
 * in it confuses you, you GO DEEPER into a new item and note WHY. When you have
 * understood an item you click GOT IT and the app walks you back one step.
 * Everything is saved in data/map.json:
 *
 *   current   the id of the item you are on right now ("you are here")
 *   items     every topic, page or video you opened
 *     cameFrom    the id of the item that sent you here ("" for an origin)
 *     why         what you did not understand that made you open this
 *     status      open | understood | parked
 *     understood  what you understood, in your own words
 *     stuck       what is still unclear
 *     related     ids of other items you later connected this to
 *
 * Browser edits are kept as a local draft until you click "Save map file",
 * which downloads a new map.json to put in data/ and commit.
 *
 * Sections: config, helpers, structure, loading/saving, actions, map, panels, controls.
 */
(function () {
  "use strict";

  /* ================= config ================= */
  const INDEX_FILE = "data/maps.json";          // the list of maps
  const MAPS_DIR = "data/maps/";
  const LEGACY_FILE = "data/map.json";          // single-map layout, still supported
  const DRAFT_PREFIX = "inception-learning-draft-v1";
  const LAST_MAP_KEY = "inception-learning-last-map";
  const LOCAL_MAPS_KEY = "inception-learning-local-maps";   // maps made here, not yet saved to a file
  const THEME_KEY = "inception-learning-theme";
  const STATUS = { open: "Open", understood: "Got it", parked: "Parked" };
  const R_MIN = 9, R_MAX = 26;        // a node grows with how much it opened up
  const RING = 210;                   // distance between one level and the next
  const LABEL_W = 150;                // room a label needs, used for fitting and collision
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = {
    items: new Map(),
    current: null,
    fileUpdated: null,
    dirty: false,
    selected: null,
    view: "radial",
    query: "",
    form: null,       // { mode, id, parent }
    revise: null,     // { root, order: "explored" | "foundations", i }
    loaded: false,
    firstFit: false,
    pendingDraft: null,
    maps: [],          // [{ id, title, file, local }]
    mapId: null        // the one being shown
  };
  const curMap = () => state.maps.find((m) => m.id === state.mapId) || null;

  /* ================= helpers ================= */
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const trunc = (s, n) => (s = String(s), s.length > n ? s.slice(0, Math.max(1, n - 1)).trimEnd() + "…" : s);
  const isStamp = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(s);

  function nowStamp() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16); // 2026-11-21T20:15 in your local time
  }
  function fmtWhen(s, withTime) {
    if (!isStamp(s)) return "";
    const d = new Date(s.length === 10 ? s + "T00:00" : s);
    const opts = { month: "short", day: "numeric" };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
    let out = d.toLocaleDateString(undefined, opts);
    if (withTime && s.length > 10) out += ", " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    return out;
  }
  function safeUrl(u) { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch (e) { return null; } }
  function slugify(title) {
    const base = String(title).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "item";
    let id = base, n = 2;
    while (state.items.has(id)) id = `${base}-${n++}`;
    return id;
  }
  const slugifyPlain = (t) => String(t).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "map";
  const tagList = (s) => String(s).split(",").map((t) => t.trim().replace(/^#/, "").toLowerCase()).filter(Boolean);

  /* Clean up one item from the file so a typo never breaks the app. */
  function normalize(r) {
    const id = String(r.id || "").trim();
    let cameFrom = Array.isArray(r.cameFrom) ? r.cameFrom[0] : r.cameFrom;
    cameFrom = cameFrom ? String(cameFrom) : "";
    if (cameFrom === id) cameFrom = "";
    const it = {
      id,
      title: String(r.title || "Untitled"),
      link: String(r.link || ""),
      status: STATUS[r.status] ? r.status : "open",
      opened: isStamp(r.opened) ? r.opened : "",
      cameFrom,
      why: String(r.why || ""),
      understood: String(r.understood || ""),
      stuck: String(r.stuck || ""),
      notes: String(r.notes || ""),
      tags: Array.isArray(r.tags) ? r.tags.map((t) => String(t).trim().replace(/^#/, "")).filter(Boolean) : [],
      related: Array.isArray(r.related) ? [...new Set(r.related.map(String))].filter((x) => x && x !== id) : []
    };
    if (r.example) it.example = true;
    return it;
  }
  function toFile(it) {
    const o = { id: it.id, title: it.title, link: it.link, status: it.status, opened: it.opened, cameFrom: it.cameFrom,
      why: it.why, understood: it.understood, stuck: it.stuck, notes: it.notes, tags: it.tags, related: it.related };
    if (it.example) o.example = true;
    return o;
  }
  const fileShape = () => ({ current: state.current || "", items: [...state.items.values()].map(toFile) });

  /* ================= structure ================= */
  function parentOf(id) {
    const it = state.items.get(id);
    return it && it.cameFrom && state.items.has(it.cameFrom) ? it.cameFrom : null;
  }
  /* Break any loop (A came from B, B came from A) so every item traces back to one origin. */
  function fixLoops() {
    for (const it of state.items.values()) {
      const seen = new Set([it.id]);
      let c = parentOf(it.id);
      while (c) { if (seen.has(c)) { it.cameFrom = ""; break; } seen.add(c); c = parentOf(c); }
    }
  }
  /* Origin first, then each step down to id. */
  function chain(id) {
    const out = [];
    let c = id;
    while (c && state.items.has(c) && !out.includes(c)) { out.unshift(c); c = parentOf(c); }
    return out;
  }
  function byOpened(a, b) {
    return (a.opened || "9999").localeCompare(b.opened || "9999") || order.get(a.id) - order.get(b.id);
  }
  let order = new Map();
  function childrenOf(id) { return [...state.items.values()].filter((it) => parentOf(it.id) === id).sort(byOpened); }
  function origins() { return [...state.items.values()].filter((it) => !parentOf(it.id)).sort(byOpened); }
  function subtree(id) { const out = []; (function walk(x) { out.push(x); childrenOf(x).forEach((c) => walk(c.id)); })(id); return out; }
  function foundationsFirst(id) { const out = []; (function walk(x) { childrenOf(x).forEach((c) => walk(c.id)); out.push(x); })(id); return out; }
  function isDescendant(id, of) { return chain(id).includes(of) && id !== of; }
  function relatedPairs() {
    const seen = new Set(), out = [];
    for (const it of state.items.values()) for (const r of it.related) {
      if (!state.items.has(r)) continue;
      const key = [it.id, r].sort().join("|");
      if (!seen.has(key)) { seen.add(key); out.push({ id: "rel:" + key, a: it.id, b: r }); }
    }
    return out;
  }
  function leftOpen() {
    const trail = new Set(chain(state.current));
    return [...state.items.values()].filter((it) => it.status !== "understood" && !trail.has(it.id))
      .sort((a, b) => (b.opened || "").localeCompare(a.opened || ""));
  }

  /* ================= loading and saving ================= */
  function setChip(s, label) { const c = $("#save-chip"); c.dataset.s = s; c.textContent = label; }
  function notice(html, kind) { const n = $("#notice"); n.innerHTML = html; n.dataset.kind = kind || ""; n.hidden = !html; }
  /* Each map keeps its own draft, so unsaved work on one never lands on another. */
  const draftKey = (id) => `${DRAFT_PREFIX}:${id || "default"}`;
  function readDraft() { try { return JSON.parse(localStorage.getItem(draftKey(state.mapId)) || "null"); } catch (e) { return null; } }
  function writeDraft() { try { localStorage.setItem(draftKey(state.mapId), JSON.stringify({ baseUpdated: state.fileUpdated, ...fileShape() })); } catch (e) { /* storage blocked */ } }
  function clearDraft() { try { localStorage.removeItem(draftKey(state.mapId)); } catch (e) { /* ignore */ } }
  function readLocalMaps() { try { return JSON.parse(localStorage.getItem(LOCAL_MAPS_KEY) || "[]"); } catch (e) { return []; } }
  function writeLocalMaps(list) { try { localStorage.setItem(LOCAL_MAPS_KEY, JSON.stringify(list)); } catch (e) { /* ignore */ } }

  function useData(data) {
    state.items = new Map();
    for (const raw of (data && (data.items || data.readings)) || []) {
      const it = normalize(raw || {});
      if (it.id && !state.items.has(it.id)) state.items.set(it.id, it);
    }
    order = new Map([...state.items.keys()].map((k, i) => [k, i]));
    fixLoops();
    state.current = data && state.items.has(data.current) ? data.current : null;
    if (!state.current) { // fall back to the most recently opened open item
      const open = [...state.items.values()].filter((it) => it.status === "open").sort(byOpened);
      state.current = open.length ? open[open.length - 1].id : null;
    }
  }
  function markDirty(isDirty) {
    state.dirty = isDirty;
    setChip(isDirty ? "dirty" : "saved", isDirty ? "Unsaved edits" : "Saved in file");
    $("#btn-save").classList.toggle("primary", isDirty);
    refreshNotice();
  }
  function refreshNotice() {
    const kind = $("#notice").dataset.kind;
    if (kind && !["dirty", "examples"].includes(kind)) return; // keep errors and conflict messages
    /* No banner for unsaved edits: the chip and Save button in the drawer say it
       already, and a permanent bar across the top is just noise. */
    if ([...state.items.values()].some((it) => it.example)) notice(`<span>This is an example maze so you can see how the map works.</span><button type="button" class="btn" data-act="clear-examples">Remove examples</button>`, "examples");
    else notice("", "");
  }

  async function getJson(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  /* Build the list of maps: the ones in data/maps.json, plus any made here that
     have not been saved to a file yet. Falls back to the old single-file layout. */
  async function loadIndex() {
    let listed = [];
    try {
      const idx = await getJson(INDEX_FILE);
      listed = (idx.maps || []).filter((m) => m && m.id).map((m) => ({
        id: String(m.id), title: String(m.title || m.id), file: String(m.file || m.id + ".json")
      }));
    } catch (e) {
      try {                                   // no index: treat data/map.json as the only map
        await getJson(LEGACY_FILE);
        listed = [{ id: "map", title: "My map", file: null, legacy: true }];
      } catch (e2) { /* nothing on disk at all */ }
    }
    const local = readLocalMaps().filter((m) => !listed.some((x) => x.id === m.id));
    state.maps = listed.concat(local.map((m) => ({ ...m, local: true })));
  }

  function mapUrl(m) { return m.legacy ? LEGACY_FILE : MAPS_DIR + m.file; }

  /* Load one map into view. Called on startup and whenever you switch. */
  async function openMap(id) {
    const m = state.maps.find((x) => x.id === id) || state.maps[0];
    state.mapId = m ? m.id : null;
    try { localStorage.setItem(LAST_MAP_KEY, state.mapId || ""); } catch (e) { /* ignore */ }
    state.selected = null; state.revise = null; state.firstFit = false;
    state.pendingDraft = null; nodeCache.clear();
    notice("", "");

    let file = null, fileError = null;
    if (m && !m.local) {
      try { file = await getJson(mapUrl(m)); } catch (e) { fileError = e; }
    }

    const draft = readDraft();
    state.fileUpdated = (file && file.updated) || null;
    if (file) useData(file);
    else useData({ items: [] });
    const fileJson = JSON.stringify(fileShape());

    if (draft && Array.isArray(draft.items)) {
      const saved = { items: state.items, current: state.current, order };
      useData(draft);
      const draftJson = JSON.stringify(fileShape());
      if (file && draftJson === fileJson) { Object.assign(state, saved); order = saved.order; clearDraft(); markDirty(false); }
      else if (!file || draft.baseUpdated === state.fileUpdated) { markDirty(true); }
      else {
        Object.assign(state, saved); order = saved.order; markDirty(false);
        state.pendingDraft = draft;
        notice(`<span><code>${esc(mapUrl(m))}</code> was changed (maybe by an assistant or another device) after you made browser edits.</span><button type="button" class="btn" data-act="keep-file">Use the file</button><button type="button" class="btn" data-act="keep-draft">Use my browser edits</button>`, "conflict");
      }
    } else if (file) markDirty(false);
    else if (m && m.local) markDirty(true);

    if (!file && !(draft && draft.items) && !(m && m.local)) {
      setChip("loading", "No map file");
      notice(location.protocol === "file:"
        ? `<span>Browsers block reading your map when index.html is opened straight from a folder. In VS Code use Live Server, or run <code>npx serve</code> in the project folder and open the address it prints.</span>`
        : `<span>Could not load <code>${esc(m ? mapUrl(m) : INDEX_FILE)}</code> (${esc(fileError && fileError.message)}). Run <code>node scripts/check.js</code> to find the problem.</span>`, "error");
    }
    render();
    /* Show the whole map on arrival. Zooming to the current node hides the very
       thing the map is for: how far from the origin you have wandered. */
    setTimeout(() => fit(0), 50);
  }

  /* Start a new, empty map. It lives in this browser until you save its file. */
  function newMap(title) {
    const base = slugifyPlain(title);
    let id = base, n = 2;
    while (state.maps.some((m) => m.id === id)) id = `${base}-${n++}`;
    const m = { id, title: title.trim(), file: id + ".json", local: true };
    state.maps.push(m);
    writeLocalMaps(readLocalMaps().concat([{ id: m.id, title: m.title, file: m.file }]));
    openMap(id);
  }

  async function load() {
    await loadIndex();
    let want = null;
    try { want = localStorage.getItem(LAST_MAP_KEY); } catch (e) { /* ignore */ }
    state.loaded = true;
    if (!state.maps.length) { state.maps = [{ id: "map", title: "My map", file: "map.json", local: true }]; }
    await openMap(state.maps.some((m) => m.id === want) ? want : state.maps[0].id);
  }

  function commit() { writeDraft(); markDirty(true); render(); }

  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function saveFile() {
    const m = curMap();
    if (!m) return;
    const stamp = new Date().toISOString();
    download(m.file || "map.json", JSON.stringify({ updated: stamp, ...fileShape() }, null, 2) + "\n");
    state.fileUpdated = stamp;
    const where = m.legacy ? "<code>data/</code>" : "<code>data/maps/</code>";
    let msg = `<span>Downloaded <b>${esc(m.file || "map.json")}</b>. Put it in ${where} (replacing the old one).</span>`;
    if (m.local) {
      /* A brand new map also needs a line in the index before it will load from
         the file next time, so hand them that line too. */
      const line = `{ "id": "${esc(m.id)}", "title": "${esc(m.title)}", "file": "${esc(m.file)}" }`;
      msg += `<span>It is new, so also add it to <code>data/maps.json</code>: <code>${line}</code></span>`;
      msg += `<button type="button" class="btn" data-act="save-index">Download maps.json</button>`;
    }
    writeDraft();
    notice(msg, "dirty");
  }
  /* Hand back a complete maps.json including any maps made in the browser. */
  function saveIndex() {
    const maps = state.maps.map((m) => ({ id: m.id, title: m.title, file: m.file || m.id + ".json" }));
    download("maps.json", JSON.stringify({ maps }, null, 2) + "\n");
  }

  /* ================= actions ================= */
  function goHere(id) {
    const it = state.items.get(id);
    if (!it) return;
    if (it.status === "parked") it.status = "open";
    state.current = id; state.selected = null; state.revise = null;
    $("#screen").hidden = true;      // you moved; the map is the thing to look at
    commit(); centerOn(id);
  }
  function parkAndGoBack() {
    const it = state.items.get(state.current);
    if (!it) return;
    it.status = "parked";
    state.current = parentOf(it.id) || it.id;
    commit(); centerOn(state.current);
  }
  function deleteItem(id) {
    const it = state.items.get(id);
    if (!it) return;
    const parent = parentOf(id) || "";
    for (const c of childrenOf(id)) c.cameFrom = parent; // its children move up one level
    for (const o of state.items.values()) o.related = o.related.filter((x) => x !== id);
    state.items.delete(id);
    if (state.current === id) state.current = parent || null;
    if (state.selected === id) state.selected = null;
    state.revise = null;
    commit();
  }

  /* ---------- the form: go deeper / new origin / got it / edit ---------- */
  function openForm(mode, id) {
    const it = id ? state.items.get(id) : null;
    const parent = mode === "deeper" ? state.items.get(id) : null;
    state.form = { mode, id: mode === "deeper" ? null : id, parent: parent ? parent.id : null };
    const titles = { deeper: "Go deeper", origin: "Start a new origin", done: "Got it", edit: "Edit" };
    $("#form-title").textContent = titles[mode];
    $("#form-save").textContent = mode === "done" ? (parentOf(id) ? "Save and go back" : "Save") : "Save";
    $("#form-context").innerHTML =
      mode === "deeper" ? `While reading <b>${esc(parent.title)}</b> you opened something else.` :
      mode === "origin" ? `What do you want to understand? This becomes the start of a new trail.` :
      mode === "done" ? `What did you understand about <b>${esc(it.title)}</b>?${parentOf(id) ? ` Then you go back to <b>${esc(state.items.get(parentOf(id)).title)}</b>.` : ""}` :
      `Change anything about this item.`;
    const modes = new Set([mode]);
    if (mode === "edit" && parentOf(id)) modes.add("edit-child");
    document.querySelectorAll("#form [data-modes]").forEach((el) => { el.hidden = !el.dataset.modes.split(" ").some((m) => modes.has(m)); });

    $("#f-title").value = mode === "edit" ? it.title : "";
    $("#f-why").value = mode === "edit" ? it.why : "";
    $("#f-status").value = it ? it.status : "open";
    $("#f-understood").value = it ? it.understood : "";
    $("#f-stuck").value = it ? it.stuck : "";
    $("#f-notes").value = it ? it.notes : "";
    $("#f-link").value = mode === "edit" ? it.link : "";
    $("#f-tags").value = mode === "edit" ? it.tags.join(", ") : (parent ? parent.tags.join(", ") : "");
    if (mode === "edit") {
      const options = [...state.items.values()].filter((o) => o.id !== id && !isDescendant(o.id, id)).sort((a, b) => a.title.localeCompare(b.title));
      $("#f-parent").innerHTML = `<option value="">Nothing (this is an origin)</option>` +
        options.map((o) => `<option value="${esc(o.id)}"${o.id === it.cameFrom ? " selected" : ""}>${esc(trunc(o.title, 60))}</option>`).join("");
    }
    $("#form-err").textContent = "";
    $("#form-overlay").hidden = false;
    setTimeout(() => (mode === "done" ? $("#f-understood") : $("#f-title")).focus(), 20);
  }
  function closeForm() { $("#form-overlay").hidden = true; state.form = null; }

  function onSubmit(e) {
    e.preventDefault();
    const f = state.form;
    if (!f) return;
    const err = (msg, el) => { $("#form-err").textContent = msg; el.focus(); };
    const title = $("#f-title").value.trim();
    const link = $("#f-link").value.trim();
    if (f.mode !== "done" && !title) return err("Give it a name.", $("#f-title"));
    if (f.mode !== "done" && link && !safeUrl(link)) return err("The link needs to start with http:// or https://", $("#f-link"));

    let focusId = null;
    if (f.mode === "deeper" || f.mode === "origin") {
      const id = slugify(title);
      state.items.set(id, normalize({ id, title, link, status: "open", opened: nowStamp(), cameFrom: f.parent || "",
        why: f.mode === "deeper" ? $("#f-why").value.trim() : "", tags: tagList($("#f-tags").value) }));
      order.set(id, order.size);
      state.current = id; focusId = id;
    } else if (f.mode === "done") {
      const it = state.items.get(f.id);
      it.understood = $("#f-understood").value.trim();
      it.stuck = $("#f-stuck").value.trim();
      it.status = "understood";
      if (state.current === it.id) state.current = parentOf(it.id) || it.id;
      focusId = state.current;
    } else {
      const it = state.items.get(f.id);
      Object.assign(it, { title, link, why: $("#f-why").value.trim(), status: $("#f-status").value,
        understood: $("#f-understood").value.trim(), stuck: $("#f-stuck").value.trim(), notes: $("#f-notes").value,
        tags: tagList($("#f-tags").value), cameFrom: $("#f-parent").value });
      fixLoops();
      state.selected = it.id; focusId = it.id;
    }
    closeForm();
    state.revise = null;
    commit();
    /* Adding a branch reshapes the whole map, so show all of it again rather
       than zooming onto the new node and losing the way back. */
    if (focusId) setTimeout(() => fit(reduceMotion ? 0 : 450), 60);
  }

  /* ================= map (d3) ================= */
  const svg = d3.select("#map");
  const zoomLayer = d3.select("#zoom-layer");
  const gLinks = d3.select("#links"), gNodes = d3.select("#nodes");
  const nodeCache = new Map();
  let nodeSel = gNodes.selectAll("g.node"), linkSel = gLinks.selectAll("path.link");

  const zoom = d3.zoom().scaleExtent([0.15, 3]).on("zoom", (e) => {
    if (cardFor && e.sourceEvent) hideCard(true);   // the card is pinned to a spot; panning moves it
    zoomLayer.attr("transform", e.transform);
    d3.select("#grid").attr("patternTransform", `translate(${e.transform.x},${e.transform.y}) scale(${e.transform.k})`);
  });
  /* Plain drag turns the map; Shift-drag (or the middle button, or two fingers)
     still pans it, and the wheel still zooms. */
  zoom.filter((e) => {
    if (e.type === "wheel") return !e.ctrlKey;
    if (e.type === "mousedown") return e.shiftKey || e.button === 1;
    if (e.type === "touchstart") return e.touches && e.touches.length > 1;
    return !e.button;
  });
  svg.call(zoom).on("dblclick.zoom", null);
  svg.on("click", (e) => { if (e.target.id === "bg" && turned <= 4) { hideCard(true); if (state.selected) { state.selected = null; render(); } } });

  const sim = d3.forceSimulation().alphaDecay(0.035).velocityDecay(0.45).on("tick", ticked).stop();
  sim.force("link", d3.forceLink().id((d) => d.id));
  /* Drag anywhere to turn the map. Vertical travel is capped so it never flips
     over and leaves you upside down. */
  const TURN = 0.0040, TILT_LIMIT = 1.15;
  let turned = 0;
  const orbit = d3.drag()
    .filter((e) => !e.button && !e.shiftKey)
    .on("start", () => { turned = 0; hideCard(true); svg.style("cursor", "grabbing"); })
    .on("drag", (e) => {
      const r = nowRot();
      r.ry += e.dx * TURN;
      r.rx = Math.max(-TILT_LIMIT, Math.min(TILT_LIMIT, r.rx - e.dy * TURN));
      turned += Math.abs(e.dx) + Math.abs(e.dy);
      project(); draw();
    })
    .on("end", () => { svg.style("cursor", null); sortByDepth(); fit(260); });
  svg.call(orbit);

  /* Sphere view: the map as a cloud of points in space.

     Each item is pushed one step away from whatever it came from, in a direction
     fanned around its parent's, so a journey keeps growing outward instead of
     doubling back. The result is a ball of points rather than a flat fan. It is
     then turned to a pleasing angle and projected with perspective, so nearer
     items come forward larger and brighter. */
  const SPREAD_FIRST = 1.15, SPREAD_DEEP = 0.78;  // how wide each level fans
  const TILT_X = -0.40, TILT_Y = 0.62;            // the angle we view the ball from
  const CAM = 2.3;                                // camera distance, as depths

  const v3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    unit: (a) => { const L = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / L, a[1] / L, a[2] / L]; }
  };
  /* Two directions at right angles to d, to fan children around. */
  function perpBasis(d) {
    const t = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = v3.unit(v3.cross(d, t));
    return [u, v3.cross(d, u)];
  }
  /* The golden-angle spiral: n directions spread evenly over a whole sphere. */
  function fibDir(i, n) {
    const y = n === 1 ? 0 : 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * 2.399963229728653;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  }

  function layoutSphere() {
    const roots = origins();
    if (!roots.length) return;
    const pts = new Map();

    (function seed() {
      if (roots.length === 1) {
        const kids = childrenOf(roots[0].id);
        pts.set(roots[0].id, [0, 0, 0]);                       // the one origin is the core
        kids.forEach((k, i) => { const d = fibDir(i, kids.length); grow(k.id, v3.mul(d, RING), d, 1); });
      } else {
        /* Push separate origins apart by how far their own branches reach, so
           two journeys do not end up growing through each other. */
        const reach = (id) => { let m = 0; (function walk(x, d) { m = Math.max(m, d); childrenOf(x).forEach((c) => walk(c.id, d + 1)); })(id, 0); return m; };
        const sep = RING * (0.8 + Math.max(...roots.map((r) => reach(r.id))) * 0.45);
        roots.forEach((r, i) => { const d = fibDir(i, roots.length); grow(r.id, v3.mul(d, sep), d, 0); });
      }
    })();

    function grow(id, pos, dir, depth) {
      pts.set(id, pos);
      const kids = childrenOf(id);
      if (!kids.length) return;
      const [u, w] = perpBasis(dir);
      const spread = depth === 0 ? SPREAD_FIRST : SPREAD_DEEP;
      kids.forEach((k, i) => {
        const az = ((i + 0.5) / kids.length) * Math.PI * 2 + depth * 1.3;
        const nd = v3.unit(v3.add(
          v3.mul(dir, Math.cos(spread)),
          v3.add(v3.mul(u, Math.sin(spread) * Math.cos(az)), v3.mul(w, Math.sin(spread) * Math.sin(az)))
        ));
        grow(k.id, v3.add(pos, v3.mul(nd, RING)), nd, depth + 1);
      });
    }

    pts.forEach((p, id) => {
      const n = nodeCache.get(id);
      if (n) { n.wx = p[0]; n.wy = p[1]; n.wz = p[2]; }
    });
  }

  /* ---- Turning the map by hand ----
     One rotation per view, because the sphere wants a real angle and the cloud
     only wants a hint of tilt. Dragging the canvas changes it; the projection
     below turns world coordinates into the flat ones we draw with. */
  const rot = {
    radial: { rx: TILT_X, ry: TILT_Y },
    web: { rx: -0.16, ry: 0.20 }
  };
  const nowRot = () => rot[state.view === "web" ? "web" : "radial"];

  function project() {
    const r = nowRot();
    const cy = Math.cos(r.ry), sy = Math.sin(r.ry), cx = Math.cos(r.rx), sx = Math.sin(r.rx);
    let far = RING;
    for (const n of nodeCache.values()) far = Math.max(far, Math.hypot(n.wx || 0, n.wy || 0, n.wz || 0));
    const F = far * CAM + 500;
    let lo = Infinity, hi = -Infinity, lo2 = Infinity, hi2 = -Infinity;
    for (const n of nodeCache.values()) {
      const x = n.wx || 0, y = n.wy || 0, z = n.wz || 0;
      const x1 = x * cy + z * sy;
      const zr = z * cy - x * sy;
      const y1 = y * cx - zr * sx;
      const z1 = y * sx + zr * cx;
      const k = F / (F - z1);
      n.px = x1 * k; n.py = y1 * k; n.z = z1; n.k = k;
      lo = Math.min(lo, n.px); hi = Math.max(hi, n.px);
      lo2 = Math.min(lo2, n.py); hi2 = Math.max(hi2, n.py);
    }
    if (lo === Infinity) return;
    /* Keep the middle of the map at the origin, so turning it spins in place
       rather than sliding out of the window. */
    const ox = (lo + hi) / 2, oy = (lo2 + hi2) / 2;
    for (const n of nodeCache.values()) { n.px -= ox; n.py -= oy; }
  }
  /* Nearer dots drawn last, so they sit on top of the ones behind them. */
  function sortByDepth() { nodeSel.sort((a, b) => (a.z || 0) - (b.z || 0)); }

  function renderGraph() {
    const items = [...state.items.values()];
    for (const id of [...nodeCache.keys()]) if (!state.items.has(id)) nodeCache.delete(id);
    const nodes = items.map((it) => {
      let n = nodeCache.get(it.id);
      if (!n) {
        const p = nodeCache.get(parentOf(it.id)), a = Math.random() * 2 * Math.PI;
        n = p
          ? { id: it.id, x: p.x + Math.cos(a) * RING, y: p.y + Math.sin(a) * RING }
          : { id: it.id, x: (Math.random() - 0.5) * 240, y: (Math.random() - 0.5) * 240 };
        nodeCache.set(it.id, n);
      }
      n.it = it;
      n.r = Math.min(R_MAX, R_MIN + Math.sqrt(Math.max(0, subtree(it.id).length - 1)) * 7);
      return n;
    });
    const trail = chain(state.current);
    const trailSet = new Set(trail);
    const originIds = new Set(origins().map((o) => o.id));

    const ldata = items.filter((it) => parentOf(it.id)).map((it) => ({ id: parentOf(it.id) + ">" + it.id, kind: "deeper", source: nodeCache.get(parentOf(it.id)), target: nodeCache.get(it.id) }))
      .concat(relatedPairs().map((r) => ({ id: r.id, kind: "related", source: nodeCache.get(r.a), target: nodeCache.get(r.b) })));
    ldata.forEach((d) => { d.trail = d.kind === "deeper" && trailSet.has(d.source.id) && trailSet.has(d.target.id); });
    linkSel = gLinks.selectAll("path.link").data(ldata, (d) => d.id).join("path")
      .attr("class", (d) => "link" + (d.kind === "related" ? " related" : "") + (d.trail ? " trail" : ""));

    nodeSel = gNodes.selectAll("g.node").data(nodes, (d) => d.id).join((enter) => {
      const g = enter.append("g").attr("class", "node").attr("tabindex", 0).attr("role", "button");
      g.append("circle").attr("class", "halo");
      g.append("circle").attr("class", "pulse");
      g.append("circle").attr("class", "dotc");
      g.append("circle").attr("class", "core");
      g.append("text").attr("class", "nlabel");
      g.append("text").attr("class", "nsub");
      /* Hover for the short version, click for the whole screen. */
      g.on("mouseenter", (e, d) => { clearTimeout(cardShowTimer); cardShowTimer = setTimeout(() => showCard(d.id), 110); });
      g.on("mouseleave", () => hideCard());
      g.on("focus", (e, d) => showCard(d.id));
      g.on("blur", () => hideCard());
      g.on("click", (e, d) => { e.stopPropagation(); if (turned > 4) return; openScreen(d.id); });
      g.on("keydown", (e, d) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openScreen(d.id); } });
      return g;
    });

    const revisingId = state.revise ? reviseIds()[state.revise.i] : null;
    nodeSel
      .attr("class", (d) => `node s-${d.it.status}` + (originIds.has(d.id) ? " is-origin" : "") + (trailSet.has(d.id) ? " on-trail" : "") +
        (d.id === state.current ? " is-current" : "") + (d.id === state.selected || d.id === revisingId ? " selected" : ""))
      .attr("aria-label", (d) => `${d.it.title}, ${STATUS[d.it.status]}${d.id === state.current ? ", you are here" : ""}`);
    nodeSel.select("circle.dotc").attr("r", (d) => d.r);
    nodeSel.select("circle.halo").attr("r", (d) => d.r * 3.4);
    nodeSel.select("circle.pulse").attr("r", (d) => d.r + 4);
    nodeSel.select("circle.core").attr("r", (d) => Math.max(2, d.r * 0.26));
    nodeSel.select("text.nlabel").attr("y", (d) => d.r + 19).text((d) => trunc(d.it.title, 26))
      .each(function (d) { d.lw = this.getComputedTextLength() + 16; });  // real width, for spacing and fitting
    nodeSel.select("text.nsub").attr("y", (d) => d.r + 34)
      .text((d) => {
        const kids = childrenOf(d.id).length;
        if (d.id === state.current) return "YOU ARE HERE";
        if (d.it.status === "parked") return "PARKED";
        if (d.it.status === "understood") return kids ? "GOT IT · " + kids : "GOT IT";
        return kids ? kids + " DEEPER" : "";
      });

    if (state.view === "radial") {
      sim.stop();
      layoutSphere();
      project();
      sortByDepth();
      draw();
    } else {
      nodes.forEach((n) => { n.dz = (chain(n.id).length - 2) * 55; });  // a hint of depth by level
      /* Cloud view: loose, organic clustering rather than rows and columns. */
      sim.force("x", d3.forceX(0).strength(0.03));
      sim.force("y", d3.forceY(0).strength(0.03));
      sim.force("charge", d3.forceManyBody().strength(-620).distanceMax(1100));
      sim.force("collide", d3.forceCollide((d) => d.r + 34).iterations(2));
      sim.force("labels", labelForce);
      sim.nodes(nodes);
      sim.force("link").links(ldata.filter((l) => l.kind === "deeper")).distance(150).strength(0.45);
      sim.alpha(Math.max(sim.alpha(), 0.35)).restart();
    }
    applyHighlight();
    if (!state.firstFit && nodes.length) { state.firstFit = true; if (state.view === "web") settle(); fit(0); }
  }
  function settle() { sim.stop(); for (let i = 0; i < 260; i++) sim.tick(); ticked(); sortByDepth(); sim.alpha(0.05).restart(); }

  /* Circles can clear each other while their captions still collide, so push
     apart any two nodes whose label boxes overlap. */
  const LABEL_H = 30;
  function labelForce(alpha) {
    const ns = sim.nodes(), push = alpha * 0.55;
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        const a = ns[i], b = ns[j];
        const dy = Math.abs(a.y - b.y);
        if (dy > LABEL_H) continue;
        const dx = b.x - a.x, want = ((a.lw || LABEL_W) + (b.lw || LABEL_W)) / 2;
        const gap = want - Math.abs(dx);
        if (gap <= 0) continue;
        const shove = (gap / 2) * push * (1 - dy / LABEL_H);
        const dir = dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx);
        a.vx -= dir * shove; b.vx += dir * shove;
        /* a nudge apart vertically too, so rows of captions can interleave */
        const vy = (a.y < b.y ? -1 : 1) * shove * 0.35;
        a.vy += vy; b.vy -= vy;
      }
    }
  }

  /* Pull the line back to the edge of each circle so it never runs under one. */
  function onRim(from, to, pad) {
    const dx = (to.px || 0) - (from.px || 0), dy = (to.py || 0) - (from.py || 0), len = Math.hypot(dx, dy);
    if (!len) return [from.px || 0, from.py || 0];
    const k = (from.r * (from.k || 1) + pad) / len;
    return [(from.px || 0) + dx * k, (from.py || 0) + dy * k];
  }
  /* A branch, not a wire: bow the line sideways so the map grows like a plant. */
  function branch(ax, ay, bx, by, bow) {
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    if (len < 1) return `M${ax},${ay}L${bx},${by}`;
    const mx = (ax + bx) / 2, my = (ay + by) / 2, off = len * bow;
    return `M${ax},${ay}Q${mx - (dy / len) * off},${my + (dx / len) * off} ${bx},${by}`;
  }
  function ticked() {
    /* The cloud simulation is flat; give it a little depth by level so that
       turning it reads as a tilt rather than a slide. */
    if (state.view === "web") {
      for (const n of nodeCache.values()) { n.wx = n.x; n.wy = n.y; n.wz = n.dz || 0; }
    }
    project();
    draw();
  }

  function draw() {
    nodeSel
      .attr("transform", (d) => `translate(${d.px || 0},${d.py || 0})` + (d.k && d.k !== 1 ? ` scale(${d.k.toFixed(3)})` : ""))
      .attr("opacity", (d) => (d.k && d.k !== 1 ? (0.52 + 0.48 * Math.min(1, Math.max(0, (d.k - 0.6) / 0.8))).toFixed(2) : null));
    nodeSel.select("text.nsub").attr("display", (d) => (d.k && d.k < 0.82 ? "none" : null));
    linkSel.attr("d", (d) => {
      const s = d.source, t = d.target;
      if (!s || !t) return null;
      const a = onRim(s, t, 3);
      const b = onRim(t, s, d.kind === "related" ? 3 : 7);
      return branch(a[0], a[1], b[0], b[1], d.kind === "related" ? 0.22 : 0.11);
    });
  }

  /* Dim everything except what you are looking at. */
  function applyHighlight() {
    let focus = null;
    if (state.revise) {
      const ids = reviseIds();
      focus = new Set(chain(ids[state.revise.i]));
    } else if (state.selected && state.items.has(state.selected)) {
      focus = new Set([...chain(state.selected), ...subtree(state.selected)]);
    }
    const q = state.query.trim().toLowerCase();
    let matches = null;
    if (q) {
      matches = new Set();
      for (const it of state.items.values()) {
        const hay = q.startsWith("#") ? it.tags.map((t) => "#" + t.toLowerCase()).join(" ")
          : [it.title, it.why, it.understood, it.stuck, it.notes, it.tags.join(" ")].join(" ").toLowerCase();
        if (hay.includes(q)) matches.add(it.id);
      }
    }
    const inFocus = (d) => focus && focus.has(d.source.id) && focus.has(d.target.id) && d.kind === "deeper";
    nodeSel.classed("dim", (d) => (focus && !focus.has(d.id)) || (matches && !matches.has(d.id)))
      .classed("match", (d) => !!(matches && matches.has(d.id)));
    linkSel.classed("hl", inFocus)
      .classed("dim", (d) => (focus && !inFocus(d)) || (matches && !(matches.has(d.source.id) && matches.has(d.target.id))))
      .attr("marker-end", (d) => (d.kind === "related" ? null : inFocus(d) || d.trail ? "url(#arrow-now)" : "url(#arrow-ink)"));
  }

  function fit(duration) {
    const ns = [...nodeCache.values()];
    if (!ns.length) return;
    const el = svg.node();
    /* Fit into the part of the canvas nothing is sitting on: the panel takes the
       right, the now bar takes the bottom. */
    const pad = 28, bottom = ($("#nowbar").hidden ? 0 : $("#nowbar").offsetHeight + 18) + pad;
    const left = ($("#maprail").offsetWidth || 0) + pad, right = pad, top = pad;
    const W = Math.max(120, (el.clientWidth || 800) - left - right);
    const H = Math.max(120, (el.clientHeight || 600) - top - bottom);
    const lw = (d) => ((d.lw || LABEL_W) * (d.k || 1)) / 2, rr = (d) => (d.r || R_MIN) * (d.k || 1);
    const minX = d3.min(ns, (d) => (d.px || 0) - lw(d)), maxX = d3.max(ns, (d) => (d.px || 0) + lw(d));
    const minY = d3.min(ns, (d) => (d.py || 0) - rr(d) - 14), maxY = d3.max(ns, (d) => (d.py || 0) + rr(d) + 40 * (d.k || 1));
    const k = Math.max(0.2, Math.min(1.15, Math.min(W / (maxX - minX + 1), H / (maxY - minY + 1))));
    const t = d3.zoomIdentity
      .translate(left + W / 2 - k * (minX + maxX) / 2, top + H / 2 - k * (minY + maxY) / 2)
      .scale(k);
    (duration && !reduceMotion ? svg.transition().duration(duration) : svg).call(zoom.transform, t);
  }
  function centerOn(id, instant) {
    const n = nodeCache.get(id);
    if (!n) return;
    const el = svg.node(), k = Math.max(d3.zoomTransform(el).k, 0.75);
    const t = d3.zoomIdentity.translate(el.clientWidth / 2 - k * (n.px || 0), el.clientHeight / 2 - k * (n.py || 0)).scale(k);
    (instant || reduceMotion ? svg : svg.transition().duration(500)).call(zoom.transform, t);
  }
  /* ================= panels ================= */
  function renderTrail() {
    const el = $("#trail");
    const ids = chain(state.current);
    if (!state.items.size) {
      el.innerHTML = `<p class="muted small">Start with the thing you set out to understand.</p><div class="actions"><button type="button" class="btn primary" data-act="new-origin">+ Start with an origin</button></div>`;
      $("#trail-aside").textContent = "";
      return;
    }
    if (!ids.length) {
      el.innerHTML = `<p class="muted small">You are not on anything right now. Pick an item on the map and click <b>Go here</b>, or start a new origin.</p>`;
      $("#trail-aside").textContent = "";
      return;
    }
    const parts = ids.map((id, i) => {
      const it = state.items.get(id);
      const isO = i === 0, isH = i === ids.length - 1;
      const tag = isO && isH ? "ORIGIN · YOU ARE HERE" : isO ? "ORIGIN" : isH ? "YOU ARE HERE" : "STEP " + i;
      const meta = isH ? STATUS[it.status] : it.status === "understood" ? "got it" : "waiting for you to come back";
      const hop = i > 0 ? `<li class="hop"><b>WHY</b>${esc(it.why || "went deeper")}</li>` : "";
      return `${hop}<li class="step${isO ? " origin" : ""}${isH ? " here" : ""} s-${it.status}"><span class="tag">${tag}</span><button type="button" class="t" data-sel="${esc(id)}">${esc(it.title)}</button><span class="meta">${esc(meta)}</span></li>`;
    });
    el.innerHTML = `<ol class="trail">${parts.join("")}</ol>`;
    $("#trail-aside").textContent = ids.length > 1 ? `${ids.length - 1} level${ids.length === 2 ? "" : "s"} deep` : "on the surface";
  }

  function renderLoops() {
    const list = leftOpen();
    $("#loops-aside").textContent = list.length ? String(list.length) : "";
    if (!list.length) { $("#loops").innerHTML = `<p class="muted small">Nothing left hanging. Everything you opened is either on your trail or understood.</p>`; return; }
    $("#loops").innerHTML = `<ul class="loops">${list.slice(0, 12).map((it) => {
      const p = parentOf(it.id);
      return `<li><button type="button" class="t" data-sel="${esc(it.id)}">${esc(it.title)}</button>
        <span class="meta">${it.status === "parked" ? "parked" : "open"}${p ? " · from " + esc(trunc(state.items.get(p).title, 28)) : " · origin"}</span>
        <button type="button" class="btn small" data-here="${esc(it.id)}">Return</button></li>`;
    }).join("")}</ul>${list.length > 12 ? `<p class="muted small">and ${list.length - 12} more</p>` : ""}`;
  }

  let armedDelete = null;
  function renderDetail() {
    const el = $("#detail");
    if (state.revise) { $("#detail-head").textContent = "Revise"; renderRevise(el); return; }
    $("#detail-head").textContent = "Topic";
    const it = state.selected && state.items.get(state.selected);
    if (!it) {
      const root = state.current ? chain(state.current)[0] : (origins()[0] || {}).id;
      el.innerHTML = `<p class="muted small">Hover a dot on the map for the short version, or click it to open it here.</p>` +
        (root ? `<div class="actions"><button type="button" class="btn" data-revise="${esc(root)}">Revise this journey from the origin</button></div>` : "");
      return;
    }
    const p = parentOf(it.id);
    const kids = childrenOf(it.id);
    const rel = it.related.filter((r) => state.items.has(r));
    const candidates = [...state.items.values()].filter((o) => o.id !== it.id && !rel.includes(o.id)).sort((a, b) => a.title.localeCompare(b.title));
    const url = safeUrl(it.link);
    el.innerHTML = `
      <div class="pills"><span class="pill ${it.status}">${esc(STATUS[it.status])}</span>${it.id === state.current ? `<span class="pill here">You are here</span>` : ""}${it.example ? `<span class="pill example">Example</span>` : ""}</div>
      <h2>${esc(it.title)}</h2>
      ${p ? `<div class="why-line">Opened from <button type="button" class="go" data-sel="${esc(p)}" style="all:unset;cursor:pointer;font-style:italic;text-decoration:underline">${esc(state.items.get(p).title)}</button>${it.why ? ` because: ${esc(it.why)}` : ""}</div>` : `<div class="why-line">An origin, opened ${esc(fmtWhen(it.opened, true))}</div>`}
      <div><p class="label">What I understood</p><div class="understood-box${it.understood ? "" : " empty-note"}">${it.understood ? esc(it.understood) : "Nothing written yet."}</div></div>
      ${it.stuck ? `<div><p class="label">Still unclear</p><div class="stuck-box">${esc(it.stuck)}</div></div>` : ""}
      ${it.notes ? `<div><p class="label">Notes</p><div class="notes">${esc(it.notes)}</div></div>` : ""}
      ${it.tags.length ? `<div class="tags">${it.tags.map((t) => `<button type="button" data-tag="${esc(t)}">#${esc(t)}</button>`).join("")}</div>` : ""}
      ${url ? `<div class="link-out"><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(trunc(url.replace(/^https?:\/\//, ""), 60))}</a></div>` : ""}
      ${kids.length ? `<div class="conn"><p class="label">Went deeper into (${kids.length})</p><ul>${kids.map((k) => `<li><button type="button" class="go" data-sel="${esc(k.id)}">${esc(k.title)}</button></li>`).join("")}</ul></div>` : ""}
      <div class="conn"><p class="label">Related (${rel.length})</p>
        ${rel.length ? `<ul>${rel.map((r) => `<li><button type="button" class="go" data-sel="${esc(r)}">${esc(state.items.get(r).title)}</button><button type="button" class="x" data-unrelate="${esc(r)}" aria-label="Remove this connection">&#215;</button></li>`).join("")}</ul>` : ""}
        ${candidates.length ? `<div class="linker"><select id="relate-to" aria-label="Connect to another item"><option value="">Connect the dots to…</option>${candidates.map((o) => `<option value="${esc(o.id)}">${esc(trunc(o.title, 46))}</option>`).join("")}</select><button type="button" class="btn" data-act="relate">Link</button></div>` : ""}
      </div>
      <div class="actions">
        ${it.id !== state.current ? `<button type="button" class="btn primary" data-here="${esc(it.id)}">Go here</button>` : ""}
        <button type="button" class="btn" data-revise="${esc(chain(it.id)[0])}">Revise this journey</button>
        <button type="button" class="btn" data-act="edit">Edit</button>
        <button type="button" class="btn danger${armedDelete === it.id ? " armed" : ""}" data-act="delete">${armedDelete === it.id ? "Click again to delete" : "Delete"}</button>
      </div>`;
  }

  /* Revise: step through one journey, either in the order you explored it or foundations first. */
  function reviseIds() { const r = state.revise; return r.order === "foundations" ? foundationsFirst(r.root) : subtree(r.root); }
  function renderRevise(el) {
    const ids = reviseIds();
    const r = state.revise;
    r.i = Math.min(r.i, ids.length - 1);
    const it = state.items.get(ids[r.i]);
    const path = chain(it.id).map((id) => esc(trunc(state.items.get(id).title, 24))).join(" › ");
    el.innerHTML = `
      <div class="revise-top">
        <span class="revise-step">Step ${r.i + 1} of ${ids.length}</span>
        <div class="seg" role="group" aria-label="Revise order">
          <button type="button" data-order="explored" aria-pressed="${r.order === "explored"}">As explored</button>
          <button type="button" data-order="foundations" aria-pressed="${r.order === "foundations"}">Basics first</button>
        </div>
      </div>
      <div class="revise-path">${path}</div>
      <h2>${esc(it.title)}</h2>
      ${it.why ? `<div class="why-line">You opened this because: ${esc(it.why)}</div>` : `<div class="why-line">This is where the journey started.</div>`}
      <div><p class="label">What I understood</p><div class="understood-box${it.understood ? "" : " empty-note"}">${it.understood ? esc(it.understood) : "Nothing written yet."}</div></div>
      ${it.stuck ? `<div><p class="label">Still unclear</p><div class="stuck-box">${esc(it.stuck)}</div></div>` : ""}
      ${it.notes ? `<div><p class="label">Notes</p><div class="notes">${esc(it.notes)}</div></div>` : ""}
      <div class="revise-nav">
        <button type="button" class="btn" data-act="rev-prev"${r.i === 0 ? " disabled" : ""}>← Previous</button>
        <button type="button" class="btn primary" data-act="rev-next"${r.i >= ids.length - 1 ? " disabled" : ""}>Next →</button>
      </div>
      <div class="actions"><button type="button" class="btn" data-act="rev-edit">Edit this step</button><button type="button" class="btn" data-act="rev-exit">Stop revising</button></div>`;
  }

  function renderStats() {
    const items = [...state.items.values()];
    const count = (s) => items.filter((it) => it.status === s).length;
    $("#stats").innerHTML = `<span><b>${items.length}</b> opened</span><span><b>${count("understood")}</b> understood</span><span><b>${count("open") + count("parked")}</b> still open</span><span><b>${origins().length}</b> origin${origins().length === 1 ? "" : "s"}</span>`;
  }
  /* The map is the page. The bar at the bottom is the only thing always on top of
     it: where you are, and the three things you can do from here. */
  function renderNowBar() {
    const bar = $("#nowbar");
    const it = state.current && state.items.get(state.current);
    bar.hidden = !it;
    if (!it) return;
    const parent = parentOf(it.id);
    bar.innerHTML = `
      <div class="who"><span class="tag">You are here</span><span class="t">${esc(it.title)}</span></div>
      <div class="sep"></div>
      <button type="button" class="btn primary" data-act="deeper">+ Go deeper</button>
      <button type="button" class="btn ok" data-act="done">${parent ? "✓ Got it, back" : "✓ Got it"}</button>
      <button type="button" class="btn ghost" data-act="park"${parent ? "" : " disabled"}>Park</button>
      <button type="button" class="btn ghost" data-sel="${esc(it.id)}">Details</button>`;
  }

  /* ---- Hover card: the short version, pinned next to the dot ---- */
  const CARD_GAP = 14;
  let cardFor = null, cardShowTimer = null, cardHideTimer = null;

  function cardSummary(it) {
    const p = parentOf(it.id), kids = childrenOf(it.id).length, depth = chain(it.id).length - 1;
    const bits = [];
    if (it.id === state.current) bits.push("You are here");
    bits.push(p ? `${depth} level${depth === 1 ? "" : "s"} deep` : "Origin");
    if (kids) bits.push(`${kids} went deeper`);
    return `
      <div class="hc-top"><span class="pill ${it.status}">${esc(STATUS[it.status])}</span><span class="hc-meta">${esc(bits.join(" · "))}</span></div>
      <h3 class="hc-title">${esc(it.title)}</h3>
      ${p && it.why ? `<div class="hc-line"><b>Why</b>${esc(trunc(it.why, 110))}</div>` : ""}
      ${it.understood ? `<div class="hc-got">${esc(trunc(it.understood, 130))}</div>`
        : `<div class="hc-line">${it.status === "parked" ? "Parked for later." : "Nothing written down yet."}</div>`}
      <div class="hc-actions">
        <button type="button" class="btn primary" data-open="${esc(it.id)}">More details →</button>
        ${it.id !== state.current ? `<button type="button" class="btn" data-here="${esc(it.id)}">Go here</button>` : ""}
      </div>`;
  }

  function showCard(id) {
    const it = state.items.get(id), n = nodeCache.get(id);
    if (!it || !n || !$("#screen").hidden || !$("#about").hidden) return;
    clearTimeout(cardHideTimer);
    cardFor = id;
    const card = $("#hovercard");
    card.innerHTML = cardSummary(it);
    card.hidden = false;
    placeCard(n);
    requestAnimationFrame(() => card.classList.add("in"));
  }

  /* Put the card beside the node, flipping to whichever side has room. */
  function placeCard(n) {
    const card = $("#hovercard"), wrap = $(".canvas-wrap");
    const tr = d3.zoomTransform(svg.node());
    const cx = tr.applyX(n.px || 0), cy = tr.applyY(n.py || 0), r = n.r * (n.k || 1) * tr.k;
    const W = wrap.clientWidth, H = wrap.clientHeight;
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let left, top, tail;
    if (cx + r + CARD_GAP + cw <= W - 8) { left = cx + r + CARD_GAP; tail = "left"; }
    else if (cx - r - CARD_GAP - cw >= 8) { left = cx - r - CARD_GAP - cw; tail = "right"; }
    else { left = Math.min(Math.max(8, cx - cw / 2), W - cw - 8); tail = cy > H / 2 ? "bottom" : "top"; }

    if (tail === "left" || tail === "right") {
      top = Math.min(Math.max(8, cy - 26), H - ch - 8);
      card.style.setProperty("--tail-y", `${Math.min(Math.max(10, cy - top - 5.5), ch - 21)}px`);
    } else {
      top = tail === "top" ? cy + r + CARD_GAP : cy - r - CARD_GAP - ch;
      top = Math.min(Math.max(8, top), H - ch - 8);
      card.style.setProperty("--tail-x", `${Math.min(Math.max(10, cx - left - 5.5), cw - 21)}px`);
    }
    card.dataset.tail = tail;
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
  }

  function hideCard(now) {
    clearTimeout(cardShowTimer);
    clearTimeout(cardHideTimer);
    const done = () => { $("#hovercard").hidden = true; $("#hovercard").classList.remove("in"); cardFor = null; };
    if (now) return done();
    cardHideTimer = setTimeout(() => { $("#hovercard").classList.remove("in"); cardHideTimer = setTimeout(done, 130); }, 180);
  }
  /* Moving onto the card itself must not dismiss it. */
  $("#hovercard").addEventListener("mouseenter", () => clearTimeout(cardHideTimer));
  $("#hovercard").addEventListener("mouseleave", () => hideCard());
  $("#hovercard").addEventListener("click", (e) => onClick(e));

  /* ---- Full screen: the long version ---- */
  function screenOpen() { return !$("#screen").hidden; }
  function openScreen(id) {
    if (id && !state.items.has(id)) return;
    if (id) { state.selected = id; state.revise = null; }
    hideCard(true);
    $("#about").hidden = true;
    $("#screen").hidden = false;
    render();
    $("#screen").scrollTop = 0;
    const back = $("#screen-back");
    if (back) back.focus();
  }
  function closeScreen() {
    $("#screen").hidden = true;
    state.selected = null; state.revise = null;
    render();
  }
  function syncScreen() {
    if (!screenOpen()) return;
    const it = state.selected && state.items.get(state.selected);
    $("#screen-where").textContent = state.revise ? "Revising a journey"
      : it ? chain(it.id).map((x) => state.items.get(x).title).join("  ›  ") : "Your map";
  }

  function renderMapTabs() {
    $("#maptabs").innerHTML = state.maps.map((m) => {
      const here = m.id === state.mapId;
      /* Only the open map knows its own size; the rest just say what they are. */
      const sub = here ? `${state.items.size} topic${state.items.size === 1 ? "" : "s"}` : (m.local ? "unsaved" : "");
      return `<li><button type="button" class="maptab" data-map="${esc(m.id)}" aria-current="${here}">${esc(m.title)}${sub ? `<span class="count">${esc(sub)}</span>` : ""}</button></li>`;
    }).join("");
  }

  function render() {
    renderMapTabs();
    /* The now bar and panel are measured by fit(), so they settle before the map draws. */
    renderStats(); renderTrail(); renderLoops(); renderDetail(); renderNowBar(); syncScreen();
    renderGraph(); refreshNotice();
    $("#empty").hidden = !(state.loaded && state.items.size === 0);
  }

  /* ================= controls ================= */
  function onClick(e) {
    const t = e.target;
    /* "More details" on the hover card, and any link into the full screen. */
    const open = t.closest("[data-open]");
    if (open) { openScreen(open.dataset.open); return; }
    const sel = t.closest("[data-sel]");
    if (sel) { openScreen(sel.dataset.sel); centerOn(sel.dataset.sel, true); return; }
    const here = t.closest("[data-here]");
    if (here) { hideCard(true); goHere(here.dataset.here); return; }
    const rev = t.closest("[data-revise]");
    if (rev) {
      state.revise = { root: rev.dataset.revise, order: "explored", i: 0 }; state.selected = null;
      if (!screenOpen()) openScreen(null); else render();
      centerOn(rev.dataset.revise, true);
      return;
    }
    const ord = t.closest("[data-order]");
    if (ord && state.revise) { state.revise.order = ord.dataset.order; state.revise.i = 0; render(); centerOn(reviseIds()[0]); return; }
    const tag = t.closest("[data-tag]");
    if (tag) { $("#search").value = "#" + tag.dataset.tag; state.query = "#" + tag.dataset.tag.toLowerCase(); applyHighlight(); return; }
    const unrel = t.closest("[data-unrelate]");
    if (unrel) {
      const a = state.items.get(state.selected), b = state.items.get(unrel.dataset.unrelate);
      if (a) a.related = a.related.filter((x) => x !== unrel.dataset.unrelate);
      if (b) b.related = b.related.filter((x) => x !== state.selected);
      commit(); return;
    }
    const actEl = t.closest("[data-act]");
    if (!actEl || actEl.disabled) return;
    const act = actEl.dataset.act;
    const sel2 = state.selected && state.items.get(state.selected);
    switch (act) {
      case "new-origin": openForm("origin"); break;
      case "deeper": if (state.current) openForm("deeper", state.current); break;
      case "done": if (state.current) openForm("done", state.current); break;
      case "park": parkAndGoBack(); break;
      case "edit": if (sel2) openForm("edit", sel2.id); break;
      case "relate": {
        const to = $("#relate-to").value;
        if (sel2 && to) { sel2.related.push(to); const o = state.items.get(to); if (o && !o.related.includes(sel2.id)) o.related.push(sel2.id); commit(); }
        break;
      }
      case "delete":
        if (!sel2) break;
        if (armedDelete === sel2.id) { armedDelete = null; deleteItem(sel2.id); closeScreen(); }
        else { armedDelete = sel2.id; renderDetail(); const id = sel2.id; setTimeout(() => { if (armedDelete === id) { armedDelete = null; renderDetail(); } }, 4000); }
        break;
      case "rev-next": state.revise.i++; render(); centerOn(reviseIds()[state.revise.i]); break;
      case "rev-prev": state.revise.i--; render(); centerOn(reviseIds()[state.revise.i]); break;
      case "rev-edit": openForm("edit", reviseIds()[state.revise.i]); break;
      case "rev-exit": state.revise = null; render(); break;
      case "clear-examples": {
        const ex = new Set([...state.items.values()].filter((it) => it.example).map((it) => it.id));
        ex.forEach((id) => state.items.delete(id));
        for (const it of state.items.values()) { if (ex.has(it.cameFrom)) it.cameFrom = ""; it.related = it.related.filter((x) => !ex.has(x)); }
        if (ex.has(state.current)) state.current = null;
        state.selected = null; state.revise = null; state.firstFit = false;
        $("#screen").hidden = true;
        notice("", ""); commit(); break;
      }
      case "save-index": saveIndex(); break;
      case "keep-file": clearDraft(); state.pendingDraft = null; notice("", ""); markDirty(false); render(); break;
      case "keep-draft": if (state.pendingDraft) { useData(state.pendingDraft); state.pendingDraft = null; notice("", ""); state.firstFit = false; commit(); } break;
    }
  }
  document.addEventListener("click", (e) => { if (e.target.closest("#screen, #notice, #empty, #nowbar")) onClick(e); });
  $("#screen-back").addEventListener("click", closeScreen);

  $("#form").addEventListener("submit", onSubmit);
  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeForm));
  $("#form-overlay").addEventListener("click", (e) => { if (e.target.id === "form-overlay") closeForm(); });
  $("#maptabs").addEventListener("click", (e) => {
    const t = e.target.closest("[data-map]");
    if (!t || t.dataset.map === state.mapId) return;
    hideCard(true); $("#screen").hidden = true; $("#about").hidden = true;
    openMap(t.dataset.map);
  });
  $("#btn-new-map").addEventListener("click", () => {
    const title = (prompt("What is this map about?") || "").trim();
    if (title) newMap(title);
  });
  $("#btn-origin").addEventListener("click", () => openForm("origin"));
  $("#btn-save").addEventListener("click", saveFile);

  /* ---- Side drawer: search, shape, appearance, file ---- */
  function setDrawer(open) {
    $("#drawer").classList.toggle("open", open);
    $("#drawer").setAttribute("aria-hidden", String(!open));
    $("#drawer-tab").setAttribute("aria-expanded", String(open));
    $("#drawer-tab").title = open ? "Hide details" : "Search, shape, appearance and your file";
  }
  const drawerOpen = () => $("#drawer").classList.contains("open");
  $("#drawer-tab").addEventListener("click", () => { const o = !drawerOpen(); setDrawer(o); if (o) $("#search").focus(); });

  /* ---- About ---- */
  function openAbout() { hideCard(true); $("#screen").hidden = true; $("#about").hidden = false; $("#about").scrollTop = 0; $("#about-back").focus(); }
  function closeAbout() { $("#about").hidden = true; $("#btn-about").focus(); }
  const aboutOpen = () => !$("#about").hidden;
  $("#btn-about").addEventListener("click", openAbout);
  $("#about-back").addEventListener("click", closeAbout);
  $("#about-start").addEventListener("click", closeAbout);

  /* Appearance: light, dark, or whatever the operating system is set to. */
  function applyTheme(choice) {
    if (choice === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", choice);
    try { choice === "auto" ? localStorage.removeItem(THEME_KEY) : localStorage.setItem(THEME_KEY, choice); } catch (e) { /* storage blocked */ }
    document.querySelectorAll("#theme-seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === choice)));
  }
  document.querySelectorAll("#theme-seg button").forEach((b) => b.addEventListener("click", () => applyTheme(b.dataset.themeSet)));
  applyTheme((() => { try { return localStorage.getItem(THEME_KEY) || "auto"; } catch (e) { return "auto"; } })());

  document.querySelectorAll("#view-seg button").forEach((b) => b.addEventListener("click", () => {
    state.view = b.dataset.view;
    document.querySelectorAll("#view-seg button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderGraph(); if (state.view === "web") settle(); fit(500);
  }));
  let searchTimer = null;
  $("#search").addEventListener("input", (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.query = e.target.value.toLowerCase(); applyHighlight(); }, 120); });
  $("#search").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const m = nodeSel.filter(".match"); if (!m.empty()) { state.selected = m.datum().id; render(); centerOn(state.selected); } }
    if (e.key === "Escape") { e.target.value = ""; state.query = ""; applyHighlight(); }
  });
  $("#z-in").addEventListener("click", () => svg.transition().duration(reduceMotion ? 0 : 250).call(zoom.scaleBy, 1.3));
  $("#z-out").addEventListener("click", () => svg.transition().duration(reduceMotion ? 0 : 250).call(zoom.scaleBy, 1 / 1.3));
  $("#z-fit").addEventListener("click", () => fit(500));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#form-overlay").hidden) { closeForm(); return; }
    if (aboutOpen()) { closeAbout(); return; }
    if (screenOpen()) { closeScreen(); return; }
    if (cardFor) { hideCard(true); return; }
    if (drawerOpen()) { setDrawer(false); return; }
    if (state.selected) { state.selected = null; render(); }
  });
  let resizeTimer = null;
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => fit(0), 200); });

  load();
})();
