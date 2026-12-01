// A device in full: its display and controls with its output level on the right, as in
// Ableton's Device View. Shown in the device's own window (windows.js); the chain along the
// bottom (chain.js) only lines devices up.
import { h } from "../core/dom.js";
import { safe } from "../core/api.js";
import { askSheet, menu } from "../core/ui.js";
import { P, duplicateDevice, edit, removeDevice, save, setParam } from "./set.js";
import { studio } from "./engine.js";
import { DEVICES, eqHasGain } from "./fx/devices.js";
import { valueOf } from "./fx/params.js";
import { BAND_COLOURS, VIEWS } from "./fx/views.js";
import { control, presetItems } from "./control.js";
import { PANELS } from "./instruments/panels.js";
import { openDevice } from "./windows.js";

// ---- every device's output level, on its right: left and right, a peak hold with its value,
// amber from -6 dB, red at 0, and a clip light that stays lit until clicked
const FLOOR = -48, TOP = 6, HOLD_MS = 1500;
const heightOf = (db) => Math.max(0, Math.min(1, (db - FLOOR) / (TOP - FLOOR)));
function level(W, o, d) {
  const bars = [0, 1].map(() => h("i", { class: "dl-bar" }, h("b"))), hold = h("i", { class: "dl-hold" }), led = h("button", { class: "dl-clip", "aria-label": "Clipped: click to clear" });
  const value = h("span", { class: "dl-val" });
  const el = h("div", { class: "dev-lvl", "data-help": "<b>Output level</b>  What this device sends on, left and right. Keep it out of the red; the light above stays on after a clip until you click it" },
    led, h("div", { class: "dl-meter" }, ...bars, hold, h("i", { class: "dl-zero" })), value);
  let peak = -Infinity, at = 0, clipped = false, shown = "";
  led.addEventListener("click", (e) => { e.stopPropagation(); clipped = false; peak = -Infinity; led.classList.remove("on"); });
  W.add(el, () => {
    const lr = studio.device(o, d.id)?.out?.() || [0, 0], now = performance.now();
    lr.forEach((v, i) => {
      const db = 20 * Math.log10(v || 1e-9);
      bars[i].firstChild.style.transform = `scaleY(${heightOf(db)})`;
      bars[i].classList.toggle("hot", db > -6); bars[i].classList.toggle("over", db >= 0);
      if (db > peak || now - at > HOLD_MS) { peak = db; at = now; }
      if (db >= 0 && !clipped) { clipped = true; led.classList.add("on"); }
    });
    hold.style.bottom = `${heightOf(peak) * 100}%`;
    hold.classList.toggle("over", peak >= 0);
    const text = peak < FLOOR ? "" : peak.toFixed(1);
    if (text !== shown) { shown = text; value.textContent = text; value.classList.toggle("over", peak >= 0); }
  });
  return el;
}

// ---- a device's full panel: its display and controls, with its output level on the right
export function panel(W, o, d) {
  const def = DEVICES[d.type];
  if (!def) return h("section", { class: "dev missing" }, h("p", {}, `${d.type} needs a newer version of Crate.`));
  const view = def.view ? VIEWS[def.view](W, o, d) : null;
  const body = d.type === "eq"
    ? h("div", { class: "dev-body" }, h("div", { class: "eq-left" }, view, bandChips(W, o, d, def)), eqControls(W, o, d, def))
    : PANELS[d.type] ? h("div", { class: "dev-body inst" }, ...PANELS[d.type](W, o, d, def, (pf, size) => control(W, o, d, def, pf, size)))
      : h("div", { class: "dev-body" }, view, controls(W, o, d, def));
  body.append(level(W, o, d));
  const el = h("section", { class: "dev" + (def.instrument ? " instrument" : ""), "data-id": d.id,
    onpointerdown: () => { P.dev = d.id; P.clip = P.item = null; } }, body);
  let shown = null;
  W.add(el, () => { const v = P.dev === d.id; if (v !== shown) { shown = v; el.classList.toggle("sel", v); } });
  return el;
}

export function deviceMenu(e, o, d, def) {
  const name = d.name || def.name;
  menu(e, [
    ...presetItems(d, def),
    "-",
    { label: "Open", icon: def.instrument ? "i-keys" : "i-fx", run: () => openDevice(o, d) },
    { label: "Rename…", run: safe(async () => { const n = await askSheet("Rename device", name); if (n) edit(() => { d.name = n === def.name ? undefined : n; }); }) },
    { label: "Duplicate", kbd: "Ctrl+D", icon: "i-copy", run: () => edit(() => duplicateDevice(o, d)) },
    "-",
    { label: "Delete", kbd: "Del", icon: "i-trash", danger: true, run: () => edit(() => removeDevice(o, d)) }]);
}

// ---- controls: switches and choosers in a column, then knobs, each with its value under it
function controls(W, o, d, def) {
  const v = Object.fromEntries(def.params.map((p) => [p.k, valueOf(p, d.params)])), shown = def.params.filter((p) => !p.when || p.when(v));
  const sw = shown.filter((p) => p.bool || p.opts), knobs = shown.filter((p) => !p.bool && !p.opts), c = (p) => control(W, o, d, def, () => p);
  return [sw.length ? h("div", { class: "dev-sw" }, ...sw.map(c)) : null, h("div", { class: "dev-ctl" }, ...knobs.map(c))];
}

// ---- EQ Eight: band chips under the display; the selected band's controls beside it
const band = (d) => d.band || 3;

function bandChips(W, o, d, def) {
  return h("div", { class: "eq-bands" }, ...BAND_COLOURS.map((c, i) => {
    const b = i + 1, onP = def.byKey[`on${b}`];
    const el = h("button", { class: "eq-band", style: `--b:${c}`, "data-help": `<b>Band ${b}</b>  Click to select, double-click to switch on or off`,
      onclick: () => { d.band = b; save(); }, ondblclick: () => edit(() => setParam(o, d, onP, !valueOf(onP, d.params))) }, String(b));
    let shown = "";
    W.add(el, () => { const s = `${band(d) === b}|${valueOf(onP, d.params)}`; if (s !== shown) { shown = s; el.classList.toggle("sel", band(d) === b); el.classList.toggle("on", !!valueOf(onP, d.params)); } });
    return el;
  }));
}

function eqControls(W, o, d, def) {
  const bp = (k) => () => def.byKey[`${k}${band(d)}`], c = (pf) => control(W, o, d, def, pf);
  const gain = c(bp("g")), el = h("div", { class: "dev-ctl eq-ctl" }, c(bp("t")), c(bp("on")), c(() => def.byKey.out), c(bp("f")), gain, c(bp("q")));
  let shown = "";
  W.add(el, () => {
    const b = band(d), hasGain = eqHasGain(valueOf(def.byKey[`t${b}`], d.params)), s = `${b}|${hasGain}`;
    if (s === shown) return;
    shown = s; el.style.setProperty("--h", BAND_COLOURS[b - 1]); gain.classList.toggle("dim", !hasGain);
  });
  return el;
}
