/* ---------- widget ----------
   Roda no app Scriptable (iPhone). Lê e grava o mesmo registro do dia que o Hybrid usa
   na nuvem, com a conta do próprio usuário. A senha nunca é guardada: só a sessão, no
   Keychain do iPhone. */
const SESSION = 'hybrid-widget-session';
const fm = FileManager.local();
const DIR = fm.joinPath(fm.documentsDirectory(), 'hybrid-widget');
const QUEUE = fm.joinPath(DIR, 'fila');
const CACHE = fm.joinPath(DIR, 'dados.json');
if (!fm.fileExists(QUEUE)) fm.createDirectory(QUEUE, true);

class Offline extends Error {}
class SignedOut extends Error {}

/* ---------- rede ---------- */
async function http(method, path, { token, body, prefer } = {}) {
  const r = new Request(SUPABASE_URL + path);
  r.method = method;
  r.timeoutInterval = 8;
  r.headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(prefer ? { Prefer: prefer } : {}) };
  if (body !== undefined) r.body = JSON.stringify(body);
  let text;
  try { text = await r.loadString(); } catch (e) { throw new Offline(String(e)); }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* resposta sem JSON */ }
  return { status: r.response.statusCode, data };
}
const keep = d => Keychain.set(SESSION, JSON.stringify({ access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000, user: d.user.id }));
async function signIn(email, password) {
  const r = await http('POST', '/auth/v1/token?grant_type=password', { body: { email, password } });
  if (r.status === 200) { keep(r.data); return true; }
  if (r.status === 400 || r.status === 401) return false;
  throw new Offline('HTTP ' + r.status);
}
async function session() {
  if (!Keychain.contains(SESSION)) throw new SignedOut();
  const s = JSON.parse(Keychain.get(SESSION));
  if (s.exp > Date.now() + 60000) return s;
  const r = await http('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh } });
  if (r.status === 200) { keep(r.data); return JSON.parse(Keychain.get(SESSION)); }
  if (r.status === 400 || r.status === 401 || r.status === 403) {
    // Outra cópia do widget pode ter renovado a sessão neste instante.
    const now = Keychain.contains(SESSION) ? JSON.parse(Keychain.get(SESSION)) : null;
    if (now && now.refresh !== s.refresh) return now;
    if (now) Keychain.remove(SESSION);
    throw new SignedOut();
  }
  throw new Offline('HTTP ' + r.status);
}
const TABLE = '/rest/v1/pp_records';
const q = encodeURIComponent;
async function rest(s, method, query, opt = {}) {
  const r = await http(method, TABLE + query, { token: s.access, ...opt });
  if (r.status === 401) throw new Offline('HTTP 401');
  return r;
}
async function select(s, query) {
  const r = await rest(s, 'GET', '?select=store,id,data,deleted,client_updated_at&' + query);
  if (r.status !== 200 || !Array.isArray(r.data)) throw new Offline('HTTP ' + r.status);
  return r.data;
}

/* ---------- dados ---------- */
/* Planejamento e registro do dia, no mesmo formato que o model.js do Hybrid espera. */
async function fetchDay(s, date) {
  const rows = await select(s, `or=(and(store.eq.kv,id.in.(versions,settings)),store.eq.layers,and(store.eq.days,id.eq.${date}))`);
  const live = rows.filter(r => !r.deleted && r.data), kv = id => (live.find(r => r.store === 'kv' && r.id === id) || { data: {} }).data.value;
  const row = rows.find(r => r.store === 'days');
  return {
    date,
    versions: (kv('versions') || []).map(v => ({ from: v.from, plan: normalizePlan(v.plan) })),
    layers: live.filter(r => r.store === 'layers').map(r => r.data),
    buttons: ((kv('settings') || {}).waterButtons || [250, 500]).slice(0, 2),
    day: row && !row.deleted ? row.data : null,
    stamp: row ? row.client_updated_at : null,
  };
}
const viewOf = d => dayView({ versions: d.versions, layers: d.layers, days: d.day ? { [d.date]: d.day } : {} }, d.date);
const recOf = d => { const { recorded, ...rec } = viewOf(d); return JSON.parse(JSON.stringify(rec)); };

/* Aplica um toque. O mesmo toque aplicado duas vezes não muda nada na segunda. */
function apply(rec, op) {
  if (op.ml) { if (!(rec.waterOps || []).some(o => o.id === op.id)) waterOp(rec, op.id, op.ml); return; }
  if (rec.items.some(i => i.id === op.item) && markedAt(rec, op.item) < op.at) markDone(rec, op.item, op.on, op.at);
}

/* Cada toque vira um arquivo e só sai da fila depois de chegar à nuvem. */
const pending = () => fm.listContents(QUEUE).filter(f => f.endsWith('.json')).sort().map(f => { try { return JSON.parse(fm.readString(fm.joinPath(QUEUE, f))); } catch { return null; } }).filter(Boolean);
const enqueue = op => fm.writeString(fm.joinPath(QUEUE, op.id + '.json'), JSON.stringify(op));
const dequeue = op => { const p = fm.joinPath(QUEUE, op.id + '.json'); if (fm.fileExists(p)) fm.remove(p); };

/* Treino marcado também aparece no histórico, como quando é marcado no app. */
async function linkTraining(s, rec, op) {
  const item = rec.items.find(i => i.id === op.item);
  if (!item || (item.kind !== 'run' && item.kind !== 'strength')) return;
  const store = item.kind === 'run' ? 'runs' : 'strength', link = linkKey(rec.date, item.id);
  const found = await select(s, `store=eq.${store}&deleted=is.false&data-%3E%3Elink=eq.${q(link)}`);
  const on = !!rec.done[item.id];
  let row = null;
  if (on && !found.length) row = { id: 'w-' + link, data: quickRecord('w-' + link, rec.date, item), deleted: false };
  if (!on && found.length && isEmptyRecord(store, found[0].data)) row = { id: found[0].id, data: null, deleted: true };
  if (!row) return;
  const r = await rest(s, 'POST', '?on_conflict=user_id,store,id', { prefer: 'resolution=merge-duplicates,return=minimal', body: [{ user_id: s.user, store, client_updated_at: Date.now(), ...row }] });
  if (r.status >= 300) throw new Offline('HTTP ' + r.status);
}

/* Grava só se ninguém mudou o dia desde a leitura; se mudou, lê de novo e reaplica. */
async function flush(s, date, ops) {
  for (let i = 0; i < 4; i++) {
    const d = await fetchDay(s, date);
    if (!d.versions.length) return d;
    const rec = recOf(d);
    const before = JSON.stringify(rec);
    ops.forEach(op => apply(rec, op));
    if (JSON.stringify(rec) !== before) {
      const stamp = Math.max(Date.now(), (d.stamp || 0) + 1);
      rec._u = stamp;
      const body = { data: rec, deleted: false, client_updated_at: stamp };
      const r = d.stamp == null
        ? await rest(s, 'POST', '', { prefer: 'return=representation', body: [{ user_id: s.user, store: 'days', id: date, ...body }] })
        : await rest(s, 'PATCH', `?user_id=eq.${s.user}&store=eq.days&id=eq.${date}&client_updated_at=eq.${d.stamp}`, { prefer: 'return=representation', body });
      if (r.status === 409 || (r.status === 200 && !(r.data || []).length)) continue;
      if (r.status >= 300) throw new Offline('HTTP ' + r.status);
      d.day = rec; d.stamp = stamp;
    }
    for (const id of new Set(ops.filter(o => o.item).map(o => o.item))) await linkTraining(s, rec, { item: id });
    ops.forEach(dequeue);
    return d;
  }
  throw new Offline('conflito');
}

async function loadToday() {
  const date = today();
  let data = null, problem = '';
  try {
    const s = await session();
    const ops = pending();
    for (const old of [...new Set(ops.map(o => o.date))].filter(x => x !== date)) await flush(s, old, ops.filter(o => o.date === old));
    data = await flush(s, date, ops.filter(o => o.date === date));
    fm.writeString(CACHE, JSON.stringify(data));
  } catch (e) {
    if (e instanceof SignedOut) return { problem: 'login' };
    if (!(e instanceof Offline)) throw e;
    problem = 'offline';
    // Sem conexão: mostra o último dia conhecido com os toques que ainda vão ser enviados.
    try { data = JSON.parse(fm.readString(CACHE)); if (data.date !== date) data = { ...data, date, day: null }; } catch { return { problem }; }
  }
  const rec = recOf(data);
  pending().filter(o => o.date === date).forEach(op => apply(rec, op));
  return { rec, buttons: data.buttons, empty: !data.versions.length, problem };
}

/* ---------- desenho ---------- */
const INK = Color.dynamic(new Color('#0f1216'), new Color('#f1f3f6')), GRAY = Color.dynamic(new Color('#6b7280'), new Color('#9aa3b0'));
const GREEN = Color.dynamic(new Color('#12843c'), new Color('#4ade80')), BLUE = Color.dynamic(new Color('#0b84c6'), new Color('#5bb8ec'));
const label = (box, s, font, color = INK) => { const t = box.addText(s); t.font = font; t.textColor = color; t.lineLimit = 1; t.minimumScaleFactor = 0.7; return t; };
const row = box => { const s = box.addStack(); s.layoutHorizontally(); s.centerAlignContent(); return s; };

/* Nome curto para os tamanhos pequeno e médio: a chave ocupa boa parte da linha. */
const short = i => i.kind === 'run' ? 'Corrida' : i.title.replace(/\s*\(.*\)\s*$/, '').replace(/^Café da manhã$/i, 'Café') || i.title;

function summary(m) {
  const { rec } = m, water = rec.waterGoal > 0, full = (rec.water || 0) >= rec.waterGoal;
  // Mesma ordem da tela Hoje; na lista curta, o que falta vem primeiro.
  const items = SECTION_ORDER.flatMap(k => rec.items.filter(i => i.kind === k));
  const open = items.filter(i => !rec.done[i.id]);
  const left = open.length + (water && !full ? 1 : 0);
  return { items, open, water, left, total: items.length + (water ? 1 : 0), title: left ? (left === 1 ? 'Falta 1' : 'Faltam ' + left) : 'Tudo feito', waterText: `${liters(rec.water)}/${liters(rec.waterGoal)} L` };
}
function draw(m, family) {
  const w = new ListWidget();
  const lock = family.startsWith('accessory');
  if (!lock) { w.backgroundColor = Color.dynamic(new Color('#ffffff'), new Color('#14171b')); w.setPadding(family === 'medium' ? 10 : 14, 16, family === 'medium' ? 10 : 12, 16); }
  const next = new Date(); next.setHours(24, 0, 5, 0);
  w.refreshAfterDate = new Date(Math.min(Date.now() + 15 * 60000, next.getTime()));
  const say = m.problem === 'login' ? 'Abra o Scriptable e entre na conta' : !m.rec ? 'Sem conexão' : m.empty ? 'Sincronize o Hybrid primeiro' : '';
  if (say) { label(w, 'Hybrid', Font.boldSystemFont(15)); const t = w.addText(say); t.font = Font.systemFont(13); if (!lock) { t.textColor = GRAY; w.addSpacer(); w.addRefreshButton('Atualizar'); } return w; }
  const s = summary(m);
  if (!s.total) { label(w, 'Hoje', Font.boldSystemFont(15)); label(w, 'Nada planejado', Font.systemFont(13), lock ? undefined : GRAY); return w; }
  const nextItem = s.open[0], nextText = nextItem ? short(nextItem) : s.left ? 'Água ' + s.waterText : '';
  if (lock) {
    if (family === 'accessoryInline') { w.addText(s.title + (nextText ? ' · ' + nextText : '')); return w; }
    if (family === 'accessoryCircular') { w.addAccessoryWidgetBackground = true; const t = w.addText(s.left ? String(s.left) : 'OK'); t.font = Font.boldSystemFont(22); t.centerAlignText(); return w; }
    const a = w.addText(s.title); a.font = Font.boldSystemFont(15); if (nextText) { const b = w.addText(nextText); b.font = Font.systemFont(14); b.lineLimit = 1; }
    return w;
  }
  const tick = (box, i, title = i.title) => box.addToggle(title, !!m.rec.done[i.id], { id: `t|${m.rec.date}|${i.id}` });
  const drink = (box, ml) => box.addButton((ml < 0 ? '−' : '+') + Math.abs(ml) + ' ml', { id: `w|${m.rec.date}|${ml}` });
  const big = m.buttons[m.buttons.length - 1] || 500;
  const note = m.problem ? 'sem conexão' : '';

  if (family === 'small') {
    label(w, note || 'Hoje', Font.systemFont(13), GRAY);
    label(w, s.title, Font.boldSystemFont(24), s.left ? INK : GREEN);
    w.addSpacer();
    if (nextItem) { label(w, [short(nextItem), nextItem.time].filter(Boolean).join(' · '), Font.systemFont(13), GRAY); tick(w, nextItem, 'Feito'); }
    else if (s.left) { label(w, s.waterText, Font.systemFont(13), BLUE); drink(w, big); }
    return w;
  }
  const head = row(w);
  label(head, s.title, Font.boldSystemFont(family === 'medium' ? 18 : 24), s.left ? INK : GREEN);
  if (note) { head.addSpacer(6); label(head, note, Font.systemFont(12), GRAY); }
  head.addSpacer();
  if (s.water) { label(head, s.waterText, Font.systemFont(13), BLUE); if (family === 'medium') { head.addSpacer(8); drink(head, big); } }
  w.addSpacer(family === 'medium' ? 4 : 6);
  const max = family === 'medium' ? 6 : 7, list = s.items.length > max ? [...s.open, ...s.items.filter(i => m.rec.done[i.id])].slice(0, max) : s.items;
  if (family === 'medium') {
    const cols = row(w); cols.topAlignContent();
    const half = Math.ceil(list.length / 2);
    [list.slice(0, half), list.slice(half)].forEach((part, k) => { if (k) cols.addSpacer(10); const c = cols.addStack(); c.layoutVertically(); part.forEach((i, n) => { if (n) c.addSpacer(2); tick(c, i, short(i)); }); });
  } else {
    list.forEach((i, n) => { if (n) w.addSpacer(4); tick(w, i); });
    if (s.water) { w.addSpacer(8); const r = row(w); drink(r, -big); r.addSpacer(8); m.buttons.forEach(ml => { drink(r, ml); r.addSpacer(8); }); }
  }
  w.addSpacer();
  return w;
}

/* ---------- entrada ---------- */
async function login() {
  for (;;) {
    const a = new Alert();
    a.title = 'Entrar no Hybrid';
    a.message = 'Use o mesmo e-mail e senha da sincronização do Hybrid. A senha não fica guardada.';
    a.addTextField('E-mail'); a.addSecureTextField('Senha');
    a.addAction('Entrar'); a.addCancelAction('Cancelar');
    if (await a.presentAlert() === -1) return false;
    let msg = 'E-mail ou senha incorretos.';
    try { if (await signIn(a.textFieldValue(0).trim(), a.textFieldValue(1))) return true; } catch { msg = 'Sem conexão. Tente de novo.'; }
    const x = new Alert(); x.title = msg; x.addAction('OK'); await x.presentAlert();
  }
}
function onTap(action) {
  const [kind, date, value] = [action.id.slice(0, 1), action.id.slice(2, 12), action.id.slice(13)];
  const at = Date.now(), id = at + '-' + Math.random().toString(36).slice(2, 8);
  if (kind === 't') enqueue({ id, date, at, item: value, on: !!action.isOn });
  if (kind === 'w' && +value) enqueue({ id, date, at, ml: +value });
}
async function main() {
  if (config.runsInWidget) {
    if (args.widgetAction) onTap(args.widgetAction);
    Script.setWidget(draw(await loadToday(), config.widgetFamily || 'medium'));
    return;
  }
  if (!Keychain.contains(SESSION) && !(await login())) return;
  const a = new Alert();
  a.title = 'Hybrid conectado';
  a.message = 'Agora adicione o widget do Scriptable à Tela de Início e escolha este script.';
  a.addAction('Ver o widget'); a.addDestructiveAction('Sair da conta'); a.addCancelAction('Fechar');
  const r = await a.presentAlert();
  if (r === 0) { const m = await loadToday(); await draw(m, 'medium').presentMedium(); }
  if (r === 1) { Keychain.remove(SESSION); pending().forEach(dequeue); if (fm.fileExists(CACHE)) fm.remove(CACHE); }
}
await main();
