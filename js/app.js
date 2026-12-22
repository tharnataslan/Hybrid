/* Inicialização, navegação e onboarding. */
import { load, subscribe, setErrorHandler, isConfigured, initPlan, findLegacyLocal, importLegacy } from './store.js';
import { defaultPlan } from './model.js';
import { today, esc, parseNum } from './util.js';
import { icon, $, toast, closeSheet, field, installTimeMask } from './ui.js';
import { nav, bindActions, on } from './nav.js';
import { installTooltips } from './charts.js';
import { initSync, onSyncChange } from './sync.js';
import * as dashboard from './views/dashboard.js';
import * as plan from './views/plan.js';
import * as runs from './views/runs.js';
import * as strength from './views/strength.js';
import * as food from './views/food.js';
import * as profile from './views/profile.js';
import * as settings from './views/settings.js';
import { openImport } from './views/plan.js';

/* Seis destinos aprovados; Ajustes fica na engrenagem do Perfil */
const ROUTES = {
  dash: { label: 'Hoje', icon: 'home', view: dashboard },
  plano: { label: 'Planejar', icon: 'plan', view: plan },
  musculacao: { label: 'Musculação', icon: 'dumb', area: 'strength', view: strength },
  corridas: { label: 'Corrida', icon: 'run', area: 'run', view: runs },
  alimentacao: { label: 'Alimentação', icon: 'meal', area: 'meal', view: food },
  perfil: { label: 'Perfil', icon: 'user', view: profile },
  ajustes: { label: 'Ajustes', icon: 'gear', view: settings, hidden: true },
};
const main = () => $('#main');
let lastDay = today();

function renderNav() {
  const cur = nav.route === 'ajustes' ? 'perfil' : nav.route;
  $('#nav').innerHTML = `<div class="brand"><span class="brand-i">${icon('chart', 16, 2.2)}</span><span>Hybrid</span></div>`
    + Object.entries(ROUTES).filter(([, r]) => !r.hidden).map(([k, r]) => `<a href="#${k}" class="${cur === k ? 'on' : ''}" ${cur === k ? 'aria-current="page"' : ''}${r.area ? ` data-area="${r.area}"` : ''}>${icon(r.icon, 22)}<span>${r.label}</span></a>`).join('');
}

function render(animate = false) {
  // Ajustes abre mesmo sem rotina: é por ali que se entra na conta ou se restaura um backup.
  if (!isConfigured() && nav.route !== 'ajustes') return renderOnboarding();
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

/* ---------- Primeira abertura: importar ou montar, em uma sequência única ---------- */
function renderOnboarding() {
  $('#nav').innerHTML = '';
  if (onboardManual) return renderManual();
  main().innerHTML = `<div class="page onboard enter">
    <div class="ob-hero"><span class="brand-i lg">${icon('chart', 22, 2.2)}</span><h1>Planeje uma vez.<br>Execute todos os dias.</h1>
    <p class="sub">Importe o planejamento do Claude ou monte sua rotina. Depois, é só marcar.</p></div>
    <div class="card ob-choice">
      <button class="btn primary block lg" data-act="obimport">${icon('upload', 18)} Importar planejamento</button>
      <button class="btn ghost block" data-act="obmanual">Montar manualmente</button>
      <a class="btn ghost block" href="#ajustes">Já uso o Hybrid: recuperar dados</a>
    </div></div>`;
}
let onboardManual = false;
function renderManual() {
  const p = defaultPlan();
  main().innerHTML = `<div class="page onboard enter">
    <div class="ob-hero"><h1>Sua rotina base</h1><p class="sub">Ajuste refeições e meta de água. Treinos, corridas e alimentos você monta nas próprias abas.</p></div>
    <form id="ob" class="card" novalidate>
      <h2>Refeições</h2>
      <div class="ob-meals">${p.meals.map((m, i) => `<div class="ob-m"><label class="switch-row sm"><input type="checkbox" class="switch" name="on${i}" checked></label><input name="n${i}" value="${esc(m.name)}" aria-label="Nome" maxlength="60"><input name="t${i}" type="time" value="${m.time}" aria-label="Horário"></div>`).join('')}</div>
      ${field('Meta de água (litros por dia)', '<input name="water" inputmode="decimal" value="3,5">')}
      <p class="form-err" id="ob-err"></p>
      <button class="btn primary block lg" type="submit">Começar</button>
      <button class="btn ghost block" type="button" data-act="obback">Voltar</button>
    </form></div>`;
  $('#ob').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const w = parseNum(f.water.value);
    if (w == null || Number.isNaN(w) || w < 0 || w > 15) return ($('#ob-err').textContent = 'Informe uma meta de água entre 0 e 15 litros.');
    p.meals.forEach((m, i) => { m.name = f['n' + i].value.trim() || m.name; m.time = f['t' + i].value; m.active = f['on' + i].checked; });
    p.waterGoal = w;
    await initPlan(p);
    const legacy = findLegacyLocal();
    if (legacy) await importLegacy(legacy);
    onboardManual = false;
    location.hash = 'dash';
    route();
    toast('Rotina criada. Monte treinos e corridas nas abas Musculação e Corrida.');
  };
}
on({
  obmanual: () => { onboardManual = true; render(); },
  obback: () => { onboardManual = false; render(); },
  obimport: () => openImport({
    beforeApply: async () => { if (!isConfigured()) { const p = defaultPlan(); p.meals = []; p.waterGoal = 0; await initPlan(p); } },
    onDone: async () => {
      const legacy = findLegacyLocal();
      if (legacy) await importLegacy(legacy);
      location.hash = 'dash'; route();
    },
  }),
});

/* ---------- boot ---------- */
async function boot() {
  try {
    const mode = await load();
    if (mode === 'memory') toast('Armazenamento indisponível neste navegador — os dados não serão mantidos.', { kind: 'err' });
  } catch (e) {
    main().innerHTML = `<div class="page"><div class="card"><h2>Não foi possível abrir seus dados</h2><p class="muted">${esc(e.message || e)}</p><button class="btn primary" onclick="location.reload()">Tentar novamente</button></div></div>`;
    return;
  }
  setErrorHandler(m => toast(m, { kind: 'err' }));
  subscribe(() => render());
  addEventListener('pd:render', () => render());
  onSyncChange(() => { if (nav.route === 'ajustes') render(); });
  addEventListener('hashchange', route);
  bindActions(document.body);
  installTooltips(document.body);
  installTimeMask(document.body);
  // Virada do dia: ao voltar ao app ou a cada minuto, atualiza a data corrente
  const checkDay = () => { const t = today(); if (t !== lastDay) { lastDay = t; dashboard.view.date = null; render(); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
  setInterval(checkDay, 60000);
  route();
  initSync();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
boot();
