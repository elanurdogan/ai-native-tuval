import { test, expect } from '@playwright/test';
import { mockGemini, goldenResponder, mockWeather, login, setApiKey, ask, savedCanvas, golden } from './helpers.js';

const G = Object.fromEntries(golden.cases.map((c) => [c.id, c]));

test.beforeEach(async ({ page }) => {
  await mockWeather(page);
});

test('Z1+Z2: giriş, boş tuval ve kullanıcıya özel tuval', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('login-submit')).toBeVisible();
  await page.getByTestId('login-user').fill('a b');
  await page.getByTestId('login-pass').fill('test1234');
  await page.getByTestId('login-submit').click();
  await expect(page.locator('#login-error')).toContainText('3-30');

  await login(page, 'ela');
  await expect(page.getByTestId('empty-hint')).toBeVisible();
  await expect(page.getByTestId('box')).toHaveCount(0);

  // ela bir kutu ekler (yerel mod), sonra başka bir kullanıcı kendi boş tuvalini görür
  await page.getByTestId('btn-settings').click();
  await page.locator('input[name=mode][value=local]').check();
  await page.getByTestId('set-save').click();
  await ask(page, 'Not al: sadece ela görsün');
  await page.getByTestId('preview-yes').click();
  await expect(page.getByTestId('box')).toHaveCount(1);

  await page.getByTestId('btn-logout').click();
  await login(page, 'baska', 'sifre99');
  await expect(page.getByTestId('box')).toHaveCount(0);
  await expect(page.getByTestId('empty-hint')).toBeVisible();

  // yanlış şifre reddedilir
  await page.getByTestId('btn-logout').click();
  await page.getByTestId('login-user').fill('ela');
  await page.getByTestId('login-pass').fill('yanlis');
  await page.getByTestId('login-submit').click();
  await expect(page.locator('#login-error')).toContainText('Şifre yanlış');
});

test('Z1: sayfayı yenilemeden çıkış → giriş sonrası tuval çalışır (regresyon)', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await login(page, 'ela');
  await page.getByTestId('btn-settings').click();
  await page.locator('input[name=mode][value=local]').check();
  await page.getByTestId('set-save').click();
  await ask(page, 'Not al: birinci oturum');
  await page.getByTestId('preview-yes').click();
  // aynı sayfada (goto/reload olmadan) çıkış ve tekrar giriş
  await page.getByTestId('btn-logout').click();
  await page.getByTestId('login-user').fill('ela');
  await page.getByTestId('login-pass').fill('test1234');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('box')).toHaveCount(1);
  await ask(page, 'Tokyo saatini göster');
  await page.getByTestId('preview-yes').click();
  await expect(page.getByTestId('preview')).toBeHidden();
  await expect(page.getByTestId('box')).toHaveCount(2);
  // başka kullanıcıya geçişte önceki kutular görünmez
  await page.getByTestId('btn-logout').click();
  await page.getByTestId('login-user').fill('baska');
  await page.getByTestId('login-pass').fill('sifre99');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('box')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('Z3+Z4: niyetten kutu, önizleme, Hayır ve Evet', async ({ page }) => {
  const calls = await mockGemini(page, goldenResponder);
  await login(page);
  await setApiKey(page);

  await ask(page, G.g01.intent);
  await expect(page.locator('#preview-q')).toHaveText('Saklayayım mı?');
  await expect(page.getByTestId('preview')).toContainText('Final');
  await expect(page.getByTestId('preview')).not.toContainText('null');
  await page.getByTestId('preview-no').click();
  await expect(page.getByTestId('preview')).toBeHidden();
  await expect(page.getByTestId('box')).toHaveCount(0);
  expect((await savedCanvas(page)).widgets).toHaveLength(0);

  await ask(page, G.g01.intent);
  await page.getByTestId('preview-yes').click();
  await expect(page.getByTestId('box')).toHaveCount(1);
  await expect(page.locator('[data-type=countdown]')).toContainText('gün');
  expect(calls[0].body.generationConfig.temperature).toBe(0);
  // model tuvaldeki kutuları görür (bağlam)
  await ask(page, G.g03.intent);
  expect(calls.at(-1).body.contents[0].parts[0].text).toContain('"type":"countdown"');
  await page.getByTestId('preview-yes').click();
  await expect(page.getByTestId('box')).toHaveCount(2);
});

test('Z5+Z7: taşı, boyutlandır, yenile ve yerinde kalsın', async ({ page }) => {
  await mockGemini(page, goldenResponder);
  await login(page);
  await setApiKey(page);
  for (const id of ['g02', 'g04']) { await ask(page, G[id].intent); await page.getByTestId('preview-yes').click(); }
  await expect(page.getByTestId('box')).toHaveCount(2);

  const before = await savedCanvas(page);
  const todo = page.locator('[data-type=todo]');
  const title = todo.locator('.wh-title');
  const tb = await title.boundingBox();
  await page.mouse.move(tb.x + 20, tb.y + 10);
  await page.mouse.down();
  await page.mouse.move(tb.x + 300, tb.y + 260, { steps: 15 });
  await page.mouse.up();

  await todo.hover();
  const handle = todo.locator('.ui-resizable-se');
  const hb = await handle.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + 220, hb.y + 120, { steps: 15 });
  await page.mouse.up();

  await expect.poll(async () => {
    const w = (await savedCanvas(page)).widgets.find((x) => x.def.type === 'todo');
    const b = before.widgets.find((x) => x.def.type === 'todo');
    return w.x !== b.x || w.y !== b.y;
  }).toBe(true);
  const after = await savedCanvas(page);
  const t1 = after.widgets.find((x) => x.def.type === 'todo');
  const t0 = before.widgets.find((x) => x.def.type === 'todo');
  expect(t1.w).toBeGreaterThan(t0.w);

  // todo maddesini işaretle → kalıcı
  await todo.locator('input[type=checkbox]').first().check();

  await page.reload();
  await expect(page.getByTestId('box')).toHaveCount(2);
  const reloaded = await savedCanvas(page);
  const t2 = reloaded.widgets.find((x) => x.def.type === 'todo');
  expect({ x: t2.x, y: t2.y, w: t2.w, h: t2.h }).toEqual({ x: t1.x, y: t1.y, w: t1.w, h: t1.h });
  expect(t2.def.items[0].done).toBe(true);
  // DOM'daki gridstack konumu da aynı
  const el = page.locator('[data-type=todo]');
  await expect(el).toHaveAttribute('gs-x', String(t1.x));
  await expect(el).toHaveAttribute('gs-w', String(t1.w));

  // çıkış + tekrar giriş → hâlâ aynı
  await page.getByTestId('btn-logout').click();
  await login(page);
  await expect(page.locator('[data-type=todo]')).toHaveAttribute('gs-y', String(t1.y));
});

test('Z6: yeni istekle iyileştir, komutla ve butonla sil', async ({ page }) => {
  await mockGemini(page, (req, full) => {
    if (req.includes('ilerleme')) {
      const id = full.match(/"id":"(w[^"]+)"/)[1];
      return { action: 'update', targetId: id, widget: { ...G.g01.expected, progress: true, start: '2026-12-01T09:00', w: 4 }, message: 'İlerleme çubuğu ekledim.' };
    }
    if (req.includes('sil')) {
      const id = [...full.matchAll(/\{"id":"(w[^"]+)","type":"weather"/g)][0][1];
      return { action: 'delete', targetId: id, message: 'Hava durumu kutusunu siliyorum.' };
    }
    return goldenResponder(req);
  });
  await login(page);
  await setApiKey(page);
  for (const id of ['g01', 'g03', 'g05']) { await ask(page, G[id].intent); await page.getByTestId('preview-yes').click(); }
  await expect(page.getByTestId('box')).toHaveCount(3);

  await ask(page, 'geri sayıma ilerleme çubuğu ekle');
  await expect(page.locator('#preview-q')).toHaveText('Bu değişikliği saklayayım mı?');
  await expect(page.getByTestId('preview')).toContainText('Yeni hâli');
  await page.getByTestId('preview-yes').click();
  await expect(page.locator('[data-type=countdown] .progress')).toBeVisible();
  await expect(page.locator('[data-type=countdown]')).toHaveAttribute('gs-w', '4');

  await ask(page, 'hava durumu kutusunu sil');
  await expect(page.locator('#preview-q')).toHaveText('Bu kutuyu sileyim mi?');
  await page.getByTestId('preview-yes').click();
  await expect(page.locator('[data-type=weather]')).toHaveCount(0);

  const note = page.locator('[data-type=note]');
  await note.hover();
  await note.getByTestId('box-delete').click();
  await expect(note.getByTestId('box-delete')).toHaveText('Sil?');
  await note.getByTestId('box-delete').click();
  await expect(page.getByTestId('box')).toHaveCount(1);
  expect((await savedCanvas(page)).widgets).toHaveLength(1);
});

test('Z9: API hatası, bozuk çıktı, şema dışı kutu ve zaman aşımı sayfayı çökertmez', async ({ page }) => {
  const queue = [
    { __status: 500, body: 'boom' },
    { __status: 429, body: 'quota' },
    // geçersiz yanıtlar ikişer kez: uygulama bir kez "düzelt" isteği gönderir, ikinci de geçersizse hata gösterir
    'bu bir JSON değil', 'yine JSON değil',
    { action: 'create', widget: { type: 'iframe', title: '<script>alert(1)</script>' } },
    { action: 'create', widget: { type: 'iframe', title: '<script>alert(1)</script>' } },
    { action: 'create', widget: { type: 'link', title: 'x', links: [{ label: 'kötü', url: 'javascript:alert(1)' }] } },
    { action: 'create', widget: { type: 'link', title: 'x', links: [{ label: 'kötü', url: 'javascript:alert(1)' }] } },
  ];
  await mockGemini(page, () => queue.shift() ?? goldenResponder('x'));
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e));
  await login(page);
  await setApiKey(page);

  const expectations = [/sunucu hatası/, /Kota/, /bozuk/, /şemaya uymayan/, /şemaya uymayan/];
  for (const re of expectations) {
    await page.getByTestId('cmd-input').fill('bir şey yap');
    await page.getByTestId('cmd-send').click();
    const t = page.getByTestId('toast-error').last();
    await expect(t).toContainText(re);
    await t.locator('.toast-x').click();
    await expect(page.getByTestId('preview')).toBeHidden();
  }
  await expect(page.getByTestId('box')).toHaveCount(0);

  // hata sonrası "Yerel modla dene" ile kurtarma
  queue.push({ __status: 502, body: 'down' });
  await page.getByTestId('cmd-input').fill('İstanbul hava durumu');
  await page.getByTestId('cmd-send').click();
  await page.getByTestId('toast-error').last().getByRole('button', { name: 'Yerel modla dene' }).click();
  await page.getByTestId('preview-yes').click();
  await expect(page.locator('[data-type=weather]')).toContainText('9°C');

  // anahtarsız → anlaşılır mesaj
  await page.getByTestId('btn-settings').click();
  await page.getByTestId('set-key').fill('');
  await page.getByTestId('set-save').click();
  await page.getByTestId('cmd-input').fill('Tokyo saatini göster');
  await page.getByTestId('cmd-send').click();
  await expect(page.getByTestId('toast-error').last()).toContainText('API anahtarı yok');
  expect(pageErrors).toEqual([]);
});

test('Z9: zaman aşımında da sayfa ayakta kalır', async ({ page }) => {
  await page.route('https://generativelanguage.googleapis.com/**', () => { /* hiç yanıt verme */ });
  await login(page);
  await setApiKey(page);
  await page.clock.install();
  await page.getByTestId('cmd-input').fill('Tokyo saatini göster');
  await page.getByTestId('cmd-send').click();
  await page.clock.runFor(21000);
  await expect(page.getByTestId('toast-error').last()).toContainText('zaman aşımı');
  await expect(page.getByTestId('cmd-send')).toBeEnabled();
});

// ---------- Ekran görüntüsü (snapshot) testi: sabit bir tuval durumu ----------
const FIXED = '2026-12-24T12:00:00+03:00';
const fullCanvas = {
  widgets: [
    { id: 'w1', x: 0, y: 0, w: 4, h: 2, def: { ...G.g01.expected, w: 4, progress: true, start: '2026-12-01T09:00' } },
    { id: 'w2', x: 4, y: 0, w: 3, h: 3, def: { ...G.g02.expected, items: [{ text: 'rapor yaz', done: true }, { text: 'spora git', done: false }, { text: 'annemi ara', done: false }] } },
    { id: 'w3', x: 7, y: 0, w: 3, h: 2, def: G.g03.expected },
    { id: 'w4', x: 10, y: 0, w: 2, h: 2, def: G.g04.expected },
    { id: 'w5', x: 0, y: 2, w: 4, h: 3, def: G.g07.expected },
    { id: 'w6', x: 7, y: 2, w: 3, h: 2, def: G.g06.expected },
    { id: 'w7', x: 4, y: 3, w: 3, h: 2, def: G.g05.expected },
  ],
};

async function seed(page, canvas) {
  await page.addInitScript((c) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('tuval:users', JSON.stringify({ ela: { salt: 's', hash: 'h' } }));
    localStorage.setItem('tuval:session', 'ela');
    localStorage.setItem('tuval:settings:ela', JSON.stringify({ mode: 'llm', provider: 'gemini', apiKey: 'x', model: '' }));
    localStorage.setItem('tuval:canvas:ela', JSON.stringify(c));
  }, canvas);
}

test('snapshot: boş tuval', async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
  await seed(page, { widgets: [] });
  await page.goto('./');
  await expect(page.getByTestId('empty-hint')).toBeVisible();
  await expect(page).toHaveScreenshot('bos-tuval.png');
  await page.screenshot({ path: 'docs/screenshots/01-bos-tuval.png' });
});

test('snapshot: 7 kutulu dolu tuval', async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
  await seed(page, fullCanvas);
  await page.goto('./');
  await expect(page.getByTestId('box')).toHaveCount(7);
  await expect(page.locator('[data-type=weather]')).toContainText('9°C');
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot('dolu-tuval.png');
  await page.screenshot({ path: 'docs/screenshots/03-dolu-tuval.png' });
});

test('ekran görüntüsü: önizleme ve giriş (README için)', async ({ page }) => {
  await page.clock.setFixedTime(new Date(FIXED));
  await page.goto('./');
  await page.screenshot({ path: 'docs/screenshots/00-giris.png' });
  await mockGemini(page, goldenResponder);
  await page.getByTestId('login-user').fill('ela');
  await page.getByTestId('login-pass').fill('test1234');
  await page.getByTestId('login-submit').click();
  await setApiKey(page);
  await ask(page, G.g01.intent);
  await page.screenshot({ path: 'docs/screenshots/02-onizleme-saklayayim-mi.png' });
});
