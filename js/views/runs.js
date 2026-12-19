/* Corridas — histórico, totais e gráficos (apenas dados registrados). */
import { state } from '../store.js';
import { kmOf, runsIn, lastWeeks, lastMonths } from '../model.js';
import { esc, today, weekStart, addDays, monthKey, monthStart, monthEnd, fmtShort, fmtMonth, fmtMonthLong, num, fmtDuration, fmtPace, paceOf, WD_SHORT, weekday } from '../util.js';
import { icon, card, stat, pageHead, empty } from '../ui.js';
import { columns, line } from '../charts.js';
import { on } from '../nav.js';
import { openRunForm } from '../forms.js';

const avgPace = runs => { const v = runs.filter(r => r.km > 0 && r.sec > 0); const km = kmOf(v); return km ? v.reduce((s, r) => s + r.sec, 0) / km : null; };

export function render() {
  const t = today(), ws = weekStart(t), mk = monthKey(t);
  const all = [...state.runs].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const week = runsIn(state, ws, addDays(ws, 6)), month = runsIn(state, monthStart(mk), monthEnd(mk));
  const withKm = all.filter(r => r.km > 0);
  const head = pageHead('Corridas', `${all.length} registro${all.length === 1 ? '' : 's'} no histórico`, `<button class="btn primary" data-act="newrun">${icon('plus', 16)} Registrar</button>`);
  const kpis = `<div class="kpis">
    ${stat('Semana', num(kmOf(week)), 'km', `${week.length} corrida${week.length === 1 ? '' : 's'}`)}
    ${stat('Mês', num(kmOf(month)), 'km', `${month.length} corrida${month.length === 1 ? '' : 's'}`)}
    ${stat('Ritmo médio', fmtPace(avgPace(month.length ? month : all)), avgPace(month.length ? month : all) ? '/km' : '', month.length ? 'neste mês' : 'geral')}
    ${stat('Total', num(kmOf(all)), 'km', `${withKm.length} com distância`)}
  </div>`;
  if (!all.length) return head + kpis + card('', empty('Nenhuma corrida registrada', 'Marque uma corrida planejada no Dashboard ou registre manualmente. Os gráficos aparecem com os seus dados reais.', 'run', `<button class="btn soft" data-act="newrun">${icon('plus', 15)} Registrar corrida</button>`));

  const W = lastWeeks(t, 8), M = lastMonths(t, 6);
  const chrono = [...withKm].reverse().slice(-12);
  const paced = [...all].reverse().filter(r => paceOf(r)).slice(-12);
  const charts = `<div class="charts">
    ${card('Quilômetros por semana', columns({ values: W.map(w => +kmOf(runsIn(state, w.from, w.to)).toFixed(1)), labels: W.map(w => fmtShort(w.from)), fmt: x => num(x) + ' km', labelEvery: 2 }), { sub: 'Últimas 8 semanas' })}
    ${card('Quilômetros por mês', columns({ values: M.map(m => +kmOf(runsIn(state, m.from, m.to)).toFixed(1)), labels: M.map(m => fmtMonth(m.key)), fmt: x => num(x) + ' km' }), { sub: 'Últimos 6 meses' })}
    ${card('Evolução das distâncias', chrono.length >= 2 ? line({ values: chrono.map(r => r.km), labels: chrono.map(r => fmtShort(r.date)), fmt: x => num(x) + ' km' }) : empty('Poucos dados', 'Registre ao menos 2 corridas com distância.'), { sub: 'Distância por corrida' })}
    ${card('Evolução do ritmo', paced.length >= 2 ? line({ values: paced.map(paceOf), labels: paced.map(r => fmtShort(r.date)), fmt: x => fmtPace(x) + ' /km', invert: true, yFmt: fmtPace }) : empty('Poucos dados', 'Registre ao menos 2 corridas com distância e tempo para ver o ritmo.'), { sub: 'min/km · mais alto = mais rápido' })}
  </div>`;

  // histórico agrupado por mês
  const groups = {};
  all.forEach(r => (groups[monthKey(r.date)] ||= []).push(r));
  const hist = Object.entries(groups).map(([k, rs]) => `<div class="hgroup"><div class="hgroup-h"><span>${fmtMonthLong(k)}</span><span class="muted sm">${num(kmOf(rs))} km · ${rs.length}</span></div>
    ${rs.map(r => {
      const p = paceOf(r);
      const pending = !(r.km > 0);
      return `<button class="hrow" data-act="editrun" data-id="${r.id}">
        <span class="hdate"><b>${+r.date.slice(8)}</b><span>${WD_SHORT[weekday(r.date)]}</span></span>
        <span class="hbody"><b>${esc(r.title)}</b><span class="muted sm">${pending ? '<span class="tag warn">Dados pendentes</span>' : [r.sec ? fmtDuration(r.sec) : '', p ? fmtPace(p) + ' /km' : '', r.plannedKm ? `planejado ${num(r.plannedKm)} km` : ''].filter(Boolean).join(' · ')}${r.link ? ` <span title="Vinculada ao planejamento">${icon('link', 12)}</span>` : ''}</span>${r.notes ? `<span class="muted sm clamp">${esc(r.notes)}</span>` : ''}</span>
        <span class="hval">${pending ? '–' : num(r.km)}<small>km</small></span>
      </button>`;
    }).join('')}</div>`).join('');
  return head + kpis + charts + card('Histórico', hist, { cls: 'list' });
}

on({
  newrun: () => openRunForm(null, {}),
  editrun: el => { const r = state.runs.find(x => x.id === el.dataset.id); if (r) openRunForm(r); },
});
