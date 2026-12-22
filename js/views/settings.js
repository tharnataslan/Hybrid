/* Ajustes — armazenamento, backup, importação do app anterior e sincronização opcional. */
import { state, exportData, importData, checkBackup, isConfigured, importLegacy, findLegacyLocal, wipe } from '../store.js';
import { storageMode } from '../db.js';
import { sync, signIn, signOut, syncNow, fetchLegacyCloud, syncEnabled, pendingAfterSync, eraseData } from '../sync.js';
import { esc, today, fmtFull } from '../util.js';
import { icon, card, pageHead, toast, confirmSheet, openSheet, closeSheet, field, inp, $ } from '../ui.js';
import { on } from '../nav.js';

const MODE = { idb: 'Neste aparelho', local: 'Neste aparelho (modo de compatibilidade)', memory: 'Temporário — os dados NÃO serão mantidos' };

export function render() {
  const legacy = findLegacyLocal();
  const nDays = Object.keys(state.days).length;
  const cloud = !sync.available ? '<p class="muted sm">Sincronização não configurada.</p>'
    : sync.user ? `<p class="sm"><b>${esc(sync.user.email)}</b></p>
      <p class="muted sm">${sync.busy ? 'Sincronizando…' : sync.error ? '' : sync.last ? 'Última sincronização: ' + sync.last.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Aguardando sincronização'}${sync.pending ? ` · ${sync.pending} alteração(ões) pendente(s)` : ''}</p>
      ${sync.error ? `<p class="form-err">${esc(sync.error)}</p>` : ''}
      <div class="row g8 wrap"><button class="btn soft" data-act="syncnow">${icon('refresh', 15)} Sincronizar agora</button><button class="btn soft" data-act="legacycloud">${icon('download', 15)} Importar do app anterior</button><button class="btn ghost" data-act="signout">Desconectar</button></div>`
    : `<p class="muted sm">Opcional. Os dados continuam neste aparelho e também são copiados para a sua conta, para uso em outros aparelhos.</p>
      <form id="cloud-form" class="cloud-form" novalidate>${field('E-mail', inp('email', '', 'type="email" autocomplete="username" required'))}${field('Senha', inp('password', '', 'type="password" autocomplete="current-password" minlength="8" required'))}
      <p class="form-err" id="cloud-err">${esc(sync.error)}</p>
      <div class="row g8 wrap"><button class="btn primary" data-act="signin">Entrar e sincronizar</button><button class="btn ghost" data-act="signup">Criar conta</button></div></form>`;
  return pageHead('Ajustes')
    + `<div class="cols"><div class="col">`
    + card('Armazenamento', `
      <div class="kv"><span>Onde os dados ficam</span><b>${MODE[storageMode()]}</b></div>
      <div class="kv"><span>Em uso desde</span><b>${state.meta.startDate ? esc(fmtFull(state.meta.startDate)) : '–'}</b></div>
      <div class="kv"><span>Dias com registro</span><b>${nDays}</b></div>
      <div class="kv"><span>Corridas · Musculação</span><b>${state.runs.length} · ${state.strength.length}</b></div>
      <p class="muted sm">Os dados ficam salvos neste aparelho. ${sync.user ? 'Sincronização na nuvem ativa.' : 'Sem sincronização, eles <b>não</b> passam para outros aparelhos — faça backups periódicos.'}</p>
      ${storageMode() === 'memory' ? '<p class="form-err">Seu navegador bloqueou o armazenamento (modo privado?). Abra o app em uma aba normal.</p>' : ''}`)
    + card('Backup', `<p class="muted sm">Exporte todo o planejamento e histórico em um arquivo. Importar um backup não duplica registros.</p>
      <div class="row g8 wrap"><button class="btn soft" data-act="export">${icon('download', 15)} Exportar backup</button><label class="btn soft">${icon('upload', 15)} Importar backup<input type="file" accept="application/json,.json" data-act="change:import" hidden></label></div>`)
    + (legacy ? card('Dados do app anterior', `<p class="muted sm">Encontramos ${legacy.runs.length} corrida(s) e ${legacy.log.length} treino(s) do Fitness Tracker neste aparelho.</p><button class="btn soft" data-act="legacy">${icon('download', 15)} Importar para o histórico</button>`) : '')
    + `</div><div class="col">`
    + card('Sincronização na nuvem', cloud)
    + card('Apagar dados', `<p class="muted sm">Remove o planejamento e todo o histórico.${syncEnabled() ? ' Você escolhe se apaga também a nuvem.' : ' Esta ação não pode ser desfeita.'}</p><button class="btn ghost danger" data-act="wipe">${icon('trash', 15)} Apagar tudo</button>`)
    + `</div></div>`;
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function backupDate(data) {
  const d = new Date(data.exportedAt);
  return data.exportedAt && !Number.isNaN(d.getTime()) ? `Feito em <b>${d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</b>.` : 'A data deste backup é desconhecida.';
}
/* Com a sincronização ligada, a pessoa escolhe entre só este aparelho e também a nuvem. */
function wipeSynced() {
  openSheet('Apagar todos os dados?', `<p class="muted"><b>Só deste aparelho:</b> desconecta a conta. Os dados que estão na nuvem voltam quando você entrar de novo.</p>
    <p class="muted"><b>Aparelho e nuvem:</b> apaga também o que está na nuvem e nos outros aparelhos conectados. Não pode ser desfeito.</p>
    <div class="ob-choice"><button type="button" class="btn soft block" id="wipe-local">Só deste aparelho</button>${sync.user ? '<button type="button" class="btn ghost danger block" id="wipe-cloud">Aparelho e nuvem</button>' : '<p class="muted sm">A conta não está conectada agora, então a nuvem não pode ser apagada.</p>'}<button type="button" class="btn ghost block" data-close>Cancelar</button></div>`, {
    onOpen: f => {
      const lock = on => f.querySelectorAll('button').forEach(b => { b.disabled = on; });
      const run = async fn => { lock(true); try { await fn(); } catch (e) { toast('Não foi possível apagar: ' + (e.message || e), { kind: 'err' }); } finally { lock(false); } };
      $('#wipe-local').onclick = () => run(async () => {
        const n = await pendingAfterSync();
        if (n && !await confirmSheet('Há dados fora da nuvem', `${n === 1 ? '1 alteração ainda não chegou' : n + ' alterações ainda não chegaram'} à nuvem e ${n === 1 ? 'será perdida' : 'serão perdidas'}.`, 'Apagar mesmo assim', true)) return;
        await eraseData(wipe); wiped('Dados apagados deste aparelho');
      });
      const c = $('#wipe-cloud');
      if (c) c.onclick = () => run(async () => {
        if (!await confirmSheet('Apagar também a nuvem?', 'Planejamento e histórico serão removidos deste aparelho, da nuvem e dos outros aparelhos conectados. Não pode ser desfeito.', 'Apagar tudo', true)) return;
        await eraseData(wipe, { cloud: true }); wiped('Dados apagados do aparelho e da nuvem');
      });
    },
  });
}
const wiped = msg => { closeSheet(); toast(msg); location.hash = 'dash'; };
const cloudErr = m => { const e = document.getElementById('cloud-err'); if (e) e.textContent = m; };
async function auth(create) {
  const f = document.getElementById('cloud-form');
  const email = f.email.value.trim(), pass = f.password.value;
  if (!/^\S+@\S+\.\S+$/.test(email)) return cloudErr('Informe um e-mail válido.');
  if (pass.length < 8) return cloudErr('A senha precisa ter ao menos 8 caracteres.');
  cloudErr('Aguarde…');
  const fresh = !isConfigured();
  try {
    const r = await signIn(email, pass, create);
    if (r === 'confirm') return cloudErr('Conta criada. Confirme o e-mail pelo link enviado e depois entre.');
    toast('Sincronização ativada');
    if (fresh && isConfigured()) location.hash = 'dash';
  } catch (e) { cloudErr(e.message); }
}

on({
  export: () => { download(`performance-backup-${today()}.json`, JSON.stringify(exportData(), null, 1)); toast('Backup exportado'); },
  import: async el => {
    const file = el.files && el.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      el.value = '';
      checkBackup(data);
      const fresh = !isConfigured();
      if (!fresh && !await confirmSheet('Importar este backup?', `${backupDate(data)} O que estiver nele substitui a versão atual, <b>mesmo que a atual seja mais nova</b>. O que só existe neste aparelho continua.`, 'Importar e substituir', true)) return;
      await importData(data);
      toast('Backup importado');
      if (fresh) location.hash = 'dash';
    } catch (e) { el.value = ''; toast(e instanceof SyntaxError ? 'Arquivo inválido' : e.message, { kind: 'err' }); }
  },
  legacy: async () => { const r = await importLegacy(findLegacyLocal()); toast(`Importados: ${r.runs} corrida(s) e ${r.strength} treino(s)`); },
  legacycloud: async () => {
    try { const r = await importLegacy(await fetchLegacyCloud()); toast(`Importados: ${r.runs} corrida(s) e ${r.strength} treino(s)`); }
    catch (e) { toast('Não foi possível importar: ' + e.message, { kind: 'err' }); }
  },
  signin: () => auth(false),
  signup: () => auth(true),
  signout: async () => { if (await confirmSheet('Desconectar da nuvem?', 'Os dados continuam neste aparelho. Alterações futuras não serão enviadas até você entrar novamente.', 'Desconectar')) { await signOut(); toast('Desconectado'); } },
  syncnow: () => syncNow(),
  wipe: async () => {
    if (syncEnabled()) return wipeSynced();
    if (!await confirmSheet('Apagar todos os dados?', 'Planejamento e histórico deste aparelho serão removidos permanentemente. Recomendamos exportar um backup antes.', 'Apagar tudo', true)) return;
    await eraseData(wipe); wiped('Dados apagados');
  },
});
