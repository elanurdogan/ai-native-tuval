// LLM katmanı: kullanıcının niyetini + tuvaldeki kutuları modele verir,
// modelden yapılandırılmış JSON (zarf) alır ve şemayla doğrular.
// Determinizm: temperature 0, sabit model, sabit sistem istemi ve sabit şema.

import { CATALOG, RESPONSE_SCHEMA, validateEnvelope } from './schema.js';

export const DEFAULT_MODELS = {
  gemini: 'gemini-2.5-flash',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
};

export const TIMEOUT_MS = 20000;

export class LlmError extends Error {
  constructor(userMessage, detail) {
    super(userMessage);
    this.name = 'LlmError';
    this.detail = detail;
  }
}

export function buildSystemPrompt(now = new Date()) {
  const catalog = Object.entries(CATALOG).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  return `Sen bir "AI-native tuval" asistanısın. Kullanıcı boş bir tuvale kutular (widget) yerleştiriyor.
Görevin: kullanıcının isteğini aşağıdaki katalogdan BİR kutuya ya da bir eyleme çevirmek. HTML veya kod üretme; yalnızca JSON döndür.

Kutu kataloğu:
${catalog}

Ortak alanlar: type, title (kısa Türkçe başlık), w (genişlik 1-12 sütun), h (yükseklik 1-8 satır).

Yanıt biçimi (tek JSON nesnesi):
{"action": "create" | "update" | "delete" | "none", "targetId": "<update/delete için mevcut kutu id>", "widget": {...}, "message": "<kullanıcıya kısa Türkçe açıklama>"}

Kurallar:
- Yeni bir şey isteniyorsa action="create" ve widget'ı doldur.
- Var olan bir kutuyu iyileştirme/değiştirme/büyütme/küçültme isteniyorsa action="update", targetId o kutunun id'si, widget o kutunun TAM yeni hâli (değişmeyen alanları da koru).
  "büyüt" → w ve/veya h'yi artır, "küçült" → azalt.
- Bir kutunun silinmesi isteniyorsa action="delete" ve targetId.
- İstek katalogla karşılanamıyorsa action="none" ve message ile nedenini söyle.
- Tarihleri ISO biçiminde yaz (YYYY-MM-DDTHH:MM). Yıl belirtilmemişse en yakın GELECEK tarihi seç. Saat belirtilmemişse 09:00 kullan.
- countdown'da ilerleme çubuğu istenirse progress=true ve start'ı bugünün tarihi yap (yoksa).
- Şehir saat dilimini IANA adıyla yaz (İstanbul → Europe/Istanbul, Tokyo → Asia/Tokyo).
- url'ler https:// ile başlamalı.

Şu an: ${now.toISOString()} (kullanıcının saat dilimi Europe/Istanbul).`;
}

export function buildUserPrompt(request, widgets = []) {
  const list = widgets.length
    ? widgets.map((w) => JSON.stringify({ id: w.id, ...w.def })).join('\n')
    : '(tuval boş)';
  return `Tuvaldeki kutular:\n${list}\n\nKullanıcının isteği: ${request}`;
}

/** Model metnini JSON'a çevirir; ```json çitlerini ve baştaki/sondaki gürültüyü tolere eder. */
export function parseModelText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new LlmError('Model boş yanıt döndü.');
  let t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const s = t.indexOf('{');
    const e = t.lastIndexOf('}');
    if (s >= 0 && e > s) {
      try { return JSON.parse(t.slice(s, e + 1)); } catch { /* aşağıda */ }
    }
    throw new LlmError('Model bozuk (JSON olmayan) bir yanıt döndü.', t.slice(0, 200));
  }
}

async function fetchWithTimeout(url, opts, fetchImpl, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...opts, signal: ctrl.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') throw new LlmError(`Model ${Math.round(timeoutMs / 1000)} saniye içinde yanıt vermedi (zaman aşımı).`);
    throw new LlmError('Ağ hatası: modele ulaşılamadı. İnternet bağlantını kontrol et.', String(err));
  } finally {
    clearTimeout(timer);
  }
}

function httpError(status, body) {
  if (status === 400 && /API key|API_KEY/i.test(body)) return new LlmError('API anahtarı geçersiz görünüyor. Ayarlar\'dan kontrol et.', body);
  if (status === 401 || status === 403) return new LlmError('API anahtarı reddedildi (yetki hatası). Ayarlar\'dan kontrol et.', body);
  if (status === 404) return new LlmError('Model bulunamadı. Ayarlar\'daki model adını kontrol et.', body);
  if (status === 429) return new LlmError('Kota/hız sınırı aşıldı (429). Biraz bekleyip tekrar dene.', body);
  if (status >= 500) return new LlmError(`Model sağlayıcısında sunucu hatası (${status}). Tekrar dene.`, body);
  return new LlmError(`Model isteği başarısız oldu (HTTP ${status}).`, body);
}

export async function callGemini({ apiKey, model, system, user, fetchImpl = fetch, timeoutMs = TIMEOUT_MS }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    }),
  }, fetchImpl, timeoutMs);
  const body = await res.text();
  if (!res.ok) throw httpError(res.status, body);
  let data;
  try { data = JSON.parse(body); } catch { throw new LlmError('Sağlayıcı bozuk bir yanıt döndü.', body.slice(0, 200)); }
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ?? '';
  const usage = data?.usageMetadata
    ? { input: data.usageMetadata.promptTokenCount ?? 0, output: (data.usageMetadata.candidatesTokenCount ?? 0) + (data.usageMetadata.thoughtsTokenCount ?? 0) }
    : null;
  return { text, usage };
}

export async function callOpenRouter({ apiKey, model, system, user, fetchImpl = fetch, timeoutMs = TIMEOUT_MS }) {
  const res = await fetchWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'AI-Native Tuval' },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  }, fetchImpl, timeoutMs);
  const body = await res.text();
  if (!res.ok) throw httpError(res.status, body);
  let data;
  try { data = JSON.parse(body); } catch { throw new LlmError('Sağlayıcı bozuk bir yanıt döndü.', body.slice(0, 200)); }
  const text = data?.choices?.[0]?.message?.content ?? '';
  const usage = data?.usage ? { input: data.usage.prompt_tokens ?? 0, output: data.usage.completion_tokens ?? 0 } : null;
  return { text, usage };
}

/**
 * Niyeti yoruma çevirir. Dönüş: doğrulanmış zarf + kullanım bilgisi.
 * Her türlü hata LlmError olarak fırlatılır (arayüz bunu kullanıcıya gösterir).
 */
export async function interpret(request, widgets, settings, { fetchImpl = fetch, now = new Date(), timeoutMs = TIMEOUT_MS } = {}) {
  const provider = settings.provider === 'openrouter' ? 'openrouter' : 'gemini';
  if (!settings.apiKey) throw new LlmError('API anahtarı yok. Ayarlar\'dan anahtarını gir ya da "Yerel mod"u seç.');
  const model = settings.model || DEFAULT_MODELS[provider];
  const call = provider === 'openrouter' ? callOpenRouter : callGemini;
  const t0 = Date.now();
  const { text, usage } = await call({
    apiKey: settings.apiKey, model, fetchImpl, timeoutMs,
    system: buildSystemPrompt(now), user: buildUserPrompt(request, widgets),
  });
  const parsed = parseModelText(text);
  const v = validateEnvelope(parsed, widgets.map((w) => w.id));
  if (!v.ok) throw new LlmError(`Model şemaya uymayan bir kutu tarif etti: ${v.errors.join(' ')}`, text.slice(0, 300));
  return { ...v.value, usage, model, provider, ms: Date.now() - t0 };
}
