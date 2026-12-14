/* Alimentação — refeições planejadas, consulta de dias anteriores e aderência. */
import { state, setDone } from '../store.js';
import { dayView, rangeStats, lastWeeks, lastMonths, latestPlan, isTracked, byTime, dayStats } from '../model.js';
import { esc, today, addDays, weekStart, monthKey, monthStart, fmtShort, fmtMonth, fmtFull, range, isValidDate } from '../util.js';
import { icon, card, stat, pageHead, empty, daysLabel } from '../ui.js';
import { columns, hbars } from '../charts.js';
import { on } from '../nav.js';
import { editMeal, editDay } from '../editors.js';

export const view = { date: null };
const rate = r => r.meals.rate == null ? null : Math.round(r.meals.rate * 100);

export function render() {
  const t = today(), d = view.date || t;
  const v = dayView(state, d);
  const meals = v.items.filter(i => i.kind === 'meal');
  const done = meals.filter(m => v.done[m.id]).length;
  const editable = d <= t;
  const rs = (a, b) => rangeStats(state, a, b, t);
  const head = pageHead('Alimentação', 'Acompanhe a execução do seu planejamento alimentar.');
  const ts = dayStats(dayView(state, t));
  const rw = rate(rs(weekStart(t), t)), rm = rate(rs(monthStart(monthKey(t)), t)), r30 = rate(rs(addDays(t, -29), t));
  const pc = x => [x ?? '–', x == null ? '' : '%'];
  const kpis = `<div class="kpis">
    ${stat('Hoje', ts.meals.planned ? `${ts.meals.done}/${ts.meals.planned}` : '–', '', 'refeições concluídas')}
    ${stat('Semana', ...pc(rw), 'aderência')}
    ${stat('Mês', ...pc(rm), 'aderência')}
    ${stat('30 dias', ...pc(r30), 'aderência')}
  </div>`;

  const dayCard = `<section class="card list">
    <div class="daynav"><button class="icon-btn" data-act="fshift" data-n="-1" aria-label="Dia anterior">${icon('left', 18)}</button><input type="date" class="date-sm" value="${d}" data-act="change:fdate" max="${addDays(t, 30)}"><button class="icon-btn" data-act="fshift" data-n="1" aria-label="Próximo dia">${icon('right', 18)}</button></div>
    <div class="card-h"><div><h2>${d === t ? 'Refeições de hoje' : esc(fmtFull(d))}</h2><p class="muted sm">${meals.length ? `${done} de ${meals.length} concluídas` : 'Nenhuma refeição planejada'}${v.custom ? ' · dia personalizado' : ''}</p></div>
      <span class="count${meals.length && done === meals.length ? ' ok' : ''}">${done}/${meals.length}</span></div>
    ${meals.map(m => `<div class="task${v.done[m.id] ? ' done' : ''}">
      <button class="check" ${editable ? `data-act="ftoggle" data-id="${m.id}"` : 'disabled'} role="checkbox" aria-checked="${!!v.done[m.id]}" aria-label="${esc(m.title)}">${icon('check', 16, 2.6)}</button>
      <div class="task-b" ${editable ? `data-act="ftoggle" data-id="${m.id}"` : ''}><div class="task-t">${esc(m.title)}</div>${m.desc ? `<div class="task-m">${esc(m.desc)}</div>` : ''}</div>
      <span class="time">${esc(m.time || '')}</span></div>`).join('')}
    <button class="btn ghost block" data-act="fday">${icon('edit', 15)} Alterar refeições só deste dia</button>
  </section>`;

  const plan = latestPlan(state);
  const planCard = card('Planejamento alimentar', `<div class="plist">${[...plan.meals].sort(byTime).map(m => `<button class="pi${m.active ? '' : ' off'}" data-act="meal" data-id="${m.id}"><span class="kind k-meal">${icon('meal', 15)}</span><span class="pi-b"><b>${esc(m.name)} <span class="muted">${esc(m.time)}</span></b><span>${esc(m.desc) || 'Sem alimentos descritos'}${m.active ? (m.days.length < 7 ? ' · ' + daysLabel(m.days) : '') : ' · desativada'}</span></span>${icon('right', 16)}</button>`).join('')}</div>`,
    { action: `<button class="btn soft sm" data-act="meal" data-id="">${icon('plus', 14)} Refeição</button>`, sub: 'Alterações valem para os próximos dias; o histórico é preservado.' });

  const days = range(addDays(t, -13), t);
  const dv = days.map(x => { if (!isTracked(state, x, t)) return null; const s = dayStats(dayView(state, x)); return s.meals.planned ? Math.round(s.meals.done / s.meals.planned * 100) : null; });
  let charts;
  if (!dv.some(x => x != null)) charts = card('Aderência', empty('Os gráficos começam com o uso', 'Marque suas refeições no Dashboard e a aderência diária, semanal e mensal aparecerá aqui.'));
  else {
    const W = lastWeeks(t, 8), M = lastMonths(t, 6);
    const per = {};
    for (const x of range(addDays(t, -29), t)) {
      if (!isTracked(state, x, t)) continue;
      const vv = dayView(state, x);
      vv.items.filter(i => i.kind === 'meal').forEach(i => { const p = per[i.title] ||= { n: 0, d: 0 }; p.n++; if (vv.done[i.id]) p.d++; });
    }
    const rows = Object.entries(per).map(([k, p]) => ({ label: k, value: Math.round(p.d / p.n * 100), text: Math.round(p.d / p.n * 100) + '%' }));
    charts = `<div class="charts">
      ${card('Refeições cumpridas', columns({ values: dv, labels: days.map(fmtShort), fmt: x => x + '%', max: 100, labelEvery: 3 }), { sub: 'Percentual por dia · 14 dias' })}
      ${card('Aderência semanal', columns({ values: W.map(w => rate(rs(w.from, w.to))), labels: W.map(w => fmtShort(w.from)), fmt: x => x + '%', max: 100, labelEvery: 2 }), { sub: '8 semanas' })}
      ${card('Evolução mensal', columns({ values: M.map(m => rate(rs(m.from, m.to))), labels: M.map(m => fmtMonth(m.key)), fmt: x => x + '%', max: 100 }), { sub: '6 meses' })}
      ${card('Por refeição', hbars(rows, 100), { sub: 'Aderência nos últimos 30 dias' })}
    </div>`;
  }
  return head + kpis + `<div class="cols"><div class="col">${dayCard}</div><div class="col">${planCard}</div></div>` + charts;
}

const rr = () => dispatchEvent(new Event('pd:render'));
on({
  ftoggle: el => { const d = view.date || today(); if (d > today()) return; const v = dayView(state, d); setDone(d, el.dataset.id, !v.done[el.dataset.id]); },
  fshift: el => { view.date = addDays(view.date || today(), +el.dataset.n); if (view.date === today()) view.date = null; rr(); },
  fdate: el => { if (isValidDate(el.value)) { view.date = el.value === today() ? null : el.value; rr(); } },
  fday: () => editDay(view.date || today()),
});
