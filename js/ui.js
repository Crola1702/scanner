// Utilidades de interfaz: creación de elementos, avisos, diálogos y navegación.

const SVG = 'http://www.w3.org/2000/svg';

function assign(node, props) {
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && !(node instanceof SVGElement)) node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  return node;
}

export function h(tag, props = {}, ...children) {
  const node = assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

export function s(tag, props = {}, ...children) {
  const node = assign(document.createElementNS(SVG, tag), props);
  node.append(...children);
  return node;
}

export const icon = (name) => s('svg', { class: 'icon', 'aria-hidden': 'true' }, s('use', { href: `#i-${name}` }));

export const iconButton = (name, label, onclick, props = {}) =>
  h('button', { type: 'button', className: 'icon-button', title: label, 'aria-label': label, onclick, ...props }, icon(name));

export const button = (label, onclick, className = '', iconName = null) =>
  h('button', { type: 'button', className: `button ${className}`, onclick }, iconName && icon(iconName), label);

let toastTimer;
export function toast(text, { action, onaction, sticky = false } = {}) {
  const box = document.getElementById('toast');
  clearTimeout(toastTimer);
  const hide = () => { box.hidden = true; };
  box.replaceChildren(h('span', {}, text));
  if (action) box.append(button(action, () => { hide(); onaction(); }, 'link'));
  box.hidden = false;
  if (!sticky) toastTimer = setTimeout(hide, 4000);
  return hide;
}

export function fail(error) {
  console.error(error);
  const full = error?.name === 'QuotaExceededError';
  toast(full ? 'No queda espacio en el dispositivo. Borra algún documento e inténtalo de nuevo.'
    : `No se ha podido completar: ${error?.message ?? error}`);
}

/** Abre un diálogo modal y resuelve con el valor pasado a `close`, o undefined si se descarta. */
export function dialog(title, build) {
  return new Promise((resolve) => {
    let value;
    const box = h('dialog', { 'aria-label': title });
    const close = (v) => { value = v; box.close(); };
    box.append(h('h2', {}, title), ...[build(close)].flat());
    box.addEventListener('close', () => { box.remove(); resolve(value); });
    box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
    window.addEventListener('popstate', () => box.open && box.close(), { once: true });
    document.body.append(box);
    box.showModal();
  });
}

export const confirmDelete = (title, text) => dialog(title, (close) => [
  h('p', {}, text),
  h('div', { className: 'dialog-actions' }, button('Cancelar', () => close()), button('Eliminar', () => close(true), 'danger')),
]);

export const askText = (title, value) => dialog(title, (close) => {
  const input = h('input', { value, maxLength: 120, required: true, autofocus: true, 'aria-label': title });
  input.addEventListener('focus', () => input.select(), { once: true });
  return h('form', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) close(input.value.trim()); } },
    input,
    h('div', { className: 'dialog-actions' }, button('Cancelar', () => close()),
      h('button', { className: 'button primary' }, 'Guardar')));
});

// Navegación por hash con historial real, para que funcione el botón atrás del sistema.
export function go(path, { replace = false } = {}) {
  if (replace) history.replaceState(history.state, '', `#${path}`);
  else history.pushState({ inApp: true }, '', `#${path}`);
  window.dispatchEvent(new Event('navigate'));
}

export function back(parent) {
  if (history.state?.inApp) history.back();
  else go(parent, { replace: true });
}

export const pickImages = (multiple = true, capture = null) => new Promise((resolve) => {
  const input = h('input', { type: 'file', accept: 'image/*', multiple });
  if (capture) input.setAttribute('capture', capture);
  input.onchange = () => resolve([...input.files]);
  input.oncancel = () => resolve([]);
  input.click();
});
