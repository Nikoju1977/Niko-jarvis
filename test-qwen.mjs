import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {MODEL,openModel,transfer,verify} from './qwen-store.js';
const noop = () => {};
const bytes = Buffer.from('GGUF-test-modele-local');
const spec = {url:MODEL.url, size:bytes.length, sha256:createHash('sha256').update(bytes).digest('hex')};
function file(initial = Buffer.alloc(0)) {
  let buf = Buffer.from(initial);
  return {
    getSize:()=>buf.length, truncate:n=>{buf = buf.subarray(0,n)}, flush:noop,
    write(block,{at}) {
      assert.equal(at,buf.length);
      const n = Math.min(7,block.length);
      buf = Buffer.concat([buf,block.subarray(0,n)]);
      return n;
    },
    read(block,{at}) {return buf.copy(block,0,at,at+block.length)}
  };
}
function check(f) {
  let hash;
  verify(f, spec, {
    init:()=>{hash=createHash('sha256')},
    update:b=>hash.update(b), digest:e=>hash.digest(e)
  }, noop);
}
test('interruption, écritures courtes et reprise exacte', async () => {
  const f=file();
  await assert.rejects(transfer(f,spec,async()=>new Response(bytes.subarray(0,8)),noop),/incomplet/);
  assert.equal(f.getSize(),8);
  await transfer(f,spec,async (url,opts)=>{
    assert.equal(opts.headers.Range,'bytes=8-');
    assert.equal(opts.credentials,'omit');
    return new Response(bytes.subarray(8),{status:206,headers:{'Content-Range':'bytes 8-21/22'}});
  },noop);
  check(f);
});
test('un serveur sans Range ne crée pas de doublon',async()=>{
  const f=file(bytes.subarray(0,9));
  await transfer(f,spec,async()=>new Response(bytes),noop);
  check(f);
});
test('un modèle complet charge hors connexion',async()=>{
  const f=file(bytes);
  await transfer(f,spec,()=>assert.fail('requête inutile'),noop);
  check(f);
});
test('rejet de fichiers corrompus même de longueur correcte',()=>{
  const f=file(Buffer.alloc(spec.size));
  assert.throws(()=>check(f),/endommagé/);
  assert.equal(f.getSize(),0);
});
test('le préfixe reste disponible sur erreur HTTP, HTML ou plage incohérente',async()=>{
  const f=file(bytes.subarray(0,7));
  for (const opt of [{status:403},{headers:{'Content-Type':'text/html'}},
    {status:206,headers:{'Content-Range':'bytes 0-21/22'}}]) {
    await assert.rejects(transfer(f,spec,async()=>new Response(bytes,opt),noop));
    assert.equal(f.getSize(),7);
  }
});
test('espace insuffisant avant transfert et fermeture du fichier',async()=>{
  let closed=false;
  await assert.rejects(openModel({
    getDirectory:async()=>({getFileHandle:async name=>{
      assert.equal(name,MODEL.name);
      return {createSyncAccessHandle:async()=>({...file(),close(){closed=true}})};
    }}),
    estimate:async()=>({usage:0,quota:100})
  },null,noop),/Stockage insuffisant/);
  assert.ok(closed);
});
test('refus du stockage privé absent sans chargement massif',async()=>{
  await assert.rejects(openModel({},null,noop),/Stockage privé/);
});
