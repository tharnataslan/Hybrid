/* Catálogos oficiais incorporados ao app (carregados sob demanda e guardados offline):
   - HYBRID-EXERCICIOS-ESSENCIAL-V1: 125 exercícios essenciais
   - TACO4-2011-T1-V1: 597 alimentos da TACO 4ª ed. (NEPA/UNICAMP, 2011), por 100 g da parte comestível
   Exercícios personalizados ficam no perfil do usuário (kv customExercises) com ID estável próprio. */

export const EX_CATALOG_ID = 'HYBRID-EXERCICIOS-ESSENCIAL-V1';
export const TACO_CATALOG_ID = 'TACO4-2011-T1-V1';
export const TACO_CITATION = 'NEPA/UNICAMP. Tabela Brasileira de Composição de Alimentos (TACO). 4ª edição revisada e ampliada. Campinas: NEPA/UNICAMP, 2011.';
/* Exercícios de tempo: o protocolo v1 ainda não prevê duração; não registrar segundos como repetições. */
export const TIMED_EXERCISES = new Set(['HYB-EX-286', 'HYB-EX-293']);

export const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const cache = { ex: null, taco: null };
const pending = {};
async function loadJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error('Catálogo indisponível (' + r.status + ')'); return r.json(); }

export function setCatalogs({ ex, taco } = {}) { if (ex) cache.ex = prepEx(ex); if (taco) cache.taco = prepTaco(taco); }
function prepEx(raw) {
  const list = raw.exercicios.map(e => ({ id: e.id, name: e.nome, muscle: e.musculo_principal, group: (raw.musculo_para_grupo || {})[e.musculo_principal] || e.musculo_principal, equipment: e.equipamentos || [], k: fold(e.nome) }));
  return { id: raw.catalogo_id, groupOf: raw.musculo_para_grupo || {}, list, byId: new Map(list.map(e => [e.id, e])) };
}
function prepTaco(raw) {
  const list = raw.alimentos.map(a => ({ ...a, k: fold(a.nome) }));
  return { id: raw.catalogo_id, raw, list, byId: new Map(list.map(a => [a.id, a])) };
}
export async function loadExercises() {
  if (cache.ex) return cache.ex;
  pending.ex ||= loadJSON('/data/exercicios.json').then(r => (cache.ex = prepEx(r)));
  return pending.ex;
}
export async function loadTaco() {
  if (cache.taco) return cache.taco;
  pending.taco ||= loadJSON('/data/taco4.json').then(r => (cache.taco = prepTaco(r)));
  return pending.taco;
}
export const exercisesReady = () => cache.ex;
export const tacoReady = () => cache.taco;

/* Exercício do catálogo ou personalizado */
export function findExercise(id, custom = []) {
  if (!id) return null;
  const c = custom.find(x => x.id === id);
  if (c) return { ...c, custom: true, group: cache.ex ? (cache.ex.groupOf[c.muscle] || c.muscle) : c.muscle };
  return cache.ex ? cache.ex.byId.get(id) || null : null;
}
export function searchExercises(q, custom = [], limit = 40) {
  const k = fold(q);
  const all = [...custom.map(c => ({ ...c, custom: true, k: fold(c.name), equipment: c.equipment || [] })), ...(cache.ex ? cache.ex.list : [])];
  const hits = k ? all.filter(e => e.k.includes(k)) : all;
  hits.sort((a, b) => (a.k.startsWith(k) ? 0 : 1) - (b.k.startsWith(k) ? 0 : 1) || a.name.localeCompare(b.name, 'pt-BR'));
  return hits.slice(0, limit);
}
export const muscleGroupOf = muscle => (cache.ex && cache.ex.groupOf[muscle]) || muscle || '';

export function findFood(id) { return cache.taco ? cache.taco.byId.get(id) || null : null; }
export function searchFoods(q, limit = 30) {
  if (!cache.taco) return [];
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return cache.taco.list.filter(a => words.every(w => a.k.includes(w))).sort((a, b) => (a.k.startsWith(words[0]) ? 0 : 1) - (b.k.startsWith(words[0]) ? 0 : 1) || a.codigo_taco - b.codigo_taco).slice(0, limit);
}

/* Totais nutricionais a partir do catálogo e das quantidades (g). Nunca converte indisponível em zero:
   se algum alimento não tiver o valor, o total é marcado como parcial. */
export const MAIN_NUTRIENTS = [['energia_kcal', 'Energia', 'kcal'], ['proteina_g', 'Proteína', 'g'], ['carboidratos_g', 'Carboidratos', 'g'], ['lipidios_g', 'Lipídios', 'g'], ['fibra_g', 'Fibra', 'g']];
export function nutrientTotals(foods, lookup = findFood) {
  const out = {};
  for (const [key] of MAIN_NUTRIENTS) out[key] = { value: 0, partial: false, any: false };
  let unknown = 0;
  for (const f of foods) {
    const a = f.food && lookup(f.food);
    if (!a || !(f.g > 0)) { unknown++; for (const [key] of MAIN_NUTRIENTS) out[key].partial = true; continue; }
    for (const [key] of MAIN_NUTRIENTS) {
      const v = a.nutrientes_por_100g[key];
      if (v == null) out[key].partial = true;
      else { out[key].value += v * f.g / 100; out[key].any = true; }
    }
  }
  return { totals: out, unknown };
}
export const STATUS_LABEL = { traco: 'Tr (traço)', nao_aplicavel: 'NA (não aplicável)', analise_nao_solicitada: 'não analisado', em_reavaliacao: 'em reavaliação' };
