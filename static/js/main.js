// Loads the model's settings, builds the two pages, and switches between them by URL hash.
import {h, api} from './util.js';
import {labView} from './lab.js';
import {growthView} from './growth.js';
import {scenariosView} from './compare.js';
import {measuredView, sourcesView} from './pages.js';

const host = document.getElementById('view');
const views = {};

function show() {
  const name = views[location.hash.slice(1)] ? location.hash.slice(1) : 'experiment';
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
  Object.assign(views, {experiment: labView(experiment), scenarios: scenariosView(experiment), growth: growthView(model), measured: measuredView(), sources: sourcesView(experiment)});
  host.replaceChildren(...Object.values(views));
  addEventListener('hashchange', show);
  show();
}
start();
