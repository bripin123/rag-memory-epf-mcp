import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'open-check-'));
const path = join(dir, '기억 file.db');
const cmd = js => JSON.stringify([process.execPath, '-e', js]);
process.env.DB_FILE_PATH = path;
process.env.RAG_MEMORY_NO_AUTOSTART = '1';
process.env.RAG_MEMORY_DB_OPEN_CHECK = cmd("console.error('not ready');process.exit(1)");
const { RAGKnowledgeGraphManager } = await import('../dist/index.js');
const m = new RAGKnowledgeGraphManager();
try {
  await assert.rejects(m.initialize({skipModel:true}), /not ready/);
  for (const suffix of ['', '-wal','-shm','.v0.bak']) assert(!existsSync(path + suffix));
  const { checkDbOpen } = await import('../dist/src/db-open-check.js');
  const check = (raw, signal = new AbortController().signal) => checkDbOpen(path, raw, signal);
  for (const raw of ['bad','[]','[""]','["node"]','["/tmp/a.cmd"]','["/tmp/a", 1]', '']) {
    await assert.rejects(check(raw), {code:'invalid_config'});
  }
  await check(undefined);
  await check(cmd("require('node:assert').equal(process.argv[1],process.env.DB_FILE_PATH); console.error('test warning')"));
  await assert.rejects(check(JSON.stringify([join(dir, 'absent')])), {code:'check_failed'});
  await assert.rejects(check(cmd('process.exit(2)')), {code:'check_failed'});
  await assert.rejects(check(cmd("process.kill(process.pid,'SIGKILL')")), {code:'check_failed'});
  await assert.rejects(check(cmd("console.log('unexpected')")), {code:'check_failed'});
  for (const stream of ['stdout','stderr']) {
    await assert.rejects(check(cmd("process."+stream+".write('x'.repeat(4097))")), {code:'overflow'});
  }
  const wait = cmd('setInterval(()=>{},500)');
  await assert.rejects(check(wait, AbortSignal.timeout(100)), {code:'aborted'});
  await assert.rejects(check(wait), {code:'timeout'});
  console.log('DB-OPEN-CHECK OK');
} finally { m.cleanup(); rmSync(dir,{recursive:true,force:true}); }
