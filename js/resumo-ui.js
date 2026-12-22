/* Folha "Resumo para o Claude": período, conferência e arquivo. Só lê os registros;
   o arquivo só sai do aparelho se a pessoa enviar. */
import { state } from './store.js';
import { buildSummary, defaultPeriod } from './resumo.js';
import { listDrafts } from './draft.js';
import { today, isValidDate, num } from './util.js';
import { openSheet, field, inp, toast, $ } from './ui.js';

const row = (label, value) => `<div class="kv"><span>${label}</span><b>${value}</b></div>`;
const check = (from, to) => !isValidDate(from) || !isValidDate(to) ? 'Informe as duas datas.' : from > to ? 'A data inicial vem depois da final.' : to > today() ? 'A data final não pode ser futura.' : '';

function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
/* No celular abre o menu de compartilhar, que também salva em Arquivos; nos demais, baixa.
   Retorna false se a pessoa fechar o menu. */
async function deliver(file) {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  download(file);
  toast('Resumo baixado');
  return true;
}

export function openSummary() {
  const t = today(), p = defaultPeriod(state, t);
  openSheet('Resumo para o Claude', `<p class="muted sm">Um arquivo com o que você registrou, para o próximo plano partir dos seus números.</p>
    <div class="grid2">${field('De', inp('from', p.from, `type="date" max="${t}" required`))}${field('Até', inp('to', p.to, `type="date" max="${t}" required`))}</div>
    <div id="sum-out" aria-live="polite"></div>
    ${listDrafts().length ? '<p class="notice soft">Há treino em andamento. Salve-o antes para que entre no resumo.</p>' : ''}
    <p class="muted xs">Inclui peso, medidas e suas observações. Só sai deste aparelho se você enviar.</p>`, {
    submitLabel: 'Gerar arquivo',
    onOpen: f => {
      const draw = () => {
        const bad = check(f.from.value, f.to.value);
        if (bad) { $('#sum-out').innerHTML = `<p class="muted sm">${bad}</p>`; return; }
        const { counts: c } = buildSummary(state, f.from.value, f.to.value, t);
        $('#sum-out').innerHTML = row('Treinos de musculação', c.lifts) + row('Corridas', c.runs + (c.km ? ` · ${num(c.km)} km` : ''))
          + row('Refeições cumpridas', c.meals.planned ? `${c.meals.done} de ${c.meals.planned}` : '–') + row('Registros de medidas', c.measures);
      };
      f.from.addEventListener('change', draw); f.to.addEventListener('change', draw); draw();
    },
    onSubmit: async f => {
      const bad = check(f.from.value, f.to.value);
      if (bad) return bad;
      const s = buildSummary(state, f.from.value, f.to.value, t);
      if (s.empty) return 'Nenhum registro neste período.';
      return deliver(new File([s.text], s.name, { type: 'text/plain' }));
    },
  });
}
