import { addPhoto } from './db.js';
import { liveEngine } from './engine.js';
import { back, button, fail, go, h, iconButton, pickImages, s, toast } from './ui.js';
import { preferredFilter } from './settings.js';

const LIVE_SIDE = 320;
const STABLE_MS = 900;

export async function cameraView(existingDoc) {
  let docId = existingDoc ?? null;
  let stream = null, track = null;
  let alive = true, torch = false, starting = false;
  let auto = localStorage.getItem('auto-capture') === '1';
  let queue = Promise.resolve();
  let taken = 0, waiting = 0;

  const video = h('video', { muted: true, playsInline: true, autoplay: true });
  video.setAttribute('playsinline', '');
  const quad = s('polygon', { class: 'live-quad' });
  const overlay = s('svg', { class: 'overlay', 'aria-hidden': 'true' }, quad);
  const hint = h('p', { className: 'camera-hint', role: 'status' }, 'Abriendo la cámara…');
  const flash = h('div', { className: 'flash' });
  const message = h('div', { className: 'camera-message', hidden: true });
  const stage = h('div', { className: 'camera-stage' }, video, overlay, flash, hint, message);

  const torchButton = iconButton('torch', 'Linterna', async () => {
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch }] });
      torch = !torch;
      torchButton.setAttribute('aria-pressed', torch);
    } catch { toast('La linterna no está disponible'); }
  }, { hidden: true });
  const autoButton = h('button', { type: 'button', className: 'pill', 'aria-pressed': String(auto), onclick: () => {
    auto = !auto;
    localStorage.setItem('auto-capture', auto ? '1' : '0');
    autoButton.setAttribute('aria-pressed', auto);
  } }, 'Disparo automático');
  const shutter = h('button', { type: 'button', className: 'shutter', 'aria-label': 'Capturar', disabled: true, onclick: () => capture() });
  const count = h('span', { className: 'count' });
  const last = h('img', { alt: '' });
  const finish = h('button', { type: 'button', className: 'finish', hidden: true, onclick: done }, last, count, h('span', {}, 'Listo'));

  function refresh() {
    finish.hidden = taken + waiting === 0;
    count.textContent = taken + waiting;
    finish.classList.toggle('working', waiting > 0);
  }

  function enqueue(photo) {
    waiting++;
    refresh();
    queue = queue.then(async () => {
      try {
        const page = await addPhoto(docId, photo, preferredFilter());
        docId = page.docId;
        taken++;
        URL.revokeObjectURL(last.src);
        last.src = URL.createObjectURL(page.thumb);
      } catch (error) { fail(error); }
      waiting--;
      refresh();
    });
  }

  async function done() {
    finish.disabled = true;
    await queue;
    if (!alive) return;
    if (!docId) { finish.disabled = false; return; }
    if (existingDoc) back(`/doc/${docId}`);
    else go(`/doc/${docId}`, { replace: true });
  }

  async function importFiles() {
    const files = await pickImages();
    files.forEach(enqueue);
    if (files.length) done();
  }

  async function grab() {
    // La foto fija tiene más resolución que el vídeo, pero algunos móviles fallan o tardan demasiado.
    if ('ImageCapture' in window) {
      try {
        const timeout = new Promise((_, reject) => { setTimeout(reject, 3500, new Error('timeout')); });
        const blob = await Promise.race([new ImageCapture(track).takePhoto(), timeout]);
        if (blob?.size) return blob;
      } catch { /* se usa el fotograma del vídeo */ }
    }
    const canvas = h('canvas', { width: video.videoWidth, height: video.videoHeight });
    canvas.getContext('2d').drawImage(video, 0, 0);
    return new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo capturar'))), 'image/jpeg', 0.93);
    });
  }

  let capturing = false;
  async function capture() {
    if (capturing || !video.videoWidth) return;
    capturing = true;
    shutter.disabled = true;
    flash.classList.remove('on');
    void flash.offsetWidth; // reinicia la animación
    flash.classList.add('on');
    navigator.vibrate?.(30);
    try { enqueue(await grab()); } catch (error) { fail(error); }
    capturing = false;
    shutter.disabled = false;
  }

  // Detección en vivo
  const small = h('canvas');
  const ctx = small.getContext('2d', { willReadFrequently: true });
  let steadySince = 0, previous = null, shot = null, misses = 0;
  const distance = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

  function showQuad(corners) {
    const now = performance.now();
    if (!corners) {
      if (++misses < 3) return;
      previous = null;
      shot = null;
      quad.removeAttribute('points');
      hint.textContent = 'Busca el documento';
      return;
    }
    misses = 0;
    if (!previous || distance(corners, previous) > 0.025) steadySince = now;
    previous = corners;
    quad.setAttribute('points', corners.map((p) => `${p.x * video.videoWidth},${p.y * video.videoHeight}`).join(' '));
    // Tras un disparo automático se espera a que cambie la hoja para no repetirla.
    if (shot && distance(corners, shot) > 0.12) shot = null;
    if (!auto) hint.textContent = 'Documento detectado';
    else if (shot) hint.textContent = 'Capturado. Coloca la página siguiente';
    else {
      hint.textContent = 'No muevas el móvil';
      if (now - steadySince > STABLE_MS && !capturing) { shot = corners; capture(); }
    }
  }

  async function loop() {
    while (alive) {
      if (stream && video.videoWidth && !capturing && !document.hidden) {
        const k = LIVE_SIDE / Math.max(video.videoWidth, video.videoHeight);
        const w = Math.round(video.videoWidth * k), height = Math.round(video.videoHeight * k);
        if (small.width !== w || small.height !== height) {
          small.width = w;
          small.height = height;
          overlay.setAttribute('viewBox', `0 0 ${video.videoWidth} ${video.videoHeight}`);
        }
        ctx.drawImage(video, 0, 0, w, height);
        const image = ctx.getImageData(0, 0, w, height);
        try { showQuad(await liveEngine('live', { image }, [image.data.buffer])); } catch (e) { console.warn(e); }
      }
      await new Promise((r) => { setTimeout(r, 90); });
    }
  }

  function stop() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = track = null;
    torch = false;
    torchButton.setAttribute('aria-pressed', 'false');
    shutter.disabled = true;
  }

  function unavailable(error) {
    const denied = error?.name === 'NotAllowedError';
    hint.hidden = true;
    message.hidden = false;
    message.replaceChildren(
      h('h2', {}, denied ? 'La cámara está bloqueada' : 'No se puede usar la cámara aquí'),
      h('p', {}, denied ? 'Permite el acceso en los ajustes del navegador para este sitio, o usa una de estas opciones.'
        : 'Puedes hacer la foto con la app de cámara o elegir imágenes que ya tengas.'),
      button('Hacer una foto', async () => (await pickImages(false, 'environment')).forEach(enqueue), 'primary', 'camera'),
      button('Elegir imágenes', importFiles, '', 'image'),
    );
  }

  async function start() {
    if (stream || starting || !alive) return;
    starting = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('sin cámara');
      // Sin ImageCapture (iPhone) la foto sale del vídeo, así que se pide la resolución máxima.
      const [width, height] = 'ImageCapture' in window ? [1920, 1080] : [3840, 2160];
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: width }, height: { ideal: height } },
      });
      if (!alive || document.hidden) { media.getTracks().forEach((t) => t.stop()); return; }
      stream = media;
      [track] = media.getVideoTracks();
      video.srcObject = media;
      await video.play().catch(() => {});
      torchButton.hidden = !track.getCapabilities?.().torch;
      shutter.disabled = false;
      message.hidden = true;
      hint.hidden = false;
      hint.textContent = 'Busca el documento';
    } catch (error) { if (alive) unavailable(error); }
    finally { starting = false; }
  }

  const visibility = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', visibility);
  start();
  loop();

  return {
    title: 'Escanear',
    el: h('main', { className: 'camera' },
      h('header', { className: 'camera-top' },
        iconButton('close', 'Cerrar cámara', () => (taken + waiting ? done() : back('/'))), autoButton, torchButton),
      stage,
      h('div', { className: 'camera-controls' }, iconButton('image', 'Importar imágenes', importFiles), shutter, finish)),
    destroy() {
      alive = false;
      document.removeEventListener('visibilitychange', visibility);
      stop();
      URL.revokeObjectURL(last.src);
    },
  };
}
