import { cameraView } from './camera.js';
import { cropView } from './crop.js';
import { addPhoto, deleteDoc, deletePage, editPage, getBlob, getDoc, getPage, listDocs, renameDoc, reorderPages } from './db.js';
import { engine } from './engine.js';
import { exportDialog } from './export.js';
import { FILTER_NAMES, preferredFilter, rememberFilter } from './settings.js';
import { askText, back, button, confirmDelete, fail, go, h, icon, iconButton, pickImages, toast } from './ui.js';

const root = document.getElementById('app');
const pagesLabel = (n) => (n === 1 ? '1 página' : `${n} páginas`);
const dateLabel = (t) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });

/** Crea URLs de imagen y las libera juntas. */
function urlPool() {
  const urls = [];
  return {
    add(blob) { const u = URL.createObjectURL(blob); urls.push(u); return u; },
    clear() { urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); },
  };
}

async function importImages(docId = null) {
  const files = await pickImages();
  let target = docId, done = 0;
  for (const file of files) {
    toast(`Procesando ${done + 1} de ${files.length}…`, { sticky: true });
    try {
      target = (await addPhoto(target, file, preferredFilter())).docId;
      done++;
    } catch (error) { console.error(error); }
  }
  if (!files.length) return;
  const errors = files.length - done;
  toast(errors ? `No se han podido abrir ${errors} de ${files.length} imágenes` : `${pagesLabel(done)} añadidas`.replace('1 página añadidas', '1 página añadida'));
  if (!docId && target) go(`/doc/${target}`);
}

/* ---------- Inicio ---------- */
let installPrompt = null;

async function homeView() {
  const urls = urlPool();
  const list = h('ul', { className: 'docs' });
  const search = h('input', { type: 'search', placeholder: 'Buscar documentos', 'aria-label': 'Buscar documentos', oninput: () => paint() });
  const empty = h('div', { className: 'empty' });
  const install = button('Instalar', async () => { installPrompt?.prompt(); installPrompt = null; install.hidden = true; }, 'small');
  let docs = [];

  function paint() {
    urls.clear();
    const plain = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const found = docs.filter((d) => plain(d.name).includes(plain(search.value.trim())));
    search.hidden = !docs.length;
    list.replaceChildren(...found.map((d) => h('li', {},
      h('a', { href: `#/doc/${d.id}`, onclick: (e) => { e.preventDefault(); go(`/doc/${d.id}`); } },
        h('span', { className: 'sheet' }, d.thumb && h('img', { src: urls.add(d.thumb), alt: '', loading: 'lazy' })),
        h('span', { className: 'doc-text' }, h('strong', {}, d.name), h('span', { className: 'muted' }, `${pagesLabel(d.pageIds.length)}, ${dateLabel(d.updated)}`))))));
    empty.hidden = found.length > 0;
    empty.replaceChildren(...(docs.length ? [h('p', {}, 'Ningún documento coincide con la búsqueda.')] : [
      h('h2', {}, 'Escanea tu primer documento'),
      h('p', {}, 'Apunta con la cámara: la app encuentra la hoja, la endereza y limpia las sombras.'),
      h('p', { className: 'muted' }, 'Todo se procesa y se guarda en este dispositivo.'),
    ]));
  }
  async function load() { docs = await listDocs(); paint(); }
  const showInstall = () => { install.hidden = !installPrompt; };
  await load();
  showInstall();
  window.addEventListener('docs-changed', load);
  window.addEventListener('install-ready', showInstall);

  return {
    title: 'Escáner',
    el: h('main', { className: 'home' },
      h('header', { className: 'home-top' }, h('h1', {}, 'Escáner'), install),
      search, list, empty,
      h('div', { className: 'actions' },
        button('Importar', () => importImages().catch(fail), '', 'image'),
        button('Escanear', () => go('/camera'), 'primary', 'camera'))),
    destroy() {
      window.removeEventListener('docs-changed', load);
      window.removeEventListener('install-ready', showInstall);
      urls.clear();
    },
  };
}

/* ---------- Documento ---------- */
async function docView(id) {
  const urls = urlPool();
  let doc = await getDoc(id);
  if (!doc) return null;
  const name = h('span', {});
  const grid = h('ol', { className: 'pages' });

  function paint() {
    urls.clear();
    name.textContent = doc.name;
    grid.replaceChildren(...doc.pages.map((p, i) => h('li', {},
      h('button', { type: 'button', className: 'page-open', 'aria-label': `Abrir página ${i + 1}`, onclick: () => go(`/page/${p.id}`) },
        h('span', { className: 'sheet' }, h('img', { src: urls.add(p.thumb), alt: '' })),
        !p.detected && h('span', { className: 'review' }, 'Revisar recorte')),
      h('div', { className: 'page-foot' },
        iconButton('prev', `Mover la página ${i + 1} hacia delante`, () => reorderPages(id, p.id, -1).catch(fail), { disabled: i === 0 }),
        h('span', {}, String(i + 1)),
        iconButton('next', `Mover la página ${i + 1} hacia atrás`, () => reorderPages(id, p.id, 1).catch(fail), { disabled: i === doc.pages.length - 1 })))));
  }
  async function load() {
    const fresh = await getDoc(id);
    if (fresh) { doc = fresh; paint(); }
  }
  paint();
  window.addEventListener('docs-changed', load);

  async function rename() {
    const value = await askText('Nombre del documento', doc.name);
    if (value) await renameDoc(id, value).catch(fail);
  }
  async function remove() {
    if (!await confirmDelete('Eliminar documento', `Se borrará "${doc.name}" con ${pagesLabel(doc.pages.length)}. No se puede deshacer.`)) return;
    try { await deleteDoc(id); back('/'); } catch (error) { fail(error); }
  }
  return {
    title: doc.name,
    el: h('main', { className: 'doc' },
      h('header', { className: 'bar' }, iconButton('back', 'Volver', () => back('/')),
        h('h1', {}, h('button', { type: 'button', className: 'rename', title: 'Cambiar nombre', onclick: rename }, name, icon('edit'))),
        iconButton('trash', 'Eliminar documento', remove)),
      grid,
      h('div', { className: 'actions' },
        button('Importar', () => importImages(id).catch(fail), '', 'image'),
        button('Añadir', () => go(`/camera/${id}`), '', 'camera'),
        button('Exportar', () => exportDialog(doc.name, doc.pages), 'primary', 'share'))),
    destroy() { window.removeEventListener('docs-changed', load); urls.clear(); },
  };
}

/* ---------- Página ---------- */
async function pageView(id) {
  let page = await getPage(id);
  const doc = page && await getDoc(page.docId);
  if (!doc) return null;
  const urls = urlPool(), previewUrls = urlPool();
  const index = doc.pageIds.indexOf(id);
  const img = h('img', { alt: `Página ${index + 1}` });
  const stage = h('div', { className: 'page-stage' }, img);
  let alive = true, jobs = 0;

  function show(blob) { urls.clear(); img.src = urls.add(blob); }
  show(await getBlob(id, 'result'));

  const chips = Object.entries(FILTER_NAMES).map(([key, label]) => h('button', {
    type: 'button', className: 'filter', onclick: () => { rememberFilter(key); edit(() => ({ filter: key })); },
  }, h('span', { className: 'sheet' }), h('span', {}, label)));
  const mark = () => chips.forEach((c, i) => c.setAttribute('aria-pressed', Object.keys(FILTER_NAMES)[i] === page.filter));
  mark();

  async function previews() {
    const original = await getBlob(id, 'original');
    const made = await engine('previews', { key: id, original, corners: page.corners, rotation: page.rotation });
    if (!alive) return;
    previewUrls.clear();
    Object.keys(FILTER_NAMES).forEach((key, i) => chips[i].firstChild.replaceChildren(h('img', { src: previewUrls.add(made[key]), alt: '' })));
  }

  async function edit(change) {
    jobs++;
    stage.classList.add('working');
    try {
      const saved = await editPage(id, change);
      if (!alive) return;
      const turned = saved.page.rotation !== page.rotation;
      page = saved.page;
      if (jobs === 1) { show(saved.result); mark(); }
      if (turned) previews().catch(console.error);
    } catch (error) { fail(error); }
    finally { if (--jobs === 0) stage.classList.remove('working'); }
  }

  async function applyToAll() {
    const others = doc.pageIds.filter((p) => p !== id);
    const { filter } = page;
    let done = 0;
    all.disabled = true;
    for (const other of others) {
      toast(`Aplicando filtro, ${++done} de ${others.length}…`, { sticky: true });
      try { await editPage(other, () => ({ filter })); } catch (error) { fail(error); all.disabled = false; return; }
    }
    all.disabled = false;
    toast(`"${FILTER_NAMES[filter]}" aplicado a todas las páginas`);
  }

  async function remove() {
    if (!await confirmDelete('Eliminar página', `Se borrará la página ${index + 1}. No se puede deshacer.`)) return;
    try {
      if (await deletePage(page)) back(`/doc/${doc.id}`);
      else go('/', { replace: true });
    } catch (error) { fail(error); }
  }

  const all = button('Aplicar a todas', applyToAll, 'small');
  all.hidden = doc.pageIds.length < 2;
  const goTo = (offset) => go(`/page/${doc.pageIds[index + offset]}`, { replace: true });
  previews().catch(console.error);

  return {
    title: `Página ${index + 1}`,
    el: h('main', { className: 'editor' },
      h('header', { className: 'bar' }, iconButton('back', 'Volver', () => back(`/doc/${doc.id}`)),
        h('div', { className: 'pager' },
          iconButton('prev', 'Página anterior', () => goTo(-1), { disabled: index === 0 }),
          h('h1', {}, `${index + 1} de ${doc.pageIds.length}`),
          iconButton('next', 'Página siguiente', () => goTo(1), { disabled: index === doc.pageIds.length - 1 })),
        all),
      stage,
      h('div', { className: 'filters', role: 'group', 'aria-label': 'Filtro' }, chips),
      h('div', { className: 'toolbar' },
        button('Recortar', () => go(`/crop/${id}`), 'tool', 'crop'),
        button('Girar', () => edit((p) => ({ rotation: (p.rotation + 90) % 360 })), 'tool', 'rotate'),
        button('Eliminar', remove, 'tool', 'trash'))),
    destroy() { alive = false; urls.clear(); previewUrls.clear(); },
  };
}

/* ---------- Rutas ---------- */
const routes = { '': homeView, camera: cameraView, doc: docView, page: pageView, crop: cropView };
let current = null, navigation = 0;

async function render() {
  const turn = ++navigation;
  const [name = '', param] = location.hash.replace(/^#\/?/, '').split('/');
  try {
    const view = Object.hasOwn(routes, name) ? await routes[name](param) : null;
    if (turn !== navigation) { view?.destroy(); return; }
    if (!view) { go('/', { replace: true }); return; }
    current?.destroy();
    current = view;
    document.title = view.title;
    document.documentElement.classList.toggle('dark-stage', name === 'camera');
    root.replaceChildren(view.el);
    window.scrollTo(0, 0);
  } catch (error) { fail(error); }
}
window.addEventListener('popstate', render);
window.addEventListener('navigate', render);
render();

/* ---------- Instalación y modo sin conexión ---------- */
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  window.dispatchEvent(new Event('install-ready'));
});

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = () => reg.waiting && navigator.serviceWorker.controller
      && toast('Hay una versión nueva', { action: 'Actualizar', sticky: true, onaction: () => reg.waiting?.postMessage('activate') });
    offer();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer));
  }).catch((error) => console.warn('Sin modo offline:', error));
}
