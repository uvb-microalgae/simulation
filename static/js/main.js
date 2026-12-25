// Loads the model's settings, builds each page when first opened, and switches between them by URL hash.
import {h, api} from './util.js';
import {labView} from './lab.js';
import {growthView} from './growth.js';
import {scenariosView} from './compare.js';
import {measuredView, sourcesView} from './pages.js';

const host = document.getElementById('view');
const views = {}, makers = {};

// A page is built, and fetches its data, the first time it is opened.
function show() {
  const name = makers[location.hash.slice(1)] ? location.hash.slice(1) : 'experiment';
  if (!views[name]) { views[name] = makers[name](); host.append(views[name]); }
  for (const [key, node] of Object.entries(views)) node.hidden = key !== name;
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#' + name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  views[name].onshow?.();
  window.scrollTo(0, 0);
}

async function start() {
  let experiment, model;
  try { [experiment, model] = await Promise.all([api('/api/experiment/meta'), api('/api/meta')]); }
  catch (error) {
    if (error.name === 'AbortError') return;
    host.replaceChildren(h('p', {class: 'error', text: `Network error: ${error.message}`}),
      h('button', {type: 'button', class: 'primary', text: 'Reload', onclick: () => location.reload()}));
    return;
  }
  Object.assign(makers, {experiment: () => labView(experiment), scenarios: () => scenariosView(experiment), growth: () => growthView(model), measured: measuredView, sources: () => sourcesView(experiment, model)});
  host.replaceChildren();
  addEventListener('hashchange', show);
  show();
}
// Where each settings column sticks: just under the header, or, when it is taller than the window, with its bottom at the window's bottom.
const GAP = 16;
function placeSettings() {
  const header = document.querySelector('.top')?.offsetHeight ?? 0;
  for (const aside of document.querySelectorAll('.settings')) {
    if (!aside.offsetHeight) continue;
    aside.style.setProperty('--stick', `${Math.min(header + GAP, innerHeight - aside.offsetHeight - GAP)}px`);
  }
}
const sizes = new ResizeObserver(placeSettings);
new MutationObserver(() => document.querySelectorAll('.settings').forEach(aside => sizes.observe(aside))).observe(host, {childList: true});
addEventListener('resize', placeSettings);

start();
