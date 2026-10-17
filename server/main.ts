import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, autoBackupIfDue } from './app.ts';
import { seedCatalog } from './core/catalog.ts';
import { dataDir, openDatabase } from './db/db.ts';
import { detectIsolation, isolationLabel } from './exec/sandbox.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.ALGOVAULT_PORT ?? 4873);
const serveUi = process.argv.includes('--serve-ui');
const opened = openDatabase();
seedCatalog(opened.db);
if (opened.recovered) console.warn(`[algovault] RECOVERY: ${opened.recovered}`);
const auto = autoBackupIfDue(opened.db);

const server = createApp({
  db: opened.db, dbPath: opened.path, port, uiDir: serveUi ? join(HERE, '..', 'dist') : undefined,
  devOrigins: serveUi ? [] : ['http://127.0.0.1:5173', 'http://localhost:5173'], startupNotice: opened.recovered,
});
server.listen(port, '127.0.0.1', () => {
  console.log(`[algovault] listening on http://127.0.0.1:${port} (loopback only)`);
  console.log(`[algovault] data: ${dataDir()}${auto ? `  (auto-backup: ${auto})` : ''}`);
  console.log(`[algovault] code execution: ${isolationLabel(detectIsolation())}`);
});

function shutdown(): void {
  server.close();
  try { opened.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); opened.db.close(); } catch { /* already closed */ }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
