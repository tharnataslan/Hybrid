/* Planejamento semanal — rotina padrão e exceções por data. */
import { state } from '../store.js';
import { latestPlan, generateItems, byTime } from '../model.js';
import { esc, today, addDays, WEEKDAYS, WEEK_ORDER, num, fmtDuration, fmtFull, fmtShort, isValidDate, weekday } from '../util.js';
import { icon, card, pageHead, daysLabel, KIND_ICON, toast } from '../ui.js';
import { on } from '../nav.js';
import { editMeal, editStrength, editRun, editHabit, editDay } from '../editors.js';

export const view = { tab: 'semana' };
const TABS = [['semana', 'Semana'], ['refeicoes', 'Refeições'], ['treinos', 'Treinos'], ['habitos', 'Hábitos'], ['agua', 'Água']];

/* Próxima data (a partir de hoje) que cai em um dia da semana */
const nextDate = wd => { let d = today(); while (weekday(d) !== wd) d = addDays(d, 1); return d; };

function weekTab(plan) {
  const t = today();
  const exceptions = Object.values(state.days).filter(d => d.custom && d.date >= t).sort((a, b) => a.date < b.date ? -1 : 1);
  return `
  <div class="weekplan">${WEEK_ORDER.map(wd => {
    const items = generateItems(plan, nextDate(wd));
    const meals = items.filter(i => i.kind === 'meal').length;
    const rest = items.filter(i => i.kind !== 'meal');
    return `<div class="wp-day${weekday(t) === wd ? ' today' : ''}">
      <div class="wp-h"><b>${WEEKDAYS[wd]}</b><span class="muted sm">${meals} refeiç${meals === 1 ? 'ão' : 'ões'}${plan.waterGoal ? ' · ' + num(plan.waterGoal, 2) + ' L' : ''}</span></div>
      <div class="wp-items">${rest.map(i => `<span class="tag k-${i.kind}">${icon(KIND_ICON[i.kind], 13)} ${esc(i.title)}${i.km ? ' · ' + num(i.km) + ' km' : ''}</span>`).join('') || '<span class="muted sm">Descanso</span>'}</div>
    </div>`;
  }).join('')}</div>
  ${card('Alterar um dia específico', `<p class="muted sm">Troque um treino por descanso, adicione uma atividade ou ajuste uma refeição somente em uma data — sem mexer na rotina padrão.</p>
    <div class="row g8 wrap"><input type="date" id="pick-day" value="${t}" min="${addDays(t, -60)}"><button class="btn primary" data-act="openday">${icon('edit', 15)} Ajustar dia</button></div>
    ${exceptions.length ? `<div class="exc"><p class="eyebrow">Dias personalizados</p>${exceptions.map(d => `<button class="exc-i" data-act="editdate" data-d="${d.date}"><span>${esc(fmtFull(d.date))}</span>${icon('right', 16)}</button>`).join('')}</div>` : ''}`)}`;
}

const itemRow = (act, id, title, sub, ic, kind, off = false) => `<button class="pi${off ? ' off' : ''}" data-act="${act}" data-id="${id}"><span class="kind k-${kind}">${icon(ic, 15)}</span><span class="pi-b"><b>${esc(title)}</b><span>${sub}</span></span>${icon('right', 16)}</button>`;

function mealsTab(plan) {
  const meals = [...plan.meals].sort(byTime);
  return card('Refeições planejadas', `<div class="plist">${meals.map(m => itemRow('meal', m.id, m.name, [m.time || 'Sem horário', m.active ? daysLabel(m.days) : 'Desativada', esc(m.desc)].filter(Boolean).join(' · '), 'meal', 'meal', !m.active)).join('') || '<p class="muted sm">Nenhuma refeição cadastrada.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="meal" data-id="">${icon('plus', 14)} Refeição</button>`, sub: 'Toque para editar horário, alimentos e dias' });
}
function trainingTab(plan) {
  return card('Musculação', `<div class="plist">${plan.strength.map(s => itemRow('strength', s.id, s.name, [daysLabel(s.days), esc(s.groups.join(', '))].filter(Boolean).join(' · '), 'dumb', 'strength')).join('') || '<p class="muted sm">Nenhum treino de musculação na rotina.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="strength" data-id="">${icon('plus', 14)} Treino</button>` })
    + card('Corrida', `<div class="plist">${plan.runs.map(r => itemRow('run', r.id, r.type, [daysLabel(r.days), r.km ? num(r.km) + ' km' : '', r.pace ? fmtDuration(r.pace) + '/km' : ''].filter(Boolean).join(' · '), 'run', 'run')).join('') || '<p class="muted sm">Nenhuma corrida na rotina.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="run" data-id="">${icon('plus', 14)} Corrida</button>` });
}
function habitsTab(plan) {
  return card('Hábitos', `<div class="plist">${plan.habits.map(h => itemRow('habit', h.id, h.name, [daysLabel(h.days), esc(h.detail)].filter(Boolean).join(' · '), 'habit', 'habit')).join('') || '<p class="muted sm">Adicione hábitos como mobilidade, alongamento ou meta de sono. Eles entram automaticamente no checklist dos dias escolhidos.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="habit" data-id="">${icon('plus', 14)} Hábito</button>` });
}
function waterTab(plan) {
  return card('Hidratação', `<div class="row sp"><div><div class="big">${plan.waterGoal ? num(plan.waterGoal, 2) : '–'}<small> L por dia</small></div><p class="muted sm">Meta diária aplicada a todos os dias.</p></div><button class="btn soft" data-act="watergoal">${icon('edit', 15)} Alterar</button></div>`);
}

export function render() {
  const plan = latestPlan(state);
  const pending = state.versions.length && state.versions[state.versions.length - 1].from > today();
  const body = { semana: weekTab, refeicoes: mealsTab, treinos: trainingTab, habitos: habitsTab, agua: waterTab }[view.tab](plan);
  return pageHead('Planejamento', 'Planeje uma vez. A rotina de cada dia é gerada automaticamente.')
    + `<nav class="seg" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="${view.tab === k ? 'on' : ''}" data-act="ptab" data-k="${k}">${l}</button>`).join('')}</nav>`
    + (pending ? `<div class="notice soft">${icon('clock', 16)}<span>Alterações recentes valem a partir de ${fmtShort(state.versions[state.versions.length - 1].from)}. Hoje segue o que já estava planejado.</span></div>` : '')
    + body;
}

on({
  ptab: el => { view.tab = el.dataset.k; dispatchEvent(new Event('pd:render')); },
  meal: el => editMeal(el.dataset.id),
  strength: el => editStrength(el.dataset.id),
  run: el => editRun(el.dataset.id),
  habit: el => editHabit(el.dataset.id),
  openday: () => { const d = document.getElementById('pick-day').value; if (isValidDate(d)) editDay(d); else toast('Escolha uma data válida'); },
  editdate: el => editDay(el.dataset.d),
});
