// Demo videosu kaydedici (gerçek Gemini ile, canlı sitede).
// Kullanım: node e2e/demo.record.mjs
//  1) Açılan pencerede "demo" kullanıcısıyla giriş yap ve ⚙️ Ayarlar'dan KENDİ anahtarını gir.
//     (Bu adım kayda girmez; betik anahtarı görmez, yalnızca kaydedildiğini bekler.)
//  2) Betik ikinci bir pencerede aynı oturumla demoyu otomatik oynatır ve videoya kaydeder.
//  Çıktı: docs/demo/demo.webm (YouTube webm kabul eder)
import { chromium } from 'playwright';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';

const URL_ = process.env.DEMO_URL || 'https://elanurdogan.github.io/ai-native-tuval/';
const USER = 'demo';
const PASS = 'tuval2026';
const OUT = 'docs/demo';

const DRY = !!process.env.DEMO_DRY; // prova: Yerel mod, anahtarsız, görünmez pencere
const browser = await chromium.launch({ headless: DRY });

// --- 1. aşama: kullanıcı anahtarını kendisi girer (kayıt yok) ---
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 760 } });
const a = await ctxA.newPage();
await a.goto(URL_);
await a.fill('[data-testid=login-user]', USER);
await a.fill('[data-testid=login-pass]', PASS);
await a.click('[data-testid=login-submit]');
await a.click('[data-testid=btn-settings]');
await a.evaluate(() => {
  const n = document.createElement('div');
  n.textContent = '👉 Lütfen "LLM" seçili kalsın, API anahtarını gir ve Kaydet\'e bas. Demo kaydı ardından otomatik başlayacak.';
  n.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);background:#c2410c;color:#fff;padding:10px 16px;border-radius:10px;z-index:9999;font:600 15px system-ui';
  document.body.append(n);
});
if (DRY) await a.evaluate((u) => localStorage.setItem(`tuval:settings:${u}`, JSON.stringify({ mode: 'local', provider: 'gemini', apiKey: '', model: '' })), USER);
else console.log('Pencerede anahtarı girip Kaydet\'e bas…');
if (!DRY) await a.waitForFunction((u) => {
  const s = JSON.parse(localStorage.getItem(`tuval:settings:${u}`) || '{}');
  return !!s.apiKey && s.mode !== 'local';
}, USER, { timeout: 15 * 60 * 1000, polling: 500 });
// demo için tuvali boşalt
await a.evaluate((u) => localStorage.setItem(`tuval:canvas:${u}`, '{"widgets":[]}'), USER);
const state = await ctxA.storageState();
await ctxA.close();

// --- 2. aşama: kayıt ---
mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 760 }, storageState: state,
  recordVideo: { dir: OUT, size: { width: 1280, height: 760 } }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul',
});
const p = await ctx.newPage();
const wait = (ms) => p.waitForTimeout(ms);
async function caption(text) {
  await p.evaluate((t) => {
    let n = document.getElementById('demo-cap');
    if (!n) {
      n = document.createElement('div');
      n.id = 'demo-cap';
      n.style.cssText = 'position:fixed;top:64px;left:50%;transform:translateX(-50%);background:rgba(31,29,26,.88);color:#fff;padding:8px 16px;border-radius:999px;z-index:9999;font:600 15px system-ui;pointer-events:none';
      document.body.append(n);
    }
    n.textContent = t;
  }, text);
}
async function type(text) {
  await p.click('[data-testid=cmd-input]');
  await p.fill('[data-testid=cmd-input]', '');
  await p.type('[data-testid=cmd-input]', text, { delay: 35 });
  await wait(300);
  await p.click('[data-testid=cmd-send]');
}
async function askAndAnswer(text, answer) {
  console.log('>>', text, answer);
  for (let attempt = 0; attempt < 3; attempt++) {
    await type(text);
    const r = await Promise.race([
      p.waitForSelector('[data-testid=preview]:not([hidden])', { timeout: 45000 }).then(() => 'preview'),
      p.waitForSelector('[data-testid=toast-error]', { timeout: 45000 }).then(() => 'error'),
    ]);
    if (r === 'preview') {
      await wait(2200);
      await p.click(answer === 'yes' ? '[data-testid=preview-yes]' : '[data-testid=preview-no]');
      await wait(1500);
      return true;
    }
    console.warn('LLM hatası, tekrar deneniyor:', await p.locator('[data-testid=toast-error]').last().innerText());
    await p.locator('[data-testid=toast-error] .toast-x').last().click();
    await wait(4000);
  }
  throw new Error(`"${text}" 3 denemede de başarısız oldu`);
}
async function drag(fromLoc, dx, dy) {
  const b = await fromLoc.boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 30 });
  await p.mouse.up();
  await wait(1200);
}

await p.goto(URL_);
await caption('1) Giriş');
await wait(800);
await p.click('[data-testid=btn-logout]');
await wait(800);
await p.type('[data-testid=login-user]', USER, { delay: 60 });
await p.type('[data-testid=login-pass]', PASS, { delay: 60 });
await p.click('[data-testid=login-submit]');
await caption('2) Boş tuval: sayfada hiçbir kutu yok');
await wait(3000);

await caption('3) Niyetten kutu → "Saklayayım mı?" → Evet');
await askAndAnswer("15 Ocak saat 09:00'daki final sınavıma geri sayım koy", 'yes');
await askAndAnswer('Bugünkü yapılacaklarım: rapor yaz, spora git, annemi ara', 'yes');
await askAndAnswer('İstanbul hava durumu', 'yes');
await caption('4) Bir öneriyi reddet → Hayır');
await askAndAnswer('Tokyo saatini göster', 'no');
await wait(800);

await caption('5) Kutuyu taşı ve boyutlandır');
await drag(p.locator('[data-type=todo] .wh-title'), 0, 230);
const wx = p.locator('[data-type=weather]');
await wx.hover();
await wait(400);
await drag(wx.locator('.ui-resizable-se'), 180, 90);

await caption('6) Kutuyu iyileştir: "geri sayıma ilerleme çubuğu ekle"');
await askAndAnswer('geri sayıma ilerleme çubuğu ekle', 'yes');
await wait(1000);

await caption('7) Kutuyu sil');
const todo = p.locator('[data-type=todo]');
await todo.hover();
await wait(500);
await todo.locator('[data-testid=box-delete]').click();
await wait(900);
await todo.locator('[data-testid=box-delete]').click();
await wait(1500);

await caption('8) Sayfayı yenile → kutular yerinde ve aynı boyutta');
await wait(1500);
await p.reload();
await caption('8) Yenilendi: kutular yerinde ve aynı boyutta ✔');
await wait(4000);

const video = p.video();
await ctx.close();
await browser.close();
const src = await video.path();
const dest = `${OUT}/${DRY ? "demo-prova" : "demo"}.webm`;
rmSync(dest, { force: true });
renameSync(src, dest);
for (const f of readdirSync(OUT)) if (f.endsWith('.webm') && !f.startsWith("demo")) rmSync(`${OUT}/${f}`);
console.log('Video hazır:', dest);
