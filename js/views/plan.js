/* Planejar — visão do calendário e importação do planejamento (ação dominante).
   A edição manual fica nas áreas de cada modalidade. */
import { state, applyImport, removeLayer, endLayer, resetDay } from '../store.js';
import { dayView, activeLayer, CATEGORY_LABEL, effectiveFrom } from '../model.js';
import { esc, today, addDays, monthKey, monthStart, monthEnd, shiftMonth, fmtMonthLong, fmtShort, fmtFull, weekday, range, WD_SHORT, WEEK_ORDER, liters } from '../util.js';
import { icon, card, pageHead, openSheet, toast, $, closeSheet, confirmSheet, KIND_ICON } from '../ui.js';
import { on, go } from '../nav.js';
import { editDay } from '../editors.js';
import { analyzeImport, catalogExport, MOD_LABEL, MAX_DAYS, MAX_BYTES } from '../importer.js';
import { loadExercises, loadTaco } from '../catalog.js';
import { view as todayView } from './dashboard.js';

export const view = { month: null };
const KINDS = ['meal', 'strength', 'run', 'water', 'habit'];

function calendar(t) {
  const mk = view.month || monthKey(t);
  const first = monthStart(mk), last = monthEnd(mk);
  const lead = (weekday(first) + 6) % 7;
  const cells = [...Array(lead).fill(null), ...range(first, last)];
  const day = d => {
    if (!d) return '<span class="cd empty"></span>';
    const v = dayView(state, d);
    const kinds = KINDS.filter(k => k === 'water' ? v.waterGoal > 0 : v.items.some(i => i.kind === k));
    const imported = KINDS.some(k => activeLayer(state, d, k));
    return `<button class="cd${d === t ? ' today' : ''}${d < t ? ' past' : ''}${imported ? ' imp' : ''}${v.custom ? ' custom' : ''}" data-act="calday" data-d="${d}" aria-label="${esc(fmtFull(d))}">
      <span class="cd-n">${+d.slice(8)}</span><span class="cd-dots">${kinds.map(k => `<i class="dot d-${k}"></i>`).join('')}</span></button>`;
  };
  return `<section class="card cal">
    <div class="card-h"><button class="icon-btn sm" data-act="calm" data-n="-1" aria-label="Mês anterior">${icon('left', 16)}</button><h2 class="cal-t">${fmtMonthLong(mk)}</h2><button class="icon-btn sm" data-act="calm" data-n="1" aria-label="Próximo mês">${icon('right', 16)}</button></div>
    <div class="cal-g">${WEEK_ORDER.map(d => `<span class="cal-w">${WD_SHORT[d].slice(0, 1)}</span>`).join('')}${cells.map(day).join('')}</div>
    <div class="cal-leg">${KINDS.map(k => `<span><i class="dot d-${k}"></i>${CATEGORY_LABEL[k]}</span>`).join('')}<span><i class="cal-imp"></i>importado</span></div>
  </section>`;
}

function importsList(t) {
  const imports = (state.layers || []).filter(l => l.source === 'import').sort((a, b) => b.createdAt - a.createdAt);
  if (!imports.length) return '';
  return card('Planejamentos importados', `<div class="plist">${imports.map(l => {
    const edits = state.layers.filter(x => x.source === 'edit' && x.planId === l.planId && x.rev === l.rev).length;
    const status = l.to < t ? 'encerrado' : l.from > t ? 'a partir de ' + fmtShort(l.from) : 'em vigor';
    return `<button class="pi" data-act="layer" data-id="${l.id}"><span class="kind k-plan">${icon('file', 15)}</span><span class="pi-b"><b>${esc(l.name)}</b><span>${fmtShort(l.period.start)} a ${fmtShort(l.period.end)} · rev. ${l.rev} · ${Object.keys(l.modules).map(m => CATEGORY_LABEL[m]).join(', ')} · ${status}${edits ? ' · ajustado manualmente' : ''}</span></span>${icon('right', 16)}</button>`;
  }).join('')}</div>`);
}

export function render() {
  const t = today();
  return pageHead('Planejar', 'Importe o planejamento do Claude ou ajuste nas áreas de cada modalidade.')
    + `<button class="btn primary block lg" data-act="planimport">${icon('upload', 18)} Importar planejamento</button>`
    + calendar(t)
    + importsList(t)
    + card('Editar manualmente', `<div class="plist">
        <button class="pi" data-act="goto" data-r="alimentacao"><span class="kind k-meal">${icon('meal', 15)}</span><span class="pi-b"><b>Refeições</b><span>Alimentos da TACO, horários e dias</span></span>${icon('right', 16)}</button>
        <button class="pi" data-act="goto" data-r="musculacao"><span class="kind k-strength">${icon('dumb', 15)}</span><span class="pi-b"><b>Fichas de musculação</b><span>Exercícios, séries e dias</span></span>${icon('right', 16)}</button>
        <button class="pi" data-act="goto" data-r="corridas"><span class="kind k-run">${icon('run', 15)}</span><span class="pi-b"><b>Corridas</b><span>Tipo, distância, ritmo-alvo e blocos</span></span>${icon('right', 16)}</button>
        <button class="pi" data-act="goto" data-r="perfil"><span class="kind k-habit">${icon('habit', 15)}</span><span class="pi-b"><b>Hidratação e hábitos</b><span>No Perfil</span></span>${icon('right', 16)}</button>
      </div>`)
    + `<button class="btn ghost block" data-act="catexport">${icon('download', 15)} Exportar catálogos para o Claude</button>`;
}

/* ---------- Detalhe de um dia do calendário ---------- */
function openDay(d) {
  const t = today();
  const v = dayView(state, d);
  const by = k => v.items.filter(i => i.kind === k);
  const list = ['meal', 'strength', 'run', 'habit'].map(k => by(k).length ? `<p class="eyebrow">${CATEGORY_LABEL[k]}</p>${by(k).map(i => `<div class="dline"><span class="kind k-${k}">${icon(KIND_ICON[k], 13)}</span><span>${esc(i.title)}${i.time ? ` <span class="muted">${esc(i.time)}</span>` : ''}</span>${v.done[i.id] ? icon('check', 15, 2.4) : ''}</div>`).join('')}` : '').join('')
    + (v.waterGoal > 0 ? `<p class="eyebrow">Hidratação</p><div class="dline"><span class="kind k-water">${icon('water', 13)}</span><span>Meta ${liters(v.waterGoal)} L${d <= t ? ` · ${liters(v.water)} L registrados` : ''}</span></div>` : '');
  openSheet(esc(fmtFull(d)), `${list || '<p class="muted">Sem atividades planejadas.</p>'}${v.custom ? '<p class="muted sm">Dia ajustado manualmente.</p>' : ''}`, {
    secondary: `${v.custom ? '<button type="button" class="btn ghost" id="dreset">Restaurar planejamento</button>' : ''}<button type="button" class="btn ghost" id="dedit">${icon('edit', 15)} Ajustar só este dia</button>`,
    submitLabel: d <= t ? 'Abrir no Hoje' : 'Fechar',
    onSubmit: () => { if (d <= t) { todayView.date = d === t ? null : d; go('dash'); } },
    onOpen: () => {
      $('#dedit').onclick = () => editDay(d);
      const r = $('#dreset'); if (r) r.onclick = async () => { await resetDay(d); closeSheet(); toast('Dia restaurado para o planejamento'); };
    },
  });
}

/* ---------- Importação em três etapas: selecionar, conferir, confirmar ---------- */
let schemaCache = null;
async function loadSchema() { if (!schemaCache) { const r = await fetch('/data/import-schema-v1.json'); if (!r.ok) throw new Error('Esquema indisponível'); schemaCache = await r.json(); } return schemaCache; }

export function openImport({ beforeApply, onDone } = {}) {
  openSheet('Importar planejamento', `<p class="muted sm">Selecione o arquivo JSON gerado no Claude (protocolo Hybrid v1.0). Nada é gravado antes da sua confirmação.</p>
    <label class="btn primary block lg filepick">${icon('file', 18)} Selecionar arquivo<input type="file" accept="application/json,.json" id="imp-file" hidden></label>
    <div id="imp-out"></div>`, {
    onOpen: () => {
      $('#imp-file').addEventListener('change', async e => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const out = $('#imp-out');
        out.innerHTML = '<p class="muted sm">Verificando…</p>';
        try {
          if (file.size > MAX_BYTES) throw new Error(`Arquivo acima de ${MAX_BYTES / 1024 / 1024} MB.`);
          let data;
          try { data = JSON.parse(await file.text()); } catch { throw new Error('O arquivo não é um JSON válido.'); }
          const [schema, ex, taco] = await Promise.all([loadSchema(), loadExercises(), loadTaco()]);
          const res = analyzeImport(data, { schema, exercises: ex.byId, customExercises: state.customExercises, taco: taco.byId, state, today: today() });
          showPreview(res, { beforeApply, onDone });
        } catch (x) { out.innerHTML = `<p class="form-err">${esc(x.message || x)}</p>`; }
        e.target.value = '';
      });
    },
  });
}

function showPreview(res, { beforeApply, onDone }) {
  const list = (arr, cls) => arr.length ? `<ul class="imp-l ${cls}">${arr.map(x => `<li><b>${esc(x.where || fmtShort(x.date))}</b>: ${esc(x.msg)}</li>`).join('')}</ul>` : '';
  if (res.errors.length) {
    $('#imp-out').innerHTML = `<div class="imp-err"><p><b>Não foi possível importar.</b> Corrija o arquivo e tente de novo. Nada foi gravado.</p>${list(res.errors.slice(0, 30), 'err')}${res.errors.length > 30 ? `<p class="muted sm">…e mais ${res.errors.length - 30} erro(s).</p>` : ''}</div>`;
    return;
  }
  const p = res.preview;
  const rows = Object.entries(MOD_LABEL).map(([k, l]) => {
    const m = p.modules[k];
    if (!m) return `<div class="imp-r off"><span>${l}</span><span>sem alteração</span></div>`;
    if (m.empty) return `<div class="imp-r warn"><span>${l}</span><span>será limpo no período</span></div>`;
    const unit = { musculacao: 'treinos', corrida: 'corridas', alimentacao: 'refeições', hidratacao: 'dias com meta', habitos: 'hábitos' }[k];
    return `<div class="imp-r"><span>${l}</span><span><b>${m.after}</b> ${unit} · ${m.restDays} dia${m.restDays === 1 ? '' : 's'} sem atividade${m.before ? ` · substitui ${m.before}` : ''}</span></div>`;
  }).join('');
  const html = `<div class="imp-prev">
    <h3>${esc(p.name)}</h3>
    <p class="muted sm">${esc(p.planId)} · revisão ${p.rev}${p.replaces ? ` (substitui a revisão ${p.replaces})` : ''}</p>
    <div class="kv"><span>Período do arquivo</span><b>${fmtShort(p.period.inicio)} a ${fmtShort(p.period.fim)}</b></div>
    <div class="kv"><span>Será aplicado</span><b>${fmtShort(p.from)} a ${fmtShort(p.to)} · ${p.days} dia${p.days === 1 ? '' : 's'}</b></div>
    <div class="imp-mods">${rows}</div>
    ${res.warnings.length ? `<p class="eyebrow">Avisos</p>${list(res.warnings, 'warn')}` : ''}
    ${res.conflicts.length ? `<p class="eyebrow">Preservado</p>${list(res.conflicts, 'warn')}` : ''}
    <p class="muted xs">Histórico, registros realizados, medidas, objetivos e configurações não são alterados. Limite aplicado: ${MAX_DAYS} dias por arquivo.</p>
    ${p.duplicate ? '<p class="notice soft">Este arquivo (mesma revisão e conteúdo) já foi importado. Nada a alterar.</p>' : `<button type="button" class="btn primary block lg" id="imp-ok">Confirmar importação</button>`}
  </div>`;
  $('#imp-out').innerHTML = html;
  const ok = $('#imp-ok');
  if (ok) ok.onclick = async () => {
    ok.disabled = true;
    try {
      if (beforeApply) await beforeApply();
      await applyImport(res.layer);
      closeSheet();
      toast(`Planejamento importado · ${fmtShort(p.from)} a ${fmtShort(p.to)}`, { undo: () => removeLayer(res.layer.id) });
      if (onDone) onDone();
    } catch (x) { ok.disabled = false; toast('Não foi possível importar: ' + (x.message || x), { kind: 'err' }); }
  };
}

function openLayer(id) {
  const l = state.layers.find(x => x.id === id);
  if (!l) return;
  const t = today(), from = effectiveFrom(state, t);
  const futureOnly = l.from >= from;
  openSheet(esc(l.name), `<div class="kv"><span>Plano</span><b>${esc(l.planId)} · rev. ${l.rev}</b></div>
    <div class="kv"><span>Período</span><b>${fmtShort(l.period.start)} a ${fmtShort(l.period.end)}</b></div>
    <div class="kv"><span>Aplicado</span><b>${fmtShort(l.from)} a ${fmtShort(l.to)}</b></div>
    <div class="kv"><span>Importado em</span><b>${new Date(l.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</b></div>
    <div class="kv"><span>Módulos</span><b>${Object.keys(l.modules).map(m => CATEGORY_LABEL[m]).join(', ')}</b></div>
    <p class="muted sm">${futureOnly ? 'Remover apaga este planejamento das datas futuras. Nenhum registro realizado é apagado.' : 'Os dias que já passaram são preservados. Remover encerra este planejamento a partir de ' + fmtShort(from) + '.'}</p>`, {
    secondary: l.to >= from ? '<button type="button" class="btn ghost danger" id="lrm">Remover</button>' : '',
    onOpen: () => {
      const b = $('#lrm');
      if (b) b.onclick = async () => {
        if (!await confirmSheet('Remover planejamento?', 'As datas futuras voltam ao planejamento anterior. O histórico é mantido.', 'Remover', true)) return;
        const related = state.layers.filter(x => x.planId === l.planId && x.rev === l.rev);
        for (const x of related) {
          if (x.from >= from) await removeLayer(x.id);
          else if (x.to >= from) await endLayer(x.id, addDays(from, -1));
        }
        toast('Planejamento removido das datas futuras');
      };
    },
  });
}

async function exportCatalogs() {
  try {
    const [ex, taco] = await Promise.all([loadExercises(), loadTaco()]);
    const data = catalogExport({ exercises: ex.list, customExercises: state.customExercises, taco: taco.list });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `hybrid-catalogos-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Catálogos exportados');
  } catch (e) { toast('Catálogos indisponíveis offline', { kind: 'err' }); }
}

const rr = () => dispatchEvent(new Event('pd:render'));
on({
  planimport: () => openImport(),
  calm: el => { view.month = shiftMonth(view.month || monthKey(today()), +el.dataset.n); rr(); },
  calday: el => openDay(el.dataset.d),
  layer: el => openLayer(el.dataset.id),
  goto: el => go(el.dataset.r),
  catexport: () => exportCatalogs(),
});
