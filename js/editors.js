/* Editores manuais do planejamento, nas áreas específicas de cada modalidade.
   Salvam na fonte vigente (rotina semanal ou planejamento importado), sempre a partir
   de hoje (se o dia não começou) ou de amanhã: o passado nunca é reescrito. */
import { state, saveTemplates, templatesFor, sourceFor, saveDayOverride, resetDay, saveCustomExercise } from './store.js';
import { dayView, ALL_DAYS, byTime, SET_TYPES, isPrepSet, RUN_TYPES, BLOCK_TYPES, normalizeBlock } from './model.js';
import { esc, uid, today, fmtFull, fmtShort, parseNum, parsePace, fmtPace, splitList, num, parseDuration, fmtDuration } from './util.js';
import { openSheet, field, inp, area, dayChips, daysLabel, toast, $, $$, icon, confirmSheet, KIND_ICON, edHead, kebab, openMenu, setScreen, TIME_MASK, PACE_MASK } from './ui.js';
import { exSearchHTML, wireExSearch } from './forms.js';
import { loadTaco, tacoReady, searchFoods, findFood, muscleGroupOf, loadExercises, nutrientTotals, TIMED_EXERCISES } from './catalog.js';

const clone = o => JSON.parse(JSON.stringify(o));
const daysFrom = fd => fd.getAll('days').map(Number);
/* A comparação começa depois de ler o formulário inicial, incluindo valores
   vazios e dias na ordem exibida. NaN (entrada inválida) não equivale a null. */
export function trackDraft(read, value) {
  const snapshot = f => {
    read(f);
    return JSON.stringify(value(), (_, v) => Number.isNaN(v) ? '__invalid_number__' : v);
  };
  let initial;
  return { start: f => { initial = snapshot(f); }, changed: f => initial !== snapshot(f) };
}
const upsert = (arr, item) => { const i = arr.findIndex(x => x.id === item.id); if (i >= 0) arr[i] = item; else arr.push(item); };
async function commitTemplates(mod, mutate, msg) {
  const items = templatesFor(mod);
  mutate(items);
  const r = await saveTemplates(mod, items);
  toast(`${msg} · a partir de ${r.from === today() ? 'hoje' : fmtShort(r.from)}${r.layer ? ' (no planejamento importado)' : ''}`);
}
const delIcon = id => id ? `<button type="button" class="icon-btn danger" id="del-item" aria-label="Excluir">${icon('trash', 19)}</button>` : '';
const delBtn = id => id ? `<button type="button" class="btn ghost danger" id="del-item">Excluir</button>` : '';
function bindDelete(mod, id, label) {
  const b = $('#del-item');
  if (!b) return;
  b.onclick = async () => {
    const ok = await confirmSheet(`Excluir ${label}?`, 'Sai dos próximos dias do planejamento. O histórico é mantido.', 'Excluir', true);
    if (ok) await commitTemplates(mod, list => { const i = list.findIndex(x => x.id === id); if (i >= 0) list.splice(i, 1); }, 'Planejamento atualizado');
  };
}
const timeField = v => field('Horário (opcional)', inp('time', v || '', 'type="time"'));

/* ---------- Musculação: ficha (editor em tela cheia) ---------- */
const SET_BADGE = { warmup: 'A', failure: 'F' };
const SET_CYCLE = { warmup: 'normal', feeder: 'failure', normal: 'failure', failure: 'warmup' };
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const crumbOf = (area, mod) => `${area} <span>/</span> ${sourceFor(mod).layer ? 'Planejamento importado' : 'Planejamento'}`;
export function editStrength(id) {
  const src = templatesFor('strength').find(x => x.id === id);
  const s = src ? clone(src) : { id: '', name: '', groups: [], desc: '', time: '', days: [], exercises: [] };
  const exs = s.exercises;
  const ui = { open: exs.length ? 0 : -1, reorder: false, adding: !exs.length, notes: new Set() };
  // Feeder e série normal dividem a mesma numeração; o tipo de cada uma está no menu ⋮.
  const badge = (e, st, si) => SET_BADGE[st.type] || String(e.sets.slice(0, si + 1).filter(x => !SET_BADGE[x.type]).length);
  const goalCell = (e, st) => TIMED_EXERCISES.has(e.ex)
    ? `<input class="cell" data-k="sec" inputmode="numeric" value="${st.sec ?? ''}" placeholder="–" aria-label="Tempo planejado (segundos)">`
    : `<div class="rr"><input class="cell" data-k="reps" inputmode="numeric" value="${st.reps ?? ''}" placeholder="–" aria-label="Repetições (mínimo ou exato)"><span>a</span><input class="cell" data-k="repsMax" inputmode="numeric" value="${st.repsMax ?? ''}" placeholder="–" aria-label="Repetições (máximo da faixa, opcional)"></div>`;
  const setRow = (e, ei, st, si) => `<div class="sgrid" data-ei="${ei}" data-si="${si}">
      <button type="button" class="sbadge t-${st.type}" data-stype="${ei}:${si}" aria-label="Série ${si + 1}: ${SET_TYPES[st.type]}. Toque para alterar o tipo">${badge(e, st, si)}</button>
      <input class="cell" data-k="load" inputmode="decimal" value="${st.load ?? ''}" placeholder="–" aria-label="Carga planejada (kg)">
      ${goalCell(e, st)}
      ${kebab(`data-setmenu="${ei}:${si}"`, 'Opções da série')}
    </div>${st.note || ui.notes.has(st.id) ? `<div class="snote" data-ei="${ei}" data-si="${si}"><input data-k="note" value="${esc(st.note || '')}" maxlength="1000" placeholder="Observação da série"></div>` : ''}`;
  const exCard = (e, ei) => {
    if (ui.reorder) return `<div class="ecard exc mini"><div class="exc-t"><h3>${esc(e.name)}</h3><p>${plural(e.sets.length, 'série planejada', 'séries planejadas')}</p></div><div class="row g6"><button type="button" class="icon-btn sm" data-mv="${ei}:-1" aria-label="Subir" ${ei ? '' : 'disabled'}>${icon('up', 16)}</button><button type="button" class="icon-btn sm" data-mv="${ei}:1" aria-label="Descer" ${ei < exs.length - 1 ? '' : 'disabled'}>${icon('down', 16)}</button></div></div>`;
    if (ei !== ui.open) return `<button type="button" class="ecard exc mini" data-openex="${ei}"><span class="exc-t"><h3>${esc(e.name)}</h3><p>${plural(e.sets.length, 'série planejada', 'séries planejadas')}</p></span>${icon('right', 18)}</button>`;
    return `<section class="ecard exc" data-ei="${ei}">
      <div class="exc-h"><div class="exc-t"><h3>${esc(e.name)}</h3>${e.muscle ? `<p>${esc(e.muscle)}</p>` : ''}</div>${kebab(`data-exmenu="${ei}"`, 'Opções do exercício')}</div>
      <div class="sgrid head"><span>Série</span><span>Carga (kg)</span><span>${TIMED_EXERCISES.has(e.ex) ? 'Tempo (s)' : 'Repetições'}</span><span></span></div>
      ${e.sets.map((st, si) => setRow(e, ei, st, si)).join('')}
      <button type="button" class="btn addbtn" data-addset="${ei}">${icon('plus', 16, 2.2)} Adicionar série</button>
      <p class="legend">A = aquecimento · F = até a falha</p>
    </section>`;
  };
  const body = () => `
    ${edHead(s.name.trim() || (id ? 'Treino' : 'Novo treino'), crumbOf('Musculação', 'strength'))}
    <section class="ecard">
      ${field('Nome', inp('name', s.name, 'maxlength="100" required placeholder="ex.: Treino A"'))}
      <div class="field"><span>Dias da semana</span>${dayChips('days', s.days)}</div>
      ${field('Horário (opcional)', inp('time', s.time || '', 'type="time"'))}
    </section>
    <div class="sec-h"><h2>Exercícios</h2>${exs.length > 1 ? `<button type="button" class="tlink" data-reorder>${ui.reorder ? 'Concluir' : 'Reordenar'}</button>` : ''}</div>
    ${exs.map(exCard).join('') || '<p class="muted sm">Nenhum exercício. Adicione da biblioteca.</p>'}
    ${ui.adding && !ui.reorder ? `<section class="ecard addex">${exSearchHTML()}</section>` : ''}
    ${ui.reorder ? '' : `<button type="button" class="btn addbtn lg" data-addex>${icon('plus', 16, 2.2)} Adicionar exercício</button>`}
    <section class="ecard">${field('Observação do treino', area('desc', s.desc, 'maxlength="1000" placeholder="Opcional"'))}</section>`;
  const readBack = f => {
    s.name = f.name.value; s.days = [...f.querySelectorAll('input[name=days]:checked')].map(x => +x.value); s.time = f.time.value; s.desc = f.desc.value;
    $$('.sgrid[data-ei]', f).forEach(el => {
      const st = exs[+el.dataset.ei].sets[+el.dataset.si];
      $$('[data-k]', el).forEach(x => { st[x.dataset.k] = x.value.trim() === '' ? null : parseNum(x.value); });
    });
    $$('.snote', f).forEach(el => { exs[+el.dataset.ei].sets[+el.dataset.si].note = $('input', el).value.trim(); });
  };
  const rerender = f => { const b = $('.sheet-b', f), y = b.scrollTop; b.innerHTML = body() + '<p class="form-err" role="alert"></p>'; b.scrollTop = y; wire(f); };
  const at = v => v.split(':').map(Number);
  const wire = f => {
    f.name.addEventListener('input', () => { $('.ed-head h1', f).textContent = f.name.value.trim() || 'Novo treino'; });
    const rd = $('[data-reorder]', f); if (rd) rd.onclick = () => { readBack(f); ui.reorder = !ui.reorder; rerender(f); };
    $$('[data-openex]', f).forEach(b => b.onclick = () => { readBack(f); ui.open = +b.dataset.openex; rerender(f); });
    $$('[data-mv]', f).forEach(b => b.onclick = () => { const [ei, d] = at(b.dataset.mv); const j = ei + d; if (j < 0 || j >= exs.length) return; readBack(f); [exs[ei], exs[j]] = [exs[j], exs[ei]]; if (ui.open === ei) ui.open = j; else if (ui.open === j) ui.open = ei; rerender(f); });
    $$('[data-stype]', f).forEach(b => b.onclick = () => { readBack(f); const [ei, si] = at(b.dataset.stype); const st = exs[ei].sets[si]; st.type = SET_CYCLE[st.type] || 'normal'; rerender(f); });
    $$('[data-addset]', f).forEach(b => b.onclick = () => { readBack(f); const e = exs[+b.dataset.addset]; const last = e.sets[e.sets.length - 1]; e.sets.push(last ? { ...clone(last), id: uid(), note: '', type: isPrepSet(last) ? 'normal' : last.type } : { id: uid(), type: 'normal', reps: null, repsMax: null, load: null, note: '' }); rerender(f); });
    $$('[data-setmenu]', f).forEach(b => b.onclick = () => {
      readBack(f);
      const [ei, si] = at(b.dataset.setmenu), e = exs[ei], st = e.sets[si];
      openMenu(b, [
        ...Object.entries(SET_TYPES).map(([k, l]) => ({ label: l, on: st.type === k, fn: () => { st.type = k; rerender(f); } })),
        { label: st.note || ui.notes.has(st.id) ? 'Remover observação' : 'Observação', fn: () => { if (st.note || ui.notes.has(st.id)) { st.note = ''; ui.notes.delete(st.id); } else ui.notes.add(st.id); rerender(f); const n = $(`.snote[data-ei="${ei}"][data-si="${si}"] input`, f); if (n) n.focus(); } },
        { label: 'Duplicar série', fn: () => { e.sets.splice(si + 1, 0, { ...clone(st), id: uid() }); rerender(f); } },
        { label: 'Remover série', danger: true, fn: () => { e.sets.splice(si, 1); rerender(f); } },
      ]);
    });
    $$('[data-exmenu]', f).forEach(b => b.onclick = () => {
      readBack(f);
      const ei = +b.dataset.exmenu;
      openMenu(b, [
        ...(ei > 0 ? [{ label: 'Mover para cima', fn: () => { [exs[ei - 1], exs[ei]] = [exs[ei], exs[ei - 1]]; ui.open = ei - 1; rerender(f); } }] : []),
        ...(ei < exs.length - 1 ? [{ label: 'Mover para baixo', fn: () => { [exs[ei + 1], exs[ei]] = [exs[ei], exs[ei + 1]]; ui.open = ei + 1; rerender(f); } }] : []),
        { label: 'Remover exercício', danger: true, fn: () => { exs.splice(ei, 1); ui.open = Math.min(ui.open, exs.length - 1); rerender(f); } },
      ]);
    });
    const ax = $('[data-addex]', f); if (ax) ax.onclick = () => { readBack(f); ui.adding = !ui.adding; rerender(f); const q = $('[data-exq]', f); if (q) { q.focus(); q.scrollIntoView({ block: 'center' }); } };
    const es = $('.exsearch', f);
    if (es) wireExSearch(es, e => { readBack(f); exs.push({ id: uid(), ex: e.id, name: e.name, muscle: e.muscle || '', sets: [{ id: uid(), type: 'normal', reps: null, repsMax: null, load: null, note: '' }] }); ui.open = exs.length - 1; ui.adding = false; rerender(f); const c = $('.exc:not(.mini)', f); if (c) c.scrollIntoView({ block: 'start' }); });
  };
  const draft = trackDraft(readBack, () => s);
  openSheet(id ? 'Editar treino' : 'Novo treino', body(), {
    screen: true, submitLabel: 'Salvar treino', secondary: delIcon(id), isDirty: draft.changed,
    onOpen: f => { draft.start(f); wire(f); bindDelete('strength', id, 'treino'); },
    onSubmit: async f => {
      readBack(f);
      const name = s.name.trim();
      if (!name) return 'Informe o nome do treino.';
      if (!s.days.length) return 'Selecione ao menos um dia da semana.';
      for (const e of exs) for (const st of e.sets) {
        if ([st.reps, st.repsMax, st.load, st.sec].some(x => Number.isNaN(x))) return `${e.name}: use apenas números.`;
        if (st.reps != null && (st.reps < 1 || !Number.isInteger(st.reps))) return `${e.name}: repetições devem ser inteiros positivos.`;
        if (st.repsMax != null && (st.reps == null || st.repsMax < st.reps || !Number.isInteger(st.repsMax))) return `${e.name}: o máximo da faixa deve ser maior ou igual ao mínimo.`;
        if (st.load != null && st.load < 0) return `${e.name}: carga inválida.`;
        if (st.sec != null && (st.sec < 1 || st.sec > 3600 || !Number.isInteger(st.sec))) return `${e.name}: use o tempo em segundos inteiros, de 1 a 3600.`;
        if (st.sec != null) st.reps = st.repsMax = null;
      }
      const groups = [...new Set(exs.map(e => muscleGroupOf(e.muscle)).filter(Boolean))];
      await commitTemplates('strength', list => upsert(list, { ...s, id: s.id || uid(), name, groups: groups.length ? groups : s.groups, exercises: exs }), id ? 'Treino atualizado' : 'Treino criado');
    },
  });
  loadExercises().catch(() => {});
}

export function editCustomExercise(ex = null) {
  const e = ex || { id: '', name: '', muscle: '', equipment: [] };
  openSheet(ex ? 'Editar exercício personalizado' : 'Novo exercício personalizado', `
    ${field('Nome', inp('name', e.name, 'maxlength="100" required'))}
    ${field('Músculo principal', inp('muscle', e.muscle, 'maxlength="60" placeholder="ex.: Quadríceps" list="musc-list"'))}
    <datalist id="musc-list">${['Peitorais', 'Grande dorsal', 'Deltoide lateral', 'Bíceps braquial', 'Tríceps braquial', 'Quadríceps', 'Isquiotibiais', 'Glúteo máximo', 'Gastrocnêmio', 'Reto abdominal'].map(m => `<option>${m}</option>`).join('')}</datalist>
    ${field('Equipamento', inp('equipment', (e.equipment || []).join(', '), 'maxlength="100" placeholder="ex.: Máquina"'))}`, {
    onSubmit: async (f, fd) => {
      const name = String(fd.get('name') || '').trim();
      if (!name) return 'Informe o nome.';
      await saveCustomExercise({ ...e, name, muscle: String(fd.get('muscle') || '').trim(), equipment: splitList(fd.get('equipment')) });
      toast(ex ? 'Exercício atualizado' : 'Exercício criado');
    },
  });
}

/* ---------- Corrida (editor em tela cheia, com subtela de etapa) ---------- */
const distTxt = m => m >= 1000 ? `${num(m / 1000, 2)} km` : `${m} m`;
const measureTxt = (d, t) => [d ? distTxt(d) : '', t ? fmtDuration(t) : ''].filter(Boolean).join(' + ');
const stepSub = b => [measureTxt(b.distM, b.durSec), b.paceSec ? `${fmtPace(b.paceSec)}/km` : '', b.note].filter(Boolean).map(esc).join(' <span>/</span> ');
/* Sequência esquemática (não é escala de tempo): aquecimento/desaquecimento largos, tiros altos, recuperações baixas. */
export function runSequence(blocks) {
  const first = [], last = [];
  let total = 0;
  for (const b of blocks) {
    const count = b.reps + (b.rec ? b.reps - 1 : 0);
    const at = i => b.rec && i % 2 ? 'rec' : b.type;
    for (let i = 0; i < count && first.length < 24; i++) first.push(at(i));
    for (let i = Math.max(0, count - 12); i < count; i++) last.push(at(i));
    if (last.length > 12) last.splice(0, last.length - 12);
    total += count;
  }
  return { total, seq: total > 24 ? [...first.slice(0, 12), null, ...last] : first };
}
function runBars(blocks) {
  const { seq, total } = runSequence(blocks);
  if (!total) return '<p class="muted sm">Sem etapas: vale a distância e o ritmo gerais.</p>';
  return `<div class="rbars" aria-hidden="true">${seq.map(t => t === null ? '<span class="rbars-gap">…</span>' : `<i class="b-${t}"></i>`).join('')}</div>
    <p class="muted sm">${total > 24 ? `Resumo: 24 de ${total} etapas (início e fim). Lista completa abaixo.` : 'Sequência das etapas'}</p>`;
}
export function blockDistanceM(blocks) {
  if (!blocks.length || !blocks.every(b => b.distM > 0 && (b.reps === 1 || !b.rec || b.rec.distM > 0))) return null;
  return blocks.reduce((s, b) => s + b.distM * b.reps + (b.rec && b.rec.distM ? b.rec.distM * (b.reps - 1) : 0), 0);
}
export function plannedDistM(r, blocks) {
  const sum = blockDistanceM(blocks);
  const manual = r.km != null ? Math.round(r.km * 1000) : null;
  if (manual == null && sum == null) return null;
  return { m: manual ?? sum, from: manual == null ? 'pela soma das etapas' : '', mismatch: manual != null && sum != null && manual !== sum, sum };
}
export function recoveryMode(rec) {
  return rec && rec.distM && rec.durSec ? 'both' : rec && rec.distM ? 'dist' : rec && rec.durSec ? 'time' : 'none';
}
export function parseRecovery(d, reps) {
  if (reps <= 1 || d.rmode === 'none') return null;
  const distM = d.rmode !== 'time' ? parseNum(d.recDist) : null;
  const durSec = d.rmode !== 'dist' ? parseDuration(d.recDur) : null;
  if (d.rmode !== 'time' && (!(distM > 0) || !Number.isInteger(distM) || distM > 1e6)) return 'Recuperação: informe os metros (número inteiro até 1.000.000).';
  if (d.rmode !== 'dist' && (!(durSec > 0) || durSec > 86400)) return 'Recuperação: informe o tempo em mm:ss (até 24 horas).';
  return { distM, durSec };
}
export function editRun(id) {
  const src = templatesFor('run').find(x => x.id === id);
  const r = src ? clone(src) : { id: '', type: 'rodagem_leve', title: '', time: '', km: null, pace: null, blocks: [], notes: '', days: [] };
  const blocks = r.blocks;
  let unit = r.km != null && r.km < 1 ? 'm' : 'km';
  const ui = { reorder: false, notes: !!r.notes, step: null };
  const headTitle = () => r.title.trim() || RUN_TYPES[r.type] || 'Nova corrida';
  const summary = () => {
    const d = plannedDistM(r, blocks), reps = Math.max(0, ...blocks.map(b => b.reps));
    return `<div class="rsum-t"><div><span class="lbl">Distância prevista</span><b class="big">${d ? distTxt(d.m).replace('.', ',') : '—'}</b>${d && d.from ? `<small class="muted">${d.from}</small>` : ''}</div>${reps > 1 ? `<div class="r"><span class="lbl">Repetições</span><b class="big">${reps}×</b></div>` : ''}</div>
      ${d && d.mismatch ? `<p class="muted sm" role="status"><b>Atenção:</b> o total informado difere da soma das etapas (${distTxt(d.sum)}).${d.sum <= 400000 ? ' <button type="button" class="tlink" data-use-block-distance>Usar soma das etapas</button>' : ''}</p>` : ''}
      ${runBars(blocks)}`;
  };
  const stepBtn = (b, i, rec) => `<button type="button" class="step" data-step="${i}"${rec ? ' data-rec' : ''}><i class="dot b-${rec ? 'rec' : b.type}"></i><span><b>${rec ? 'Recuperação' : BLOCK_TYPES[b.type]}</b><small>${rec ? esc(measureTxt(b.rec.distM, b.rec.durSec)) : stepSub(b) || 'sem medida'}</small></span></button>`;
  const ctrl = i => ui.reorder
    ? `<div class="row g6"><button type="button" class="icon-btn sm" data-bmv="${i}:-1" aria-label="Subir" ${i ? '' : 'disabled'}>${icon('up', 16)}</button><button type="button" class="icon-btn sm" data-bmv="${i}:1" aria-label="Descer" ${i < blocks.length - 1 ? '' : 'disabled'}>${icon('down', 16)}</button></div>`
    : kebab(`data-bmenu="${i}"`, 'Opções da etapa');
  const stepRow = (b, i) => b.reps > 1
    ? `<div class="sgroup"><div class="sg-h"><b>Repetir ${b.reps}×</b>${ctrl(i)}</div>${stepBtn(b, i)}${b.rec ? stepBtn(b, i, true) : ''}</div>`
    : `<div class="steprow">${stepBtn(b, i)}${ctrl(i)}</div>`;
  const listBody = () => `
    ${edHead(headTitle(), crumbOf('Corrida', 'run'))}
    <section class="ecard rsum" id="rsum">${summary()}</section>
    <section class="ecard">
      ${field('Tipo', `<select name="type">${Object.entries(RUN_TYPES).map(([k, l]) => `<option value="${k}" ${r.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
      ${field('Nome (opcional)', inp('title', r.title, 'maxlength="100" placeholder="ex.: Tiros de 800 m"'))}
      <div class="grid2">${field('Distância total', `<div class="unit"><input name="dist" inputmode="decimal" value="${r.km == null ? '' : unit === 'm' ? Math.round(r.km * 1000) : num(r.km, 3)}" placeholder="–"><select name="unit" aria-label="Unidade"><option ${unit === 'km' ? 'selected' : ''}>km</option><option ${unit === 'm' ? 'selected' : ''}>m</option></select></div>`)}${field('Ritmo-alvo (min/km)', inp('pace', r.pace ? fmtPace(r.pace) : '', PACE_MASK + ' placeholder="mm:ss (opcional)"'))}</div>
      <div class="field"><span>Dias da semana</span>${dayChips('days', r.days)}</div>
      ${field('Horário (opcional)', inp('time', r.time || '', 'type="time"'))}
    </section>
    <section class="ecard nrow"><div class="row sp"><b>Notas do treino</b><button type="button" class="tlink" data-notes>${ui.notes ? 'Fechar' : 'Editar ›'}</button></div>
      <textarea name="notes" rows="3" maxlength="1000" placeholder="Opcional" ${ui.notes ? '' : 'hidden'}>${esc(r.notes || '')}</textarea>${!ui.notes && r.notes ? `<p class="muted sm clamp">${esc(r.notes)}</p>` : ''}</section>
    <div class="sec-h"><h2>Etapas</h2>${blocks.length > 1 ? `<button type="button" class="tlink" data-reorder>${ui.reorder ? 'Concluir' : 'Reordenar'}</button>` : ''}</div>
    <section class="ecard steps">${blocks.map(stepRow).join('') || '<p class="muted sm">Nenhuma etapa (opcional).</p>'}</section>
    ${ui.reorder ? '' : `<div class="grid2 addrow"><button type="button" class="btn addbtn lg" data-addstep>${icon('plus', 16, 2.2)} Etapa</button><button type="button" class="btn addbtn lg" data-addrep>${icon('plus', 16, 2.2)} Repetição</button></div>`}`;
  // ----- subtela da etapa -----
  const seg = (name, cur, opts) => `<div class="seg2" role="group">${opts.map(([k, l]) => `<button type="button" data-${name}="${k}" class="${cur === k ? 'on' : ''}" aria-pressed="${cur === k}">${l}</button>`).join('')}</div>`;
  const stepBody = () => {
    const d = ui.step.d;
    return `${edHead(BLOCK_TYPES[d.type], +d.reps > 1 ? 'Etapa do bloco intervalado' : 'Etapa da corrida')}
    <section class="ecard">
      ${field('Tipo de etapa', `<select name="stype">${Object.entries(BLOCK_TYPES).map(([k, l]) => `<option value="${k}" ${d.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
      <hr>
      <div class="field"><span>Duração</span>${seg('dmode', d.dmode, [['dist', 'Distância'], ['time', 'Tempo'], ...(d.both ? [['both', 'Ambos']] : [])])}</div>
      ${d.dmode !== 'time' ? field('Distância (m)', inp('sdist', d.dist, 'inputmode="numeric" placeholder="ex.: 800"')) : ''}
      ${d.dmode !== 'dist' ? field('Tempo (mm:ss)', inp('sdur', d.dur, TIME_MASK + ' placeholder="ex.: 3:00"')) : ''}
    </section>
    <section class="ecard">
      ${field('Meta de intensidade · ritmo-alvo (min/km)', inp('space', d.pace, PACE_MASK + ' placeholder="mm:ss (opcional)"'))}
    </section>
    <section class="ecard">
      ${field('Repetições', inp('sreps', d.reps, 'inputmode="numeric"'), 'Mais de 1 forma um bloco intervalado.')}
      ${+d.reps > 1 ? `<div class="field"><span>Recuperação entre repetições</span>${seg('rmode', d.rmode, [['none', 'Nenhuma'], ['dist', 'Distância'], ['time', 'Tempo'], ['both', 'Ambos']])}</div>
      ${d.rmode === 'dist' || d.rmode === 'both' ? field('Recuperação (m)', inp('srecDist', d.recDist, 'inputmode="numeric" placeholder="ex.: 200"')) : ''}
      ${d.rmode === 'time' || d.rmode === 'both' ? field('Recuperação (mm:ss)', inp('srecDur', d.recDur, TIME_MASK + ' placeholder="ex.: 1:30"')) : ''}` : ''}
    </section>
    <section class="ecard">${field('Observação', area('snote', d.note, 'maxlength="1000" placeholder="Opcional"'))}</section>`;
  };
  const readStep = f => {
    const d = ui.step.d, g = n => f.elements[n] ? f.elements[n].value : null;
    d.type = g('stype') ?? d.type; d.reps = g('sreps') ?? d.reps; d.pace = g('space') ?? d.pace; d.note = g('snote') ?? d.note;
    if (g('sdist') != null) d.dist = g('sdist'); if (g('sdur') != null) d.dur = g('sdur');
    if (g('srecDist') != null) d.recDist = g('srecDist');
    if (g('srecDur') != null) d.recDur = g('srecDur');
  };
  const readBack = f => {
    if (ui.step) return readStep(f);
    r.type = f.type.value; r.title = f.title.value; r.time = f.time.value; r.notes = f.notes.value; unit = f.unit.value;
    r._dist = f.dist.value; r._pace = f.pace.value; r.days = [...f.querySelectorAll('input[name=days]:checked')].map(x => +x.value);
    const d = parseNum(r._dist); r.km = d == null || Number.isNaN(d) || d <= 0 ? null : unit === 'm' ? d / 1000 : d;
  };
  const draw = (f, html) => { const b = $('.sheet-b', f), y = b.scrollTop; b.innerHTML = html + '<p class="form-err" role="alert"></p>'; b.scrollTop = y; wire(f); };
  const rerender = f => { readBack(f); draw(f, ui.step ? stepBody() : listBody()); if (!ui.step) { f.dist.value = r._dist ?? f.dist.value; f.pace.value = r._pace ?? f.pace.value; } };
  const openStep = (f, i, fresh) => {
    readBack(f);
    const b = fresh || blocks[i];
    ui.step = { i, isNew: !!fresh, d: {
      type: b.type, reps: String(b.reps), both: !!(b.distM && b.durSec), dmode: b.distM && b.durSec ? 'both' : b.durSec ? 'time' : 'dist',
      dist: b.distM ? String(b.distM) : '', dur: b.durSec ? fmtDuration(b.durSec) : '', pace: b.paceSec ? fmtPace(b.paceSec) : '', note: b.note || '',
      rmode: recoveryMode(b.rec), recDist: b.rec && b.rec.distM ? String(b.rec.distM) : '', recDur: b.rec && b.rec.durSec ? fmtDuration(b.rec.durSec) : '',
    } };
    setScreen(f, { title: 'Editar etapa', submitLabel: 'Salvar etapa', action: false });
    draw(f, stepBody());
    const draft = trackDraft(readStep, () => ui.step.d);
    draft.start(f);
    f._back = () => {
      if (!draft.changed(f) || window.confirm('Descartar as alterações desta etapa?')) closeStep(f);
    };
    $('.sheet-b', f).scrollTop = 0;
  };
  const closeStep = f => { ui.step = null; f._back = null; setScreen(f, { title: id ? 'Editar corrida' : 'Nova corrida', submitLabel: 'Salvar treino', action: true }); draw(f, listBody()); f.dist.value = r._dist ?? ''; f.pace.value = r._pace ?? ''; };
  const saveStep = f => {
    readStep(f);
    const d = ui.step.d;
    const reps = parseNum(d.reps), distM = d.dmode !== 'time' ? parseNum(d.dist) : null, durSec = d.dmode !== 'dist' ? parseDuration(d.dur) : null, paceSec = parsePace(d.pace);
    if (!(reps >= 1) || !Number.isInteger(reps) || reps > 1000) return 'Repetições: use um número inteiro a partir de 1.';
    if (d.dmode !== 'time' && (!(distM > 0) || !Number.isInteger(distM))) return 'Informe a distância em metros (número inteiro).';
    if (d.dmode !== 'dist' && (Number.isNaN(durSec) || !(durSec > 0))) return 'Informe o tempo em mm:ss (ex.: 3:00).';
    if (Number.isNaN(paceSec)) return 'Ritmo inválido. Use mm:ss (ex.: 4:30).';
    const rec = parseRecovery(d, reps);
    if (typeof rec === 'string') return rec;
    const old = ui.step.isNew ? {} : blocks[ui.step.i];
    const nb = normalizeBlock({ id: old.id || uid(), type: d.type, reps, distM, durSec, paceSec, rec, note: d.note.trim() });
    if (ui.step.isNew) blocks.push(nb); else blocks[ui.step.i] = nb;
    closeStep(f);
    return false;
  };
  const at = v => v.split(':').map(Number);
  const wire = f => {
    if (ui.step) {
      const d = ui.step.d;
      $$('[data-dmode]', f).forEach(b => b.onclick = () => { readStep(f); d.dmode = b.dataset.dmode; rerender(f); });
      $$('[data-rmode]', f).forEach(b => b.onclick = () => { readStep(f); d.rmode = b.dataset.rmode; rerender(f); });
      f.stype.addEventListener('change', () => { $('.ed-head h1', f).textContent = BLOCK_TYPES[f.stype.value]; });
      f.sreps.addEventListener('change', () => { readStep(f); if (+d.reps > 1 && !d.rmode) d.rmode = 'none'; rerender(f); });
      return;
    }
    const upd = () => { readBack(f); $('#rsum', f).innerHTML = summary(); $('.ed-head h1', f).textContent = headTitle(); };
    $('#rsum', f).onclick = e => {
      if (!e.target.closest('[data-use-block-distance]')) return;
      const sum = blockDistanceM(blocks);
      if (sum == null || sum > 400000) return;
      f.dist.value = String(f.unit.value === 'm' ? sum : sum / 1000).replace('.', ',');
      upd();
    };
    ['dist', 'unit', 'title', 'type'].forEach(n => f[n].addEventListener(n === 'unit' || n === 'type' ? 'change' : 'input', upd));
    $('[data-notes]', f).onclick = () => { readBack(f); ui.notes = !ui.notes; rerender(f); if (ui.notes) f.notes.focus(); };
    const rd = $('[data-reorder]', f); if (rd) rd.onclick = () => { readBack(f); ui.reorder = !ui.reorder; rerender(f); };
    $$('[data-step]', f).forEach(b => b.onclick = () => openStep(f, +b.dataset.step));
    $$('[data-bmv]', f).forEach(b => b.onclick = () => { const [i, dd] = at(b.dataset.bmv); const j = i + dd; if (j < 0 || j >= blocks.length) return; readBack(f); [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; rerender(f); });
    $$('[data-bmenu]', f).forEach(b => b.onclick = () => {
      readBack(f);
      const i = +b.dataset.bmenu;
      openMenu(b, [
        { label: 'Editar etapa', fn: () => openStep(f, i) },
        ...(i > 0 ? [{ label: 'Mover para cima', fn: () => { [blocks[i - 1], blocks[i]] = [blocks[i], blocks[i - 1]]; rerender(f); } }] : []),
        ...(i < blocks.length - 1 ? [{ label: 'Mover para baixo', fn: () => { [blocks[i + 1], blocks[i]] = [blocks[i], blocks[i + 1]]; rerender(f); } }] : []),
        { label: 'Duplicar', fn: () => { blocks.splice(i + 1, 0, { ...clone(blocks[i]), id: uid() }); rerender(f); } },
        { label: 'Remover', danger: true, fn: () => { blocks.splice(i, 1); rerender(f); } },
      ]);
    });
    const as = $('[data-addstep]', f); if (as) as.onclick = () => openStep(f, -1, { type: blocks.length ? 'trabalho' : 'aquecimento', reps: 1, distM: null, durSec: null, paceSec: null, rec: null, note: '' });
    const ar = $('[data-addrep]', f); if (ar) ar.onclick = () => openStep(f, -1, { type: 'trabalho', reps: 4, distM: null, durSec: null, paceSec: null, rec: null, note: '' });
  };
  const draft = trackDraft(readBack, () => r);
  openSheet(id ? 'Editar corrida' : 'Nova corrida', listBody(), {
    screen: true, submitLabel: 'Salvar treino', secondary: delIcon(id), isDirty: draft.changed,
    onOpen: f => { draft.start(f); wire(f); bindDelete('run', id, 'corrida'); },
    onSubmit: async f => {
      if (ui.step) return saveStep(f);
      readBack(f);
      const d = parseNum(r._dist), pace = parsePace(r._pace);
      if (Number.isNaN(d) || (d != null && d <= 0)) return 'Distância inválida.';
      const km = d == null ? null : unit === 'm' ? d / 1000 : d;
      if (km != null && km > 400) return 'Distância inválida.';
      if (Number.isNaN(pace)) return 'Ritmo inválido. Use mm:ss (ex.: 5:30).';
      if (!r.days.length) return 'Selecione ao menos um dia da semana.';
      const { _dist, _pace, ...clean } = r;
      await commitTemplates('run', list => upsert(list, { ...clean, id: r.id || uid(), title: r.title.trim(), km, pace, blocks: blocks.map(normalizeBlock), notes: r.notes.trim() }), id ? 'Corrida atualizada' : 'Corrida criada');
    },
  });
}

/* ---------- Alimentação: refeição planejada (editor em tela cheia) ---------- */
export function mealSummaryHTML(foods, { big = true } = {}) {
  if (!tacoReady()) return '<p class="muted sm">Carregando a TACO…</p>';
  const withQty = foods.filter(x => x.g > 0);
  if (!withQty.length) return `<span class="lbl">Resumo planejado</span><b class="big">— kcal</b><p class="muted sm">Adicione alimentos com quantidade.</p>`;
  const { totals, unknown } = nutrientTotals(foods);
  const v = (k, d) => totals[k].any ? num(totals[k].value, d) : '—';
  const partial = ['energia_kcal', 'carboidratos_g', 'proteina_g', 'lipidios_g'].some(k => totals[k].partial);
  return `<span class="lbl">Resumo planejado</span><b class="${big ? 'big' : ''}">${v('energia_kcal', 0)} kcal</b>
    <div class="macros"><div><span>Carboidratos</span><b>${v('carboidratos_g', 0)} g</b></div><div><span>Proteínas</span><b>${v('proteina_g', 0)} g</b></div><div><span>Gorduras</span><b>${v('lipidios_g', 0)} g</b></div></div>
    ${partial ? `<p class="muted sm">Total parcial: há valores indisponíveis na TACO (traço, NA ou não analisado)${unknown ? ' ou alimentos sem quantidade' : ''}, que não foram tratados como zero.</p>` : ''}
    <p class="muted xs">Fonte: TACO 4ª ed. (NEPA/UNICAMP, 2011), parte comestível.</p>`;
}
export function editMeal(id) {
  const src = templatesFor('meal').find(x => x.id === id);
  const m = src ? clone(src) : { id: '', name: '', time: '', desc: '', active: true, days: [...ALL_DAYS], foods: [] };
  const foods = m.foods;
  const ui = { adding: false };
  const fRow = (fd, i) => { const a = fd.food && findFood(fd.food); return `<div class="frow2" data-i="${i}"><div class="fn"><b>${esc(fd.name || (a && a.nome) || fd.food)}</b>${a ? `<span>${esc(a.categoria)}</span>` : ''}</div><label class="qty"><input data-k="g" inputmode="decimal" value="${fd.g ?? ''}" placeholder="–" aria-label="Quantidade em gramas"><span>g</span></label>${kebab(`data-fmenu="${i}"`, 'Opções do alimento')}</div>`; };
  const body = () => `
    ${edHead(m.name.trim() || (id ? 'Refeição' : 'Nova refeição'), `Dieta planejada <span>/</span> ${esc(daysLabel(m.days))}`)}
    <section class="ecard">
      <div class="grid2">${field('Nome', inp('name', m.name, 'maxlength="100" required placeholder="ex.: Almoço"'))}${field('Horário', inp('time', m.time, 'type="time"'))}</div>
      <div class="field"><span>Recorrência</span>${dayChips('days', m.days)}</div>
    </section>
    <section class="ecard msum" id="msum">${mealSummaryHTML(foods)}</section>
    <div class="sec-h"><h2>Alimentos</h2><span class="muted sm">gramas da parte comestível</span></div>
    <section class="ecard flist">${foods.map(fRow).join('') || '<p class="muted sm">Nenhum alimento. Adicione do banco TACO.</p>'}</section>
    ${ui.adding ? `<section class="ecard addex"><div class="exsearch"><div class="search-in">${icon('search', 16)}<input type="search" placeholder="Buscar alimento na TACO" autocomplete="off" data-fq></div><div class="exs-res" data-fres></div></div></section>` : ''}
    <button type="button" class="btn addbtn lg" data-addfood>${icon('plus', 16, 2.2)} Adicionar alimento do banco</button>
    <section class="ecard">${field('Observação', area('desc', m.desc, 'maxlength="1000" placeholder="Opcional"'))}
      <label class="switch-row"><span>Refeição ativa</span><input type="checkbox" name="active" class="switch" ${m.active ? 'checked' : ''}></label></section>
    <p class="muted sm ed-note">Editar o plano não registra consumo automaticamente.</p>`;
  const readBack = f => {
    m.name = f.name.value; m.time = f.time.value; m.desc = f.desc.value; m.active = f.active.checked; m.days = [...f.querySelectorAll('input[name=days]:checked')].map(x => +x.value);
    $$('.frow2', f).forEach(el => { const v = $('[data-k=g]', el).value.trim(); foods[+el.dataset.i].g = v === '' ? null : parseNum(v); });
  };
  const rerender = f => { const b = $('.sheet-b', f), y = b.scrollTop; b.innerHTML = body() + '<p class="form-err" role="alert"></p>'; b.scrollTop = y; wire(f); };
  const wire = f => {
    f.name.addEventListener('input', () => { $('.ed-head h1', f).textContent = f.name.value.trim() || 'Nova refeição'; });
    $$('input[name=days]', f).forEach(x => x.addEventListener('change', () => { readBack(f); const c = $('.ed-crumb', f); if (c) c.innerHTML = `Dieta planejada <span>/</span> ${esc(daysLabel(m.days))}`; }));
    $$('.frow2 input', f).forEach(x => x.addEventListener('input', () => { readBack(f); $('#msum', f).innerHTML = mealSummaryHTML(foods); }));
    $$('[data-fmenu]', f).forEach(b => b.onclick = () => {
      readBack(f);
      const i = +b.dataset.fmenu;
      openMenu(b, [
        ...(i > 0 ? [{ label: 'Mover para cima', fn: () => { [foods[i - 1], foods[i]] = [foods[i], foods[i - 1]]; rerender(f); } }] : []),
        ...(i < foods.length - 1 ? [{ label: 'Mover para baixo', fn: () => { [foods[i + 1], foods[i]] = [foods[i], foods[i + 1]]; rerender(f); } }] : []),
        { label: 'Remover alimento', danger: true, fn: () => { foods.splice(i, 1); rerender(f); } },
      ]);
    });
    $('[data-addfood]', f).onclick = () => { readBack(f); ui.adding = !ui.adding; rerender(f); const q = $('[data-fq]', f); if (q) { q.focus(); q.scrollIntoView({ block: 'center' }); } };
    const q = $('[data-fq]', f), res = $('[data-fres]', f);
    if (q) q.addEventListener('input', () => {
      if (!tacoReady()) { res.innerHTML = '<p class="muted sm">Carregando a TACO…</p>'; return; }
      const hits = searchFoods(q.value);
      res.innerHTML = hits.map(a => `<button type="button" class="exr" data-fid="${a.id}"><b>${esc(a.nome)}</b><span>${esc(a.categoria)} · ${a.nutrientes_por_100g.energia_kcal ?? '–'} kcal/100 g</span></button>`).join('') || (q.value.trim() ? '<p class="muted sm">Nenhum alimento encontrado.</p>' : '');
      $$('[data-fid]', res).forEach(b => b.onclick = () => { readBack(f); const a = findFood(b.dataset.fid); foods.push({ id: uid(), food: a.id, name: a.nome, g: null }); ui.adding = false; rerender(f); const ins = $$('.frow2 input', f).pop(); if (ins) { ins.focus(); ins.scrollIntoView({ block: 'center' }); } });
    });
  };
  const draft = trackDraft(readBack, () => m);
  openSheet(id ? 'Editar refeição' : 'Nova refeição', body(), {
    screen: true, submitLabel: 'Salvar refeição', secondary: delIcon(id), isDirty: draft.changed,
    onOpen: f => { draft.start(f); wire(f); bindDelete('meal', id, 'refeição'); loadTaco().then(() => { if (f.isConnected) { readBack(f); rerender(f); } }).catch(() => { const s = $('#msum', f); if (s) s.innerHTML = '<p class="form-err">TACO indisponível offline. Abra o app com internet uma vez.</p>'; }); },
    onSubmit: async f => {
      readBack(f);
      const name = m.name.trim();
      if (!name) return 'Informe o nome da refeição.';
      if (!m.days.length) return 'Selecione ao menos um dia.';
      if (foods.some(x => !(x.g > 0) || Number.isNaN(x.g))) return 'Informe a quantidade em gramas (maior que zero) de cada alimento.';
      await commitTemplates('meal', list => upsert(list, { ...m, id: m.id || uid(), name, desc: m.desc.trim() }), id ? 'Refeição atualizada' : 'Refeição criada');
    },
  });
}

/* ---------- Hábitos ---------- */
export function editHabit(id) {
  const h = clone(templatesFor('habit').find(x => x.id === id) || { id: '', name: '', time: '', detail: '', days: [...ALL_DAYS] });
  openSheet(id ? 'Editar hábito' : 'Novo hábito', `
    ${field('Nome do hábito', inp('name', h.name, 'maxlength="100" required placeholder="ex.: Mobilidade, Alongamento, Leitura"'))}
    <div class="grid2">${timeField(h.time)}<div></div></div>
    ${field('Observação', inp('detail', h.detail, 'maxlength="200" placeholder="Opcional"'))}
    <div class="field"><span>Dias</span>${dayChips('days', h.days)}</div>`, {
    secondary: delBtn(id), onOpen: () => bindDelete('habit', id, 'hábito'),
    onSubmit: async (f, fd) => {
      const name = String(fd.get('name') || '').trim();
      if (!name) return 'Informe o nome do hábito.';
      const days = daysFrom(fd);
      if (!days.length) return 'Selecione ao menos um dia.';
      await commitTemplates('habit', list => upsert(list, { ...h, id: h.id || uid(), name, time: fd.get('time') || '', detail: String(fd.get('detail') || '').trim(), days }), id ? 'Hábito atualizado' : 'Hábito adicionado');
    },
  });
}

/* ---------- Alteração pontual de um dia ---------- */
const KIND_NAME = { strength: 'Musculação', run: 'Corrida', meal: 'Refeição', habit: 'Hábito' };
export function editDay(date) {
  const v = dayView(state, date);
  let items = clone(v.items);
  let water = v.waterGoal;
  const row = (it, i) => `<div class="de-row" data-i="${i}">
      <div class="de-h"><span class="kind k-${it.kind}">${icon(KIND_ICON[it.kind], 14)}</span><b>${KIND_NAME[it.kind]}</b><button type="button" class="icon-btn sm" data-rm="${i}" aria-label="Remover">${icon('trash', 16)}</button></div>
      <div class="grid2">${field('Nome', `<input data-k="title" value="${esc(it.title)}" maxlength="100">`)}${
        it.kind === 'meal' ? field('Horário', `<input data-k="time" type="time" value="${esc(it.time || '')}">`)
        : it.kind === 'run' ? field('Distância (km)', `<input data-k="km" inputmode="decimal" value="${it.km ?? ''}">`)
        : it.kind === 'strength' ? field('Grupos', `<input data-k="groups" value="${esc((it.groups || []).join(', '))}">`)
        : field('Detalhe', `<input data-k="detail" value="${esc(it.detail || '')}">`)}</div>
      ${it.kind === 'meal' ? field('Observação', `<textarea data-k="desc" rows="2" maxlength="1000">${esc(it.desc || '')}</textarea>`) : ''}
    </div>`;
  const body = () => `<p class="muted sm">Alterações <b>somente para ${esc(fmtFull(date))}</b>. O planejamento e os outros dias não mudam.</p>
    <div id="de-list">${items.map(row).join('') || '<p class="muted">Nenhuma atividade neste dia.</p>'}</div>
    <div class="de-add">${['meal', 'strength', 'run', 'habit'].map(k => `<button type="button" class="btn soft sm" data-add="${k}">${icon('plus', 14)} ${KIND_NAME[k]}</button>`).join('')}</div>
    ${field('Meta de água neste dia (litros)', `<input name="water" inputmode="decimal" value="${water ? num(water / 1000, 2) : '0'}">`)}`;
  const readBack = f => {
    $$('.de-row', f).forEach(el => {
      const it = items[+el.dataset.i];
      $$('[data-k]', el).forEach(x => {
        const k = x.dataset.k;
        if (k === 'km') { const n = parseNum(x.value); it.km = n > 0 ? n : null; }
        else if (k === 'groups') it.groups = splitList(x.value);
        else it[k] = x.value.trim();
      });
    });
    const w = parseNum(f.water.value); if (w != null && !Number.isNaN(w)) water = Math.round(w * 1000);
  };
  const rerender = f => { $('.sheet-b', f).innerHTML = body() + '<p class="form-err" role="alert"></p>'; wire(f); };
  const wire = f => {
    $$('[data-rm]', f).forEach(b => b.onclick = () => { readBack(f); items.splice(+b.dataset.rm, 1); rerender(f); });
    $$('[data-add]', f).forEach(b => b.onclick = () => {
      readBack(f);
      const k = b.dataset.add, base = { id: uid(), kind: k, title: '' };
      items.push(k === 'meal' ? { ...base, title: 'Refeição', time: '', desc: '', foods: [] } : k === 'run' ? { ...base, title: 'Corrida', type: null, km: null, pace: null, blocks: [], notes: '' } : k === 'strength' ? { ...base, title: 'Musculação', groups: [], desc: '', exercises: [] } : { ...base, title: 'Hábito', detail: '' });
      rerender(f);
      const last = $$('.de-row', f).pop(); if (last) { last.scrollIntoView({ block: 'center', behavior: 'smooth' }); $('input', last).focus(); }
    });
  };
  openSheet('Alterar só este dia', body(), {
    wide: true,
    secondary: v.custom ? `<button type="button" class="btn ghost" id="de-reset">Restaurar planejamento</button>` : '',
    onOpen: f => {
      wire(f);
      const r = $('#de-reset');
      if (r) r.onclick = async () => { await resetDay(date); $('#sheet [data-close]').click(); toast('Dia restaurado para o planejamento'); };
    },
    onSubmit: async f => {
      readBack(f);
      if (items.some(i => !i.title)) return 'Preencha o nome de todas as atividades.';
      const w = parseNum(f.water.value);
      if (w == null || Number.isNaN(w) || w < 0 || w > 15) return 'Meta de água inválida.';
      const ordered = [...items.filter(i => i.kind === 'meal').sort(byTime), ...items.filter(i => i.kind === 'strength'), ...items.filter(i => i.kind === 'run'), ...items.filter(i => i.kind === 'habit')];
      await saveDayOverride(date, ordered, Math.round(w * 1000));
      toast('Dia ajustado · planejamento preservado');
    },
  });
}
