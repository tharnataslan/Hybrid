/* Resumo do período para o Claude: texto com o que foi realmente registrado, base do próximo plano.
   Só lê o estado; nada é gravado, estimado ou enviado. O que falta aparece como falta, nunca como zero. */
import { dayView, dayDiffersFromPlanned, findLinked, isTracked, kmOf, runsIn, strengthIn, plannedFor, RUN_TYPES, MEASURES } from './model.js';
import { range, addDays, weekday, weekStart, WD_SHORT, fmtDuration, fmtPace, paceOf, num } from './util.js';

const br = d => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const wd = d => `${WD_SHORT[weekday(d)]} ${d.slice(8)}/${d.slice(5, 7)}`;
const one = t => String(t ?? '').replace(/\s+/g, ' ').trim();
const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
const count = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const join = (...parts) => parts.filter(Boolean).join(' · ');
const note = t => one(t) ? `Observação: ${one(t)}` : '';

/* Trinta e um dias até hoje, sem passar do início de uso. */
export function defaultPeriod(state, todayStr) {
  const from = addDays(todayStr, -30), start = state.meta.startDate;
  return { from: start && start > from && start <= todayStr ? start : from, to: todayStr };
}

/* ---------- séries ---------- */
const hasData = s => s.reps != null || s.load != null || s.sec != null;
const setTag = s => s.type === 'warmup' ? ' (aquecimento)' : s.type === 'feeder' ? ' (feeder)' : s.type === 'failure' ? ' (até a falha)' : '';
const setText = s => [s.load != null ? num(s.load, 2) + ' kg' : '', s.reps != null ? s.reps + ' rep' : '', s.sec != null ? s.sec + ' s' : ''].filter(Boolean).join(' × ');
const doneText = s => (!s.done ? 'não feita' : hasData(s) ? setText(s) : 'feita, sem números') + setTag(s);
const planText = s => {
  const reps = s.pReps == null ? '' : s.pRepsMax > s.pReps ? `${s.pReps}–${s.pRepsMax} rep` : `${s.pReps} rep`;
  const t = [s.pLoad != null ? num(s.pLoad, 2) + ' kg' : '', reps, s.pSec != null ? s.pSec + ' s' : ''].filter(Boolean).join(' × ');
  return t && t + setTag(s);
};
/* "3× 8–12 rep" em vez de repetir séries iguais seguidas */
function grouped(texts) {
  const out = [];
  for (const t of texts.filter(Boolean)) { const l = out[out.length - 1]; if (l && l.t === t) l.n++; else out.push({ t, n: 1 }); }
  return out.map(x => x.n > 1 ? `${x.n}× ${x.t}` : x.t).join(', ');
}
function exerciseLine(e) {
  const plan = grouped(e.sets.map(planText));
  return `  - ${one(e.name)}${e.ex ? ` [${e.ex}]` : ''}: ${grouped(e.sets.map(doneText)) || 'sem séries'}${plan ? ` | planejado: ${plan}` : ''}`;
}

/* ---------- registros ---------- */
const measuredRun = r => r.km > 0 || r.sec > 0;
const runData = r => join(r.km > 0 ? num(r.km, 2) + ' km' : '', r.sec > 0 ? fmtDuration(r.sec) : '', paceOf(r) ? fmtPace(paceOf(r)) + '/km' : '', r.hr != null ? r.hr + ' bpm' : '', r.rpe != null ? 'esforço ' + r.rpe + '/10' : '');
const runPlan = i => join(i.km ? num(i.km, 2) + ' km' : '', i.pace ? fmtPace(i.pace) + '/km' : '');
const measuredLift = r => (r.log || []).some(e => e.sets.some(s => s.done && hasData(s)));

function liftLines(r, head) {
  // Sem nenhuma série marcada, a lista de "não feitas" só repetiria a ficha.
  const log = r.log || [], touched = log.some(e => e.sets.some(s => s.done)) ? log : [];
  return [`- ${join(head, r.minutes > 0 ? r.minutes + ' min' : '', measuredLift(r) ? '' : 'sem cargas nem repetições registradas')}`,
    ...touched.map(exerciseLine),
    r.exercises ? `  - Exercícios anotados: ${one(r.exercises)}` : '', note(r.notes) && `  - ${note(r.notes)}`].filter(Boolean);
}
function runLines(r, head, plan = '') {
  return [`- ${join(head, runData(r) || 'sem distância nem tempo registrados')}${plan ? ` | planejado: ${plan}` : ''}`, note(r.notes) && `  - ${note(r.notes)}`].filter(Boolean);
}

/* Uma modalidade: tudo o que estava no plano de cada dia e, depois, o que foi feito fora dele. */
function training(state, days, kind, todayStr) {
  const isRun = kind === 'run';
  const list = (isRun ? runsIn : strengthIn)(state, days[0], days[days.length - 1]);
  const lines = isRun ? runLines : liftLines;
  const entries = [], used = new Set();
  const c = { planned: 0, done: 0, extra: 0 };
  for (const d of days) {
    if (!isTracked(state, d, todayStr)) continue;
    const v = dayView(state, d);
    for (const i of v.items.filter(x => x.kind === kind)) {
      const rec = findLinked(list, d, i.id), done = !!v.done[i.id];
      const head = `${wd(d)} · ${one(i.title)}`, plan = isRun ? runPlan(i) : '';
      if (rec) used.add(rec.id);
      if (d === todayStr && !done && !rec) { entries.push({ date: d, out: [`- ${head} · hoje, ainda em aberto`] }); continue; }
      c.planned++; if (done) c.done++;
      const status = done ? '' : rec ? ' · não marcado como concluído' : '';
      if (rec) entries.push({ date: d, out: lines(rec, head + status, plan) });
      else entries.push({ date: d, out: [`- ${head} · ${done ? 'concluído, sem registro de dados' : 'não marcado como concluído'}${plan ? ` | planejado: ${plan}` : ''}`] });
    }
  }
  for (const r of list) {
    if (used.has(r.id)) continue;
    c.extra++;
    entries.push({ date: r.date, out: lines(r, `${wd(r.date)} · ${one(isRun ? r.title || RUN_TYPES[r.type] || 'Corrida' : r.name || 'Treino')} · fora do plano do dia`) });
  }
  return { ...c, list, measured: list.filter(isRun ? measuredRun : measuredLift).length, lines: entries.sort(byDate).flatMap(e => e.out) };
}

function weeklyKm(state, days, todayStr) {
  const weeks = new Map();
  for (const d of days) { const k = weekStart(d); if (!weeks.has(k)) weeks.set(k, []); weeks.get(k).push(d); }
  return [...weeks.values()].map(ds => {
    const a = ds[0], b = ds[ds.length - 1];
    const planned = ds.filter(d => isTracked(state, d, todayStr)).reduce((s, d) => s + dayView(state, d).items.filter(i => i.kind === 'run').reduce((n, i) => n + (i.km || 0), 0), 0);
    return `- ${br(a).slice(0, 5)} a ${br(b).slice(0, 5)}: ${num(kmOf(runsIn(state, a, b)), 2)} km registrados${planned ? `, ${num(planned, 2)} km planejados` : ''}${ds.length < 7 ? ` (${count(ds.length, 'dia', 'dias')} da semana)` : ''}`;
  });
}

/* Refeições e hábitos: só dias com registro entram na conta; hoje, só o que já foi marcado. */
function adherence(state, recorded, kind, todayStr) {
  const per = new Map(), notes = [];
  let planned = 0, done = 0;
  for (const d of recorded) {
    const v = dayView(state, d);
    for (const i of v.items.filter(x => x.kind === kind)) {
      const ok = !!v.done[i.id], text = one((v.notes || {})[i.id]);
      if (text) notes.push(`- ${wd(d)} · ${one(i.title)}: ${text}`);
      if (d === todayStr && !ok) continue;
      const p = per.get(i.title) || { planned: 0, done: 0 };
      p.planned++; planned++; if (ok) { p.done++; done++; }
      per.set(i.title, p);
    }
  }
  return { planned, done, notes, lines: [...per].map(([t, p]) => `- ${one(t)}: ${p.done} de ${p.planned}`) };
}

const measureText = m => Object.keys(MEASURES).filter(k => m[k] != null).map(k => `${MEASURES[k][0]} ${num(m[k], 1)} ${MEASURES[k][1]}`).join(' · ');

export function buildSummary(state, from, to, todayStr) {
  const days = range(from, to);
  const tracked = days.filter(d => isTracked(state, d, todayStr));
  const lifts = training(state, days, 'strength', todayStr), runs = training(state, days, 'run', todayStr);
  const recorded = tracked.filter(d => state.days[d]);
  const silent = tracked.filter(d => d !== todayStr && !state.days[d] && ![...lifts.list, ...runs.list].some(r => r.date === d));
  const meals = adherence(state, recorded, 'meal', todayStr), habits = adherence(state, recorded, 'habit', todayStr);
  const measures = (state.measures || []).filter(m => m.date >= from && m.date <= to).sort(byDate);
  const before = (state.measures || []).filter(m => m.date < from && m.weight != null).sort(byDate).pop();
  const water = recorded.filter(d => d !== todayStr).map(d => dayView(state, d)).filter(v => v.waterGoal > 0 && v.water > 0);
  const adjusted = recorded.filter(d => state.days[d].custom && dayDiffersFromPlanned(state.days[d], plannedFor({ ...state, days: {} }, d)));
  const plans = (state.layers || []).filter(l => l.source === 'import' && l.from <= to && l.to >= from).sort((a, b) => a.createdAt - b.createdAt);
  const edited = l => state.layers.some(x => x.source === 'edit' && x.planId === l.planId && x.rev === l.rev);
  const km = kmOf(runs.list);

  const sec = (title, lines) => lines.length ? ['', `## ${title}`, ...lines] : [];
  const text = [
    `# Hybrid: resumo de ${br(from)} a ${br(to)}`,
    `Gerado em ${br(todayStr)}. Contém só o que foi registrado no aplicativo; nada foi estimado.`,
    'Como ler: "sem registro" e "não marcado" não provam que a atividade deixou de ser feita, e nunca valem zero. "planejado" é a meta, não o que foi feito.',
    ...sec('Planos no período', plans.map(l => `- ${one(l.name)} · ${l.planId} · revisão ${l.rev} · ${br(l.from)} a ${br(l.to)}${edited(l) ? ' · alterado à mão no aplicativo' : ''}`)),
    ...sec('Cobertura dos registros', [
      `- Dias com registro no checklist: ${recorded.length} de ${tracked.length}`,
      silent.length ? `- Dias sem nenhum registro: ${silent.map(wd).join(', ')}` : '',
      adjusted.length ? `- Dias com o plano ajustado: ${adjusted.map(wd).join(', ')}` : ''].filter(Boolean)),
    ...sec('Musculação', lifts.lines.length ? [`Concluídos: ${lifts.done} de ${lifts.planned} planejados${lifts.extra ? `, mais ${lifts.extra} fora do plano` : ''}. Com cargas ou repetições registradas: ${lifts.measured}.`, ...lifts.lines] : []),
    ...sec('Corrida', runs.lines.length ? [`Concluídas: ${runs.done} de ${runs.planned} planejadas${runs.extra ? `, mais ${runs.extra} fora do plano` : ''}. Com distância ou tempo registrados: ${runs.measured}. Total registrado: ${num(km, 2)} km.`, ...runs.lines, '', 'Por semana:', ...weeklyKm(state, days, todayStr)] : []),
    ...sec('Refeições', meals.planned || meals.notes.length ? [`Cumpridas: ${meals.done} de ${meals.planned}, contando só os dias com registro.`, ...meals.lines, ...(meals.notes.length ? ['', 'Observações:', ...meals.notes] : [])] : []),
    ...sec('Hidratação', water.length ? [`- Média de ${num(water.reduce((s, v) => s + v.water, 0) / water.length / 1000, 2)} L nos ${count(water.length, 'dia', 'dias')} com água registrada, sem contar hoje. Meta atingida em ${water.filter(v => v.water >= v.waterGoal).length}.`] : []),
    ...sec('Hábitos', habits.lines),
    ...sec('Peso e medidas', [before && measures.length ? `- Antes do período, ${br(before.date)}: Peso ${num(before.weight, 1)} kg` : '', ...measures.map(m => `- ${br(m.date)}: ${measureText(m)}`), measures.length ? '' : 'Sem medidas registradas no período.'].filter(Boolean)),
    '',
  ].join('\n');
  return { text, name: `hybrid-resumo-${from}-a-${to}.txt`, empty: !lifts.list.length && !runs.list.length && !recorded.length && !measures.length,
    counts: { lifts: lifts.done + lifts.extra, runs: runs.done + runs.extra, km, meals: { done: meals.done, planned: meals.planned }, measures: measures.length } };
}
