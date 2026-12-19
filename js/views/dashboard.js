/* Dashboard — execução do dia: checklist, hidratação, hábitos e indicadores. */
import { state, toggleTraining, setDone, addWater, setWater, applyLatestToToday } from '../store.js';
import { dayView, dayStats, rangeStats, runsIn, strengthIn, kmOf, lastWeeks, lastMonths, latestPlan, dayDiffersFromPlan, findLinked, isTracked } from '../model.js';
import { esc, today, addDays, weekStart, fmtShort, fmtMonth, WD_LETTER, WEEKDAYS, fmtLong, num, liters, pct, range, fmtDuration } from '../util.js';
import { icon, card, stat, ring, empty, toast, KIND_ICON } from '../ui.js';
import { columns } from '../charts.js';
import { on } from '../nav.js';
import { openRunForm, openStrengthForm } from '../forms.js';
import { editDay, editWaterGoal } from '../editors.js';

export const view = { date: null, pop: null };
const sel = () => view.date || today();

function taskRow(v, it, editable) {
  const done = !!v.done[it.id];
  const store = it.kind === 'run' ? 'runs' : it.kind === 'strength' ? 'strength' : null;
  const rec = store && findLinked(state[store], v.date, it.id);
  let meta = '';
  if (it.kind === 'meal') meta = esc(it.desc || '');
  if (it.kind === 'strength') meta = [(it.groups || []).join(', '), it.desc].filter(Boolean).map(esc).join(' · ');
  if (it.kind === 'run') meta = [it.km ? num(it.km) + ' km' : '', it.pace ? 'ritmo ' + fmtDuration(it.pace) + '/km' : '', it.notes].filter(Boolean).map(esc).join(' · ');
  if (it.kind === 'habit') meta = esc(it.detail || '');
  let real = '';
  if (done && rec) {
    if (store === 'runs') real = rec.km ? `<span class="real">${icon('check', 12, 2.4)} ${num(rec.km)} km${rec.sec ? ' em ' + fmtDuration(rec.sec) : ''}</span>` : `<button class="linkbtn" data-act="logdata" data-id="${it.id}">Adicionar dados da corrida</button>`;
    else real = rec.exercises || rec.minutes ? `<span class="real">${icon('check', 12, 2.4)} ${rec.minutes ? rec.minutes + ' min' : 'Registrado'}</span>` : `<button class="linkbtn" data-act="logdata" data-id="${it.id}">Adicionar detalhes</button>`;
  }
  return `<div class="task${done ? ' done' : ''}${view.pop === it.id ? ' pop' : ''}">
    <button class="check" ${editable ? `data-act="toggle" data-id="${it.id}"` : 'disabled'} role="checkbox" aria-checked="${done}" aria-label="${esc(it.title)}">${icon('check', 16, 2.6)}</button>
    <div class="task-b" ${editable ? `data-act="toggle" data-id="${it.id}"` : ''}>
      <div class="task-t">${esc(it.title)}</div>
      ${meta ? `<div class="task-m">${meta}</div>` : ''}
    </div>
    ${it.kind === 'meal' && it.time ? `<span class="time">${esc(it.time)}</span>` : `<span class="kind k-${it.kind}" title="${it.kind}">${icon(KIND_ICON[it.kind], 15)}</span>`}
  </div>${real ? `<div class="task-x">${real}</div>` : ''}`;
}

function section(title, ic, items, v, editable, extra = '') {
  if (!items.length) return '';
  const d = items.filter(i => v.done[i.id]).length;
  return `<section class="card list">
    <div class="card-h"><div class="row g8"><span class="kind k-${items[0].kind}">${icon(ic, 15)}</span><h2>${title}</h2></div><span class="count${d === items.length ? ' ok' : ''}">${d}/${items.length}</span></div>
    ${items.map(i => taskRow(v, i, editable)).join('')}${extra}</section>`;
}

function waterCard(v, editable) {
  if (!(v.waterGoal > 0)) return card('Hidratação', `<p class="muted sm">Sem meta de água para este dia.</p><button class="btn soft sm" data-act="watergoal">${icon('water', 14)} Definir meta</button>`);
  const p = Math.min(1, v.water / v.waterGoal);
  return `<section class="card water">
    <div class="card-h"><div class="row g8"><span class="kind k-water">${icon('water', 15)}</span><h2>Hidratação</h2></div><button class="linkbtn" data-act="watergoal">Meta ${liters(v.waterGoal)} L</button></div>
    <div class="water-b">
      <div class="water-ring">${ring(p, 96, 9, 'blue')}<div class="ring-c"><b>${pct(v.water, v.waterGoal)}%</b></div></div>
      <div class="water-i"><div class="big">${liters(v.water)}<small> / ${liters(v.waterGoal)} L</small></div>
      <p class="muted sm">${v.water >= v.waterGoal ? 'Meta atingida' : `Faltam ${liters(v.waterGoal - v.water)} L`}</p></div>
    </div>
    ${editable ? `<div class="water-a">${[250, 500, 750].map(ml => `<button class="btn soft" data-act="water" data-ml="${ml}">+${ml} ml</button>`).join('')}<button class="icon-btn" data-act="water" data-ml="-250" aria-label="Remover 250 ml">${icon('minus', 16)}</button></div>` : ''}
  </section>`;
}

function weekStrip(t, s) {
  const ws = weekStart(s);
  return `<div class="week">${range(ws, addDays(ws, 6)).map(d => {
    const st = isTracked(state, d, t) || d === t ? dayStats(dayView(state, d)) : null;
    const p = st && st.progress != null ? st.progress : null;
    return `<button class="wd${d === s ? ' sel' : ''}${d === t ? ' today' : ''}" data-act="pick" data-d="${d}" aria-label="${WEEKDAYS[new Date(d + 'T12:00').getDay()]}">
      <span class="wd-l">${WD_LETTER[new Date(d + 'T12:00').getDay()]}</span>
      <span class="wd-r">${p == null ? `<span class="wd-n">${+d.slice(8)}</span>` : ring(p, 34, 3.5, p >= 1 ? 'full' : '') + `<span class="wd-n">${+d.slice(8)}</span>`}</span>
    </button>`;
  }).join('')}</div>`;
}

function kpis(t) {
  const ws = weekStart(t), we = addDays(ws, 6);
  const rs = rangeStats(state, ws, t, t);
  const plannedKm = range(ws, we).flatMap(d => dayView(state, d).items.filter(i => i.kind === 'run')).reduce((s, i) => s + (i.km || 0), 0);
  const plannedS = range(ws, we).flatMap(d => dayView(state, d).items.filter(i => i.kind === 'strength')).length;
  const km = kmOf(runsIn(state, ws, we)), ss = strengthIn(state, ws, we).length;
  return `<div class="kpis">
    ${stat('Consistência da semana', rs.consistency == null ? '–' : Math.round(rs.consistency * 100), rs.consistency == null ? '' : '%', `${rs.days} dia${rs.days === 1 ? '' : 's'} registrado${rs.days === 1 ? '' : 's'}`)}
    ${stat('Corrida na semana', num(km), 'km', plannedKm ? `de ${num(plannedKm)} km planejados` : 'nenhuma planejada')}
    ${stat('Musculação', ss, ss === 1 ? 'sessão' : 'sessões', plannedS ? `de ${plannedS} planejada${plannedS > 1 ? 's' : ''}` : 'nenhuma planejada')}
    ${stat('Aderência alimentar', rs.meals.rate == null ? '–' : Math.round(rs.meals.rate * 100), rs.meals.rate == null ? '' : '%', `${rs.meals.done} de ${rs.meals.planned} refeições`)}
  </div>`;
}

function charts(t) {
  const days = range(addDays(t, -13), t);
  const dv = days.map(d => { if (!isTracked(state, d, t)) return null; const s = dayStats(dayView(state, d)); return s.progress == null ? null : Math.round(s.progress * 100); });
  const weeks = lastWeeks(t, 8).map(w => { const r = rangeStats(state, w.from, w.to, t); return r.consistency == null ? null : Math.round(r.consistency * 100); });
  const months = lastMonths(t, 6).map(m => { const r = rangeStats(state, m.from, m.to, t); return r.consistency == null ? null : Math.round(r.consistency * 100); });
  const tracked = dv.filter(x => x != null).length;
  if (!tracked) return card('Evolução', empty('Seus gráficos começam hoje', 'Conforme você marcar suas atividades, a consistência diária, semanal e mensal aparece aqui.'));
  return `<div class="charts">
    ${card('Consistência diária', columns({ values: dv, labels: days.map(fmtShort), fmt: x => x + '%', max: 100, unit: '', labelEvery: 3 }), { sub: 'Percentual concluído · últimos 14 dias' })}
    ${card('Consistência semanal', columns({ values: weeks, labels: lastWeeks(t, 8).map(w => fmtShort(w.from)), fmt: x => x + '%', max: 100, labelEvery: 2 }), { sub: 'Média por semana · 8 semanas' })}
    ${card('Evolução mensal', columns({ values: months, labels: lastMonths(t, 6).map(m => fmtMonth(m.key)), fmt: x => x + '%', max: 100 }), { sub: 'Média por mês · 6 meses' })}
  </div>`;
}

export function render() {
  const t = today(), s = sel();
  const v = dayView(state, s);
  const st = dayStats(v);
  const editable = s <= t;
  const isToday = s === t;
  const by = k => v.items.filter(i => i.kind === k);
  const training = [...by('strength'), ...by('run')];
  const p = st.progress;
  const greeting = isToday ? 'Hoje' : s < t ? (s === addDays(t, -1) ? 'Ontem' : 'Dia anterior') : (s === addDays(t, 1) ? 'Amanhã' : 'Planejado');

  // Aviso: rotina padrão alterada depois que o dia de hoje começou
  const rec = state.days[t];
  const banner = isToday && rec && !rec.custom && dayDiffersFromPlan(rec, latestPlan(state))
    ? `<div class="notice">${icon('refresh', 16)}<span>Sua rotina padrão foi alterada e vale a partir de amanhã.</span><button class="linkbtn" data-act="applytoday">Aplicar hoje também</button></div>` : '';

  const pills = [
    by('meal').length && `<span class="pill">${icon('meal', 14)} ${st.meals.done}/${st.meals.planned}</span>`,
    training.length && `<span class="pill">${icon('dumb', 14)} ${st.training.done}/${st.training.planned}</span>`,
    v.waterGoal > 0 && `<span class="pill">${icon('water', 14)} ${liters(v.water)}/${liters(v.waterGoal)} L</span>`,
    by('habit').length && `<span class="pill">${icon('habit', 14)} ${st.habits.done}/${st.habits.planned}</span>`,
  ].filter(Boolean).join('');

  return `
  <header class="dash-h">
    <div><p class="eyebrow">${greeting} · ${WEEKDAYS[new Date(s + 'T12:00').getDay()]}</p><h1>${fmtLong(s)}</h1></div>
    <div class="row g6">
      <button class="icon-btn" data-act="shift" data-n="-1" aria-label="Dia anterior">${icon('left', 18)}</button>
      ${isToday ? '' : `<button class="btn soft sm" data-act="pick" data-d="${t}">Hoje</button>`}
      <button class="icon-btn" data-act="shift" data-n="1" aria-label="Próximo dia">${icon('right', 18)}</button>
      <a class="icon-btn" href="#ajustes" aria-label="Ajustes">${icon('gear', 18)}</a>
    </div>
  </header>
  ${weekStrip(t, s)}
  ${banner}
  <section class="card hero">
    <div class="hero-ring">${ring(p ?? 0, 120, 11, p >= 1 ? 'full' : '')}<div class="ring-c"><b>${p == null ? '–' : Math.round(p * 100)}<small>%</small></b><span>concluído</span></div></div>
    <div class="hero-i">
      <p class="eyebrow">Progresso do dia</p>
      <div class="big">${st.tasksDone}<small> de ${st.total} ${st.total === 1 ? 'tarefa' : 'tarefas'}</small></div>
      <div class="pills">${pills || '<span class="muted sm">Nada planejado para este dia.</span>'}</div>
    </div>
  </section>
  ${!editable ? `<div class="notice soft">${icon('calendar', 16)}<span>Dia futuro: as marcações ficam disponíveis no próprio dia.</span></div>` : ''}
  ${isToday ? kpis(t) : ''}
  <div class="cols">
    <div class="col">
      ${training.length ? section('Treinos', 'dumb', training, v, editable) : card('Treinos', `<p class="muted sm">Nenhum treino planejado — dia de descanso.</p>`, { cls: 'list' })}
      ${section('Alimentação', 'meal', by('meal'), v, editable)}
    </div>
    <div class="col">
      ${waterCard(v, editable)}
      ${section('Hábitos', 'habit', by('habit'), v, editable)}
      <button class="btn ghost block" data-act="editday">${icon('edit', 16)} Alterar só este dia${v.custom ? ' · personalizado' : ''}</button>
    </div>
  </div>
  ${isToday ? charts(t) : ''}`;
}

on({
  toggle: async el => {
    const s = sel(), id = el.dataset.id;
    const v = dayView(state, s);
    const it = v.items.find(i => i.id === id);
    if (!it || s > today()) return;
    const turnOn = !v.done[id];
    view.pop = turnOn ? id : null;
    if (navigator.vibrate && turnOn) navigator.vibrate(8);
    if (it.kind === 'run' || it.kind === 'strength') {
      const rec = await toggleTraining(s, it, turnOn);
      if (turnOn) toast(it.kind === 'run' ? 'Corrida concluída' : 'Treino concluído', { action: { label: 'Adicionar dados', fn: () => openLog(s, it) } });
      else if (rec) toast('Desmarcado · o registro com dados foi mantido no histórico');
    } else {
      await setDone(s, id, turnOn);
    }
    setTimeout(() => { view.pop = null; }, 400);
  },
  logdata: el => { const s = sel(); const it = dayView(state, s).items.find(i => i.id === el.dataset.id); if (it) openLog(s, it); },
  water: async el => {
    const s = sel(), ml = +el.dataset.ml, v = dayView(state, s);
    if (ml < 0 && !(v.water > 0)) return;
    const before = v.water || 0;
    await addWater(s, ml);
    const after = dayView(state, s);
    if (ml > 0 && before < after.waterGoal && after.water >= after.waterGoal) toast('Meta de hidratação atingida');
    else if (ml > 0) toast(`+${ml} ml`, { undo: () => setWater(s, before) });
  },
  watergoal: () => editWaterGoal(),
  shift: el => { view.date = addDays(sel(), +el.dataset.n); rerenderTop(); },
  pick: el => { view.date = el.dataset.d === today() ? null : el.dataset.d; rerenderTop(); },
  editday: () => editDay(sel()),
  applytoday: async () => { await applyLatestToToday(); toast('Rotina atualizada também para hoje'); },
});
const rerenderTop = () => { dispatchEvent(new Event('pd:render')); scrollTo({ top: 0 }); };

function openLog(date, it) {
  if (it.kind === 'run') {
    const rec = findLinked(state.runs, date, it.id);
    openRunForm(rec || null, { date, title: it.title, link: date + '|' + it.id });
  } else {
    const rec = findLinked(state.strength, date, it.id);
    openStrengthForm(rec || null, { date, name: it.title, groups: it.groups, link: date + '|' + it.id });
  }
}
