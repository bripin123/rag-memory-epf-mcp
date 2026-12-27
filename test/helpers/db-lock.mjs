// WAL BEGIN EXCLUSIVE alone allows other readers. Require exclusive locking mode first.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

export function probeExclusive(path) {
  const driver = createRequire(import.meta.url).resolve('better-sqlite3');
  const probe = spawnSync(process.execPath, ['-e', `
    const Database = require(process.argv[1]);
    const db = new Database(process.argv[2], { timeout: 0, fileMustExist: true });
    try {
      db.pragma('locking_mode=EXCLUSIVE');
      db.exec('BEGIN EXCLUSIVE; SELECT count(*) FROM sqlite_schema; ROLLBACK');
      console.log('free');
    } catch (e) {
      if (e.code !== 'SQLITE_BUSY') throw e;
      console.log('busy');
    } finally { db.close(); }
  `, driver, path], { encoding: 'utf8', timeout: 5000 });
  if (probe.status !== 0 || !/^(busy|free)$/.test(probe.stdout.trim())) {
    throw probe.error ?? new Error(probe.stderr || 'bad lock probe');
  }
  return probe.stdout.trim();
}
