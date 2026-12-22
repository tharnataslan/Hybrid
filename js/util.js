/* Utilitários puros: datas locais, formatação e escape de HTML. */

export const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
export const WD_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const WD_LETTER = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
/* Ordem de exibição da semana: segunda a domingo */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export const uid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

/* Datas sempre como string local 'AAAA-MM-DD' (sem fuso), meio-dia para evitar DST. */
const pad = n => String(n).padStart(2, '0');
export const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const today = () => toISO(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return toISO(d); };
export const weekday = s => parse(s).getDay();
export const isValidDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && toISO(parse(s)) === s;
/* Semana começa na segunda-feira */
export const weekStart = s => addDays(s, -((weekday(s) + 6) % 7));
export const monthKey = s => s.slice(0, 7);
export const range = (a, b) => { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; };
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const monthStart = k => k + '-01';
export const monthEnd = k => { const [y, m] = k.split('-').map(Number); return toISO(new Date(y, m, 0, 12)); };
export const shiftMonth = (k, n) => { const [y, m] = k.split('-').map(Number); return toISO(new Date(y, m - 1 + n, 1, 12)).slice(0, 7); };

export const fmtShort = s => `${+s.slice(8)}/${s.slice(5, 7)}`;
export const fmtDayMonth = s => `${+s.slice(8)} ${MONTHS[+s.slice(5, 7) - 1]}`;
export const fmtMonth = k => MONTHS[+k.slice(5, 7) - 1];
export const fmtMonthLong = k => `${MONTHS_LONG[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
export const fmtLong = s => { const d = parse(s); return `${d.getDate()} de ${MONTHS_LONG[d.getMonth()]}`; };
export const fmtFull = s => `${WEEKDAYS[weekday(s)]}, ${fmtLong(s)}`;

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : 0;
export const r1 = x => Math.round(x * 10) / 10;
export const num = (x, d = 1) => (x == null || isNaN(x)) ? '–' : Number(x).toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: 0 });
export const liters = ml => num((ml || 0) / 1000, 2);

/* Tempo: aceita "45", "45:30", "1:05:30". "45" = minutos. Retorna segundos ou null. */
export function parseDuration(t) {
  t = String(t ?? '').trim();
  if (!t) return null;
  const p = t.split(':');
  if (p.length > 3 || p.some(x => !/^\d+$/.test(x))) return NaN;
  const n = p.map(Number);
  if (n.length === 1) return n[0] * 60;
  if (n.slice(1).some(x => x >= 60)) return NaN;
  return n.reduce((s, x) => s * 60 + x, 0);
}
export function fmtDuration(sec) {
  if (sec == null) return '–';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
/* Teclado numérico do iPhone não tem ":": põe os dois-pontos a partir dos dígitos ("2830" → "28:30").
   Até 2 dígitos ficam como estão (minutos). */
export function timeMask(text, maxDigits = 6) {
  const d = String(text ?? '').replace(/\D/g, '').slice(0, maxDigits);
  if (d.length <= 2) return d;
  return d.length <= 4 ? `${d.slice(0, -2)}:${d.slice(-2)}` : `${d.slice(0, -4)}:${d.slice(-4, -2)}:${d.slice(-2)}`;
}
/* Ritmo em segundos por km, a partir de "5:30" */
export function parsePace(t) {
  t = String(t ?? '').trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || +m[2] >= 60) return NaN;
  return +m[1] * 60 + +m[2];
}
export const fmtPace = secPerKm => secPerKm == null || !isFinite(secPerKm) ? '–' : fmtDuration(secPerKm);
export const paceOf = run => run && run.km > 0 && run.sec > 0 ? run.sec / run.km : null;
export const parseNum = t => { t = String(t ?? '').trim().replace(',', '.'); if (!t) return null; const x = Number(t); return isFinite(x) ? x : NaN; };
export const splitList = t => String(t ?? '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
