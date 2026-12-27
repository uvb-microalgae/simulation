// One line chart used everywhere: crosshair with values, highlight, drag to zoom, band labels, a second scale, PNG and SVG export.
import {h, s, sig, download} from './util.js';
import {icon} from './icons.js';

export const INK = '#17293b';
const MUTED = '#586b7c', GRID = '#e6edf2', AXIS = '#b3c1cd', SHADE = '#eff4f8';
const UP = '#22c55e', DOWN = '#ef4444';
let count = 0;

export function ticks(min, max, count = 5) {
  if (!(max > min)) return [min];
  const raw = (max - min) / count, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(m => m >= raw);
  const out = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

// The short line, or dot, that stands for a series in legends, lists and cards.
export const swatch = ({color, dash, marker}) => s('svg', {class: 'swatch', width: 16, height: 10, 'aria-hidden': 'true'},
  marker ? s('circle', {cx: 8, cy: 5, r: 4, fill: color})
    : s('line', {x1: 1, x2: 15, y1: 5, y2: 5, stroke: color, 'stroke-width': 2.5, 'stroke-dasharray': dash ? '4 3' : null}));

/**
 * lineChart({title, yLabel, xLabel, xUnit, height, reverseX, xDomain, yDomain, xTicks, xFormat, xTip, bands, shade, zeroLine, caption, key, fill, file, icon})
 * Returns an element with .update(series, focusId), .focus(id) and .rename(title).
 * series: [{id, name, x, y, color, dash, reference, front, marker, axis}]
 *   marker: drawn as dots, not a line. axis: 'right' reads the series off a second scale at the right.
 * file: a name put before the title in saved pictures. key: show the chart's own legend. fill: 'line' shades to zero, 'sign' draws green above zero and red below.
 */
export function lineChart(options) {
  const {xLabel, yLabel, reverseX = false, yDomain, bands = [], zeroLine, fill} = options;
  const height = options.height || 210, clip = `clip${++count}`;
  let title = options.title;
  const tip = h('div', {class: 'tip', hidden: true});
  const plot = h('div', {class: 'plot', style: `height:${height}px`}, tip);
  const heading = h('h3', {text: title}), keyHost = h('div');
  const reset = h('button', {type: 'button', class: 'quiet small', text: 'Reset zoom', hidden: true, onclick: () => setZoom(null)});
  const camera = h('button', {type: 'button', class: 'camera', title: 'Download plot as a PNG', onclick: () => save('png')}, icon('camera'));
  const vector = h('button', {type: 'button', class: 'camera vector', title: 'Download plot as an SVG', onclick: () => save('svg')}, 'SVG');
  const root = h('figure', {class: 'chart'},
    h('figcaption', null, options.icon && icon(options.icon), h('div', {class: 'grow'}, heading, yLabel && h('p', {text: yLabel})), h('div', {class: 'row'}, reset, camera, vector)), keyHost, plot,
    options.caption && h('p', {class: 'caption'}, h('strong', {text: 'What this shows: '}), options.caption));
  root.rename = next => {
    title = next; heading.textContent = next;
    camera.setAttribute('aria-label', `Download plot as a PNG: ${next}`);
    vector.setAttribute('aria-label', `Download plot as an SVG: ${next}`);
  };
  root.rename(title);

  let series = [], focusId = null, svg = null, geometry = null, cursor = null, zoom = null, dragFrom = null;
  const setZoom = next => { zoom = next; reset.hidden = !next; clear(); draw(); };

  function draw() {
    const width = Math.round(plot.clientWidth);
    if (!width) return;
    svg?.remove();
    const filled = series.filter(line => line.x.length);
    if (!filled.length) { svg = null; return; }
    const twin = filled.some(l => l.axis === 'right') && filled.some(l => l.axis !== 'right');
    const m = {l: 46, r: twin ? 46 : 12, b: 36};
    const extentX = zoom || options.xDomain || [Math.min(...filled.map(l => l.x[0])), Math.max(...filled.map(l => l.x[l.x.length - 1]))];
    const w = width - m.l - m.r;
    const X = v => { const f = (v - extentX[0]) / (extentX[1] - extentX[0] || 1); return m.l + (reverseX ? 1 - f : f) * w; };

    // Band names take the lowest row that is free, so close bands never overlap; the plot starts below the rows in use.
    const edges = [], named = [];
    for (const band of bands.filter(q => Math.min(q.from, q.to) >= extentX[0] && Math.max(q.from, q.to) <= extentX[1]).sort((a, b) => X((a.from + a.to) / 2) - X((b.from + b.to) / 2))) {
      const x1 = Math.min(X(band.from), X(band.to)), x2 = Math.max(X(band.from), X(band.to)), mid = (x1 + x2) / 2, half = band.name.length * 2.9;
      let row = edges.findIndex(edge => mid - half > edge + 8);
      if (row < 0) row = Math.min(edges.length, 3);
      edges[row] = mid + half;
      named.push({name: band.name, x1, x2, mid, half, row});
    }
    m.t = named.length ? 10 + edges.length * 14 : 10;
    const t = height - m.t - m.b;

    let [lo, hi] = yDomain || [Infinity, -Infinity];
    if (!yDomain) {
      for (const line of filled) {
        if (twin && line.axis === 'right') continue;
        line.y.forEach((v, i) => { if (line.x[i] < extentX[0] || line.x[i] > extentX[1]) return; if (v < lo) lo = v; if (v > hi) hi = v; });
      }
      if (fill) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
      if (lo > 0 && lo < hi * 0.6) lo = 0;
      if (hi - lo < 1e-9) { hi += 0.5; lo = Math.max(0, lo - 0.5); }
      hi += (hi - lo) * 0.06;
      if (lo < 0) lo -= (hi - lo) * 0.04;
    }
    const Y = v => m.t + (1 - (v - lo) / (hi - lo)) * t;
    const yTicks = ticks(lo, hi, t < 160 ? 4 : 5);

    // The right-hand scale moves one round step for each step on the left, so both read off the same grid lines.
    let Y2 = Y, rightTicks = [];
    if (twin) {
      const base = lo <= 0 && hi >= 0 ? 0 : yTicks[0], step = yTicks.length > 1 ? yTicks[1] - yTicks[0] : hi - lo;
      let top = 0;
      for (const line of filled) if (line.axis === 'right') line.y.forEach((v, i) => { if (line.x[i] >= extentX[0] && line.x[i] <= extentX[1] && v > top) top = v; });
      const need = (top > 0 ? top : 1) * step / (hi - base), power = 10 ** Math.floor(Math.log10(need));
      const unit = [1, 2, 2.5, 5, 10].map(k => k * power).find(k => k >= need * (1 - 1e-9));
      Y2 = v => Y(base + v * step / unit);
      rightTicks = yTicks.filter(v => v >= base - 1e-9).map(v => [v, Number(((v - base) / step * unit).toPrecision(12))]);
    }
    const scale = line => twin && line.axis === 'right' ? Y2 : Y;
    geometry = {width, m, w, t, X, scale, extentX};

    svg = s('svg', {viewBox: `0 0 ${width} ${height}`, width, height, tabindex: 0, role: 'img',
      'font-family': 'Archivo, system-ui, sans-serif', 'font-size': 11,
      'aria-label': `${title}. ${series.length} lines. Use the left and right arrow keys to read values.`});

    svg.append(s('clipPath', {id: clip}, s('rect', {x: m.l, y: m.t - 2, width: w, height: t + 4})));
    // Optional shaded spans, such as nights on a day-and-night chart.
    for (const [from, to] of options.shade?.(extentX) || [])
      svg.append(s('rect', {x: Math.min(X(from), X(to)), y: m.t, width: Math.abs(X(to) - X(from)), height: t, fill: SHADE}));
    for (const band of named) {
      svg.append(s('rect', {x: band.x1, y: m.t, width: Math.max(2, band.x2 - band.x1), height: t, fill: SHADE}));
      const base = m.t - 6 - band.row * 14;
      svg.append(s('line', {x1: band.mid, x2: band.mid, y1: base + 3, y2: m.t, stroke: AXIS}));
    }
    // Names go above every leader line, so a line never crosses one.
    for (const band of named)
      svg.append(s('text', {x: Math.min(width - band.half - 2, Math.max(band.half + 2, band.mid)), y: m.t - 6 - band.row * 14, fill: MUTED, stroke: '#fff', 'stroke-width': 4, 'paint-order': 'stroke', 'text-anchor': 'middle', text: band.name}));

    for (const v of yTicks) {
      svg.append(s('line', {x1: m.l, x2: m.l + w, y1: Y(v), y2: Y(v), stroke: GRID}));
      svg.append(s('text', {x: m.l - 7, y: Y(v) + 3.5, fill: MUTED, 'text-anchor': 'end', text: sig(v)}));
    }
    for (const [v, value] of rightTicks) svg.append(s('text', {x: m.l + w + 7, y: Y(v) + 3.5, fill: MUTED, text: sig(value)}));
    const xt = (!zoom && options.xTicks?.(extentX, w)) || ticks(extentX[0], extentX[1], Math.max(3, Math.min(9, Math.floor(w / 70))));
    for (const v of xt) {
      // Centred under its position, nudged only if it would run past the edge.
      const text = options.xFormat ? options.xFormat(v) : sig(v, 4);
      svg.append(s('text', {x: Math.min(X(v), width - text.length * 3.2), y: m.t + t + 16, fill: MUTED, 'text-anchor': 'middle', text}));
    }
    svg.append(s('line', {x1: m.l, x2: m.l + w, y1: m.t + t, y2: m.t + t, stroke: AXIS}));
    if (zeroLine && lo < 0 && hi > 0) svg.append(s('line', {x1: m.l, x2: m.l + w, y1: Y(0), y2: Y(0), stroke: AXIS}));
    svg.append(s('text', {x: m.l + w, y: height - 4, fill: MUTED, 'text-anchor': 'end', text: xLabel}));

    const lines = s('g', {'clip-path': `url(#${clip})`, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round'});
    // Dots sit outside the clip, so one at the very end of the axis is drawn whole.
    const dots = s('g');
    const rank = line => (line.reference ? 1 : 0) + (line.front ? 2 : 0);
    for (const line of [...series].sort((a, b) => rank(a) - rank(b))) {
      const Yl = scale(line);
      if (line.marker) {
        line.x.forEach((x, i) => { if (x >= extentX[0] && x <= extentX[1]) dots.append(s('circle', {cx: X(x), cy: Yl(line.y[i]), r: 4.5, fill: line.color, stroke: '#fff', 'stroke-width': 1.5, 'data-id': line.id})); });
        continue;
      }
      let d = '';
      for (let i = 0; i < line.x.length; i++) d += (i ? 'L' : 'M') + X(line.x[i]).toFixed(1) + ' ' + Yl(line.y[i]).toFixed(1);
      if (fill) {
        const area = pick => `M${X(line.x[0]).toFixed(1)} ${Y(0).toFixed(1)}` + line.x.map((x, i) => `L${X(x).toFixed(1)} ${Y(pick(line.y[i])).toFixed(1)}`).join('') + `L${X(line.x[line.x.length - 1]).toFixed(1)} ${Y(0).toFixed(1)}Z`;
        if (fill === 'sign') {
          lines.append(s('path', {d: area(v => Math.max(v, 0)), fill: UP}), s('path', {d: area(v => Math.min(v, 0)), fill: DOWN}));
          continue;
        }
        lines.append(s('path', {d: area(v => v), fill: line.color, 'fill-opacity': 0.2}));
      }
      lines.append(s('path', {d, stroke: line.color, 'stroke-width': line.front ? 3 : 2, 'data-id': line.id,
        'stroke-dasharray': line.dash ? '6 4' : null}));
    }
    svg.append(lines, dots);
    cursor = s('g', {'pointer-events': 'none'});
    svg.append(cursor);
    const at = event => { const box = svg.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; };
    svg.addEventListener('pointermove', event => {
      const [px, py] = at(event);
      if (dragFrom === null) return read(px, py);
      tip.hidden = true;
      const end = Math.min(m.l + w, Math.max(m.l, px));
      cursor.replaceChildren(s('rect', {x: Math.min(dragFrom, end), y: m.t, width: Math.abs(end - dragFrom), height: t, fill: '#1c5fc9', opacity: 0.14}));
    });
    svg.addEventListener('pointerdown', event => {
      const [px] = at(event);
      if (event.pointerType !== 'mouse' || event.button || px < m.l || px > m.l + w) return;
      dragFrom = px; svg.setPointerCapture(event.pointerId);
    });
    svg.addEventListener('pointerup', event => {
      if (dragFrom === null) return;
      const value = px => { const f = (Math.min(m.l + w, Math.max(m.l, px)) - m.l) / w; return extentX[0] + (reverseX ? 1 - f : f) * (extentX[1] - extentX[0]); };
      const from = dragFrom, [to] = at(event);
      dragFrom = null;
      if (Math.abs(to - from) > 8) setZoom([value(from), value(to)].sort((a, b) => a - b)); else clear();
    });
    svg.addEventListener('dblclick', () => setZoom(null));
    svg.addEventListener('pointerleave', () => { if (dragFrom === null) clear(); });
    svg.addEventListener('blur', clear);
    svg.addEventListener('keydown', event => {
      const step = {ArrowLeft: -1, ArrowRight: 1}[event.key];
      if (!step) return;
      event.preventDefault();
      position = Math.min(m.l + w, Math.max(m.l, (position ?? m.l + w / 2) + step * w / (event.shiftKey ? 12 : 60)));
      read(position);
    });
    plot.prepend(svg);
    paintFocus();
  }

  let position = null;
  function read(px, py) {
    const {m, w, t, X, scale, extentX, width} = geometry;
    if (px < m.l - 4 || px > m.l + w + 4 || !series.length) return clear();
    position = px;
    let f = (px - m.l) / w;
    if (reverseX) f = 1 - f;
    const at = extentX[0] + f * (extentX[1] - extentX[0]);
    const rows = [];
    for (const line of series) {
      if (!line.x.length) continue;
      let a = 0, b = line.x.length - 1;
      while (b - a > 1) { const mid = (a + b) >> 1; if (line.x[mid] <= at) a = mid; else b = mid; }
      const i = Math.abs(at - line.x[a]) < Math.abs(line.x[b] - at) ? a : b;
      // A dot is read only when the pointer is on it; a line wherever it has values.
      if (line.marker ? Math.abs(X(line.x[i]) - px) > 10
        : at > line.x[line.x.length - 1] + 1e-6 || at < line.x[0] - 1e-6 - (extentX[1] - extentX[0]) / 60) continue;
      rows.push({line, x: line.x[i], y: line.y[i]});
    }
    if (!rows.length) return clear();
    const x = X(rows[0].x);
    cursor.replaceChildren(s('line', {x1: x, x2: x, y1: m.t, y2: m.t + t, stroke: MUTED}));
    let shown = focusId ? rows.filter(r => r.line.id === focusId || r.line.reference) : rows;
    // With many lines only the one under the pointer is named.
    if (shown.length > 16) shown = [shown.reduce((a, b) => Math.abs(scale(b.line)(b.y) - (py ?? 0)) < Math.abs(scale(a.line)(a.y) - (py ?? 0)) ? b : a)];
    for (const r of shown) cursor.append(s('circle', {cx: X(r.x), cy: scale(r.line)(r.y), r: 4, fill: r.line.color, stroke: '#fff', 'stroke-width': 2}));
    const listed = (rows.length > 16 ? shown : rows).sort((p, q) => q.y - p.y);
    const xText = options.xTip ? options.xTip(rows[0].x) : `${sig(rows[0].x, 4)} ${options.xUnit || ''}`;
    tip.replaceChildren(h('strong', {text: xText}), ...listed.map(r =>
      h('div', {class: 'tip-row' + (focusId && r.line.id !== focusId && !r.line.reference ? ' faint' : '')},
        h('i', {style: `background:${r.line.color}`}), h('span', {text: r.line.name}), h('b', {text: sig(r.y)}))));
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = Math.max(0, x + 14 + tw > width ? x - tw - 14 : x + 14) + 'px';
    tip.style.top = m.t + 'px';
  }
  function clear() { tip.hidden = true; cursor?.replaceChildren(); }

  function paintFocus() {
    if (fill) return;
    svg?.querySelectorAll('[data-id]').forEach(node => {
      const line = series.find(l => l.id === node.dataset.id);
      const on = !focusId || node.dataset.id === focusId;
      node.setAttribute('opacity', on || line?.reference ? 1 : 0.16);
      if (node.tagName === 'path') node.setAttribute('stroke-width', (focusId && on) || line?.front ? 3 : 2);
      if (focusId && on) node.parentNode.append(node);
    });
  }

  // The chart as a picture on its own: title, plot and, for more than one line, a legend underneath.
  function picture() {
    const legend = series.length > 1 ? series : [];
    const perRow = Math.max(1, Math.floor(geometry.width / 160)), rows = Math.ceil(legend.length / perRow);
    const total = height + 34 + rows * 18 + 10;
    const inner = svg.cloneNode(true);
    inner.lastChild.remove(); // the cursor
    return [total, s('svg', {xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${geometry.width} ${total}`, width: geometry.width, height: total,
      'font-family': 'Archivo, Helvetica, Arial, sans-serif', 'font-size': 11},
      s('rect', {width: '100%', height: '100%', fill: '#fff'}),
      s('text', {x: 10, y: 20, 'font-size': 14, 'font-weight': 600, fill: INK, text: `${options.file ? options.file + ': ' : ''}${title}${yLabel ? ` (${yLabel})` : ''}`}),
      s('g', {transform: 'translate(0 30)'}, ...inner.childNodes),
      ...legend.map((line, i) => s('g', {transform: `translate(${10 + (i % perRow) * 160} ${height + 46 + Math.floor(i / perRow) * 18})`},
        line.marker ? s('circle', {cx: 9, cy: -4, r: 4, fill: line.color})
          : s('line', {x1: 0, x2: 18, y1: -4, y2: -4, stroke: line.color, 'stroke-width': 2, 'stroke-dasharray': line.dash ? '6 4' : null}),
        s('text', {x: 24, fill: INK, text: line.name}))))];
  }

  function save(kind) {
    if (!svg) return;
    const [total, out] = picture(), name = [options.file, title].filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const text = new XMLSerializer().serializeToString(out);
    if (kind === 'svg') return download(name + '.svg', text, 'image/svg+xml');
    const image = new Image();
    image.onload = () => {
      const canvas = h('canvas', {width: geometry.width * 2, height: total * 2}), pen = canvas.getContext('2d');
      pen.scale(2, 2); pen.drawImage(image, 0, 0);
      canvas.toBlob(blob => download(name + '.png', blob, 'image/png'));
    };
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
  }

  let lastWidth = 0;
  new ResizeObserver(() => {
    const width = Math.round(plot.clientWidth);
    if (width && width !== lastWidth) { lastWidth = width; draw(); }
  }).observe(plot);

  root.update = (next, focus = null) => {
    series = next; focusId = focus; clear(); drawKey(); draw();
  };
  function drawKey() {
    if (options.key && series.length > 1) keyHost.replaceChildren(legend(series, focusId, id => root.focus(id ?? focusId, true), id => { focusId = focusId === id ? null : id; drawKey(); paintFocus(); }));
    else keyHost.replaceChildren();
  }
  root.focus = (id, passing) => { const kept = focusId; focusId = id; paintFocus(); if (passing) focusId = kept; };
  return root;
}

// Legend for a set of charts. Hover previews one line in all of them; click keeps it.
export function legend(series, focusId, onhover, onpick) {
  return h('div', {class: 'legend'}, series.map(line => h('button', {
    type: 'button', 'aria-pressed': String(focusId === line.id), disabled: line.reference,
    title: line.reference ? null : 'Click to keep this line highlighted',
    onmouseenter: () => !line.reference && onhover(line.id), onmouseleave: () => onhover(null),
    onclick: () => onpick(line.id),
  }, swatch(line), line.name)));
}
