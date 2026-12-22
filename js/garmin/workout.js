/* Integração Garmin (V1) — conversão pura de uma corrida planejada do Hybrid para o texto de
   treino estruturado do Intervals.icu. Sem DOM, sem banco, sem rede: o mesmo módulo roda no
   navegador (prévia) e na função servidor (envio), então o que é mostrado é o que é enviado.
   Semântica equivalente a hybrid-coach/scripts/exportar_garmin.py (conversor validado).

   Sessão (contrato entre o app e o servidor, versão 1):
   { id, date: 'AAAA-MM-DD', name, time?, hasNotes?, blocks: [Bloco] }
   Bloco: { key, type, reps, distM, durSec, paceSec, rec: { distM, durSec, paceSec } | null,
            end?: 'distancia'|'duracao', recEnd?: 'distancia'|'duracao' }
   Nada aqui altera o objeto recebido. */

export const GARMIN_CONTRACT = 1;
export const LIMITS = { maxSessions: 100, maxName: 90, maxSteps: 50, maxBlocks: 50, maxReps: 50, maxDescription: 12000, maxRangeDays: 92 };
export const LEGACY_PREFIX = 'hybrid-import-v1-';
export const INTENSITY = { aquecimento: 'warmup', trabalho: 'active', recuperacao: 'recovery', desaquecimento: 'cooldown', livre: 'other' };
const BLOCK_LABEL = { aquecimento: 'aquecimento', trabalho: 'trabalho', recuperacao: 'recuperação', desaquecimento: 'desaquecimento', livre: 'livre' };
const END = ['distancia', 'duracao'];

const isInt = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const optInt = (x, min, max) => x == null || isInt(x, min, max);

/* 400 → "0.4km"; 1000 → "1km"; 12345 → "12.345km" (mesma regra do conversor Python). */
export function fmtDistance(m) {
  const s = `${Math.floor(m / 1000)}.${String(m % 1000).padStart(3, '0')}`.replace(/0+$/, '').replace(/\.$/, '');
  return s + 'km';
}
/* 300 → "5m"; 90 → "90s". "m" é minuto na sintaxe do Intervals.icu. */
export const fmtTime = s => s % 60 === 0 ? `${s / 60}m` : `${s}s`;
/* 390 s/km → "6:30/km Pace" (ritmo absoluto; nunca percentual de limiar). */
export const fmtPaceTarget = p => `${Math.floor(p / 60)}:${String(p % 60).padStart(2, '0')}/km Pace`;

/* Medida que encerra a etapa. Ambas definidas exigem escolha explícita (afeta só a exportação). */
function measure(m, end, where, label, errors, warnings) {
  let d = m.distM ?? null, s = m.durSec ?? null;
  if (d != null && s != null) {
    if (!END.includes(end)) { errors.push({ where, code: 'ambiguous', msg: `${label}: tem distância e duração; escolha qual encerra a etapa no Garmin` }); return null; }
    warnings.push({ where, code: 'end-choice', msg: `${label}: encerra por ${end === 'distancia' ? 'distância' : 'duração'}; a outra medida fica só no Hybrid` });
    if (end === 'distancia') s = null; else d = null;
  }
  if (d != null) return fmtDistance(d);
  if (s != null) return fmtTime(s);
  errors.push({ where, code: 'no-measure', msg: `${label}: sem distância nem duração` });
  return null;
}
function line(m, intensity, end, where, label, errors, warnings) {
  const ms = measure(m, end, where, label, errors, warnings);
  if (ms == null) return null;
  let target = '';
  if (m.paceSec == null) warnings.push({ where, code: 'no-pace', material: true, msg: `${label}: sem ritmo-alvo; irá sem alvo (não é usado o ritmo geral)` });
  else target = ' ' + fmtPaceTarget(m.paceSec);
  return `- ${ms}${target} intensity=${intensity}`;
}

/* Valida a forma da sessão (tipos e faixas). Usado no servidor antes de qualquer conversão. */
export function sessionShapeErrors(s) {
  const e = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return ['sessão inválida'];
  if (typeof s.id !== 'string' || !/^[a-zA-Z0-9_-]{1,96}$/.test(s.id)) e.push('id inválido');
  if (typeof s.date !== 'string' || !isCivilDate(s.date)) e.push('data inválida');
  if (typeof s.name !== 'string') e.push('nome inválido');
  if (s.time != null && (typeof s.time !== 'string' || !/^\d{2}:\d{2}$/.test(s.time))) e.push('horário inválido');
  if (s.hasNotes != null && typeof s.hasNotes !== 'boolean') e.push('hasNotes inválido');
  if (!Array.isArray(s.blocks) || s.blocks.length < 1 || s.blocks.length > LIMITS.maxBlocks) e.push('etapas inválidas');
  else s.blocks.forEach((b, i) => {
    const w = `etapa ${i + 1}`;
    if (!b || typeof b !== 'object' || Array.isArray(b)) { e.push(w + ' inválida'); return; }
    if (typeof b.key !== 'string' || b.key.length > 200) e.push(w + ': chave inválida');
    if (!INTENSITY[b.type]) e.push(w + ': tipo inválido');
    if (!isInt(b.reps, 1, 1000)) e.push(w + ': repetições inválidas');
    if (!optInt(b.distM, 1, 1e6) || !optInt(b.durSec, 1, 86400) || !optInt(b.paceSec, 1, 3600)) e.push(w + ': medida inválida');
    if (b.end != null && !END.includes(b.end)) e.push(w + ': término inválido');
    if (b.recEnd != null && !END.includes(b.recEnd)) e.push(w + ': término da recuperação inválido');
    if (b.rec != null) {
      if (typeof b.rec !== 'object' || Array.isArray(b.rec)) e.push(w + ': recuperação inválida');
      else if (!optInt(b.rec.distM, 1, 1e6) || !optInt(b.rec.durSec, 1, 86400) || !optInt(b.rec.paceSec, 1, 3600)) e.push(w + ': recuperação inválida');
      else { const extra = Object.keys(b.rec).filter(k => !['distM', 'durSec', 'paceSec'].includes(k)); if (extra.length) e.push(w + ': campo não suportado na recuperação'); }
    }
    const extra = Object.keys(b).filter(k => !['key', 'type', 'reps', 'distM', 'durSec', 'paceSec', 'rec', 'end', 'recEnd'].includes(k));
    if (extra.length) e.push(w + ': campo não suportado');
  });
  const extra = Object.keys(s).filter(k => !['id', 'date', 'name', 'time', 'hasNotes', 'blocks'].includes(k));
  if (extra.length) e.push('campo não suportado: ' + extra.join(', '));
  return e;
}

/* Converte uma sessão em { description, steps, expanded, errors, warnings }. Determinístico. */
export function convertSession(s) {
  const errors = [], warnings = [];
  const name = String(s.name ?? '').trim();
  if (!name) errors.push({ where: s.id, code: 'name', msg: 'corrida sem nome' });
  else if (name.length > LIMITS.maxName) errors.push({ where: s.id, code: 'name', msg: `nome com ${name.length} caracteres; o limite do envio é ${LIMITS.maxName}` });
  if (s.time) warnings.push({ where: s.id, code: 'time', msg: `horário ${s.time} fica no Hybrid; o Intervals.icu recebe só o dia` });
  if (s.hasNotes) warnings.push({ where: s.id, code: 'notes', msg: 'observações (inclusive FC/esforço) ficam no Hybrid; o Garmin recebe medidas e ritmos' });
  const chunks = [];
  let steps = 0, expanded = 0;
  s.blocks.forEach((b, i) => {
    const label = `etapa ${i + 1} (${BLOCK_LABEL[b.type] || b.type})`;
    const where = b.key;
    const n = b.reps;
    if (n > LIMITS.maxReps) { errors.push({ where, code: 'reps', msg: `${label}: mais de ${LIMITS.maxReps} repetições` }); return; }
    const intensity = b.type === 'trabalho' && n > 1 ? 'interval' : INTENSITY[b.type];
    const w = line(b, intensity, b.end, where, label, errors, warnings);
    const rec = b.rec && (b.rec.distM != null || b.rec.durSec != null) ? b.rec : null;
    if (rec && n > 1) {
      const r = line(rec, 'recovery', b.recEnd, where + '.rec', label + ', recuperação', errors, warnings);
      if (w == null || r == null) return;
      // n repetições têm n−1 recuperações: grupo (n−1)× trabalho+recuperação e o último esforço separado.
      if (n === 2) { chunks.push(`${w}\n${r}\n${w}`); steps += 3; }
      else { chunks.push(`${n - 1}x\n${w}\n${r}\n\n${w}`); steps += 4; }
      expanded += 2 * n - 1;
    } else if (n > 1) {
      if (w == null) return;
      chunks.push(Array(n).fill(w).join('\n')); steps += n; expanded += n;
    } else {
      if (rec) warnings.push({ where, code: 'rec-ignored', msg: `${label}: recuperação interna ignorada (repetição única)` });
      if (w == null) return;
      chunks.push(w); steps += 1; expanded += 1;
    }
  });
  if (steps > LIMITS.maxSteps || expanded > LIMITS.maxSteps) errors.push({ where: s.id, code: 'steps', msg: `mais de ${LIMITS.maxSteps} passos (${Math.max(steps, expanded)}); não é dividido automaticamente` });
  const description = chunks.join('\n\n');
  if (description.length > LIMITS.maxDescription) errors.push({ where: s.id, code: 'size', msg: 'descrição do treino grande demais' });
  return { name, description, steps, expanded, errors, warnings };
}

/* Somente exibição: traduz o texto enviado ao Intervals.icu para leitura na prévia, linha a linha.
   Não altera o que é enviado; linhas fora do padrão aparecem como estão. */
const STEP_LABEL = { warmup: 'aquecimento', active: 'corrida', interval: 'tiro', recovery: 'recuperação', cooldown: 'desaquecimento', other: 'livre' };
function readableMeasure(t) {
  let m = /^(\d+)(?:\.(\d+))?km$/.exec(t);
  if (m) { const meters = +m[1] * 1000 + (m[2] ? +m[2].padEnd(3, '0') : 0); return meters < 1000 ? `${meters} m` : `${String(meters / 1000).replace('.', ',')} km`; }
  if ((m = /^(\d+)m$/.exec(t))) return `${m[1]} min`;
  if ((m = /^(\d+)s$/.exec(t))) { const s = +m[1]; return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`; }
  return null;
}
export function readableSteps(description) {
  return String(description || '').split('\n').map(l => {
    const rep = /^(\d+)x$/.exec(l);
    if (rep) return `Repetir ${rep[1]}×`;
    const m = /^- (\S+)(?: (\d+:\d{2})\/km Pace)? intensity=(\w+)$/.exec(l);
    const ms = m && readableMeasure(m[1]);
    if (!ms || !STEP_LABEL[m[3]]) return l;
    return `${ms}${m[2] ? ` a ${m[2]}/km` : ''} · ${STEP_LABEL[m[3]]}`;
  }).join('\n');
}

/* Evento do Intervals.icu (bulk upsert). Data civil sem fuso: nunca converter para UTC. */
export function toEvent(s, conv) {
  return { category: 'WORKOUT', type: 'Run', start_date_local: s.date + 'T00:00:00', name: conv.name, description: conv.description, external_id: s.id };
}

export function isCivilDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === s;
}

/* ---------- identidade estável ---------- */
async function sha256hex(text) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
/* Igual a stable_id() do conversor Python: JSON compacto UTF-8 de [plano_id, data, slot]. */
export async function legacyId(planId, date, slot) {
  const h = (await sha256hex(JSON.stringify([planId, date, slot]))).slice(0, 32);
  return `${LEGACY_PREFIX}plano-${date}-${slot}-${h}`;
}
/* Corridas fora de importação (rotina semanal do app): namespace próprio, por data + id do item. */
export async function appId(date, itemId) {
  const h = (await sha256hex(JSON.stringify(['hybrid-app', date, itemId]))).slice(0, 32);
  return `hybrid-app-v1-${date}-${h}`;
}
export const ID_PATTERN = /^(hybrid-import-v1-plano-\d{4}-\d{2}-\d{2}-\d{1,3}-[0-9a-f]{32}|hybrid-app-v1-\d{4}-\d{2}-\d{2}-[0-9a-f]{32})$/;

/* Resumo estável do lote: vincula a confirmação ao conteúdo exato da prévia. */
export function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
export const batchDigest = async sessions => (await sha256hex(stable(sessions))).slice(0, 32);
