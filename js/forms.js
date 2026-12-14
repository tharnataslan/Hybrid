/* Formulários de registro (corrida e musculação), usados no dashboard e nos históricos. */
import { state, saveRecord, setDone, deleteRecord, restoreRecord } from './store.js';
import { dayView, linkKey } from './model.js';
import { esc, today, isValidDate, parseDuration, fmtDuration, parseNum, fmtPace, splitList, fmtShort, num } from './util.js';
import { openSheet, field, inp, area, toast, $, confirmSheet, closeSheet } from './ui.js';

/* Itens planejados do tipo `kind` naquela data, ainda sem registro vinculado (exceto o próprio). */
function plannedOptions(kind, date, store, selfId, current) {
  if (!isValidDate(date)) return [];
  const v = dayView(state, date);
  return v.items.filter(i => i.kind === kind).filter(i => {
    const linked = state[store].find(r => r.link === linkKey(date, i.id));
    return !linked || linked.id === selfId || linkKey(date, i.id) === current;
  });
}
function linkSelect(kind, date, store, selfId, current) {
  const opts = plannedOptions(kind, date, store, selfId, current);
  if (!opts.length) return `<input type="hidden" name="link" value="">`;
  return field('Vincular à atividade planejada', `<select name="link"><option value="">Não vincular</option>${opts.map(i => { const k = linkKey(date, i.id); return `<option value="${esc(k)}" ${k === current ? 'selected' : ''}>${esc(i.title)}${i.km ? ' · ' + num(i.km) + ' km' : ''}</option>`; }).join('')}</select>`, 'O item planejado é marcado como concluído, sem duplicar o registro.');
}

export function openRunForm(rec = null, preset = {}) {
  const r = rec || { date: preset.date || today(), title: preset.title || 'Corrida', km: null, sec: null, notes: '', link: preset.link || '' };
  const isNew = !rec;
  const body = () => `
    <div class="grid2">${field('Data', inp('date', r.date, 'type="date" required'))}${field('Tipo / nome', inp('title', r.title, 'maxlength="60" required'))}</div>
    <div class="grid2">${field('Distância (km)', inp('km', r.km ?? '', `inputmode="decimal" placeholder="${r.plannedKm ? 'Planejado: ' + num(r.plannedKm) : 'ex.: 5,2'}"`))}${field('Tempo total', inp('time', r.sec ? fmtDuration(r.sec) : '', 'inputmode="numeric" placeholder="mm:ss ou h:mm:ss"'))}</div>
    <p class="calc muted sm" id="pace-out"></p>
    ${field('Observações', area('notes', r.notes, 'maxlength="400" placeholder="Opcional"'))}
    <div id="link-slot">${linkSelect('run', r.date, 'runs', r.id, r.link || '')}</div>`;
  openSheet(isNew ? 'Registrar corrida' : 'Editar corrida', body(), {
    secondary: isNew ? '' : `<button type="button" class="btn ghost danger" id="del-rec">Excluir</button>`,
    onOpen: f => {
      const upd = () => {
        const km = parseNum(f.km.value), s = parseDuration(f.time.value);
        $('#pace-out').textContent = km > 0 && s > 0 ? `Ritmo médio: ${fmtPace(s / km)} /km` : '';
      };
      f.km.addEventListener('input', upd); f.time.addEventListener('input', upd); upd();
      f.date.addEventListener('change', () => { $('#link-slot').innerHTML = linkSelect('run', f.date.value, 'runs', r.id, ''); });
      const d = $('#del-rec'); if (d) d.onclick = () => removeRecord('runs', r.id);
    },
    onSubmit: async (f, fd) => {
      const date = fd.get('date'), link = fd.get('link') || null;
      if (!isValidDate(date)) return 'Informe uma data válida.';
      const km = parseNum(fd.get('km')), sec = parseDuration(fd.get('time'));
      if (Number.isNaN(km) || (km != null && (km <= 0 || km > 400))) return 'Distância inválida.';
      if (Number.isNaN(sec) || (sec != null && sec <= 0)) return 'Tempo inválido. Use mm:ss ou h:mm:ss.';
      if (!link && km == null) return 'Informe a distância (ou vincule a uma corrida planejada).';
      const out = { ...r, date, title: String(fd.get('title') || '').trim() || 'Corrida', km, sec, notes: String(fd.get('notes') || '').trim(), link };
      if (link && !out.plannedKm) { const it = dayView(state, date).items.find(i => linkKey(date, i.id) === link); if (it && it.km) out.plannedKm = it.km; }
      await relink(r, out);
      await saveRecord('runs', out);
      toast(isNew ? 'Corrida registrada' : 'Corrida atualizada');
    },
  });
}

export function openStrengthForm(rec = null, preset = {}) {
  const r = rec || { date: preset.date || today(), name: preset.name || '', groups: preset.groups || [], exercises: '', minutes: null, notes: '', link: preset.link || '' };
  const isNew = !rec;
  openSheet(isNew ? 'Registrar musculação' : 'Editar musculação', `
    <div class="grid2">${field('Data', inp('date', r.date, 'type="date" required'))}${field('Nome do treino', inp('name', r.name, 'maxlength="60" placeholder="ex.: Peito e tríceps" required'))}</div>
    ${field('Grupos musculares', inp('groups', (r.groups || []).join(', '), 'maxlength="160" placeholder="Separe por vírgula: Peito, Tríceps"'))}
    ${field('Exercícios realizados', area('exercises', r.exercises, 'maxlength="800" placeholder="Opcional — ex.: Supino, Crucifixo, Tríceps corda"'))}
    <div class="grid2">${field('Duração (min)', inp('minutes', r.minutes ?? '', 'inputmode="numeric" placeholder="Opcional"'))}<div></div></div>
    ${field('Observações', area('notes', r.notes, 'maxlength="400" placeholder="Opcional"'))}
    <div id="link-slot">${linkSelect('strength', r.date, 'strength', r.id, r.link || '')}</div>`, {
    secondary: isNew ? '' : `<button type="button" class="btn ghost danger" id="del-rec">Excluir</button>`,
    onOpen: f => {
      f.date.addEventListener('change', () => { $('#link-slot').innerHTML = linkSelect('strength', f.date.value, 'strength', r.id, ''); });
      const d = $('#del-rec'); if (d) d.onclick = () => removeRecord('strength', r.id);
    },
    onSubmit: async (f, fd) => {
      const date = fd.get('date'), link = fd.get('link') || null;
      if (!isValidDate(date)) return 'Informe uma data válida.';
      const name = String(fd.get('name') || '').trim();
      if (!name) return 'Informe o nome do treino.';
      const minutes = parseNum(fd.get('minutes'));
      if (Number.isNaN(minutes) || (minutes != null && (minutes <= 0 || minutes > 600))) return 'Duração inválida.';
      const out = { ...r, date, name, groups: splitList(fd.get('groups')), exercises: String(fd.get('exercises') || '').trim(), minutes: minutes != null ? Math.round(minutes) : null, notes: String(fd.get('notes') || '').trim(), link };
      await relink(r, out);
      await saveRecord('strength', out);
      toast(isNew ? 'Treino registrado' : 'Treino atualizado');
    },
  });
}

/* Se o vínculo mudou, desmarca o item planejado anterior. */
async function relink(oldRec, newRec) {
  if (oldRec.id && oldRec.link && oldRec.link !== newRec.link) {
    const [d, item] = oldRec.link.split('|');
    if (state.days[d] && state.days[d].done[item]) await setDone(d, item, false);
  }
}

async function removeRecord(store, id) {
  const rec = state[store].find(x => x.id === id);
  closeSheet(true);
  const ok = await confirmSheet('Excluir registro?', rec && rec.link ? `O registro de ${fmtShort(rec.date)} será excluído e a atividade planejada voltará a ficar pendente.` : 'Este registro será excluído do histórico.', 'Excluir', true);
  if (!ok) return;
  const removed = await deleteRecord(store, id);
  toast('Registro excluído', { undo: () => restoreRecord(store, removed) });
}
