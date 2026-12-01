// Plugin windows: every device opens in its own window over the set, as a plug-in's does. An
// instrument gets Serum's frame: its pages, the preset, A/B, undo, the main level and meter, and
// a keyboard along the foot. An effect gets a slimmer frame around its panel (device.js). Both
// browse their presets inside the window, are dragged by the header and scaled from the corner,
// and live until closed or their device goes. Several can be open at once.
import { h, icon } from "../core/dom.js";
import { safe } from "../core/api.js";
import { menu } from "../core/ui.js";
import { Widgets, text } from "../perform/controls.js";
import { MAIN_COLOUR, P, edit, inKey, keyName, nameOf, save, step, stripOfDevice } from "./set.js";
import { studio } from "./engine.js";
import { DEVICES } from "./fx/devices.js";
import { control, loadPreset, presetItems, presetList, savePreset, swapAB } from "./control.js";
import { PAGES, kit } from "./instruments/pages.js";
import { panel } from "./device.js";

const WIDTH = 1180, HEIGHT = 724, LOWEST = 24, OCTAVES = 5;  // a synth page's own size, before scaling
const open = new Map();  // device id → window
let top = 100;
const pref = (k) => { try { return +localStorage.getItem(k) || 0; } catch { return 0; } };
const keep = (k, s) => { try { localStorage.setItem(k, String(s)); } catch { /* fine without */ } };

export function openDevice(o, d) {
  const def = DEVICES[d.type];
  if (!def) return;
  const was = open.get(d.id);
  if (was) { raise(was); return; }
  const synth = !!def.instrument, key = synth ? "synthScale" : "fxScale";
  const fit = synth ? Math.min(1, (innerWidth - 60) / WIDTH, (innerHeight - 90) / HEIGHT) : 1;
  const scale = Math.max(0.55, Math.min(synth ? fit : 1.6, pref(key) || fit));
  // the frame sits where it's put, in screen pixels; what's in it is scaled
  const inner = h("div", { class: synth ? "sx-in" : "sx-in fx", style: `zoom:${scale}` });
  const el = h("div", { class: "sx", role: "dialog", "aria-label": def.name, tabindex: "-1" }, inner);
  const e = { id: d.id, o, d, el, inner, scale, key, synth, browsing: false, W: new Widgets(), held: new Map() };
  open.set(d.id, e);
  document.body.append(el);
  build(e);
  // centred, each further one stepped down and along
  const n = open.size - 1, w = el.offsetWidth, ht = el.offsetHeight;
  el.style.left = `${Math.max(8, (innerWidth - w) / 2 + n * 28)}px`;
  el.style.top = `${Math.max(8, Math.min(innerHeight - ht - 8, synth ? (innerHeight - ht) / 2 : innerHeight * 0.18) + n * 28)}px`;
  raise(e); el.focus({ preventScroll: true });
}

function closeWindow(id) {
  const e = open.get(id);
  if (!e) return;
  for (const off of e.held.values()) off();
  e.el.remove(); open.delete(id);
}

// each frame, from Produce's loop
export function syncEditors() { for (const e of open.values()) e.W.sync(); }

// after an edit: a device that's gone closes its window; one replaced (undo, a reload) is rebuilt.
// An instrument just put on a track opens, ready to play.
export function refreshEditors() {
  for (const e of [...open.values()]) {
    const o = stripOfDevice(e.id), d = o?.devices.find((x) => x.id === e.id);
    if (!d || !!DEVICES[d.type]?.instrument !== e.synth) { closeWindow(e.id); continue; }
    if (d !== e.d || o !== e.o) { e.o = o; e.d = d; build(e); }
  }
  const id = P.fresh;
  P.fresh = null;
  const o = id != null && stripOfDevice(id), d = o && o.devices.find((x) => x.id === id);
  if (d && DEVICES[d.type]?.instrument) openDevice(o, d);
}

const raise = (e) => { e.el.style.zIndex = String(++top); };

function build(e) {
  const { o, d } = e, def = DEVICES[d.type];
  e.W = new Widgets();
  const browser = presets(e, def);
  if (e.synth) {
    const W = e.W, spec = PAGES[d.type], x = kit(W, o, d, def, (pf, size) => control(W, o, d, def, pf, size));
    const tab = () => spec.tabs.find(([t]) => t === d.tab) || spec.tabs[0];
    const pages = spec.tabs.map(([t, , make]) => { const pg = h("main", { class: "sx-page" }, ...make(x)); W.add(pg, () => pg.classList.toggle("gone", tab()[0] !== t)); return pg; });
    e.inner.replaceChildren(synthHead(e, def, spec), ...pages, keyboard(e, x, spec), browser, grip(e));
  } else {
    const c = o.colour || MAIN_COLOUR;
    e.inner.style.setProperty("--c", c); e.inner.style.setProperty("--h", c);  // knobs take the strip's colour, as on the chain
    e.inner.replaceChildren(fxHead(e, def), h("div", { class: "fx-body" }, panel(e.W, o, d)), browser, grip(e));
  }
  e.el.onpointerdown = () => raise(e);
  e.el.onkeydown = (ev) => {
    if (ev.key !== "Escape") return;
    ev.stopPropagation();  // the window's own: the set keeps its selection
    if (e.browsing) { e.browsing = false; e.el.focus({ preventScroll: true }); } else closeWindow(e.id);
  };
}

// ---- the preset, as the header shows it: the folder opens the browser, the arrows step
function presetBar(e, def, meta) {
  const { o, d, W } = e;
  const go = (by) => {
    const list = presetList(d.type);
    if (!list.length) return;
    const at = list.findIndex(([, n]) => n === d.preset), [, n, params] = list[(at + by + list.length) % list.length];
    edit(() => loadPreset(d, params, n));
  };
  const browse = () => { e.browsing = !e.browsing; if (e.browsing) e.find?.(); };
  const more = (ev) => { ev.preventDefault(); menu(ev, presetItems(d, def)); };
  const kind = () => presetList(d.type).find(([, n]) => n === d.preset)?.[0] || "";
  const folder = h("button", { class: "sx-ib", "aria-label": "Presets", "data-help": "<b>Presets</b>  Browse the factory presets and your own. Right-click to save or delete", onclick: browse, oncontextmenu: more }, icon("i-folder", "i sm"));
  W.add(folder, () => folder.classList.toggle("on", e.browsing));
  return h("div", { class: "sx-preset" },
    h("div", { class: "sx-pline" },
      folder,
      h("button", { class: "sx-pname", "aria-label": "Preset", onclick: browse, oncontextmenu: more }, text(W, () => d.preset || "Init"), icon("i-chev", "i xs")),
      h("button", { class: "sx-ib", "aria-label": "Previous preset", onclick: () => go(-1) }, "‹"),
      h("button", { class: "sx-ib", "aria-label": "Next preset", onclick: () => go(1) }, "›")),
    meta ? h("div", { class: "sx-pmeta" }, text(W, () => kind()), text(W, () => `on ${nameOf(o)}`)) : null);
}

const star = (d, def) => h("button", { class: "sx-ib star", "aria-label": "Save preset", "data-help": "<b>Save preset</b>  Keep these settings under Your presets", onclick: safe(() => savePreset(d, def)) }, "★");
const abButton = (W, d) => h("button", { class: "sx-btn", "data-help": "<b>A/B</b>  Two sets of settings to compare. What you change goes to the one showing", onclick: () => edit(() => swapAB(d)) }, text(W, () => (d.ab === "b" ? "B" : "A")));
const closeButton = (e) => h("button", { class: "sx-ib close", "aria-label": "Close", onclick: () => closeWindow(e.id) }, icon("i-x", "i sm"));

function synthHead(e, def, spec) {
  const { o, d, W } = e;
  const tabs = spec.tabs.length > 1 ? h("nav", { class: "sx-pages" }, ...spec.tabs.map(([t, label]) => {
    const b = h("button", { class: "sx-ptab", onclick: () => { d.tab = t; save(); } }, label);
    W.add(b, () => b.classList.toggle("on", (d.tab ?? spec.tabs[0][0]) === t));
    return b;
  })) : null;
  const meter = h("div", { class: "sx-meter" }, h("i"), h("i"));
  W.add(meter, () => {
    const lr = studio.device(o, d.id)?.out?.() || [0, 0];
    lr.forEach((v, i) => { meter.children[i].style.transform = `scaleY(${Math.max(0, Math.min(1, (20 * Math.log10(v || 1e-9) + 48) / 54))})`; });
  });
  return dragBy(e, h("header", { class: "sx-head" },
    h("div", { class: "sx-brand" }, h("b", {}, "C"), h("span", {}, def.name.replace("Crate ", ""))),
    tabs || h("div", { class: "sx-pages" }),
    presetBar(e, def, true),
    star(d, def),
    abButton(W, d),
    h("div", { class: "sx-undo" },
      h("button", { class: "sx-ib", "aria-label": "Undo", "data-help": "<b>Undo</b>  Ctrl+Z", onclick: () => step(true) }, "↶"),
      h("button", { class: "sx-ib", "aria-label": "Redo", "data-help": "<b>Redo</b>  Ctrl+Shift+Z", onclick: () => step(false) }, "↷")),
    h("div", { class: "sx-main" }, control(W, o, d, def, () => def.byKey.level, 40)),
    meter,
    closeButton(e)));
}

function fxHead(e, def) {
  const { o, d, W } = e, name = () => d.name || def.name;
  const on = h("button", { class: "dev-on", "aria-label": "On", "data-help": "<b>On</b>  Off, the sound passes this effect untouched", onclick: () => edit(() => { d.on = d.on === false; }) });
  W.add(on, () => { on.classList.toggle("on", d.on !== false); e.inner.classList.toggle("off", d.on === false); });
  return dragBy(e, h("header", { class: "sx-head fx-head" },
    on,
    h("div", { class: "fx-title" }, text(W, name, "fx-name"), text(W, () => `on ${nameOf(o)}`, "fx-on")),
    presetBar(e, def, false),
    star(d, def),
    abButton(W, d),
    closeButton(e)));
}

// a window is dragged by anything in its header that isn't a control
function dragBy(e, head) {
  head.addEventListener("pointerdown", (ev) => {
    if (ev.button || ev.target.closest("button, .knob, .dk, input")) return;
    ev.preventDefault(); head.setPointerCapture(ev.pointerId);
    const el = e.el, sx = ev.clientX - el.offsetLeft, sy = ev.clientY - el.offsetTop;
    const move = (m) => {
      el.style.left = `${Math.max(120 - el.offsetWidth, Math.min(innerWidth - 120, m.clientX - sx))}px`;
      el.style.top = `${Math.max(0, Math.min(innerHeight - 40, m.clientY - sy))}px`;
    };
    const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); };
    head.addEventListener("pointermove", move); head.addEventListener("pointerup", up);
  });
  return head;
}

// ---- the preset browser, inside the window over its page: kinds down the left, the presets of
// the one picked on the right with a search over them. Click loads; the arrows step and load as
// they go; Enter or Esc puts it away. Right-click for save, delete and reset.
function presets(e, def) {
  const { d, W } = e;
  let kind = null, shown = "";
  const kinds = h("nav", { class: "pbx-kinds" }), list = h("div", { class: "pbx-list", role: "listbox", "aria-label": "Presets" });
  const find = h("input", { class: "pbx-find", type: "search", placeholder: `Search ${def.name} presets`, "aria-label": "Search presets", spellcheck: "false" });
  const all = () => presetList(d.type);
  const rows = () => {
    const q = find.value.trim().toLowerCase();
    return all().filter(([k, n]) => (kind == null || k === kind) && (!q || n.toLowerCase().includes(q) || k.toLowerCase().includes(q)));
  };
  const load = ([, n, params]) => edit(() => loadPreset(d, params, n));
  const draw = () => {
    const names = [...new Set(all().map(([k]) => k))];
    kinds.replaceChildren(...[[null, "All"], ...names.map((k) => [k, k || def.name])].map(([k, label]) =>
      h("button", { class: "pbx-kind" + (k === kind ? " on" : "") + (k === "Your presets" ? " mine" : ""), onclick: () => { kind = k; shown = ""; } }, label)));
    const got = rows();
    list.replaceChildren(...got.map((r) => h("button", { class: "pbx-row" + (r[1] === d.preset ? " on" : ""), role: "option", "aria-selected": String(r[1] === d.preset), onclick: () => load(r) },
      h("span", {}, r[1]), kind == null && r[0] ? h("small", {}, r[0]) : null)));
    if (!got.length) list.append(h("p", { class: "pbx-none" }, all().length ? "No presets match" : "No presets yet. Save one with ★"));
    list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  };
  find.addEventListener("input", () => { shown = ""; });
  find.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const got = rows();
      if (!got.length) return;
      const at = got.findIndex(([, n]) => n === d.preset);
      load(got[at < 0 ? 0 : (at + (ev.key === "ArrowDown" ? 1 : -1) + got.length) % got.length]);
    } else if (ev.key === "Enter") { e.browsing = false; e.el.focus({ preventScroll: true }); }
  });
  const el = h("div", { class: "pbx", oncontextmenu: (ev) => { ev.preventDefault(); menu(ev, presetItems(d, def)); } },
    h("div", { class: "pbx-side" }, h("p", { class: "pbx-title" }, "Presets"), kinds),
    h("div", { class: "pbx-main" }, h("div", { class: "pbx-bar" }, find, h("button", { class: "sx-ib", "aria-label": "Close presets", onclick: () => { e.browsing = false; } }, icon("i-x", "i sm"))), list));
  e.find = () => requestAnimationFrame(() => find.focus({ preventScroll: true }));
  W.add(el, () => {
    el.classList.toggle("gone", !e.browsing);
    if (!e.browsing) return;
    const sig = `${kind}|${find.value}|${d.preset}|${all().length}`;
    if (sig !== shown) { shown = sig; draw(); }
  });
  return el;
}

// ---- the corner: drag to scale the whole window, keeping its look
function grip(e) {
  const g = h("i", { class: "sx-grip", "data-help": "<b>Size</b>  Drag to make the window bigger or smaller" });
  g.addEventListener("pointerdown", (ev) => {
    if (ev.button) return;
    ev.preventDefault(); ev.stopPropagation(); g.setPointerCapture(ev.pointerId);
    const x0 = ev.clientX, s0 = e.scale, base = e.inner.offsetWidth || WIDTH;
    const move = (m) => { e.scale = Math.max(0.5, Math.min(1.6, s0 + (m.clientX - x0) / base)); e.inner.style.zoom = String(e.scale); };
    const up = () => { g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); keep(e.key, e.scale); };
    g.addEventListener("pointermove", move); g.addEventListener("pointerup", up);
  });
  return g;
}

// ---- the keyboard: five octaves to play the synth, sliding across for a run; higher on a key
// is softer. The set's key marks its notes. The octave arrows move it; beside it, the synth's
// tuning and glide.
function keyboard(e, x, spec) {
  const { o, W } = e;
  let low = LOWEST + 12;
  const keys = h("div", { class: "sx-kb" });
  const draw = () => {
    keys.replaceChildren();
    for (let p = low; p < low + OCTAVES * 12 + 1; p++) {
      const black = [1, 3, 6, 8, 10].includes(p % 12);
      keys.append(h("i", { class: black ? "bk" : "wk", "data-p": p }, p % 12 === 0 ? h("span", {}, `C${p / 12 - 2}`) : null));
    }
  };
  draw();
  W.add(keys, () => {
    const k = P.set.key, sig = `${low}|${k ? k.root + k.scale : ""}`;
    if (keys.dataset.sig === sig) return;
    keys.dataset.sig = sig;
    for (const el of keys.children) el.classList.toggle("ink", !!k && inKey(+el.dataset.p));
  });
  const play = (el, ev) => {
    const p = +el.dataset.p, r = el.getBoundingClientRect(), vel = Math.max(0.3, Math.min(1, 0.3 + 0.7 * (ev.clientY - r.top) / r.height));
    e.held.set(p, studio.hold(o, p, vel)); el.classList.add("on");
  };
  const stop = (p) => { e.held.get(p)?.(); e.held.delete(p); keys.querySelector(`[data-p="${p}"]`)?.classList.remove("on"); };
  keys.addEventListener("pointerdown", (ev) => {
    const el = ev.target.closest("[data-p]");
    if (ev.button || !el) return;
    ev.preventDefault(); keys.setPointerCapture(ev.pointerId);
    let cur = el; play(el, ev);
    const move = (m) => {
      const at = document.elementFromPoint(m.clientX, m.clientY)?.closest?.(".sx-kb [data-p]");
      if (!at || at === cur) return;
      stop(+cur.dataset.p); cur = at; play(at, m);
    };
    const up = () => { stop(+cur.dataset.p); keys.removeEventListener("pointermove", move); keys.removeEventListener("pointerup", up); keys.removeEventListener("pointercancel", up); };
    keys.addEventListener("pointermove", move); keys.addEventListener("pointerup", up); keys.addEventListener("pointercancel", up);
  });
  const shift = (by) => { low = Math.max(0, Math.min(96, low + by * 12)); draw(); keys.dataset.sig = ""; };
  return h("footer", { class: "sx-foot" },
    h("div", { class: "sx-oct" },
      h("button", { class: "sx-ib", "aria-label": "Octave down", onclick: () => shift(-1) }, "‹"),
      text(W, () => `C${low / 12 - 2}`, "sx-octv"),
      h("button", { class: "sx-ib", "aria-label": "Octave up", onclick: () => shift(1) }, "›")),
    h("div", { class: "sx-keyinfo", "data-help": "<b>Key</b>  The set's key, from the transport. Its notes are marked on the keyboard" },
      h("small", {}, "Key"), text(W, () => keyName(P.set.key)), h("small", {}, "Scale"), text(W, () => (P.set.key ? (P.set.key.scale === "minor" ? "Minor" : "Major") : "–"))),
    keys,
    h("div", { class: "sx-tune" }, ...spec.foot.map((k) => x.c(k))));
}
