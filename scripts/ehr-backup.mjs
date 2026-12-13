// Command-line backup, verification and restore of the EHR database. The backup is an online copy, so it can run
// while the server is serving requests, for example as a Veeam pre-job script; the files land in EHR_BACKUP_DIR
// (default: a backups folder next to the database) with a JSON manifest, the same as backups made in the System view.
//   npm run ops:backup                      make a backup
//   npm run ops:backup -- list              list backups, newest first
//   npm run ops:backup -- verify <name>     check hash, integrity and row counts
//   npm run ops:backup -- restore <name>    restore (a safety backup of the current state is made first)
//   npm run ops:backup -- migrate-legacy [--apply]   preview or convert verified legacy files
import { createEhrApi } from '../server/ehr-api.mjs';

const [command = 'backup', name] = process.argv.slice(2);
const operator = { id: 'command-line', name: 'Command line' };
const api = createEhrApi();
try {
  const result = command === 'backup' ? await api.ops.createBackup('Command line', operator)
    : command === 'migrate-legacy' && (!name || name === '--apply') ? api.ops.migrateLegacy(name === '--apply')
    : command === 'list' ? api.ops.listBackups().map(({ name, createdAt, sizeBytes, reason }) => ({ name, createdAt, sizeBytes, reason }))
    : command === 'verify' ? api.ops.verifyBackup(name)
    : command === 'restore' ? await api.ops.restoreBackup(name, operator)
    : null;
  if (!result) throw new Error('Usage: node scripts/ehr-backup.mjs [backup | list | verify <name> | restore <name> | migrate-legacy [--apply]]');
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (result.rejected || (command === 'verify' && !result.ok)) process.exitCode = 1;
} catch (error) {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
} finally { api.close(); }
