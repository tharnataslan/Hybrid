/* Corridas do relógio × registros do Hybrid (funções puras). O que a pessoa digitou sempre prevalece. */
import { dayView, linkKey, findLinked } from '../model.js';

const near = (a, b) => a > 0 && b > 0 && Math.abs(a - b) / Math.max(a, b) <= 0.25;
/* A folga cobre o que o plano não soma na distância, como acelerações e trote de recuperação. */
/* Mesma corrida: distância parecida; sem distância em um dos lados, tempo parecido. */
const similar = (rec, run) => rec.km > 0 && run.km > 0 ? near(rec.km, run.km) : near(rec.sec, run.sec);
const isBlank = rec => !(rec.km > 0) && !(rec.sec > 0);

/* Corridas que ainda não foram trazidas (cada atividade entra uma única vez). */
export function newRuns(state, runs) {
  const have = new Set(state.runs.map(r => r.watchId).filter(Boolean));
  return runs.filter(r => !have.has(r.id));
}

/* Onde a corrida pode entrar: completar um registro do dia, concluir uma corrida planejada ou ser extra.
   A primeira opção é a sugerida; `same` indica que a corrida parece já ter sido registrada à mão. */
export function targetsFor(state, run) {
  const items = dayView(state, run.date).items.filter(i => i.kind === 'run');
  const recs = state.runs.filter(r => r.date === run.date && !r.watchId);
  const records = recs.map(rec => ({ key: 'rec:' + rec.id, rec, item: items.find(i => rec.link === linkKey(run.date, i.id)) || null, same: similar(rec, run), blank: isBlank(rec) }));
  const gap = i => i.km > 0 && run.km > 0 ? Math.abs(i.km - run.km) : Infinity;
  const planned = items.filter(i => !findLinked(state.runs, run.date, i.id)).map(item => ({ key: 'item:' + item.id, item }))
    .sort((a, b) => { const x = gap(a.item), y = gap(b.item); return x === y ? 0 : x - y; });
  return [...records.filter(t => t.same), ...records.filter(t => !t.same && t.blank), ...planned, { key: 'extra' }, ...records.filter(t => !t.same && !t.blank)];
}

/* Registro pronto para conferência. Em registro existente, só preenche o que estava vazio. */
export function draftFor(run, target) {
  const { rec, item } = target;
  const base = rec ? JSON.parse(JSON.stringify(rec))
    : item ? { id: '', date: run.date, title: item.title, type: item.type || null, rpe: null, notes: '', link: linkKey(run.date, item.id), plannedKm: item.km ?? null, plannedPace: item.pace ?? null }
      : { id: '', date: run.date, title: run.name, type: 'rodagem_leve', rpe: null, notes: '', link: null };
  return { ...base, km: base.km ?? run.km, sec: base.sec ?? run.sec, hr: base.hr ?? run.hr, watchId: run.id };
}
