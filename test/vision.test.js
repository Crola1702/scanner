import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFilter, detectDocument, estimateAspect, orderCorners, warp } from '../js/vision.js';
import { photo, random } from './synthetic.js';

const P = (...v) => v.map(([x, y]) => ({ x, y }));
const worst = (found, real) => Math.max(...found.map((p, i) => Math.hypot(p.x - real[i].x, p.y - real[i].y)));
const mean = (img, x0, y0, x1, y1, c) => {
  let s = 0, n = 0;
  for (let y = Math.floor(y0 * img.height); y < y1 * img.height; y++) {
    for (let x = Math.floor(x0 * img.width); x < x1 * img.width; x++) { s += img.data[(y * img.width + x) * 4 + c]; n++; }
  }
  return s / n;
};

const scenes = {
  'de frente': { corners: P([0.15, 0.1], [0.85, 0.1], [0.85, 0.9], [0.15, 0.9]) },
  'con perspectiva': { corners: P([0.25, 0.15], [0.78, 0.18], [0.92, 0.9], [0.08, 0.85]) },
  'girada': { corners: P([0.35, 0.08], [0.9, 0.3], [0.62, 0.92], [0.08, 0.68]) },
  'sobre mesa clara': { corners: P([0.2, 0.12], [0.8, 0.15], [0.85, 0.88], [0.14, 0.85]), table: [205, 190, 165], noise: 5 },
  'con sombra fuerte': { corners: P([0.2, 0.12], [0.8, 0.15], [0.85, 0.88], [0.14, 0.85]), shadow: 0.65 },
};
for (const [name, scene] of Object.entries(scenes)) {
  test(`detecta la hoja ${name}`, () => {
    const found = detectDocument(photo({ width: 300, height: 400, ...scene }));
    assert.ok(found, 'no se detectó nada');
    assert.ok(worst(found, scene.corners) < 0.012, `error ${worst(found, scene.corners)}`);
  });
}

test('acierta en la mayoría de las posiciones aleatorias', () => {
  const rnd = random(7);
  let ok = 0;
  const total = 40;
  for (let i = 0; i < total; i++) {
    const j = () => (rnd() - 0.5) * 0.16;
    const corners = P([0.2 + j(), 0.17 + j()], [0.8 + j(), 0.17 + j()], [0.8 + j(), 0.83 + j()], [0.2 + j(), 0.83 + j()]);
    const found = detectDocument(photo({ width: 300, height: 400, corners, seed: i }));
    if (found && worst(found, corners) < 0.015) ok++;
  }
  assert.ok(ok >= total * 0.95, `${ok}/${total}`);
});

test('no inventa una hoja donde no la hay', () => {
  const off = P([5, 5], [6, 5], [6, 6], [5, 6]);
  for (let seed = 0; seed < 5; seed++) {
    assert.equal(detectDocument(photo({ width: 300, height: 400, corners: off, seed })), null);
  }
});

test('ordena las esquinas desde la superior izquierda', () => {
  const real = P([0.1, 0.1], [0.9, 0.2], [0.8, 0.9], [0.2, 0.8]);
  assert.deepEqual(orderCorners([real[2], real[0], real[3], real[1]]), real);
});

test('recupera la proporción real de un A4 inclinado', () => {
  // Proyección de un A4 con focal 1000, girado sobre dos ejes
  const f = 1000, w = 1200, h = 1600, ax = 0.6, ay = 0.35;
  const px = P([-105, -148.5], [105, -148.5], [105, 148.5], [-105, 148.5]).map(({ x, y }) => {
    const y1 = y * Math.cos(ax), z1 = y * Math.sin(ax);
    const x2 = x * Math.cos(ay) + z1 * Math.sin(ay), z2 = -x * Math.sin(ay) + z1 * Math.cos(ay) + 400;
    return { x: (f * x2) / z2 + w / 2, y: (f * y1) / z2 + h / 2 };
  });
  assert.ok(Math.abs(estimateAspect(px, w, h) - 210 / 297) < 0.005);
});

test('endereza y limpia: papel blanco pese a la sombra, tinta oscura, sello rojo', () => {
  const corners = scenes['con perspectiva'].corners;
  const flat = warp(photo({ width: 900, height: 1200, corners, shadow: 0.5 }), corners);
  assert.ok(flat.height > flat.width);
  for (const filter of ['magic', 'gray', 'bw']) {
    const out = applyFilter(flat, filter);
    for (const x of [0.02, 0.92]) {
      const v = mean(out, x, 0.3, x + 0.05, 0.6, 1);
      assert.ok(v > 240, `${filter}: papel ${v} en x=${x}`);
    }
    let dark = 0;
    for (let i = 0; i < out.data.length; i += 4) if (out.data[i + 1] < 90) dark++;
    assert.ok(dark / (out.width * out.height) > 0.04, `${filter}: falta tinta`);
  }
  assert.ok(mean(applyFilter(flat, 'bw'), 0.68, 0.82, 0.82, 0.86, 0) < 40, 'el sello queda hueco en blanco y negro');
  const magic = applyFilter(flat, 'magic');
  assert.ok(mean(magic, 0.68, 0.82, 0.82, 0.86, 0) - mean(magic, 0.68, 0.82, 0.82, 0.86, 1) > 90, 'el sello perdió el color');
});

test('warp de la imagen completa conserva el tamaño y el contenido', () => {
  const img = photo({ width: 60, height: 80, corners: P([0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]) });
  const out = warp(img, P([0, 0], [1, 0], [1, 1], [0, 1]));
  assert.equal(out.width, 60);
  assert.equal(out.height, 80);
  let diff = 0;
  for (let i = 0; i < img.data.length; i++) diff = Math.max(diff, Math.abs(img.data[i] - out.data[i]));
  assert.ok(diff <= 1);
});
