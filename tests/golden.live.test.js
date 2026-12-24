// Canlı LLM golden testi: GEMINI_API_KEY ortam değişkeni yoksa atlanır.
// Çalıştırma: GEMINI_API_KEY=... npm run test:live
// Determinizm: temperature 0, sabit model, sabit "now", sabit istem ve şema.
// Her niyet İKİ kez sorulur; iki çıktı birebir karşılaştırılır.
import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { interpret } from '../src/llm.js';
import { golden, NOW, checkCase, checkContextual } from './goldenCheck.js';

const key = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const settings = { provider: 'gemini', apiKey: key, model };
const GAP_MS = Number(process.env.LIVE_GAP_MS ?? 4500); // ücretsiz katman dakika başı istek sınırı için
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(intent, canvas = []) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await interpret(intent, canvas, settings, { now: NOW, timeoutMs: 60000 });
    } catch (e) {
      if (/429|Kota|503|yoğun/.test(e.message) && attempt < 2) { await sleep(20000); continue; }
      return { action: 'error', message: e.message };
    } finally {
      await sleep(GAP_MS);
    }
  }
}

describe.skipIf(!key)(`golden — canlı LLM (${model})`, () => {
  it('10 niyet + 2 bağlamlı vaka, her biri 2 kez', async () => {
    const rows = [];
    for (const c of golden.cases) {
      const a = await ask(c.intent);
      const b = await ask(c.intent);
      rows.push({
        id: c.id, intent: c.intent, expectedType: c.expected.type,
        gotType: a.widget?.type ?? a.action, errors: checkCase(c, a),
        deterministic: JSON.stringify(a.widget ?? a) === JSON.stringify(b.widget ?? b),
        ms: a.ms, usage: a.usage, output: a.widget ?? a, output2: JSON.stringify(a.widget ?? a) === JSON.stringify(b.widget ?? b) ? undefined : (b.widget ?? b),
      });
    }
    for (const c of golden.contextual) {
      const canvas = c.canvas.map((w) => ({ id: w.id, def: w.def }));
      const a = await ask(c.intent, canvas);
      const b = await ask(c.intent, canvas);
      rows.push({
        id: c.id, intent: c.intent, expectedType: c.expected.action, gotType: a.action, errors: checkContextual(c, a),
        deterministic: JSON.stringify(a) === JSON.stringify({ ...b, ms: a.ms }),
        ms: a.ms, usage: a.usage, output: a,
      });
    }
    const pass = rows.filter((r) => r.errors.length === 0).length;
    const typeOk = rows.filter((r) => r.gotType === r.expectedType).length;
    const det = rows.filter((r) => r.deterministic).length;
    const usages = rows.map((r) => r.usage).filter(Boolean);
    const avgIn = usages.reduce((s, u) => s + u.input, 0) / (usages.length || 1);
    const avgOut = usages.reduce((s, u) => s + u.output, 0) / (usages.length || 1);
    const avgMs = rows.reduce((s, r) => s + (r.ms || 0), 0) / rows.length;
    const summary = { model, date: new Date().toISOString(), total: rows.length, pass, typeOk, deterministic: det, avgInputTokens: Math.round(avgIn), avgOutputTokens: Math.round(avgOut), avgMs: Math.round(avgMs) };
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/golden-live.json', JSON.stringify({ summary, rows }, null, 2));
    console.table(rows.map((r) => ({ id: r.id, beklenen: r.expectedType, gelen: r.gotType, geçti: r.errors.length === 0, deterministik: r.deterministic, ms: r.ms, hata: r.errors.join('; ').slice(0, 80) })));
    console.log(summary);
    // Tür doğruluğu zorunlu ölçüt; alan ayrıntıları raporlanır.
    expect(typeOk).toBe(rows.length);
  }, 15 * 60 * 1000);
});
