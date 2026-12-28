// Cliente del worker. La detección en vivo usa su propio hilo para no esperar al procesado.

function client() {
  let worker;
  let next = 0;
  const pending = new Map();
  function start() {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) job?.reject(new Error(data.error));
      else job?.resolve(data.value);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      pending.forEach((job) => job.reject(new Error('El procesador de imágenes ha fallado')));
      pending.clear();
      worker.terminate();
      worker = null;
    };
  }
  return (task, args, transfer = []) => new Promise((resolve, reject) => {
    if (!worker) start();
    pending.set(++next, { resolve, reject });
    worker.postMessage({ id: next, task, args }, transfer);
  });
}

export const engine = client();
export const liveEngine = client();
