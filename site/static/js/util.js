// Shared helpers: DOM, number formatting, API calls, inputs, folding sections, downloads.
import {icon} from './icons.js';
import {createApi} from './api.js';

export const MINUS = '\u2212';
export const CONTROL = 'Control (no UV)';

export function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  setAttrs(node, attrs);
  append(node, children);
  return node;
}

export function s(tag, attrs, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  setAttrs(node, attrs);
  append(node, children);
  return node;
}

function setAttrs(node, attrs) {
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'text') node.textContent = value;
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
}

function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child);
  }
}

// ─── Numbers ───

export function num(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return '\u2014';
  const text = Math.abs(value).toLocaleString('en-US', {maximumFractionDigits: digits});
  return (value < 0 && Number(text.replace(/,/g, '')) !== 0 ? MINUS : '') + text;
}

// Significant digits, for quantities that span many orders of magnitude.
export function sig(value, digits = 3) {
  if (value == null || !Number.isFinite(value)) return '\u2014';
  if (value === 0) return '0';
  const size = Math.abs(value);
  if (size < 0.0001) {
    const [m, e] = size.toExponential(digits - 1).split('e');
    const sup = String(Number(e)).replace('-', '\u207b').replace(/\d/g, d => '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'[d]);
    return (value < 0 ? MINUS : '') + Number(m) + '\u00d710' + sup;
  }
  const text = size >= 100 ? size.toLocaleString('en-US', {maximumFractionDigits: 0})
    : String(Number(size.toPrecision(digits)));
  return (value < 0 ? MINUS : '') + text;
}

// ─── The model's answers ───
// The pages ask by the path a server once answered at. api.js answers here, in the browser, from static/params.json.

const loadText = async path => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path} (status ${response.status}). Try again.`);
  return response.text();
};
let ready;
export async function api(path, body, signal) {
  ready ??= loadText('static/params.json').then(text => createApi({params: JSON.parse(text), loadText}));
  let answers;
  try { answers = await ready; }
  catch (error) { ready = undefined; throw error; }   // the next call tries again
  return answers.call(path, body, signal);
}

// Runs only the newest call: older ones are cancelled so a slow answer never overwrites a newer one.
export function latest(fn, delay = 0) {
  let timer, controller;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      controller?.abort();
      controller = new AbortController();
      try { await fn(controller.signal, ...args); }
      catch (error) { if (error.name !== 'AbortError') throw error; }
    }, delay);
  };
}

// ─── Saved state (per browser) ───

export function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem('uvb.' + key)) ?? fallback; }
  catch { return fallback; }
}

export function save(key, value) {
  try { localStorage.setItem('uvb.' + key, JSON.stringify(value)); } catch { /* private mode */ }
}

// ─── Inputs ───

// A number box that reports only valid values and says what is allowed when it is not.
export function numberField({label, value, min, max, step = 'any', unit, oninput, cls = '', hideLabel, stepper}) {
  const input = h('input', {
    type: 'number', inputmode: 'decimal', min, max, step: 'any', value: String(value),
    'aria-label': unit ? `${label}, ${unit}` : label,
  });
  const note = h('span', {class: 'field-note', role: 'alert'});
  const check = () => {
    const v = input.value.trim() === '' ? NaN : Number(input.value);
    const ok = Number.isFinite(v) && v >= min && v <= max;
    input.setAttribute('aria-invalid', String(!ok));
    note.textContent = ok ? '' : `Enter ${sig(min)} to ${num(max)}`;
    return ok ? v : null;
  };
  input.addEventListener('input', () => { const v = check(); if (v !== null) oninput(v); });
  // Arrow keys follow the field's own step; the browser's default of 1 is too coarse for most.
  input.addEventListener('keydown', event => {
    const direction = {ArrowUp: 1, ArrowDown: -1}[event.key];
    if (!direction || step === 'any') return;
    event.preventDefault();
    bump(direction * (event.shiftKey ? 10 : 1));
  });
  const bump = times => {
    const next = Math.min(max, Math.max(min, (Number(input.value) || 0) + times * step));
    input.value = String(Number(next.toPrecision(10)));
    input.dispatchEvent(new Event('input'));
  };
  const side = (text, mark, times) => h('button', {type: 'button', class: 'step', 'aria-label': `${text} ${label}`, onclick: event => { event.preventDefault(); bump(times); }}, mark);
  const field = h('label', {class: 'field ' + cls},
    hideLabel ? null : h('span', {class: 'field-label', text: label}),
    h('span', {class: 'field-box'}, stepper && side('Decrease', stepper[0], -1), input, unit && h('span', {class: 'unit', text: unit}), stepper && side('Increase', stepper[1], 1)), note);
  field.set = v => { input.value = String(v); check(); };
  field.input = input;
  return field;
}

// A settings section that folds away under its heading, from the chevron at its right. onfold(folded) hears each change.
let folds = 0;
export function folding({mark, title, folded = false, onfold}, ...children) {
  const body = h('div', {class: 'fold-body', id: `fold-${++folds}`}, children);
  const toggle = h('button', {type: 'button', class: 'fold-toggle', 'aria-controls': body.id, onclick: () => { set(!folded); onfold?.(folded); }}, icon('chevron-up'));
  const section = h('section', {class: 'fold'}, h('h2', null, icon(mark), title, toggle), body);
  function set(next) {
    folded = next;
    section.classList.toggle('folded', folded);
    body.hidden = folded;
    toggle.setAttribute('aria-expanded', String(!folded));
    toggle.setAttribute('aria-label', (folded ? 'Show ' : 'Hide ') + title);
  }
  set(folded);
  return section;
}

export function segmented(label, options, value, onchange, cls = 'segmented') {
  const group = h('div', {class: cls, role: 'group', 'aria-label': label});
  const buttons = options.map(([key, text]) => h('button', {
    type: 'button', 'aria-pressed': String(key === value),
    onclick: () => { group.set(key); onchange(key); },
  }, text));
  group.append(...buttons);
  group.set = key => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === key)));
  return group;
}

// ─── Messages and downloads ───

let toastTimer;
export function toast(message, isError = false) {
  const box = document.getElementById('toast');
  box.textContent = message;
  box.className = 'toast show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.className = 'toast'; }, isError ? 8000 : 3500);
}

// File names say what is in the file and when it was made: uvb_summary_0.9Wm2_960min_2026-12-23.csv
export function fileName(parts, extension) {
  const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return [...parts, day].join('_').replace(/[^\w.\-]+/g, '-') + '.' + extension;
}

export function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = h('a', {href: url, download: filename});
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function csv(filename, rows) {
  const cell = v => {
    const text = v == null ? '' : String(v);
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  download(filename, '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\n'), 'text/csv;charset=utf-8');
}
