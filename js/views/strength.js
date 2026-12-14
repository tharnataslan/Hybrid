/* Musculação — histórico de sessões, frequência e grupos musculares. */
import { state } from '../store.js';
import { strengthIn, lastWeeks, lastMonths } from '../model.js';
import { esc, today, weekStart, addDays, monthKey, monthStart, monthEnd, fmtShort, fmtMonth, fmtMonthLong, WD_SHORT, WD_LETTER, weekday, daysBetween, range, num } from '../util.js';
import { icon, card, stat, pageHead, empty } from '../ui.js';
import { columns, hbars, heat } from '../charts.js';
import { on } from '../nav.js';
import { openStrengthForm } from '../forms.js';

export function render() {
  const t = today(), ws = weekStart(t), mk = monthKey(t);
  const all = [...state.strength].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const week = strengthIn(state, ws, addDays(ws, 6)), month = strengthIn(state, monthStart(mk), monthEnd(mk));
  const W = lastWeeks(t, 8);
  const perWeek = W.map(w => strengthIn(state, w.from, w.to).length);
  // média só sobre as semanas desde o início de uso (máx. 8)
  const firstUse = [state.meta.startDate, ...state.strength.map(x => x.date)].filter(Boolean).sort()[0] || t;
  const weeksUsed = W.filter(w => w.to >= firstUse);
  const avg = weeksUsed.length ? weeksUsed.reduce((a, w) => a + strengthIn(state, w.from, w.to).length, 0) / weeksUsed.length : 0;
  const last = all.find(s => s.date <= t);
  const head = pageHead('Musculação', `${all.length} sess${all.length === 1 ? 'ão' : 'ões'} no histórico`, `<button class="btn primary" data-act="newstr">${icon('plus', 16)} Registrar</button>`);
  const kpis = `<div class="kpis">
    ${stat('Semana', week.length, week.length === 1 ? 'sessão' : 'sessões')}
    ${stat('Mês', month.length, month.length === 1 ? 'sessão' : 'sessões')}
    ${stat('Frequência', num(avg), '/semana', `média de ${weeksUsed.length} semana${weeksUsed.length === 1 ? '' : 's'}`)}
    ${stat('Último treino', last ? (daysBetween(last.date, t) === 0 ? 'Hoje' : daysBetween(last.date, t)) : '–', last && daysBetween(last.date, t) ? (daysBetween(last.date, t) === 1 ? 'dia atrás' : 'dias atrás') : '', last ? esc(last.name) : '')}
  </div>`;
  if (!all.length) return head + kpis + card('', empty('Nenhum treino registrado', 'Marque a musculação planejada no Dashboard ou registre manualmente. Os gráficos usam apenas os seus registros.', 'dumb', `<button class="btn soft" data-act="newstr">${icon('plus', 15)} Registrar treino</button>`));

  const M = lastMonths(t, 6);
  // grade de consistência: 12 semanas (segunda a domingo)
  const start = addDays(ws, -7 * 11);
  const cells = range(start, addDays(ws, 6)).map(d => {
    const n = state.strength.filter(s => s.date === d).length;
    return { level: d > t ? null : n ? Math.min(4, 2 + n) : 0, tip: `${fmtShort(d)}: ${d > t ? 'futuro' : n ? n + ' sessão' + (n > 1 ? 'ões' : '') : 'sem treino'}` };
  });
  const since = addDays(t, -89);
  const gcount = {};
  strengthIn(state, since, t).forEach(s => (s.groups || []).forEach(g => { const k = g.trim(); const key = k.charAt(0).toUpperCase() + k.slice(1).toLowerCase(); gcount[key] = (gcount[key] || 0) + 1; }));
  const grows = Object.entries(gcount).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([g, n]) => ({ label: g, value: n, text: String(n) }));
  const charts = `<div class="charts">
    ${card('Sessões por semana', columns({ values: perWeek, labels: W.map(w => fmtShort(w.from)), fmt: x => x + ' sess.', labelEvery: 2 }), { sub: 'Últimas 8 semanas' })}
    ${card('Sessões por mês', columns({ values: M.map(m => strengthIn(state, m.from, m.to).length), labels: M.map(m => fmtMonth(m.key)), fmt: x => x + ' sess.' }), { sub: 'Últimos 6 meses' })}
    ${card('Consistência', heat(cells, [1, 2, 3, 4, 5, 6, 0].map(d => WD_LETTER[d])), { sub: 'Dias com treino · 12 semanas' })}
    ${card('Grupos musculares', grows.length ? hbars(grows) : empty('Sem grupos registrados', 'Informe os grupos musculares no planejamento ou no registro do treino.'), { sub: 'Sessões por grupo · 90 dias' })}
  </div>`;

  const groups = {};
  all.forEach(s => (groups[monthKey(s.date)] ||= []).push(s));
  const hist = Object.entries(groups).map(([k, ss]) => `<div class="hgroup"><div class="hgroup-h"><span>${fmtMonthLong(k)}</span><span class="muted sm">${ss.length} sess${ss.length === 1 ? 'ão' : 'ões'}</span></div>
    ${ss.map(s => `<button class="hrow" data-act="editstr" data-id="${s.id}">
      <span class="hdate"><b>${+s.date.slice(8)}</b><span>${WD_SHORT[weekday(s.date)]}</span></span>
      <span class="hbody"><b>${esc(s.name)}</b><span class="muted sm">${[(s.groups || []).join(', '), s.minutes ? s.minutes + ' min' : ''].filter(Boolean).map(esc).join(' · ') || 'Sem detalhes'}${s.link ? ` <span title="Vinculado ao planejamento">${icon('link', 12)}</span>` : ''}</span>${s.exercises ? `<span class="muted sm clamp">${esc(s.exercises)}</span>` : ''}</span>
      ${icon('right', 16)}
    </button>`).join('')}</div>`).join('');
  return head + kpis + charts + card('Histórico', hist, { cls: 'list' });
}

on({
  newstr: () => openStrengthForm(null, {}),
  editstr: el => { const s = state.strength.find(x => x.id === el.dataset.id); if (s) openStrengthForm(s); },
});
