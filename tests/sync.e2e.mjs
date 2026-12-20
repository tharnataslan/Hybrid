/* Sincronização entre dois aparelhos usando um Supabase SIMULADO em memória
   (valida a lógica de envio/recebimento; não substitui um teste com projeto real). */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/';
const rows = new Map(); let clock = 0;
const srv = (op, a) => {
  if (op === 'upsert') { for (const r of a) rows.set(r.user_id + r.store + r.id, { ...r, updated_at: new Date(Date.UTC(2026, 0, 1) + ++clock * 1000).toISOString() }); return { error: null }; }
  if (op === 'select') return { data: [...rows.values()].filter(r => r.updated_at >= a.since).sort((x, y) => x.updated_at < y.updated_at ? -1 : 1).slice(a.from, a.to + 1), error: null };
};
const fake = () => {
  const ses = () => JSON.parse(localStorage.getItem('fake-ses') || 'null');
  const q = () => { const st = { since: '' }; const o = { select: () => o, gte: (_, v) => (st.since = v, o), order: () => o, range: (f, t) => window.__srv('select', { ...st, from: f, to: t }), upsert: p => window.__srv('upsert', p) }; return o; };
  window.supabase = { createClient: () => ({
    auth: { getSession: async () => ({ data: { session: ses() } }), signInWithPassword: async ({ email }) => { const s = { user: { id: 'u1', email } }; localStorage.setItem('fake-ses', JSON.stringify(s)); return { data: { session: s } }; }, signOut: async () => localStorage.removeItem('fake-ses'), refreshSession: async () => ({}) },
    from: () => q(),
  }) };
};
const b = await chromium.launch();
async function device() {
  const ctx = await b.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1 });
  await ctx.exposeFunction('__srv', srv);
  await ctx.addInitScript(fake);
  const p = await ctx.newPage();
  p.on('pageerror', e => { throw e; });
  await p.clock.install({ time: new Date('2026-12-14T09:00:00-03:00') });
  await p.goto(BASE);
  return p;
}
const A = await device();
await A.click('[data-act=obmanual]'); await A.click('#ob button[type=submit]'); await A.waitForSelector('.today-h');
await A.goto(BASE + '#dash'); await A.waitForSelector('.today-h');
await A.locator('.task', { hasText: 'Almoço' }).locator('.check').click();
await A.goto(BASE + '#ajustes'); await A.waitForTimeout(200);
await A.fill('#cloud-form input[name=email]', 'a@b.co'); await A.fill('#cloud-form input[name=password]', '12345678');
await A.click('[data-act=signin]'); await A.waitForTimeout(800);
assert.equal(rows.size, 3, 'plano, meta e dia de hoje');
console.log('✓ aparelho A enviou', rows.size, 'registros');

const B = await device();
await B.waitForSelector('[data-act=obimport]');
// B entra pela tela de ajustes mesmo sem rotina: simula usuário que já tem dados na nuvem
await B.evaluate(() => { localStorage.setItem('pd_sync_on', '1'); localStorage.setItem('fake-ses', JSON.stringify({ user: { id: 'u1', email: 'a@b.co' } })); });
await B.reload(); await B.waitForTimeout(1200);
await B.goto(BASE + '#dash'); await B.waitForSelector('.today-h');
assert.ok((await B.locator('.task', { hasText: 'Almoço' }).getAttribute('class')).includes('done'), 'B recebeu a marcação');
console.log('✓ aparelho B recebeu o planejamento e a marcação');
await B.locator('.task', { hasText: 'Jantar' }).locator('.check').click();
await B.waitForTimeout(3500); // debounce de envio
await A.reload(); await A.waitForTimeout(1200); await A.goto(BASE + '#dash'); await A.waitForSelector('.today-h');
assert.ok((await A.locator('.task', { hasText: 'Jantar' }).getAttribute('class')).includes('done'), 'A recebeu a marcação de B');
console.log('✓ alteração de B chegou em A');
await b.close();
