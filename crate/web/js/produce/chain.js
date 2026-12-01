// The chain along the bottom: the selected strip's plugins in signal order, a small tile each,
// for putting chains together. A tile opens its plugin's window (windows.js), where it's
// played and edited; drag tiles along to reorder (Ctrl-drag copies), drag plugins in from the
// browser, click to select, Delete removes.
import { h, icon, mount } from "../core/dom.js";
import { DRAG_TYPE, P, addDevice, drag, edit, owner, stripOfDevice } from "./set.js";
import { studio } from "./engine.js";
import { DEVICES } from "./fx/devices.js";
import { swapAB } from "./control.js";
import { deviceMenu } from "./device.js";
import { openDevice } from "./windows.js";

export function renderChain(el, W) {
  const o = owner(P.sel);
  if (!o) return mount(el, h("div", { class: "pd-drop" }, "Select a track to see its devices"));
  const tiles = o.devices.map((d) => tile(W, o, d));
  mount(el, ...tiles.flatMap((t, i) => (i ? [h("i", { class: "pd-flow", "aria-hidden": "true" }, "›"), t] : [t])),
    h("div", { class: "pd-drop" }, o.devices.length ? "Drop plugins here" : o.kind === "midi" ? "Drop an instrument here, or double-click one in the browser"
      : o.kind === "audio" ? "Drop an instrument or audio effects here" : "Drop audio effects here, or double-click one in the browser"));
}

// ---- dropping: from the browser, or a panel moved along the chain or from another strip
const slotAt = (el, x) => {
  const panels = [...el.querySelectorAll(":scope > .tile")], i = panels.findIndex((p) => { const r = p.getBoundingClientRect(); return x < r.left + r.width / 2; });
  return [panels, i < 0 ? panels.length : i];
};
const movable = () => drag.item && (drag.item.kind === "device" || drag.item.kind === "move");
function mark(el, x) {
  const [panels, i] = slotAt(el, x);
  panels.forEach((p, k) => p.classList.toggle("ins", k === i));
  el.classList.toggle("ins-end", i === panels.length);
}
const unmark = (el) => { el.querySelectorAll(".ins").forEach((p) => p.classList.remove("ins")); el.classList.remove("ins-end"); };

export function chainDrop(el) {
  el.addEventListener("dragover", (e) => { if (!movable()) return; e.preventDefault(); e.dataTransfer.dropEffect = e.ctrlKey || e.altKey || drag.item.kind === "device" ? "copy" : "move"; mark(el, e.clientX); });
  el.addEventListener("dragleave", (e) => { if (!el.contains(e.relatedTarget)) unmark(el); });
  el.addEventListener("drop", (e) => {
    const item = drag.item, o = owner(P.sel);
    unmark(el);
    if (!movable() || !o) return;
    e.preventDefault();
    const [, i] = slotAt(el, e.clientX);
    edit(() => {
      if (item.kind === "device") return addDevice(o, item.type, i, item.preset);
      const from = stripOfDevice(item.id), j = from.devices.findIndex((d) => d.id === item.id), d = from.devices[j];
      if (e.ctrlKey || e.altKey) { o.devices.splice(i, 0, { ...structuredClone(d), id: P.set.next_id++ }); return; }
      from.devices.splice(j, 1);
      o.devices.splice(from === o && j < i ? i - 1 : i, 0, d);
    });
  });
}

// ---- a tile: on/off, name and preset, its output level, A/B, the menu; click opens its window
function tile(W, o, d) {
  const def = DEVICES[d.type];
  if (!def) return h("div", { class: "tile missing", "data-id": d.id }, h("span", { class: "tl-name" }, d.type), h("small", {}, "Needs a newer Crate"));
  const name = d.name || def.name;
  const meter = h("i", { class: "tl-lvl" }, h("b"), h("b"));
  W.add(meter, () => {
    const lr = studio.device(o, d.id)?.out?.() || [0, 0];
    lr.forEach((v, i) => { const db = 20 * Math.log10(v || 1e-9); meter.children[i].style.transform = `scaleX(${Math.max(0, Math.min(1, (db + 48) / 54))})`; meter.children[i].classList.toggle("hot", db > -6); });
  });
  const el = h("div", { class: "tile" + (def.instrument ? " instrument" : "") + (d.on === false ? " off" : ""), "data-id": d.id, draggable: "true",
    "data-help": `<b>${name}</b>  ${def.help}. Click to open it, drag to move it (Ctrl-drag copies), right-click for more`,
    onpointerdown: () => { P.dev = d.id; P.clip = P.item = null; },
    onclick: (e) => { if (!e.target.closest("button")) openDevice(o, d); },
    oncontextmenu: (e) => { e.preventDefault(); deviceMenu(e, o, d, def); },
    ondragstart: (e) => { drag.item = { kind: "move", id: d.id }; e.dataTransfer.setData(DRAG_TYPE, "1"); e.dataTransfer.effectAllowed = "copyMove"; },
    ondragend: () => { drag.item = null; } },
  h("div", { class: "tl-top" },
    h("button", { class: "dev-on" + (d.on === false ? "" : " on"), "aria-label": `${name} on`, "data-help": `<b>On</b>  Off, the sound passes ${name} untouched`,
      onclick: () => edit(() => { d.on = d.on === false; }) }),
    icon(def.instrument ? "i-keys" : "i-fx", "i xs"),
    h("span", { class: "tl-name" }, name),
    h("button", { class: "dev-ab" + (d.ab === "b" ? " b" : ""), "data-help": "<b>A/B</b>  Two sets of settings to compare", onclick: () => edit(() => swapAB(d)) }, d.ab === "b" ? "B" : "A"),
    h("button", { class: "dev-more", "aria-label": "Plugin menu", onclick: (e) => deviceMenu(e, o, d, def) }, icon("i-chev", "i xs"))),
  h("div", { class: "tl-preset" }, d.preset || (def.instrument ? "Init" : def.cat || "")),
  meter);
  let shown = null;
  W.add(el, () => { const v = P.dev === d.id; if (v !== shown) { shown = v; el.classList.toggle("sel", v); } });
  return el;
}
