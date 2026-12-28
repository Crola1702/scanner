// Generador de PDF mínimo: una imagen JPEG por página, sin recomprimir.

const SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

const utf16 = (text) => {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
};

function layout(page, size) {
  if (size === 'auto') {
    // La página adopta la forma de la hoja, con el lado menor del ancho de un A4.
    const k = SIZES.a4[0] / Math.min(page.width, page.height);
    const w = page.width * k, h = page.height * k;
    return { pw: w, ph: h, w, h, x: 0, y: 0 };
  }
  let [pw, ph] = SIZES[size];
  if (page.width > page.height) [pw, ph] = [ph, pw];
  const k = Math.min(pw / page.width, ph / page.height);
  const w = page.width * k, h = page.height * k;
  return { pw, ph, w, h, x: (pw - w) / 2, y: (ph - h) / 2 };
}

/**
 * @param {{jpeg: Uint8Array, width: number, height: number}[]} pages
 * @param {{title?: string, size?: 'auto'|'a4'|'letter'}} options
 * @returns {Blob}
 */
export function buildPdf(pages, { title = '', size = 'auto' } = {}) {
  const encoder = new TextEncoder();
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (chunk) => {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id, ...chunks) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    chunks.forEach(push);
    push('\nendobj\n');
  };
  const n = (v) => Number(v.toFixed(2));

  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  object(3, `<< /Title ${utf16(title)} >>`);
  pages.forEach((page, i) => {
    const id = 4 + i * 3;
    const box = layout(page, size);
    const content = `q ${n(box.w)} 0 0 ${n(box.h)} ${n(box.x)} ${n(box.y)} cm /Im Do Q`;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(box.pw)} ${n(box.ph)}] `
      + `/Resources << /XObject << /Im ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    object(id + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      page.jpeg, '\nendstream');
  });
  const xref = length;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let id = 1; id < offsets.length; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
