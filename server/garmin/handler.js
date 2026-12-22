/* Integração Garmin (V1) — lógica do servidor (Vercel Function), uso pessoal de um único proprietário.
   - Desligada por padrão (HYBRID_GARMIN_ENABLED precisa ser exatamente "true").
   - A chave do Intervals.icu só existe aqui (INTERVALS_API_KEY) e só sai para o host fixo do Intervals.icu.
   - Toda chamada exige a sessão da autenticação EXISTENTE (Supabase), validada no servidor, e o
     usuário autenticado precisa ser o proprietário configurado (HYBRID_GARMIN_OWNER_ID).
   - O navegador envia sessões estruturadas (contrato v1); o servidor revalida e gera o texto do treino.
   - Sem retry automático de escrita. Respostas mínimas, sem dados brutos do provedor, não cacheáveis.
   Dependências injetáveis (env, fetch, now) para testes com mocks: nenhum teste usa rede ou chave real. */
import '../../config.js'; // credenciais públicas do mesmo deploy do navegador
import { GARMIN_CONTRACT, LIMITS, sessionShapeErrors, convertSession, toEvent, ID_PATTERN, isCivilDate, batchDigest } from '../../js/garmin/workout.js';

export const INTERVALS_URL = 'https://intervals.icu/api/v1/athlete/0/events/bulk?upsert=true';
export const MAX_BODY = 256 * 1024;
const AUTH_TIMEOUT = 8000;
const SEND_TIMEOUT = 25000;

const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
export const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: HEADERS });

/* Limite simples por instância (melhor esforço; a função pode ter várias instâncias). */
const buckets = new Map();
export function rateLimited(key, max, windowMs, now) {
  const b = buckets.get(key);
  if (!b || now - b.t > windowMs) { buckets.set(key, { t: now, n: 1 }); return false; }
  b.n++;
  return b.n > max;
}
export const _resetRateLimit = () => buckets.clear();

export function readConfig(env, expected) {
  const enabled = env.HYBRID_GARMIN_ENABLED === 'true';
  const missing = ['INTERVALS_API_KEY', 'HYBRID_GARMIN_OWNER_ID', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'].filter(k => !env[k] || !String(env[k]).trim());
  let supabaseUrl = null;
  try { const u = new URL(env.SUPABASE_URL); if (u.protocol === 'https:') supabaseUrl = u.origin; else missing.push('SUPABASE_URL'); } catch { if (!missing.includes('SUPABASE_URL')) missing.push('SUPABASE_URL'); }
  const anon = String(env.SUPABASE_ANON_KEY || '').trim();
  let mismatch = false;
  if (expected && !missing.length) {
    try {
      mismatch = new URL(expected.SUPABASE_URL).origin !== supabaseUrl || String(expected.SUPABASE_ANON_KEY || '').trim() !== anon;
    } catch { mismatch = true; }
  }
  return { enabled, ready: enabled && !missing.length, mismatch, supabaseUrl, anon, owner: String(env.HYBRID_GARMIN_OWNER_ID || '').trim(), key: env.INTERVALS_API_KEY };
}

/* Mesma origem: com cabeçalho Authorization (Bearer) não há CSRF por cookie, mas recusamos outra origem. */
function originOk(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  try { return !!host && new URL(origin).host === host; } catch { return false; }
}

/* Valida a sessão Supabase no servidor (não confia em id/e-mail enviados pelo navegador). */
async function authenticate(request, cfg, doFetch) {
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Bearer ([A-Za-z0-9._~+/=-]{20,4096})$/);
  if (!m) return { status: 401, state: 'unauthorized' };
  let r;
  try {
    r = await doFetch(cfg.supabaseUrl + '/auth/v1/user', { method: 'GET', redirect: 'error', headers: { apikey: cfg.anon, Authorization: 'Bearer ' + m[1], Accept: 'application/json' }, signal: AbortSignal.timeout(AUTH_TIMEOUT) });
  } catch { return { status: 503, state: 'auth_unavailable' }; }
  if (r.status === 401 || r.status === 403) {
    // Classificação restrita: nunca repassa ou registra resposta, chave ou JWT.
    let detail;
    try { detail = await r.json(); } catch { /* resposta sem JSON */ }
    const code = detail?.code || detail?.error_code;
    const message = String(detail?.message || detail?.msg || '');
    if (['invalid_api_key', 'no_api_key'].includes(code) || /^(invalid api key|no api key found in request)[.!]?$/i.test(message)) return { status: 503, state: 'auth_config' };
    return { status: 401, state: 'unauthorized' };
  }
  if (!r.ok) return { status: 503, state: 'auth_unavailable' };
  let user;
  try { user = await r.json(); } catch { return { status: 503, state: 'auth_unavailable' }; }
  if (!user || typeof user.id !== 'string') return { status: 401, state: 'unauthorized' };
  if (user.id !== cfg.owner) return { status: 403, state: 'forbidden' };
  return { ok: true };
}

export async function guard(request, deps, limit) {
  const cfg = readConfig(deps.env, deps.expectedConfig);
  if (!cfg.enabled) return { res: reply(503, { state: 'disabled' }) };
  if (!cfg.ready) return { res: reply(503, { state: 'not_configured' }) };
  if (cfg.mismatch) return { res: reply(503, { state: 'config_mismatch' }) };
  if (!originOk(request)) return { res: reply(403, { state: 'forbidden' }) };
  const ip = (request.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
  if (rateLimited(limit.name + ':' + ip, limit.max, 60000, deps.now())) return { res: reply(429, { state: 'rate_limited' }) };
  const a = await authenticate(request, cfg, deps.fetch);
  if (!a.ok) return { res: reply(a.status, { state: a.state }) };
  return { cfg };
}

export const defaults = () => ({ env: process.env, expectedConfig: globalThis.FIT_CONFIG, fetch: globalThis.fetch, now: Date.now });

export async function handleStatus(request, deps = defaults()) {
  if (request.method !== 'POST') return reply(405, { state: 'method_not_allowed' });
  const g = await guard(request, deps, { name: 'status', max: 30 });
  if (g.res) return g.res;
  return reply(200, { state: 'ready', contract: GARMIN_CONTRACT, limits: LIMITS });
}

export async function readJson(request) {
  const len = +(request.headers.get('content-length') || 0);
  if (len > MAX_BODY) return { error: 'too_large' };
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return { error: 'invalid' };
  const text = await request.text();
  if (text.length > MAX_BODY) return { error: 'too_large' };
  try { return { body: JSON.parse(text) }; } catch { return { error: 'invalid' }; }
}

/* Data civil do usuário: o servidor roda em UTC; aceita a partir de ontem (UTC) para não recusar
   o dia local de quem está a oeste de Greenwich. A regra exata (passado, concluída ou registrada) é do app. */
const civilMin = now => new Date(now - 86400000).toISOString().slice(0, 10);
const civilMax = now => new Date(now + 400 * 86400000).toISOString().slice(0, 10);

export function validatePayload(body, now) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { errors: ['pedido inválido'] };
  const extra = Object.keys(body).filter(k => !['contract', 'digest', 'acknowledged', 'sessions'].includes(k));
  if (extra.length) errors.push('campo não suportado');
  if (body.contract !== GARMIN_CONTRACT) errors.push('versão do contrato não suportada');
  if (typeof body.digest !== 'string' || !/^[0-9a-f]{32}$/.test(body.digest)) errors.push('resumo da prévia ausente');
  if (typeof body.acknowledged !== 'boolean') errors.push('confirmação ausente');
  const list = body.sessions;
  if (!Array.isArray(list) || !list.length) errors.push('nenhuma corrida no pedido');
  else if (list.length > LIMITS.maxSessions) errors.push(`mais de ${LIMITS.maxSessions} corridas`);
  if (errors.length) return { errors };
  const ids = new Set(), lo = civilMin(now), hi = civilMax(now);
  list.forEach((s, i) => {
    const e = sessionShapeErrors(s);
    if (e.length) { errors.push(`corrida ${i + 1}: ${e.join('; ')}`); return; }
    if (!ID_PATTERN.test(s.id)) errors.push(`corrida ${i + 1}: identificador fora do padrão do Hybrid`);
    else if (!s.id.includes('-' + s.date + '-')) errors.push(`corrida ${i + 1}: identificador não corresponde à data`);
    if (ids.has(s.id)) errors.push(`corrida ${i + 1}: identificador repetido`);
    ids.add(s.id);
    if (!isCivilDate(s.date) || s.date < lo || s.date > hi) errors.push(`corrida ${i + 1}: data fora do intervalo permitido`);
  });
  return { errors };
}

/* Classifica a resposta do Intervals.icu sem repassar o corpo bruto. */
export function classify(rows, events) {
  if (!Array.isArray(rows)) return { state: 'uncertain', count: 0 };
  const sent = new Set(events.map(e => e.external_id));
  const echoed = rows.filter(r => r && typeof r === 'object' && typeof r.external_id === 'string' && sent.has(r.external_id) && r.id != null);
  const ids = [...new Set(echoed.map(r => r.external_id))];
  if (ids.length === events.length) return { state: 'confirmed', count: ids.length, ids };
  if (ids.length > 0) return { state: 'partial', count: ids.length, ids };
  // Sem external_id na resposta: só considera aceito se quantidade e datas baterem exatamente.
  const dates = a => a.map(x => String(x || '').slice(0, 10)).sort().join(',');
  if (rows.length === events.length && rows.every(r => r && r.id != null) && dates(rows.map(r => r.start_date_local)) === dates(events.map(e => e.start_date_local))) return { state: 'accepted_unverified', count: rows.length };
  return { state: 'uncertain', count: 0 };
}

export async function handleSend(request, deps = defaults()) {
  if (request.method !== 'POST') return reply(405, { state: 'method_not_allowed' });
  const g = await guard(request, deps, { name: 'send', max: 6 });
  if (g.res) return g.res;
  const { body, error } = await readJson(request);
  if (error === 'too_large') return reply(413, { state: 'too_large' });
  if (error) return reply(400, { state: 'invalid', errors: ['pedido inválido'] });
  const v = validatePayload(body, deps.now());
  if (v.errors.length) return reply(400, { state: 'invalid', errors: v.errors.slice(0, 20) });
  if (await batchDigest(body.sessions) !== body.digest) return reply(409, { state: 'stale_preview' });
  const events = [], errors = [];
  let warnings = 0;
  for (const s of body.sessions) {
    const c = convertSession(s);
    if (c.errors.length) errors.push(...c.errors.map(e => `${s.date}: ${e.msg}`));
    warnings += c.warnings.filter(w => w.material).length;
    events.push(toEvent(s, c));
  }
  if (errors.length) return reply(422, { state: 'invalid', errors: errors.slice(0, 20) });
  if (warnings && !body.acknowledged) return reply(409, { state: 'needs_ack' });

  const auth = Buffer.from('API_KEY:' + g.cfg.key, 'utf8').toString('base64');
  let r;
  try {
    r = await deps.fetch(INTERVALS_URL, { method: 'POST', redirect: 'error', headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(events), signal: AbortSignal.timeout(SEND_TIMEOUT) });
  } catch (e) {
    const timeout = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return reply(502, { state: 'uncertain', reason: timeout ? 'timeout' : 'network' });
  }
  if (r.status === 401 || r.status === 403) return reply(502, { state: 'provider_auth' });
  if (r.status === 429) return reply(502, { state: 'provider_rate_limited' });
  if (r.status >= 500) return reply(502, { state: 'uncertain', reason: 'provider_' + r.status });
  if (!r.ok) return reply(502, { state: 'provider_rejected', status: r.status });
  let rows;
  try { rows = await r.json(); } catch { return reply(502, { state: 'uncertain', reason: 'invalid_response' }); }
  const c = classify(rows, events);
  return reply(c.state === 'uncertain' ? 502 : 200, { state: c.state, sent: events.length, count: c.count, ...(c.ids ? { ids: c.ids } : {}) });
}
