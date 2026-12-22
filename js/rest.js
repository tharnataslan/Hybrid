/* Descanso entre séries: contador discreto na sessão de musculação.
   Guarda a hora de término, não os segundos, para continuar certo depois de bloquear a tela
   ou recarregar o app. Fica só neste aparelho e nunca entra no registro do treino. */
import { fmtDuration } from './util.js';
import { icon, $ } from './ui.js';

const KEY = 'hybrid_descanso', DEFAULT = 90, STEP = 15, MIN = 15, MAX = 600;
const LINGER = 60; // segundos em que o aviso de término continua visível
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const write = x => { try { localStorage.setItem(KEY, JSON.stringify(x)); } catch { /* sem espaço: só não persiste */ } };
const duration = () => { const n = Number(read().dur); return n >= MIN && n <= MAX ? n : DEFAULT; };

/* Coloca o contador acima do rodapé da sessão. session: chave do treino em andamento. */
export function mountRest(form, session) {
  const el = document.createElement('div');
  el.className = 'rest';
  el.hidden = true;
  el.innerHTML = `<span class="rest-l">Descanso</span><b role="timer"></b>
    <button type="button" data-rest="-${STEP}" aria-label="Menos ${STEP} segundos">−${STEP}</button>
    <button type="button" data-rest="${STEP}" aria-label="Mais ${STEP} segundos">+${STEP}</button>
    <button type="button" data-rest="x" aria-label="Encerrar descanso">${icon('close', 16)}</button>`;
  $('.sheet-f', form).before(el);
  const label = $('.rest-l', el), time = $('b', el);
  let tick = 0, end = 0;
  const hide = () => { clearInterval(tick); tick = 0; end = 0; el.hidden = true; };
  const draw = () => {
    if (!el.isConnected) return clearInterval(tick);
    const left = Math.ceil((end - Date.now()) / 1000);
    if (left <= -LINGER) return stop();
    const over = left <= 0;
    if (over && !el.classList.contains('over') && navigator.vibrate) navigator.vibrate(200);
    el.classList.toggle('over', over);
    label.textContent = over ? 'Descanso concluído' : 'Descanso';
    time.textContent = over ? '' : fmtDuration(left);
  };
  const run = at => { end = at; el.hidden = false; el.classList.remove('over'); clearInterval(tick); tick = setInterval(draw, 250); draw(); };
  const start = () => { const at = Date.now() + duration() * 1000; write({ dur: duration(), end: at, session }); run(at); };
  const stop = () => { write({ dur: duration() }); hide(); };
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-rest]');
    if (!b) return;
    if (b.dataset.rest === 'x') return stop();
    // O ajuste vale para o descanso atual e para os próximos.
    const old = duration(), dur = Math.min(MAX, Math.max(MIN, old + Number(b.dataset.rest)));
    const at = Math.max(end, Date.now()) + (dur - old) * 1000;
    write({ dur, end: at, session });
    run(at);
  });
  const saved = read();
  if (saved.session === session && saved.end > Date.now()) run(saved.end);
  return { start, stop };
}
