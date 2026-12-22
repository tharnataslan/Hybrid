/* Integração Garmin V1 — testes offline com fixtures sintéticas e mocks.
   Nenhum teste acessa a rede, o Intervals.icu real ou usa chave real. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeImport } from '../js/importer.js';
import { normalizePlan, materialize } from '../js/model.js';
import { convertSession, fmtDistance, fmtTime, fmtPaceTarget, legacyId, appId, batchDigest, sessionShapeErrors, LIMITS, ID_PATTERN, readableSteps } from '../js/garmin/workout.js';
import { collectSessions, suggestedRange, wire, blocksOf } from '../js/garmin/plan.js';
import { handleStatus, handleSend, classify, INTERVALS_URL, MAX_BODY, _resetRateLimit } from '../server/garmin/handler.js';

const json = p => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const schema = json('../data/import-schema-v1.json');
const PLAN = json('./fixtures/garmin-plano-sintetico.json');
const GOLDEN = json('./fixtures/garmin-python-golden.json');
const TODAY = '2026-12-20';
const clone = o => JSON.parse(JSON.stringify(o));

const emptyState = () => ({ settings: {}, meta: { startDate: '2026-12-01' }, profile: {}, customExercises: [], versions: [], days: {}, runs: [], strength: [], measures: [], layers: [] });
function importInto(state, plan, today = TODAY, createdAt) {
  const r = analyzeImport(clone(plan), { schema, exercises: new Map(), customExercises: [], taco: new Map(), state, today });
  assert.deepEqual(r.errors, [], JSON.stringify(r.errors));
  if (createdAt) r.layer.createdAt = createdAt;
  state.layers.push(r.layer);
  return r.layer;
}
const block = (o = {}) => ({ key: 't.b', type: 'trabalho', reps: 1, distM: null, durSec: null, paceSec: null, rec: null, ...o });
const sess = (blocks, o = {}) => ({ id: 'hybrid-app-v1-2027-01-05-' + 'a'.repeat(32), date: '2027-01-05', name: 'Teste', blocks, ...o });

/* ---------------- conversor ---------------- */
test('conversor: unidades (metros → km, segundos/minutos, s/km → pace absoluto)', () => {
  assert.equal(fmtDistance(400), '0.4km'); assert.equal(fmtDistance(1000), '1km'); assert.equal(fmtDistance(12345), '12.345km'); assert.equal(fmtDistance(50), '0.05km');
  assert.equal(fmtTime(300), '5m'); assert.equal(fmtTime(90), '90s'); assert.equal(fmtTime(3600), '60m');
  assert.equal(fmtPaceTarget(390), '6:30/km Pace'); assert.equal(fmtPaceTarget(305), '5:05/km Pace');
});
test('conversor: contínuo e blocos aquecimento/trabalho/desaquecimento', () => {
  assert.equal(convertSession(sess([block({ distM: 5000, paceSec: 372 })])).description, '- 5km 6:12/km Pace intensity=active');
  const c = convertSession(sess([block({ type: 'aquecimento', durSec: 300, paceSec: 390 }), block({ durSec: 300, paceSec: 360 }), block({ type: 'desaquecimento', durSec: 300, paceSec: 390 })]));
  assert.equal(c.description, '- 5m 6:30/km Pace intensity=warmup\n\n- 5m 6:00/km Pace intensity=active\n\n- 5m 6:30/km Pace intensity=cooldown');
  assert.deepEqual(c.errors, []); assert.equal(c.warnings.length, 0);
});
test('conversor: 3 repetições têm 2 recuperações internas; N=2 explícito; N=1 ignora recuperação', () => {
  const r3 = convertSession(sess([block({ reps: 3, distM: 400, paceSec: 330, rec: { distM: null, durSec: 60, paceSec: 390 } })]));
  assert.equal(r3.description, '2x\n- 0.4km 5:30/km Pace intensity=interval\n- 1m 6:30/km Pace intensity=recovery\n\n- 0.4km 5:30/km Pace intensity=interval');
  assert.equal(r3.steps, 4); assert.equal(r3.expanded, 5);
  const r2 = convertSession(sess([block({ reps: 2, distM: 1000, paceSec: 340, rec: { distM: 200, durSec: null, paceSec: null } })]));
  assert.equal(r2.description, '- 1km 5:40/km Pace intensity=interval\n- 0.2km intensity=recovery\n- 1km 5:40/km Pace intensity=interval');
  const r1 = convertSession(sess([block({ reps: 1, durSec: 120, paceSec: 360, rec: { distM: null, durSec: 60, paceSec: null } })]));
  assert.equal(r1.description, '- 2m 6:00/km Pace intensity=active');
  assert.ok(r1.warnings.some(w => w.code === 'rec-ignored'));
  // recuperação explícita final é um bloco próprio, nunca adicionada sozinha
  const fin = convertSession(sess([block({ reps: 2, durSec: 30, paceSec: 250 }), block({ type: 'recuperacao', durSec: 60 })]));
  assert.equal(fin.description, '- 30s 4:10/km Pace intensity=interval\n- 30s 4:10/km Pace intensity=interval\n\n- 1m intensity=recovery');
});
test('conversor: etapa sem ritmo gera aviso material e não herda ritmo geral', () => {
  const c = convertSession(sess([block({ durSec: 600 })]));
  assert.equal(c.description, '- 10m intensity=active');
  assert.ok(c.warnings.some(w => w.code === 'no-pace' && w.material));
});
test('conversor: distância e duração exigem escolha explícita', () => {
  const b = block({ distM: 400, durSec: 132, paceSec: 330 });
  const c = convertSession(sess([b]));
  assert.ok(c.errors.some(e => e.code === 'ambiguous'));
  assert.equal(convertSession(sess([{ ...b, end: 'distancia' }])).description, '- 0.4km 5:30/km Pace intensity=active');
  assert.equal(convertSession(sess([{ ...b, end: 'duracao' }])).description, '- 132s 5:30/km Pace intensity=active');
  assert.ok(convertSession(sess([{ ...b, end: 'duracao' }])).warnings.some(w => w.code === 'end-choice'));
});
test('conversor: inválidos e limites (50 passos, nome 90, sem medida)', () => {
  assert.ok(convertSession(sess([block({})])).errors.some(e => e.code === 'no-measure'));
  assert.ok(convertSession(sess([block({ reps: 30, distM: 200, paceSec: 300, rec: { distM: 200, durSec: null, paceSec: null } })])).errors.some(e => e.code === 'steps'));
  assert.ok(convertSession(sess([block({ reps: 51, durSec: 20 })])).errors.some(e => e.code === 'reps'));
  assert.ok(convertSession(sess([block({ durSec: 60 })], { name: 'x'.repeat(91) })).errors.some(e => e.code === 'name'));
  assert.equal(convertSession(sess([block({ reps: 50, durSec: 20, paceSec: 250 })])).errors.length, 0);
  assert.ok(sessionShapeErrors(sess([block({ durSec: -1 })])).length);
  assert.ok(sessionShapeErrors(sess([block({ durSec: 60, extra: 1 })])).length);
  assert.ok(sessionShapeErrors({ ...sess([block({ durSec: 60 })]), athlete: 123 }).length);
  assert.equal(sessionShapeErrors(sess([block({ durSec: 60 })])).length, 0);
});
test('conversor: não altera a sessão recebida', () => {
  const s = sess([block({ reps: 3, distM: 400, paceSec: 330, rec: { distM: null, durSec: 60, paceSec: null } })]);
  const before = JSON.stringify(s);
  convertSession(s);
  assert.equal(JSON.stringify(s), before);
});

/* ---------------- calendário, identidade e paridade com o conversor Python ---------------- */
test('paridade com exportar_garmin.py: mesmas datas, IDs, nomes e descrições', async () => {
  const state = emptyState();
  importInto(state, PLAN);
  const r = await collectSessions(state, { from: '2027-01-01', to: '2027-01-31', today: TODAY });
  assert.deepEqual(r.errors, []);
  assert.equal(r.sessions.length, GOLDEN.treinos.length);
  r.sessions.forEach((s, i) => {
    const g = GOLDEN.treinos[i];
    assert.equal(s.date, g.data);
    assert.equal(s.id, 'hybrid-import-v1-' + g.id, `id em ${s.date}`);
    const c = convertSession(s);
    assert.equal(c.name, g.nome);
    assert.equal(c.description, g.descricao, `descrição em ${s.date}`);
  });
  // descanso por exceção vazia e duas sessões no mesmo dia, com slot original
  assert.ok(!r.sessions.some(s => s.date === '2027-01-02'));
  assert.deepEqual(r.sessions.filter(s => s.date === '2027-01-12').map(s => s.name), ['Fixture tiros', 'Fixture contínuo']);
});
test('identidade: hash igual ao Python e estável em exportações repetidas', async () => {
  assert.equal(await legacyId('fixture-garmin', '2027-01-05', 1), 'hybrid-import-v1-' + GOLDEN.treinos.find(t => t.data === '2027-01-05').id);
  assert.match(await legacyId('plano-ç', '2027-01-05', 2), ID_PATTERN); // Unicode sem escape, como ensure_ascii=False
  const state = emptyState(); importInto(state, PLAN);
  const a = await collectSessions(state, { from: '2027-01-01', to: '2027-01-31', today: TODAY });
  const b = await collectSessions(state, { from: '2027-01-10', to: '2027-01-31', today: TODAY });
  const idsA = new Map(a.sessions.map(s => [s.date + s.name, s.id]));
  b.sessions.forEach(s => assert.equal(s.id, idsA.get(s.date + s.name), 'período menor não renumera'));
  assert.equal(await batchDigest(a.sessions.map(wire)), await batchDigest(clone(a.sessions).map(wire)));
});
test('calendário: hoje com outros itens marcados entra; passado, concluída e registrada não entram', async () => {
  const state = emptyState(); importInto(state, PLAN);
  const today = '2027-01-05'; // terça: contínuo
  let r = await collectSessions(state, { from: '2027-01-01', to: '2027-01-08', today });
  assert.deepEqual(r.sessions.map(s => s.date), ['2027-01-05', '2027-01-07']);
  const id = r.sessions[0].id;
  const day = materialize(state, today);
  day.items.push({ id: 'cafe', kind: 'meal', title: 'Café' }); day.done.cafe = 1;
  state.days[today] = day;
  assert.equal(suggestedRange(state, today).from, today);
  r = await collectSessions(state, { from: '2027-01-01', to: '2027-01-08', today });
  assert.deepEqual(r.sessions.map(s => s.date), ['2027-01-05', '2027-01-07']);
  assert.equal(r.sessions[0].id, id, 'mesmo evento de antes de iniciar o dia');
  day.done[day.items.find(i => i.kind === 'run').id] = 1;
  r = await collectSessions(state, { from: '2027-01-01', to: '2027-01-08', today });
  assert.deepEqual(r.sessions.map(s => s.date), ['2027-01-07']);
  // dia futuro materializado com a corrida concluída / registro vinculado
  const tid = 'fixture-garmin:run:tiros';
  state.days['2027-01-07'] = { date: '2027-01-07', items: [{ id: tid, kind: 'run', title: 'Fixture tiros', blocks: [] }], done: { [tid]: true }, notes: {}, water: 0, waterGoal: 0, custom: false };
  r = await collectSessions(state, { from: '2027-01-01', to: '2027-01-08', today });
  assert.equal(r.sessions.length, 0); assert.equal(r.skipped.at(-1).why, 'concluída');
  delete state.days['2027-01-07'];
  state.runs.push({ id: 'x', date: '2027-01-07', link: '2027-01-07|' + tid });
  r = await collectSessions(state, { from: '2027-01-01', to: '2027-01-08', today });
  assert.equal(r.sessions.length, 0); assert.equal(r.skipped.at(-1).why, 'já registrada');
});
test('calendário: virada de ano, rotina semanal sem importação e nenhum treino', async () => {
  const state = emptyState();
  state.versions = [{ from: '2026-12-01', plan: normalizePlan({ runs: [{ id: 'r1', type: 'rodagem_leve', km: 4, pace: 380, days: [4] }] }) }];
  const r = await collectSessions(state, { from: '2026-12-28', to: '2027-01-03', today: '2026-12-28' });
  assert.deepEqual(r.sessions.map(s => s.date), ['2026-12-31']);
  assert.equal(r.sessions[0].id, await appId('2026-12-31', 'r1'));
  assert.equal(convertSession(r.sessions[0]).description, '- 4km 6:20/km Pace intensity=active');
  const none = await collectSessions(emptyState(), { from: '2027-01-01', to: '2027-01-31', today: TODAY });
  assert.equal(none.sessions.length, 0);
  assert.equal(suggestedRange(state, '2026-12-28').to, '2026-12-31');
});
test('calendário: limites de período e de 100 sessões', async () => {
  const s = emptyState();
  assert.ok((await collectSessions(s, { from: '2027-01-01', to: '2027-06-01', today: TODAY })).errors.length);
  assert.ok((await collectSessions(s, { from: '2027-01-05', to: '2027-01-01', today: TODAY })).errors.length);
  s.versions = [{ from: '2026-12-01', plan: normalizePlan({ runs: [0, 1, 2, 3].map(i => ({ id: 'r' + i, type: 'rodagem_leve', km: 3, days: [0, 1, 2, 3, 4, 5, 6] })) }) }];
  const r = await collectSessions(s, { from: '2027-01-01', to: '2027-02-01', today: TODAY });
  assert.ok(r.sessions.length > LIMITS.maxSessions && r.errors.some(e => /limite/.test(e.msg)));
});
test('identidade: edição de ritmo atualiza o mesmo evento; remoção avisa sem DELETE', async () => {
  const state = emptyState();
  const L = importInto(state, PLAN);
  const before = await collectSessions(state, { from: '2027-01-12', to: '2027-01-12', today: TODAY });
  // edição manual (camada "edit"): muda ritmo e tira o contínuo de 12/01
  const edit = clone(L); edit.id = 'edit1'; edit.source = 'edit'; edit.parent = L.id; edit.createdAt = L.createdAt + 1;
  edit.modules = { run: clone(L.modules.run) };
  edit.modules.run.templates.find(t => t.id.endsWith(':tiros')).blocks[0].paceSec = 400;
  edit.modules.run.exceptions['2027-01-12'] = ['fixture-garmin:run:tiros'];
  state.layers.push(edit);
  const after = await collectSessions(state, { from: '2027-01-12', to: '2027-01-12', today: TODAY });
  assert.equal(after.sessions.length, 1);
  assert.equal(after.sessions[0].id, before.sessions[0].id, 'mesmo ID após mudar o ritmo');
  assert.notEqual(convertSession(after.sessions[0]).description, convertSession(before.sessions[0]).description);
  assert.ok(after.warnings.some(w => w.code === 'removed' && w.material));
  // dia ajustado manualmente (materializado) com corrida extra: namespace próprio, sem colidir
  state.days['2027-01-14'] = { date: '2027-01-14', custom: true, done: {}, notes: {}, water: 0, waterGoal: 0, items: [
    { id: 'fixture-garmin:run:tiros', kind: 'run', title: 'Fixture tiros', blocks: L.modules.run.templates.find(t => t.id.endsWith(':tiros')).blocks },
    { id: 'manual-1', kind: 'run', title: 'Extra', km: 2, blocks: [] }] };
  const custom = await collectSessions(state, { from: '2027-01-14', to: '2027-01-14', today: TODAY });
  assert.equal(custom.sessions[0].id, await legacyId('fixture-garmin', '2027-01-14', 1));
  assert.equal(custom.sessions[1].id, await appId('2027-01-14', 'manual-1'));
});
test('identidade: nova revisão com troca simples mantém o slot e avisa; remoção avisa', async () => {
  const state = emptyState();
  importInto(state, PLAN, TODAY, 1000);
  const rev2 = clone(PLAN); rev2.revisao = 2;
  rev2.modulos.corrida.excecoes['2027-01-05'] = ['strides'];        // terça: contínuo → educativos
  rev2.modulos.corrida.excecoes['2027-01-03'] = ['continuo'];       // domingo: tira a 2ª corrida
  importInto(state, rev2, TODAY, 2000);
  const r = await collectSessions(state, { from: '2027-01-03', to: '2027-01-05', today: TODAY });
  assert.deepEqual(r.errors, []);
  assert.equal(r.sessions.find(s => s.date === '2027-01-05').id, await legacyId('fixture-garmin', '2027-01-05', 1));
  assert.ok(r.warnings.some(w => w.code === 'rev-replaced' && w.material && w.where === '2027-01-05'));
  assert.ok(r.warnings.some(w => w.code === 'rev-removed' && w.where === '2027-01-03'));
});
test('identidade: revisão que reorganiza corridas do dia bloqueia o envio (sem sobrescrever outro treino)', async () => {
  const state = emptyState();
  importInto(state, PLAN, TODAY, 1000);                               // 12/01: [tiros, contínuo]
  const rev2 = clone(PLAN); rev2.revisao = 2;
  rev2.modulos.corrida.excecoes['2027-01-12'] = ['continuo', 'tiros']; // ordem invertida
  importInto(state, rev2, TODAY, 2000);
  const r = await collectSessions(state, { from: '2027-01-12', to: '2027-01-12', today: TODAY });
  assert.ok(r.errors.some(e => e.code === 'rev-reordered' && e.where === '2027-01-12'));
  assert.ok(!r.warnings.some(w => w.code === 'rev-replaced'), 'troca ambígua não vira aviso confirmável');
  // corrida que estava no dia sobe de posição ao remover a primeira: também é reorganização
  const rev3 = clone(PLAN); rev3.revisao = 3;
  rev3.modulos.corrida.excecoes['2027-01-12'] = ['continuo'];
  importInto(state, rev3, TODAY, 3000);
  const r3 = await collectSessions(state, { from: '2027-01-12', to: '2027-01-12', today: TODAY });
  assert.ok(r3.errors.some(e => e.code === 'rev-reordered'));
  // o restante do período sem reorganização continua liberado
  const free = await collectSessions(state, { from: '2027-01-13', to: '2027-01-20', today: TODAY });
  assert.deepEqual(free.errors, []);
  assert.ok(free.sessions.length > 0);
});
test('identidade: duplicata no mesmo dia bloqueia', async () => {
  const state = emptyState(); importInto(state, PLAN);
  state.days['2027-01-14'] = { date: '2027-01-14', custom: true, done: {}, notes: {}, water: 0, waterGoal: 0, items: [{ id: 'dup', kind: 'run', title: 'A', km: 2, blocks: [] }, { id: 'dup', kind: 'run', title: 'A', km: 2, blocks: [] }] };
  const amb = await collectSessions(state, { from: '2027-01-14', to: '2027-01-14', today: TODAY });
  assert.ok(amb.errors.some(e => /ambígua/.test(e.msg)));
});
test('leitura não altera o estado do Hybrid', async () => {
  const state = emptyState(); importInto(state, PLAN);
  state.days['2027-01-14'] = { date: '2027-01-14', custom: true, done: {}, notes: {}, water: 0, waterGoal: 0, items: [{ id: 'm', kind: 'run', title: 'X', km: 2, blocks: [{ id: 'b', type: 'trabalho', reps: 2, distM: 400, durSec: 90, paceSec: 300, rec: { distM: 200, durSec: null }, note: '' }] }] };
  const before = JSON.stringify(state);
  await collectSessions(state, { from: '2027-01-01', to: '2027-01-31', today: TODAY, choices: { 'm.b': 'distancia' } });
  blocksOf(state.days['2027-01-14'].items[0], { 'm.b': 'duracao' });
  assert.equal(JSON.stringify(state), before);
});

/* ---------------- servidor: segurança e transporte (mocks) ---------------- */
const OWNER = '11111111-2222-3333-4444-555555555555';
const SECRET = 'segredo-ficticio-nao-real-0123456789';
const ENV = { HYBRID_GARMIN_ENABLED: 'true', INTERVALS_API_KEY: SECRET, HYBRID_GARMIN_OWNER_ID: OWNER, SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_ANON_KEY: 'anon-ficticia' };
const TOKEN = 'token.' + 'x'.repeat(40);
const NOW = Date.parse('2026-12-20T12:00:00Z');
function mockFetch({ user = { id: OWNER }, authStatus = 200, intervals } = {}) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify(user), { status: authStatus });
    if (url === INTERVALS_URL) return intervals ? intervals(init) : new Response(JSON.stringify(JSON.parse(init.body).map((e, i) => ({ id: 1000 + i, ...e }))), { status: 200 });
    throw new Error('host inesperado: ' + url);
  };
  f.calls = calls;
  return f;
}
const req = (path, body, headers = {}) => new Request('https://app.exemplo' + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN, host: 'app.exemplo', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body ?? {}) });
async function payload() {
  const state = emptyState(); importInto(state, PLAN);
  const r = await collectSessions(state, { from: '2027-01-01', to: '2027-01-10', today: TODAY });
  const sessions = r.sessions.map(wire);
  return { contract: 1, digest: await batchDigest(sessions), acknowledged: true, sessions };
}
const deps = (f, env = ENV) => ({ env, fetch: f, now: () => NOW });
const body = async r => { const t = await r.text(); assert.ok(!t.includes(SECRET), 'segredo vazou na resposta'); return JSON.parse(t); };

test('segurança: flag desligada, configuração ausente e sem sessão negam sem chamar o Intervals.icu', async () => {
  _resetRateLimit();
  const f = mockFetch();
  assert.equal((await body(await handleStatus(req('/s'), deps(f, { ...ENV, HYBRID_GARMIN_ENABLED: 'false' })))).state, 'disabled');
  assert.equal((await body(await handleStatus(req('/s'), deps(f, { ...ENV, HYBRID_GARMIN_ENABLED: undefined })))).state, 'disabled');
  assert.equal((await body(await handleSend(req('/s', await payload()), deps(f, { ...ENV, INTERVALS_API_KEY: '' })))).state, 'not_configured');
  assert.equal((await body(await handleStatus(req('/s', {}, { authorization: '' }), deps(f)))).state, 'unauthorized');
  assert.equal(f.calls.filter(c => c.url === INTERVALS_URL).length, 0);
  assert.equal((await handleStatus(new Request('https://app.exemplo/s', { method: 'GET' }), deps(f))).status, 405);
});
test('segurança: só o proprietário; token inválido; origem diferente', async () => {
  _resetRateLimit();
  let f = mockFetch({ user: { id: 'outro-usuario' } });
  let r = await handleSend(req('/s', await payload()), deps(f));
  assert.equal(r.status, 403); assert.equal(f.calls.filter(c => c.url === INTERVALS_URL).length, 0);
  f = mockFetch({ authStatus: 401 });
  assert.equal((await handleStatus(req('/s'), deps(f))).status, 401);
  f = mockFetch();
  assert.equal((await handleStatus(req('/s', {}, { origin: 'https://malicioso.exemplo' }), deps(f))).status, 403);
  const ok = await handleStatus(req('/s', {}, { origin: 'https://app.exemplo' }), deps(f));
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('cache-control'), 'no-store, max-age=0');
  // a identidade vem da validação no servidor (Supabase), nunca do corpo do pedido
  assert.ok(f.calls[0].url.startsWith('https://exemplo.supabase.co/auth/v1/user'));
});
test('diagnóstico: configuração do deploy divergente e chave pública recusada não são sessão expirada', async () => {
  _resetRateLimit();
  const expectedConfig = { SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_ANON_KEY: ENV.SUPABASE_ANON_KEY };
  const f = mockFetch();
  for (const env of [{ ...ENV, SUPABASE_URL: 'https://outro.supabase.co' }, { ...ENV, SUPABASE_ANON_KEY: 'chave-diferente' }]) {
    const r = await handleStatus(req('/s'), { ...deps(f, env), expectedConfig });
    assert.equal(r.status, 503); assert.equal((await body(r)).state, 'config_mismatch');
  }
  assert.equal(f.calls.length, 0, 'credencial divergente nunca é enviada ao projeto errado');
  const auth = async () => new Response(JSON.stringify({ message: 'Invalid API key', hint: 'detalhe privado' }), { status: 401 });
  const r = await handleStatus(req('/s'), { ...deps(auth), expectedConfig });
  assert.equal(r.status, 503); assert.deepEqual(await body(r), { state: 'auth_config' });
  const ok = await handleStatus(req('/s'), { ...deps(f), expectedConfig });
  assert.equal(ok.status, 200); assert.equal((await body(ok)).state, 'ready');
});
test('segurança: payload falsificado, atleta arbitrário, tamanho e prévia desatualizada', async () => {
  _resetRateLimit();
  const f = mockFetch();
  const p = await payload();
  assert.equal((await handleSend(req('/s', { ...p, athlete_id: 999 }), deps(f))).status, 400);
  assert.equal((await handleSend(req('/s', { ...p, sessions: [{ ...p.sessions[0], id: 'qualquer-id' }] }), deps(f))).status, 400);
  assert.equal((await handleSend(req('/s', { ...p, sessions: [{ ...p.sessions[0], date: '2027-02-01' }] }), deps(f))).status, 400);
  assert.equal((await handleSend(req('/s', { ...p, sessions: [{ ...p.sessions[0], date: '2020-01-05', id: p.sessions[0].id.replace('2027-01-03', '2020-01-05') }] }), deps(f))).status, 400);
  assert.equal((await handleSend(req('/s', 'x'.repeat(MAX_BODY + 10)), deps(f))).status, 413);
  assert.equal((await handleSend(req('/s', '{nao json'), deps(f))).status, 400);
  _resetRateLimit();
  const changed = clone(p); changed.sessions[0].blocks[0].paceSec = 999;
  assert.equal((await body(await handleSend(req('/s', changed), deps(f)))).state, 'stale_preview');
  const noAck = { ...p, acknowledged: false };
  assert.equal((await body(await handleSend(req('/s', noAck), deps(f)))).state, 'needs_ack');
  assert.equal(f.calls.filter(c => c.url === INTERVALS_URL).length, 0);
});
test('transporte: URL fixa, autenticação Basic API_KEY, corpo gerado no servidor, confirmado', async () => {
  _resetRateLimit();
  const f = mockFetch();
  const p = await payload();
  const r = await handleSend(req('/s', p), deps(f));
  const b = await body(r);
  assert.equal(r.status, 200); assert.equal(b.state, 'confirmed'); assert.equal(b.count, p.sessions.length);
  const call = f.calls.find(c => c.url === INTERVALS_URL);
  assert.equal(call.init.method, 'POST'); assert.equal(call.init.redirect, 'error');
  assert.equal(call.init.headers.Authorization, 'Basic ' + Buffer.from('API_KEY:' + SECRET).toString('base64'));
  const events = JSON.parse(call.init.body);
  assert.ok(Array.isArray(events));
  events.forEach((e, i) => {
    assert.deepEqual(Object.keys(e).sort(), ['category', 'description', 'external_id', 'name', 'start_date_local', 'type']);
    assert.equal(e.category, 'WORKOUT'); assert.equal(e.type, 'Run');
    assert.equal(e.start_date_local, p.sessions[i].date + 'T00:00:00');
    assert.equal(e.description, convertSession(p.sessions[i]).description);
  });
  // reenvio do mesmo lote usa os mesmos external_id (upsert, sem duplicar)
  await handleSend(req('/s', p), deps(f));
  const both = f.calls.filter(c => c.url === INTERVALS_URL).map(c => JSON.parse(c.init.body).map(e => e.external_id).join());
  assert.equal(both[0], both[1]);
});
test('transporte: 401/403, 429, 500, timeout, não JSON, parcial e sem retry', async () => {
  const cases = [
    [() => new Response('{}', { status: 401 }), 'provider_auth'],
    [() => new Response('{}', { status: 403 }), 'provider_auth'],
    [() => new Response('{}', { status: 429 }), 'provider_rate_limited'],
    [() => new Response('{}', { status: 500 }), 'uncertain'],
    [() => new Response('{}', { status: 422 }), 'provider_rejected'],
    [() => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; }, 'uncertain'],
    [() => new Response('<html>', { status: 200 }), 'uncertain'],
    [init => new Response(JSON.stringify(JSON.parse(init.body).slice(1).map((e, i) => ({ id: i, ...e }))), { status: 200 }), 'partial'],
    [() => new Response(JSON.stringify([{ id: 1 }]), { status: 200 }), 'uncertain'],
  ];
  for (const [fn, expected] of cases) {
    _resetRateLimit();
    const f = mockFetch({ intervals: fn });
    const b = await body(await handleSend(req('/s', await payload()), deps(f)));
    assert.equal(b.state, expected);
    assert.equal(f.calls.filter(c => c.url === INTERVALS_URL).length, 1, 'nenhum retry automático');
  }
  const ev = [{ external_id: 'a', start_date_local: '2027-01-05T00:00:00' }];
  assert.equal(classify([{ id: 1, start_date_local: '2027-01-05T00:00:00' }], ev).state, 'accepted_unverified');
});
test('segurança: limite de requisições e segredo fora do frontend', async () => {
  _resetRateLimit();
  const f = mockFetch();
  let last;
  for (let i = 0; i < 31; i++) last = await handleStatus(req('/s'), deps(f));
  assert.equal(last.status, 429);
  for (const file of ['../js/garmin/ui.js', '../js/garmin/plan.js', '../js/garmin/workout.js', '../js/views/runs.js', '../js/sync.js', '../config.js', '../index.html', '../sw.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(!/INTERVALS_API_KEY|API_KEY:/.test(src), `referência à chave em ${file}`);
    assert.ok(!/intervals\.icu\/api/.test(src), `chamada direta ao Intervals.icu em ${file}`);
  }
});

test('autenticação no cliente: espera sessão, renova status uma vez e nunca repete envio', async () => {
  const saved = {};
  for (const key of ['localStorage', 'document', 'addEventListener', 'supabase', 'fetch']) saved[key] = Object.getOwnPropertyDescriptor(globalThis, key);
  const online = Object.getOwnPropertyDescriptor(navigator, 'onLine');
  const restore = (obj, k, desc) => desc ? Object.defineProperty(obj, k, desc) : delete obj[k];
  const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const data = new Map([['pd_sync_on', '1']]);
  put('localStorage', { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) });
  put('document', { addEventListener() {} });
  put('addEventListener', () => {});
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  let release, session = { access_token: 'token-antigo', user: { id: OWNER } }, refreshes = 0, clients = 0, fail = null;
  const gate = new Promise(resolve => { release = resolve; });
  put('supabase', { createClient() {
    clients++;
    return { auth: {
      getSession: async () => { await gate; return fail ? { error: fail } : { data: { session } }; },
      refreshSession: async () => { refreshes++; session = { ...session, access_token: 'token-novo' }; return { data: { session } }; }
    }, from: () => { const q = { select: () => q, gte: () => q, order: () => q, range: async () => ({ data: [], error: null }) }; return q; } };
  } });
  try {
    const db = await import('../js/db.js'); await db.open();
    const { initSync } = await import('../js/sync.js');
    const { _test } = await import('../js/garmin/ui.js');
    const calls = [];
    let answer = 'unauthorized';
    put('fetch', async (path, options) => {
      calls.push({ path, token: options.headers.Authorization });
      const state = answer;
      if (answer === 'unauthorized' && calls.length === 1) answer = 'ready';
      return new Response(JSON.stringify({ state }), { status: state === 'ready' ? 200 : state === 'unauthorized' ? 401 : 503 });
    });
    const init = initSync();
    const status = _test.checkStatus();
    await Promise.resolve(); assert.equal(calls.length, 0, 'consulta espera a sessão');
    release(); await init;
    assert.equal(await status, 'ready');
    assert.equal(clients, 1); assert.equal(refreshes, 1);
    assert.deepEqual(calls.map(c => c.token), ['Bearer token-antigo', 'Bearer token-novo']);
    assert.ok(calls.every(c => c.path === '/api/garmin/status'));
    answer = 'config_mismatch';
    assert.equal(await _test.checkStatus(), 'config_mismatch');
    assert.equal(refreshes, 1);
    answer = 'unauthorized';
    assert.equal(await _test.checkStatus(), 'unauthorized');
    assert.equal(refreshes, 2, '401 persistente tem apenas uma tentativa');
    const beforeSend = calls.length;
    assert.equal((await _test.api('/api/garmin/send', {})).data.state, 'unauthorized');
    assert.equal(calls.length, beforeSend + 1); assert.equal(refreshes, 2);
    fail = { name: 'AuthRetryableFetchError', status: 0 };
    const beforeFailure = calls.length;
    assert.equal(await _test.checkStatus(), 'auth_unavailable');
    assert.equal(calls.length, beforeFailure);
    data.delete('pd_sync_on');
    assert.equal(await _test.checkStatus(), 'nosync');
  } finally {
    for (const [k, desc] of Object.entries(saved)) restore(globalThis, k, desc);
    restore(navigator, 'onLine', online);
  }
});

test('prévia legível: traduz o texto enviado sem alterá-lo', () => {
  const raw = '2x\n- 0.4km 5:30/km Pace intensity=interval\n- 90s intensity=recovery\n\n- 0.4km 5:30/km Pace intensity=interval\n\n- 5m 6:30/km Pace intensity=cooldown\n- 12.345km intensity=active\n- 1km intensity=warmup';
  assert.equal(readableSteps(raw), 'Repetir 2×\n400 m a 5:30/km · tiro\n1 min 30 s · recuperação\n\n400 m a 5:30/km · tiro\n\n5 min a 6:30/km · desaquecimento\n12,345 km · corrida\n1 km · aquecimento');
  assert.equal(readableSteps('linha desconhecida'), 'linha desconhecida');
});
test('calendário: plano importado com o dia já iniciado sugere o período inteiro', () => {
  const state = emptyState(), today = '2027-01-05';
  importInto(state, PLAN);
  const L = state.layers[0]; L.from = '2027-01-06';
  assert.deepEqual(suggestedRange(state, today), { from: today, to: L.to });
});
