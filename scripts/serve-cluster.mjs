import cluster from 'node:cluster';
import { once } from 'node:events';
import { postgresUrl } from '../server/ehr-postgres.mjs';

postgresUrl();
const count = Number(process.env.EHR_INSTANCES || 4);
if (!Number.isInteger(count) || count < 2 || count > 16) throw Error('EHR_INSTANCES must be 2–16.');
if (process.env.EHR_DB_PATH === ':memory:') throw Error('Workers must share a PostgreSQL schema.');

if (cluster.isWorker) {
  await import('./serve.mjs');
} else {
  cluster.schedulingPolicy = cluster.SCHED_RR;
  const workers = [];
  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    for (const worker of workers) if (!worker.isDead() && worker.isConnected()) worker.disconnect();
    if (process.connected) process.disconnect();
  }
  if (process.send) process.on('message', message => { if (message === 'stop') stop(); });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
  // Complete schema setup sequentially before any worker accepts traffic.
  // Stop the group on failure so a supervisor can restart it consistently.
  for (let index = 0; index < count && !stopping; index++) {
    const worker = cluster.fork({
      EHR_WORKER_INDEX: String(index),
      EHR_RATE_LIMIT: String(Math.max(1, Math.floor(Number(process.env.EHR_RATE_LIMIT || 1200) / count))),
    });
    workers.push(worker);
    worker.on('exit', () => { if (!stopping) { process.exitCode = 1; stop(); } });
    await Promise.race([once(worker, 'message'), once(worker, 'exit')]);
  }
  if (!stopping) {
    const ready = workers.map(worker => once(worker, 'listening'));
    for (const worker of workers) worker.send('listen');
    const addresses = await Promise.all(ready);
    if (process.send) process.send({ port: addresses[0][0].port });
  }
}
