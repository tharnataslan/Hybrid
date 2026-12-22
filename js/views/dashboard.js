/* Hoje — execução em um toque: data, progresso, checklist na ordem
   Alimentação → Musculação → Corrida → Hidratação → Hábitos, e uma grade semanal compacta. */
import { state, toggleTraining, setDone, addWater, setWater, applyLatestToToday } from '../store.js';
import { dayView, dayStats, latestPlan, withNewVersion, dayDiffersFromPlanned, plannedFor, findLinked, isRealSet, weekSummary, categoryCell, CATEGORY_LABEL, RUN_TYPES } from '../model.js';
import { esc, today, addDays, weekStart, WD_SHORT, WEEKDAYS, fmtLong, fmtShort, num, liters, range, fmtDuration, fmtPace, paceOf, weekday } from '../util.js';
import { icon, toast, KIND_ICON } from '../ui.js';
import { on, go } from '../nav.js';
import { shortFood } from '../catalog.js';
import { openRunLog, openSession, openMealDetail, openWaterAmount, editWaterSettings } from '../forms.js';

export const view = { date: null, pop: null };
const sel = () => view.date || today();
const waterButtons = () => (Array.isArray(state.settings.waterButtons) && state.settings.waterButtons.length ? state.settings.waterButtons : [250, 500]);

/* Itens não concluídos primeiro; os concluídos descem para o fim da própria seção, sem sumir. */
const ordered = (items, v) => [...items.filter(i => !v.done[i.id]), ...items.filter(i => v.done[i.id])];

function metaOf(v, it) {
  const done = !!v.done[it.id];
  if (it.kind === 'meal') {
    const foods = [...new Set((it.foods || []).map(f => shortFood(f.name)).filter(Boolean))];
    const note = v.notes && v.notes[it.id];
    return [foods.length ? foods.slice(0, 3).join(', ') + (foods.length > 3 ? ` +${foods.length - 3}` : '') : it.desc, note ? '“' + note + '”' : ''].filter(Boolean).map(esc).join(' · ');
  }
  if (it.kind === 'strength') {
    const rec = done && findLinked(state.strength, v.date, it.id);
    const real = rec && Array.isArray(rec.log) ? rec.log.reduce((n, e) => n + e.sets.filter(isRealSet).length, 0) : 0;
    const n = (it.exercises || []).length;
    return [n ? `${n} exercício${n > 1 ? 's' : ''}` : '', (it.groups || []).join(', '), real ? `${real} séries registradas` : (done ? 'concluído conforme planejado' : '')].filter(Boolean).map(esc).join(' · ');
  }
  if (it.kind === 'run') {
    const rec = done && findLinked(state.runs, v.date, it.id);
    if (rec && rec.km > 0) return esc(`${num(rec.km, 2)} km${rec.sec ? ' em ' + fmtDuration(rec.sec) : ''}${paceOf(rec) ? ' · ' + fmtPace(paceOf(rec)) + '/km' : ''}`);
    return [it.type && it.title !== RUN_TYPES[it.type] ? RUN_TYPES[it.type] : '', it.km ? num(it.km, 2) + ' km' : '', it.pace ? 'alvo ' + fmtPace(it.pace) + '/km' : '', done ? 'concluída conforme planejado' : ''].filter(Boolean).map(esc).join(' · ');
  }
  return esc(it.detail || '');
}

function row(v, it, editable) {
  const done = !!v.done[it.id];
  const meta = metaOf(v, it);
  return `<div class="task${done ? ' done' : ''}${view.pop === it.id ? ' pop' : ''}">
    <button class="check" ${editable ? `data-act="toggle" data-id="${esc(it.id)}"` : 'disabled'} role="checkbox" aria-checked="${done}" aria-label="Concluir ${esc(it.title)}">${icon('check', 16, 2.6)}</button>
    <button class="task-b" data-act="detail" data-id="${esc(it.id)}">
      <span class="task-t">${esc(it.title)}</span>
      ${meta ? `<span class="task-m">${meta}</span>` : ''}
    </button>
    ${it.time ? `<span class="time">${esc(it.time)}</span>` : ''}
  </div>`;
}

function section(kind, items, v, editable, action = '') {
  if (!items.length) return '';
  const d = items.filter(i => v.done[i.id]).length;
  return `<section class="card list sec-${kind}">
    <div class="card-h"><div class="row g8"><span class="kind k-${kind}">${icon(KIND_ICON[kind], 15)}</span><h2>${CATEGORY_LABEL[kind]}</h2></div><div class="row g8">${action}<span class="count${d === items.length ? ' ok' : ''}">${d}/${items.length}</span></div></div>
    ${ordered(items, v).map(i => row(v, i, editable)).join('')}</section>`;
}

function waterSection(v, editable) {
  if (!(v.waterGoal > 0)) return '';
  const p = Math.min(1, (v.water || 0) / v.waterGoal);
  return `<section class="card water">
    <div class="card-h"><div class="row g8"><span class="kind k-water">${icon('water', 15)}</span><h2>Hidratação</h2></div><button class="linkbtn" data-act="watercfg">Meta ${liters(v.waterGoal)} L</button></div>
    <div class="water-line"><b>${liters(v.water)}</b><span class="muted"> / ${liters(v.waterGoal)} L</span><span class="water-st${p >= 1 ? ' ok' : ''}">${p >= 1 ? 'Meta atingida' : `faltam ${liters(v.waterGoal - (v.water || 0))} L`}</span></div>
    <div class="pbar blue"><i style="width:${p * 100}%"></i></div>
    ${editable ? `<div class="water-a">${waterButtons().map(ml => `<button class="btn soft" data-act="water" data-ml="${ml}">+${ml} ml</button>`).join('')}<button class="btn soft" data-act="wateradd" aria-label="Outra quantidade">Outra</button></div>` : ''}
  </section>`;
}

/* Números da semana, no mesmo cartão da grade: treinos, km, cargas e peso. */
function weekNumbers(ws, t) {
  if (ws > t) return '';
  const { training: tr, km, load, weight: w } = weekSummary(state, ws, t);
  const cell = (label, value, hint) => `<div><span>${label}</span><b>${value}</b><small>${hint}</small></div>`;
  const of = (a, b) => `${a}${b ? `<i> de ${b}</i>` : ''}`;
  const diff = w.mean != null && w.prev != null ? Math.round((w.mean - w.prev) * 10) / 10 : null;
  return `<div class="wk">
    ${cell('Treinos', of(tr.done, tr.planned), tr.extra ? `+${tr.extra} extra${tr.extra > 1 ? 's' : ''}` : tr.planned ? 'feitos' : 'nenhum planejado')}
    ${cell('Corrida', of(num(km.done), km.planned ? num(km.planned) : '') + '<i> km</i>', km.missing ? `${km.missing} sem distância` : 'registrados')}
    ${cell('Cargas', load.compared ? of(load.up, load.compared) : '–', load.compared ? 'exercícios evoluíram' : 'sem comparação ainda')}
    ${cell('Peso médio', w.mean != null ? `${num(w.mean)}<i> kg</i>` : '–', diff != null ? (diff ? `${diff > 0 ? '+' : '−'}${num(Math.abs(diff))} kg na semana` : 'igual à semana anterior') : w.mean != null ? 'nesta semana' : 'sem pesagem')}
  </div>`;
}

/* Grade semanal: uma linha por categoria e sete colunas (segunda a domingo). */
function weekGrid(t, s) {
  const ws = weekStart(s), days = range(ws, addDays(ws, 6));
  const cats = ['meal', 'strength', 'run', 'water', 'habit'].filter(c => days.some(d => categoryCell(state, d, c, t).status !== 'none'));
  if (!cats.length) return '';
  const cell = (d, c) => {
    const x = categoryCell(state, d, c, t);
    const label = `${WD_SHORT[weekday(d)]} ${fmtShort(d)} · ${CATEGORY_LABEL[c]}: `;
    if (x.status === 'none') return `<span class="gc none" data-tip="${esc(label)}sem planejamento">–</span>`;
    if (x.status === 'future') return `<span class="gc future" data-tip="${esc(label)}planejado (${c === 'water' ? liters(x.planned) + ' L' : x.planned})"></span>`;
    if (x.status === 'norecord') return `<span class="gc norec" data-tip="${esc(label)}sem registro (antes do início de uso)">·</span>`;
    const lvl = x.ratio >= 1 ? 4 : x.ratio >= .66 ? 3 : x.ratio >= .33 ? 2 : x.ratio > 0 ? 1 : 0;
    const txt = c === 'water' ? `${liters(x.done)} de ${liters(x.planned)} L` : `${x.done} de ${x.planned}`;
    // Hoje ainda em andamento: zero não é "não realizado"
    if (d === t && lvl === 0) return `<span class="gc now" data-tip="${esc(label + txt)} (em andamento)"></span>`;
    return `<span class="gc l${lvl}" data-tip="${esc(label + txt)}">${lvl === 0 ? '0' : ''}</span>`;
  };
  return `<section class="card wgrid">
    <div class="card-h"><h2>Semana</h2><span class="muted sm">${fmtShort(ws)} a ${fmtShort(days[6])}</span></div>
    ${weekNumbers(ws, t)}
    <div class="wg" style="grid-template-columns:auto repeat(7,1fr)">
      <span></span>${days.map(d => `<button class="wg-d${d === t ? ' today' : ''}${d === s ? ' sel' : ''}" data-act="pick" data-d="${d}" aria-label="${WEEKDAYS[weekday(d)]}"><b>${WD_SHORT[weekday(d)].slice(0, 3)}</b><span>${+d.slice(8)}</span></button>`).join('')}
      ${cats.map(c => `<span class="wg-l"><span class="kind k-${c}">${icon(KIND_ICON[c], 13)}</span></span>${days.map(d => cell(d, c)).join('')}`).join('')}
    </div>
    <div class="wg-leg"><span><i class="gc l4"></i>completo</span><span><i class="gc l2"></i>parcial</span><span><i class="gc l0">0</i>não realizado</span><span><i class="gc now"></i>hoje</span><span><i class="gc future"></i>futuro</span><span><i class="gc none">–</i>sem plano</span></div>
  </section>`;
}

export function render() {
  const t = today(), s = sel();
  const v = dayView(state, s);
  const st = dayStats(v);
  const editable = s <= t;
  const isToday = s === t;
  const by = k => v.items.filter(i => i.kind === k);
  const p = st.progress;
  const label = isToday ? 'Hoje' : s === addDays(t, -1) ? 'Ontem' : s === addDays(t, 1) ? 'Amanhã' : s < t ? 'Dia anterior' : 'Planejado';

  const rec = state.days[t];
  const lastV = state.versions[state.versions.length - 1];
  const banner = isToday && rec && !rec.custom && lastV && lastV.from > t && dayDiffersFromPlanned(rec, plannedFor({ ...state, days: {}, versions: withNewVersion(state.versions, t, latestPlan(state)) }, t))
    ? `<div class="notice">${icon('refresh', 16)}<span>Rotina alterada a partir de amanhã.</span><button class="linkbtn" data-act="applytoday">Aplicar hoje também</button></div>` : '';

  const nothing = !v.items.length && !(v.waterGoal > 0);
  return `
  <header class="today-h">
    <div class="today-d"><p class="eyebrow">${label} · ${WEEKDAYS[weekday(s)]}</p><h1>${fmtLong(s)}</h1></div>
    <div class="row g6">
      <button class="icon-btn" data-act="shift" data-n="-1" aria-label="Dia anterior">${icon('left', 18)}</button>
      ${isToday ? '' : `<button class="btn soft sm" data-act="pick" data-d="${t}">Hoje</button>`}
      <button class="icon-btn" data-act="shift" data-n="1" aria-label="Próximo dia">${icon('right', 18)}</button>
    </div>
  </header>
  ${nothing ? '' : `<div class="progress-top" aria-label="Progresso do dia">
    <div class="pt-n"><b>${p == null ? '–' : Math.round(p * 100)}%</b><span>${st.tasksDone} de ${st.total} objetivo${st.total === 1 ? '' : 's'}</span></div>
    <div class="pbar"><i style="width:${(p || 0) * 100}%"></i></div>
  </div>`}
  ${banner}
  ${!editable ? `<div class="notice soft">${icon('calendar', 16)}<span>Dia futuro: marque no próprio dia.</span></div>` : ''}
  ${nothing ? `<section class="card"><div class="empty"><div class="empty-i">${icon('calendar', 22)}</div><b>Nada planejado para ${isToday ? 'hoje' : 'este dia'}</b><button class="btn soft" data-act="goplan">Abrir Planejar</button></div></section>` : ''}
  ${section('meal', by('meal'), v, editable)}
  ${section('strength', by('strength'), v, editable)}
  ${section('run', by('run'), v, editable)}
  ${waterSection(v, editable)}
  ${section('habit', by('habit'), v, editable)}
  ${weekGrid(t, s)}`;
}

const rr = () => dispatchEvent(new Event('pd:render'));
on({
  toggle: async el => {
    const s = sel(), id = el.dataset.id;
    const v = dayView(state, s);
    const it = v.items.find(i => i.id === id);
    if (!it || s > today()) return;
    const turnOn = !v.done[id];
    view.pop = turnOn ? id : null;
    if (navigator.vibrate && turnOn) navigator.vibrate(8);
    const undo = () => (it.kind === 'run' || it.kind === 'strength') ? toggleTraining(s, it, !turnOn) : setDone(s, id, !turnOn);
    if (it.kind === 'run' || it.kind === 'strength') {
      const rec = await toggleTraining(s, it, turnOn);
      if (turnOn) toast(`${it.title} concluído`, { undo, action: { label: 'Detalhar', fn: () => openDetail(s, it) } });
      else toast(rec ? 'Desmarcado · dados mantidos no histórico' : 'Desmarcado', { undo });
    } else {
      await setDone(s, id, turnOn);
      toast(turnOn ? `${it.title} concluído` : 'Desmarcado', { undo });
    }
    setTimeout(() => { view.pop = null; }, 400);
  },
  detail: el => { const s = sel(); const it = dayView(state, s).items.find(i => i.id === el.dataset.id); if (it) openDetail(s, it); },
  water: async el => {
    const s = sel(), ml = +el.dataset.ml, v = dayView(state, s);
    const before = v.water || 0;
    await addWater(s, ml);
    const after = dayView(state, s);
    toast(before < after.waterGoal && after.water >= after.waterGoal ? 'Meta de hidratação atingida' : `+${ml} ml`, { undo: () => setWater(s, before) });
  },
  wateradd: () => openWaterAmount(sel()),
  watercfg: () => editWaterSettings(),
  shift: el => { view.date = addDays(sel(), +el.dataset.n); if (view.date === today()) view.date = null; rerenderTop(); },
  pick: el => { view.date = el.dataset.d === today() ? null : el.dataset.d; rerenderTop(); },
  goplan: () => go('plano'),
  applytoday: async () => { await applyLatestToToday(); toast('Rotina atualizada também para hoje'); },
});
const rerenderTop = () => { rr(); scrollTo({ top: 0 }); };

function openDetail(date, it) {
  const editable = date <= today();
  if (it.kind === 'strength') return openSession(date, it, { editable });
  if (it.kind === 'run') return openRunLog(date, it, { editable });
  if (it.kind === 'meal') return openMealDetail(date, it, { editable });
  if (it.kind === 'habit' && editable) { const v = dayView(state, date); setDone(date, it.id, !v.done[it.id]); }
}
