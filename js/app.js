/* Inicialização, navegação e onboarding. */
import { load, subscribe, setErrorHandler, isConfigured, initPlan, findLegacyLocal, importLegacy } from './store.js';
import { defaultPlan } from './model.js';
import { today, esc, parseNum } from './util.js';
import { icon, $, toast, closeSheet, field } from './ui.js';
import { nav, bindActions } from './nav.js';
import { installTooltips } from './charts.js';
import { initSync, onSyncChange } from './sync.js';
import * as dashboard from './views/dashboard.js';
import * as plan from './views/plan.js';
import * as runs from './views/runs.js';
import * as strength from './views/strength.js';
import * as food from './views/food.js';
import * as settings from './views/settings.js';

const ROUTES = {
  dash: { label: 'Hoje', icon: 'home', view: dashboard },
  plano: { label: 'Planejar', icon: 'plan', view: plan },
  corridas: { label: 'Corridas', icon: 'run', view: runs },
  musculacao: { label: 'Musculação', icon: 'dumb', view: strength },
  alimentacao: { label: 'Alimentação', icon: 'meal', view: food },
  ajustes: { label: 'Ajustes', icon: 'gear', view: settings, hidden: true },
};
const main = () => $('#main');
let lastDay = today();

function renderNav() {
  $('#nav').innerHTML = `<div class="brand"><span class="brand-i">${icon('chart', 16, 2.2)}</span><span>Performance</span></div>`
    + Object.entries(ROUTES).filter(([, r]) => !r.hidden).map(([k, r]) => `<a href="#${k}" class="${nav.route === k ? 'on' : ''}" ${nav.route === k ? 'aria-current="page"' : ''}>${icon(r.icon, 22)}<span>${r.label}</span></a>`).join('')
    + `<a href="#ajustes" class="side-only ${nav.route === 'ajustes' ? 'on' : ''}">${icon('gear', 22)}<span>Ajustes</span></a>`;
}

function render(animate = false) {
  if (!isConfigured()) return renderOnboarding();
  const r = ROUTES[nav.route] || ROUTES.dash;
  const el = main();
  el.innerHTML = `<div class="page${animate ? ' enter' : ''}">${r.view.render()}</div>`;
  renderNav();
}
nav.render = render;

function route() {
  const h = location.hash.replace('#', '') || 'dash';
  const changed = h !== nav.route;
  nav.route = ROUTES[h] ? h : 'dash';
  closeSheet(true);
  render(changed);
  if (changed) scrollTo({ top: 0 });
}

/* ---------- Onboarding: rotina inicial ---------- */
function renderOnboarding() {
  $('#nav').innerHTML = '';
  const p = defaultPlan();
  main().innerHTML = `<div class="page onboard enter">
    <div class="ob-hero"><span class="brand-i lg">${icon('chart', 22, 2.2)}</span><h1>Planeje uma vez.<br>Execute todos os dias.</h1>
    <p class="sub">Defina sua rotina base. Depois, a cada dia, basta marcar o que você realizou.</p></div>
    <form id="ob" class="card" novalidate>
      <h2>Suas refeições</h2><p class="muted sm">Ajuste nomes, horários e, se quiser, os alimentos. Você pode mudar tudo depois.</p>
      <div class="ob-meals">${p.meals.map((m, i) => `<div class="ob-m"><label class="switch-row sm"><input type="checkbox" class="switch" name="on${i}" checked></label><input name="n${i}" value="${esc(m.name)}" aria-label="Nome" maxlength="60"><input name="t${i}" type="time" value="${m.time}" aria-label="Horário"><textarea name="d${i}" rows="1" placeholder="Alimentos (opcional)" maxlength="600"></textarea></div>`).join('')}</div>
      ${field('Meta de água (litros por dia)', '<input name="water" inputmode="decimal" value="3,5">')}
      <p class="form-err" id="ob-err"></p>
      <button class="btn primary block lg" type="submit">Criar minha rotina</button>
      <p class="muted sm center">Em seguida você adiciona musculação, corridas e hábitos.</p>
    </form></div>`;
  $('#ob').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const w = parseNum(f.water.value);
    if (w == null || Number.isNaN(w) || w < 0 || w > 15) return ($('#ob-err').textContent = 'Informe uma meta de água entre 0 e 15 litros.');
    p.meals.forEach((m, i) => { m.name = f['n' + i].value.trim() || m.name; m.time = f['t' + i].value; m.desc = f['d' + i].value.trim(); m.active = f['on' + i].checked; });
    p.waterGoal = w;
    await initPlan(p);
    const legacy = findLegacyLocal();
    if (legacy) await importLegacy(legacy);
    plan.view.tab = 'treinos';
    location.hash = 'plano';
    route();
    toast('Rotina criada. Agora adicione seus treinos.');
  };
}

/* ---------- boot ---------- */
async function boot() {
  try {
    const mode = await load();
    if (mode === 'memory') toast('Armazenamento indisponível neste navegador — os dados não serão mantidos.', { kind: 'err' });
  } catch (e) {
    main().innerHTML = `<div class="page"><div class="card"><h2>Não foi possível abrir o banco de dados</h2><p class="muted">${esc(e.message || e)}</p><button class="btn primary" onclick="location.reload()">Tentar novamente</button></div></div>`;
    return;
  }
  setErrorHandler(m => toast(m, { kind: 'err' }));
  subscribe(() => render());
  addEventListener('pd:render', () => render());
  onSyncChange(() => { if (nav.route === 'ajustes') render(); });
  addEventListener('hashchange', route);
  bindActions(document.body);
  installTooltips(document.body);
  // Virada do dia: ao voltar ao app ou a cada minuto, atualiza a data corrente
  const checkDay = () => { const t = today(); if (t !== lastDay) { lastDay = t; dashboard.view.date = null; food.view.date = null; render(); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
  setInterval(checkDay, 60000);
  route();
  initSync();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
boot();
