import { parentPort, workerData } from 'node:worker_threads';
import { Readable, Writable } from 'node:stream';
import { createEhrApi } from './ehr-api.mjs';

// Each executor owns the entire rule engine and its pinned PostgreSQL
// connection. No authorization, chart or transaction state crosses workers.
const api = createEhrApi(workerData);
parentPort.postMessage(api.privatePaths);
api.warmUp();
parentPort.on('message', async message => {
  if (message === 'start') { api.start(); return; }
  if (message === 'close') { api.close(); parentPort.close(); return; }
  const { port, method, url, headers, socket } = message;
  const req = Object.assign(new Readable({ read() { port.postMessage({ pull: true }); } }), { method, url, headers, socket });
  let written;
  const fields = {};
  const res = Object.assign(new Writable({
    write(chunk, encoding, done) {
      written = done;
      port.postMessage({ chunk });
    },
    final(done) { port.postMessage({ end: true }); done(); },
  }), {
    statusCode: 200,
    setHeader(key, value) { fields[key.toLowerCase()] = value; return this; },
    writeHead(status, values) {
      this.statusCode = status;
      for (const [key, value] of Object.entries(values || {})) this.setHeader(key, value);
      port.postMessage({ status, fields });
      return this;
    },
  });
  req.on('error', () => res.destroy());
  res.on('error', () => port.close());
  res.on('close', () => port.close());
  port.on('close', () => {
    if (!req.readableEnded && !req.destroyed) req.destroy(res.writableFinished ? undefined : Error('Request ended'));
    if (!res.writableFinished) res.destroy();
  });
  port.on('message', ({ chunk, end, ack }) => {
    if (ack) { const done = written; written = undefined; done?.(); }
    else if (!req.destroyed) req.push(end ? null : Buffer.from(chunk));
  });
  try { await api.handle(req, res); }
  catch { res.destroy(); }
});
