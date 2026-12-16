import { createHmac } from 'node:crypto';
import { renameSync, writeFileSync } from 'node:fs';

export const chained = [['audit', 'patient_id'], ['chart_access', 'patient_id'], ['security_events', 'kind']];
export const sealedLogs = chained.map(([table]) => table);

export const logSigner = key => (previous, id, scope, data) => createHmac('sha256', key).update(`${previous ?? ''}|${id}|${scope}|${data}`).digest('hex');
export const checkpointSql = sealedLogs.map((table, i) => `
    SELECT '${table}' AS tbl, latest.id, latest.hash, previous.hash AS prior, a.id AS anchor_id, a.hash AS anchor_hash, a.seal
    FROM (SELECT $${i + 1}::bigint AS id) wanted
    LEFT JOIN (SELECT id,hash FROM ${table} ORDER BY id DESC LIMIT 1) latest ON true
    LEFT JOIN ${table} previous ON previous.id=wanted.id
    LEFT JOIN log_anchors a ON a.tbl='${table}'`).join(' UNION ALL ');

export function checkpointWriter(headsPath, seal) {
  const anchorSeal = (table, id, hash) => seal('anchor', id, table, hash);
  let writtenHeads = null;
  return function writeCheckpoint(stored, rows) {
    const heads = Object.fromEntries(rows.map(row => {
      const head = stored[row.tbl];
      const reached = !head || row.prior === head.hash || (row.prior == null && row.anchor_id === head.id &&
        row.anchor_hash === head.hash && row.seal === anchorSeal(row.tbl, head.id, head.hash));
      return [row.tbl, reached && row.id != null ? { id: row.id, hash: row.hash } : head ?? null];
    }));
    const text = JSON.stringify(heads);
    if (text !== writtenHeads) {
      writeFileSync(headsPath + '.tmp', text, { mode: 0o600 });
      // A Windows reader can briefly block replacement. Keep the old head
      // intact and the log-heads lock held through a bounded retry.
      for (let delay = 2; ; delay *= 2) {
        try { renameSync(headsPath + '.tmp', headsPath); break; }
        catch (error) {
          if (process.platform !== 'win32' || !['EPERM', 'EBUSY'].includes(error.code) || delay > 64) throw error;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
        }
      }
      writtenHeads = text;
    }
  };
}
