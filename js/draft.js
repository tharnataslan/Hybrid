/* Treino em andamento: cada toque fica guardado neste aparelho (localStorage) até a sessão
   ser salva, para sobreviver a fechar a tela, recarregar o app ou uma falha ao gravar.
   Não entra no histórico, no backup nem na sincronização. */
const KEY = 'hybrid_treinos_em_andamento';

function read() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }
function write(all) {
  try {
    if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all)); else localStorage.removeItem(KEY);
    return true;
  } catch { return false; }
}

export const draftKey = r => r.link || r.id;
export const getDraft = key => read()[key] || null;
export const listDrafts = () => Object.values(read()).sort((a, b) => b.at - a.at);
export const putDraft = r => write({ ...read(), [draftKey(r)]: { r, at: Date.now() } });
export function dropDraft(key) { const all = read(); delete all[key]; write(all); }
export const clearDrafts = () => write({});
