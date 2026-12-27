// Small drawings that explain the settings: the lamp, the filters, the dish and the clock.
import {s} from './util.js';

const BLUE = '#1c5fc9', SKY = '#8db8f0', INK = '#17293b', STEEL = '#8a9bab', PALE = '#dde6ed', LEAF = '#1f8f5a', MINT = '#58c48a';
const art = (w, h, ...children) => s('svg', {class: 'art', viewBox: `0 0 ${w} ${h}`, width: w, height: h, fill: 'none', 'aria-hidden': 'true'}, ...children);
const path = (d, attrs) => s('path', {d, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...attrs});

// A lamp in its housing with a little light: you know the lamp, in watts.
export const lampArt = () => art(56, 40,
  path('M28 2V7', {stroke: INK, 'stroke-width': 2}),
  path('M16 7H40L46 18H10Z', {fill: INK}),
  s('rect', {x: 15, y: 18, width: 26, height: 5, rx: 2.5, fill: BLUE}),
  path('M18 28 15 35M28 28V36M38 28 41 35', {stroke: BLUE, 'stroke-width': 2}));

// Light landing on a surface: you know how much arrives, per square metre.
export const beamArt = () => art(56, 40,
  path('M8 35 17 27H47L38 35Z', {fill: '#cfe0fa', stroke: BLUE, 'stroke-width': 1.5}),
  path('M18 3V18M14 14 18 19 22 14M30 3V21M26 17 30 22 34 17M42 3V18M38 14 42 19 46 14', {stroke: BLUE, 'stroke-width': 2}));

// Interference filters pass a narrow band; cut-off filters pass everything above a wavelength.
export const curveArt = kind => art(30, 16,
  path(kind === 'IF' ? 'M2 14C10 14 11 2 15 2S20 14 28 14' : kind === 'WG' ? 'M2 14C9 14 9 3 14 3H28' : 'M2 14H12C18 14 17 3 22 3H28', {stroke: BLUE, 'stroke-width': 2}));

// A clock face whose filled part is the exposure time out of 24 hours.
export function clockArt(hours) {
  const share = Math.min(1, hours / 24), a = share * 2 * Math.PI, x = 24 + 17 * Math.sin(a), y = 24 - 17 * Math.cos(a);
  return art(48, 48, s('circle', {cx: 24, cy: 24, r: 22, fill: '#fff', stroke: BLUE, 'stroke-width': 2}),
    share >= 1 ? s('circle', {cx: 24, cy: 24, r: 17, fill: BLUE}) : share > 0 && path(`M24 24V7A17 17 0 ${share > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`, {fill: BLUE}),
    share < 1 && path(`M24 24L${x.toFixed(2)} ${y.toFixed(2)}`, {stroke: INK, 'stroke-width': 2}), share < 1 && path('M24 24V10', {stroke: share > 0 ? SKY : INK, 'stroke-width': 2}));
}

// The lamp over its light cone. The cone gets stronger with the lamp.
export function sceneLamp(strength) {
  const glow = strength <= 0 ? 0 : Math.max(0.12, Math.min(0.9, 0.42 + Math.log10(strength) * 0.22));
  return art(112, 104, path('M30 34H82L106 102H6Z', {fill: SKY, opacity: glow * 0.55}), path('M42 34H70L80 102H32Z', {fill: '#4d8de0', opacity: glow * 0.6}),
    path('M56 2V10', {stroke: INK, 'stroke-width': 3}), path('M34 10H78L88 28H24Z', {fill: INK}),
    s('rect', {x: 30, y: 28, width: 52, height: 8, rx: 4, fill: strength > 0 ? BLUE : STEEL}));
}

// A dish of Nostoc: chains of green cells in water.
export function sceneDish() {
  const chain = (points, r, fill) => points.map(([cx, cy]) => s('circle', {cx, cy, r, fill, stroke: LEAF, 'stroke-width': 1}));
  return art(112, 72, s('ellipse', {cx: 56, cy: 42, rx: 53, ry: 27, fill: PALE}), s('ellipse', {cx: 56, cy: 34, rx: 53, ry: 27, fill: '#fff', stroke: STEEL, 'stroke-width': 1.5}),
    s('ellipse', {cx: 56, cy: 35, rx: 46, ry: 21, fill: '#e2f4ea'}),
    chain([[22, 36], [29, 32], [37, 30], [45, 32], [52, 36], [60, 38], [68, 36], [75, 31], [83, 29]], 4, MINT),
    chain([[36, 46], [43, 48], [51, 49], [59, 49], [67, 47], [74, 43], [81, 41]], 3.4, MINT), chain([[46, 21], [53, 20], [60, 22], [67, 22]], 3, MINT));
}
