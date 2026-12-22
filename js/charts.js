/* Gráficos em SVG puro (sem dependências). Uma série por gráfico, cor de destaque,
   grade discreta, rótulo seletivo e tooltip ao tocar/passar o mouse. */
import { esc } from './util.js';

const W = 340, H = 150, PL = 30, PR = 6, PT = 14, PB = 22;

function niceMax(v) {
  if (v <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
}
const tickFmt = x => Number.isInteger(x) ? String(x) : x.toFixed(1).replace('.', ',');

/* Colunas verticais. values: números ou null (sem dado). */
export function columns({ values, labels, fmt = x => x, max, target, targetLabel = 'meta', unit = '', labelEvery = 1, color = 'var(--accent)' }) {
  const top = max ?? niceMax(Math.max(...values.map(v => v ?? 0), target ?? 0) * 1.08);
  const iw = W - PL - PR, ih = H - PT - PB, n = values.length, slot = iw / n, bw = Math.min(22, slot * 0.62);
  const y = v => PT + ih - (v / top) * ih;
  const ticks = [0, top / 2, top];
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  s += ticks.map(t => `<line x1="${PL}" x2="${W - PR}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${PL - 6}" y="${y(t) + 3}" text-anchor="end" class="axis">${tickFmt(t)}${unit}</text>`).join('');
  values.forEach((v, i) => {
    const cx = PL + slot * i + slot / 2;
    const tip = `${esc(labels[i])}: ${v == null ? 'sem dados' : esc(fmt(v))}`;
    if (v != null && v > 0) {
      const h = Math.max(2, (v / top) * ih), x = cx - bw / 2, yy = PT + ih - h, r = Math.min(4, bw / 2, h);
      s += `<path d="M${x} ${PT + ih}V${yy + r}Q${x} ${yy} ${x + r} ${yy}H${x + bw - r}Q${x + bw} ${yy} ${x + bw} ${yy + r}V${PT + ih}Z" fill="${color}" class="col${i === n - 1 ? ' last' : ''}"/>`;
    } else if (v == null) {
      s += `<line x1="${cx - 3}" x2="${cx + 3}" y1="${PT + ih - 1}" y2="${PT + ih - 1}" class="nodata"/>`;
    }
    if ((n - 1 - i) % labelEvery === 0) s += `<text x="${cx}" y="${H - 6}" text-anchor="middle" class="axis">${esc(labels[i])}</text>`;
    s += `<rect x="${PL + slot * i}" y="${PT}" width="${slot}" height="${ih}" fill="transparent" class="hit" data-tip="${tip}"/>`;
  });
  if (target != null && target <= top) s += `<line x1="${PL}" x2="${W - PR}" y1="${y(target)}" y2="${y(target)}" class="ref"/><text x="${W - PR}" y="${y(target) - 4}" text-anchor="end" class="axis ref-t">${esc(targetLabel)}</text>`;
  return s + '</svg>';
}

/* Linha com pontos. invert=true para ritmo (menor é melhor: eixo invertido). */
export function line({ values, labels, fmt = x => x, tips = null, invert = false, yFmt = tickFmt, color = 'var(--accent)' }) {
  const n = values.length;
  const lo = Math.min(...values), hi = Math.max(...values), pad = (hi - lo) * 0.15 || Math.max(1, hi * 0.1);
  const a = lo - pad, b = hi + pad;
  const iw = W - PL - PR, ih = H - PT - PB;
  const x = i => PL + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = v => invert ? PT + ((v - a) / (b - a)) * ih : PT + ih - ((v - a) / (b - a)) * ih;
  const pts = values.map((v, i) => [x(i), y(v)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  const ticks = [a + (b - a) * 0.1, (a + b) / 2, b - (b - a) * 0.1];
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  s += ticks.map(t => `<line x1="${PL}" x2="${W - PR}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${PL - 6}" y="${y(t) + 3}" text-anchor="end" class="axis">${esc(yFmt(t))}</text>`).join('');
  s += `<path d="${d}L${pts[n - 1][0]} ${PT + ih}L${pts[0][0]} ${PT + ih}Z" class="area" fill="${color}"/>`;
  s += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const every = Math.ceil(n / 6);
  pts.forEach((p, i) => {
    s += `<circle cx="${p[0]}" cy="${p[1]}" r="${i === n - 1 ? 4.5 : 3.2}" fill="${color}" class="dot"/>`;
    if ((n - 1 - i) % every === 0) s += `<text x="${p[0]}" y="${H - 6}" text-anchor="middle" class="axis">${esc(labels[i])}</text>`;
    const hw = n === 1 ? iw : iw / (n - 1);
    s += `<rect x="${p[0] - hw / 2}" y="${PT}" width="${hw}" height="${ih}" fill="transparent" class="hit" data-tip="${esc(labels[i])}: ${esc(tips ? tips[i] : fmt(values[i]))}"/>`;
  });
  return s + '</svg>';
}

/* Barras horizontais (ranking/composição). rows: [{label, value, text}] */
export function hbars(rows, max, color) {
  const top = max ?? Math.max(...rows.map(r => r.value), 1);
  return `<div class="hbars"${color ? ` style="--bar:${color}"` : ''}>${rows.map(r => `<div class="hb" data-tip="${esc(r.label)}: ${esc(r.text)}"><span class="hb-l">${esc(r.label)}</span><span class="hb-t"><i style="width:${Math.max(r.value > 0 ? 2 : 0, r.value / top * 100)}%"></i></span><span class="hb-v">${esc(r.text)}</span></div>`).join('')}</div>`;
}

/* Grade de consistência (semanas x dias). cells: [{date, level 0..4 | null, tip}] em colunas de 7. */
export function heat(cells, rowLabels) {
  return `<div class="heat"><div class="heat-l">${rowLabels.map(l => `<span>${l}</span>`).join('')}</div><div class="heat-g" style="grid-template-columns:repeat(${Math.ceil(cells.length / 7)},1fr)">${cells.map(c => `<span class="hc ${c.level == null ? 'na' : 'l' + c.level}" data-tip="${esc(c.tip)}"></span>`).join('')}</div></div>`;
}

/* Tooltip global para qualquer elemento com data-tip */
export function installTooltips(root = document) {
  const tip = document.createElement('div');
  tip.className = 'tip';
  document.body.appendChild(tip);
  let cur = null;
  const show = (el, x, y) => {
    if (cur) cur.classList.remove('tip-on');
    cur = el; el.classList.add('tip-on');
    tip.textContent = el.getAttribute('data-tip');
    tip.classList.add('on');
    const r = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + 'px';
    tip.style.top = Math.max(8, y - r.height - 14) + 'px';
  };
  const hide = () => { tip.classList.remove('on'); if (cur) cur.classList.remove('tip-on'); cur = null; };
  root.addEventListener('pointerover', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el && e.pointerType === 'mouse') show(el, e.clientX, e.clientY); });
  root.addEventListener('pointermove', e => { if (cur && e.pointerType === 'mouse') { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) show(el, e.clientX, e.clientY); else hide(); } });
  root.addEventListener('pointerdown', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el && e.pointerType !== 'mouse') show(el, e.clientX, e.clientY); else if (!el) hide(); });
  addEventListener('scroll', hide, { passive: true });
}
