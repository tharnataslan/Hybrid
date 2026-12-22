/* Musculação — fichas, biblioteca essencial (125), registros e evolução com dados reais. */
import { state, templatesFor, sourceFor, moveItem } from '../store.js';
import { strengthIn, lastWeeks, lastMonths, exerciseHistory, loggedExercises, personalRecords, realSetsIn, isRealSet, isPrepSet, dayView, findLinked, linkKey, pendingThisWeek } from '../model.js';
import { esc, today, weekStart, addDays, monthKey, fmtShort, fmtMonth, fmtMonthLong, fmtFull, WD_SHORT, WD_LETTER, weekday, range, num } from '../util.js';
import { icon, card, stat, pageHead, empty, daysLabel, confirmSheet, openSheet, closeSheet, toast, $ } from '../ui.js';
import { columns, line, hbars, heat } from '../charts.js';
import { on, go } from '../nav.js';
import { listDrafts, getDraft, dropDraft, draftKey } from '../draft.js';
import { openSession, openSessionRecord, startTemplate, resumeSession } from '../forms.js';
import { editStrength, editCustomExercise } from '../editors.js';
import { loadExercises, searchExercises, exercisesReady, muscleGroupOf } from '../catalog.js';

export const view = { tab: 'treinar', q: '', ex: null };
const TABS = [['treinar', 'Treinar'], ['fichas', 'Fichas'], ['historico', 'Registros'], ['evolucao', 'Evolução'], ['biblioteca', 'Biblioteca']];
const COLOR = 'var(--k-strength)';
const rr = () => dispatchEvent(new Event('pd:render'));

/* Treinar: abre a sessão do dia (ou outra ficha) para registrar peso e repetições por série. */
const setsDone = log => { const all = (log || []).flatMap(e => e.sets); return `${all.filter(s => s.done).length} de ${all.length} séries feitas`; };
const count = n => n ? `${n} exercício${n > 1 ? 's' : ''}` : 'sem exercícios';
function train() {
  const t = today();
  const drafts = listDrafts();
  const items = dayView(state, t).items.filter(i => i.kind === 'strength');
  const todayRow = it => {
    if (getDraft(linkKey(t, it.id))) return ''; // já aparece em "Em andamento"
    const rec = findLinked(state.strength, t, it.id);
    const real = rec && Array.isArray(rec.log) && rec.log.some(e => e.sets.some(isRealSet));
    return `<div class="train"><span class="pi-b"><b>${esc(it.title)}</b><span>${real ? esc(setsDone(rec.log)) : [count((it.exercises || []).length), ...(it.groups || [])].map(esc).join(' · ')}</span></span><button class="btn ${real ? 'soft' : 'primary'} sm" data-act="trainday" data-id="${esc(it.id)}">${real ? 'Ver treino' : 'Começar'}</button></div>`;
  };
  const rows = items.map(todayRow).join('');
  const others = templatesFor('strength').filter(f => !items.some(i => i.id === f.id));
  return (drafts.length ? card('Em andamento', drafts.map(({ r }) => `<div class="train"><span class="pi-b"><b>${esc(r.name || 'Treino sem nome')}</b><span>${r.date === t ? 'Hoje' : fmtShort(r.date)} · ${setsDone(r.log)}</span></span><button class="icon-btn sm" data-act="traindrop" data-k="${esc(draftKey(r))}" aria-label="Descartar treino em andamento">${icon('trash', 15)}</button><button class="btn primary sm" data-act="trainresume" data-k="${esc(draftKey(r))}">Continuar</button></div>`).join('')) : '')
    + (rows || !items.length ? card('Treino de hoje', rows || '<p class="muted sm">Nenhum treino de musculação planejado para hoje.</p>') : '')
    + card('Outros treinos', others.map(f => `<div class="train"><span class="pi-b"><b>${esc(f.name)}</b><span>${[count(f.exercises.length), daysLabel(f.days)].map(esc).join(' · ')}</span></span><button class="btn soft sm" data-act="trainficha" data-id="${esc(f.id)}">Fazer hoje</button></div>`).join('') || '<p class="muted sm">Nenhuma outra ficha.</p>', { action: `<button class="btn soft sm" data-act="newstr">${icon('plus', 14)} Treino livre</button>` });
}

function fichas() {
  const list = templatesFor('strength');
  const src = sourceFor('strength');
  return card('Fichas', `${src.layer ? `<p class="muted sm src">${icon('file', 13)} Do planejamento importado “${esc(src.layer.name)}”. Alterações a partir de ${fmtShort(src.from)}.</p>` : ''}<div class="plist">${list.map(s => `<button class="pi" data-act="ficha" data-id="${esc(s.id)}"><span class="kind k-strength">${icon('dumb', 15)}</span><span class="pi-b"><b>${esc(s.name)}</b><span>${[daysLabel(s.days), s.exercises.length ? s.exercises.length + ' exercício' + (s.exercises.length > 1 ? 's' : '') : 'sem exercícios', s.groups.join(', ')].filter(Boolean).map(esc).join(' · ')}</span></span>${icon('right', 16)}</button>`).join('') || '<p class="muted sm">Nenhuma ficha.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="ficha" data-id="">${icon('plus', 14)} Ficha</button>` });
}

function history() {
  const all = [...state.strength].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  if (!all.length) return card('', empty('Nenhum treino registrado', 'Conclua um treino no Hoje ou registre uma sessão.', 'dumb', `<button class="btn soft" data-act="newstr">${icon('plus', 15)} Registrar sessão</button>`));
  const groups = {};
  all.forEach(s => (groups[monthKey(s.date)] ||= []).push(s));
  return card('Registros', Object.entries(groups).map(([k, ss]) => `<div class="hgroup"><div class="hgroup-h"><span>${fmtMonthLong(k)}</span><span class="muted sm">${ss.length} sess${ss.length === 1 ? 'ão' : 'ões'}</span></div>
    ${ss.map(s => {
      const sets = (s.log || []).reduce((n, e) => n + e.sets.filter(st => isRealSet(st) && !isPrepSet(st)).length, 0);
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
    ${stat('Séries realizadas', setsWeek, '', 'nesta semana · sem aquecimento e feeder')}
  </div>`;
  // grupos musculares (séries informadas, 30 dias)
  const since = addDays(t, -29);
  const g = {};
  for (const r of strengthIn(state, since, t)) for (const e of r.log || []) { const n = e.sets.filter(st => isRealSet(st) && !isPrepSet(st)).length; if (n) { const k = muscleGroupOf(e.muscle) || 'Outros'; g[k] = (g[k] || 0) + n; } }
  const grows = Object.entries(g).sort((a, b) => b[1] - a[1]).map(([label, v]) => ({ label, value: v, text: v + ' séries' }));
  const exs = loggedExercises(state);
  if (!view.ex && exs.length) view.ex = exs[0].key;
  const h = view.ex ? exerciseHistory(state, view.ex) : [];
  const withLoad = h.filter(x => x.maxLoad != null), withReps = h.filter(x => x.maxReps != null);
  const withTime = h.filter(x => x.maxSec != null);
  const prs = personalRecords(state);
  const W = lastWeeks(t, 8), M = lastMonths(t, 6);
  const cells = range(addDays(ws, -7 * 11), we).map(d => { const n = state.strength.filter(s => s.date === d).length; return { level: d > t ? null : n ? Math.min(4, 2 + n) : 0, tip: `${fmtShort(d)}: ${d > t ? 'futuro' : n ? n + ' sessão' : 'sem treino'}` }; });
  return kpis
    + card('Evolução por exercício', exs.length ? `<select data-act="change:exsel" class="exsel">${exs.map(e => `<option value="${esc(e.key)}" ${e.key === view.ex ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>
      ${withLoad.length ? `<p class="eyebrow">Maior carga por sessão (kg)</p>${line({ values: withLoad.map(x => x.maxLoad), labels: withLoad.map(x => fmtShort(x.date)), tips: withLoad.map(x => `${num(x.maxLoad, 2)} kg${x.loadReps != null ? ' × ' + x.loadReps : ''}`), color: COLOR })}` : ''}
      ${withReps.length ? `<p class="eyebrow">Mais repetições em uma série</p>${line({ values: withReps.map(x => x.maxReps), labels: withReps.map(x => fmtShort(x.date)), fmt: x => x + ' rep', color: COLOR })}` : ''}
      ${withTime.length ? `<p class="eyebrow">Maior tempo em uma série (s)</p>${line({ values: withTime.map(x => x.maxSec), labels: withTime.map(x => fmtShort(x.date)), fmt: x => x + ' s', color: COLOR })}` : ''}`
      : empty('Sem dados informados', 'Usa só as cargas, repetições e tempos registrados nas sessões.'), { sub: 'Somente séries informadas, sem aquecimento e feeder' })
    + card('Recordes pessoais', prs.length ? `<div class="plist">${prs.slice(0, 12).map(p => `<div class="pr"><span class="pi-b"><b>${esc(p.name)}</b><span>${fmtShort(p.date)}</span></span><b class="hval">${num(p.load, 2)}<small>kg${p.reps != null ? ' × ' + p.reps : ''}</small></b></div>`).join('')}</div>` : '<p class="muted sm">Sem cargas registradas.</p>', { sub: 'Maior carga registrada por exercício' })
    + card('Grupos musculares', grows.length ? hbars(grows, undefined, COLOR) : '<p class="muted sm">Sem séries informadas nos últimos 30 dias.</p>', { sub: 'Séries informadas · 30 dias' })
    + `<details class="card more"><summary>Frequência mensal e consistência</summary>
      ${columns({ values: M.map(m => strengthIn(state, m.from, m.to).length), labels: M.map(m => fmtMonth(m.key)), fmt: x => x + ' sess.', color: COLOR })}
      <p class="eyebrow">Sessões por semana · 8 semanas</p>${columns({ values: W.map(w => strengthIn(state, w.from, w.to).length), labels: W.map(w => fmtShort(w.from)), fmt: x => x + ' sess.', labelEvery: 2, color: COLOR })}
      <p class="eyebrow">Dias com treino · 12 semanas</p>${heat(cells, [1, 2, 3, 4, 5, 6, 0].map(d => WD_LETTER[d]))}
    </details>`;
}

function library() {
  const ready = exercisesReady();
  if (!ready) { loadExercises().then(rr).catch(() => {}); return card('', '<p class="muted sm">Carregando biblioteca…</p>'); }
  const hits = searchExercises(view.q, state.customExercises, 200);
  return card('Biblioteca', `<div class="search-in">${icon('search', 16)}<input type="search" placeholder="Buscar exercício" value="${esc(view.q)}" data-act="input:libq" id="libq" autocomplete="off"></div>
    <p class="muted xs">${ready.list.length} exercícios essenciais${state.customExercises.length ? ` + ${state.customExercises.length} personalizado(s)` : ''}</p>
    <div class="plist lib">${hits.map(e => `<${e.custom ? 'button data-act="customex" data-id="' + esc(e.id) + '"' : 'div'} class="pi"><span class="pi-b"><b>${esc(e.name)}${e.custom ? ' <span class="tag k-strength">personalizado</span>' : ''}</b><span>${esc(e.muscle || '—')} · ${esc((e.equipment || []).join(', ') || '—')}</span></span></${e.custom ? 'button' : 'div'}>`).join('') || '<p class="muted sm">Nenhum exercício encontrado.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="customex" data-id="">${icon('plus', 14)} Personalizado</button>`, cls: 'list' });
}

export function render() {
  const body = { treinar: train, fichas, historico: history, evolucao: evolution, biblioteca: library }[view.tab]();
  return pageHead('Musculação', '')
    + `<nav class="seg seg-fit" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="${view.tab === k ? 'on' : ''}" data-act="stab" data-k="${k}">${l}</button>`).join('')}</nav>`
    + body;
}

addEventListener('pd:exchart', e => { view.tab = 'evolucao'; view.ex = e.detail; go('musculacao'); });
on({
  trainday: el => { const t = today(), it = dayView(state, t).items.find(i => i.id === el.dataset.id); if (it) openSession(t, it); },
  trainficha: el => {
    const f = templatesFor('strength').find(x => x.id === el.dataset.id);
    if (!f) return;
    const t = today(), from = pendingThisWeek(state, f.id, t);
    if (!from || getDraft(linkKey(from, f.id))) return startTemplate(f);
    // O treino está pendente em outro dia da semana: mover evita que ele continue pendente lá.
    openSheet('Mover para hoje?', `<p class="muted">“${esc(f.name)}” está no planejamento de ${esc(fmtFull(from).toLowerCase())}. Mover muda só esta semana.</p>`, {
      submitLabel: 'Mover para hoje',
      secondary: '<button type="button" class="btn ghost" id="as-extra">Fazer como extra</button>',
      onOpen: () => { $('#as-extra').onclick = () => startTemplate(f); },
      onSubmit: async () => { const it = await moveItem(from, t, f.id); closeSheet(true); openSession(t, it); return false; },
    });
  },
  trainresume: el => resumeSession(el.dataset.k),
  traindrop: async el => {
    if (!await confirmSheet('Descartar treino em andamento?', 'As séries anotadas e ainda não salvas serão apagadas.', 'Descartar', true)) return;
    dropDraft(el.dataset.k); rr(); toast('Treino descartado');
  },
  stab: el => { view.tab = el.dataset.k; rr(); },
  ficha: el => editStrength(el.dataset.id),
  newstr: () => openSessionRecord(null),
  editstr: el => { const s = state.strength.find(x => x.id === el.dataset.id); if (s) openSessionRecord(s); },
  exsel: el => { view.ex = el.value; rr(); },
  libq: el => { view.q = el.value; rr(); const i = document.getElementById('libq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } },
  customex: el => editCustomExercise(state.customExercises.find(x => x.id === el.dataset.id) || null),
});
