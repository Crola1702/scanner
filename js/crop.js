import { editPage, getBlob, getPage } from './db.js';
import { engine } from './engine.js';
import { back, button, fail, h, iconButton, s, toast } from './ui.js';
import { isConvex } from './vision.js';

const FULL = () => [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
const CORNER_NAMES = ['superior izquierda', 'superior derecha', 'inferior derecha', 'inferior izquierda'];
const LOUPE = 120, ZOOM = 2.5;

export async function cropView(pageId) {
  const page = await getPage(pageId);
  if (!page) return null;
  const original = await getBlob(pageId, 'original');
  const url = URL.createObjectURL(original);
  const img = h('img', { src: url, alt: 'Foto original', draggable: false });
  await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight;
  let corners = page.corners.map((p) => ({ ...p }));

  const outside = s('path', { class: 'crop-outside', 'fill-rule': 'evenodd' });
  const shape = s('polygon', { class: 'crop-shape' });
  const sides = [0, 1, 2, 3].map(() => s('g', { class: 'crop-side' }, s('circle', { class: 'touch' }), s('rect', { class: 'dot' })));
  const handles = CORNER_NAMES.map((name) => s('g', { class: 'crop-corner', tabindex: 0, role: 'button', 'aria-label': `Esquina ${name}. Usa las flechas para moverla` },
    s('circle', { class: 'touch' }), s('circle', { class: 'dot' })));
  const svg = s('svg', { class: 'overlay', viewBox: `0 0 ${W} ${H}` }, outside, shape, ...sides, ...handles);
  const loupe = h('div', { className: 'loupe', hidden: true });
  loupe.style.backgroundImage = `url("${url}")`;
  const stage = h('div', { className: 'crop-stage' }, h('div', { className: 'crop-inner' }, img, svg), loupe);

  function draw() {
    const px = corners.map((p) => [p.x * W, p.y * H]);
    const k = 1 / (svg.getScreenCTM()?.a || 1); // unidades de imagen por píxel de pantalla
    shape.setAttribute('points', px.map((p) => p.join()).join(' '));
    outside.setAttribute('d', `M0 0H${W}V${H}H0ZM${px.map((p) => p.join(' ')).join('L')}Z`);
    handles.forEach((g, i) => {
      g.setAttribute('transform', `translate(${px[i]}) scale(${k})`);
      g.children[0].setAttribute('r', 26);
      g.children[1].setAttribute('r', 10);
    });
    sides.forEach((g, i) => {
      const a = px[i], b = px[(i + 1) % 4];
      const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
      g.setAttribute('transform', `translate(${(a[0] + b[0]) / 2},${(a[1] + b[1]) / 2}) rotate(${angle}) scale(${k})`);
      g.children[0].setAttribute('r', 20);
      for (const [name, v] of Object.entries({ x: -13, y: -4, width: 26, height: 8, rx: 4 })) g.children[1].setAttribute(name, v);
    });
  }

  function showLoupe({ x, y }) {
    const box = svg.getBoundingClientRect(), frame = stage.getBoundingClientRect();
    const scale = svg.getScreenCTM().a * ZOOM;
    loupe.hidden = false;
    loupe.style.backgroundSize = `${W * scale}px ${H * scale}px`;
    loupe.style.backgroundPosition = `${LOUPE / 2 - x * W * scale}px ${LOUPE / 2 - y * H * scale}px`;
    // La lupa se coloca en el lado contrario al dedo.
    const fingerLeft = box.left + x * box.width < frame.left + frame.width / 2;
    loupe.classList.toggle('right', fingerLeft);
  }

  /** Mueve las esquinas indicadas sin salir de la foto ni cruzar los lados. */
  function move(indexes, start, dx, dy) {
    for (const i of indexes) {
      dx = Math.max(-start[i].x, Math.min(1 - start[i].x, dx));
      dy = Math.max(-start[i].y, Math.min(1 - start[i].y, dy));
    }
    const next = corners.map((p, i) => (indexes.includes(i) ? { x: start[i].x + dx, y: start[i].y + dy } : p));
    if (!isConvex(next, 0.004)) return;
    corners = next;
    draw();
  }

  function draggable(node, indexes) {
    let from = null, start = null;
    const point = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    node.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      node.focus?.({ preventScroll: true });
      node.setPointerCapture(e.pointerId);
      from = point(e);
      start = corners;
      if (indexes.length === 1) showLoupe(corners[indexes[0]]);
    });
    node.addEventListener('pointermove', (e) => {
      if (!from) return;
      const to = point(e);
      move(indexes, start, (to.x - from.x) / W, (to.y - from.y) / H);
      if (indexes.length === 1) showLoupe(corners[indexes[0]]);
    });
    for (const type of ['pointerup', 'pointercancel']) {
      node.addEventListener(type, () => { from = null; loupe.hidden = true; });
    }
  }
  handles.forEach((g, i) => {
    draggable(g, [i]);
    g.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.02 : 0.003;
      move([i], corners, d[0] * step, d[1] * step);
    });
  });
  sides.forEach((g, i) => draggable(g, [i, (i + 1) % 4]));

  async function detect() {
    try {
      const found = await engine('detect', { original });
      if (!found) { toast('No se distingue el borde. Ajusta las esquinas a mano.'); return; }
      corners = found;
      draw();
    } catch (error) { fail(error); }
  }

  const apply = button('Aplicar', async () => {
    apply.disabled = true;
    try {
      await editPage(pageId, () => ({ corners, detected: true }));
      if (el.isConnected) back(`/page/${pageId}`);
    } catch (error) { apply.disabled = false; fail(error); }
  }, 'primary');

  const observer = new ResizeObserver(draw);
  observer.observe(stage);

  const el = h('main', { className: 'editor' },
    h('header', { className: 'bar' },
      iconButton('close', 'Cancelar', () => back(`/page/${pageId}`)), h('h1', {}, 'Recortar'), apply),
    stage,
    h('div', { className: 'toolbar' },
      button('Detectar bordes', detect, 'tool', 'detect'),
      button('Foto completa', () => { corners = FULL(); draw(); }, 'tool', 'full')));

  return { title: 'Recortar', el, destroy() { observer.disconnect(); URL.revokeObjectURL(url); } };
}
