import assert from 'node:assert/strict';
import { copyFileSync, existsSync, renameSync } from 'node:fs';
import Database from 'better-sqlite3';
import { makeManager } from './helpers/engine-test-db.mjs';

const {manager:m,dbPath:path,cleanup}=await makeManager();
const io=()=>Object.assign(new Error('injected IOERR'),{code:'SQLITE_IOERR_READ'});
const problems=[];
try {
  m.db.exec("CREATE TABLE marker(label); INSERT INTO marker VALUES('original')");
  assert(m.checkpointWal());
  const next=path+'.next';
  copyFileSync(path,next);
  const other=new Database(next);
  other.exec("UPDATE marker SET label='replacement'");
  other.close();
  let resume;
  const waiting=new Promise(resolve=>{resume=resolve});
  const gate=m.gate;
  m.gate={isDisabled:false,canServe:false,ensureReady:()=>waiting};
  const old=m.db;
  const a=m.runWithIoRecovery('syncDocumentFromFile',()=>m.syncDocumentFromFile('dummy','same-id',{content:'old request'}));
  if(process.platform!=='win32') renameSync(next,path);
  let attempts=0;
  const b=await m.runWithIoRecovery('openNodes',async()=>{
    if(++attempts===1)throw io();
    return m.openNodes(['x']);
  }).catch(e=>e.code);
  if(m.db!==old || attempts!==1 || b!=='SQLITE_IOERR_READ')problems.push('handle replaced while A active');
  resume(false);
  await a.catch(e=>{ if(!String(e.code).startsWith('SQLITE_')) throw e; });
  m.gate=gate;
  assert.equal(m.reopenCount,1);
  if(process.platform!=='win32'){
    assert.equal(m.db.prepare('select label from marker').pluck().get(),'replacement');
    if(m.db.prepare('select count(*) from documents').pluck().get())problems.push('old request wrote to replacement');
  }

  // Even an external check that returns success must not recreate a missing file.
  m.db.close(); m.db=null;
  renameSync(path,path+'.saved');
  await m.openAfterClose('test-missing');
  if(existsSync(path))problems.push('missing file recreated');
  assert.deepEqual(problems,[]);
  renameSync(path+'.saved',path);
  process.env.RAG_MEMORY_DB_OPEN_CHECK=JSON.stringify([process.execPath,'-e','process.exit(1)']);
  assert.equal(await m.openAfterClose('test-refused'),false);
  assert.equal(m.db,null);
  delete process.env.RAG_MEMORY_DB_OPEN_CHECK;
  assert.equal(await m.openAfterClose('restored'),true);
  const held=m.db;
  let unblock;
  const active=m.runWithIoRecovery('readGraph',()=>new Promise(r=>{unblock=r}));
  await Promise.all(['readGraph','openNodes'].map(name=>assert.rejects(m.runWithIoRecovery(name,async()=>{throw io()}),/IOERR/)));
  assert.equal(m.db,held);
  const n=m.reopenCount;
  unblock();
  await active;
  assert.equal(m.reopenCount,n+1);
  console.log('DB-REOPEN-RACE OK');
} finally {cleanup()}

