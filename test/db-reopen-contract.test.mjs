// Regressions found at the process boundary after adding idle close. Use distinct DBs
// so a failing case cannot hide the next one or warm its coordinator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { setTimeout as delay } from 'node:timers/promises';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { checkDbOpen, DbOpenCheckError } from '../dist/src/db-open-check.js';

process.env.RAG_MEMORY_NO_AUTOSTART = '1';
process.env.RAG_MEMORY_DB_IDLE_MS = '50';
async function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'open-contract-'));
  const path = process.env.DB_FILE_PATH = join(dir, 'sample.db');
  const { RAGKnowledgeGraphManager } = await import('../dist/index.js?' + t.name);
  const m = new RAGKnowledgeGraphManager();
  m.prepareRuntime({skipModel:true});
  const stats = () => m.dispatch('getKnowledgeGraphStats', () => m.getKnowledgeGraphStats());
  async function closed() {
    for (let i=0; m.db && i<150; i++) await delay(20);
    assert.equal(m.db,null);
  }
  t.after(() => {m.cleanup(); fs.rmSync(dir,{recursive:true,force:true});});
  return {path,m,stats,closed};
}
for (const mode of ['zero','windows']) test('resume-'+mode, async t=>{
  const {path,m,stats,closed}=await fixture(t);
  const stat=fs.statSync;
  const host=Object.getOwnPropertyDescriptor(process,'platform');
  const calls=[0,0,0];
  for (const [i,key] of ['runMigrations','ensureCurrentProfile','startReconciliation'].entries()){
    const fn=m[key].bind(m);
    m[key]=(...args)=>{calls[i]++;return fn(...args)};
  }
  try {
    // Only emulate what the application sees, not SQLite's locking implementation.
    let ino=mode==='zero'?0n:100n;
    await stats();
    if(mode==='windows') Object.defineProperty(process,'platform',{value:'win32',configurable:true});
    fs.statSync=(f,o)=>{
      const s=stat(f,o);
      if(f===path&&o?.bigint&&s)s.ino=ino;
      return s;
    };
    m.openIdentity=''+stat(path,{bigint:true}).dev+':'+ino;
    await closed();
    for(let i=0;i<3;i++){
      if(mode==='windows')ino+=100n;
      await stats();await closed();
    }
    assert.deepEqual(calls,[1,1,1]);
    const before=stat(path);
    fs.utimesSync(path,before.atime,new Date(before.mtimeMs+2000));
    await stats();
    assert.deepEqual(calls,[2,2,2]);
  } finally {fs.statSync=stat;Object.defineProperty(process,'platform',host)}
});
test('peer-WAL-only',async t=>{
  const {path,m,stats,closed}=await fixture(t);
  await m.dispatch('createEntities',()=>m.createEntities([{name:'First',entityType:'TEST',observations:[]}]));
  const before=await stats();
  assert.equal(before.server.coverage.entity.total,1);
  await closed();
  const key=()=>fs.statSync(path,{bigint:true}).mtimeNs;
  const stamp=key();
  const peer=new Database(path);
  try {
    peer.exec("INSERT INTO entities(id,name,observations) VALUES('entity_second','Second','[]')");
    assert.equal(key(),stamp);assert(fs.statSync(path+'-wal').size>0);
    const next=await stats();
    assert.equal(next.entities.total,2);
    assert.equal(next.server.coverage.entity.total,2,'coverage missed committed WAL');
  } finally {peer.close()}
});
test('explicit-retry',async t=>{
  const {m,path,stats}=await fixture(t);
  await stats();
  m.db.close();m.db=null;
  fs.renameSync(path,path+'.saved');
  assert.equal(await m.openAfterClose('missing'),false);
  const down=m.dbDown;
  down.tries=9;down.nextAt=Date.now()+60000;
  let fatal=0;m.onFatal=()=>fatal++;
  let checks=0;
  const prepare=m.prepareSession.bind(m);
  m.prepareSession=async()=>{checks++;return prepare()};
  assert.equal(await m.walTick(),false);
  await assert.rejects(stats(),/db_missing/);
  assert.equal(checks,1,'explicit request must open immediately');
  assert.equal(fatal,0);assert.equal(m.dbDown.tries,9);
  fs.renameSync(path+'.saved',path);
  await Promise.all([stats(),stats()]);
  assert.equal(checks,2);assert.equal(m.dbDown,null);
});
test('sync-spawn-error',async()=>{
  const spawn=cp.spawn;
  try {
    cp.spawn=()=>{throw new Error('synchronous failure')};
    syncBuiltinESMExports();
    await assert.rejects(checkDbOpen('p',JSON.stringify([process.execPath]),new AbortController().signal),
       e=>e instanceof DbOpenCheckError&&e.code==='check_failed');
  } finally {cp.spawn=spawn;syncBuiltinESMExports()}
});
test('20s-budget',async()=>{
  // Observe the actual watchdog delay while reducing only the test's wall-clock time.
  let budget;
  const real=globalThis.setTimeout;
  try {
    globalThis.setTimeout=(f,n,...args)=>{budget=n;return real(f,10,...args)};
    await assert.rejects(checkDbOpen('p',JSON.stringify([process.execPath,'-e','setInterval(()=>{},500)']),new AbortController().signal),{code:'timeout'});
    assert.equal(budget,20000);
  } finally {globalThis.setTimeout=real}
});
test('weak-identity-retry-and-fold', async t=>{
  const {path,m,stats}=await fixture(t);
  const stat=fs.statSync;
  fs.statSync=(file,opts)=>{
    const st=stat(file,opts);
    if(st && file===path && opts?.bigint) st.ino=0n;
    return st;
  };
  t.after(()=>{fs.statSync=stat});
  await stats();
  assert.equal(m.tryIdleClose(),true);
  const announced=m.writeSeq;
  await stats();
  let tries=0;
  const result=await m.runWithIoRecovery('readGraph', async()=>{
    if(++tries===1)throw Object.assign(new Error('injected IOERR'),{code:'SQLITE_IOERR_READ'});
    return 'same';
  });
  assert.equal(result,'same');
  assert.equal(tries,2);
  assert(announced>0,'first write lost on close before scheduled checkpoint');
});

test('weak inode announces only after shutdown folds WAL', async t=>{
  const {path,m,stats}=await fixture(t);
  const stat=fs.statSync;
  fs.statSync=(file,opts)=>{
    const st=stat(file,opts);
    if(st && file===path && opts?.bigint) st.ino=0n;
    return st;
  };
  t.after(()=>{fs.statSync=stat});
  await stats();
  assert(m.checkpointWal());
  m.noteWrites();
  const base=m.writeSeq;
  const reader=new Database(path,{readonly:true});
  try {
    reader.exec('BEGIN; SELECT count(*) FROM entities');
    await m.dispatch('createEntities',()=>m.createEntities([{name:'Fold',entityType:'TEST',observations:[]}]));
    m.shuttingDown=true;
    assert.equal(m.checkpointWal(),false);
    m.noteWrites();
    const early=m.writeSeq;
    reader.exec('COMMIT');
    m.cleanup();
    assert.equal(early,base,'sequence bound to pre-checkpoint size/mtime');
    assert.equal(m.writeSeq,base+1);
    assert.equal(reader.prepare('SELECT count(*) FROM entities').pluck().get(),1);
    assert.equal(fs.statSync(path+'-wal').size,0);
  } finally {reader.close()}
});

test('deferred close uses the configured interval',async t=>{
  const {m,stats}=await fixture(t);
  await stats();
  m.db.exec('BEGIN');
  await delay(95);
  assert(m.db.inTransaction);
  m.db.exec('ROLLBACK');
  await delay(220);
  assert.equal(!!m.db,false,'close still deferred after four idle intervals');
});

test('default idle drains a scheduled backfill before releasing SQLite',async t=>{
  const {EmbeddingGate}=await import('../dist/src/embeddingGate.js');
  delete process.env.RAG_MEMORY_DB_IDLE_MS;
  const {m,path,stats}=await fixture(t);
  process.env.RAG_MEMORY_DB_IDLE_MS='50';
  await stats();
  await m.dispatch('createEntities',()=>m.createEntities([{name:'Queued',entityType:'TEST',observations:['pending']}]));
  let resume;
  const work=new Promise(resolve=>{resume=resolve});
  m.gate=new EmbeddingGate({mode:'lazy',loadModel:async()=>async()=>{
    await work;
    const vec=new Float32Array(1024); vec[0]=1;
    return vec;
  },onReady:()=>m.coordinator.kick()});
  m.embeddingsMode='lazy';
  await m.gate.start();
  m.coordinator.requestRepair();
  try {
    assert(m.coordinator.hasPendingWork);
    await delay(650);
    assert(m.db && m.coordinator.busy,'inference must keep the current handle');
    assert.equal(fs.statSync(path+'-wal').size,0,'200ms checkpoint did not run');
  } finally {resume()}
  await delay(640);
  assert.equal(!!m.db,false,'idle after scan');
  assert(m.lastSlotCheckAt>0 && !m.coordinator.repairRequested);
  const r=await stats();
  assert.equal(r.server.coverage.entity.verified,1);
});
