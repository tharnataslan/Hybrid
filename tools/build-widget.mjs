/* Gera widget/hybrid-widget.js: as regras do app (util.js + model.js) e o widget em um
   arquivo só, porque o Scriptable não usa módulos ES. Rode após mudar um dos três. */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import '../config.js';
const root = new URL('../', import.meta.url);
const read = p => readFile(new URL(p, root), 'utf8');
export async function build() {
  const flat = s => s.replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = globalThis.FIT_CONFIG;
  return `// Hybrid: checkup diário (widget para o app Scriptable). Arquivo gerado, não edite aqui.
(async () => {
const SUPABASE_URL = ${JSON.stringify(SUPABASE_URL)}, SUPABASE_KEY = ${JSON.stringify(SUPABASE_ANON_KEY)}; // chave pública
${flat(await read('js/util.js'))}
${flat(await read('js/model.js'))}
${await read('widget/widget.src.js')}
})().catch(e => {
  console.error(e);
  if (!config.runsInWidget) return;
  const w = new ListWidget(); w.addText('Hybrid: erro. Abra o Scriptable para ver.'); Script.setWidget(w);
}).then(() => Script.complete());
`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await writeFile(new URL('widget/hybrid-widget.js', root), await build());
