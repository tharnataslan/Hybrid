/* Alimentação — plano de refeições (TACO), histórico de aderência e banco alimentar. */
import { state, templatesFor, sourceFor } from '../store.js';
import { dayView, rangeStats, lastWeeks, lastMonths, isTracked, byTime, dayStats } from '../model.js';
import { esc, today, addDays, weekStart, monthKey, monthStart, fmtShort, fmtMonth, fmtFull, range, num, WD_SHORT, WD_LETTER, weekday } from '../util.js';
import { icon, card, stat, pageHead, empty, daysLabel, openSheet, bar } from '../ui.js';
import { openMealDetail } from '../forms.js';
import { columns, hbars } from '../charts.js';
import { on } from '../nav.js';
import { editMeal } from '../editors.js';
import { loadTaco, tacoReady, searchFoods, findFood, nutrientTotals, STATUS_LABEL, TACO_CITATION } from '../catalog.js';

export const view = { tab: 'refeicoes', q: '', date: null, plan: false };
const TABS = [['refeicoes', 'Refeições'], ['historico', 'Aderência'], ['banco', 'Banco TACO']];
const rr = () => dispatchEvent(new Event('pd:render'));
const rate = r => r.meals.rate == null ? null : Math.round(r.meals.rate * 100);

const MON = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const dayLabel = (d, t) => `${d === t ? 'Hoje' : d === addDays(t, -1) ? 'Ontem' : d === addDays(t, 1) ? 'Amanhã' : WD_SHORT[weekday(d)]}, ${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}.`;
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

function dayTotals(items) {
  const foods = items.flatMap(i => i.foods || []);
  if (!tacoReady()) return '<p class="muted sm">Carregando a TACO…</p>';
  if (!foods.some(x => x.g > 0)) return `<div class="row sp"><div><span class="lbl">Total planejado</span><b class="big">— kcal</b></div><button class="btn soft sm" data-act="mplan">Plano</button></div><p class="muted sm">Sem alimentos com quantidade nas refeições deste dia.</p>`;
  const { totals, unknown } = nutrientTotals(foods);
  const v = (k, d) => totals[k].any ? num(totals[k].value, d) : '—';
  const partial = ['energia_kcal', 'carboidratos_g', 'proteina_g', 'lipidios_g'].some(k => totals[k].partial);
  return `<div class="row sp"><div><span class="lbl">Total planejado</span><b class="big">${v('energia_kcal', 0)} kcal</b></div><button class="btn soft sm" data-act="mplan">Plano</button></div>
    <div class="macros"><div><span>Carboidratos</span><b>${v('carboidratos_g', 0)} g</b></div><div><span>Proteínas</span><b>${v('proteina_g', 0)} g</b></div><div><span>Gorduras</span><b>${v('lipidios_g', 0)} g</b></div></div>
    ${partial ? `<p class="muted sm">Total parcial: há valores indisponíveis na TACO${unknown ? ' ou alimentos sem quantidade' : ''}, que não foram tratados como zero.</p>` : ''}`;
}

export const mealAction = (date, currentDate, inTemplate) => date >= currentDate && inTemplate ? 'meal' : 'mealday';

function meals() {
  if (view.plan) return planList();
  const t = today(), d = view.date || t;
  if (!tacoReady()) loadTaco().then(rr).catch(() => {});
  const ws = weekStart(d), week = range(ws, addDays(ws, 6));
  const v = dayView(state, d);
  const items = v.items.filter(i => i.kind === 'meal').sort(byTime);
  const done = items.filter(i => v.done[i.id]).length;
  const future = d > t, tracked = isTracked(state, d, t);
  const status = i => v.done[i.id] ? '<span class="st ok">Feita</span>' : future ? '<span class="st">Planejada</span>' : !tracked ? '<span class="st">Sem registro</span>' : d === t ? '<span class="st">Pendente</span>' : '<span class="st">Não marcada</span>';
  const tpl = new Set(templatesFor('meal').map(m => m.id));
  return `<div class="daynav"><button class="icon-btn" data-act="mweek" data-d="-7" aria-label="Semana anterior">${icon('left', 20)}</button><b>${dayLabel(d, t)}</b><button class="icon-btn" data-act="mweek" data-d="7" aria-label="Próxima semana">${icon('right', 20)}</button></div>
    <div class="wstrip">${week.map(x => `<button class="${x === d ? 'on' : ''}${x === t ? ' now' : ''}" data-act="mday" data-d="${x}" aria-label="${esc(fmtFull(x))}"><span>${WD_LETTER[weekday(x)]}</span><b>${+x.slice(8)}</b></button>`).join('')}</div>
    <section class="card ecard msum">${dayTotals(items)}</section>
    ${items.length ? `<section class="card ecard"><div class="row sp"><b>Aderência às refeições</b>${future ? '<span class="muted sm">dia futuro</span>' : `<b class="acc">${done} de ${items.length}</b>`}</div>${future ? '' : bar(done / items.length * 100)}<p class="muted sm">${future ? 'Marque as refeições no Hoje, no dia.' : 'Refeições marcadas como feitas'}</p></section>` : ''}
    <div class="sec-h"><h2>Refeições planejadas</h2><button class="tlink" data-act="meal" data-id="">${icon('plus', 15, 2.2)} Refeição</button></div>
    <section class="card ecard mlist">${items.map(i => `<button class="mrow" data-act="${mealAction(d, t, tpl.has(i.id))}" data-id="${esc(i.id)}" data-d="${d}"><span class="mrow-b"><b>${esc(i.title)}</b><span>${[i.time, i.foods && i.foods.length ? plural(i.foods.length, 'alimento', 'alimentos') : 'sem alimentos'].filter(Boolean).map(esc).join(' / ')}</span></span>${status(i)}${icon('right', 18)}</button>`).join('') || '<p class="muted sm">Nenhuma refeição planejada para este dia.</p>'}</section>`;
}

function planList() {
  const list = [...templatesFor('meal')].sort(byTime);
  const src = sourceFor('meal');
  const ready = tacoReady();
  if (!ready && list.some(m => m.foods.length)) loadTaco().then(rr).catch(() => {});
  const kcal = m => { if (!ready || !m.foods.length) return ''; const { totals } = nutrientTotals(m.foods); const e = totals.energia_kcal; return e.any ? `${num(e.value, 0)}${e.partial ? '*' : ''} kcal` : ''; };
  return `<div class="sec-h"><button class="tlink" data-act="mplan">${icon('left', 15, 2.2)} Dia</button><button class="tlink" data-act="meal" data-id="">${icon('plus', 15, 2.2)} Refeição</button></div>`
    + card('Plano de refeições', `${src.layer ? `<p class="muted sm src">${icon('file', 13)} Do planejamento importado “${esc(src.layer.name)}”. Edições valem a partir de ${fmtShort(src.from)}.</p>` : ''}<div class="plist">${list.map(m => `<button class="pi${m.active ? '' : ' off'}" data-act="meal" data-id="${esc(m.id)}"><span class="kind k-meal">${icon('meal', 15)}</span><span class="pi-b"><b>${esc(m.name)} <span class="muted">${esc(m.time)}</span></b><span>${[m.foods.length ? plural(m.foods.length, 'alimento', 'alimentos') : (m.desc || 'sem alimentos'), kcal(m), m.active ? daysLabel(m.days) : 'desativada'].filter(Boolean).map(esc).join(' · ')}</span></span>${icon('right', 16)}</button>`).join('') || '<p class="muted sm">Nenhuma refeição planejada.</p>'}</div>`,
    { sub: 'Todas as refeições recorrentes · * = total parcial' });
}

function adherence() {
  const t = today();
  const rs = (a, b) => rangeStats(state, a, b, t);
  const rw = rate(rs(weekStart(t), t));
  const per = {};
  for (const x of range(addDays(t, -29), t)) {
    if (!isTracked(state, x, t)) continue;
    const vv = dayView(state, x);
    vv.items.filter(i => i.kind === 'meal').forEach(i => { const p = per[i.title] ||= { n: 0, d: 0 }; p.n++; if (vv.done[i.id]) p.d++; });
  }
  const rows = Object.entries(per).map(([k, p]) => ({ label: k, value: Math.round(p.d / p.n * 100), text: `${Math.round(p.d / p.n * 100)}% (${p.d}/${p.n})` }));
  const days = range(addDays(t, -13), t);
  const dv = days.map(x => { if (!isTracked(state, x, t)) return null; const s = dayStats(dayView(state, x)); return s.meals.planned ? Math.round(s.meals.done / s.meals.planned * 100) : null; });
  const W = lastWeeks(t, 8), M = lastMonths(t, 6);
  const recent = days.slice().reverse().filter(x => isTracked(state, x, t)).map(x => { const v = dayView(state, x), ms = v.items.filter(i => i.kind === 'meal'); if (!ms.length) return ''; const notes = ms.filter(m => v.notes && v.notes[m.id]).map(m => `${m.title}: ${v.notes[m.id]}`); return `<div class="kv"><span>${esc(fmtFull(x))}${notes.length ? `<br><small class="muted">${esc(notes.join(' · '))}</small>` : ''}</span><b>${ms.filter(m => v.done[m.id]).length}/${ms.length}</b></div>`; }).join('');
  if (!rows.length) return card('Aderência', empty('Começa com o uso', 'Marque as refeições no Hoje e a aderência aparece aqui.'));
  return `<div class="kpis">${stat('Aderência semanal', rw ?? '–', rw == null ? '' : '%', 'refeições cumpridas nesta semana')}${stat('30 dias', rate(rs(addDays(t, -29), t)) ?? '–', '%', 'média')}</div>`
    + card('Por refeição', hbars(rows, 100), { sub: 'Últimos 30 dias' })
    + card('Dias recentes', recent || '<p class="muted sm">Sem registros.</p>', { sub: 'Cumpridas / planejadas' })
    + `<details class="card more"><summary>Aderência diária e mensal</summary>
      ${columns({ values: dv, labels: days.map(fmtShort), fmt: x => x + '%', max: 100, labelEvery: 3 })}
      <p class="eyebrow">Semanal · 8 semanas</p>${columns({ values: W.map(w => rate(rs(w.from, w.to))), labels: W.map(w => fmtShort(w.from)), fmt: x => x + '%', max: 100, labelEvery: 2 })}
      <p class="eyebrow">Mensal · 6 meses</p>${columns({ values: M.map(m => rate(rs(m.from, m.to))), labels: M.map(m => fmtMonth(m.key)), fmt: x => x + '%', max: 100 })}
    </details>`;
}

function bank() {
  const ready = tacoReady();
  if (!ready) { loadTaco().then(rr).catch(() => {}); return card('', '<p class="muted sm">Carregando a TACO…</p>'); }
  const hits = view.q.trim() ? searchFoods(view.q, 60) : [];
  return card('Banco alimentar', `<div class="search-in">${icon('search', 16)}<input type="search" placeholder="Buscar alimento (ex.: arroz cozido)" value="${esc(view.q)}" data-act="input:foodq" id="foodq" autocomplete="off"></div>
    <p class="muted xs">${ready.list.length} alimentos · ${esc(ready.id)} · valores por 100 g da parte comestível</p>
    <div class="plist lib">${hits.map(a => `<button class="pi" data-act="food" data-id="${a.id}"><span class="pi-b"><b>${esc(a.nome)}</b><span>${esc(a.categoria)} · ${a.nutrientes_por_100g.energia_kcal ?? '–'} kcal · ${a.valores_fonte.proteina_g} g prot.</span></span>${icon('right', 16)}</button>`).join('') || (view.q.trim() ? '<p class="muted sm">Nenhum alimento encontrado.</p>' : '')}</div>
    <p class="muted xs cite">${esc(TACO_CITATION)} Tabela 1.</p>`, { cls: 'list' });
}

const NUT_LABEL = { energia_kcal: 'Energia (kcal)', energia_kj: 'Energia (kJ)', proteina_g: 'Proteína (g)', lipidios_g: 'Lipídios (g)', colesterol_mg: 'Colesterol (mg)', carboidratos_g: 'Carboidratos (g)', fibra_g: 'Fibra alimentar (g)', cinzas_g: 'Cinzas (g)', calcio_mg: 'Cálcio (mg)', magnesio_mg: 'Magnésio (mg)', manganes_mg: 'Manganês (mg)', fosforo_mg: 'Fósforo (mg)', ferro_mg: 'Ferro (mg)', sodio_mg: 'Sódio (mg)', potassio_mg: 'Potássio (mg)', cobre_mg: 'Cobre (mg)', zinco_mg: 'Zinco (mg)', retinol_ug: 'Retinol (µg)', re_ug: 'RE (µg)', rae_ug: 'RAE (µg)', tiamina_mg: 'Tiamina (mg)', riboflavina_mg: 'Riboflavina (mg)', piridoxina_mg: 'Piridoxina (mg)', niacina_mg: 'Niacina (mg)', vitamina_c_mg: 'Vitamina C (mg)', umidade_pct: 'Umidade (%)' };
function openFood(id) {
  const a = findFood(id);
  if (!a) return;
  const rows = Object.keys(a.nutrientes_por_100g).map(k => {
    const st = a.status_nutrientes && a.status_nutrientes[k];
    const shown = a.nutrientes_por_100g[k] == null ? (STATUS_LABEL[st] || '–') : a.valores_fonte[k];
    return `<div class="kv"><span>${NUT_LABEL[k] || k}</span><b>${esc(shown)}</b></div>`;
  }).join('');
  openSheet(esc(a.nome), `<p class="muted sm">${esc(a.categoria)} · TACO nº ${a.codigo_taco} · ${a.id}</p><p class="eyebrow">Por 100 g da parte comestível</p>${rows}<p class="muted xs">Carboidratos incluem a fibra alimentar. Tr, NA e valores não analisados não equivalem a zero.</p><p class="muted xs">${esc(TACO_CITATION)}</p>`);
}

export function render() {
  const body = { refeicoes: meals, historico: adherence, banco: bank }[view.tab]();
  return pageHead('Alimentação', '')
    + `<nav class="seg" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="${view.tab === k ? 'on' : ''}" data-act="ftab" data-k="${k}">${l}</button>`).join('')}</nav>`
    + body;
}

on({
  ftab: el => { view.tab = el.dataset.k; rr(); },
  meal: el => editMeal(el.dataset.id),
  mealday: el => { const d = el.dataset.d; const it = dayView(state, d).items.find(i => i.id === el.dataset.id); if (it) openMealDetail(d, it, { editable: d === today(), showPlanLink: d >= today() }); },
  mday: el => { view.date = el.dataset.d; rr(); },
  mweek: el => { view.date = addDays(view.date || today(), +el.dataset.d); rr(); },
  mplan: () => { view.plan = !view.plan; rr(); },
  food: el => openFood(el.dataset.id),
  foodq: el => { view.q = el.value; rr(); const i = document.getElementById('foodq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } },
});
