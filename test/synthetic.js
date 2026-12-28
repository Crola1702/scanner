// Genera "fotos" de una hoja con texto, perspectiva, sombra y ruido, con esquinas conocidas.
import { squareToQuad } from '../js/vision.js';

export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hoja: márgenes, renglones de "palabras" y un sello rojo. u,v de 0 a 1. */
function ink(u, v) {
  if (u > 0.65 && u < 0.85 && v > 0.8 && v < 0.88) return [200, 40, 40];
  if (u < 0.1 || u > 0.9 || v < 0.08 || v > 0.78) return null;
  const row = v * 32;
  if (row % 1 > 0.4) return null;
  const word = Math.sin(Math.floor(u * 38) * 12.9 + Math.floor(row) * 78.2) * 43758.5;
  return word - Math.floor(word) > 0.25 && (u * 114) % 1 < 0.6 ? [35, 35, 45] : null;
}

export function photo({ width, height, corners, table = [96, 70, 50], paper = [236, 232, 222], noise = 8, shadow = 0.35, seed = 1 }) {
  const rnd = random(seed);
  const [a, b, c, d, e, f, g, h] = squareToQuad(corners);
  // Inversa de la homografía 3x3
  const A = e - f * h, B = c * h - b, C = b * f - c * e;
  const D = f * g - d, E = a - c * g, F = c * d - a * f;
  const G = d * h - e * g, H = b * g - a * h, I = a * e - b * d;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const X = (x + 0.5) / width, Y = (y + 0.5) / height;
      const z = G * X + H * Y + I;
      const u = (A * X + B * Y + C) / z, v = (D * X + E * Y + F) / z;
      const on = u >= 0 && u <= 1 && v >= 0 && v <= 1;
      const grain = on ? 0 : 7 * Math.sin(y * 0.35 + Math.sin(x * 0.02) * 3);
      const color = on ? ink(u, v) ?? paper : table;
      const light = 1 - shadow * X;
      const i = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) data[i + k] = (color[k] + grain) * light + (rnd() - 0.5) * 2 * noise;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}
