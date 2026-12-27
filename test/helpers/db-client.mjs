import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
export function client(path, vars={}, entry=fileURLToPath(new URL('../../dist/index.js',import.meta.url))) {
  const env = {...process.env, DB_FILE_PATH:path, RAG_MEMORY_EMBEDDINGS:'off', ...vars};
  delete env.RAG_MEMORY_NO_AUTOSTART;
  const child = spawn(process.execPath,[entry],{env});
  const closed = once(child,'close');
  const pending = new Map();
  let id=0, err='';
  child.stderr.on('data', b=>{err+=b});
  const lines=createInterface({input:child.stdout});
  lines.on('line', l=>{
    const r=JSON.parse(l);
    if (r.id===undefined) return;
    assert(pending.has(r.id), 'unexpected reply '+l.slice(0,120));
    pending.get(r.id)(r);
    pending.delete(r.id);
  });
  const write = msg=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');
  function ask(method,params) {
    const key=id++;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error(method+' timeout '+err.slice(-500))),20000);
      pending.set(key,r=>{clearTimeout(timer);resolve(r)});
      write({id:key,method,params});
    });
  }
  const call=(name='getKnowledgeGraphStats',args={})=>ask('tools/call',{name,arguments:args});
  async function init() {
    const r=await ask('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'test',version:'1'}});
    assert.ok(r.result?.serverInfo);
    write({method:'notifications/initialized'});
  }
  async function end(){
    if(!child.stdin.writableEnded)child.stdin.end();
    assert.deepEqual(await closed,[0,null],err.slice(-500));
  }
  return {child,ask,call,init,end,get err(){return err}};
}
export function value(reply) {
  assert.ok(reply.result && !reply.result.isError,JSON.stringify(reply).slice(0,500));
  return JSON.parse(reply.result.content[0].text);
}

