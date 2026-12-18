// 沖煮曲線圖：實際重量（實線）對照配方的目標重量（虛線階梯），滑過去看每個時間點。
// 純 SVG，不用外部函式庫。
import { formatTime } from './brew-logic.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

// 配方目標：第 i 段開始後，目標是累計到第 i 段的克數
export function targetSteps(recipe) {
  const pts = [];
  let t = 0, cum = 0;
  recipe.steps.forEach((s) => { cum += s.grams; pts.push([t, cum]); t += s.wait; });
  return pts;
}

function niceStep(max, ticks) {
  const raw = max / ticks;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw);
}

export function brewChart(box, curve, recipe) {
  box.replaceChildren();
  if (!curve || curve.length < 2) {
    box.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: '這筆沒有重量曲線' }));
    return;
  }
  const W = 340, H = 200, L = 36, R = 10, T = 10, B = 24;
  const targets = recipe ? targetSteps(recipe) : [];
  const tMax = Math.max(curve[curve.length - 1][0], targets.length ? targets[targets.length - 1][0] + 10 : 0);
  const gMax = Math.max(...curve.map((p) => p[1]), ...targets.map((p) => p[1])) * 1.08 || 1;
  const x = (t) => L + (t / tMax) * (W - L - R);
  const y = (g) => T + (1 - g / gMax) * (H - T - B);

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': '重量隨時間變化，實線為實際重量，虛線為配方目標' });

  // 格線與刻度（淡）
  const gStep = niceStep(gMax, 4);
  for (let g = 0; g <= gMax; g += gStep) {
    svg.append(svgEl('line', { x1: L, x2: W - R, y1: y(g), y2: y(g), class: 'grid' }));
    const lab = svgEl('text', { x: L - 6, y: y(g) + 4, class: 'tick', 'text-anchor': 'end' });
    lab.textContent = g;
    svg.append(lab);
  }
  const tStep = niceStep(tMax, 5) < 15 ? 15 : niceStep(tMax, 5) <= 30 ? 30 : 60;
  for (let t = 0; t <= tMax; t += tStep) {
    const lab = svgEl('text', { x: x(t), y: H - 6, class: 'tick', 'text-anchor': 'middle' });
    lab.textContent = formatTime(t);
    svg.append(lab);
  }

  // 目標階梯
  if (targets.length) {
    let d = '';
    targets.forEach(([t, g], i) => {
      const next = i + 1 < targets.length ? targets[i + 1][0] : tMax;
      d += `${i ? 'L' : 'M'}${x(t)},${y(g)} L${x(next)},${y(g)} `;
    });
    svg.append(svgEl('path', { d, class: 'target' }));
  }
  // 實際重量
  svg.append(svgEl('path', { d: curve.map(([t, g], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(g).toFixed(1)}`).join(' '), class: 'actual' }));

  // 滑過去：十字線＋提示
  const cross = svgEl('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' });
  const dot = svgEl('circle', { r: 4, class: 'dot', visibility: 'hidden' });
  svg.append(cross, dot);
  const tip = Object.assign(document.createElement('div'), { className: 'chart-tip', hidden: true });

  const targetAt = (t) => { let g = null; for (const [s, v] of targets) if (s <= t) g = v; return g; };
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const t = ((ev.clientX - r.left) / r.width * W - L) / (W - L - R) * tMax;
    let best = curve[0];
    for (const p of curve) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
    cross.setAttribute('x1', x(best[0])); cross.setAttribute('x2', x(best[0]));
    dot.setAttribute('cx', x(best[0])); dot.setAttribute('cy', y(best[1]));
    cross.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
    const tg = targetAt(best[0]);
    tip.textContent = `${formatTime(best[0])}　${best[1].toFixed(1)} g${tg !== null ? `（目標 ${tg} g）` : ''}`;
    tip.hidden = false;
    const px = (x(best[0]) / W) * r.width;
    tip.style.left = `${Math.min(Math.max(px, 70), r.width - 70)}px`;
  };
  const leave = () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  // 透明的大範圍感應區，比線條好點
  const hit = svgEl('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'transparent' });
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', leave);
  svg.append(hit);

  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  legend.innerHTML = '<span><i class="sw actual"></i>實際重量</span>' + (targets.length ? '<span><i class="sw target"></i>配方目標</span>' : '');
  const wrap = document.createElement('div');
  wrap.className = 'chart-wrap';
  wrap.append(svg, tip);
  box.append(legend, wrap);
}
