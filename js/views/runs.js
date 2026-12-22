/* Corrida — planejamento manual (7 tipos), registros e evolução com dados reais. Sem GPS e sem prescrição. */
import { state, templatesFor, sourceFor } from '../store.js';
import { kmOf, runsIn, lastWeeks, dayView, RUN_TYPES } from '../model.js';
import { esc, today, weekStart, addDays, monthKey, fmtShort, fmtMonthLong, num, fmtDuration, fmtPace, paceOf, WD_SHORT, weekday, range } from '../util.js';
import { icon, card, stat, pageHead, empty, daysLabel, toast } from '../ui.js';
import { columns, line } from '../charts.js';
import { on } from '../nav.js';
import { openRunForm, blockText } from '../forms.js';
import { editRun } from '../editors.js';

export const view = { tab: 'plano' };
const TABS = [['plano', 'Plano'], ['historico', 'Registros'], ['evolucao', 'Evolução']];
const COLOR = 'var(--k-run)';
const rr = () => dispatchEvent(new Event('pd:render'));
const plannedKmIn = (from, to) => range(from, to).reduce((s, d) => s + dayView(state, d).items.filter(i => i.kind === 'run').reduce((a, i) => a + (i.km || 0), 0), 0);

function plan() {
  const list = templatesFor('run');
  const src = sourceFor('run');
  return card('Corridas', `${src.layer ? `<p class="muted sm src">${icon('file', 13)} Do planejamento importado “${esc(src.layer.name)}”. Alterações a partir de ${fmtShort(src.from)}.</p>` : ''}<div class="plist">${list.map(r => `<button class="pi" data-act="runplan" data-id="${esc(r.id)}"><span class="kind k-run">${icon('run', 15)}</span><span class="pi-b"><b>${esc(r.title || RUN_TYPES[r.type] || 'Corrida')}</b><span>${[!r.type ? 'tipo não definido' : r.title && r.title !== RUN_TYPES[r.type] ? RUN_TYPES[r.type] : '', daysLabel(r.days), r.km ? num(r.km, 2) + ' km' : '', r.pace ? fmtPace(r.pace) + '/km' : '', r.blocks.length ? r.blocks.length + ' bloco' + (r.blocks.length > 1 ? 's' : '') : ''].filter(Boolean).map(esc).join(' · ')}</span></span>${icon('right', 16)}</button>`).join('') || '<p class="muted sm">Nenhuma corrida no planejamento.</p>'}</div>`,
    { action: `<button class="btn soft sm" data-act="runplan" data-id="">${icon('plus', 14)} Corrida</button>` })
    + `<button type="button" class="btn ghost block" data-act="garmin">${icon('upload', 15)} Enviar corridas para Garmin</button>`;
}

function history() {
  const all = [...state.runs].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const fromWatch = `<button type="button" class="btn ghost block" data-act="watchruns">${icon('run', 15)} Buscar corridas do relógio</button>`;
  if (!all.length) return card('', empty('Nenhuma corrida registrada', 'Conclua uma corrida no Hoje ou registre uma corrida.', 'run', `<button class="btn soft" data-act="newrun">${icon('plus', 15)} Registrar corrida</button>`)) + fromWatch;
  const groups = {};
  all.forEach(r => (groups[monthKey(r.date)] ||= []).push(r));
  return fromWatch + card('Registros', Object.entries(groups).map(([k, rs]) => `<div class="hgroup"><div class="hgroup-h"><span>${fmtMonthLong(k)}</span><span class="muted sm">${num(kmOf(rs))} km · ${rs.length}</span></div>
    ${rs.map(r => {
      const p = paceOf(r);
      const info = r.km > 0 ? [r.sec ? fmtDuration(r.sec) : '', p ? fmtPace(p) + ' /km' : '', r.hr ? r.hr + ' bpm' : '', r.rpe ? 'esforço ' + r.rpe : '', r.plannedKm ? `planejado ${num(r.plannedKm, 2)} km` : ''].filter(Boolean).join(' · ') : (r.link ? 'concluída conforme planejado · sem dados medidos' : '');
      return `<button class="hrow" data-act="editrun" data-id="${r.id}"><span class="hdate"><b>${+r.date.slice(8)}</b><span>${WD_SHORT[weekday(r.date)]}</span></span>
        <span class="hbody"><b>${esc(r.title || RUN_TYPES[r.type] || 'Corrida')}</b><span class="muted sm">${esc(info)}${r.link ? ` <span title="Vinculada ao planejamento">${icon('link', 12)}</span>` : ''}</span></span>
        ${r.km > 0 ? `<span class="hval">${num(r.km)}<small>km</small></span>` : ''}</button>`;
    }).join('')}</div>`).join(''), { cls: 'list', action: `<button class="btn soft sm" data-act="newrun">${icon('plus', 14)} Corrida extra</button>` });
}

function evolution() {
  const t = today(), ws = weekStart(t), we = addDays(ws, 6);
  const km = kmOf(runsIn(state, ws, we)), pk = plannedKmIn(ws, we);
  const W = lastWeeks(t, 8);
  const paced = [...state.runs].filter(r => paceOf(r)).sort((a, b) => a.date < b.date ? -1 : 1).slice(-12);
  const vsRows = W.slice(-4).reverse().map(w => { const real = kmOf(runsIn(state, w.from, w.to)), pl = plannedKmIn(w.from, w.to); return `<div class="kv"><span>Semana de ${fmtShort(w.from)}</span><b>${num(real)} km <span class="muted">/ ${pl ? num(pl) + ' km planejados' : 'sem distância planejada'}</span></b></div>`; }).join('');
  return `<div class="kpis">
      ${stat('Km na semana', num(km), 'km', pk ? `de ${num(pk)} km planejados` : 'sem distância planejada')}
      ${stat('Corridas', runsIn(state, ws, we).length, '', 'nesta semana')}
    </div>`
    + card('Km semanais', columns({ values: W.map(w => +kmOf(runsIn(state, w.from, w.to)).toFixed(1)), labels: W.map(w => fmtShort(w.from)), fmt: x => num(x) + ' km', labelEvery: 2, color: COLOR }), { sub: 'Distância registrada · 8 semanas' })
    + card('Evolução do ritmo', paced.length >= 2 ? line({ values: paced.map(paceOf), labels: paced.map(r => fmtShort(r.date)), fmt: x => fmtPace(x) + ' /km', invert: true, yFmt: fmtPace, color: COLOR }) : empty('Poucos dados', 'Registre ao menos 2 corridas com distância e tempo.'), { sub: 'Calculado com distância e tempo informados' })
    + card('Planejado × realizado', vsRows, { sub: 'Últimas 4 semanas' });
}

export function render() {
  const body = { plano: plan, historico: history, evolucao: evolution }[view.tab]();
  return pageHead('Corrida', '')
    + `<nav class="seg" role="tablist">${TABS.map(([k, l]) => `<button role="tab" class="${view.tab === k ? 'on' : ''}" data-act="rtab" data-k="${k}">${l}</button>`).join('')}</nav>`
    + body;
}

on({
  rtab: el => { view.tab = el.dataset.k; rr(); },
  // Integração Garmin opcional: carregada só ao tocar; falha aqui não afeta o restante do app.
  garmin: () => import('../garmin/ui.js').then(m => m.openGarmin()).catch(() => toast('Envio para Garmin indisponível. Verifique a conexão.', { kind: 'err' })),
  watchruns: () => import('../garmin/watch.js').then(m => m.openWatchRuns()).catch(() => toast('Busca indisponível. Verifique a conexão.', { kind: 'err' })),
  runplan: el => editRun(el.dataset.id),
  newrun: () => openRunForm(null),
  editrun: el => { const r = state.runs.find(x => x.id === el.dataset.id); if (r) openRunForm(r); },
});
