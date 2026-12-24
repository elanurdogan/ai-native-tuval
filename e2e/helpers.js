// E2E yardımcıları: Gemini'yi ve Open-Meteo'yu sahte yanıtlarla taklit eder (deterministik testler).
import { readFileSync } from 'node:fs';

const golden = JSON.parse(readFileSync(new URL('../tests/golden.json', import.meta.url), 'utf8'));

/** Kullanıcı isteğine göre "model" yanıtı üretir. Test kendi yanıtlarını da verebilir. */
export async function mockGemini(page, responder) {
  const calls = [];
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const body = JSON.parse(route.request().postData());
    const userText = body.contents[0].parts[0].text;
    const request = userText.split('Kullanıcının isteği: ')[1];
    calls.push({ request, body });
    const out = await responder(request, userText);
    if (out && out.__status) return route.fulfill({ status: out.__status, body: out.body ?? '' });
    if (out && out.__delay) await new Promise((r) => setTimeout(r, out.__delay));
    const text = typeof out === 'string' ? out : JSON.stringify(out);
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 950, candidatesTokenCount: 70 } }),
    });
  });
  return calls;
}

/** golden.json'daki beklenen tanımı döndüren varsayılan "model". */
export function goldenResponder(request) {
  const c = golden.cases.find((x) => x.intent === request);
  if (c) return { action: 'create', widget: c.expected, message: 'İşte önerim:' };
  return { action: 'create', widget: { type: 'note', title: 'Not', text: request }, message: 'Not olarak ekledim.' };
}

export async function mockWeather(page) {
  await page.route('https://geocoding-api.open-meteo.com/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ results: [{ name: 'İstanbul', latitude: 41.01, longitude: 28.97 }] }) }));
  await page.route('https://api.open-meteo.com/**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ current: { temperature_2m: 9.4, weather_code: 2, wind_speed_10m: 14 } }) }));
}

export async function login(page, user = 'ela', pass = 'test1234') {
  await page.goto('./');
  await page.getByTestId('login-user').fill(user);
  await page.getByTestId('login-pass').fill(pass);
  await page.getByTestId('login-submit').click();
  await page.getByTestId('grid').waitFor();
}

export async function setApiKey(page, key = 'test-key-not-real') {
  await page.getByTestId('btn-settings').click();
  await page.locator('input[name=mode][value=llm]').check();
  await page.getByTestId('set-key').fill(key);
  await page.getByTestId('set-save').click();
}

export async function ask(page, text) {
  await page.getByTestId('cmd-input').fill(text);
  await page.getByTestId('cmd-send').click();
  await page.getByTestId('preview').waitFor({ state: 'visible' });
}

export async function savedCanvas(page, user = 'ela') {
  return page.evaluate((u) => JSON.parse(localStorage.getItem(`tuval:canvas:${u}`) || '{"widgets":[]}'), user);
}

export { golden };
