/* Corridas do relógio — testes offline, com fixtures sintéticas e sem rede. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleRuns, toRun, ACTIVITIES_URL } from '../server/garmin/runs.js';
import { _resetRateLimit } from '../server/garmin/handler.js';
import { newRuns, targetsFor, draftFor } from '../js/garmin/match.js';
import { normalizePlan } from '../js/model.js';

const SECRET = 'segredo-ficticio-nao-real', OWNER = '11111111-1111-4111-8111-111111111111';
const ENV = { HYBRID_GARMIN_ENABLED: 'true', INTERVALS_API_KEY: SECRET, HYBRID_GARMIN_OWNER_ID: OWNER, SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_ANON_KEY: 'anon-ficticia' };
const ACT = { id: 'i101', type: 'Run', name: 'Corrida', start_date_local: '2026-12-21T06:30:00', distance: 5024.6, moving_time: 1712, elapsed_time: 1800, average_heartrate: 148.4, icu_weight: 80, start_latlng: [1, 2] };
const PERIOD = { from: '2026-12-09', to: '2026-12-22' };
function mock({ rows = [ACT], status = 200, user = OWNER, boom = false } = {}) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: user }));
    if (boom) throw new Error('rede');
    return new Response(typeof rows === 'string' ? rows : JSON.stringify(rows), { status });
  };
  f.provider = () => calls.filter(c => c.url.startsWith('https://intervals.icu/'));
  return f;
}
async function call(f, body = PERIOD, { env = ENV, headers = {}, method = 'POST' } = {}) {
  _resetRateLimit();
  const r = await handleRuns(new Request('https://app.exemplo/api/garmin/runs', { method, headers: { 'content-type': 'application/json', host: 'app.exemplo', authorization: 'Bearer ' + 't'.repeat(40), ...headers }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }), { env, fetch: f, now: () => 0 });
  const text = await r.text();
  assert.ok(!text.includes(SECRET), 'a chave nunca sai do servidor');
  return { status: r.status, ...JSON.parse(text) };
}

test('servidor: lê com GET, devolve só os campos usados e nunca escreve', async () => {
  const f = mock({ rows: [ACT, { ...ACT, id: 'i102', start_date_local: '2026-12-22T07:00:00' }, { ...ACT, id: 'b', type: 'Ride' }, { id: '999', source: 'STRAVA', start_date_local: '2026-12-20T07:00:00', _note: 'not available' }] });
  const r = await call(f);
  assert.equal(r.state, 'ok'); assert.equal(r.hidden, 1);
  assert.deepEqual(r.runs.map(x => x.id), ['i102', 'i101'], 'mais recente primeiro, sem bicicleta');
  assert.deepEqual(r.runs[1], { id: 'i101', date: '2026-12-21', time: '06:30', name: 'Corrida', km: 5.02, sec: 1712, hr: 148 });
  const [c] = f.provider();
  assert.equal(f.provider().length, 1); assert.equal(c.init.method, 'GET'); assert.equal(c.init.body, undefined);
  assert.equal(c.url, ACTIVITIES_URL + '?oldest=2026-12-09&newest=2026-12-22T23:59:59');
});
test('servidor: desligado, outra conta, sem sessão e período inválido não chegam ao Intervals.icu', async () => {
  const f = mock(), other = mock({ user: 'outra' });
  assert.equal((await call(f, PERIOD, { env: { ...ENV, HYBRID_GARMIN_ENABLED: 'false' } })).state, 'disabled');
  assert.equal((await call(f, PERIOD, { headers: { authorization: '' } })).state, 'unauthorized');
  assert.equal((await call(f, PERIOD, { method: 'GET' })).status, 405);
  assert.equal((await call(other)).state, 'forbidden');
  for (const b of [{}, null, { from: '2026-12-22', to: '2026-12-01' }, { from: '2026-01-01', to: '2026-12-01' }, { from: '2026-12-01&x=1', to: '2026-12-02' }]) assert.equal((await call(f, b)).status, 400);
  assert.equal(f.provider().length + other.provider().length, 0);
});
test('servidor: falhas do Intervals.icu viram mensagens próprias', async () => {
  for (const [o, s] of [[{ status: 401 }, 'provider_auth'], [{ status: 429 }, 'provider_rate_limited'], [{ status: 500 }, 'provider_unavailable'], [{ rows: '<html>' }, 'provider_unavailable'], [{ rows: { a: 1 } }, 'provider_unavailable'], [{ boom: true }, 'provider_unavailable']]) assert.equal((await call(mock(o))).state, s);
});
test('servidor: valores ausentes ou absurdos ficam vazios', () => {
  assert.deepEqual([toRun({ ...ACT, average_heartrate: 0 }).hr, toRun({ ...ACT, average_heartrate: null }).hr], [null, null]);
  assert.equal(toRun({ ...ACT, moving_time: null }).sec, 1800);
  assert.equal(toRun({ ...ACT, distance: 0 }).km, null);
  assert.equal(toRun({ ...ACT, distance: null, moving_time: null, elapsed_time: null }), null);
  assert.equal(toRun({ ...ACT, id: '"><x' }), null);
  assert.equal(toRun(null), null);
});

const RUN = { id: 'i101', date: '2026-12-21', time: '06:30', name: 'Manhã', km: 5.02, sec: 1712, hr: 148 };
const mk = (runs = [], planRuns = []) => ({ meta: { startDate: '2026-12-01' }, versions: [{ from: '2026-12-01', plan: normalizePlan({ runs: planRuns, meals: [], strength: [], habits: [] }) }], days: {}, layers: [], strength: [], measures: [], runs });
const manual = o => ({ id: 'm', date: RUN.date, title: 'Minha corrida', type: 'longao', km: null, sec: null, hr: null, rpe: 7, notes: 'boa', link: null, ...o });

test('sem duplicar: corrida já trazida não volta', () => {
  assert.deepEqual(newRuns(mk([manual({ watchId: 'i101' })]), [RUN]), []);
  assert.equal(newRuns(mk([manual()]), [RUN]).length, 1);
});
test('registro manual parecido é completado, mantendo o que foi digitado', () => {
  const rec = manual({ km: 5 }), t = targetsFor(mk([rec]), RUN);
  assert.equal(t[0].rec.id, 'm'); assert.ok(t[0].same);
  assert.deepEqual(draftFor(RUN, t[0]), { ...rec, sec: 1712, hr: 148, watchId: 'i101' });
  assert.equal(rec.watchId, undefined, 'não altera o registro original');
});
test('registro diferente no mesmo dia: sugere extra, mas permite completar', () => {
  const t = targetsFor(mk([manual({ km: 12 })]), RUN);
  assert.deepEqual(t.map(x => x.key), ['extra', 'rec:m']);
  assert.equal(draftFor(RUN, t[0]).id, '');
});
test('planejada no dia: sugere a mais próxima e vincula; já concluída sem dados é completada', () => {
  const plan = [{ id: 'a', title: 'Longa', km: 12, days: [1] }, { id: 'b', title: 'Curta', km: 5, days: [1] }];
  const t = targetsFor(mk([], plan), RUN);
  assert.deepEqual(t.map(x => x.key), ['item:b', 'item:a', 'extra']);
  const d = draftFor(RUN, t[0]);
  assert.equal(d.link, '2026-12-21|b'); assert.equal(d.plannedKm, 5); assert.equal(d.km, 5.02);
  const quick = targetsFor(mk([manual({ link: '2026-12-21|b', quick: true })], plan), RUN);
  assert.deepEqual(quick.map(x => x.key), ['rec:m', 'item:a', 'extra']);
  assert.equal(quick[0].item.id, 'b');
});
test('chave e endereço da API não aparecem no código do navegador', () => {
  for (const f of ['watch', 'match']) assert.ok(!/API_KEY|intervals\.icu\/api/.test(readFileSync(new URL(`../js/garmin/${f}.js`, import.meta.url), 'utf8')));
});
test('formatos reais: esteira, trilha, pista, sem batimentos, com pausa e perto da meia-noite', async () => {
  // Data e hora locais, sem conversão: 23:50 em São Paulo já é o dia seguinte em UTC.
  const base = { ...ACT, source: 'GARMIN_CONNECT', start_date: '2026-12-23T02:50:00Z', start_date_local: '2026-12-22T23:50:00', timezone: 'America/Sao_Paulo', trainer: false, has_heartrate: true, sub_type: 'NONE' };
  const rows = [base, { ...base, id: 'est', trainer: true, start_latlng: null }, { ...base, id: 'vir', type: 'VirtualRun' }, { ...base, id: 'tri', type: 'TrailRun' },
    { ...base, id: 'sem', has_heartrate: false, average_heartrate: null }, { ...base, id: 'pau', moving_time: 1500, elapsed_time: 2400 }, { ...base, id: 'cam', type: 'Walk' }, { ...base, id: 'mus', type: 'WeightTraining' }];
  const r = await call(mock({ rows })), by = Object.fromEntries(r.runs.map(x => [x.id, x]));
  assert.deepEqual(Object.keys(by).sort(), ['est', 'i101', 'pau', 'sem', 'tri', 'vir']);
  assert.ok(r.runs.every(x => x.date === '2026-12-22' && x.time === '23:50'));
  assert.equal(by.sem.hr, null); assert.equal(by.pau.sec, 1500); assert.equal(by.est.km, 5.02);
});
test('plano com acelerações: 4 km digitados e 5 km no relógio são a mesma corrida', () => {
  assert.ok(targetsFor(mk([manual({ km: 4 })]), RUN)[0].same);
});
