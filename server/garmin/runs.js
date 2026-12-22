/* Corridas feitas (Intervals.icu → Hybrid) — somente leitura, separado do envio.
   Usa a mesma proteção do envio (integração ligada, sessão validada, só o proprietário) e devolve
   apenas os campos que o app mostra. Nada é criado, alterado ou apagado no Intervals.icu. */
import { guard, reply, readJson } from './handler.js';
import { isCivilDate } from '../../js/garmin/workout.js';

export const ACTIVITIES_URL = 'https://intervals.icu/api/v1/athlete/0/activities';
export const MAX_DAYS = 31;
const READ_TIMEOUT = 20000;
const RUN_KINDS = new Set(['Run', 'TrailRun', 'VirtualRun']);

const within = (x, lo, hi) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null;

/* Uma atividade do Intervals.icu no formato do app, ou null se não for uma corrida aproveitável. */
export function toRun(a) {
  if (!a || typeof a !== 'object' || !RUN_KINDS.has(a.type)) return null;
  const id = String(a.id ?? ''), start = String(a.start_date_local ?? '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !isCivilDate(start.slice(0, 10))) return null;
  const m = within(a.distance, 10, 400000), hr = within(a.average_heartrate, 30, 250);
  const sec = within(a.moving_time, 1, 86400) ?? within(a.elapsed_time, 1, 86400);
  if (m == null && sec == null) return null;
  return {
    id, date: start.slice(0, 10), time: /^T\d{2}:\d{2}/.test(start.slice(10)) ? start.slice(11, 16) : '',
    name: typeof a.name === 'string' ? a.name.trim().slice(0, 100) : '',
    km: m != null ? Math.round(m / 10) / 100 : null, sec: sec != null ? Math.round(sec) : null, hr: hr != null ? Math.round(hr) : null,
  };
}
/* Atividades vindas do Strava chegam como um registro vazio (documentação da API do Intervals.icu). */
const isHidden = a => !!a && !a.type && (!a.source || a.source === 'STRAVA');

export async function handleRuns(request, deps) {
  if (request.method !== 'POST') return reply(405, { state: 'method_not_allowed' });
  const g = await guard(request, deps, { name: 'runs', max: 20 });
  if (g.res) return g.res;
  const { body, error } = await readJson(request);
  const { from, to } = body || {};
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (error || !isCivilDate(from) || !isCivilDate(to) || !(days >= 0 && days < MAX_DAYS)) return reply(400, { state: 'invalid' });

  const auth = Buffer.from('API_KEY:' + g.cfg.key, 'utf8').toString('base64');
  let r;
  try {
    r = await deps.fetch(`${ACTIVITIES_URL}?oldest=${from}&newest=${to}T23:59:59`, { method: 'GET', redirect: 'error', headers: { Authorization: 'Basic ' + auth, Accept: 'application/json' }, signal: AbortSignal.timeout(READ_TIMEOUT) });
  } catch { return reply(502, { state: 'provider_unavailable' }); }
  if (r.status === 401 || r.status === 403) return reply(502, { state: 'provider_auth' });
  if (r.status === 429) return reply(502, { state: 'provider_rate_limited' });
  if (!r.ok) return reply(502, { state: 'provider_unavailable' });
  let rows;
  try { rows = await r.json(); } catch { rows = null; }
  if (!Array.isArray(rows)) return reply(502, { state: 'provider_unavailable' });
  const runs = rows.map(toRun).filter(x => x && x.date >= from && x.date <= to)
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  return reply(200, { state: 'ok', runs, hidden: rows.filter(isHidden).length });
}
