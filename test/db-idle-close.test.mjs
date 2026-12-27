import assert from 'node:assert/strict';
import { existsSync, statSync, renameSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { client, value } from './helpers/db-client.mjs';
import { probeExclusive } from './helpers/db-lock.mjs';

const dir=mkdtempSync(join(tmpdir(),'idle-'));
const path=join(dir,'db');
const wal=()=>existsSync(path+'-wal')?statSync(path+'-wal').size:0;
const c=client(path,{RAG_MEMORY_DB_IDLE_MS:undefined});
try {
  await c.init();
  value(await c.call());
  await sleep(4100);
  assert.equal(probeExclusive(path),'busy');
  await sleep(1300);
  assert.equal(probeExclusive(path),'free','default idle timeout');
  assert.equal(wal(),0);
  value(await c.call());
  await c.end();
  const disabled=client(path,{RAG_MEMORY_DB_IDLE_MS:'0'});
  try {
    await disabled.init();
    value(await disabled.call());
    await sleep(5300);
    assert.equal(probeExclusive(path),'busy');
  } finally { await disabled.end(); }
} finally { if(c.child.exitCode===null)c.child.kill(); }

process.env.RAG_MEMORY_DB_IDLE_MS='90';
process.env.DB_FILE_PATH=path;
process.env.RAG_MEMORY_NO_AUTOSTART='1';
const {RAGKnowledgeGraphManager:M,parseDbIdleMs}=await import('../dist/index.js');
for(const raw of ['-1','NaN','1.5','2147483648',''])assert.equal(parseDbIdleMs(raw),5000);
const m=new M();
const counts=[0,0,0,0,0];
for(const [i,k] of ['configureConnection','runMigrations','ensureCurrentProfile','startReconciliation','createCoordinator'].entries()){
  const fn=m[k].bind(m);
  m[k]=(...args)=>{counts[i]++;return fn(...args)};
}
const stats=()=>m.dispatch('getKnowledgeGraphStats',()=>m.getKnowledgeGraphStats());
const idle=async()=>{
  for(let i=0;i<150&&m.db;i++) await sleep(20);
  assert.equal(m.db,null,'still attached');
};
m.prepareRuntime({skipModel:true});
m.startWalKeeper(40);
try {
  await stats();
  const coord=m.coordinator,gate=m.gate,snap=coord.coverage();
  assert.deepEqual(counts,[1,1,1,1,1]);
  await idle();
  const firstCheck=m.lastSlotCheckAt;
  assert(firstCheck > 0, 'slot inspection must run before early close');
  await sleep(150);
  assert.equal(m.db,null);
  for(let i=2;i<=4;i++){
    await Promise.all([stats(),stats()]);
    assert.deepEqual(counts,[i,1,1,1,1]);
    assert.equal(m.gate,gate);
    assert.equal(m.coordinator,coord);
    assert.equal(coord.coverage(),snap);
    assert.equal(m.db.pragma('foreign_keys',{simple:true}),1);
    console.log('same file counts',counts);
    await idle();
  }
  assert.equal(m.lastSlotCheckAt,firstCheck,'no duplicate inspection');
  await stats();
  coord.requestRepair();
  await idle();
  assert(m.lastSlotCheckAt>firstCheck && !coord.repairRequested);
  const other=path+'.next';
  copyFileSync(path,other);
  const peer=new Database(other);
  peer.exec("UPDATE embedding_profiles SET id=77; INSERT INTO entities(id,name,observations) VALUES('entity_new','new','[]')");
  peer.close();
  renameSync(other,path);
  await Promise.all([stats(),stats()]);
  assert.deepEqual(counts,[6,2,2,2,2]);
  assert.equal(m.currentProfileId,77);
  assert.equal(m.coordinator.coverage().entity.total,1);
  assert.notEqual(m.coordinator,coord);
  console.log('replacement counts',counts);
  await idle();
  renameSync(path,other);
  await assert.rejects(stats(),/db_missing/);
  assert(!existsSync(path));
  renameSync(other,path);
  await stats();
  const handle=m.db;
  await m.dispatch('readGraph',async()=>{await sleep(160);assert.equal(m.db,handle)});
  m.db.exec('BEGIN');
  await sleep(200);
  assert.equal(m.db,handle);
  m.db.exec('ROLLBACK');
  await idle();
  await stats();
  const bg=m.coordinator;
  bg.scanning=true;
  await sleep(210);
  assert(m.db);
  bg.scanning=false;
  await idle();
  await stats();
  m.db.exec('CREATE TABLE lab(n); INSERT INTO lab VALUES(1)');
  assert(m.checkpointWal());
  const reader=spawn(process.execPath,['-e',`
    const d=new (require('better-sqlite3'))(process.argv[1]);
    d.exec('BEGIN; SELECT * FROM lab');
    console.log('reading');
    process.stdin.on('end',()=>{d.exec('COMMIT');d.close()}).resume();
  `,path],{stdio:['pipe','pipe','inherit']});
  const done=once(reader,'close');
  await m.dispatch('readGraph',async()=>{
    const result=await Promise.race([once(reader.stdout,'data'),done.then(()=>null)]);
    assert(result,'reader exited without acquiring a snapshot');
  });
  try {
    m.db.exec('INSERT INTO lab VALUES(2)');
    await sleep(280);
    assert(m.db && wal()>0);
  } finally {reader.stdin.end();await done}
  await idle();
  assert.equal(wal(),0);
  assert.equal(probeExclusive(path),'free');
  await stats();
  assert.equal(m.db.prepare('SELECT count(*) FROM lab').pluck().get(),2);
  await m.dispatch('rollbackMigration',()=>m.rollbackMigration(12));
  await idle();
  assert.equal((await m.dispatch('getMigrationStatus',()=>m.getMigrationStatus())).currentVersion,12);
  assert.equal((await m.dispatch('runMigrations',()=>m.runMigrations())).currentVersion,14);
  assert.equal(m.reopenCount,0);
  console.log('DB-IDLE-CLOSE OK');
} finally {m.cleanup();rmSync(dir,{recursive:true,force:true})}
