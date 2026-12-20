import { lstatSync, rmSync } from 'node:fs';
import path from 'node:path';
import { sharedTables } from './ehr-sync.mjs';
import { patientRecords } from '../ehr/model.js';
import { allows } from '../ehr/permissions.js';
import { canTeamwork } from '../ehr/teamwork.js';

// Only persisted, completed encounters enter review. An age threshold never authorises deletion.
export function createRetention(db, { archiveDirectory, config, fail, fields, text, change, audit, readablePatients, currentTime, people = () => [], notice = () => {} }) {
  const cutoff = () => {
    const date = new Date();
    date.setUTCFullYear(date.getUTCFullYear() - config().retention.clinicalYears);
    return date.getTime();
  };
  const eligible = db.prepare(`SELECT e.patient_id AS "patientId", e.id AS "encounterId", ehr_text(e.data,'$.end') AS ended,
      coalesce(d.state,'review') AS state FROM encounters e LEFT JOIN retention_decisions d
      ON d.patient_id=e.patient_id AND d.encounter_id=e.id
    WHERE d.state='hold' OR (ehr_text(e.data,'$.status')='Completed' AND ehr_epoch(ehr_text(e.data,'$.end'))*1000 < ?)
    ORDER BY ended, e.patient_id, e.id`);
  const candidates = () => eligible.all(cutoff()).filter(item => !patientRecords.some(record =>
    record.patient.id === item.patientId && record.encounters.some(encounter => encounter.id === item.encounterId)));
  const holds = db.prepare("SELECT 1 FROM retention_decisions WHERE state='hold' LIMIT 1");
  const due = user => {
    const rows = candidates();
    if (!rows.length) return [];
    const visible = readablePatients(user, rows.map(row => row.patientId));
    return rows.filter(item => visible.has(item.patientId));
  };
  const plans = [...sharedTables, 'appointments', 'task_updates', 'interop_rows', 'staff_updates', 'order_comments', 'notification_outbox']
    .filter(table => !['patients', 'patient_details', 'encounters'].includes(table)).map(table => {
      const columns = db.columns(table).map(row => row.name);
      const patient = columns.includes('patient_id') ? 'patient_id' : "ehr_text(data,'$.patientId')";
      const encounter = columns.includes('encounter_id') ? 'encounter_id' : "ehr_text(data,'$.encounterId')";
      return { table, where: patient + '=? AND ' + encounter + '=?' };
    });
  const archived = db.prepare("SELECT ehr_text(data,'$.file') AS file FROM archived_encounters WHERE patient_id=? AND encounter_id=?");
  const removeArchive = db.prepare('DELETE FROM archived_encounters WHERE patient_id=? AND encounter_id=?');
  const pending = db.prepare('INSERT INTO archive_cleanup VALUES (?) ON CONFLICT DO NOTHING');
  const archiveName = file => {
    const name = path.basename(file);
    if (!archiveDirectory || !/^[a-f0-9]{32}\.enc$/.test(name) || file !== path.join('archive', name)) fail(409, 'Migrate the legacy archive before erasing this encounter.');
    return name;
  };
  // Only EHIS-generated encrypted names may be queued. Never unlink a caller-supplied path.
  function cleanup() {
    for (const { file } of db.prepare('SELECT file FROM archive_cleanup').all()) {
      if (!archiveDirectory || !/^[a-f0-9]{32}\.enc$/.test(file)) continue;
      try {
        const root = lstatSync(archiveDirectory, { throwIfNoEntry: false });
        if (root && !root.isDirectory()) continue;
        rmSync(path.join(archiveDirectory, file), { force: true });
        db.prepare('DELETE FROM archive_cleanup WHERE file=?').run(file);
      } catch { /* Retry after a file lock is released, on the next maintenance pass. */ }
    }
    return db.prepare('SELECT count(*) AS n FROM archive_cleanup').get().n;
  }
  function erase(patientId, encounterId) {
    const args = [patientId, encounterId];
    const file = archived.get(...args)?.file;
    if (file) pending.run(archiveName(file));
    removeArchive.run(...args);
    let removed = 0;
    for (const { table, where } of plans) {
      if (table === 'attachments') db.prepare(`DELETE FROM attachment_files WHERE id IN (SELECT id FROM attachments WHERE ${where})`).run(...args);
      removed += Number(db.prepare(`DELETE FROM "${table}" WHERE ${where}`).run(...args).changes);
    }
    // Summaries and conversations can include material from an erased encounter.
    db.prepare('DELETE FROM ai_chats WHERE patient_id=?').run(patientId);
    db.prepare(`DELETE FROM ai_summaries WHERE CASE WHEN id IS JSON THEN ehr_text(id,'$[1]')=? ELSE strpos(id,? || '|')=1 END`).run(patientId, patientId);
    return removed + Number(db.prepare('DELETE FROM encounters WHERE patient_id=? AND id=?').run(...args).changes);
  }
  function decide(body, user) {
    fields(body, ['patientId', 'encounterId', 'action', 'reference', 'confirm', 'ended']);
    const { patientId, encounterId, action, reference } = body;
    if (!['hold', 'release', 'erase'].includes(action) || typeof reference !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{2,79}$/.test(reference)) fail(400, 'Enter the review reference.');
    if (action === 'erase' && body.confirm !== patientId + '/' + encounterId) fail(400, 'Type the patient and encounter identifiers to confirm erasure.');
    db.exec('BEGIN');
    let removed = 0;
    try {
      const record = due(user).find(item => item.patientId === patientId && item.encounterId === encounterId && item.ended === body.ended);
      if (!record) fail(409, 'This encounter is unavailable for retention review.');
      if ((record.state === 'hold') !== (action === 'release')) fail(409, 'Check the retention hold before proceeding.');
      if (action === 'erase') removed = erase(patientId, encounterId);
      const state = { hold: 'hold', release: 'review', erase: 'erased' }[action];
      if (action === 'release') db.prepare('DELETE FROM retention_decisions WHERE patient_id=? AND encounter_id=?').run(patientId, encounterId);
      else db.prepare('INSERT INTO retention_decisions VALUES (?,?,?)').run(patientId, encounterId, state);
      audit(change('retention.' + action, 'encounter', encounterId, patientId, { state: record.state }, { state, reference, removed }), user);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return { removed, pendingFiles: cleanup() };
  }
  function guardRestore() {
    if (holds.get()) fail(409, 'A retention hold prevents restoring over the current database.');
  }
  function applyErasures() {
    for (const row of db.prepare("SELECT * FROM retention_decisions WHERE state='erased'").all()) erase(row.patient_id, row.encounter_id);
  }
  function openRequests(user) {
    const rows = db.prepare('SELECT id,patient_id AS "patientId",kind,requested,details FROM privacy_requests WHERE decision IS NULL ORDER BY requested').all();
    if (!rows.length) return [];
    // A privacy officer (readLogs) reviews every request by patient id and type only, without opening the chart.
    if (allows(user, 'readLogs')) return rows;
    const visible = readablePatients(user, rows.map(row => row.patientId));
    return rows.filter(item => visible.has(item.patientId));
  }
  function resolve(body, user) {
    fields(body, ['id', 'decision', 'reference', 'outcome', 'notifyId']);
    const { id, decision, reference } = body;
    if (!['completed', 'declined'].includes(decision) || typeof reference !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{2,79}$/.test(reference)) fail(400, 'Enter the review reference.');
    // The outcome is written for the patient and shown in the portal; the reference stays internal.
    const outcome = body.outcome === undefined || body.outcome === '' ? null : text(body.outcome, 'Summary for the patient', 500, true);
    // Optional colleague told of the decision, e.g. the manager of staff whose access was unjustified: reference and decision only, no chart.
    const notified = body.notifyId === undefined || body.notifyId === '' ? null : people().find(person => person.id === body.notifyId && person.id !== user.id && canTeamwork(person)) || fail(400, 'Choose a clinical staff member.');
    db.exec('BEGIN');
    try {
      const row = openRequests(user).find(item => item.id === id);
      if (!row) fail(409, 'This request is unavailable.');
      db.prepare('UPDATE privacy_requests SET decision=?, decided=?, outcome=? WHERE id=?').run(decision, currentTime(), outcome, id);
      if (notified) notice(notified.id, decision === 'completed' ? 'Privacy request completed' : 'Privacy request declined', id, null, { reference });
      audit(change('privacy.reviewed', 'privacyRequest', id, row.patientId, { kind: row.kind }, { decision, reference, ...(outcome ? { outcome } : {}), ...(notified ? { notified: { id: notified.id, name: notified.name } } : {}) }), user);
      db.exec('COMMIT');
      return { decision };
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  return { openRequests, resolve, due, count: () => candidates().length, decide, cleanup, guardRestore, applyErasures };
}
