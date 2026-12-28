import { getBlob } from './db.js';
import { buildPdf } from './pdf.js';
import { button, dialog, fail, h } from './ui.js';

const fileName = (name) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() || 'Escaneo';

const formatSize = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB`
  : `${(bytes / 1e6).toLocaleString('es', { maximumFractionDigits: 1 })} MB`);

function download(file) {
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function makeFiles(name, pages, { format, size }) {
  const blobs = await Promise.all(pages.map((p) => getBlob(p.id, 'result')));
  const base = fileName(name);
  if (format === 'jpg') {
    return blobs.map((b, i) => new File([b], pages.length > 1 ? `${base} ${i + 1}.jpg` : `${base}.jpg`, { type: 'image/jpeg' }));
  }
  const images = await Promise.all(blobs.map(async (b, i) => ({
    jpeg: new Uint8Array(await b.arrayBuffer()), width: pages[i].width, height: pages[i].height,
  })));
  return [new File([buildPdf(images, { title: name, size })], `${base}.pdf`, { type: 'application/pdf' })];
}

function choice(legend, name, options, value, onchange) {
  return h('fieldset', { className: 'choice' }, h('legend', {}, legend),
    Object.entries(options).map(([key, label]) => h('label', {},
      h('input', { type: 'radio', name, value: key, checked: key === value, onchange: () => onchange(key) }), h('span', {}, label))));
}

export function exportDialog(name, pages) {
  const options = { format: 'pdf', size: localStorage.getItem('pdf-size') ?? 'auto' };
  let files = null, version = 0;
  return dialog('Exportar', (close) => {
    const info = h('p', { className: 'muted', role: 'status' });
    const share = button('Compartir', async () => {
      try {
        await navigator.share({ files });
        close();
      } catch (error) { if (error.name !== 'AbortError') fail(error); }
    }, 'primary', 'share');
    const save = button('Descargar', () => { files.forEach(download); close(); }, '', 'download');
    const sizes = choice('Tamaño de página', 'size', { auto: 'Ajustado', a4: 'A4', letter: 'Carta' }, options.size, (v) => {
      options.size = v;
      localStorage.setItem('pdf-size', v);
      prepare();
    });
    // Los archivos se preparan antes de pulsar: compartir exige una pulsación reciente.
    async function prepare() {
      const current = ++version;
      share.disabled = save.disabled = true;
      sizes.hidden = options.format !== 'pdf';
      info.textContent = 'Preparando…';
      try {
        const ready = await makeFiles(name, pages, options);
        if (current !== version) return;
        files = ready;
        const count = pages.length === 1 ? '1 página' : `${pages.length} páginas`;
        info.textContent = `${count}, ${formatSize(files.reduce((t, f) => t + f.size, 0))}`;
        share.hidden = !navigator.canShare?.({ files });
        save.classList.toggle('primary', share.hidden);
        share.disabled = save.disabled = false;
      } catch (error) { info.textContent = 'No se ha podido preparar el archivo'; fail(error); }
    }
    prepare();
    return [
      choice('Formato', 'format', { pdf: 'PDF', jpg: 'Imágenes JPG' }, 'pdf', (v) => { options.format = v; prepare(); }),
      sizes, info,
      h('div', { className: 'dialog-actions' }, save, share),
    ];
  });
}
