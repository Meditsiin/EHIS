import { Worker, MessageChannel } from 'node:worker_threads';
import { once } from 'node:events';
import path from 'node:path';

// Dispatch requests, not HTTP connections. Long-lived browser connections
// should not permanently pin the heaviest workflows to the same worker.
export function dispatcher(executors) {
  let cursor = 0;
  return () => {
    let best = cursor;
    for (let i = 1; i < executors.length; i++) {
      const index = (cursor + i) % executors.length;
      if (executors[index].pending < executors[best].pending) best = index;
    }
    cursor = (best + 1) % executors.length;
    return executors[best];
  };
}

export async function createRequestPool(clockMode, count = 1) {
  if (!Number.isInteger(count) || count < 1 || count > 16 || (count > 1 && process.env.EHR_DB_PATH === ':memory:')) {
    throw Error('Invalid EHIS request worker configuration.');
  }
  const workers = [], select = dispatcher(workers);
  let paths, stopping = false;
  const close = () => {
    if (stopping) return;
    stopping = true;
    for (const { worker } of workers) worker.postMessage('close');
  };
  // Schema setup must complete in sequence, before starting timers.
  try {
    for (let i = 0; i < count; i++) {
      const worker = new Worker(new URL('./ehr-request-worker.mjs', import.meta.url), {
        execArgv: [], workerData: { clockMode, background: i === 0, deferStartup: count > 1 },
        env: { ...process.env, EHR_RATE_LIMIT: String(Math.max(1, Math.floor(Number(process.env.EHR_RATE_LIMIT || 1200) / count))) },
      });
      workers.push({ worker, pending: 0 });
      [paths] = await once(worker, 'message');
      worker.on('exit', code => {
        if (!stopping) {
          close();
          throw Error('EHIS request worker exited unexpectedly (' + code + ')');
        }
      });
    }
  } catch (error) { close(); throw error; }
  if (count > 1) workers[0].worker.postMessage('start');
  const normalize = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  return {
    close,
    isDatabaseFile(filename) {
      const file = normalize(filename);
      return paths.files.includes(file) || paths.folders.some(folder => file.startsWith(normalize(folder) + path.sep));
    },
    handle(req, res, url) {
      if (!url.pathname.startsWith('/api/ehr/')) return false;
      const executor = select();
      executor.pending++;
      const { port1: port, port2 } = new MessageChannel();
      const { remoteAddress, encrypted } = req.socket;
      executor.worker.postMessage({ method: req.method, url: req.url, headers: req.headers,
        socket: { remoteAddress, encrypted }, port: port2 }, [port2]);
      // Pull one chunk at a time in each direction, including streamed
      // backups. The HTTP listener never buffers a whole request or file.
      req.pause();
      const forward = chunk => { req.pause(); port.postMessage({ chunk }); };
      req.on('data', forward);
      req.on('end', () => port.postMessage({ end: true }));
      req.on('error', () => port.close());
      res.on('close', () => port.close());
      port.on('message', ({ pull, status, fields, chunk, end }) => {
        if (res.destroyed) return;
        if (pull) req.resume();
        else if (status) res.writeHead(status, fields);
        else if (chunk) res.write(chunk, () => port.postMessage({ ack: true }));
        else if (end) res.end();
      });
      port.on('close', () => {
        executor.pending--;
        req.off('data', forward);
        req.resume();
        if (!res.writableEnded) res.destroy();
      });
      return true;
    },
  };
}
