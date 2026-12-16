// Run only on a fresh Android emulator in CI. The model and runtime are real.
import { _android as android } from 'playwright';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
const adb = (...args) => execFileSync('adb', args, {encoding:'utf8',timeout:15000}).trim();
const [device] = await android.devices();
assert.ok(device && device.serial().startsWith('emulator-'), 'An isolated emulator is required');
assert.equal(adb('shell','getprop','ro.build.version.sdk'),'33');
device.setDefaultTimeout(45000);
let context, page, pulse;
const samples = () => {
  const procs=adb('shell','ps','-A','-o','RSS,NAME').split('\n').filter(l=>l.includes('com.android.chrome'));
  console.log('Chrome RSS max process (KiB)', Math.max(0,...procs.map(l=>parseInt(l.trim()))));
};
const state=()=>page.evaluate(()=>['engine','fileState','modelInfo','status'].map(id=>document.getElementById(id)?.textContent).join(' | '));
const wait = (selector,hasText,timeout=40000)=>page.locator(selector).filter({hasText}).waitFor({timeout});
async function load() {
  await page.locator('#load').click();
  await wait('#engine',/Qwen chargé|indisponible/,200000);
  console.log('Qwen',await state());
  assert.match(await page.locator('#engine').textContent(),/Qwen chargé/);
  samples();
}
async function generate(offline) {
  await page.locator('[data-tab=chat]').click();
  await page.locator('#question').fill('Réponds uniquement par le mot BONJOUR.');
  const n=await page.locator('#history article').count();
  await page.locator('#send').click();
  await page.waitForFunction(count=>document.querySelectorAll('#history article').length>count ||
    document.getElementById('status').textContent.includes('Erreur'), n, {timeout:140000});
  assert.match(await page.locator('#engine').textContent(),/réponse locale reçue/);
  const a=await page.locator('#answer').textContent();
  assert.ok(a.trim().length);
  console.log('PASS Qwen on Android 13',offline?'offline':'online',a.slice(0,100));
  samples();
  await page.locator('[data-tab=settings]').click();
  await page.locator('#stop').click();
  await wait('#engine','Moteur arrêté');
}
try {
  context=await device.launchBrowser({args:['--no-first-run','--disable-fre','--disable-default-apps']});
  context.setDefaultTimeout(40000);
  page=await context.newPage();
  const errors=[];
  page.on('crash',()=>console.error('Android renderer crashed'));
  page.on('dialog',d=>d.type()==='confirm' ? d.accept() : d.dismiss());
  page.on('pageerror',e=>{errors.push(e.message);console.error('Page error',e.message.slice(0,180))});
  page.on('console',m=>{ if(m.type()==='error') console.log('Console',m.text().slice(0,180)) });
  context.on('requestfailed',r=>console.log('Request failed',new URL(r.url()).hostname,r.failure()?.errorText));
  context.on('response',r=>{if(r.status()===206)console.log('Resume HTTP 206',r.headers()['content-range'])});
  await page.goto('http://127.0.0.1:8765/#qwen');
  console.log('Browser',await page.evaluate(async () => ({
    agent:navigator.userAgent,mem:navigator.deviceMemory,viewport:innerWidth,version:document.querySelector('footer')?.textContent,
    storage:await navigator.storage.estimate(),opfs:!!navigator.storage.getDirectory,locks:!!navigator.locks
  })));
  await wait('#offline','Interface hors ligne prête');
  await page.locator('#device').selectOption('minimal');
  pulse=setInterval(async()=>{try{console.log('Progress',await state());samples()}catch{}},15000);
  await page.locator('#load').click();
  await page.waitForFunction(()=>document.querySelector('#progress').value>1 ||
    document.querySelector('#engine').textContent.includes('indisponible'),null,{timeout:100000});
  console.log('Before interruption',await state());
  assert.ok(await page.locator('#stop').isVisible(),await state());
  await page.locator('#stop').click();
  await wait('#load','Reprendre');
  await page.reload();
  await wait('#load','Reprendre');
  console.log('PASS persisted partial download',await state());
  await page.locator('#device').selectOption('minimal');
  await load();
  await generate(false);
  await context.setOffline(true);
  await page.reload();
  await wait('#fileState','398 Mo sur cet appareil');
  await page.locator('#device').selectOption('minimal');
  await load();
  await generate(true);
  assert.deepEqual(errors,[]);
} catch(e) {
  if (page && !page.isClosed()) {console.log('Last state',await state().catch(()=>'(no page)'));samples()}
  throw e;
} finally {
  clearInterval(pulse);
  await context?.close().catch(()=>{});
  await device.close().catch(()=>{});
}
