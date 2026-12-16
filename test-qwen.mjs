import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {MODEL,openModel,transfer,verify,withModelLock,verifyBlob,sessionFile} from './qwen-store.js';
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
test('la reprise attend la libération du moteur précédent',async()=>{
  let started=0;
  await withModelLock({async request(key, options, take) {
    assert.equal(key,'niko-jarvis-qwen');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.ifAvailable,undefined);
    await new Promise(r=>setTimeout(r,20));
    assert.equal(started,0);
    await take();
    assert.equal(options.signal.aborted,false);
  }},async()=>{started++;});
  assert.equal(started,1);
});
test('un autre onglet actif ne peut pas lancer un second moteur',async()=>{
  await assert.rejects(withModelLock({request:(_, {signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason));
  })},()=>assert.fail('second moteur démarré'),20),/autre onglet/);
});
test('la fermeture différée du fichier ne bloque pas la reprise',async()=>{
  let attempts=0;
  const entry={async createSyncAccessHandle(){
    if(++attempts === 1) throw new DOMException('Encore actif','NoModificationAllowedError');
    return {...file(),close:noop};
  }};
  await assert.rejects(openModel({
    getDirectory:async()=>({getFileHandle:async()=>entry}),
    estimate:async()=>({usage:0,quota:100})
  },null,noop),/Stockage insuffisant/);
  assert.equal(attempts,2);
});
function hasher(){
  let hash;
  return {init(){hash=createHash('sha256')},update:b=>hash.update(b),digest:format=>hash.digest(format)};
}
test('stockage saturé, reprise temporaire sans modifier le début enregistré',async()=>{
  const prefix=new Blob([bytes.subarray(0,8)]);
  const session=await sessionFile(prefix,spec,async(url,options)=>{
    assert.equal(options.headers.Range,'bytes=8-');
    return new Response(bytes.subarray(8),{status:206,headers:{'Content-Range':'bytes 8-21/22'}});
  },noop);
  assert.equal(await verifyBlob(session,spec,hasher(),noop),session);
  assert.equal(prefix.size,8);
});
test('session sur serveur sans Range et stockage privé absent',async()=>{
  for(const prefix of [new Blob([bytes.subarray(0,3)]),undefined]){
    const session=await sessionFile(prefix,spec,async()=>new Response(bytes),noop);
    await verifyBlob(session,spec,hasher(),noop);
  }
});
test('la copie locale complète évite toute requête de modèle',async()=>{
  const copy=new Blob([bytes]);
  const session=await sessionFile(copy,spec,()=>assert.fail('modèle déjà présent'),noop);
  assert.equal(session,copy);
});
test('fichier local incorrect refusé sans modification',async()=>{
  const copy=new Blob([Buffer.alloc(spec.size)]);
  await assert.rejects(verifyBlob(copy,spec,hasher(),noop),/Empreinte incorrecte/);
  assert.equal(copy.size,spec.size);
  await assert.rejects(verifyBlob(new Blob(),spec,hasher(),noop),/Taille incorrecte/);
});
test('la lecture d’un fichier local respecte la limite de 1 Mio par bloc',async()=>{
  const data=Buffer.alloc(3*1024*1024+1024,65);
  const local={size:data.length,sha256:createHash('sha256').update(data).digest('hex')};
  let blocks=0;
  const file={size:data.length,slice(a,b){blocks++; assert.ok(b-a<=1024*1024);return new Blob([data.subarray(a,b)])}};
  await verifyBlob(file,local,hasher(),noop);
  assert.equal(blocks,4);
});
test('session temporaire tronquée ou trop grande refusée',async()=>{
  for(const value of [bytes.subarray(0,10),Buffer.concat([bytes,bytes])]){
    await assert.rejects(sessionFile(null,spec,async()=>new Response(value),noop));
  }
});
