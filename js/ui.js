/* Componentes de interface compartilhados: ícones, cartões, folha inferior (sheet),
   toast com desfazer e confirmação. */
import { esc, WD_SHORT, WEEK_ORDER, timeMask } from './util.js';

const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  plan: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4M8 13h3M8 16h6',
  run: 'M13 4.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0M7 21l3-5 3 2v4M10 16l1-6 4 3 3 1M11 10l-3 1-2 3',
  dumb: 'M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11',
  meal: 'M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M5 3v6M17 21V3c-2.2 1-3.5 4-3.5 7.5 0 1.8 1 3 3.5 3',
  water: 'M12 3.5s6 6.3 6 10.5a6 6 0 0 1-12 0c0-4.2 6-10.5 6-10.5z',
  habit: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  clock: 'M12 7v5l3 2M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  cloud: 'M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8z',
  close: 'M6 6l12 12M18 6 6 18',
  calendar: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14', upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5',
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6',
  file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
};
export const icon = (n, s = 20, w = 1.8) => `<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n]}"/></svg>`;
export const KIND_ICON = { strength: 'dumb', run: 'run', meal: 'meal', habit: 'habit', water: 'water' };

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const pageHead = (title, sub = '', actions = '') => `<header class="ph"><div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>${actions ? `<div class="ph-a">${actions}</div>` : ''}</header>`;
export const card = (title, body, { action = '', cls = '', sub = '' } = {}) => `<section class="card ${cls}">${title ? `<div class="card-h"><div><h2>${title}</h2>${sub ? `<p class="muted sm">${sub}</p>` : ''}</div>${action}</div>` : ''}${body}</section>`;
export const empty = (title, text, ic = 'chart', action = '') => `<div class="empty"><div class="empty-i">${icon(ic, 22)}</div><b>${title}</b><p>${text}</p>${action}</div>`;
export const stat = (label, value, unit = '', hint = '') => `<div class="stat"><span class="stat-l">${label}</span><span class="stat-v">${value}${unit ? `<small>${unit}</small>` : ''}</span>${hint ? `<span class="stat-h">${hint}</span>` : ''}</div>`;
export const bar = (p, cls = '') => `<div class="pbar ${cls}"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div>`;

/* Anel de progresso */
export function ring(p, size = 112, stroke = 10, cls = '') {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(1, p)));
  return `<svg class="ring ${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-t" stroke-width="${stroke}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-v" stroke-width="${stroke}" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}

/* Seletor de dias da semana (chips) */
export const dayChips = (name, days) => `<div class="chips" role="group">${WEEK_ORDER.map(d => `<label class="chip"><input type="checkbox" name="${name}" value="${d}" ${days.includes(d) ? 'checked' : ''}><span>${WD_SHORT[d]}</span></label>`).join('')}</div>`;
export const daysLabel = days => days.length === 7 ? 'Todos os dias' : !days.length ? 'Nenhum dia' : WEEK_ORDER.filter(d => days.includes(d)).map(d => WD_SHORT[d]).join(' · ');

/* ---------- Sheet (formulários em folha inferior) ----------
   screen: editor em tela cheia (voltar, título, rodapé fixo Cancelar/Salvar), usado nas áreas
   de planejamento. Em telas largas vira um painel centralizado. */
let sheetClose = null;
export function openSheet(title, html, { onSubmit, onOpen, submitLabel = 'Salvar', secondary = '', wide = false, screen = false, isDirty, cancelLabel = 'Cancelar' } = {}) {
  closeSheet(true);
  closeMenu();
  const tt = $('#toast'); if (tt) tt.classList.remove('on');
  const root = $('#sheet');
  const head = screen
    ? `<div class="sheet-h scr-h"><button type="button" class="icon-btn back" data-close aria-label="Voltar">${icon('left', 22, 2.2)}</button><h3 class="scr-t">${title}</h3><span class="scr-a">${secondary}</span></div>`
    : `<div class="sheet-grab"></div><div class="sheet-h"><h3>${title}</h3><button type="button" class="icon-btn" data-close aria-label="Fechar">${icon('close', 18)}</button></div>`;
  const foot = !onSubmit ? '' : screen
    ? `<div class="sheet-f scr-f"><button type="button" class="btn soft" data-close data-cancel>${cancelLabel}</button><button class="btn primary" type="submit">${submitLabel}</button></div>`
    : `<div class="sheet-f">${secondary}<button class="btn primary" type="submit">${submitLabel}</button></div>`;
  root.innerHTML = `<div class="sheet-bg" data-close></div><form class="sheet${wide ? ' wide' : ''}${screen ? ' screen' : ''}" novalidate>${head}<div class="sheet-b">${html}<p class="form-err" role="alert"></p></div>${foot}</form>`;
  root.classList.add('on');
  document.body.classList.add('lock');
  const form = $('form', root);
  const setErr = m => { const el = $('.form-err', root); if (el) { el.textContent = m; if (m && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } };
  let busy = false;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    setErr('');
    try {
      const r = await onSubmit(form, new FormData(form));
      if (typeof r === 'string') { setErr(r); return; }
      if (r !== false) closeSheet();
    } catch (x) { setErr(x.message || String(x)); }
    finally { busy = false; }
  });
  // Só o fechamento pelo usuário consulta o rascunho; salvar não dispara a confirmação.
  $$('[data-close]', root).forEach(b => b.addEventListener('click', () => {
    if (isDirty && busy) return;
    if (form._back) { form._back(); return; }
    if (isDirty && isDirty(form) && !window.confirm('Descartar alterações não salvas?')) return;
    closeSheet();
  }));
  sheetClose = () => {};
  if (onOpen) onOpen(form);
  return form;
}
/* Atualiza título e rótulo principal de um editor em tela cheia (subtelas). */
export function setScreen(form, { title, submitLabel, action }) {
  if (title != null) { const t = $('.scr-t', form); if (t) t.textContent = title; }
  if (submitLabel != null) { const b = $('.scr-f button[type=submit]', form); if (b) b.textContent = submitLabel; }
  if (action != null) { const a = $('.scr-a', form); if (a) a.style.visibility = action ? '' : 'hidden'; }
  const e = $('.form-err', form); if (e) e.textContent = '';
  const b = $('.sheet-b', form); if (b) b.scrollTop = 0;
}
/* Cabeçalho grande dos editores: título e trilha curta. */
export const edHead = (title, crumb = '') => `<div class="ed-head"><h1>${esc(title)}</h1>${crumb ? `<p class="ed-crumb">${crumb}</p>` : ''}</div>`;
export const kebab = (attrs, label = 'Mais opções') => `<button type="button" class="kebab" ${attrs} aria-label="${label}"><svg width="4" height="18" viewBox="0 0 4 18" aria-hidden="true"><circle cx="2" cy="2" r="2"/><circle cx="2" cy="9" r="2"/><circle cx="2" cy="16" r="2"/></svg></button>`;

/* Menu de ações curto, ancorado ao botão ⋮. items: [{ label, fn, danger, on }] */
export function openMenu(anchor, items) {
  closeMenu();
  const wrap = document.createElement('div');
  wrap.className = 'menu-wrap';
  wrap.innerHTML = `<div class="menu-bg"></div><div class="menu" role="menu">${items.map((it, i) => `<button type="button" role="menuitem" data-mi="${i}" class="${it.danger ? 'danger' : ''}${it.on ? ' on' : ''}">${esc(it.label)}${it.on ? icon('check', 16, 2.2) : ''}</button>`).join('')}</div>`;
  document.body.appendChild(wrap);
  const m = $('.menu', wrap), r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  $('.menu-bg', wrap).addEventListener('click', closeMenu);
  $$('[data-mi]', wrap).forEach(b => b.addEventListener('click', () => { closeMenu(); items[+b.dataset.mi].fn(); }));
}
export function closeMenu() { $$('.menu-wrap').forEach(x => x.remove()); }

export function closeSheet(instant) {
  closeMenu();
  const root = $('#sheet');
  if (!root || !root.classList.contains('on')) return;
  root.classList.remove('on');
  document.body.classList.remove('lock');
  if (instant) root.innerHTML = ''; else setTimeout(() => { if (!root.classList.contains('on')) root.innerHTML = ''; }, 250);
  sheetClose = null;
}
export const sheetOpen = () => !!sheetClose;

/* Campos de formulário */
export const field = (label, input, hint = '') => `<label class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
export const inp = (name, value = '', attrs = '') => `<input name="${name}" value="${esc(value ?? '')}" ${attrs}>`;
export const area = (name, value = '', attrs = '') => `<textarea name="${name}" rows="3" ${attrs}>${esc(value ?? '')}</textarea>`;

/* Campos de tempo (data-mask = máximo de dígitos: 6 para h:mm:ss, 4 para mm:ss).
   Na captura, para que os outros ouvintes já leiam o valor formatado. */
export const TIME_MASK = 'inputmode="numeric" autocomplete="off" data-mask="6"', PACE_MASK = 'inputmode="numeric" autocomplete="off" data-mask="4"';
export function installTimeMask(root) {
  root.addEventListener('input', e => {
    const x = e.target;
    if (!x.dataset || !x.dataset.mask) return;
    const right = x.value.slice(x.selectionStart).replace(/\D/g, '').length; // dígitos à direita do cursor
    const v = timeMask(x.value, +x.dataset.mask);
    if (v === x.value) return;
    x.value = v;
    let pos = v.length;
    for (let n = 0; n < right && pos > 0;) if (v[--pos] !== ':') n++;
    if (e.inputType === 'deleteContentBackward' && v[pos - 1] === ':') pos--;
    x.setSelectionRange(pos, pos);
  }, true);
  // Só minutos: ao sair do campo, "45" aparece como "45:00", para ninguém confundir com segundos.
  root.addEventListener('change', e => { const x = e.target; if (x.dataset && x.dataset.mask && /^\d{1,2}$/.test(x.value)) x.value += ':00'; }, true);
}

/* ---------- Toast ---------- */
let toastT = 0;
export function toast(msg, { undo, action, kind = '' } = {}) {
  const t = $('#toast');
  t.className = 'toast on ' + kind;
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button" class="toast-b" data-t="a">${esc(action.label)}</button>` : ''}${undo ? '<button type="button" class="toast-b" data-t="u">Desfazer</button>' : ''}`;
  const b = (k, fn) => { const el = $(`[data-t="${k}"]`, t); if (el) el.onclick = () => { t.classList.remove('on'); fn(); }; };
  if (undo) b('u', undo);
  if (action) b('a', action.fn);
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), undo || action ? 5000 : 2600);
}

export function confirmSheet(title, text, okLabel = 'Confirmar', danger = false) {
  return new Promise(res => {
    let answered = false;
    openSheet(title, `<p class="muted">${text}</p>`, {
      submitLabel: okLabel,
      onSubmit: () => { answered = true; res(true); },
      secondary: `<button type="button" class="btn ghost" data-close>Cancelar</button>`,
    });
    const f = $('#sheet form');
    if (danger) $('button[type=submit]', f).classList.add('danger');
    $$('[data-close]', $('#sheet')).forEach(b => b.addEventListener('click', () => { if (!answered) res(false); }));
  });
}
