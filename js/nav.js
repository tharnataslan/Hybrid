/* Roteamento simples por hash + registro de ações (delegação de eventos). */
export const nav = { route: 'dash', render: () => {} };
const handlers = {};
export const on = map => Object.assign(handlers, map);
export function go(route) {
  if (location.hash !== '#' + route) location.hash = route; else nav.render(true);
}
export function bindActions(root) {
  const run = (e, type) => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    const [ev, name] = (el.dataset.act.includes(':') ? el.dataset.act.split(':') : ['click', el.dataset.act]);
    if (ev !== type) return;
    const fn = handlers[name];
    if (!fn) return;
    if (type === 'click') e.preventDefault();
    fn(el, e);
  };
  root.addEventListener('click', e => run(e, 'click'));
  root.addEventListener('change', e => run(e, 'change'));
  root.addEventListener('input', e => run(e, 'input'));
}
