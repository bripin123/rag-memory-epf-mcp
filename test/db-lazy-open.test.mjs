import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { client,value } from './helpers/db-client.mjs';
import { probeExclusive } from './helpers/db-lock.mjs';

const dir=mkdtempSync(join(tmpdir(),'lazy-db-'));
const db=join(dir,'t.db');
const check=JSON.stringify([process.execPath,'-e',`
  const fs=require('node:fs'), p=process.argv[1];
  fs.appendFileSync(p+'.checked','x');
  if (!fs.existsSync(p+'.ok')) {console.error('not ready'); process.exit(1)}
  setTimeout(()=>{},150);
`]);
const untouched=client(db);
try {
  await untouched.init();
  await untouched.ask('tools/list');
  assert(!existsSync(db), 'listing created the DB');
} finally { await untouched.end(); }
const c=client(db,{RAG_MEMORY_DB_OPEN_CHECK: check});
try {
  assert.equal((await c.ask('server/discover',{})).error.code,-32601);
  await c.init();
  assert.deepEqual((await c.ask('ping')).result,{});
  assert.equal((await c.ask('tools/list')).result.tools.length,38);
  assert.equal((await c.call('notATool')).result.isError,true);
  assert(!existsSync(db) && !existsSync(db+'.checked'));
  const failed=await Promise.all([c.call(),c.call()]);
  for(const r of failed) {
    assert.equal(r.result.isError,true);
    assert.match(r.result.content[0].text,/not ready/);
  }
  assert.equal(readFileSync(db+'.checked','utf8'),'x');
  assert(!existsSync(db));
  writeFileSync(db+'.ok','');
  const replies=Promise.all([c.call(),c.call()]);
  c.child.stdin.end();
  for(const r of await replies) value(r);
  await c.end();
  assert.equal(readFileSync(db+'.checked','utf8'),'xx');
  assert.equal(c.err.match(/Cleaning up/g)?.length,1);
  for (const mode of ['off','lazy','eager']) {
    const hook=join(dir,'stub.mjs');
    writeFileSync(hook,`import {EmbeddingGate} from '${new URL('../dist/src/embeddingGate.js',import.meta.url).href}';
      EmbeddingGate.prototype.start=async()=>{};
      EmbeddingGate.prototype.prefetchIfMissing=()=>{};
      await import('${new URL('../dist/index.js',import.meta.url).href}');`);
    const peer=client(db,{RAG_MEMORY_EMBEDDINGS:mode},hook);
    try {
      await peer.init();
      assert.equal((await peer.ask('tools/list')).result.tools.length,38);
      assert.equal(probeExclusive(db),'free');
      await peer.end();
      assert.doesNotMatch(peer.err,/write-seq/);
    } finally { if(peer.child.exitCode===null)peer.child.kill(); }
  }
  console.log('DB-LAZY-OPEN OK');
} finally {
  if(c.child.exitCode===null)c.child.kill();
  rmSync(dir,{recursive:true,force:true});
}
