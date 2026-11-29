#!/usr/bin/env node
// Checks data/map.json for mistakes. Run from the project folder:
//   node scripts/check.js
// No packages needed. Exits with code 1 if something is wrong.

const fs = require("fs");
const path = require("path");

const dataDir = path.join(__dirname, "..", "data");

// Which files to check: every map in data/maps.json, or the old single data/map.json.
function mapFiles() {
  const index = path.join(dataDir, "maps.json");
  if (fs.existsSync(index)) {
    let idx;
    try { idx = JSON.parse(fs.readFileSync(index, "utf8")); }
    catch (e) { console.error(`data/maps.json is not valid JSON: ${e.message}`); process.exit(1); }
    const maps = Array.isArray(idx.maps) ? idx.maps : [];
    if (!maps.length) { console.error("data/maps.json lists no maps"); process.exit(1); }
    const seen = new Set();
    return maps.map((m) => {
      if (!m || !m.id) { console.error("data/maps.json has an entry with no id"); process.exit(1); }
      if (seen.has(m.id)) { console.error(`data/maps.json lists "${m.id}" more than once`); process.exit(1); }
      seen.add(m.id);
      const rel = path.join("maps", m.file || m.id + ".json");
      const full = path.join(dataDir, rel);
      if (!fs.existsSync(full)) { console.error(`data/maps.json points at data/${rel}, which does not exist`); process.exit(1); }
      return { label: "data/" + rel.replace(/\\/g, "/"), full };
    });
  }
  const legacy = path.join(dataDir, "map.json");
  if (fs.existsSync(legacy)) return [{ label: "data/map.json", full: legacy }];
  console.error("No maps found: expected data/maps.json or data/map.json");
  process.exit(1);
}
const STATUSES = ["open", "understood", "parked"];
const STAMP = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

let failed = false;
for (const m of mapFiles()) checkOne(m.label, m.full);
if (failed) process.exit(1);

function checkOne(label, file) {
const problems = [];
let data;
try {
  data = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (e) {
  console.error(`${label} is not valid JSON: ${e.message}`);
  failed = true;
  return;
}

if (!Array.isArray(data.items)) problems.push(`"items" must be a list`);
const items = Array.isArray(data.items) ? data.items : [];
const ids = new Set();

items.forEach((it, i) => {
  const where = `item #${i + 1}${it && it.title ? ` ("${it.title}")` : ""}`;
  if (!it || typeof it !== "object") { problems.push(`${where} is not an object`); return; }
  if (!it.id || !ID.test(it.id)) problems.push(`${where}: id "${it.id}" should be lowercase words joined by hyphens, like "attention-mechanism"`);
  if (ids.has(it.id)) problems.push(`${where}: id "${it.id}" is used more than once`);
  ids.add(it.id);
  if (!it.title || typeof it.title !== "string") problems.push(`${where}: needs a title`);
  if (!STATUSES.includes(it.status)) problems.push(`${where}: status must be one of ${STATUSES.join(", ")}`);
  if (it.opened && !STAMP.test(it.opened)) problems.push(`${where}: opened must look like 2026-11-21 or 2026-11-21T20:15`);
  if (it.cameFrom !== undefined && typeof it.cameFrom !== "string") problems.push(`${where}: cameFrom must be one id in quotes, or ""`);
  for (const k of ["tags", "related"]) if (it[k] !== undefined && !Array.isArray(it[k])) problems.push(`${where}: ${k} must be a list`);
});

const byId = new Map(items.map((it) => [it && it.id, it]));
items.forEach((it) => {
  if (!it) return;
  if (it.cameFrom && it.cameFrom === it.id) problems.push(`"${it.id}" says it came from itself`);
  else if (it.cameFrom && !ids.has(it.cameFrom)) problems.push(`"${it.id}" came from "${it.cameFrom}", but no item has that id`);
  for (const r of Array.isArray(it.related) ? it.related : []) if (!ids.has(r)) problems.push(`"${it.id}" is related to "${r}", but no item has that id`);
  // loops: following cameFrom must end at an origin
  const seen = new Set([it.id]);
  let c = it.cameFrom;
  while (c && byId.has(c)) {
    if (seen.has(c)) { problems.push(`"${it.id}" is part of a loop in cameFrom (it never reaches an origin)`); break; }
    seen.add(c); c = byId.get(c).cameFrom;
  }
});

if (data.current && !ids.has(data.current)) problems.push(`"current" is "${data.current}", but no item has that id`);

if (problems.length) {
  console.error(`Found ${problems.length} problem${problems.length === 1 ? "" : "s"} in ${label}:`);
  problems.forEach((p) => console.error("  - " + p));
  failed = true;
  return;
}
const origins = items.filter((it) => !it.cameFrom).length;
const understood = items.filter((it) => it.status === "understood").length;
console.log(`${label} looks good: ${items.length} items, ${origins} origin${origins === 1 ? "" : "s"}, ${understood} understood.`);
}
