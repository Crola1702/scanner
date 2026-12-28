import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdf } from '../js/pdf.js';

const page = (width, height) => ({ width, height, jpeg: new Uint8Array([0xff, 0xd8, 0x80, 0xff, 0xd9]) });
const text = async (blob) => Buffer.from(await blob.arrayBuffer()).toString('latin1');

test('la tabla xref apunta a cada objeto', async () => {
  const pdf = await text(buildPdf([page(100, 200), page(300, 200)], { title: 'Año' }));
  const start = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.ok(pdf.startsWith('xref\n0 10\n', start));
  const rows = pdf.slice(start).match(/\d{10} 00000 n/g);
  assert.equal(rows.length, 9);
  rows.forEach((row, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj`, parseInt(row, 10))));
  assert.match(pdf, /\/Title <FEFF004100F1006F>/);
});

test('A4 gira la página cuando la imagen es apaisada', async () => {
  const pdf = await text(buildPdf([page(100, 200), page(300, 200)], { size: 'a4' }));
  assert.match(pdf, /MediaBox \[0 0 595.28 841.89\]/);
  assert.match(pdf, /MediaBox \[0 0 841.89 595.28\]/);
});
