import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd();
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{try{const path=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname.replace(/\/$/,'/index.html'));if(!path.startsWith(root+'/'))throw Error('path');const data=await readFile(path);res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'});res.end(data)}catch{res.writeHead(404);res.end('Not found')}});
await new Promise(r=>server.listen(8765,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let context;
try{
context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true,acceptDownloads:true});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());const url='http://127.0.0.1:8765/';
const wait=async(id,t,timeout=20000)=>page.locator(id).filter({hasText:t}).waitFor({timeout});
await page.goto(url);await wait('#status','Prêt');await wait('#offline','Interface hors ligne prête');
assert.equal(await page.locator('#agent option').count(),12);
await page.locator('[data-tab=mem]').click();await page.locator('#noteTitle').fill('Montage');await page.locator('#noteText').fill('Cinéma : montage avec raccord de mouvement.');await page.locator('#noteSave').click();await wait('#notes','Montage');
await page.locator('#importNote').setInputFiles({name:'cours.txt',mimeType:'text/plain',buffer:Buffer.from('Apprendre le cadrage')});await wait('#notes','cours.txt');
await page.locator('[data-tab=chat]').click();await page.locator('#question').fill('cinéma montage');await page.locator('#send').click();await wait('#answer','raccord de mouvement');await page.locator('#correction').fill('Préciser le sens du raccord.');await page.locator('#correct').click();await wait('#status','Correction conservée');
await page.locator('[data-tab=learning]').click();for(let i=0;i<7;i++){await page.locator('#learn').click();await page.waitForFunction(n=>document.querySelectorAll('#skills article').length===n,i+1);}
assert.equal(await page.locator('#skills article').count(),7);
await page.locator('#skillSelect').selectOption('Normaliser');await page.locator('#skillInput').fill('  NIKO    JARVIS ');await page.locator('#runSkill').click();await wait('#skillOutput','niko jarvis');await page.locator('#exam').click();await wait('#exams','16/16');
await page.locator('[data-tab=settings]').click();const dl=page.waitForEvent('download');await page.locator('#export').click();const download=await dl;assert.equal(download.suggestedFilename(),'niko-jarvis-memoire.json');const saved=await download.path();assert.ok(saved);
await page.locator('#reset').click();await wait('#counts','0 notes');await page.locator('#restore').setInputFiles(saved);await wait('#counts','2 notes');
await page.reload();await wait('#counts','7/7 skills');await wait('#offline','Interface hors ligne prête');await context.setOffline(true);await page.reload();await wait('#counts','7/7 skills');await page.locator('[data-tab=learning]').click();await page.locator('#skillSelect').selectOption('Inverser');await page.locator('#skillInput').fill('abc');await page.locator('#runSkill').click();await wait('#skillOutput','cba');await context.setOffline(false);
assert.deepEqual(errors,[]);console.log('PASS navigateur mobile simulé : interface, 12 agents, import, recherche, correction, 7 skills, examen, sauvegarde/restauration, redémarrage, hors ligne.');
if(process.env.REAL_MODEL==='1'){
  context.on('response', r => {
    if(r.status() === 206) console.log('Reprise HTTP 206', r.headers()['content-range'] || 'plage partielle');
  });
  page.on('console',m=>{ if(m.type()==='error') console.log('Console',m.text().slice(0,200)) });
  page.on('requestfailed',r=>console.log('Requête interrompue',r.url().split('?')[0].slice(0,135)));
  page.on('crash',()=>console.error('Chrome a fermé la page.'));
  const modelState = async (target=page) => target.locator('#modelInfo').textContent();
  async function load(button='#load') {
    if (button) await page.locator(button).click();
    await page.waitForFunction(()=>/Qwen chargé|indisponible/.test(document.querySelector('#engine').textContent),null,{timeout:480000});
    console.log('Chargement',await modelState());
    assert.match(await page.locator('#engine').textContent(),/Qwen chargé/);
  }
  async function ask() {
    await page.locator('[data-tab=chat]').click();
    await page.locator('#question').fill('Réponds uniquement par le mot BONJOUR.');
    const n=await page.locator('#history article').count();
    await page.locator('#send').click();
    await page.waitForFunction(n=>document.querySelectorAll('#history article').length>n ||
        document.querySelector('#status').textContent.includes('Erreur'),n,{timeout:240000});
    assert.match(await page.locator('#engine').textContent(),/réponse locale reçue/);
    const answer=await page.locator('#answer').textContent();
    assert.ok(answer.trim().length>0);
    console.log('PASS inférence Qwen GGUF réelle',answer.slice(0,110));
    await page.locator('[data-tab=settings]').click();
    await page.locator('#stop').click();
    await wait('#engine','Moteur arrêté');
  }
  await page.locator('[data-tab=settings]').click();
  assert.equal(await page.locator('#device').inputValue(),'wasm');
  await page.locator('#load').click();
  await page.waitForFunction(()=>document.querySelector('#progress').value>1 ||
    document.querySelector('#engine').textContent.includes('indisponible'),null,{timeout:120000});
  console.log('Avant interruption',await modelState());
  assert.ok(await page.locator('#stop').isVisible());
  await page.locator('#stop').click();
  await wait('#engine','Moteur arrêté');
  await wait('#load','Reprendre');
  await page.reload();
  await page.locator('[data-tab=settings]').click();
  await wait('#load','Reprendre');
  console.log('PASS interruption et réouverture',await page.locator('#fileState').textContent());
  // Reload in mid-transfer, without clicking Stop. No engine should restart by itself.
  await page.locator('#load').click();
  await page.waitForFunction(()=>document.querySelector('#progress').value>0 ||
    document.querySelector('#engine').textContent.includes('indisponible'),null,{timeout:60000});
  assert.ok(await page.locator('#stop').isVisible(),await modelState());
  await page.reload();
  await wait('#modelInfo','Étape interrompue');
  await wait('#load','Reprendre');
  assert.ok(await page.locator('#stop').isHidden());
  console.log('PASS réouverture après interruption sans arrêt', await modelState());
  const currentSize = () => page.evaluate(async () => {
    const {savedBytes}=await import('./qwen-store.js?v=1.1.2');
    return await savedBytes(navigator.storage);
  });
  const savedSize=await currentSize();
  assert.ok(savedSize>0 && savedSize<397808192);
  const savedProgress=Math.floor(savedSize/1e6)+' Mo sur 398 Mo enregistrés';
  assert.equal(await page.locator('#fileState').textContent(),savedProgress);
  await page.locator('#otherWays summary').click();
  await page.locator('#localGguf').setInputFiles({name:'invalid.gguf',mimeType:'application/octet-stream',buffer:Buffer.from('empty')});
  await wait('#modelInfo','Taille incorrecte');
  await load('#temporary');
  await wait('#fileState','session temporaire');
  await ask();
  await wait('#fileState',savedProgress);
  assert.equal(await currentSize(),savedSize);
  console.log('PASS session temporaire vérifiée, fichier partiel conservé');
  await load();
  const second=await context.newPage();
  second.on('dialog',d=>d.accept());
  await second.goto(url+'#qwen');
  await second.locator('#load').click();
  await second.locator('#modelInfo').filter({hasText:'autre onglet'}).waitFor({timeout:20000});
  await second.close();
  console.log('PASS un seul moteur entre deux onglets');
  await ask();
  await context.setOffline(true);
  await page.evaluate(()=>sessionStorage.setItem('niko-jarvis-pwa-v1-qwen-stage','Démarrage de Qwen'));
  await page.reload();
  await wait('#counts','7/7 skills');
  await page.locator('[data-tab=settings]').click();
  assert.equal(await page.locator('#device').inputValue(),'minimal');
  await load();
  await ask();
  console.log('PASS redémarrage et réponse hors ligne en mode minimal, notes préservées.');
  await page.locator('#otherWays summary').click();
  // Choose the already verified file as the test fixture, offline, without
  // sending its contents to Playwright or downloading a second copy.
  await page.evaluate(async () => {
    const {MODEL}=await import('./qwen-store.js?v=1.1.2');
    const dir=await navigator.storage.getDirectory();
    const file=await (await dir.getFileHandle(MODEL.name)).getFile();
    const transfer=new DataTransfer();
    transfer.items.add(file);
    const input=document.querySelector('#localGguf');
    input.files=transfer.files;
    input.dispatchEvent(new Event('change'));
  });
  await load(null);
  await wait('#fileState','fichier personnel');
  await ask();
  await wait('#counts','2 notes');
  console.log('PASS inférence depuis un fichier GGUF ouvert hors ligne');
  assert.deepEqual(errors,[]);
}
}finally{await context?.close();await browser.close();await new Promise(r=>server.close(r));}