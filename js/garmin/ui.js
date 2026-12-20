/* Integração Garmin (V1) — folha "Enviar corridas para Garmin".
   Carregada sob demanda (import dinâmico) pelo botão da aba Corrida: o restante do app não
   depende deste módulo. A prévia é somente leitura; só o botão de confirmação faz escrita
   externa, e nunca há envio automático (importar, salvar, abrir o app ou reconectar não envia). */
import { state, subscribe } from '../store.js';
import { garminSession } from '../sync.js';
import { esc, today, fmtShort, WD_SHORT, weekday } from '../util.js';
import { openSheet, closeSheet, toast, $, $$, icon } from '../ui.js';
import { collectSessions, suggestedRange, firstEligible, wire } from './plan.js';
import { convertSession, batchDigest, GARMIN_CONTRACT, LIMITS } from './workout.js';

let ui = null;          // estado da folha aberta (somente memória; nada é persistido)
let subscribed = false;

const STATUS_MSG = {
  checking: 'Verificando a integração…',
  offline: 'Sem conexão. O envio fica indisponível até a internet voltar; o restante do app continua funcionando.',
  nosync: 'Para enviar, entre com a conta do proprietário em Perfil → Ajustes → Sincronização na nuvem. A prévia abaixo funciona mesmo assim.',
  disabled: 'Integração desativada no servidor. Nada será enviado. (Veja docs/GARMIN.md para ativar.)',
  not_configured: 'Integração ligada, mas a configuração do servidor está incompleta. Nada será enviado.',
  unauthorized: 'Não foi possível validar a sessão mesmo após consultar a autenticação. Entre novamente na sincronização, ou confira a configuração se o erro persistir.',
  config_mismatch: 'As credenciais Supabase da Vercel não correspondem às do Hybrid. Confira SUPABASE_URL e SUPABASE_ANON_KEY no ambiente deste deploy.',
  auth_config: 'O Supabase recusou a chave pública do servidor. Confira a configuração da Vercel.',
  forbidden: 'Esta conta não está autorizada a enviar corridas.',
  rate_limited: 'Muitas tentativas em pouco tempo. Aguarde um minuto.',
  auth_unavailable: 'Não foi possível validar a sessão agora. Tente mais tarde.',
  error: 'Não foi possível consultar a integração agora.',
  ready: 'Pronto para enviar ao Intervals.icu.',
};

async function api(path, body, { refresh = false } = {}) {
  const auth = await garminSession({ refresh });
  if (auth.state !== 'ready') return { status: 0, data: { state: auth.state }, local: true };
  const token = auth.token;
  const r = await fetch(path, { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}) });
  let data = null;
  try { data = await r.json(); } catch { data = { state: 'error' }; }
  return { status: r.status, data: data && typeof data === 'object' ? data : { state: 'error' } };
}

async function checkStatus() {
  if (!navigator.onLine) return 'offline';
  try {
    let result = await api('/api/garmin/status');
    // Só a consulta de status é repetida, e no máximo uma vez.
    if (result.status === 401 && result.data.state === 'unauthorized') {
      result = await api('/api/garmin/status', undefined, { refresh: true });
    }
    return STATUS_MSG[result.data.state] ? result.data.state : 'error';
  } catch { return navigator.onLine ? 'error' : 'offline'; }
}

/* Prévia completa a partir do estado atual. Determinística para o mesmo estado + escolhas. */
async function buildPreview(from, to, choices) {
  const col = await collectSessions(state, { from, to, today: today(), choices });
  const rows = col.sessions.map(s => ({ s, c: convertSession(s) }));
  const errors = [...col.errors, ...rows.flatMap(r => r.c.errors.filter(e => e.code !== 'ambiguous').map(e => ({ where: fmtShort(r.s.date) + ' · ' + r.s.name, msg: e.msg })))];
  const ambiguous = rows.flatMap(r => r.c.errors.filter(e => e.code === 'ambiguous').map(e => ({ key: e.where, msg: e.msg, label: fmtShort(r.s.date) + ' · ' + r.s.name })));
  const material = [...col.warnings.filter(w => w.material), ...rows.flatMap(r => r.c.warnings.filter(w => w.material).map(w => ({ ...w, where: fmtShort(r.s.date) + ' · ' + r.s.name })))];
  const info = [...col.warnings.filter(w => !w.material), ...rows.flatMap(r => r.c.warnings.filter(w => !w.material).map(w => ({ ...w, where: fmtShort(r.s.date) + ' · ' + r.s.name })))];
  const sessions = col.sessions.map(wire);
  const digest = sessions.length ? await batchDigest(sessions) : null;
  return { rows, sessions, digest, errors, ambiguous, material, info, skipped: col.skipped, range: col.range };
}

const dedupe = list => { const seen = new Set(); return list.filter(x => { const k = x.where + '|' + x.msg; if (seen.has(k)) return false; seen.add(k); return true; }); };
const listHtml = (arr, cls, max = 40) => arr.length ? `<ul class="imp-l ${cls}">${arr.slice(0, max).map(x => `<li><b>${esc(x.where)}</b>: ${esc(x.msg)}</li>`).join('')}</ul>${arr.length > max ? `<p class="muted xs">…e mais ${arr.length - max}.</p>` : ''}` : '';

function render() {
  if (!ui) return;
  const p = ui.preview;
  const st = $('#gm-status');
  if (st) {
    st.innerHTML = `<p class="notice ${ui.status === 'ready' ? '' : 'soft'}" role="status"><span>${esc(STATUS_MSG[ui.status] || STATUS_MSG.error)}</span></p>${!['ready', 'checking', 'nosync'].includes(ui.status) ? '<button type="button" class="btn soft block" id="gm-recheck">Verificar novamente</button>' : ''}`;
    $('#gm-recheck')?.addEventListener('click', () => refreshStatus());
  }
  const out = $('#gm-out');
  if (!out) return;
  if (ui.result) { out.innerHTML = ui.result; bindResult(); return; }
  if (!p) { out.innerHTML = '<p class="muted sm">Montando a prévia…</p>'; return; }
  const sessionsHtml = p.rows.map(({ s, c }) => `<div class="imp-r" style="display:block">
      <div style="display:flex;justify-content:space-between;gap:10px"><span><b>${WD_SHORT[weekday(s.date)]} ${fmtShort(s.date)}</b> · ${esc(s.name)}</span><span class="muted xs">${c.steps} passo${c.steps === 1 ? '' : 's'}</span></div>
      <pre class="muted xs" style="white-space:pre-wrap;margin:6px 0 0;font:inherit">${esc(c.description || '—')}</pre></div>`).join('');
  const choices = p.ambiguous.map(a => `<label class="field"><span>${esc(a.label)}</span>
      <select data-gm-choice="${esc(a.key)}"><option value="">Escolha o que encerra a etapa…</option><option value="distancia" ${ui.choices[a.key] === 'distancia' ? 'selected' : ''}>Distância</option><option value="duracao" ${ui.choices[a.key] === 'duracao' ? 'selected' : ''}>Duração</option></select>
      <small>${esc(a.msg)}. A escolha vale só para o envio; o Hybrid não muda.</small></label>`).join('');
  const material = dedupe(p.material), info = dedupe(p.info);
  const canSend = ui.status === 'ready' && p.sessions.length > 0 && !p.errors.length && !p.ambiguous.length && (!material.length || ui.ack) && !ui.sending && !ui.waiting && !inflight;
  out.innerHTML = `<div class="imp-prev">
    ${ui.waiting ? '<p class="notice soft" role="status"><span>Um envio anterior ainda está em andamento. O resultado aparece aqui; não é possível enviar de novo até ele terminar.</span></p>' : ''}
    ${ui.changed ? '<p class="notice soft" role="status"><span>O planejamento mudou. Esta é uma nova prévia; confira antes de enviar.</span></p>' : ''}
    <div class="kv"><span>Período enviado</span><b>${p.range ? `${fmtShort(p.range.from)} a ${fmtShort(p.range.to)}` : '—'}</b></div>
    <div class="kv"><span>Corridas</span><b>${p.sessions.length}</b></div>
    ${p.skipped.length ? `<div class="kv"><span>Ignoradas (concluídas/registradas)</span><b>${p.skipped.length}</b></div>` : ''}
    ${p.errors.length ? `<p class="eyebrow">Impede o envio</p>${listHtml(dedupe(p.errors), 'err')}` : ''}
    ${choices ? `<p class="eyebrow">Escolha necessária</p>${choices}` : ''}
    ${p.sessions.length ? `<div class="imp-mods">${sessionsHtml}</div>` : '<p class="notice soft"><span>Nenhuma corrida futura planejada neste período. Nada a enviar.</span></p>'}
    ${material.length ? `<p class="eyebrow">Avisos a confirmar</p>${listHtml(material, 'warn')}
      <label style="display:flex;gap:10px;align-items:flex-start;margin:6px 0 10px;font-size:13.5px"><input type="checkbox" id="gm-ack" ${ui.ack ? 'checked' : ''} style="margin-top:2px;width:20px;height:20px;min-height:0;padding:0;flex:none;appearance:auto;-webkit-appearance:checkbox"><span>Li os avisos acima e quero enviar assim.</span></label>` : ''}
    ${info.length ? `<p class="eyebrow">Fica só no Hybrid</p>${listHtml(info, 'warn', 12)}` : ''}
    <p class="muted xs">Corridas com o mesmo identificador já enviadas são atualizadas no mesmo evento. Nada é apagado no Intervals.icu. O plano do Hybrid não é alterado. Limite: ${LIMITS.maxSessions} corridas e ${LIMITS.maxRangeDays} dias por envio.</p>
    <button type="button" class="btn primary block lg" id="gm-send" ${canSend ? '' : 'disabled style="opacity:.45"'}>${ui.sending || ui.waiting ? 'Enviando…' : `${icon('upload', 18)} Enviar ${p.sessions.length || ''} corrida${p.sessions.length === 1 ? '' : 's'} ao Intervals.icu`}</button>
  </div>`;
  $$('[data-gm-choice]', out).forEach(sel => sel.addEventListener('change', () => { if (sel.value) ui.choices[sel.dataset.gmChoice] = sel.value; else delete ui.choices[sel.dataset.gmChoice]; refresh(); }));
  const ack = $('#gm-ack');
  if (ack) ack.addEventListener('change', () => { ui.ack = ack.checked; render(); });
  const send = $('#gm-send');
  if (send) send.addEventListener('click', doSend);
}

async function refreshStatus() {
  const cur = ui;
  if (!cur) return;
  const seq = ++cur.statusSeq;
  cur.status = 'checking'; render();
  const status = await checkStatus();
  if (ui === cur && seq === cur.statusSeq) { cur.status = status; render(); }
}

async function refresh({ changed = false } = {}) {
  const cur = ui;
  if (!cur) return;
  const token = ++cur.seq;
  const p = await buildPreview(cur.from, cur.to, cur.choices);
  if (ui !== cur || token !== cur.seq) return; // folha fechada/reaberta ou prévia mais nova
  if (ui.preview && ui.preview.digest !== p.digest) ui.ack = false; // conteúdo mudou: confirmar de novo
  ui.changed = changed && !!ui.preview && ui.preview.digest !== p.digest;
  ui.preview = p;
  render();
}

const RESULT = {
  confirmed: n => `<b>${n} corrida${n === 1 ? '' : 's'} enviada${n === 1 ? '' : 's'} ao Intervals.icu.</b>`,
  accepted_unverified: n => `<b>O Intervals.icu aceitou ${n} corrida${n === 1 ? '' : 's'}</b>, mas a resposta não permitiu conferir cada identificador. Confira o calendário do Intervals.icu.`,
  partial: (n, total) => `<b>Resultado parcial:</b> o Intervals.icu confirmou ${n} de ${total} corridas. Confira o calendário antes de enviar de novo; o reenvio atualiza os mesmos eventos.`,
};
function resultHtml(res, total) {
  const d = res.data || {};
  const next = '<p class="muted sm">Para chegar ao relógio, a conexão Intervals.icu → Garmin Connect precisa estar ativa (envio de treinos planejados). A Garmin recebe os treinos aos poucos, geralmente os dos próximos 7 dias, mesmo com o mês inteiro no Intervals.icu. Depois, sincronize o Garmin Connect e o relógio.</p>';
  if (RESULT[d.state]) return `<div class="imp-prev"><p class="notice" role="status"><span>${RESULT[d.state](d.count, total)}</span></p>${next}<button type="button" class="btn soft block" id="gm-close">Fechar</button></div>`;
  const msg = {
    uncertain: 'Resultado incerto (sem resposta clara do Intervals.icu). As corridas podem ou não ter sido gravadas. Confira o calendário do Intervals.icu antes de tentar de novo; um novo envio usa os mesmos identificadores e atualiza, sem duplicar.',
    provider_auth: 'O Intervals.icu recusou a chave configurada no servidor (HTTP 401/403). Nada foi confirmado. Confira a chave em docs/GARMIN.md.',
    provider_rate_limited: 'O Intervals.icu pediu para aguardar (HTTP 429). Nada foi confirmado. Tente mais tarde.',
    provider_rejected: `O Intervals.icu recusou o lote${d.status ? ` (HTTP ${d.status})` : ''}. Nada foi confirmado.`,
    stale_preview: 'A prévia não corresponde mais ao que foi enviado ao servidor. Gere a prévia de novo.',
    needs_ack: 'Há avisos a confirmar antes do envio.',
    invalid: 'O servidor recusou o pedido: ' + (Array.isArray(d.errors) ? d.errors.slice(0, 5).join(' · ') : 'dados inválidos') + '.',
    too_large: 'Pedido grande demais. Escolha um período menor.',
  }[d.state] || STATUS_MSG[d.state] || 'Não foi possível concluir o envio. Confira o calendário do Intervals.icu antes de tentar de novo.';
  return `<div class="imp-err"><p class="form-err" role="alert">${esc(msg)}</p><button type="button" class="btn soft block" id="gm-back">Voltar à prévia</button></div>`;
}

/* Um único envio por vez no app inteiro. Fechar a folha durante o envio não o cancela nem o
   repete: o resultado é mostrado na folha aberta no momento (ou na próxima abertura, com aviso). */
let inflight = null;      // Promise<{ res, total }> do envio em andamento
let pendingResult = null; // resultado de um envio concluído com a folha fechada

function bindResult() {
  const done = $('#gm-close');
  if (done) done.addEventListener('click', () => { ui = null; closeSheet(); });
  const back = $('#gm-back');
  if (back) back.addEventListener('click', () => { if (ui) { ui.result = null; refresh(); refreshStatus(); } });
}
function showResult(out) {
  if (ui && $('#gm-out')) {
    ui.waiting = false; ui.sending = false;
    ui.result = resultHtml(out.res, out.total);
    render();
    return;
  }
  pendingResult = out;
  const d = (out.res && out.res.data) || {};
  toast(d.state === 'confirmed' ? `${d.count} corrida${d.count === 1 ? '' : 's'} enviada${d.count === 1 ? '' : 's'} ao Intervals.icu.` : 'Envio para Garmin concluído; abra “Enviar corridas para Garmin” para ver o resultado.');
}

async function doSend() {
  const cur = ui;
  if (!cur || cur.sending || cur.waiting || inflight || !cur.preview) return;
  const shown = cur.preview;
  cur.sending = true; render();
  // O plano pode ter mudado entre a prévia e a confirmação: exige nova prévia.
  const now = await buildPreview(cur.from, cur.to, cur.choices).catch(() => null);
  if (ui !== cur) return; // folha fechada antes do envio começar: nada é enviado
  if (!now || now.digest !== shown.digest) { cur.sending = false; if (now) cur.preview = now; cur.ack = false; cur.changed = true; render(); return; }
  if (!navigator.onLine) { cur.sending = false; cur.status = 'offline'; render(); return; }
  if (inflight) { cur.sending = false; cur.waiting = true; render(); return; }
  const total = shown.sessions.length;
  inflight = api('/api/garmin/send', { contract: GARMIN_CONTRACT, digest: shown.digest, acknowledged: !!cur.ack, sessions: shown.sessions })
    .catch(() => ({ data: { state: 'uncertain' } }))
    .then(res => ({ res, total }));
  const out = await inflight;
  inflight = null;
  cur.sending = false;
  showResult(out);
}

export function openGarmin() {
  const t = today();
  const r = suggestedRange(state, t);
  ui = { from: r.from, to: r.to, choices: {}, ack: false, status: 'checking', preview: null, result: null, sending: false, waiting: !!inflight, changed: false, seq: 0, statusSeq: 0 };
  if (pendingResult && !inflight) { const out = pendingResult; pendingResult = null; ui.result = resultHtml(out.res, out.total); }
  if (!subscribed) { subscribed = true; subscribe(() => { if (ui && !ui.sending && !ui.waiting && !ui.result && $('#gm-out')) refresh({ changed: true }); }); }
  const min = firstEligible(state, t);
  openSheet('Enviar corridas para Garmin', `<p class="muted sm">Envia as corridas planejadas do período ao Intervals.icu, que repassa ao Garmin Connect e ao relógio. Confira a prévia; nada é enviado sem a sua confirmação.</p>
    <div id="gm-status"></div>
    <div class="grid2">
      <label class="field"><span>De</span><input type="date" id="gm-from" value="${r.from}" min="${min}"></label>
      <label class="field"><span>Até</span><input type="date" id="gm-to" value="${r.to}" min="${min}"></label>
    </div>
    <div id="gm-out"></div>`, {
    onOpen: form => {
      const upd = () => { ui.from = $('#gm-from').value; ui.to = $('#gm-to').value; ui.ack = false; ui.result = null; refresh(); };
      $('#gm-from').addEventListener('change', upd);
      $('#gm-to').addEventListener('change', upd);
      form.addEventListener('submit', e => e.preventDefault());
      render();
      refresh();
      refreshStatus();
    },
  });
  const close = () => { ui = null; };
  $$('#sheet [data-close]').forEach(b => b.addEventListener('click', close));
}
export const _test = { buildPreview, checkStatus, api };
