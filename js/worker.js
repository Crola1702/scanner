// Trabajo pesado fuera del hilo principal: decodificar, detectar, enderezar, filtrar y codificar.
import { FILTERS, applyFilter, detectDocument, warp } from './vision.js';

const ORIGINAL_SIDE = 3000;
const RESULT_SIDE = 2400;
const DETECT_SIDE = 400;
const FULL = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

function draw(source, maxSide) {
  const k = Math.min(1, maxSide / Math.max(source.width, source.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(source.width * k)), Math.max(1, Math.round(source.height * k)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff'; // los PNG transparentes quedarían negros en JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const pixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
const jpeg = (canvas, quality) => canvas.convertToBlob({ type: 'image/jpeg', quality });

function toCanvas(img, rotation = 0) {
  const flat = new OffscreenCanvas(img.width, img.height);
  flat.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  if (!rotation) return flat;
  const swap = rotation % 180 !== 0;
  const out = new OffscreenCanvas(swap ? img.height : img.width, swap ? img.width : img.height);
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(flat, -img.width / 2, -img.height / 2);
  return out;
}

/** Mete el recorte un 0,5 % hacia dentro para no arrastrar el borde de la mesa. */
function inset(corners) {
  if (corners.every((p, i) => p.x === FULL[i].x && p.y === FULL[i].y)) return corners;
  const cx = corners.reduce((t, p) => t + p.x, 0) / 4, cy = corners.reduce((t, p) => t + p.y, 0) / 4;
  return corners.map((p) => ({ x: p.x + (cx - p.x) * 0.01, y: p.y + (cy - p.y) * 0.01 }));
}

// La última hoja enderezada se guarda para que cambiar de filtro o girar sea rápido.
let cache = { key: null, img: null };
async function flatPage({ key, original, corners }) {
  const id = `${key}:${JSON.stringify(corners)}`;
  if (cache.key !== id) {
    const bitmap = await createImageBitmap(original);
    const source = pixels(draw(bitmap, ORIGINAL_SIDE));
    bitmap.close();
    cache = { key: id, img: warp(source, inset(corners), RESULT_SIDE) };
  }
  return cache.img;
}

const tasks = {
  live: ({ image }) => detectDocument(image),

  /** Normaliza una foto: orientación aplicada, sin metadatos (GPS incluido) y tamaño acotado. */
  async ingest({ blob }) {
    const bitmap = await createImageBitmap(blob);
    const canvas = draw(bitmap, ORIGINAL_SIDE);
    bitmap.close();
    const found = detectDocument(pixels(draw(canvas, DETECT_SIDE)));
    return { original: await jpeg(canvas, 0.9), corners: found ?? FULL, detected: Boolean(found) };
  },

  async detect({ original }) {
    const bitmap = await createImageBitmap(original);
    const found = detectDocument(pixels(draw(bitmap, DETECT_SIDE)));
    bitmap.close();
    return found;
  },

  async render(page) {
    const canvas = toCanvas(applyFilter(await flatPage(page), page.filter), page.rotation);
    return {
      result: await jpeg(canvas, 0.85),
      thumb: await jpeg(draw(canvas, 420), 0.8),
      width: canvas.width,
      height: canvas.height,
    };
  },

  async previews(page) {
    const small = pixels(draw(toCanvas(await flatPage(page), page.rotation), 260));
    const out = {};
    for (const filter of FILTERS) {
      out[filter] = await jpeg(toCanvas(applyFilter(small, filter)), 0.8);
    }
    return out;
  },
};

self.onmessage = async ({ data: { id, task, args } }) => {
  try {
    self.postMessage({ id, value: await tasks[task](args) });
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
};
