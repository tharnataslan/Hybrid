/* Perfil — dados pessoais, objetivos definidos pelo usuário, medidas corporais,
   hidratação e hábitos. Ajustes técnicos na engrenagem. Nada é estimado automaticamente. */
import { state, saveProfile, saveMeasure, deleteMeasure, templatesFor, waterGoalNow } from '../store.js';
import { MEASURES } from '../model.js';
import { esc, today, isValidDate, fmtShort, fmtFull, parseNum, num } from '../util.js';
import { icon, card, pageHead, openSheet, field, inp, area, toast, confirmSheet, $, daysLabel } from '../ui.js';
import { line } from '../charts.js';
import { on } from '../nav.js';
import { editHabit } from '../editors.js';
import { editWaterSettings } from '../forms.js';

export const view = { measure: 'weight' };
const rr = () => dispatchEvent(new Event('pd:render'));
const age = b => { if (!isValidDate(b)) return null; const t = today(); let a = +t.slice(0, 4) - +b.slice(0, 4); if (t.slice(5) < b.slice(5)) a--; return a; };

function personal() {
  const p = state.profile;
  const a = age(p.birth);
  return card('Dados pessoais', `
    <div class="kv"><span>Nome</span><b>${esc(p.name) || '–'}</b></div>
    <div class="kv"><span>Nascimento</span><b>${p.birth ? fmtShort(p.birth) + '/' + p.birth.slice(0, 4) + (a != null ? ` · ${a} anos` : '') : '–'}</b></div>
    <div class="kv"><span>Altura</span><b>${p.height ? num(p.height, 0) + ' cm' : '–'}</b></div>
    <div class="kv"><span>Peso</span><b>${p.weight ? num(p.weight, 1) + ' kg' : '–'}</b></div>`,
    { action: `<button class="btn soft sm" data-act="editprof">${icon('edit', 14)} Editar</button>` });
}
function goals() {
  const g = state.profile.goals || {};
  const row = (k, l) => `<div class="goal"><span class="muted sm">${l}</span><p>${esc(g[k]) || '<span class="muted">Não definido</span>'}</p></div>`;
  return card('Objetivos', row('run', 'Corrida') + row('strength', 'Musculação') + row('food', 'Alimentação'), { action: `<button class="btn soft sm" data-act="editgoals">${icon('edit', 14)} Editar</button>`, sub: 'Definidos por você' });
}
function measures() {
  const list = [...state.measures].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const k = view.measure;
  const pts = list.filter(m => m[k] != null).reverse();
  const latest = Object.keys(MEASURES).map(key => { const m = list.find(x => x[key] != null); return m ? { key, v: m[key], date: m.date } : null; }).filter(Boolean);
  return card('Medidas corporais', `
    ${latest.length ? `<div class="mgrid">${latest.map(x => `<button class="mcell${x.key === k ? ' on' : ''}" data-act="msel" data-k="${x.key}"><span>${MEASURES[x.key][0]}</span><b>${num(x.v, 1)}<small> ${MEASURES[x.key][1]}</small></b><small>${fmtShort(x.date)}</small></button>`).join('')}</div>` : ''}
    ${pts.length >= 2 ? `<p class="eyebrow">${MEASURES[k][0]} (${MEASURES[k][1]})</p>${line({ values: pts.map(m => m[k]), labels: pts.map(m => fmtShort(m.date)), fmt: x => num(x, 1) + ' ' + MEASURES[k][1] })}` : latest.length ? '<p class="muted sm">O gráfico aparece a partir de 2 registros da medida selecionada.</p>' : '<p class="muted sm">Nenhuma medida registrada. Os registros são opcionais.</p>'}
    ${list.length ? `<details class="more-in"><summary>Histórico (${list.length})</summary>${list.map(m => `<button class="hrow" data-act="editmeasure" data-id="${m.id}"><span class="hbody"><b>${esc(fmtFull(m.date))}</b><span class="muted sm">${Object.keys(MEASURES).filter(x => m[x] != null).map(x => `${MEASURES[x][0]} ${num(m[x], 1)}`).join(' · ')}</span></span>${icon('right', 16)}</button>`).join('')}</details>` : ''}`,
    { action: `<button class="btn soft sm" data-act="editmeasure" data-id="">${icon('plus', 14)} Registrar</button>` });
}
function habitsWater() {
  const hs = templatesFor('habit');
  const g = waterGoalNow();
  return card('Hidratação e hábitos', `
    <button class="pi" data-act="watercfg2"><span class="kind k-water">${icon('water', 15)}</span><span class="pi-b"><b>Meta de água</b><span>${g ? num(g, 2) + ' L por dia' : 'sem meta'} · botões rápidos</span></span>${icon('right', 16)}</button>
    ${hs.map(h => `<button class="pi" data-act="habit" data-id="${esc(h.id)}"><span class="kind k-habit">${icon('habit', 15)}</span><span class="pi-b"><b>${esc(h.name)}</b><span>${[h.time, daysLabel(h.days), h.detail].filter(Boolean).map(esc).join(' · ')}</span></span>${icon('right', 16)}</button>`).join('')}`,
    { action: `<button class="btn soft sm" data-act="habit" data-id="">${icon('plus', 14)} Hábito</button>`, cls: 'plist-card' });
}

export function render() {
  return pageHead('Perfil', '', `<a class="icon-btn" href="#ajustes" aria-label="Ajustes">${icon('gear', 18)}</a>`)
    + personal() + goals() + measures() + habitsWater();
}

function editProfile() {
  const p = state.profile;
  openSheet('Dados pessoais', `${field('Nome', inp('name', p.name || '', 'maxlength="80" autocomplete="name"'))}
    ${field('Data de nascimento', inp('birth', p.birth || '', 'type="date"'))}
    <div class="grid2">${field('Altura (cm)', inp('height', p.height ?? '', 'inputmode="decimal"'))}${field('Peso (kg)', inp('weight', p.weight ?? '', 'inputmode="decimal"'))}</div>`, {
    onSubmit: async (f, fd) => {
      const birth = fd.get('birth'), height = parseNum(fd.get('height')), weight = parseNum(fd.get('weight'));
      if (birth && (!isValidDate(birth) || birth > today())) return 'Data de nascimento inválida.';
      if (Number.isNaN(height) || (height != null && (height < 50 || height > 260))) return 'Altura inválida (50 a 260 cm).';
      if (Number.isNaN(weight) || (weight != null && (weight < 20 || weight > 400))) return 'Peso inválido (20 a 400 kg).';
      await saveProfile({ name: String(fd.get('name') || '').trim(), birth: birth || '', height, weight });
      toast('Dados salvos');
    },
  });
}
function editGoals() {
  const g = state.profile.goals || {};
  openSheet('Objetivos', `${field('Corrida', area('run', g.run || '', 'maxlength="300" placeholder="ex.: correr 10 km em março"'))}
    ${field('Musculação', area('strength', g.strength || '', 'maxlength="300"'))}
    ${field('Alimentação', area('food', g.food || '', 'maxlength="300"'))}`, {
    onSubmit: async (f, fd) => { await saveProfile({ goals: { run: String(fd.get('run') || '').trim(), strength: String(fd.get('strength') || '').trim(), food: String(fd.get('food') || '').trim() } }); toast('Objetivos salvos'); },
  });
}
function editMeasure(id) {
  const m = state.measures.find(x => x.id === id) || { id: '', date: today() };
  openSheet(id ? 'Editar medidas' : 'Registrar medidas', `${field('Data', inp('date', m.date, 'type="date" required'))}
    <div class="grid2">${Object.entries(MEASURES).map(([k, [l, u]]) => field(`${l} (${u})`, inp(k, m[k] ?? '', 'inputmode="decimal" placeholder="opcional"'))).join('')}</div>`, {
    secondary: id ? '<button type="button" class="btn ghost danger" id="mdel">Excluir</button>' : '',
    onOpen: () => { const b = $('#mdel'); if (b) b.onclick = async () => { if (await confirmSheet('Excluir registro?', 'As medidas desta data serão removidas.', 'Excluir', true)) { const old = await deleteMeasure(id); toast('Registro excluído', { undo: () => saveMeasure(old) }); } }; },
    onSubmit: async (f, fd) => {
      const date = fd.get('date');
      if (!isValidDate(date) || date > today()) return 'Informe uma data válida (não futura).';
      const out = { id: m.id, date };
      let any = false;
      for (const k of Object.keys(MEASURES)) {
        const v = parseNum(fd.get(k));
        if (Number.isNaN(v) || (v != null && (v <= 0 || v > 500))) return `${MEASURES[k][0]}: valor inválido.`;
        out[k] = v; if (v != null) any = true;
      }
      if (!any) return 'Preencha ao menos uma medida.';
      await saveMeasure(out);
      if (out.weight != null && (!state.profile.weightDate || date >= state.profile.weightDate)) await saveProfile({ weight: out.weight, weightDate: date });
      toast('Medidas salvas');
    },
  });
}

on({
  editprof: editProfile,
  editgoals: editGoals,
  editmeasure: el => editMeasure(el.dataset.id),
  msel: el => { view.measure = el.dataset.k; rr(); },
  habit: el => editHabit(el.dataset.id),
  watercfg2: () => editWaterSettings(),
});
