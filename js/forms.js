/* Registros detalhados (opcionais) abertos a partir do Hoje ou das abas:
   sessão de musculação, corrida, refeição e hidratação. Nada aqui é obrigatório para
   a conclusão rápida, e nada do planejado é convertido em dado realizado. */
import { state, saveRecord, setDone, deleteRecord, restoreRecord, setNote, addWater, setWater, saveWaterGoal, waterGoalNow, saveSettings, templatesFor } from './store.js';
import { dayView, linkKey, findLinked, previousSets, previousFor, exKey, SET_TYPES, isPrepSet, RUN_TYPES, BLOCK_TYPES, isRealSet } from './model.js';
import { esc, today, isValidDate, parseDuration, fmtDuration, parseNum, fmtPace, fmtShort, num, uid, liters, fmtFull } from './util.js';
import { openSheet, field, inp, area, toast, $, $$, confirmSheet, closeSheet, icon, TIME_MASK } from './ui.js';
import { loadExercises, searchExercises, loadTaco, findFood, nutrientTotals, MAIN_NUTRIENTS, TIMED_EXERCISES, TACO_CITATION } from './catalog.js';
import { go } from './nav.js';
import { draftKey, getDraft, putDraft, dropDraft } from './draft.js';
import { mountRest } from './rest.js';

const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- textos de planejamento ---------- */
export const repsText = s => s.reps == null ? '' : s.repsMax != null && s.repsMax > s.reps ? `${s.reps}–${s.repsMax}` : `${s.reps}`;
export const setPlanText = s => [s.sec != null ? s.sec + ' s' : repsText(s) ? repsText(s) + ' rep' : '', s.load != null ? num(s.load, 2) + ' kg' : ''].filter(Boolean).join(' × ') || 'livre';
export function blockText(b) {
  const one = [b.distM ? (b.distM >= 1000 ? num(b.distM / 1000, 2) + ' km' : b.distM + ' m') : '', b.durSec ? fmtDuration(b.durSec) : ''].filter(Boolean).join(' / ');
  const rec = b.rec ? ` · rec. ${[b.rec.distM ? b.rec.distM + ' m' : '', b.rec.durSec ? fmtDuration(b.rec.durSec) : ''].filter(Boolean).join(' / ')}` : '';
  return `${BLOCK_TYPES[b.type] || ''}: ${b.reps > 1 ? b.reps + ' × ' : ''}${one}${b.paceSec ? ' @ ' + fmtPace(b.paceSec) + '/km' : ''}${rec}${b.note ? ' — ' + b.note : ''}`;
}

/* ---------- busca de exercícios (embutida em folhas) ---------- */
export function exSearchHTML(key = 'exs') {
  return `<div class="exsearch" id="${key}"><div class="search-in">${icon('search', 16)}<input type="search" placeholder="Buscar exercício" autocomplete="off" data-exq></div><div class="exs-res" data-exres></div></div>`;
}
export function wireExSearch(root, onPick) {
  const q = $('[data-exq]', root), res = $('[data-exres]', root);
  const draw = () => {
    const hits = searchExercises(q.value, state.customExercises, q.value ? 30 : 12);
    res.innerHTML = hits.map(e => `<button type="button" class="exr" data-exid="${esc(e.id)}"><b>${esc(e.name)}</b><span>${esc(e.muscle || '')}${e.equipment && e.equipment.length ? ' · ' + esc(e.equipment.join(', ')) : ''}${e.custom ? ' · personalizado' : ''}</span></button>`).join('') || '<p class="muted sm">Nenhum exercício encontrado. Crie um personalizado na Biblioteca.</p>';
    $$('[data-exid]', res).forEach(b => b.onclick = () => { const e = hits.find(x => x.id === b.dataset.exid); q.value = ''; res.innerHTML = ''; onPick(e); });
  };
  q.addEventListener('input', draw);
  q.addEventListener('focus', () => { if (!q.value) draw(); });
  loadExercises().catch(() => { res.innerHTML = '<p class="form-err">Biblioteca indisponível offline. Abra o app com internet uma vez.</p>'; });
}

/* ---------- sessão de musculação ---------- */
const newSet = () => ({ id: uid(), type: 'normal', pReps: null, pRepsMax: null, pLoad: null, reps: null, load: null, done: false });
const toLog = exercises => (exercises || []).map(e => ({ id: e.id || uid(), ex: e.ex || null, name: e.name, muscle: e.muscle || '', sets: (e.sets || []).map(s => ({ id: s.id || uid(), type: s.type || 'normal', pReps: s.reps ?? null, pRepsMax: s.repsMax ?? null, pLoad: s.load ?? null, ...(s.sec != null ? { pSec: s.sec } : {}), reps: null, load: null, done: false })) }));
const hasRealSets = r => !!r && Array.isArray(r.log) && r.log.some(e => e.sets.some(isRealSet));
const isTimed = e => TIMED_EXERCISES.has(e.ex);
const inputNum = x => x == null || Number.isNaN(x) ? '' : String(x).replace('.', ',');

/* Abre a sessão vinculada ao item planejado do dia (ou cria em memória a partir da ficha). */
export function openSession(date, it, { editable = true } = {}) {
  const rec = findLinked(state.strength, date, it.id);
  const link = linkKey(date, it.id);
  let draft = editable ? getDraft(link) : null;
  // Um registro mais recente e com séries (ex.: vindo da sincronização) prevalece sobre o rascunho.
  if (draft && hasRealSets(rec) && rec._u > draft.at) { dropDraft(link); draft = null; }
  const base = draft ? draft.r : rec ? clone(rec) : { id: '', date, name: it.title, groups: [...(it.groups || [])], exercises: '', minutes: null, notes: '', link };
  if (!Array.isArray(base.log) || !base.log.length) base.log = toLog(it.exercises);
  sessionSheet(base, { planned: it, editable, isDone: !!dayView(state, date).done[it.id], keep: editable });
}
/* Sessão do histórico ou registro extra (sem alterar as metas planejadas) */
export function openSessionRecord(rec = null) {
  if (!rec) return openExtra({ name: '', groups: [], log: [] });
  const base = clone(rec);
  if (!Array.isArray(base.log)) base.log = [];
  sessionSheet(base, { editable: true });
}
/* Treino avulso a partir de uma ficha, feito hoje mesmo fora do dia planejado. */
export const startTemplate = t => openExtra({ name: t.name, groups: [...(t.groups || [])], log: toLog(t.exercises) });
const openExtra = base => sessionSheet({ id: uid(), date: today(), exercises: '', minutes: null, notes: '', link: null, ...base }, { extra: true, keep: true });
/* Retoma um treino em andamento guardado neste aparelho. */
export function resumeSession(key) {
  const d = getDraft(key);
  if (!d) return;
  if (!d.r.link) return sessionSheet(d.r, { extra: true, keep: true });
  const [date, itemId] = key.split('|');
  const it = dayView(state, date).items.find(i => i.id === itemId);
  if (it) openSession(date, it);
  else sessionSheet(d.r, { keep: true }); // o item saiu do planejamento: o treino feito continua acessível
}

/* keep: guarda o andamento a cada toque; sem ele, fechar com alterações pede confirmação. */
function sessionSheet(r, { planned = null, editable = true, extra = false, isDone = false, keep = false } = {}) {
  const log = r.log;
  const dis = editable ? '' : 'disabled';
  const prevCache = new Map();
  const prevOf = e => { const k = exKey(e) + '|' + r.date; if (!prevCache.has(k)) prevCache.set(k, previousSets(state, exKey(e), r.date)); return prevCache.get(k); };
  const prevSet = (e, si) => previousFor(prevOf(e), e.sets, si);
  const prevText = (s, timed) => [s.load != null ? num(s.load, 2) + ' kg' : '', timed ? (s.sec != null ? s.sec + ' s' : '') : s.reps != null ? (s.load != null ? s.reps : s.reps + ' rep') : ''].filter(Boolean).join(' × ');
  const planText = e => {
    const out = [];
    for (const s of e.sets) {
      if (s.pReps == null && s.pLoad == null && s.pSec == null) continue;
      const t = (s.type === 'warmup' ? 'aquec. ' : s.type === 'feeder' ? 'feeder ' : '') + setPlanText({ reps: s.pReps, repsMax: s.pRepsMax, load: s.pLoad, sec: s.pSec });
      if (out.length && out[out.length - 1].t === t) out[out.length - 1].n++; else out.push({ t, n: 1 });
    }
    return out.map(x => `${x.n}× ${x.t}`).join(' · ');
  };
  const setName = (e, si) => { const s = e.sets[si]; return s.type === 'warmup' ? 'A' : s.type === 'feeder' ? 'FD' : s.type === 'failure' ? 'F' : String(si + 1 - e.sets.slice(0, si).filter(isPrepSet).length); };
  const setRow = (e, ei, s, si) => {
    const timed = isTimed(e);
    const pv = prevSet(e, si), pt = pv ? prevText(pv, timed) : '';
    const who = `${esc(e.name)}, série ${si + 1}`;
    return `<div class="set${s.type === 'warmup' ? ' warm' : s.type === 'feeder' ? ' feed' : ''}${s.done ? ' on' : ''}" data-ei="${ei}" data-si="${si}">
      <span class="set-t" title="${SET_TYPES[s.type]}">${setName(e, si)}</span>
      ${pt && editable ? `<button type="button" class="set-p" data-f="prev" aria-label="Repetir o último: ${esc(pt)}. ${who}">${esc(pt)}</button>` : `<span class="set-p">${esc(pt) || '–'}</span>`}
      <input class="set-i" data-f="load" inputmode="decimal" autocomplete="off" placeholder="kg" value="${inputNum(s.load)}" ${dis} aria-label="Peso usado (kg). ${who}">
      ${timed ? `<input class="set-i" data-f="sec" inputmode="numeric" autocomplete="off" placeholder="seg" value="${inputNum(s.sec)}" ${dis} aria-label="Tempo feito (segundos). ${who}">` : `<input class="set-i" data-f="reps" inputmode="numeric" autocomplete="off" placeholder="rep" value="${inputNum(s.reps)}" ${dis} aria-label="Repetições feitas. ${who}">`}
      <button type="button" class="check sm${s.done ? ' on' : ''}" data-f="done" ${dis} role="checkbox" aria-checked="${s.done}" aria-label="Série feita. ${who}">${icon('check', 15, 2.6)}</button>
    </div>`;
  };
  const exBlock = (e, ei) => {
    const plan = planText(e), pv = prevOf(e);
    return `<section class="exb" data-ei="${ei}">
      <div class="exb-h"><div><b>${esc(e.name)}</b>${e.muscle ? `<span class="muted sm"> · ${esc(e.muscle)}</span>` : ''}${plan ? `<p class="muted sm" data-plan>Planejado: ${esc(plan)}</p>` : ''}</div>
      ${editable ? `<button type="button" class="icon-btn sm" data-rmex="${ei}" aria-label="Remover ${esc(e.name)} desta sessão">${icon('trash', 15)}</button>` : ''}</div>
      <div class="set head"><span>Série</span><span>${pv ? 'Último ' + fmtShort(pv.date) : 'Último'}</span><span>Peso</span><span>${isTimed(e) ? 'Seg' : 'Rep'}</span><span>Feita</span></div>
      ${e.sets.map((s, si) => setRow(e, ei, s, si)).join('')}
      ${editable ? `<button type="button" class="linkbtn" data-addset="${ei}">${icon('plus', 13)} Série</button>` : ''}
    </section>`;
  };
  const progress = () => { const all = log.flatMap(e => e.sets); return all.length ? `${all.filter(s => s.done).length} de ${all.length} séries feitas` : ''; };
  const body = () => `
    ${planned ? `<p class="muted sm">${esc(fmtFull(r.date))}${planned.desc ? ' · ' + esc(planned.desc) : ''}</p>` : `<div class="grid2">${field('Data', inp('date', r.date, 'type="date" required'))}${field('Treino', inp('name', r.name, 'maxlength="100" placeholder="ex.: Treino A" required'))}</div>`}
    ${extra && !log.length && templatesFor('strength').length ? field('Copiar exercícios de uma ficha', `<select data-copyficha><option value="">—</option>${templatesFor('strength').map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select>`) : ''}
    <p class="set-prog" id="set-prog" aria-live="polite">${progress()}</p>
    ${log.some(e => e.sets.some(s => s.type === 'feeder')) ? '<p class="legend">A = aquecimento · FD = feeder · F = até a falha</p>' : ''}
    <div id="exlist">${log.map(exBlock).join('') || '<p class="muted sm">Nenhum exercício nesta sessão.</p>'}</div>
    ${editable ? `<details class="addex"><summary>${icon('plus', 14)} Adicionar exercício</summary>${exSearchHTML()}</details>` : ''}
    ${r.exercises ? `<p class="muted sm">Registro anterior: ${esc(r.exercises)}</p>` : ''}
    <div class="grid2">${field('Duração (min)', inp('minutes', r.minutes ?? '', `inputmode="numeric" placeholder="Opcional" ${dis}`))}<div></div></div>
    ${field('Observação', area('notes', r.notes, `maxlength="1000" placeholder="Opcional" ${dis}`))}`;
  const readBack = f => {
    if (f.date) r.date = f.date.value;
    if (f.name) r.name = f.name.value.trim();
    r.minutes = f.minutes.value; r.notes = f.notes.value;
  };
  let original = '', warned = false, rest = null;
  // Descanso: começa uma vez por série concluída e não aparece depois da última.
  // Guarda a própria série: os ids só são únicos dentro de cada exercício.
  const rested = new Set(log.flatMap(e => e.sets).filter(s => s.done));
  let resting = null;
  const startRest = s => {
    rested.add(s); resting = s;
    if (!rest) return;
    if (log.some(e => e.sets.some(x => !x.done))) rest.start(); else rest.stop();
  };
  const snapshot = f => { readBack(f); return JSON.stringify(r, (k, v) => Number.isNaN(v) ? 'inválido' : v); };
  const changed = f => {
    $('#set-prog', f).textContent = progress();
    readBack(f);
    if (keep && !putDraft(r) && !warned) { warned = true; toast('Não foi possível guardar o andamento. Salve o treino antes de sair.', { kind: 'err' }); }
  };
  const rerender = f => { const b = $('.sheet-b', f), y = b.scrollTop; b.innerHTML = body() + '<p class="form-err" role="alert"></p>'; b.scrollTop = y; wire(f); changed(f); };
  const wire = f => {
    $$('.set[data-ei]', f).forEach(el => {
      const e = log[+el.dataset.ei], si = +el.dataset.si, s = e.sets[si];
      const timed = isTimed(e), goal = timed ? 'sec' : 'reps';
      const c = $('[data-f=done]', el), pv = $('[data-f=prev]', el);
      const setDoneUI = on => { s.done = on; c.classList.toggle('on', on); c.setAttribute('aria-checked', String(on)); el.classList.toggle('on', on); };
      // Repete a última execução só por toque da pessoa, e sempre visível nos campos.
      const usePrev = () => {
        const p = prevSet(e, si);
        if (!p) return;
        s.load = p.load; if (timed) { if (p.sec != null) s.sec = p.sec; } else s.reps = p.reps;
        $$('input[data-f]', el).forEach(x => { x.value = inputNum(s[x.dataset.f]); });
      };
      $$('input[data-f]', el).forEach(x => {
        x.addEventListener('focus', () => x.select());
        x.addEventListener('input', () => {
          s[x.dataset.f] = parseNum(x.value);
          if (x.value.trim()) setDoneUI(true);
          else if (s.load == null && s.reps == null && s.sec == null) setDoneUI(false);
          changed(f);
        });
        // Ao digitar, a série termina quando as repetições (ou o tempo) são confirmadas.
        if (x.dataset.f === goal) x.addEventListener('change', () => { if (s.done && !rested.has(s)) startRest(s); });
      });
      if (pv) pv.onclick = () => { usePrev(); setDoneUI(true); changed(f); if (!rested.has(s)) startRest(s); };
      if (c) c.onclick = () => {
        if (!s.done && s.load == null && s.reps == null && s.sec == null) usePrev();
        setDoneUI(!s.done); changed(f);
        if (s.done) startRest(s); else { rested.delete(s); if (rest && resting === s) rest.stop(); }
      };
    });
    $$('[data-addset]', f).forEach(b => b.onclick = () => { readBack(f); log[+b.dataset.addset].sets.push(newSet()); rerender(f); });
    $$('[data-rmex]', f).forEach(b => b.onclick = () => { readBack(f); log.splice(+b.dataset.rmex, 1); rerender(f); });
    const cf = $('[data-copyficha]', f);
    if (cf) cf.onchange = () => { const fi = templatesFor('strength').find(x => x.id === cf.value); if (fi) { readBack(f); log.push(...toLog(fi.exercises)); if (!r.name) { r.name = fi.name; f.name.value = fi.name; } r.groups = [...(fi.groups || [])]; rerender(f); } };
    if (f.date) f.date.onchange = () => { readBack(f); if (isValidDate(r.date)) rerender(f); };
    if (f.name) f.name.oninput = () => changed(f);
    f.minutes.oninput = f.notes.oninput = () => changed(f);
    const sb = $('.exsearch', f);
    if (sb) wireExSearch(sb, e => { readBack(f); log.push({ id: uid(), ex: e.id, name: e.name, muscle: e.muscle || '', sets: [newSet()] }); rerender(f); });
  };
  loadExercises().catch(() => {});
  openSheet(extra ? 'Registrar sessão' : esc(r.name || 'Sessão'), body(), {
    screen: true,
    cancelLabel: keep ? 'Continuar depois' : 'Cancelar',
    submitLabel: planned && !isDone ? 'Salvar e concluir' : 'Salvar treino',
    isDirty: keep || !editable ? undefined : f => snapshot(f) !== original,
    onSubmit: editable ? async f => {
      readBack(f);
      if (!isValidDate(r.date)) return 'Informe uma data válida.';
      if (!r.name) return 'Informe o nome do treino.';
      for (const e of log) for (const s of e.sets) {
        if (Number.isNaN(s.load) || (s.load != null && (s.load < 0 || s.load > 2000))) return `${e.name}: peso inválido.`;
        if (Number.isNaN(s.sec) || (s.sec != null && (s.sec < 1 || s.sec > 3600 || !Number.isInteger(s.sec)))) return `${e.name}: use o tempo em segundos inteiros, de 1 a 3600.`;
        if (Number.isNaN(s.reps) || (s.reps != null && (s.reps < 0 || s.reps > 1000 || !Number.isInteger(s.reps)))) return `${e.name}: repetições inválidas.`;
      }
      const minutes = parseNum(r.minutes);
      if (Number.isNaN(minutes) || (minutes != null && (minutes <= 0 || minutes > 600))) return 'Duração inválida.';
      const out = { ...r, minutes: minutes != null ? Math.round(minutes) : null, notes: String(r.notes || '').trim(), log, quick: false };
      await saveRecord('strength', out);
      // O andamento só é apagado depois que a gravação deu certo.
      if (rest) rest.stop();
      if (keep) { dropDraft(draftKey(r)); dispatchEvent(new Event('pd:render')); }
      const first = log.find(e => e.sets.some(s => isRealSet(s) && !isPrepSet(s)));
      const blank = log.reduce((n, e) => n + e.sets.filter(s => s.done && !isRealSet(s)).length, 0);
      toast((planned && !isDone ? 'Treino salvo e concluído' : 'Treino salvo') + (blank ? ` · ${blank} série${blank > 1 ? 's' : ''} sem valores fora do gráfico` : ''),
        first ? { action: { label: 'Ver gráfico', fn: () => dispatchEvent(new CustomEvent('pd:exchart', { detail: exKey(first) })) } } : {});
    } : null,
    secondary: r.id && !planned && !extra ? `<button type="button" class="icon-btn danger" id="del-rec" aria-label="Excluir registro">${icon('trash', 19)}</button>` : '',
    onOpen: f => {
      if (keep && r.date === today()) rest = mountRest(f, draftKey(r));
      wire(f);
      // Enter no teclado não encerra o treino por engano.
      f.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } });
      original = snapshot(f);
      const d = $('#del-rec'); if (d) d.onclick = () => removeRecord('strength', r.id);
      // Ao sair sem salvar, a tela de trás passa a mostrar o treino em andamento.
      if (keep) $$('[data-close]', f).forEach(b => b.addEventListener('click', () => { dispatchEvent(new Event('pd:render')); if (getDraft(draftKey(r))) toast('Treino guardado. Continue em Musculação → Treinar.'); }));
    },
  });
}

/* ---------- corrida ---------- */
export function openRunLog(date, it, { editable = true } = {}) {
  const rec = findLinked(state.runs, date, it.id);
  const r = rec ? clone(rec) : { id: '', date, title: it.title, type: it.type || null, km: null, sec: null, hr: null, rpe: null, notes: '', link: linkKey(date, it.id), plannedKm: it.km ?? null, plannedPace: it.pace ?? null };
  runSheet(r, { planned: it, editable, isDone: !!dayView(state, date).done[it.id] });
}
export function openRunForm(rec = null) {
  const r = rec ? clone(rec) : { id: '', date: today(), title: '', type: 'rodagem_leve', km: null, sec: null, hr: null, rpe: null, notes: '', link: null };
  runSheet(r, { editable: true, extra: !rec });
}
export function runSheet(r, { planned = null, editable = true, extra = false, isDone = false, intro = '', onReady, onSaved }) {
  const dis = editable ? '' : 'disabled';
  const plan = planned ? `<div class="plan-box"><b>${esc(RUN_TYPES[planned.type] || planned.title)}</b><span>${[planned.km ? 'Distância planejada ' + num(planned.km, 2) + ' km' : '', planned.pace ? 'ritmo-alvo ' + fmtPace(planned.pace) + '/km' : ''].filter(Boolean).join(' · ') || 'Sem distância ou ritmo definidos'}</span>${(planned.blocks || []).map(b => `<span>${esc(blockText(b))}</span>`).join('')}${planned.notes ? `<span>${esc(planned.notes)}</span>` : ''}</div>` : '';
  openSheet(extra ? 'Registrar corrida' : esc(r.title || 'Corrida'), `
    ${intro}${plan}
    ${!planned ? `<div class="grid2">${field('Data', inp('date', r.date, 'type="date" required'))}${field('Tipo', `<select name="type">${Object.entries(RUN_TYPES).map(([k, l]) => `<option value="${k}" ${r.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}</div>${field('Nome', inp('title', r.title, 'maxlength="100" placeholder="Opcional"'))}` : ''}
    <p class="eyebrow">Realizado</p>
    <div class="grid2">${field('Distância (km)', inp('km', r.km ?? '', `inputmode="decimal" placeholder="ex.: 5,2" ${dis}`))}${field('Tempo total', inp('time', r.sec ? fmtDuration(r.sec) : '', `${TIME_MASK} placeholder="ex.: 28:30" ${dis}`))}</div>
    <p class="calc muted sm" id="pace-out"></p>
    <div class="grid2">${field('FC média (bpm)', inp('hr', r.hr ?? '', `inputmode="numeric" placeholder="Opcional" ${dis}`))}${field('Esforço percebido', `<select name="rpe" ${dis}><option value="">Opcional</option>${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option ${r.rpe === n ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}</div>
    ${field('Observação', area('notes', r.notes, `maxlength="1000" placeholder="Opcional" ${dis}`))}`, {
    submitLabel: planned && !isDone ? 'Salvar e concluir' : 'Salvar',
    secondary: r.id && !planned && !intro ? `<button type="button" class="btn ghost danger" id="del-rec">Excluir</button>` : '',
    onOpen: f => {
      const upd = () => { const km = parseNum(f.km.value), s = parseDuration(f.time.value); $('#pace-out').textContent = km > 0 && s > 0 ? `Ritmo calculado: ${fmtPace(s / km)} /km` : ''; };
      f.km.addEventListener('input', upd); f.time.addEventListener('input', upd); upd();
      const d = $('#del-rec'); if (d) d.onclick = () => removeRecord('runs', r.id);
      if (onReady) onReady(f);
    },
    onSubmit: editable ? async (f, fd) => {
      const date = planned ? r.date : fd.get('date');
      if (!isValidDate(date)) return 'Informe uma data válida.';
      const km = parseNum(fd.get('km')), sec = parseDuration(fd.get('time')), hr = parseNum(fd.get('hr'));
      if (Number.isNaN(km) || (km != null && (km <= 0 || km > 400))) return 'Distância inválida.';
      if (Number.isNaN(sec) || (sec != null && (sec <= 0 || sec > 86400))) return 'Tempo inválido. Use mm:ss ou h:mm:ss, até 24 horas.';
      if (Number.isNaN(hr) || (hr != null && (hr < 30 || hr > 250))) return 'Frequência cardíaca inválida (30 a 250 bpm).';
      if (!planned && !r.link && km == null) return 'Informe a distância realizada.';
      const out = { ...r, date, km, sec, hr: hr != null ? Math.round(hr) : null, rpe: fd.get('rpe') ? +fd.get('rpe') : null, notes: String(fd.get('notes') || '').trim(), quick: false };
      if (!planned) { out.type = fd.get('type'); out.title = String(fd.get('title') || '').trim() || RUN_TYPES[out.type]; }
      await saveRecord('runs', out);
      toast(planned && !isDone ? 'Corrida salva e concluída' : 'Corrida salva');
      if (onSaved) onSaved(out);
    } : null,
  });
}

/* ---------- refeição ---------- */
export function openMealDetail(date, it, { editable = true, showPlanLink = true } = {}) {
  const v = dayView(state, date);
  const done = !!v.done[it.id];
  const note = (v.notes || {})[it.id] || '';
  const foods = it.foods || [];
  const html = `<p class="muted sm">${esc(fmtFull(date))}${it.time ? ' · ' + esc(it.time) : ''}</p>
    ${foods.length ? `<div class="foods">${foods.map(f => `<div class="food-r"><span>${esc(f.name || f.food)}</span><b>${num(f.g, 1)} g</b></div>`).join('')}</div><div id="meal-tot" class="tot muted sm">Calculando…</div>` : it.desc ? `<p>${esc(it.desc)}</p>` : '<p class="muted sm">Sem alimentos descritos.</p>'}
    ${foods.length && it.desc ? `<p class="muted sm">${esc(it.desc)}</p>` : ''}
    ${field('Observação (opcional)', area('note', note, `maxlength="400" placeholder="ex.: troquei o arroz por batata" ${editable ? '' : 'disabled'}`))}
    ${showPlanLink ? `<button type="button" class="linkbtn" id="edit-meal-plan">${icon('edit', 13)} Editar o plano alimentar</button>` : ''}`;
  openSheet(esc(it.title), html, {
    submitLabel: done ? 'Salvar' : 'Salvar e concluir',
    onOpen: () => {
      const link = $('#edit-meal-plan');
      if (link) link.onclick = () => { closeSheet(true); go('alimentacao'); };
      if (foods.length) loadTaco().then(() => { const el = $('#meal-tot'); if (el) el.innerHTML = totalsHTML(foods); }).catch(() => { const el = $('#meal-tot'); if (el) el.textContent = 'Valores nutricionais indisponíveis offline.'; });
    },
    onSubmit: editable ? async (f, fd) => {
      const n = String(fd.get('note') || '').trim();
      if (n !== note) await setNote(date, it.id, n);
      if (!done) await setDone(date, it.id, true);
      toast(done ? 'Observação salva' : `${it.title} concluído`);
    } : null,
  });
}
export function totalsHTML(foods) {
  const { totals, unknown } = nutrientTotals(foods);
  const parts = MAIN_NUTRIENTS.map(([k, l, u]) => { const t = totals[k]; return `<span><b>${t.any ? num(t.value, k === 'energia_kcal' ? 0 : 1) : '–'}${t.any && t.partial ? '*' : ''}</b> ${u === 'kcal' ? 'kcal' : u + ' ' + l.toLowerCase()}</span>`; }).join('');
  const partial = MAIN_NUTRIENTS.some(([k]) => totals[k].partial);
  return `<div class="tot-g">${parts}</div>${partial ? `<p class="muted xs">* total parcial: há valores indisponíveis na TACO (traço, NA ou não analisado)${unknown ? ' ou alimentos sem quantidade' : ''}; não foram tratados como zero.</p>` : ''}<p class="muted xs">Fonte: TACO 4ª ed. (NEPA/UNICAMP, 2011), por quantidade da parte comestível.</p>`;
}

/* ---------- hidratação ---------- */
export function openWaterAmount(date) {
  openSheet('Adicionar água', `${field('Quantidade (ml)', inp('ml', '', 'inputmode="numeric" placeholder="ex.: 330" required'), 'Use um valor negativo para corrigir (ex.: -250).')}`, {
    submitLabel: 'Adicionar',
    onSubmit: async (f, fd) => {
      const ml = parseNum(fd.get('ml'));
      if (ml == null || Number.isNaN(ml) || ml === 0 || Math.abs(ml) > 5000) return 'Informe uma quantidade entre -5000 e 5000 ml.';
      const before = dayView(state, date).water || 0;
      await addWater(date, Math.round(ml));
      toast(`${ml > 0 ? '+' : ''}${Math.round(ml)} ml`, { undo: () => setWater(date, before) });
    },
  });
}
export function editWaterSettings() {
  const g = waterGoalNow();
  const btns = (state.settings.waterButtons && state.settings.waterButtons.length ? state.settings.waterButtons : [250, 500]).join(', ');
  openSheet('Hidratação', `${field('Meta diária (litros)', inp('goal', g ? num(g, 2) : '', 'inputmode="decimal" placeholder="ex.: 3,5"'), 'Use 0 para não acompanhar.')}
    ${field('Botões rápidos (ml)', inp('btns', btns, 'inputmode="numeric" placeholder="ex.: 250, 500"'), 'Até 3 valores, separados por vírgula.')}`, {
    onSubmit: async (f, fd) => {
      const v = parseNum(fd.get('goal'));
      if (v == null || Number.isNaN(v) || v < 0 || v > 15) return 'Informe uma meta entre 0 e 15 litros.';
      const b = String(fd.get('btns') || '').split(/[,;\s]+/).filter(Boolean).map(Number);
      if (!b.length || b.length > 3 || b.some(x => !Number.isInteger(x) || x <= 0 || x > 3000)) return 'Botões: de 1 a 3 valores inteiros entre 1 e 3000 ml.';
      await saveSettings({ waterButtons: b });
      if (Math.abs(v - g) > 1e-9) { const from = await saveWaterGoal(v); toast(`Meta de ${num(v, 2)} L a partir de ${from === today() ? 'hoje' : fmtShort(from)}`); }
      else toast('Hidratação atualizada');
    },
  });
}

async function removeRecord(store, id) {
  const rec = state[store].find(x => x.id === id);
  closeSheet(true);
  const ok = await confirmSheet('Excluir registro?', rec && rec.link ? `O registro de ${fmtShort(rec.date)} será excluído e a atividade planejada voltará a ficar pendente.` : 'Este registro será excluído do histórico.', 'Excluir', true);
  if (!ok) return;
  const removed = await deleteRecord(store, id);
  toast('Registro excluído', { undo: () => restoreRecord(store, removed) });
}
