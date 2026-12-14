/* Editores do planejamento: itens da rotina padrão e alteração pontual de um dia. */
import { state, savePlan, saveDayOverride, resetDay } from './store.js';
import { latestPlan, dayView, ALL_DAYS, byTime } from './model.js';
import { esc, uid, today, fmtFull, parseNum, parsePace, fmtPace, splitList, num } from './util.js';
import { openSheet, field, inp, area, dayChips, toast, $, $$, icon, confirmSheet, KIND_ICON } from './ui.js';

const clone = o => JSON.parse(JSON.stringify(o));
const daysFrom = fd => fd.getAll('days').map(Number);

async function commitPlan(mutate, msg) {
  const plan = clone(latestPlan(state));
  mutate(plan);
  const from = await savePlan(plan);
  toast(from === today() ? `${msg} · vale a partir de hoje` : `${msg} · vale a partir de amanhã (hoje já foi iniciado)`);
}
const upsert = (arr, item) => { const i = arr.findIndex(x => x.id === item.id); if (i >= 0) arr[i] = item; else arr.push(item); };
const delBtn = id => id ? `<button type="button" class="btn ghost danger" id="del-item">Excluir</button>` : '';
function bindDelete(listKey, id, label) {
  const b = $('#del-item');
  if (!b) return;
  b.onclick = async () => {
    const ok = await confirmSheet(`Excluir ${label}?`, 'Será removido da rotina padrão nos próximos dias. O histórico já registrado não é alterado.', 'Excluir', true);
    if (ok) await commitPlan(p => { p[listKey] = p[listKey].filter(x => x.id !== id); }, 'Rotina atualizada');
  };
}

export function editMeal(id) {
  const m = latestPlan(state).meals.find(x => x.id === id) || { id: '', name: '', time: '', desc: '', active: true, days: [...ALL_DAYS] };
  openSheet(id ? 'Editar refeição' : 'Nova refeição', `
    <div class="grid2">${field('Nome', inp('name', m.name, 'maxlength="60" required placeholder="ex.: Lanche da tarde"'))}${field('Horário', inp('time', m.time, 'type="time"'))}</div>
    ${field('Alimentos', area('desc', m.desc, 'maxlength="600" placeholder="ex.: 3 ovos, 2 fatias de pão integral, 1 banana"'))}
    <div class="field"><span>Dias</span>${dayChips('days', m.days)}</div>
    <label class="switch-row"><span>Refeição ativa</span><input type="checkbox" name="active" class="switch" ${m.active ? 'checked' : ''}></label>`, {
    secondary: delBtn(id), onOpen: () => bindDelete('meals', id, 'refeição'),
    onSubmit: async (f, fd) => {
      const name = String(fd.get('name') || '').trim();
      if (!name) return 'Informe o nome da refeição.';
      const days = daysFrom(fd);
      if (!days.length) return 'Selecione ao menos um dia.';
      await commitPlan(p => upsert(p.meals, { id: m.id || uid(), name, time: fd.get('time') || '', desc: String(fd.get('desc') || '').trim(), active: !!fd.get('active'), days }), id ? 'Refeição atualizada' : 'Refeição adicionada');
    },
  });
}

export function editStrength(id) {
  const s = latestPlan(state).strength.find(x => x.id === id) || { id: '', name: '', groups: [], desc: '', days: [] };
  openSheet(id ? 'Editar musculação' : 'Nova musculação', `
    ${field('Nome do treino', inp('name', s.name, 'maxlength="60" required placeholder="ex.: Treino A — Peito e tríceps"'))}
    ${field('Grupos musculares', inp('groups', s.groups.join(', '), 'maxlength="160" placeholder="Peito, Tríceps"'))}
    ${field('Descrição', area('desc', s.desc, 'maxlength="400" placeholder="Opcional"'))}
    <div class="field"><span>Dias da semana</span>${dayChips('days', s.days)}</div>`, {
    secondary: delBtn(id), onOpen: () => bindDelete('strength', id, 'treino'),
    onSubmit: async (f, fd) => {
      const name = String(fd.get('name') || '').trim();
      if (!name) return 'Informe o nome do treino.';
      const days = daysFrom(fd);
      if (!days.length) return 'Selecione ao menos um dia da semana.';
      await commitPlan(p => upsert(p.strength, { id: s.id || uid(), name, groups: splitList(fd.get('groups')), desc: String(fd.get('desc') || '').trim(), days }), id ? 'Treino atualizado' : 'Treino adicionado');
    },
  });
}

export function editRun(id) {
  const r = latestPlan(state).runs.find(x => x.id === id) || { id: '', type: '', km: null, pace: null, notes: '', days: [] };
  openSheet(id ? 'Editar corrida' : 'Nova corrida', `
    ${field('Tipo de treino', inp('type', r.type, 'maxlength="60" required placeholder="ex.: Rodagem leve, Intervalado, Longão" list="run-types"'))}
    <datalist id="run-types"><option>Rodagem leve</option><option>Intervalado</option><option>Longão</option><option>Tempo run</option><option>Regenerativo</option><option>Fartlek</option></datalist>
    <div class="grid2">${field('Distância (km)', inp('km', r.km ?? '', 'inputmode="decimal" placeholder="ex.: 6"'))}${field('Ritmo pretendido', inp('pace', r.pace ? fmtPace(r.pace) : '', 'inputmode="numeric" placeholder="mm:ss /km (opcional)"'))}</div>
    ${field('Observações', area('notes', r.notes, 'maxlength="400" placeholder="ex.: 6 × 800 m com 2 min de descanso"'))}
    <div class="field"><span>Dias da semana</span>${dayChips('days', r.days)}</div>`, {
    secondary: delBtn(id), onOpen: () => bindDelete('runs', id, 'corrida'),
    onSubmit: async (f, fd) => {
      const type = String(fd.get('type') || '').trim();
      if (!type) return 'Informe o tipo de treino.';
      const km = parseNum(fd.get('km')), pace = parsePace(fd.get('pace'));
      if (Number.isNaN(km) || (km != null && (km <= 0 || km > 400))) return 'Distância inválida.';
      if (Number.isNaN(pace)) return 'Ritmo inválido. Use mm:ss (ex.: 5:30).';
      const days = daysFrom(fd);
      if (!days.length) return 'Selecione ao menos um dia da semana.';
      await commitPlan(p => upsert(p.runs, { id: r.id || uid(), type, km, pace, notes: String(fd.get('notes') || '').trim(), days }), id ? 'Corrida atualizada' : 'Corrida adicionada');
    },
  });
}

export function editHabit(id) {
  const h = latestPlan(state).habits.find(x => x.id === id) || { id: '', name: '', detail: '', days: [...ALL_DAYS] };
  openSheet(id ? 'Editar hábito' : 'Novo hábito', `
    ${field('Nome do hábito', inp('name', h.name, 'maxlength="60" required placeholder="ex.: Mobilidade, Alongamento, Dormir 8 h" list="habit-types"'))}
    <datalist id="habit-types"><option>Mobilidade</option><option>Alongamento</option><option>Dormir 8 horas</option><option>Leitura</option><option>Suplementação</option></datalist>
    ${field('Detalhe', inp('detail', h.detail, 'maxlength="120" placeholder="Opcional — ex.: 10 min antes de dormir"'))}
    <div class="field"><span>Frequência</span>${dayChips('days', h.days)}<small>Marque todos os dias para um hábito diário.</small></div>`, {
    secondary: delBtn(id), onOpen: () => bindDelete('habits', id, 'hábito'),
    onSubmit: async (f, fd) => {
      const name = String(fd.get('name') || '').trim();
      if (!name) return 'Informe o nome do hábito.';
      const days = daysFrom(fd);
      if (!days.length) return 'Selecione ao menos um dia.';
      await commitPlan(p => upsert(p.habits, { id: h.id || uid(), name, detail: String(fd.get('detail') || '').trim(), days }), id ? 'Hábito atualizado' : 'Hábito adicionado');
    },
  });
}

export function editWaterGoal() {
  const g = latestPlan(state).waterGoal;
  openSheet('Meta de hidratação', `${field('Meta diária (litros)', inp('goal', g ? num(g, 2) : '', 'inputmode="decimal" placeholder="ex.: 3,5" required'), 'Use 0 para não acompanhar a hidratação.')}`, {
    onSubmit: async (f, fd) => {
      const v = parseNum(fd.get('goal'));
      if (v == null || Number.isNaN(v) || v < 0 || v > 15) return 'Informe uma meta entre 0 e 15 litros.';
      await commitPlan(p => { p.waterGoal = v; }, 'Meta de água atualizada');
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
      <div class="grid2">${field(it.kind === 'run' ? 'Tipo' : 'Nome', `<input data-k="title" value="${esc(it.title)}" maxlength="60">`)}${
        it.kind === 'meal' ? field('Horário', `<input data-k="time" type="time" value="${esc(it.time || '')}">`)
        : it.kind === 'run' ? field('Distância (km)', `<input data-k="km" inputmode="decimal" value="${it.km ?? ''}">`)
        : it.kind === 'strength' ? field('Grupos', `<input data-k="groups" value="${esc((it.groups || []).join(', '))}">`)
        : field('Detalhe', `<input data-k="detail" value="${esc(it.detail || '')}">`)}</div>
      ${it.kind === 'meal' ? field('Alimentos', `<textarea data-k="desc" rows="2" maxlength="600">${esc(it.desc || '')}</textarea>`) : ''}
    </div>`;
  const body = () => `<p class="muted sm">Mudanças valem <b>somente para ${esc(fmtFull(date))}</b>. A rotina padrão e os outros dias não são alterados.</p>
    <div id="de-list">${items.map(row).join('') || '<p class="muted">Nenhuma atividade neste dia.</p>'}</div>
    <div class="de-add">${['strength', 'run', 'meal', 'habit'].map(k => `<button type="button" class="btn soft sm" data-add="${k}">${icon('plus', 14)} ${KIND_NAME[k]}</button>`).join('')}</div>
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
      items.push(k === 'meal' ? { ...base, title: 'Refeição', time: '', desc: '' } : k === 'run' ? { ...base, title: 'Corrida', km: null, pace: null, notes: '' } : k === 'strength' ? { ...base, title: 'Musculação', groups: [], desc: '' } : { ...base, title: 'Hábito', detail: '' });
      rerender(f);
      const last = $$('.de-row', f).pop(); if (last) { last.scrollIntoView({ block: 'center', behavior: 'smooth' }); $('input', last).focus(); }
    });
  };
  openSheet('Alterar só este dia', body(), {
    wide: true,
    secondary: v.custom ? `<button type="button" class="btn ghost" id="de-reset">Restaurar padrão</button>` : '',
    onOpen: f => {
      wire(f);
      const r = $('#de-reset');
      if (r) r.onclick = async () => { await resetDay(date); $('#sheet [data-close]').click(); toast('Dia restaurado para a rotina padrão'); };
    },
    onSubmit: async f => {
      readBack(f);
      if (items.some(i => !i.title)) return 'Preencha o nome de todas as atividades.';
      const w = parseNum(f.water.value);
      if (w == null || Number.isNaN(w) || w < 0 || w > 15) return 'Meta de água inválida.';
      const ordered = [...items.filter(i => i.kind === 'strength'), ...items.filter(i => i.kind === 'run'), ...items.filter(i => i.kind === 'meal').sort(byTime), ...items.filter(i => i.kind === 'habit')];
      await saveDayOverride(date, ordered, Math.round(w * 1000));
      toast('Dia ajustado · rotina padrão preservada');
    },
  });
}
