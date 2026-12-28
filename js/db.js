// Todo vive en IndexedDB, en el dispositivo.
//   docs:  { id, name, created, updated, pageIds }
//   pages: { id, docId, corners, detected, rotation, filter, width, height, thumb }
//   blobs: `${pageId}:original` y `${pageId}:result`, aparte para que los listados sean ligeros
import { engine } from './engine.js';

const STORES = ['docs', 'pages', 'blobs'];
let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('scanner', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('docs', { keyPath: 'id' });
      req.result.createObjectStore('pages', { keyPath: 'id' });
      req.result.createObjectStore('blobs');
    };
    req.onsuccess = () => {
      req.result.onclose = () => { opening = null; };
      resolve(req.result);
    };
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}

const wait = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

/** Ejecuta `work` en una transacción y resuelve cuando está confirmada en disco. */
async function transact(mode, work) {
  const tx = (await open()).transaction(STORES, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new Error('Operación cancelada'));
  });
  done.catch(() => {});
  const stores = Object.fromEntries(STORES.map((name) => [name, tx.objectStore(name)]));
  let value;
  try {
    value = await work(stores);
  } catch (error) {
    try { tx.abort(); } catch { /* ya estaba terminada */ }
    throw error;
  }
  await done;
  return value;
}

const changed = () => window.dispatchEvent(new Event('docs-changed'));

async function touch(docs, id, edit) {
  const doc = await wait(docs.get(id));
  if (!doc) throw new Error('El documento ya no existe');
  edit?.(doc);
  doc.updated = Date.now();
  docs.put(doc);
  return doc;
}

export const listDocs = () => transact('readonly', async ({ docs, pages }) => {
  const all = (await wait(docs.getAll())).sort((a, b) => b.updated - a.updated);
  const covers = await Promise.all(all.map((d) => (d.pageIds[0] ? wait(pages.get(d.pageIds[0])) : null)));
  return all.map((d, i) => ({ ...d, thumb: covers[i]?.thumb }));
});

export const getDoc = (id) => transact('readonly', async ({ docs, pages }) => {
  const doc = await wait(docs.get(id));
  if (!doc) return null;
  return { ...doc, pages: await Promise.all(doc.pageIds.map((pid) => wait(pages.get(pid)))) };
});

export const getPage = (id) => transact('readonly', ({ pages }) => wait(pages.get(id)));
export const getBlob = (id, kind) => transact('readonly', ({ blobs }) => wait(blobs.get(`${id}:${kind}`)));

export async function createDoc() {
  const now = new Date();
  const name = `Escaneo ${now.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })} `
    + now.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false }).replace(':', '.');
  const doc = { id: crypto.randomUUID(), name, created: +now, updated: +now, pageIds: [] };
  await transact('readwrite', ({ docs }) => wait(docs.add(doc)));
  // Pide al navegador que no borre los escaneos cuando falte espacio.
  navigator.storage?.persist?.().catch(() => {});
  return doc.id;
}

export async function renameDoc(id, name) {
  await transact('readwrite', ({ docs }) => touch(docs, id, (d) => { d.name = name; }));
  changed();
}

export async function reorderPages(id, pageId, delta) {
  await transact('readwrite', ({ docs }) => touch(docs, id, ({ pageIds }) => {
    const from = pageIds.indexOf(pageId), to = from + delta;
    if (from < 0 || to < 0 || to >= pageIds.length) return;
    pageIds.splice(from, 1);
    pageIds.splice(to, 0, pageId);
  }));
  changed();
}

function dropPage({ pages, blobs }, id) {
  pages.delete(id);
  blobs.delete(`${id}:original`);
  blobs.delete(`${id}:result`);
}

export async function deleteDoc(id) {
  await transact('readwrite', async (stores) => {
    const doc = await wait(stores.docs.get(id));
    doc?.pageIds.forEach((pid) => dropPage(stores, pid));
    stores.docs.delete(id);
  });
  changed();
}

/** Borra una página y, si era la última, también el documento. Devuelve si el documento sigue. */
export async function deletePage(page) {
  const remains = await transact('readwrite', async (stores) => {
    dropPage(stores, page.id);
    const doc = await touch(stores.docs, page.docId, (d) => { d.pageIds = d.pageIds.filter((x) => x !== page.id); });
    if (!doc.pageIds.length) stores.docs.delete(doc.id);
    return doc.pageIds.length > 0;
  });
  changed();
  return remains;
}

/** Procesa una foto nueva y la añade al final. Sin docId crea el documento. */
export async function addPhoto(docId, photo, filter) {
  const id = crypto.randomUUID();
  const { original, corners, detected } = await engine('ingest', { blob: photo });
  const { result, thumb, width, height } = await engine('render', { key: id, original, corners, filter, rotation: 0 });
  const target = docId ?? await createDoc();
  await transact('readwrite', async ({ docs, pages, blobs }) => {
    await touch(docs, target, (d) => { d.pageIds.push(id); });
    pages.put({ id, docId: target, corners, detected, rotation: 0, filter, width, height, thumb });
    blobs.put(original, `${id}:original`);
    blobs.put(result, `${id}:result`);
  });
  changed();
  return { docId: target, thumb, detected };
}

// Las ediciones van en cola: cada una parte del resultado de la anterior.
let edits = Promise.resolve();

/** Aplica `change(page)` (recorte, giro o filtro) a partir del original y guarda el resultado. */
export function editPage(id, change) {
  const run = async () => {
    const page = await getPage(id);
    if (!page) throw new Error('La página ya no existe');
    const next = { ...page, ...change(page) };
    const original = await getBlob(id, 'original');
    const { result, ...meta } = await engine('render', { key: id, original, corners: next.corners, filter: next.filter, rotation: next.rotation });
    const saved = { ...next, ...meta };
    await transact('readwrite', async ({ docs, pages, blobs }) => {
      if (!(await wait(pages.get(id)))) throw new Error('La página ya no existe');
      pages.put(saved);
      blobs.put(result, `${id}:result`);
      await touch(docs, page.docId);
    });
    changed();
    return { page: saved, result };
  };
  const job = edits.then(run);
  edits = job.catch(() => {});
  return job;
}
