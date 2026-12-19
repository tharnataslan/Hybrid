/* Musculação — fichas, biblioteca essencial (125), registros e evolução com dados reais. */
import { state, templatesFor, sourceFor } from '../store.js';
import { strengthIn, lastWeeks, lastMonths, exerciseHistory, loggedExercises, personalRecords, realSetsIn, isRealSet, dayView } from '../model.js';
import { esc, today, weekStart, addDays, monthKey, fmtShort, fmtMonth, fmtMonthLong, WD_SHORT, WD_LETTER, weekday, range, num } from '../util.js';
import { icon, card, stat, pageHead, empty, daysLabel } from '../ui.js';
import { columns, line, hbars, heat } from '../charts.js';
import { on } from '../nav.js';
import { openSessionRecord, setPlanText } from '../forms.js';
import { editStrength, editCustomExercise } from '../editors.js';
import { loadExercises, searchExercises, exercisesReady, muscleGroupOf } from '../catalog.js';

export const view = { tab: 'fichas', q: '', ex: null };
const TABS = [['fichas', 'Fichas'], ['historico', 'Registros'], ['evolucao', 'Evolução'], ['biblioteca', 'Biblioteca']];
const rr = () => dispatchEvent(new Event('pd:render'));

function fichas() {
  const list = templatesFor('strength');
  const src = sourceFor('strength');
  return card('Fichas', `${src.layer ? `<p class="muted sm src">${icon('file', 13)} Do planejamento importado “${esc(src.layer.name)}”. Edições valem a partir de ${fmtShort(src.from)}.</p>` : ''}<div class="plist">${list.map(s => `<button class="pi" data-act="ficha" data-id="${esc(s.id)}"><span class="kind k-strength">${icon('dumb', 15)}</span><span class="pi-b"><b>${esc(s.name)}</b><span>${[daysLabel(s.days), s.exercises.length ? s.exercises.length + ' exercício' + (s.exercises.length > 1 ? 's' : '') : 'sem exercícios', s.groups.join(', ')].filter(Boolean).map(esc).join(' · ')}</span></span>${icon('right', 16)}</button>`).join('') || '<p class="muted sm">Nenhuma ficha. Importe um planejamento ou crie uma ficha.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="ficha" data-id="">${icon('plus', 14)} Ficha</button>` });
}

function history() {
  const all = [...state.strength].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  if (!all.length) return card('', empty('Nenhum treino registrado', 'Conclua uma musculação no Hoje ou registre uma sessão extra.', 'dumb', `<button class="btn soft" data-act="newstr">${icon('plus', 15)} Registrar sessão</button>`));
  const groups = {};
  all.forEach(s => (groups[monthKey(s.date)] ||= []).push(s));
  return card('Registros', Object.entries(groups).map(([k, ss]) => `<div class="hgroup"><div class="hgroup-h"><span>${fmtMonthLong(k)}</span><span class="muted sm">${ss.length} sess${ss.length === 1 ? 'ão' : 'ões'}</span></div>
    ${ss.map(s => {
      const sets = (s.log || []).reduce((n, e) => n + e.sets.filter(st => isRealSet(st) && st.type !== 'warmup').length, 0);
      const info = [sets ? `${sets} séries informadas` : s.log == null && s.link ? 'concluído conforme planejado' : '', (s.groups || []).join(', '), s.minutes ? s.minutes + ' min' : ''].filter(Boolean).map(esc).join(' · ');
      return `<button class="hrow" data-act="editstr" data-id="${s.id}"><span class="hdate"><b>${+s.date.slice(8)}</b><span>${WD_SHORT[weekday(s.date)]}</span></span>
      <span class="hbody"><b>${esc(s.name)}</b><span class="muted sm">${info || 'Sem detalhes'}${s.link ? ` <span title="Vinculado ao planejamento">${icon('link', 12)}</span>` : ''}</span>${s.exercises ? `<span class="muted sm clamp">${esc(s.exercises)}</span>` : ''}</span>${icon('right', 16)}</button>`;
    }).join('')}</div>`).join(''), { cls: 'list', action: `<button class="btn soft sm" data-act="newstr">${icon('plus', 14)} Sessão extra</button>` });
}

function evolution() {
  const t = today(), ws = weekStart(t), we = addDays(ws, 6);
  const week = strengthIn(state, ws, we);
  const plannedWeek = range(ws, we).reduce((n, d) => n + dayView(state, d).items.filter(i => i.kind === 'strength').length, 0);
  const setsWeek = realSetsIn(state, ws, we);
  const kpis = `<div class="kpis">
    ${stat('Frequência semanal', week.length, week.length === 1 ? 'sessão' : 'sessões', plannedWeek ? `de ${plannedWeek} planejada${plannedWeek > 1 ? 's' : ''}` : 'nenhuma planejada')}
    ${stat('Séries realizadas', setsWeek, '', 'nesta semana · sem aquecimento')}
  </div>`;
  // grupos musculares (séries informadas, 30 dias)
  const since = addDays(t, -29);
  const g = {};
  for (const r of strengthIn(state, since, t)) for (const e of r.log || []) { const n = e.sets.filter(st => isRealSet(st) && st.type !== 'warmup').length; if (n) { const k = muscleGroupOf(e.muscle) || 'Outros'; g[k] = (g[k] || 0) + n; } }
  const grows = Object.entries(g).sort((a, b) => b[1] - a[1]).map(([label, v]) => ({ label, value: v, text: v + ' séries' }));
  const exs = loggedExercises(state);
  if (!view.ex && exs.length) view.ex = exs[0].key;
  const h = view.ex ? exerciseHistory(state, view.ex) : [];
  const withLoad = h.filter(x => x.maxLoad != null), withReps = h.filter(x => x.maxReps != null);
  const prs = personalRecords(state);
  const W = lastWeeks(t, 8), M = lastMonths(t, 6);
  const cells = range(addDays(ws, -7 * 11), we).map(d => { const n = state.strength.filter(s => s.date === d).length; return { level: d > t ? null : n ? Math.min(4, 2 + n) : 0, tip: `${fmtShort(d)}: ${d > t ? 'futuro' : n ? n + ' sessão' : 'sem treino'}` }; });
  return kpis
    + card('Evolução por exercício', exs.length ? `<select data-act="change:exsel" class="exsel">${exs.map(e => `<option value="${esc(e.key)}" ${e.key === view.ex ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>
      ${withLoad.length >= 2 ? `<p class="eyebrow">Maior carga por sessão (kg)</p>${line({ values: withLoad.map(x => x.maxLoad), labels: withLoad.map(x => fmtShort(x.date)), fmt: x => num(x, 2) + ' kg' })}` : withLoad.length ? `<p class="muted sm">Maior carga: <b>${num(withLoad[0].maxLoad, 2)} kg</b> em ${fmtShort(withLoad[0].date)}. O gráfico aparece a partir de 2 sessões.</p>` : ''}
      ${withReps.length >= 2 ? `<p class="eyebrow">Mais repetições em uma série</p>${line({ values: withReps.map(x => x.maxReps), labels: withReps.map(x => fmtShort(x.date)), fmt: x => x + ' rep' })}` : ''}`
      : empty('Sem dados informados', 'A evolução usa apenas cargas e repetições que você registrar nas sessões.'), { sub: 'Somente séries informadas, sem aquecimento' })
    + card('Recordes pessoais', prs.length ? `<div class="plist">${prs.slice(0, 12).map(p => `<div class="pr"><span class="pi-b"><b>${esc(p.name)}</b><span>${fmtShort(p.date)}</span></span><b class="hval">${num(p.load, 2)}<small>kg${p.reps != null ? ' × ' + p.reps : ''}</small></b></div>`).join('')}</div>` : '<p class="muted sm">Aparece quando houver cargas registradas.</p>', { sub: 'Maior carga registrada por exercício' })
    + card('Grupos musculares', grows.length ? hbars(grows) : '<p class="muted sm">Sem séries informadas nos últimos 30 dias.</p>', { sub: 'Séries informadas · 30 dias' })
    + `<details class="card more"><summary>Frequência mensal e consistência</summary>
      ${columns({ values: M.map(m => strengthIn(state, m.from, m.to).length), labels: M.map(m => fmtMonth(m.key)), fmt: x => x + ' sess.' })}
      <p class="eyebrow">Sessões por semana · 8 semanas</p>${columns({ values: W.map(w => strengthIn(state, w.from, w.to).length), labels: W.map(w => fmtShort(w.from)), fmt: x => x + ' sess.', labelEvery: 2 })}
      <p class="eyebrow">Dias com treino · 12 semanas</p>${heat(cells, [1, 2, 3, 4, 5, 6, 0].map(d => WD_LETTER[d]))}
    </details>`;
}

function library() {
  const ready = exercisesReady();
  if (!ready) { loadExercises().then(rr).catch(() => {}); return card('', '<p class="muted sm">Carregando biblioteca…</p>'); }
  const hits = searchExercises(view.q, state.customExercises, 200);
  return card('Biblioteca', `<div class="search-in">${icon('search', 16)}<input type="search" placeholder="Buscar pelo nome" value="${esc(view.q)}" data-act="input:libq" id="libq" autocomplete="off"></div>
    <p class="muted xs">${ready.list.length} exercícios essenciais${state.customExercises.length ? ` + ${state.customExercises.length} personalizado(s)` : ''} · ${esc(ready.id)}</p>
    <div class="plist lib">${hits.map(e => `<${e.custom ? 'button data-act="customex" data-id="' + esc(e.id) + '"' : 'div'} class="pi"><span class="pi-b"><b>${esc(e.name)}${e.custom ? ' <span class="tag k-strength">personalizado</span>' : ''}</b><span>${esc(e.muscle || '—')} · ${esc((e.equipment || []).join(', ') || '—')}</span></span></${e.custom ? 'button' : 'div'}>`).join('') || '<p class="muted sm">Nenhum exercício encontrado.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="customex" data-id="">${icon('plus', 14)} Personalizado</button>`, cls: 'list' });
}

export function render() {
  const body = { fichas, historico: history, evolucao: evolution, biblioteca: library }[view.tab]();
  return pageHead('Musculação', '')
    + `<nav class="seg" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="${view.tab === k ? 'on' : ''}" data-act="stab" data-k="${k}">${l}</button>`).join('')}</nav>`
    + body;
}

on({
  stab: el => { view.tab = el.dataset.k; rr(); },
  ficha: el => editStrength(el.dataset.id),
  newstr: () => openSessionRecord(null),
  editstr: el => { const s = state.strength.find(x => x.id === el.dataset.id); if (s) openSessionRecord(s); },
  exsel: el => { view.ex = el.value; rr(); },
  libq: el => { view.q = el.value; rr(); const i = document.getElementById('libq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } },
  customex: el => editCustomExercise(state.customExercises.find(x => x.id === el.dataset.id) || null),
});
