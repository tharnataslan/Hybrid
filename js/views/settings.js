/* Ajustes — armazenamento, backup, importação do app anterior e sincronização opcional. */
import { state, exportData, importData, importLegacy, findLegacyLocal, wipe } from '../store.js';
import { storageMode } from '../db.js';
import { sync, signIn, signOut, syncNow, fetchLegacyCloud } from '../sync.js';
import { esc, today, fmtFull } from '../util.js';
import { icon, card, pageHead, toast, confirmSheet, field, inp } from '../ui.js';
import { on } from '../nav.js';

const MODE = { idb: 'IndexedDB (banco de dados do navegador)', local: 'localStorage (modo de compatibilidade)', memory: 'Memória temporária — os dados NÃO serão mantidos' };

export function render() {
  const legacy = findLegacyLocal();
  const nDays = Object.keys(state.days).length;
  const cloud = !sync.available ? '<p class="muted sm">Sincronização não configurada (config.js sem credenciais do Supabase).</p>'
    : sync.user ? `<p class="sm"><b>${esc(sync.user.email)}</b></p>
      <p class="muted sm">${sync.busy ? 'Sincronizando…' : sync.error ? '' : sync.last ? 'Última sincronização: ' + sync.last.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Aguardando sincronização'}${sync.pending ? ` · ${sync.pending} alteração(ões) pendente(s)` : ''}</p>
      ${sync.error ? `<p class="form-err">${esc(sync.error)}</p>` : ''}
      <div class="row g8 wrap"><button class="btn soft" data-act="syncnow">${icon('refresh', 15)} Sincronizar agora</button><button class="btn soft" data-act="legacycloud">${icon('download', 15)} Importar do app anterior</button><button class="btn ghost" data-act="signout">Desconectar</button></div>`
    : `<p class="muted sm">Opcional. Os dados continuam salvos neste aparelho; com a sincronização eles também são copiados para a sua conta Supabase e podem ser usados em outro aparelho.</p>
      <form id="cloud-form" class="cloud-form" novalidate>${field('E-mail', inp('email', '', 'type="email" autocomplete="username" required'))}${field('Senha', inp('password', '', 'type="password" autocomplete="current-password" minlength="8" required'))}
      <p class="form-err" id="cloud-err">${esc(sync.error)}</p>
      <div class="row g8 wrap"><button class="btn primary" data-act="signin">Entrar e sincronizar</button><button class="btn ghost" data-act="signup">Criar conta</button></div></form>`;
  return pageHead('Ajustes', 'Dados, backup e sincronização')
    + `<div class="cols"><div class="col">`
    + card('Armazenamento', `
      <div class="kv"><span>Onde os dados ficam</span><b>${MODE[storageMode()]}</b></div>
      <div class="kv"><span>Em uso desde</span><b>${state.meta.startDate ? esc(fmtFull(state.meta.startDate)) : '–'}</b></div>
      <div class="kv"><span>Dias com registro</span><b>${nDays}</b></div>
      <div class="kv"><span>Corridas · Musculação</span><b>${state.runs.length} · ${state.strength.length}</b></div>
      <p class="muted sm">Os dados ficam salvos neste aparelho e permanecem após fechar o app, atualizar a página ou mudar de semana. ${sync.user ? 'A sincronização na nuvem está ativa.' : 'Sem a sincronização, eles <b>não</b> são compartilhados entre aparelhos — faça backups periódicos.'}</p>
      ${storageMode() === 'memory' ? '<p class="form-err">Seu navegador bloqueou o armazenamento (modo privado?). Abra o app em uma aba normal.</p>' : ''}`)
    + card('Backup', `<p class="muted sm">Exporte um arquivo com todo o planejamento e histórico. Importar mescla os registros pelo identificador (não duplica).</p>
      <div class="row g8 wrap"><button class="btn soft" data-act="export">${icon('download', 15)} Exportar backup</button><label class="btn soft">${icon('upload', 15)} Importar backup<input type="file" accept="application/json,.json" data-act="change:import" hidden></label></div>`)
    + (legacy ? card('Dados do app anterior', `<p class="muted sm">Encontramos ${legacy.runs.length} corrida(s) e ${legacy.log.length} treino(s) do Fitness Tracker neste aparelho.</p><button class="btn soft" data-act="legacy">${icon('download', 15)} Importar para o histórico</button>`) : '')
    + `</div><div class="col">`
    + card('Sincronização na nuvem', cloud)
    + card('Apagar dados', `<p class="muted sm">Remove o planejamento e todo o histórico deste aparelho. Esta ação não pode ser desfeita.</p><button class="btn ghost danger" data-act="wipe">${icon('trash', 15)} Apagar tudo</button>`)
    + `</div></div>`;
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const cloudErr = m => { const e = document.getElementById('cloud-err'); if (e) e.textContent = m; };
async function auth(create) {
  const f = document.getElementById('cloud-form');
  const email = f.email.value.trim(), pass = f.password.value;
  if (!/^\S+@\S+\.\S+$/.test(email)) return cloudErr('Informe um e-mail válido.');
  if (pass.length < 8) return cloudErr('A senha precisa ter ao menos 8 caracteres.');
  cloudErr('Aguarde…');
  try {
    const r = await signIn(email, pass, create);
    if (r === 'confirm') return cloudErr('Conta criada. Confirme o e-mail pelo link enviado e depois entre.');
    toast('Sincronização ativada');
  } catch (e) { cloudErr(e.message); }
}

on({
  export: () => { download(`performance-backup-${today()}.json`, JSON.stringify(exportData(), null, 1)); toast('Backup exportado'); },
  import: async el => {
    const file = el.files && el.files[0];
    if (!file) return;
    try { await importData(JSON.parse(await file.text())); toast('Backup importado'); }
    catch (e) { toast(e instanceof SyntaxError ? 'Arquivo inválido' : e.message, { kind: 'err' }); }
    el.value = '';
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
    if (!await confirmSheet('Apagar todos os dados?', 'Planejamento e histórico deste aparelho serão removidos permanentemente. Recomendamos exportar um backup antes.', 'Apagar tudo', true)) return;
    await wipe(); toast('Dados apagados'); location.hash = 'dash';
  },
});
