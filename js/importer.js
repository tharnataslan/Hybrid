/* Importador do planejamento (protocolo Hybrid v1.0). Funções puras, sem DOM nem banco:
   1) valida o arquivo contra o esquema oficial (data/import-schema-v1.json);
   2) valida a semântica (datas, referências, catálogos, revisões);
   3) monta a prévia e a "camada" de planejamento a gravar.
   Nada é gravado aqui: a gravação atômica acontece em store.applyImport após confirmação. */
import { isValidDate, addDays, daysBetween, range, uid } from './util.js';
import { normalizeSet, normalizeExercise, normalizeBlock, normalizeFood, RUN_TYPES, plannedFor, activeLayer } from './model.js';
import { EX_CATALOG_ID, TACO_CATALOG_ID } from './catalog.js';

export const IMPORT_VERSION = '1.0';
export const MAX_DAYS = 31;            // limite aplicado ao período
export const MAX_BYTES = 2 * 1024 * 1024;
export const MOD_MAP = { alimentacao: 'meal', musculacao: 'strength', corrida: 'run', hidratacao: 'water', habitos: 'habit' };
export const MOD_LABEL = { alimentacao: 'Alimentação', musculacao: 'Musculação', corrida: 'Corrida', hidratacao: 'Hidratação', habitos: 'Hábitos' };
const WEEK_KEYS = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6 };
const SET_TYPE = { aquecimento: 'warmup', feeder: 'feeder', normal: 'normal', ate_falha: 'failure' };

/* ---------- 1. validação estrutural (subconjunto de JSON Schema usado pelo contrato) ---------- */
export function validateSchema(schema, data) {
  const errors = [];
  const resolve = s => { while (s && s.$ref) s = s.$ref.replace('#/$defs/', '').split('/').reduce((o, k) => o[k], schema.$defs); return s; };
  const typeOf = v => v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;
  const okType = (t, v) => { const a = typeOf(v); return t === a || (t === 'number' && a === 'integer'); };
  function check(s, v, path, out) {
    s = resolve(s);
    if (s.anyOf) {
      for (const alt of s.anyOf) { const tmp = []; check(alt, v, path, tmp); if (!tmp.length) return; }
      out.push({ path, msg: 'valor inválido' + (v === null ? ' (null não permitido)' : '') });
      return;
    }
    if ('const' in s && v !== s.const) { out.push({ path, msg: `deve ser "${s.const}"` }); return; }
    if (s.enum && !s.enum.includes(v)) { out.push({ path, msg: `valor não suportado "${v}" (use: ${s.enum.join(', ')})` }); return; }
    if (s.type && !okType(s.type, v)) { out.push({ path, msg: `tipo inválido: esperado ${({ object: 'objeto', array: 'lista', string: 'texto', integer: 'número inteiro', number: 'número' })[s.type] || s.type}` }); return; }
    if (typeof v === 'string') {
      if (s.minLength != null && v.length < s.minLength) out.push({ path, msg: 'texto vazio' });
      if (s.maxLength != null && v.length > s.maxLength) out.push({ path, msg: `texto acima de ${s.maxLength} caracteres` });
      if (s.pattern && !new RegExp(s.pattern).test(v)) out.push({ path, msg: `formato inválido "${v}"` });
    }
    if (typeof v === 'number') {
      if (s.minimum != null && v < s.minimum) out.push({ path, msg: `deve ser ≥ ${s.minimum}` });
      if (s.exclusiveMinimum != null && v <= s.exclusiveMinimum) out.push({ path, msg: `deve ser maior que ${s.exclusiveMinimum}` });
    }
    if (Array.isArray(v)) {
      if (s.minItems != null && v.length < s.minItems) out.push({ path, msg: `lista precisa de ao menos ${s.minItems} item(ns)` });
      if (s.uniqueItems && new Set(v.map(x => JSON.stringify(x))).size !== v.length) out.push({ path, msg: 'IDs repetidos na mesma lista' });
      if (s.items) v.forEach((x, i) => check(s.items, x, [...path, i], out));
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const r of s.required || []) if (!(r in v)) out.push({ path, msg: `campo obrigatório ausente: ${r}` });
      if (s.minProperties != null && Object.keys(v).length < s.minProperties) out.push({ path, msg: 'inclua ao menos um módulo' });
      for (const [k, x] of Object.entries(v)) {
        if (s.propertyNames) check(s.propertyNames, k, [...path, k], out);
        if (s.properties && s.properties[k]) check(s.properties[k], x, [...path, k], out);
        else if (s.additionalProperties === false) out.push({ path: [...path, k], msg: 'propriedade não suportada' });
        else if (s.additionalProperties && typeof s.additionalProperties === 'object') check(s.additionalProperties, x, [...path, k], out);
      }
    }
  }
  check(schema, data, [], errors);
  return errors.map(e => ({ where: friendlyPath(data, e.path), msg: e.msg }));
}
/* Caminho legível: usa o id dos objetos quando existir. Ex.: musculacao > treino_a > ex_a > s2 */
function friendlyPath(data, path) {
  const out = [];
  let cur = data;
  for (let i = 0; i < path.length; i++) {
    const k = path[i];
    const next = cur == null ? undefined : cur[k];
    if (k === 'modulos') { cur = next; continue; }
    if (typeof k === 'number') out.push(next && typeof next === 'object' && next.id ? next.id : `item ${k + 1}`);
    else if (!['modelos', 'exercicios', 'series', 'blocos', 'alimentos'].includes(k)) out.push(k);
    cur = next;
  }
  return out.join(' > ') || 'arquivo';
}

/* Hash estável do conteúdo (chaves ordenadas) para comparar revisões. */
export function stableStringify(v) {
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
export function hashOf(v) {
  const s = stableStringify(v);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822507); }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/* ---------- 2 e 3. semântica, prévia e camada ----------
   ctx: { schema, exercises (byId Map), customExercises [], taco (byId Map), state, today } */
export function analyzeImport(data, ctx) {
  const errors = [], warnings = [], conflicts = [];
  const err = (where, msg) => errors.push({ where, msg });
  const warn = (where, msg) => warnings.push({ where, msg });
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { errors: [{ where: 'arquivo', msg: 'o arquivo não contém um objeto JSON' }], warnings, conflicts };
  if (data.versao !== IMPORT_VERSION) return { errors: [{ where: 'versao', msg: `versão "${data.versao ?? '–'}" não suportada; este app aceita "${IMPORT_VERSION}"` }], warnings, conflicts };
  errors.push(...validateSchema(ctx.schema, data));
  if (errors.length) return { errors, warnings, conflicts };

  const { state, today } = ctx;
  const P = data.periodo;
  if (!isValidDate(P.inicio)) err('periodo > inicio', `data inexistente "${P.inicio}"`);
  if (!isValidDate(P.fim)) err('periodo > fim', `data inexistente "${P.fim}"`);
  if (errors.length) return { errors, warnings, conflicts };
  if (P.fim < P.inicio) err('periodo', 'o fim é anterior ao início');
  else if (daysBetween(P.inicio, P.fim) + 1 > MAX_DAYS) err('periodo', `o período tem ${daysBetween(P.inicio, P.fim) + 1} dias; o limite aplicado é ${MAX_DAYS} dias`);

  const present = Object.keys(data.modulos);
  if (present.includes('musculacao') && data.catalogos.exercicios !== EX_CATALOG_ID) err('catalogos > exercicios', `catálogo "${data.catalogos.exercicios ?? 'ausente'}" não disponível; use "${EX_CATALOG_ID}"`);
  if (present.includes('alimentacao') && data.catalogos.taco !== TACO_CATALOG_ID) err('catalogos > taco', `catálogo "${data.catalogos.taco ?? 'ausente'}" não disponível; use "${TACO_CATALOG_ID}"`);

  // Revisões do mesmo plano
  const key = `${data.plano_id}#${data.revisao}`;
  const hash = hashOf(data);
  const same = (state.layers || []).filter(l => l.source === 'import' && l.planId === data.plano_id);
  const maxRev = same.reduce((m, l) => Math.max(m, l.rev), 0);
  const twin = same.find(l => l.rev === data.revisao);
  let duplicate = false;
  if (twin && twin.hash === hash) duplicate = true;
  else if (twin) err('revisao', `a revisão ${data.revisao} de "${data.plano_id}" já foi importada com conteúdo diferente; gere a revisão ${maxRev + 1}`);
  else if (data.revisao < maxRev) err('revisao', `revisão ${data.revisao} é anterior à revisão ${maxRev} já importada e não pode sobrescrevê-la`);

  // Datas aplicáveis: passado preservado; hoje só se ainda não iniciado
  const todayStarted = !!state.days[today];
  const firstOk = todayStarted ? addDays(today, 1) : today;
  const from = P.inicio > firstOk ? P.inicio : firstOk;
  if (P.inicio < firstOk && P.fim >= P.inicio) {
    if (P.inicio < today) warn('periodo', `datas passadas (${P.inicio} a ${addDays(today, -1) < P.fim ? addDays(today, -1) : P.fim}) serão preservadas e não serão alteradas`);
    if (todayStarted && P.inicio <= today && P.fim >= today) warn('periodo', 'hoje já foi iniciado e será mantido como está; o plano vale a partir de amanhã');
  }
  if (!errors.length && from > P.fim) err('periodo', 'todas as datas do período já passaram; nada pode ser aplicado');

  const prefix = data.plano_id;
  const modules = {};
  const summary = {};
  for (const [name, mod] of Object.entries(data.modulos)) {
    const m = MOD_MAP[name];
    const ids = new Set();
    mod.modelos.forEach(t => { if (ids.has(t.id)) err(`${name} > ${t.id}`, 'ID repetido no módulo'); ids.add(t.id); });
    for (const [wk, list] of Object.entries(mod.semana)) list.forEach(id => { if (!ids.has(id)) err(`${name} > semana > ${wk}`, `referência inexistente "${id}"`); });
    for (const [d, list] of Object.entries(mod.excecoes)) {
      if (!isValidDate(d)) err(`${name} > excecoes > ${d}`, 'data inexistente');
      else if (d < P.inicio || d > P.fim) err(`${name} > excecoes > ${d}`, 'data fora do período');
      list.forEach(id => { if (!ids.has(id)) err(`${name} > excecoes > ${d}`, `referência inexistente "${id}"`); });
    }
    if (m === 'water') {
      for (const [wk, list] of Object.entries(mod.semana)) if (list.length > 1) err(`${name} > semana > ${wk}`, 'no máximo uma meta de hidratação por dia');
      for (const [d, list] of Object.entries(mod.excecoes)) if (list.length > 1) err(`${name} > excecoes > ${d}`, 'no máximo uma meta de hidratação por data');
    }
    const gid = id => `${prefix}:${m}:${id}`;
    const templates = mod.modelos.map(t => convertTemplate(name, t, gid, ctx, err, warn));
    const week = {};
    for (const [wk, list] of Object.entries(mod.semana)) week[WEEK_KEYS[wk]] = list.map(gid);
    const exceptions = Object.fromEntries(Object.entries(mod.excecoes).map(([d, l]) => [d, l.map(gid)]));
    modules[m] = { templates, week, exceptions };
    const empty = !mod.modelos.length && Object.values(mod.semana).every(l => !l.length);
    if (empty) warn(name, `módulo vazio: limpará o planejamento de ${MOD_LABEL[name].toLowerCase()} de ${fmtD(from)} a ${fmtD(P.fim)} (o histórico não é alterado)`);
    summary[name] = { templates: mod.modelos.length, empty };
  }
  if (errors.length) return { errors, warnings, conflicts };

  const layer = { id: uid(), source: 'import', planId: data.plano_id, rev: data.revisao, key, hash, name: data.nome, period: { start: P.inicio, end: P.fim }, from, to: P.fim, createdAt: Date.now(), catalogs: { ...data.catalogos }, modules };
  // Contagens antes/depois por módulo nas datas aplicáveis
  const dates = range(from, P.fim);
  const sim = { ...state, layers: [...(state.layers || []), layer] };
  for (const [name] of Object.entries(data.modulos)) {
    const m = MOD_MAP[name];
    let before = 0, after = 0, activeDays = 0;
    for (const d of dates) {
      const a = count(plannedFor(state, d), m), b = count(plannedFor(sim, d), m);
      before += a; after += b; if (b) activeDays++;
    }
    Object.assign(summary[name], { before, after, activeDays, restDays: dates.length - activeDays });
  }
  // Dias já ajustados manualmente no período: preservados (conflito informado, nunca apagado)
  for (const d of dates) {
    const rec = state.days[d];
    if (rec && rec.custom) conflicts.push({ date: d, msg: 'dia ajustado manualmente: será mantido; use "Restaurar planejamento" nesse dia para aplicar o plano' });
  }
  const preview = { name: data.nome, planId: data.plano_id, rev: data.revisao, period: { ...P }, from, to: P.fim, days: dates.length, modules: summary, absent: Object.keys(MOD_MAP).filter(k => !present.includes(k)), replaces: same.length ? maxRev : null, duplicate };
  return { errors, warnings, conflicts, preview, layer, duplicate };
}
const fmtD = d => `${+d.slice(8)}/${d.slice(5, 7)}`;
const count = (p, m) => m === 'water' ? (p.waterGoal > 0 ? 1 : 0) : p.items.filter(i => i.kind === m).length;

function convertTemplate(name, t, gid, ctx, err, warn) {
  const base = `${name} > ${t.id}`;
  const dupCheck = (list, where) => { const s = new Set(); list.forEach(x => { if (s.has(x.id)) err(`${where} > ${x.id}`, 'ID repetido'); s.add(x.id); }); };
  if (name === 'musculacao') {
    dupCheck(t.exercicios, base);
    const exercises = t.exercicios.map(e => {
      const where = `${base} > ${e.id}`;
      const cat = (ctx.customExercises || []).find(c => c.id === e.exercicio_id) || (ctx.exercises && ctx.exercises.get(e.exercicio_id));
      if (!cat) err(where, `exercício inexistente "${e.exercicio_id}"`);
      dupCheck(e.series, where);
      e.series.forEach(s => { if (s.repeticoes_min > s.repeticoes_max) err(`${where} > ${s.id}`, 'repetições mínimas maiores que as máximas'); });
      return normalizeExercise({ id: e.id, ex: e.exercicio_id, name: cat ? (cat.name || cat.nome) : e.exercicio_id, muscle: cat ? (cat.muscle || cat.musculo_principal) : '', sets: e.series.map(s => normalizeSet({ id: s.id, type: SET_TYPE[s.tipo], reps: s.repeticoes_min, repsMax: s.repeticoes_max, load: s.carga_kg, note: s.observacao })) });
    });
    return { id: gid(t.id), name: t.nome, time: t.horario || '', desc: t.observacao || '', groups: [], exercises };
  }
  if (name === 'corrida') {
    dupCheck(t.blocos, base);
    const blocks = t.blocos.map(b => {
      const where = `${base} > bloco ${b.id}`;
      if (!b.distancia_m && !b.duracao_s) err(where, 'informe distância ou duração');
      if (b.recuperacao) {
        if (!b.recuperacao.distancia_m && !b.recuperacao.duracao_s) err(where, 'recuperação sem distância nem duração');
        else if (b.repeticoes === 1) warn(where, 'recuperação interna ignorada: só ocorre entre repetições (crie um bloco de recuperação se quiser uma pausa final)');
      }
      return normalizeBlock({ id: b.id, type: b.tipo, reps: b.repeticoes, distM: b.distancia_m, durSec: b.duracao_s, paceSec: b.ritmo_s_km, rec: b.recuperacao && b.repeticoes > 1 ? { distM: b.recuperacao.distancia_m, durSec: b.recuperacao.duracao_s } : null, note: b.observacao });
    });
    // Conferência da soma, quando todos os blocos têm distância
    if (t.distancia_m != null && blocks.every(b => b.distM && (!b.rec || b.rec.distM || !b.rec.durSec))) {
      const sum = blocks.reduce((s, b) => s + b.reps * b.distM + (b.rec && b.rec.distM ? (b.reps - 1) * b.rec.distM : 0), 0);
      if (sum !== t.distancia_m) warn(base, `distância total ${t.distancia_m} m difere da soma dos blocos (${sum} m); mantido o valor do arquivo`);
    }
    return { id: gid(t.id), type: t.tipo, title: t.nome, time: t.horario || '', km: t.distancia_m != null ? t.distancia_m / 1000 : null, pace: t.ritmo_s_km ?? null, blocks, notes: t.observacao || '' };
  }
  if (name === 'alimentacao') {
    dupCheck(t.alimentos, base);
    const foods = t.alimentos.map(a => {
      const f = ctx.taco && ctx.taco.get(a.alimento_id);
      if (!f) err(`${base} > ${a.id}`, `alimento inexistente "${a.alimento_id}"`);
      return normalizeFood({ id: a.id, food: a.alimento_id, name: f ? f.nome : a.alimento_id, g: a.quantidade_g });
    });
    return { id: gid(t.id), name: t.nome, time: t.horario, desc: t.observacao || '', active: true, foods };
  }
  if (name === 'hidratacao') return { id: gid(t.id), ml: t.meta_ml, note: t.observacao || '' };
  return { id: gid(t.id), name: t.nome, time: t.horario || '', detail: t.observacao || '' };
}

/* Catálogo para a Skill do Claude: IDs e nomes oficiais, inclusive exercícios personalizados. */
export function catalogExport({ exercises, customExercises, taco }) {
  return {
    formato: 'hybrid-catalogo-para-planejamento', protocolo: IMPORT_VERSION, gerado_em: new Date().toISOString().slice(0, 10),
    limite_periodo_dias: MAX_DAYS,
    tipos_corrida: Object.keys(RUN_TYPES),
    catalogos: {
      exercicios: { id: EX_CATALOG_ID, itens: exercises.map(e => ({ id: e.id, nome: e.name, musculo_principal: e.muscle, equipamentos: e.equipment })) },
      exercicios_personalizados: customExercises.map(e => ({ id: e.id, nome: e.name, musculo_principal: e.muscle || '', equipamentos: e.equipment || [] })),
      taco: { id: TACO_CATALOG_ID, itens: taco.map(a => ({ id: a.id, nome: a.nome, categoria: a.categoria })) },
    },
  };
}
export { activeLayer };
