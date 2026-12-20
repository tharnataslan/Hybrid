/* Integração Garmin (V1) — leitura SOMENTE LEITURA do planejamento salvo no Hybrid.
   Monta as sessões de corrida elegíveis de um período, com identidade estável e avisos.
   Não grava nada, não altera o estado e não muda o importador oficial (protocolo 1.0). */
import { plannedFor, activeLayer, layerIds, findLinked } from '../model.js';
import { addDays, range, daysBetween, isValidDate, monthEnd, monthKey } from '../util.js';
import { LIMITS, legacyId, appId } from './workout.js';

const clone = o => JSON.parse(JSON.stringify(o));

/* Primeira data elegível: hoje, se o dia ainda não foi iniciado; senão amanhã (regra do importador). */
export const firstEligible = (state, today) => state.days[today] ? addDays(today, 1) : today;

/* Período sugerido: da primeira data elegível até o fim do planejamento importado de corrida
   vigente (ou o fim do mês, sem importação). */
export function suggestedRange(state, today) {
  const from = firstEligible(state, today);
  const L = activeLayer(state, from, 'run');
  let to = L ? L.to : monthEnd(monthKey(from));
  if (daysBetween(from, to) + 1 > LIMITS.maxRangeDays) to = addDays(from, LIMITS.maxRangeDays - 1);
  return { from, to: to < from ? from : to };
}

/* Camada de importação que deu origem a uma camada (edições apontam para a camada-mãe). */
function rootImport(state, layer) {
  const byId = new Map((state.layers || []).map(l => [l.id, l]));
  let l = layer, guard = 0;
  while (l && l.source !== 'import' && l.parent && guard++ < 100) l = byId.get(l.parent);
  return l && l.source === 'import' ? l : null;
}
const runIds = (layer, date) => layer && layer.modules && layer.modules.run && date >= layer.from && date <= layer.to ? layerIds(layer.modules.run, date) : null;

/* Item de corrida do Hybrid → blocos do contrato de envio. Cópia; o item não é alterado. */
export function blocksOf(item, choices = {}) {
  const tid = item.id;
  if (!item.blocks || !item.blocks.length) {
    // Corrida sem etapas: uma única etapa com a distância e o ritmo da própria corrida.
    const distM = item.km > 0 ? Math.round(item.km * 1000) : null;
    return [{ key: `${tid}.total`, type: 'trabalho', reps: 1, distM, durSec: null, paceSec: item.pace > 0 ? Math.round(item.pace) : null, rec: null }];
  }
  return item.blocks.map(b => {
    const key = `${tid}.${b.id}`;
    const out = { key, type: b.type, reps: b.reps || 1, distM: b.distM ?? null, durSec: b.durSec ?? null, paceSec: b.paceSec ?? null,
      // O app guarda a recuperação interna sem ritmo (protocolo importado assim); não se inventa alvo.
      rec: b.rec && (b.rec.distM || b.rec.durSec) ? { distM: b.rec.distM ?? null, durSec: b.rec.durSec ?? null, paceSec: b.rec.paceSec ?? null } : null };
    if (choices[key]) out.end = choices[key];
    if (choices[key + '.rec']) out.recEnd = choices[key + '.rec'];
    return out;
  });
}

/* Sessões elegíveis no período [from, to].
   Retorna { sessions, skipped, errors, warnings, range }.
   - Data com registro salvo (dia materializado) usa os itens congelados desse dia.
   - Sem registro, usa o planejamento vigente (camadas importadas / rotina semanal).
   - Exclui passado, hoje já iniciado, corridas marcadas como feitas e com registro vinculado. */
export async function collectSessions(state, { from, to, today, choices = {} }) {
  const errors = [], warnings = [], skipped = [];
  if (!isValidDate(from) || !isValidDate(to)) return { sessions: [], skipped, errors: [{ where: 'período', msg: 'datas inválidas' }], warnings };
  if (to < from) return { sessions: [], skipped, errors: [{ where: 'período', msg: 'o fim é anterior ao início' }], warnings };
  if (daysBetween(from, to) + 1 > LIMITS.maxRangeDays) return { sessions: [], skipped, errors: [{ where: 'período', msg: `máximo de ${LIMITS.maxRangeDays} dias por envio; escolha um período menor` }], warnings };
  const first = firstEligible(state, today);
  if (from < first) warnings.push({ where: 'período', msg: from < today ? 'datas passadas não são enviadas' : 'hoje já foi iniciado e não é enviado' });
  const start = from < first ? first : from;
  const sessions = [];
  const seen = new Map();
  for (const date of start <= to ? range(start, to) : []) {
    const rec = state.days[date];
    const items = (rec ? rec.items : plannedFor(state, date).items).filter(i => i.kind === 'run');
    const L = activeLayer(state, date, 'run');
    const R = L ? rootImport(state, L) : null;
    const rootList = R ? runIds(R, date) : null;
    const counts = {};
    items.forEach(i => { counts[i.id] = (counts[i.id] || 0) + 1; });
    for (const item of items) {
      if (rec && rec.done && rec.done[item.id]) { skipped.push({ date, name: item.title, why: 'concluída' }); continue; }
      if (findLinked(state.runs || [], date, item.id)) { skipped.push({ date, name: item.title, why: 'já registrada' }); continue; }
      if (counts[item.id] > 1) { errors.push({ where: date, msg: `“${item.title}” aparece ${counts[item.id]} vezes no mesmo dia; identidade ambígua — ajuste o dia ou escolha outro período` }); continue; }
      let id, provenance;
      const slot = rootList ? rootList.indexOf(item.id) + 1 : 0;
      if (slot > 0) { id = await legacyId(R.planId, date, slot); provenance = { kind: 'import', planId: R.planId, rev: R.rev, slot }; }
      else { id = await appId(date, item.id); provenance = { kind: 'app' }; }
      if (seen.has(id)) { errors.push({ where: date, msg: `identidade repetida entre “${seen.get(id)}” e “${item.title}”` }); continue; }
      seen.set(id, item.title);
      sessions.push({ id, date, name: String(item.title || '').trim(), ...(item.time ? { time: item.time } : {}), ...(item.notes || (item.blocks || []).some(b => b.note) ? { hasNotes: true } : {}), blocks: blocksOf(clone(item), choices), _provenance: provenance, _label: item.title });
    }
    // Sessões que a origem importada tinha neste dia e que não estão mais planejadas: evento antigo pode ficar.
    if (rootList) {
      const now = new Set(items.map(i => i.id));
      rootList.forEach((tid, k) => {
        if (!now.has(tid)) {
          const t = R.modules.run.templates.find(x => x.id === tid);
          warnings.push({ where: date, material: true, code: 'removed', msg: `“${t ? t.title || 'corrida' : 'corrida'}” (posição ${k + 1}) não está mais planejada neste dia; se já foi enviada, o evento antigo continua no Intervals.icu — nada é apagado` });
        }
      });
    }
    // Revisões anteriores do mesmo plano: a mesma posição pode ter outra corrida.
    if (R && rootList) {
      for (const old of (state.layers || []).filter(l => l.source === 'import' && l.planId === R.planId && l.rev < R.rev)) {
        const oldList = runIds(old, date);
        if (!oldList) continue;
        const nameOf = (layer, id) => { const t = layer.modules.run.templates.find(x => x.id === id); return t ? (t.title || 'corrida') : 'corrida'; };
        oldList.forEach((tid, k) => {
          const cur = rootList[k];
          // Reorganização: a corrida antiga continua no dia em outra posição, ou a nova já estava no dia
          // em outra posição. O ID por posição passaria a apontar para outro treino: bloqueia.
          if (cur != null && cur !== tid && (rootList.includes(tid) || oldList.includes(cur))) {
            errors.push({ where: date, code: 'rev-reordered', msg: `a revisão ${R.rev} reorganizou as corridas deste dia (posição ${k + 1}: “${nameOf(old, tid)}” → “${nameOf(R, cur)}”). Se este dia já foi enviado, o envio sobrescreveria um treino diferente; exclua este dia do período e ajuste o evento no Intervals.icu manualmente` });
            return;
          }
          if (cur == null) warnings.push({ where: date, material: true, code: 'rev-removed', msg: `a revisão ${old.rev} tinha “${nameOf(old, tid)}” na posição ${k + 1}; a revisão ${R.rev} não tem — evento antigo, se enviado, continua no Intervals.icu` });
          else if (cur !== tid) warnings.push({ where: date, material: true, code: 'rev-replaced', msg: `posição ${k + 1}: “${nameOf(old, tid)}” (revisão ${old.rev}) será substituída por “${nameOf(R, cur)}” (revisão ${R.rev}) no mesmo evento, se já tiver sido enviada` });
        });
      }
    }
  }
  if (sessions.length > LIMITS.maxSessions) errors.push({ where: 'período', msg: `${sessions.length} corridas; o limite é ${LIMITS.maxSessions} por envio — escolha um período menor` });
  return { sessions, skipped, errors, warnings, range: { from: start, to } };
}

/* Sessão sem campos internos (o que vai ao servidor). */
export const wire = s => { const { _provenance, _label, ...rest } = s; return rest; };
