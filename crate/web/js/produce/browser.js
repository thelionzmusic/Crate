// The browser down the left, laid out as Ableton's: a search box over a sidebar of places
// (Collections, Library, Places) and, beside it, the filters for the place and the name list.
// Plugins are listed as plugins; their presets are browsed inside each plugin's window. Click
// previews a sound; drag drops into a slot, a lane, the chain or empty space; double-click puts
// a plugin on the selected track. Star a plugin to keep it under Favorites.
import { $, h, icon, mount } from "../core/dom.js";
import { api, safe } from "../core/api.js";
import { menu } from "../core/ui.js";
import { pref, setPref } from "../core/prefs.js";
import { S } from "../state.js";
import { studio } from "./engine.js";
import { DRAG_TYPE, P, addDevice, drag, edit, owner } from "./set.js";
import { CATEGORIES as FX_CATEGORIES, DEVICES } from "./fx/devices.js";

const SHOWN = 400;  // rows drawn at once; searching narrows the rest
const SOUNDS = [
  ["Drums", (p) => /kick|snare|hat|clap|perc|drum|tom|cymb|ride|crash|rim|shaker|808|909|break/i.test(p)],
  ["Loops", (p) => /loop|\d{2,3}\s?bpm/i.test(p)],
  ["One-shots", (p) => /one.?shot|\bhit\b|\bshot\b/i.test(p)],
  ["Vocals", (p) => /vox|vocal|acapella|chant/i.test(p)],
  ["FX", (p) => /\bfx\b|riser|sweep|impact|downlifter|uplifter|noise|whoosh/i.test(p)],
];
const PLUGINS = ["all", "inst", "fx", "fav"];
// a place's filters: each a section of chips; chips in a section widen, sections narrow
const FILTERS = {
  all: [["Type", ["Instrument", "Audio Effect"]], ["Function", FX_CATEGORIES]],
  fav: [["Type", ["Instrument", "Audio Effect"]]],
  fx: [["Function", FX_CATEGORIES]],
  samples: [["Sounds", SOUNDS.map(([n]) => n)]],
};

const place0 = pref("produceBrowse", "samples");
const B = {
  samples: { folders: [], files: [] }, q: "", el: null,
  place: String(place0).startsWith("cat:") ? "samples" : place0,  // older versions kept sample categories as places
  on: new Set(),                                                   // the chips switched on
  favs: new Set(pref("produceFavs", [])),
  shut: new Set(pref("produceFiltersShut", [])),                  // sections folded, and "*" for the whole panel
};

export async function initBrowser(el) {
  B.el = el;
  mount(el,
    h("div", { class: "pb-search" }, icon("i-search"), h("input", { class: "field", type: "search", placeholder: "Search  Ctrl+F", "aria-label": "Search the browser",
      oninput: (e) => { B.q = e.target.value.trim().toLowerCase(); results(); } })),
    h("nav", { class: "pb-side" }),
    h("div", { class: "pb-main" }, h("div", { class: "pb-filters" }), h("div", { class: "pb-head" }, "Name"), h("div", { class: "pb-results", role: "listbox" })));
  B.samples = await api("samples");
  if (B.place.startsWith("f:") && !B.samples.folders[+B.place.slice(2)]) B.place = "samples";  // a folder removed since
  if (!PLUGINS.includes(B.place) && !["samples", "tracks"].includes(B.place) && !B.place.startsWith("f:")) B.place = "samples";
  side(); filters(); results();
}

const go = (key) => { B.place = key; B.on.clear(); setPref("produceBrowse", key); side(); filters(); results(); };

function side() {
  const item = (key, label, ico, extra) => h("button", { class: "pb-place" + (B.place === key ? " on" : ""), onclick: () => go(key) },
    icon(ico, "i sm"), h("span", {}, label), extra);
  mount($(".pb-side", B.el),
    h("h4", {}, "Collections"),
    item("fav", "Favorites", "i-heart"),
    h("h4", {}, "Library"),
    item("all", "All plugins", "i-list"),
    item("inst", "Instruments", "i-keys"),
    item("fx", "Audio Effects", "i-fx"),
    item("samples", "Samples", "i-wave"),
    item("tracks", "Crate tracks", "i-deck"),
    h("h4", {}, "Places"),
    ...B.samples.folders.map((f, i) => item(`f:${i}`, f.split(/[\\/]/).filter(Boolean).pop(), "i-folder",
      h("i", { class: "pb-x", title: "Remove from Places", onclick: safe(async (e) => { e.stopPropagation(); B.samples = await api("samples/folder", { remove: f }); go("samples"); }) }, icon("i-x", "i sm")))),
    h("button", { class: "pb-place add", onclick: safe(async () => { B.samples = await api("samples/folder", {}); side(); results(); }) }, icon("i-plus", "i sm"), h("span", {}, "Add folder…")));
}

// ---- the filters: a panel that folds, with a section of chips each
const fold = (k) => { B.shut.has(k) ? B.shut.delete(k) : B.shut.add(k); setPref("produceFiltersShut", [...B.shut]); filters(); };
function filters() {
  const box = $(".pb-filters", B.el), list = FILTERS[B.place.startsWith("f:") ? "samples" : B.place];
  if (!list) return mount(box);
  const open = !B.shut.has("*"), n = B.on.size;
  mount(box,
    h("button", { class: "pb-fhead" + (open ? " open" : ""), "aria-expanded": String(open), onclick: () => fold("*") },
      icon("i-chev", "i xs"), h("span", {}, "Filters"), n ? h("small", {}, String(n)) : null,
      n ? h("i", { class: "pb-x on", title: "Clear filters", onclick: (e) => { e.stopPropagation(); B.on.clear(); filters(); results(); } }, icon("i-x", "i sm")) : null),
    open ? list.map(([title, chips]) => {
      const shut = B.shut.has(title);
      return h("section", { class: "pb-fsec" },
        h("button", { class: "pb-ftitle" + (shut ? "" : " open"), "aria-expanded": String(!shut), onclick: () => fold(title) }, icon("i-chev", "i xs"), title),
        shut ? null : h("div", { class: "pb-chips" }, ...chips.map((c) => h("button", { class: "pb-chip" + (B.on.has(c) ? " on" : ""), "aria-pressed": String(B.on.has(c)),
          onclick: () => { B.on.has(c) ? B.on.delete(c) : B.on.add(c); filters(); results(); } }, c))));
    }) : null);
}
// does a thing pass the chips of each section that has any on?
const passes = (tags) => (FILTERS[B.place.startsWith("f:") ? "samples" : B.place] || []).every(([, chips]) => {
  const on = chips.filter((c) => B.on.has(c));
  return !on.length || on.some((c) => tags.includes(c));
});

// ---- the name list
function results() {
  const q = B.q, words = q.split(/\s+/).filter(Boolean), hit = (s) => words.every((w) => s.includes(w));
  $(".pb-head", B.el).textContent = B.place === "tracks" ? "Track" : "Name";
  if (PLUGINS.includes(B.place)) return plugins(hit);
  let rows;
  if (B.place === "tracks") {
    rows = S.rows.filter((t) => !q || hit(`${t.artist} ${t.title}`.toLowerCase()))
      .map((t) => ({ item: { kind: "track", id: t.id }, name: `${t.artist ? t.artist + " - " : ""}${t.title}`, note: t.bpm ? t.bpm.toFixed(0) : "" }));
  } else {
    const folder = B.place.startsWith("f:") ? +B.place.slice(2) : null;
    rows = B.samples.files.filter(([f, p]) => (folder == null || f === folder) && passes(SOUNDS.filter(([, t]) => t(p)).map(([n]) => n)) && (!q || hit(p.toLowerCase())))
      .map(([f, p]) => ({ item: { kind: "sample", f, p }, name: p.split("/").pop(), note: p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "" }));
  }
  const box = $(".pb-results", B.el), n = rows.length;
  if (!n) {
    const empty = B.place === "tracks" ? "No tracks match" : !B.samples.folders.length ? "Add a folder of samples under Places to browse it here" : "Nothing matches";
    return mount(box, h("p", { class: "pb-empty" }, empty));
  }
  mount(box, ...rows.slice(0, SHOWN).map(row), n > SHOWN ? h("p", { class: "pb-empty" }, `${SHOWN} of ${n.toLocaleString()} shown. Search to narrow them down`) : null);
}

function row(r) {
  const el = h("div", { class: "pb-row", role: "option", draggable: "true", title: r.note ? `${r.note}/${r.name}` : r.name,
    onclick: safe(async () => { $(".pb-row.on", B.el)?.classList.remove("on"); el.classList.add("on"); await studio.preview(srcOf(r.item)); }),
    ondragstart: (e) => { drag.item = r.item; e.dataTransfer.setData(DRAG_TYPE, "1"); e.dataTransfer.effectAllowed = "copy"; },
    ondragend: () => { drag.item = null; } },
  icon(r.item.kind === "track" ? "i-deck" : "i-wave", "i sm"), h("span", {}, r.name), r.note && r.item.kind === "track" ? h("small", {}, r.note) : null);
  return el;
}

// Crate's plugins in the place, instruments first, each with its function beside it
function plugins(hit) {
  const box = $(".pb-results", B.el);
  const list = Object.entries(DEVICES).filter(([type, d]) =>
    (B.place === "all" || (B.place === "inst" && d.instrument) || (B.place === "fx" && !d.instrument) || (B.place === "fav" && B.favs.has(type)))
    && passes([d.instrument ? "Instrument" : "Audio Effect", d.cat]) && hit(`${d.name} ${d.cat}`.toLowerCase()))
    .sort(([, a], [, b]) => (b.instrument ? 1 : 0) - (a.instrument ? 1 : 0) || (FX_CATEGORIES.indexOf(a.cat) - FX_CATEGORIES.indexOf(b.cat)));
  if (!list.length) return mount(box, h("p", { class: "pb-empty" }, B.place === "fav" && !B.favs.size ? "Star a plugin to keep it here" : "Nothing matches"));
  mount(box, ...list.map(([type, d]) => plugin(type, d)));
}

const favourite = (type) => { B.favs.has(type) ? B.favs.delete(type) : B.favs.add(type); setPref("produceFavs", [...B.favs]); results(); };
const addTo = (type) => { const o = owner(P.sel); if (o) edit(() => addDevice(o, type)); };

// a plugin: drag it onto a track or the chain, or double-click to put it on the selected track
function plugin(type, d) {
  const fav = B.favs.has(type);
  const el = h("div", { class: "pb-row plugin", role: "option", draggable: "true", "data-type": type,
    "data-help": `<b>${d.name}</b>  ${d.help}. Drag onto a track or the chain below, or double-click to add it to the selected track`,
    onclick: () => { $(".pb-row.on", B.el)?.classList.remove("on"); el.classList.add("on"); },
    ondblclick: () => addTo(type),
    oncontextmenu: (e) => { e.preventDefault(); menu(e, [
      { label: "Add to selected track", icon: d.instrument ? "i-keys" : "i-fx", run: () => addTo(type) },
      { label: fav ? "Remove from Favorites" : "Add to Favorites", icon: "i-heart", run: () => favourite(type) }]); },
    ondragstart: (e) => { drag.item = { kind: "device", type, preset: null }; e.dataTransfer.setData(DRAG_TYPE, "1"); e.dataTransfer.effectAllowed = "copy"; },
    ondragend: () => { drag.item = null; } },
  icon(d.instrument ? "i-keys" : "i-fx", "i sm"), h("span", {}, d.name), h("small", {}, d.instrument ? "Instrument" : d.cat),
  h("button", { class: "pb-fav" + (fav ? " on" : ""), "aria-label": fav ? `Remove ${d.name} from Favorites` : `Add ${d.name} to Favorites`, onclick: (e) => { e.stopPropagation(); favourite(type); } }, "★"));
  return el;
}

const srcOf = (item) => (item.kind === "track" ? { kind: "track", id: item.id } : { kind: "sample", f: item.f, p: item.p });
