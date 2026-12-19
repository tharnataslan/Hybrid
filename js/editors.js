/* Editores manuais do planejamento, nas áreas específicas de cada modalidade.
   Salvam na fonte vigente (rotina semanal ou planejamento importado), sempre a partir
   de hoje (se o dia não começou) ou de amanhã: o passado nunca é reescrito. */
import { state, saveTemplates, templatesFor, saveDayOverride, resetDay, saveCustomExercise } from './store.js';
import { dayView, ALL_DAYS, byTime, SET_TYPES, RUN_TYPES, BLOCK_TYPES, normalizeBlock } from './model.js';
import { esc, uid, today, fmtFull, fmtShort, parseNum, parsePace, fmtPace, splitList, num, parseDuration, fmtDuration } from './util.js';
import { openSheet, field, inp, area, dayChips, toast, $, $$, icon, confirmSheet, KIND_ICON } from './ui.js';
import { exSearchHTML, wireExSearch, totalsHTML } from './forms.js';
import { loadTaco, searchFoods, findFood, muscleGroupOf, loadExercises } from './catalog.js';

const clone = o => JSON.parse(JSON.stringify(o));
const daysFrom = fd => fd.getAll('days').map(Number);
const upsert = (arr, item) => { const i = arr.findIndex(x => x.id === item.id); if (i >= 0) arr[i] = item; else arr.push(item); };
async function commitTemplates(mod, mutate, msg) {
  const items = templatesFor(mod);
  mutate(items);
  const r = await saveTemplates(mod, items);
  toast(`${msg} · vale a partir de ${r.from === today() ? 'hoje' : fmtShort(r.from)}${r.layer ? ' (no planejamento importado)' : ''}`);
}
const delBtn = id => id ? `<button type="button" class="btn ghost danger" id="del-item">Excluir</button>` : '';
function bindDelete(mod, id, label) {
  const b = $('#del-item');
  if (!b) return;
  b.onclick = async () => {
    const ok = await confirmSheet(`Excluir ${label}?`, 'Sai do planejamento dos próximos dias. O histórico já registrado não é alterado.', 'Excluir', true);
    if (ok) await commitTemplates(mod, list => { const i = list.findIndex(x => x.id === id); if (i >= 0) list.splice(i, 1); }, 'Planejamento atualizado');
  };
}
const timeField = v => field('Horário (opcional)', inp('time', v || '', 'type="time"'));

/* ---------- Musculação: ficha ---------- */
export function editStrength(id) {
  const src = templatesFor('strength').find(x => x.id === id);
  const s = src ? clone(src) : { id: '', name: '', groups: [], desc: '', time: '', days: [], exercises: [] };
  const exs = s.exercises;
  const setRow = (ei, st, si) => `<div class="eset" data-ei="${ei}" data-si="${si}">
      <select data-k="type" aria-label="Tipo">${Object.entries(SET_TYPES).map(([k, l]) => `<option value="${k}" ${st.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input data-k="reps" inputmode="numeric" value="${st.reps ?? ''}" placeholder="rep" aria-label="Repetições (mínimo ou exato)">
      <input data-k="repsMax" inputmode="numeric" value="${st.repsMax ?? ''}" placeholder="até" aria-label="Repetições máximas (faixa)">
      <input data-k="load" inputmode="decimal" value="${st.load ?? ''}" placeholder="kg" aria-label="Carga planejada (kg)">
      <button type="button" class="icon-btn sm" data-rmset="${ei}:${si}" aria-label="Remover série">${icon('close', 14)}</button>
    </div>`;
  const exRow = (e, ei) => `<div class="exb" data-ei="${ei}">
      <div class="exb-h"><div><b>${ei + 1}. ${esc(e.name)}</b>${e.muscle ? `<span class="muted sm"> · ${esc(e.muscle)}</span>` : ''}</div>
      <div class="row g6"><button type="button" class="icon-btn sm" data-mv="${ei}:-1" aria-label="Subir">${icon('up', 15)}</button><button type="button" class="icon-btn sm" data-mv="${ei}:1" aria-label="Descer">${icon('down', 15)}</button><button type="button" class="icon-btn sm" data-rmex="${ei}" aria-label="Remover exercício">${icon('trash', 15)}</button></div></div>
      <div class="eset head"><span>Tipo</span><span>Rep</span><span>Até</span><span>Carga</span><span></span></div>
      ${e.sets.map((st, si) => setRow(ei, st, si)).join('')}
      <button type="button" class="linkbtn" data-addset="${ei}">${icon('plus', 13)} Série</button>
    </div>`;
  const body = () => `
    ${field('Nome da ficha', inp('name', s.name, 'maxlength="100" required placeholder="ex.: Treino A"'))}
    <div class="field"><span>Dias da semana</span>${dayChips('days', s.days)}</div>
    <div class="grid2">${timeField(s.time)}<div></div></div>
    <p class="eyebrow">Exercícios na ordem prevista</p>
    <div id="exlist">${exs.map(exRow).join('') || '<p class="muted sm">Adicione exercícios da biblioteca.</p>'}</div>
    <div class="addex open">${exSearchHTML()}</div>
    ${field('Observação', area('desc', s.desc, 'maxlength="1000" placeholder="Opcional"'))}`;
  const readBack = f => {
    s.name = f.name.value; s.days = [...f.querySelectorAll('input[name=days]:checked')].map(x => +x.value); s.time = f.time.value; s.desc = f.desc.value;
    $$('.eset[data-ei]', f).forEach(el => {
      const st = exs[+el.dataset.ei].sets[+el.dataset.si];
      $$('[data-k]', el).forEach(x => { const k = x.dataset.k; st[k] = k === 'type' ? x.value : (x.value.trim() === '' ? null : parseNum(x.value)); });
    });
  };
  const rerender = f => { readBack(f); $('.sheet-b', f).innerHTML = body() + '<p class="form-err" role="alert"></p>'; wire(f); };
  const wire = f => {
    $$('[data-addset]', f).forEach(b => b.onclick = () => { readBack(f); const e = exs[+b.dataset.addset]; const last = e.sets[e.sets.length - 1]; e.sets.push(last ? { ...clone(last), id: uid(), type: last.type === 'warmup' ? 'normal' : last.type } : { id: uid(), type: 'normal', reps: null, repsMax: null, load: null }); rerender(f); });
    $$('[data-rmset]', f).forEach(b => b.onclick = () => { readBack(f); const [ei, si] = b.dataset.rmset.split(':').map(Number); exs[ei].sets.splice(si, 1); rerender(f); });
    $$('[data-rmex]', f).forEach(b => b.onclick = () => { readBack(f); exs.splice(+b.dataset.rmex, 1); rerender(f); });
    $$('[data-mv]', f).forEach(b => b.onclick = () => { readBack(f); const [ei, d] = b.dataset.mv.split(':').map(Number); const j = ei + d; if (j < 0 || j >= exs.length) return; [exs[ei], exs[j]] = [exs[j], exs[ei]]; rerender(f); });
    wireExSearch($('.exsearch', f), e => { readBack(f); exs.push({ id: uid(), ex: e.id, name: e.name, muscle: e.muscle || '', sets: [{ id: uid(), type: 'normal', reps: null, repsMax: null, load: null }] }); rerender(f); });
  };
  openSheet(id ? 'Editar ficha' : 'Nova ficha', body(), {
    wide: true, secondary: delBtn(id), onOpen: f => { wire(f); bindDelete('strength', id, 'ficha'); },
    onSubmit: async f => {
      readBack(f);
      const name = s.name.trim();
      if (!name) return 'Informe o nome da ficha.';
      if (!s.days.length) return 'Selecione ao menos um dia da semana.';
      for (const e of exs) for (const st of e.sets) {
        if ([st.reps, st.repsMax, st.load].some(x => Number.isNaN(x))) return `${e.name}: use apenas números.`;
        if (st.reps != null && (st.reps < 1 || !Number.isInteger(st.reps))) return `${e.name}: repetições devem ser inteiros positivos.`;
        if (st.repsMax != null && (st.reps == null || st.repsMax < st.reps)) return `${e.name}: o máximo da faixa deve ser maior ou igual ao mínimo.`;
        if (st.load != null && st.load < 0) return `${e.name}: carga inválida.`;
      }
      const groups = [...new Set(exs.map(e => muscleGroupOf(e.muscle)).filter(Boolean))];
      await commitTemplates('strength', list => upsert(list, { ...s, id: s.id || uid(), name, groups: groups.length ? groups : s.groups, exercises: exs }), id ? 'Ficha atualizada' : 'Ficha criada');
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
    ${field('Equipamento', inp('equipment', (e.equipment || []).join(', '), 'maxlength="100" placeholder="ex.: Máquina"'))}
    ${ex ? `<p class="muted sm">ID: ${esc(e.id)} (estável, usado pelo planejamento importado)</p>` : ''}`, {
    onSubmit: async (f, fd) => {
      const name = String(fd.get('name') || '').trim();
      if (!name) return 'Informe o nome.';
      await saveCustomExercise({ ...e, name, muscle: String(fd.get('muscle') || '').trim(), equipment: splitList(fd.get('equipment')) });
      toast(ex ? 'Exercício atualizado' : 'Exercício criado');
    },
  });
}

/* ---------- Corrida ---------- */
export function editRun(id) {
  const src = templatesFor('run').find(x => x.id === id);
  const r = src ? clone(src) : { id: '', type: 'rodagem_leve', title: '', time: '', km: null, pace: null, blocks: [], notes: '', days: [] };
  let unit = r.km != null && r.km < 1 ? 'm' : 'km';
  const blocks = r.blocks;
  const bRow = (b, i) => `<div class="blk" data-i="${i}">
      <div class="blk-h"><select data-k="type" aria-label="Tipo de bloco">${Object.entries(BLOCK_TYPES).map(([k, l]) => `<option value="${k}" ${b.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select><button type="button" class="icon-btn sm" data-rmb="${i}" aria-label="Remover bloco">${icon('trash', 15)}</button></div>
      <div class="grid3">${field('Repetições', `<input data-k="reps" inputmode="numeric" value="${b.reps ?? 1}">`)}${field('Distância (m)', `<input data-k="distM" inputmode="numeric" value="${b.distM ?? ''}">`)}${field('Duração', `<input data-k="durSec" inputmode="numeric" placeholder="mm:ss" value="${b.durSec ? fmtDuration(b.durSec) : ''}">`)}</div>
      <div class="grid3">${field('Ritmo (/km)', `<input data-k="paceSec" inputmode="numeric" placeholder="mm:ss" value="${b.paceSec ? fmtPace(b.paceSec) : ''}">`)}${field('Recup. (m)', `<input data-k="recDist" inputmode="numeric" value="${b.rec && b.rec.distM ? b.rec.distM : ''}">`)}${field('Recup. (tempo)', `<input data-k="recDur" inputmode="numeric" placeholder="mm:ss" value="${b.rec && b.rec.durSec ? fmtDuration(b.rec.durSec) : ''}">`)}</div>
    </div>`;
  const body = () => `
    <div class="grid2">${field('Tipo', `<select name="type">${Object.entries(RUN_TYPES).map(([k, l]) => `<option value="${k}" ${r.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}${field('Título (opcional)', inp('title', r.title, 'maxlength="100" placeholder="ex.: Tiros de 400 m"'))}</div>
    <div class="grid2">${field('Distância', `<div class="unit"><input name="dist" inputmode="decimal" value="${r.km == null ? '' : unit === 'm' ? Math.round(r.km * 1000) : num(r.km, 3)}" placeholder="opcional"><select name="unit" aria-label="Unidade"><option ${unit === 'km' ? 'selected' : ''}>km</option><option ${unit === 'm' ? 'selected' : ''}>m</option></select></div>`)}${field('Ritmo-alvo (/km)', inp('pace', r.pace ? fmtPace(r.pace) : '', 'inputmode="numeric" placeholder="mm:ss (opcional)"'))}</div>
    <div class="field"><span>Dias da semana</span>${dayChips('days', r.days)}</div>
    <div class="grid2">${timeField(r.time)}<div></div></div>
    <p class="eyebrow">Blocos (opcional)</p>
    <div id="blks">${blocks.map(bRow).join('')}</div>
    <button type="button" class="btn soft sm" data-addb>${icon('plus', 14)} Bloco</button>
    ${field('Observação', area('notes', r.notes, 'maxlength="1000" placeholder="Opcional"'))}`;
  const readBack = f => {
    r.type = f.type.value; r.title = f.title.value; r.time = f.time.value; r.notes = f.notes.value; unit = f.unit.value;
    r._dist = f.dist.value; r._pace = f.pace.value; r.days = [...f.querySelectorAll('input[name=days]:checked')].map(x => +x.value);
    $$('.blk', f).forEach(el => {
      const b = blocks[+el.dataset.i]; const g = k => $(`[data-k=${k}]`, el).value.trim();
      b.type = g('type'); b._reps = g('reps'); b._distM = g('distM'); b._durSec = g('durSec'); b._paceSec = g('paceSec'); b._recDist = g('recDist'); b._recDur = g('recDur');
    });
  };
  const rerender = f => { readBack(f); $('.sheet-b', f).innerHTML = body() + '<p class="form-err" role="alert"></p>'; wire(f); f.dist.value = r._dist; f.pace.value = r._pace; $$('.blk', f).forEach(el => { const b = blocks[+el.dataset.i]; if (b._reps != null) { const s = (k, v) => { $(`[data-k=${k}]`, el).value = v; }; s('reps', b._reps); s('distM', b._distM); s('durSec', b._durSec); s('paceSec', b._paceSec); s('recDist', b._recDist); s('recDur', b._recDur); } }); };
  const wire = f => {
    $('[data-addb]', f).onclick = () => { readBack(f); blocks.push({ id: uid(), type: 'trabalho', reps: 1, distM: null, durSec: null, paceSec: null, rec: null, note: '' }); rerender(f); };
    $$('[data-rmb]', f).forEach(b => b.onclick = () => { readBack(f); blocks.splice(+b.dataset.rmb, 1); rerender(f); });
  };
  openSheet(id ? 'Editar corrida' : 'Nova corrida', body(), {
    wide: true, secondary: delBtn(id), onOpen: f => { wire(f); bindDelete('run', id, 'corrida'); },
    onSubmit: async f => {
      readBack(f);
      const d = parseNum(r._dist), pace = parsePace(r._pace);
      if (Number.isNaN(d) || (d != null && d <= 0)) return 'Distância inválida.';
      const km = d == null ? null : unit === 'm' ? d / 1000 : d;
      if (km != null && km > 400) return 'Distância inválida.';
      if (Number.isNaN(pace)) return 'Ritmo inválido. Use mm:ss (ex.: 5:30).';
      if (!r.days.length) return 'Selecione ao menos um dia da semana.';
      const out = [];
      for (const [i, b] of blocks.entries()) {
        const reps = parseNum(b._reps), distM = parseNum(b._distM), durSec = parseDuration(b._durSec), paceSec = parsePace(b._paceSec), recDist = parseNum(b._recDist), recDur = parseDuration(b._recDur);
        if ([reps, distM, durSec, paceSec, recDist, recDur].some(x => Number.isNaN(x))) return `Bloco ${i + 1}: valores inválidos (tempo em mm:ss).`;
        if (!(reps >= 1) || !Number.isInteger(reps)) return `Bloco ${i + 1}: repetições devem ser um inteiro positivo.`;
        if (!(distM > 0) && !(durSec > 0)) return `Bloco ${i + 1}: informe distância ou duração.`;
        out.push(normalizeBlock({ id: b.id, type: b.type, reps, distM, durSec, paceSec, rec: (recDist || recDur) && reps > 1 ? { distM: recDist, durSec: recDur } : null }));
      }
      const { _dist, _pace, ...clean } = r;
      await commitTemplates('run', list => upsert(list, { ...clean, id: r.id || uid(), title: r.title.trim(), km, pace, blocks: out, notes: r.notes.trim() }), id ? 'Corrida atualizada' : 'Corrida criada');
    },
  });
}

/* ---------- Alimentação ---------- */
export function editMeal(id) {
  const src = templatesFor('meal').find(x => x.id === id);
  const m = src ? clone(src) : { id: '', name: '', time: '', desc: '', active: true, days: [...ALL_DAYS], foods: [] };
  const foods = m.foods;
  const fRow = (fd, i) => `<div class="frow" data-i="${i}"><span class="frow-n">${esc(fd.name || fd.food)}</span><input data-k="g" inputmode="decimal" value="${fd.g ?? ''}" aria-label="Quantidade em gramas"><span class="muted sm">g</span><button type="button" class="icon-btn sm" data-rmf="${i}" aria-label="Remover alimento">${icon('close', 14)}</button></div>`;
  const body = () => `
    <div class="grid2">${field('Nome', inp('name', m.name, 'maxlength="100" required placeholder="ex.: Almoço"'))}${field('Horário', inp('time', m.time, 'type="time"'))}</div>
    <div class="field"><span>Dias</span>${dayChips('days', m.days)}</div>
    <p class="eyebrow">Alimentos (TACO, gramas da parte comestível)</p>
    <div id="flist">${foods.map(fRow).join('') || '<p class="muted sm">Pesquise e adicione alimentos.</p>'}</div>
    <div class="exsearch"><div class="search-in">${icon('search', 16)}<input type="search" placeholder="Buscar alimento na TACO" autocomplete="off" data-fq></div><div class="exs-res" data-fres></div></div>
    <div id="mtot" class="tot muted sm"></div>
    ${field('Observação', area('desc', m.desc, 'maxlength="1000" placeholder="Opcional"'))}
    <label class="switch-row"><span>Refeição ativa</span><input type="checkbox" name="active" class="switch" ${m.active ? 'checked' : ''}></label>`;
  const readBack = f => {
    m.name = f.name.value; m.time = f.time.value; m.desc = f.desc.value; m.active = f.active.checked; m.days = [...f.querySelectorAll('input[name=days]:checked')].map(x => +x.value);
    $$('.frow', f).forEach(el => { const v = $('[data-k=g]', el).value.trim(); foods[+el.dataset.i].g = v === '' ? null : parseNum(v); });
  };
  const tot = f => { const el = $('#mtot', f); if (el && foods.length) el.innerHTML = totalsHTML(foods.filter(x => x.g > 0)); else if (el) el.innerHTML = ''; };
  const rerender = f => { readBack(f); $('.sheet-b', f).innerHTML = body() + '<p class="form-err" role="alert"></p>'; wire(f); };
  const wire = f => {
    $$('[data-rmf]', f).forEach(b => b.onclick = () => { readBack(f); foods.splice(+b.dataset.rmf, 1); rerender(f); });
    $$('.frow input', f).forEach(x => x.addEventListener('input', () => { readBack(f); tot(f); }));
    const q = $('[data-fq]', f), res = $('[data-fres]', f);
    q.addEventListener('input', () => {
      const hits = searchFoods(q.value);
      res.innerHTML = hits.map(a => `<button type="button" class="exr" data-fid="${a.id}"><b>${esc(a.nome)}</b><span>${esc(a.categoria)} · ${a.nutrientes_por_100g.energia_kcal ?? '–'} kcal/100 g</span></button>`).join('') || (q.value.trim() ? '<p class="muted sm">Nenhum alimento encontrado.</p>' : '');
      $$('[data-fid]', res).forEach(b => b.onclick = () => { readBack(f); const a = findFood(b.dataset.fid); foods.push({ id: uid(), food: a.id, name: a.nome, g: null }); rerender(f); const ins = $$('.frow input', f).pop(); if (ins) ins.focus(); });
    });
    tot(f);
  };
  openSheet(id ? 'Editar refeição' : 'Nova refeição', body(), {
    wide: true, secondary: delBtn(id),
    onOpen: f => { bindDelete('meal', id, 'refeição'); loadTaco().then(() => wire(f)).catch(() => { $('[data-fres]', f).innerHTML = '<p class="form-err">Catálogo TACO indisponível offline. Abra o app com internet uma vez.</p>'; }); },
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
  const body = () => `<p class="muted sm">Mudanças valem <b>somente para ${esc(fmtFull(date))}</b>. O planejamento e os outros dias não são alterados.</p>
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
