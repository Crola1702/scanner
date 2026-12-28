// Visión por computador en JS puro. Sin DOM: se ejecuta igual en el worker y en Node (tests).
// Una imagen es { data: RGBA, width, height }. Las esquinas van en orden:
// superior izquierda, superior derecha, inferior derecha, inferior izquierda.

const DEG = Math.PI / 180;
const THETAS = 180;
const COS = Float32Array.from({ length: THETAS }, (_, i) => Math.cos(i * DEG));
const SIN = Float32Array.from({ length: THETAS }, (_, i) => Math.sin(i * DEG));

/** Diferencia entre dos orientaciones en grados, módulo 180. */
function angleDiff(a, b) {
  const d = Math.abs(a - b) % 180;
  return d > 90 ? 180 - d : d;
}

function blurChannel({ data, width: w, height: h }, channel) {
  // Gaussiana separable 1-4-6-4-1
  const src = new Float32Array(w * h);
  const tmp = new Float32Array(w * h);
  for (let i = 0; i < src.length; i++) src[i] = data[i * 4 + channel];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const r = y * w;
      const x0 = Math.max(0, x - 2), x1 = Math.max(0, x - 1);
      const x3 = Math.min(w - 1, x + 1), x4 = Math.min(w - 1, x + 2);
      tmp[r + x] = (src[r + x0] + src[r + x4] + 4 * (src[r + x1] + src[r + x3]) + 6 * src[r + x]) / 16;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 2) * w, y1 = Math.max(0, y - 1) * w;
    const y3 = Math.min(h - 1, y + 1) * w, y4 = Math.min(h - 1, y + 2) * w;
    for (let x = 0; x < w; x++) {
      src[y * w + x] = (tmp[y0 + x] + tmp[y4 + x] + 4 * (tmp[y1 + x] + tmp[y3 + x]) + 6 * tmp[y * w + x]) / 16;
    }
  }
  return src;
}

/** Bordes finos. Devuelve la magnitud (0 = no es borde) y la orientación de la normal en grados. */
function findEdges(img) {
  const { width: w, height: h } = img;
  const n = w * h;
  const mag = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n);
  // Se usa el canal con más contraste: una hoja blanca sobre una mesa crema apenas se nota en gris.
  for (let c = 0; c < 3; c++) {
    const p = blurChannel(img, c);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const a = p[i - w - 1], b = p[i - w], d = p[i - w + 1];
        const e = p[i - 1], f = p[i + 1];
        const g = p[i + w - 1], k = p[i + w], l = p[i + w + 1];
        const dx = d + 2 * f + l - a - 2 * e - g;
        const dy = g + 2 * k + l - a - 2 * b - d;
        const m = Math.hypot(dx, dy);
        if (m > mag[i]) { mag[i] = m; gx[i] = dx; gy[i] = dy; }
      }
    }
  }
  const sample = Float32Array.from(mag).sort();
  const threshold = Math.max(14, Math.min(70, sample[Math.floor(n * 0.85)]));
  const strength = new Float32Array(n);
  const angle = new Float32Array(n);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, m = mag[i];
      if (m < threshold) continue;
      const ax = Math.abs(gx[i]), ay = Math.abs(gy[i]);
      let step;
      if (ax > 2.414 * ay) step = 1;
      else if (ay > 2.414 * ax) step = w;
      else step = gx[i] * gy[i] > 0 ? w + 1 : w - 1;
      if (m < mag[i - step] || m <= mag[i + step]) continue;
      strength[i] = m;
      angle[i] = ((Math.atan2(gy[i], gx[i]) / DEG) + 360) % 180;
    }
  }
  return { strength, angle };
}

function findLines({ strength, angle }, w, h, maxLines) {
  const diag = Math.ceil(Math.hypot(w, h));
  const cols = 2 * diag + 1;
  const acc = new Float32Array(THETAS * cols);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!strength[i]) continue;
      const vote = Math.min(1, 0.5 + strength[i] / 200);
      const center = Math.round(angle[i]);
      for (let d = -5; d <= 5; d++) {
        const t = (center + d + 180) % 180;
        acc[t * cols + Math.round(x * COS[t] + y * SIN[t]) + diag] += vote;
      }
    }
  }
  const smooth = new Float32Array(acc.length);
  for (let i = 1; i < acc.length - 1; i++) smooth[i] = acc[i] + 0.5 * (acc[i - 1] + acc[i + 1]);

  const lines = [];
  const minVotes = Math.min(w, h) * 0.12;
  const rhoGap = Math.max(4, Math.round(diag * 0.015));
  while (lines.length < maxLines) {
    let best = 0, at = -1;
    for (let i = 0; i < smooth.length; i++) if (smooth[i] > best) { best = smooth[i]; at = i; }
    if (best < minVotes) break;
    const theta = Math.floor(at / cols), rho = (at % cols) - diag;
    lines.push({ theta, rho, c: COS[theta], s: SIN[theta] });
    for (let d = -6; d <= 6; d++) {
      let t = theta + d, r = rho;
      if (t < 0) { t += 180; r = -rho; } else if (t >= 180) { t -= 180; r = -rho; }
      const from = Math.max(0, r + diag - rhoGap), to = Math.min(cols - 1, r + diag + rhoGap);
      smooth.fill(0, t * cols + from, t * cols + to + 1);
    }
  }
  return lines;
}

function intersect(a, b) {
  const det = a.c * b.s - b.c * a.s;
  if (Math.abs(det) < 1e-6) return null;
  return { x: (a.rho * b.s - b.rho * a.s) / det, y: (a.c * b.rho - b.c * a.rho) / det };
}

export function polygonArea(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Ordena cuatro puntos en sentido horario empezando por la esquina superior izquierda. */
export function orderCorners(pts) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let first = 0;
  for (let i = 1; i < 4; i++) if (sorted[i].x + sorted[i].y < sorted[first].x + sorted[first].y) first = i;
  return [0, 1, 2, 3].map((i) => sorted[(first + i) % 4]);
}

/** Verdadero si los cuatro puntos, en orden horario, forman un cuadrilátero convexo utilizable. */
export function isConvex(pts, minCross = 0) {
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4], c = pts[(i + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= minCross) return false;
  }
  return true;
}

function anglesOk(q) {
  for (let i = 0; i < 4; i++) {
    const p = q[i], a = q[(i + 3) % 4], b = q[(i + 1) % 4];
    const ux = a.x - p.x, uy = a.y - p.y, vx = b.x - p.x, vy = b.y - p.y;
    const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
    if (Math.abs(cos) > 0.72) return false;
  }
  return true;
}

/** Fracción del lado a-b que coincide con bordes reales de la misma orientación. */
function sideSupport(a, b, map, w, h) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const normal = ((Math.atan2(dx, -dy) / DEG) + 360) % 180;
  const steps = Math.max(8, Math.round(len / 3));
  let hits = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const x = Math.round(a.x + dx * t), y = Math.round(a.y + dy * t);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const v = map[y * w + x];
    if (v >= 0 && angleDiff(v, normal) < 14) hits++;
  }
  return hits / steps;
}

/** Reajusta un lado por mínimos cuadrados a los bordes cercanos, con precisión subpíxel. */
function refineSide(a, b, { strength, angle }, w, h) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len, ny = dx / len;
  const normal = ((Math.atan2(ny, nx) / DEG) + 360) % 180;
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i <= len; i++) {
    const t = i / len;
    if (t < 0.03 || t > 0.97) continue;
    for (let o = -3; o <= 3; o++) {
      const x = Math.round(a.x + dx * t + nx * o), y = Math.round(a.y + dy * t + ny * o);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const k = y * w + x;
      if (!strength[k] || angleDiff(angle[k], normal) > 12) continue;
      n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
    }
  }
  const fallback = { c: nx, s: ny, rho: nx * a.x + ny * a.y };
  if (n < 12) return fallback;
  const mx = sx / n, my = sy / n;
  const cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
  const dir = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const c = -Math.sin(dir), s = Math.cos(dir);
  if (Math.abs(c * nx + s * ny) < 0.996) return fallback;
  return { c, s, rho: c * mx + s * my };
}

/**
 * Busca la hoja en una imagen pequeña (lado mayor de 300 a 500 px).
 * Devuelve cuatro esquinas normalizadas de 0 a 1, o null si no hay un candidato fiable.
 */
export function detectDocument(img) {
  const { width: w, height: h } = img;
  const edges = findEdges(img);
  const lines = findLines(edges, w, h, 28);
  if (lines.length < 4) return null;

  const map = new Float32Array(w * h).fill(-1);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!edges.strength[i]) continue;
      for (const j of [i - w, i - 1, i + 1, i + w]) if (map[j] < 0) map[j] = edges.angle[i];
    }
  }
  for (let i = 0; i < map.length; i++) if (edges.strength[i]) map[i] = edges.angle[i];

  // Parejas de lados opuestos y, después, combinaciones de dos parejas transversales.
  const pairs = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (angleDiff(lines[i].theta, lines[j].theta) <= 32) pairs.push([lines[i], lines[j]]);
    }
  }
  const mx = w * 0.04, my = h * 0.04;
  const inside = (p) => p && p.x >= -mx && p.y >= -my && p.x <= w - 1 + mx && p.y <= h - 1 + my;
  let best = null, bestScore = 0;
  for (let i = 0; i < pairs.length; i++) {
    const [a, b] = pairs[i];
    for (let j = i + 1; j < pairs.length; j++) {
      const [c, d] = pairs[j];
      if (angleDiff(a.theta, c.theta) < 45 || angleDiff(b.theta, d.theta) < 45) continue;
      const p1 = intersect(a, c); if (!inside(p1)) continue;
      const p2 = intersect(a, d); if (!inside(p2)) continue;
      const p3 = intersect(b, d); if (!inside(p3)) continue;
      const p4 = intersect(b, c); if (!inside(p4)) continue;
      let q = [p1, p2, p3, p4];
      const signed = polygonArea(q);
      const area = Math.abs(signed) / (w * h);
      if (area < 0.1 || Math.sqrt(area) <= bestScore) continue;
      if (signed < 0) q = [p1, p4, p3, p2];
      if (!isConvex(q) || !anglesOk(q)) continue;
      let min = 1, sum = 0;
      for (let k = 0; k < 4; k++) {
        const s = sideSupport(q[k], q[(k + 1) % 4], map, w, h);
        sum += s;
        if (s < min) min = s;
        if (min < 0.35) break;
      }
      if (min < 0.35 || sum / 4 < 0.6) continue;
      const score = (0.6 * (sum / 4) + 0.4 * min) * Math.sqrt(area);
      if (score > bestScore) { bestScore = score; best = q; }
    }
  }
  if (!best) return null;

  const sides = best.map((p, k) => refineSide(p, best[(k + 1) % 4], edges, w, h));
  const refined = sides.map((s, k) => intersect(sides[(k + 3) % 4], s));
  const moved = refined.some((p, k) => !p || Math.hypot(p.x - best[k].x, p.y - best[k].y) > 10);
  const quad = moved ? best : refined;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  // +0.5: las coordenadas señalan centros de píxel
  return orderCorners(quad.map((p) => ({ x: clamp((p.x + 0.5) / w), y: clamp((p.y + 0.5) / h) })));
}

/**
 * Proporción ancho/alto real de la hoja a partir de su perspectiva (Zhang y He, "Whiteboard
 * scanning"). Supone que el centro óptico es el centro de la foto; si el resultado no es creíble,
 * se queda con la proporción medida sobre la imagen.
 */
export function estimateAspect(px, w, h) {
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const [tl, tr, br, bl] = px;
  const simple = Math.max(dist(tl, tr), dist(bl, br)) / Math.max(1, dist(tl, bl), dist(tr, br));
  const v = (p) => [p.x - w / 2, p.y - h / 2, 1];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const m1 = v(tl), m2 = v(tr), m3 = v(bl), m4 = v(br);
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((c, i) => k2 * c - m1[i]);
  const n3 = m3.map((c, i) => k3 * c - m1[i]);
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  const size = Math.max(w, h);
  if (!(f2 > (0.4 * size) ** 2 && f2 < (4 * size) ** 2)) return simple;
  const ratio = Math.sqrt(
    ((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / ((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2));
  return ratio > simple * 0.65 && ratio < simple * 1.55 ? ratio : simple;
}

/** Coeficientes de la homografía que lleva el cuadrado unidad al cuadrilátero dado. */
export function squareToQuad([p0, p1, p2, p3]) {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, sx = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sy = p0.y - p1.y + p2.y - p3.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return [
    p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x,
    p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y,
    g, h,
  ];
}

/** Recorta el cuadrilátero (esquinas normalizadas) y lo endereza en un rectángulo. */
export function warp(img, corners, maxSide = 2400) {
  const { data, width: w, height: h } = img;
  const px = corners.map((p) => ({ x: p.x * w, y: p.y * h }));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const ratio = estimateAspect(px, w, h);
  let oh = Math.max(dist(px[0], px[3]), dist(px[1], px[2]), Math.max(dist(px[0], px[1]), dist(px[3], px[2])) / ratio);
  let ow = oh * ratio;
  const scale = Math.min(1, maxSide / Math.max(ow, oh));
  ow = Math.max(1, Math.round(ow * scale));
  oh = Math.max(1, Math.round(oh * scale));

  const [a, b, c, d, e, f, g, k] = squareToQuad(px);
  const out = new Uint8ClampedArray(ow * oh * 4);
  let o = 0;
  for (let y = 0; y < oh; y++) {
    const v = (y + 0.5) / oh;
    for (let x = 0; x < ow; x++, o += 4) {
      const u = (x + 0.5) / ow;
      const z = g * u + k * v + 1;
      const fx = Math.max(0, Math.min(w - 1, (a * u + b * v + c) / z - 0.5));
      const fy = Math.max(0, Math.min(h - 1, (d * u + e * v + f) / z - 0.5));
      const x0 = fx | 0, y0 = fy | 0;
      const tx = fx - x0, ty = fy - y0;
      const i = (y0 * w + x0) * 4;
      const r = x0 < w - 1 ? 4 : 0, n = y0 < h - 1 ? w * 4 : 0;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      out[o] = data[i] * w00 + data[i + r] * w10 + data[i + n] * w01 + data[i + n + r] * w11;
      out[o + 1] = data[i + 1] * w00 + data[i + r + 1] * w10 + data[i + n + 1] * w01 + data[i + n + r + 1] * w11;
      out[o + 2] = data[i + 2] * w00 + data[i + r + 2] * w10 + data[i + n + 2] * w01 + data[i + n + r + 2] * w11;
      out[o + 3] = 255;
    }
  }
  return { data: out, width: ow, height: oh };
}

/** Color del papel en una rejilla gruesa: sirve para eliminar sombras y tintes de luz. */
function paperGrid({ data, width: w, height: h }) {
  const cell = Math.max(4, Math.ceil(Math.max(w, h) / 40));
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const step = Math.max(1, Math.floor(cell / 12));
  const hist = new Uint32Array(256);
  const planes = [0, 1, 2].map((c) => {
    const grid = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        hist.fill(0);
        let n = 0;
        for (let y = gy * cell; y < Math.min(h, (gy + 1) * cell); y += step) {
          for (let x = gx * cell; x < Math.min(w, (gx + 1) * cell); x += step) { hist[data[(y * w + x) * 4 + c]]++; n++; }
        }
        let left = n * 0.15, v = 255;
        while (v > 0 && (left -= hist[v]) > 0) v--;
        grid[gy * gw + gx] = v;
      }
    }
    // El mínimo evita que una foto o un bloque de tinta grande se aclare hasta quedar blanco.
    const floor = Float32Array.from(grid).sort()[Math.floor(grid.length * 0.9)] * 0.4;
    let cur = grid;
    const pass = (radius, reduce) => {
      const next = new Float32Array(cur.length);
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const vals = [];
          for (let yy = Math.max(0, y - radius); yy <= Math.min(gh - 1, y + radius); yy++) {
            for (let xx = Math.max(0, x - radius); xx <= Math.min(gw - 1, x + radius); xx++) vals.push(cur[yy * gw + xx]);
          }
          next[y * gw + x] = reduce(vals);
        }
      }
      cur = next;
    };
    pass(2, (v) => v.sort((p, q) => p - q)[Math.floor(v.length * 0.8)]);
    pass(1, (v) => v.reduce((p, q) => p + q, 0) / v.length);
    pass(1, (v) => v.reduce((p, q) => p + q, 0) / v.length);
    return cur.map((v) => Math.max(v, floor, 1));
  });
  return { planes, gw, gh, cell };
}

function flatten(img) {
  const { data, width: w, height: h } = img;
  const { planes, gw, gh, cell } = paperGrid(img);
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(gh - 1, (y + 0.5) / cell - 0.5));
    const y0 = fy | 0, y1 = Math.min(gh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(gw - 1, (x + 0.5) / cell - 0.5));
      const x0 = fx | 0, x1 = Math.min(gw - 1, x0 + 1), tx = fx - x0;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const g = planes[c];
        const top = g[y0 * gw + x0] * (1 - tx) + g[y0 * gw + x1] * tx;
        const bottom = g[y1 * gw + x0] * (1 - tx) + g[y1 * gw + x1] * tx;
        out[i + c] = (data[i + c] * 255) / (top * (1 - ty) + bottom * ty);
      }
      out[i + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/** Curva de niveles: todo lo que pase de `white` queda blanco y lo que baje de `black`, negro. */
const levels = (black, white, gamma) => Uint8ClampedArray.from({ length: 256 }, (_, v) =>
  255 * Math.max(0, Math.min(1, (v - black) / (white - black))) ** gamma);

const luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

export const FILTERS = ['magic', 'gray', 'bw', 'original'];

export function applyFilter(img, filter) {
  if (filter === 'original') return img;
  const out = flatten(img);
  const { data: d, width: w, height: h } = out;

  if (filter === 'magic') {
    const curve = levels(35, 232, 1.15);
    for (let i = 0; i < d.length; i += 4) {
      const y = luma(d, i);
      for (let c = 0; c < 3; c++) d[i + c] = curve[Math.max(0, Math.min(255, Math.round(y + (d[i + c] - y) * 1.35)))];
    }
    return out;
  }
  if (filter === 'gray') {
    const curve = levels(30, 235, 1.1);
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = curve[Math.round(luma(d, i))];
    return out;
  }
  // Blanco y negro: umbral adaptativo por media local, con transición corta para suavizar el trazo.
  const integral = new Float64Array((w + 1) * (h + 1));
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      const v = (gray[y * w + x] = luma(d, (y * w + x) * 4));
      row += v;
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(6, Math.round(Math.max(w, h) / 60));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1]
        - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((y1 - y0) * (x1 - x0));
      // El suelo de 130 mantiene negras las zonas de tinta mayores que la ventana.
      const t = Math.max(130, mean * 0.86);
      const i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = ((gray[y * w + x] - t) / 24 + 0.5) * 255;
    }
  }
  return out;
}
