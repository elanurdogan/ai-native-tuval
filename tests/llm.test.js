// Z9: API hatası, zaman aşımı ve bozuk çıktıda uygulama çökmez; anlaşılır LlmError fırlatılır.
import { describe, it, expect } from 'vitest';
import { interpret, parseModelText, LlmError, buildSystemPrompt } from '../src/llm.js';

const settings = { provider: 'gemini', apiKey: 'test-key', model: 'gemini-3.5-flash-lite' };
const geminiReply = (text, status = 200) => async () => new Response(
  status === 200 ? JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 60 } }) : text,
  { status },
);

describe('interpret (sahte fetch ile)', () => {
  it('geçerli bir kutu döndürür ve istek temperature 0 kullanır', async () => {
    let sent;
    const fetchImpl = async (url, opts) => {
      sent = JSON.parse(opts.body);
      return geminiReply(JSON.stringify({ action: 'create', widget: { type: 'note', title: 'N', text: 'merhaba' } }))();
    };
    const r = await interpret('not al merhaba', [], settings, { fetchImpl });
    expect(r.action).toBe('create');
    expect(r.widget.type).toBe('note');
    expect(r.usage).toEqual({ input: 900, output: 60 });
    expect(sent.generationConfig.temperature).toBe(0);
    expect(sent.generationConfig.responseMimeType).toBe('application/json');
  });

  it('anahtar yoksa anlaşılır hata', async () => {
    await expect(interpret('x', [], { ...settings, apiKey: '' })).rejects.toThrow(/API anahtarı yok/);
  });

  it('429 → kota mesajı', async () => {
    await expect(interpret('x', [], settings, { fetchImpl: geminiReply('{"error":"quota"}', 429) })).rejects.toThrow(/Kota/);
  });

  it('400 API key invalid → anahtar mesajı', async () => {
    await expect(interpret('x', [], settings, { fetchImpl: geminiReply('API key not valid', 400) })).rejects.toThrow(/anahtarı geçersiz/);
  });

  it('bozuk JSON → LlmError', async () => {
    const p = interpret('x', [], settings, { fetchImpl: geminiReply('bu json değil') });
    await expect(p).rejects.toBeInstanceOf(LlmError);
    await expect(interpret('x', [], settings, { fetchImpl: geminiReply('bu json değil') })).rejects.toThrow(/bozuk/);
  });

  it('şemaya uymayan kutu → LlmError', async () => {
    const bad = JSON.stringify({ action: 'create', widget: { type: 'script', title: 'x' } });
    await expect(interpret('x', [], settings, { fetchImpl: geminiReply(bad) })).rejects.toThrow(/şemaya uymayan/);
  });

  it('ilk yanıt şemaya uymazsa hatayı modele bildirip bir kez düzeltme ister', async () => {
    const replies = [
      JSON.stringify({ action: 'create', widget: { type: 'todo', title: 'Liste' } }), // items eksik
      JSON.stringify({ action: 'create', widget: { type: 'todo', title: 'Liste', items: [{ text: 'süt', done: false }] } }),
    ];
    const prompts = [];
    const fetchImpl = async (_u, opts) => {
      prompts.push(JSON.parse(opts.body).contents[0].parts[0].text);
      return geminiReply(replies.shift())();
    };
    const r = await interpret('alışveriş listesi: süt', [], settings, { fetchImpl });
    expect(r.repaired).toBe(true);
    expect(r.widget.items).toHaveLength(1);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('Doğrulama hatası');
    expect(prompts[1]).toContain('items');
    expect(r.usage).toEqual({ input: 1800, output: 120 });
  });

  it('hiçbir şeyi değiştirmeyen güncelleme geçersiz sayılır ve düzeltme istenir', async () => {
    const def = { type: 'countdown', title: 'Final', target: '2027-01-15T09:00', progress: false, w: 3, h: 2 };
    const replies = [
      JSON.stringify({ action: 'update', targetId: 'w1', widget: def }),
      JSON.stringify({ action: 'update', targetId: 'w1', widget: { ...def, progress: true, start: '2026-12-24T00:00' } }),
    ];
    const prompts = [];
    const fetchImpl = async (_u, opts) => { prompts.push(JSON.parse(opts.body).contents[0].parts[0].text); return geminiReply(replies.shift())(); };
    const r = await interpret('ilerleme çubuğu ekle', [{ id: 'w1', def }], settings, { fetchImpl });
    expect(r.widget.progress).toBe(true);
    expect(prompts[1]).toContain('hiçbir şeyi değiştirmedi');
  });

  it('503 yoğunluk hatasında bir kez otomatik tekrar dener', async () => {
    let n = 0;
    const fetchImpl = async () => (++n === 1
      ? new Response('{"error":{"message":"high demand"}}', { status: 503 })
      : geminiReply('{"action":"none","message":"tamam"}')());
    const r = await interpret('x', [], settings, { fetchImpl, retryDelayMs: 1 });
    expect(n).toBe(2);
    expect(r.action).toBe('none');
  });

  it('istek seed ve şema içerir (determinizm)', async () => {
    let sent;
    const fetchImpl = async (_u, opts) => { sent = JSON.parse(opts.body); return geminiReply('{"action":"none","message":"x"}')(); };
    await interpret('x', [], settings, { fetchImpl });
    expect(sent.generationConfig.seed).toBe(42);
    expect(sent.generationConfig.responseSchema.properties.widget.properties.type.enum).toContain('countdown');
  });

  it('zaman aşımı → LlmError', async () => {
    const hang = (_u, opts) => new Promise((_res, rej) => opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    await expect(interpret('x', [], settings, { fetchImpl: hang, timeoutMs: 50 })).rejects.toThrow(/zaman aşımı/);
  });

  it('ağ hatası → LlmError', async () => {
    const down = async () => { throw new TypeError('Failed to fetch'); };
    await expect(interpret('x', [], settings, { fetchImpl: down })).rejects.toThrow(/Ağ hatası/);
  });

  it('OpenRouter yanıtını da işler', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ choices: [{ message: { content: '```json\n{"action":"create","widget":{"type":"clock","title":"Saat","timezone":"Asia/Tokyo"}}\n```' } }] }));
    const r = await interpret('tokyo saati', [], { provider: 'openrouter', apiKey: 'k' }, { fetchImpl });
    expect(r.widget.timezone).toBe('Asia/Tokyo');
  });
});

describe('parseModelText', () => {
  it('kod çitlerini ve gürültüyü tolere eder', () => {
    expect(parseModelText('Tamam: {"action":"none"} bitti')).toEqual({ action: 'none' });
  });
  it('boş yanıtı reddeder', () => {
    expect(() => parseModelText('')).toThrow(LlmError);
  });
});

describe('sistem istemi', () => {
  it('tüm katalog türlerini ve sabit tarihi içerir', () => {
    const p = buildSystemPrompt(new Date('2026-12-24T09:00:00Z'));
    for (const t of ['note', 'todo', 'countdown', 'link', 'clock', 'weather', 'chart']) expect(p).toContain(`- ${t}:`);
    expect(p).toContain('2026-12-24T09:00:00.000Z');
  });
});
