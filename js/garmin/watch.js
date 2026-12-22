/* Corridas do relógio — busca as corridas feitas (Intervals.icu), a pessoa confere e confirma.
   Carregado sob demanda e independente do envio. Só lê; nada é salvo sem confirmação. */
import { state } from '../store.js';
import { dayView } from '../model.js';
import { esc, today, addDays, fmtShort, fmtDuration, num, WD_SHORT, weekday } from '../util.js';
import { openSheet, field, icon, $, $$ } from '../ui.js';
import { runSheet } from '../forms.js';
import { api } from './ui.js';
import { newRuns, targetsFor, draftFor } from './match.js';

const DAYS = 14;
const MSG = {
  offline: 'Sem conexão. Tente de novo quando a internet voltar.',
  nosync: 'Para buscar, entre na sua conta em Perfil → Ajustes → Sincronização na nuvem.',
  disabled: 'A integração com o Garmin está desligada neste endereço.',
  not_configured: 'A integração com o Garmin não está configurada neste endereço.',
  config_mismatch: 'A configuração do servidor não corresponde à do Hybrid.',
  auth_config: 'A configuração do servidor precisa ser revista.',
  unauthorized: 'Sessão não validada. Entre de novo na sincronização.',
  forbidden: 'Esta conta não está autorizada.',
  rate_limited: 'Muitas buscas em pouco tempo. Aguarde um minuto.',
  provider_auth: 'O Intervals.icu recusou a chave de acesso.',
  provider_rate_limited: 'O Intervals.icu pediu para aguardar. Tente mais tarde.',
  provider_unavailable: 'O Intervals.icu não respondeu. Tente mais tarde.',
  error: 'Não foi possível buscar agora. Tente mais tarde.',
};
const dataText = r => [r.km ? num(r.km, 2) + ' km' : '', r.sec ? fmtDuration(r.sec) : '', r.hr ? r.hr + ' bpm' : ''].filter(Boolean).join(' · ');

async function fetchRuns() {
  if (!navigator.onLine) return { state: 'offline' };
  const body = { from: addDays(today(), 1 - DAYS), to: today() };
  try {
    let r = await api('/api/garmin/runs', body);
    if (r.status === 401 && r.data.state === 'unauthorized') r = await api('/api/garmin/runs', body, { refresh: true });
    return r.data.state === 'ok' && Array.isArray(r.data.runs) ? r.data : { state: MSG[r.data.state] ? r.data.state : 'error' };
  } catch { return { state: navigator.onLine ? 'error' : 'offline' }; }
}

const labelOf = t => t.rec ? `Completar o registro: ${t.rec.title || 'Corrida'}${t.rec.km > 0 ? ` (${num(t.rec.km, 2)} km)` : ''}` : t.item ? `Planejada: ${t.item.title}` : 'Corrida extra';
const hintOf = t => t.same ? 'já registrada, dá para completar' : t.rec ? 'completa o registro do dia' : t.item ? t.item.title : 'corrida extra';

/* Conferência: a mesma tela de registro de corrida, já preenchida. */
function review(run, data, key) {
  const targets = targetsFor(state, run), target = targets.find(t => t.key === key) || targets[0];
  const kept = target.rec && ['km', 'sec', 'hr'].some(k => target.rec[k] != null);
  const others = !target.rec && targets.some(t => t.rec);
  const intro = `<p class="muted sm">Do relógio, ${WD_SHORT[weekday(run.date)]} ${fmtShort(run.date)}${run.time ? ' às ' + esc(run.time) : ''}: ${esc(dataText(run))}</p>
    ${targets.length > 1 ? field('Salvar como', `<select id="wt-target">${targets.map(t => `<option value="${esc(t.key)}" ${t === target ? 'selected' : ''}>${esc(labelOf(t))}</option>`).join('')}</select>`) : ''}
    ${kept ? '<p class="notice soft wt-note"><span>O que você já tinha digitado foi mantido. O relógio só preenche o que faltava.</span></p>' : ''}
    ${others ? '<p class="notice soft wt-note"><span>Já existe outra corrida registrada neste dia. Se for a mesma, escolha “Completar o registro”.</span></p>' : ''}`;
  runSheet(draftFor(run, target), {
    planned: target.item || null, extra: !target.item, intro,
    isDone: !!target.item && !!dayView(state, run.date).done[target.item.id],
    onReady: () => $('#wt-target')?.addEventListener('change', e => review(run, data, e.target.value)),
    // Havendo mais corridas a conferir, a lista volta depois de salvar.
    onSaved: () => { if (newRuns(state, data.runs).length) setTimeout(() => openList(data)); },
  });
}

function listHtml(data) {
  if (data.state !== 'ok') return `<p class="notice soft" role="status"><span>${esc(MSG[data.state])}</span></p>${['nosync', 'disabled', 'not_configured', 'forbidden'].includes(data.state) ? '' : '<button type="button" class="btn soft block" id="wt-again">Tentar de novo</button>'}`;
  const list = newRuns(state, data.runs);
  return (list.length ? `<div class="plist">${list.map(r => `<button type="button" class="pi" data-run="${esc(r.id)}"><span class="pi-b"><b>${WD_SHORT[weekday(r.date)]} ${fmtShort(r.date)} · ${esc(dataText(r))}</b><span>${esc(hintOf(targetsFor(state, r)[0]))}</span></span>${icon('right', 16)}</button>`).join('')}</div>`
    : `<p class="notice soft" role="status"><span>${data.runs.length ? 'Todas as corridas deste período já estão no Hybrid.' : 'Nenhuma corrida encontrada neste período.'}</span></p>
      <p class="muted sm">Correu agora? Sincronize o relógio com o Garmin Connect, espere alguns minutos e busque de novo.</p><button type="button" class="btn soft block" id="wt-again">Buscar de novo</button>`)
    + (data.hidden > 0 ? `<p class="muted sm">${data.hidden === 1 ? 'Uma atividade veio' : data.hidden + ' atividades vieram'} pelo Strava, que não libera os dados. No Intervals.icu, ligue o Garmin direto em Settings → Connections.</p>` : '');
}

function openList(data = null) {
  const form = openSheet('Corridas do relógio', `<p class="muted sm">Últimos ${DAYS} dias. Toque em uma corrida para conferir e salvar.</p><div id="wt-out"></div>`, {
    onOpen: f => f.addEventListener('submit', e => e.preventDefault()),
  });
  const out = $('#wt-out', form);
  const show = d => {
    if (!out.isConnected || $('#sheet form') !== form) return; // janela já fechada ou trocada
    out.innerHTML = listHtml(d);
    $$('[data-run]', out).forEach(b => { b.onclick = () => review(d.runs.find(r => r.id === b.dataset.run), d); });
    const again = $('#wt-again', out); if (again) again.onclick = load;
  };
  const load = () => { out.innerHTML = '<p class="muted sm" role="status">Buscando…</p>'; fetchRuns().then(show); };
  if (data) show(data); else load();
}
export const openWatchRuns = () => openList();
