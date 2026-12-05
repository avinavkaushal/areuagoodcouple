function makeAnalyzerWorker() {
  return new Worker(new URL('./analyzerWorker.js', import.meta.url), { type: 'module' });
}

export function createAnalyzerClient(makeWorker = makeAnalyzerWorker) {
  let worker;
  try { worker = makeWorker(); } catch { worker = null; }

  let nextId = 0;
  let received = false;
  let unavailable = false;
  let disposed = false;
  let fallback;
  const pending = new Map();

  function runLocally(action, payload, options) {
    fallback ??= import('./analyzerSession.js').then(({ createAnalyzerSession }) => createAnalyzerSession());
    return fallback.then((run) => {
      if (disposed) throw new DOMException('Analysis closed', 'AbortError');
      return run(action, payload, options);
    });
  }

  function take(id) {
    const task = pending.get(id);
    pending.delete(id);
    task?.options.signal?.removeEventListener('abort', task.abort);
    return task;
  }

  if (worker) {
    worker.onmessage = ({ data: { id, result, progress, error } }) => {
      received = true;
      if (progress !== undefined) {
        pending.get(id)?.options.onProgress?.(progress);
        return;
      }
      const task = take(id);
      if (error !== undefined) task?.reject(new Error(error));
      else task?.resolve(result);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      worker = null;
      unavailable = received;
      for (const id of pending.keys()) {
        const task = take(id);
        if (unavailable) task.reject(new Error('Analysis stopped unexpectedly. Open a new chat to restart it.'));
        else runLocally(task.action, task.payload, task.options).then(task.resolve, task.reject);
      }
    };
  }

  return {
    isUnavailable: () => unavailable,
    async request(action, payload, options = {}) {
      if (disposed) throw new DOMException('Analysis closed', 'AbortError');
      if (unavailable) throw new Error('Analysis stopped unexpectedly. Open a new chat to restart it.');
      options.signal?.throwIfAborted();
      if (!worker) return runLocally(action, payload, options);

      const id = ++nextId;
      return new Promise((resolve, reject) => {
        const abort = () => {
          take(id);
          worker?.postMessage({ cancel: id });
          reject(options.signal.reason);
        };
        pending.set(id, { action, payload, options, resolve, reject, abort });
        options.signal?.addEventListener('abort', abort, { once: true });
        try {
          worker.postMessage({ id, action, payload });
        } catch (error) {
          take(id);
          reject(error);
        }
      });
    },
    dispose() {
      disposed = true;
      worker?.terminate();
      worker = null;
      for (const id of pending.keys()) take(id).reject(new DOMException('Analysis closed', 'AbortError'));
    },
  };
}
