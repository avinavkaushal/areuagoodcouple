import { createAnalyzerSession } from './analyzerSession.js';

const run = createAnalyzerSession();
const active = new Map();

self.onmessage = async ({ data }) => {
  if (data.cancel != null) {
    active.get(data.cancel)?.abort();
    return;
  }
  const { id, action, payload } = data;
  const controller = new AbortController();
  active.set(id, controller);
  try {
    const result = await run(action, payload, {
      signal: controller.signal,
      onProgress: (progress) => self.postMessage({ id, progress }),
    });
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  } finally {
    active.delete(id);
  }
};
