// LLM katmanı: kullanıcının niyetini + tuvaldeki kutuları modele verir,
// modelden yapılandırılmış JSON (zarf) alır ve şemayla doğrular.
// Determinizm: temperature 0, sabit model, sabit sistem istemi ve sabit şema.

import { CATALOG, RESPONSE_SCHEMA, validateEnvelope, validateWidget } from './schema.js';

const canon = (o) => JSON.stringify(Object.keys(o).sort().reduce((a, k) => ((a[k] = o[k]), a), {}));
const sameWidget = (a, b) => canon(a) === canon(b);

export const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash-lite',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
};

export const TIMEOUT_MS = 20000;
// Bir kutu tanımı ~100 token tutar; sınır, modelin döngüye girip binlerce token üretmesini keser.
export const MAX_OUTPUT_TOKENS = 1024;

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
- "İlerleme çubuğu" isteği = countdown kutusunda progress alanını true yapmak demektir. Kutuda progress:false olsa bile yeni hâlde MUTLAKA progress:true yaz ve start'ı (yoksa) bugünün tarihi yap. Güncellemede istenen değişikliği gerçekten uygula; kutuyu aynen geri döndürme.
- Şehir saat dilimini IANA adıyla yaz (İstanbul → Europe/Istanbul, Tokyo → Asia/Tokyo).
- url'ler https:// ile başlamalı.
- ZORUNLU ALANLAR: todo → items (kullanıcının saydığı her madde ayrı öğe), link → links, chart → data (her etiket-sayı çifti bir öğe), countdown → target, weather → city, note → text. Bu alanı ASLA boş bırakma.

Örnekler (yalnızca biçim içindir):
İstek: "Kitap okuma notu: 50. sayfada kaldım" → {"action":"create","widget":{"type":"note","title":"Kitap","text":"50. sayfada kaldım","w":3,"h":2},"message":"Not ekledim."}
İstek: "Bu hafta: ödev teslim et, kargo al" → {"action":"create","widget":{"type":"todo","title":"Bu hafta","items":[{"text":"ödev teslim et","done":false},{"text":"kargo al","done":false}],"w":3,"h":3},"message":"Listeni hazırladım."}
İstek: "Doğum günüme geri sayım, 3 Mart" → {"action":"create","widget":{"type":"countdown","title":"Doğum günü","target":"<en yakın gelecek 3 Mart>T09:00","progress":false,"w":3,"h":2},"message":"Geri sayım hazır."}
İstek: "Wikipedia linki koy" → {"action":"create","widget":{"type":"link","title":"Bağlantılar","links":[{"label":"Wikipedia","url":"https://www.wikipedia.org"}],"w":3,"h":2},"message":"Bağlantıyı ekledim."}
İstek: "Londra saati" → {"action":"create","widget":{"type":"clock","title":"Londra saati","timezone":"Europe/London","w":2,"h":2},"message":"Saat hazır."}
İstek: "İzmir'de hava" → {"action":"create","widget":{"type":"weather","title":"İzmir hava durumu","city":"İzmir","w":3,"h":2},"message":"Hava durumu kutusu."}
İstek: "Aylık harcamam grafik: Ekim 120, Kasım 90" → {"action":"create","widget":{"type":"chart","title":"Aylık harcama","chartType":"bar","data":[{"label":"Ekim","value":120},{"label":"Kasım","value":90}],"w":4,"h":3},"message":"Grafiği çizdim."}
Tuvalde {"id":"w7","type":"countdown","title":"Tatil","target":"2027-07-01T09:00","progress":false,...} varken
İstek: "tatil sayacına ilerleme çubuğu ekle" → {"action":"update","targetId":"w7","widget":{"type":"countdown","title":"Tatil","target":"2027-07-01T09:00","progress":true,"start":"<bugünün tarihi>T00:00","w":3,"h":2},"message":"İlerleme çubuğu eklendi."}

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

function providerMessage(body) {
  try {
    const m = JSON.parse(body)?.error?.message;
    return typeof m === 'string' ? ` (Sağlayıcı: ${m.slice(0, 160)})` : '';
  } catch {
    return '';
  }
}

function httpError(status, body) {
  if (status === 400 && /API key|API_KEY/i.test(body)) return new LlmError('API anahtarı geçersiz görünüyor. Ayarlar\'dan kontrol et.', body);
  if (status === 401 || status === 403) return new LlmError('API anahtarı reddedildi (yetki hatası). Ayarlar\'dan kontrol et.', body);
  if (status === 404) return new LlmError(`Model bulunamadı ya da artık sunulmuyor. Ayarlar'daki model adını kontrol et.${providerMessage(body)}`, body);
  if (status === 429) return new LlmError('Kota/hız sınırı aşıldı (429). Biraz bekleyip tekrar dene.', body);
  if (status === 503) return new LlmError('Model şu an çok yoğun (503). Birkaç saniye sonra tekrar dene.', body);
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
        seed: 42,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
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
      seed: 42,
      max_tokens: MAX_OUTPUT_TOKENS,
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
export async function interpret(request, widgets, settings, { fetchImpl = fetch, now = new Date(), timeoutMs = TIMEOUT_MS, retryDelayMs = 1500 } = {}) {
  const provider = settings.provider === 'openrouter' ? 'openrouter' : 'gemini';
  if (!settings.apiKey) throw new LlmError('API anahtarı yok. Ayarlar\'dan anahtarını gir ya da "Yerel mod"u seç.');
  const model = settings.model || DEFAULT_MODELS[provider];
  const call = provider === 'openrouter' ? callOpenRouter : callGemini;
  const t0 = Date.now();
  const system = buildSystemPrompt(now);
  const user = buildUserPrompt(request, widgets);
  const ids = widgets.map((w) => w.id);

  const callOnce = (userText) => call({ apiKey: settings.apiKey, model, fetchImpl, timeoutMs, system, user: userText });
  const callRetry503 = async (userText) => {
    try {
      return await callOnce(userText);
    } catch (e) {
      // Sağlayıcı geçici olarak yoğunsa (503) kısa bir beklemeyle bir kez daha dene.
      if (!(e instanceof LlmError) || !/\(503\)/.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, retryDelayMs));
      return callOnce(userText);
    }
  };
  const attempt = async (userText) => {
    const { text, usage } = await callRetry503(userText);
    try {
      let v = validateEnvelope(parseModelText(text), ids);
      // Hiçbir şeyi değiştirmeyen "güncelleme" anlamsızdır → geçersiz say (düzeltme turu tetiklenir).
      if (v.ok && v.value.action === 'update') {
        const old = widgets.find((w) => w.id === v.value.targetId);
        const oldNorm = old && validateWidget(old.def);
        if (oldNorm?.ok && sameWidget(oldNorm.value, v.value.widget)) {
          v = { ok: false, errors: ['Güncelleme kutuda hiçbir şeyi değiştirmedi; kullanıcının istediği değişikliği alanlara uygula.'] };
        }
      }
      return { v, text, usage };
    } catch (e) {
      if (!(e instanceof LlmError)) throw e;
      return { v: { ok: false, errors: [e.message] }, text, usage };
    }
  };

  // 1. deneme
  let r = await attempt(user);
  let usage = r.usage;
  let repaired = false;
  // Şemaya uymazsa: hatayı modele söyleyip BİR kez düzeltme iste (kendini onarma).
  if (!r.v.ok) {
    const first = r;
    r = await attempt(`${user}

Önceki yanıtın geçersizdi:
${first.text.slice(0, 800)}
Doğrulama hatası: ${first.v.errors.join(' ')}
Kurallara ve kataloğa uyan, zorunlu alanları dolu, düzeltilmiş TEK bir JSON nesnesi döndür.`);
    usage = sumUsage(first.usage, r.usage);
    repaired = true;
    if (!r.v.ok) throw new LlmError(`Model şemaya uymayan bir kutu tarif etti: ${r.v.errors.join(' ')}`, r.text.slice(0, 300));
  }
  return { ...r.v.value, usage, model, provider, repaired, ms: Date.now() - t0 };
}

function sumUsage(a, b) {
  if (!a && !b) return null;
  return { input: (a?.input ?? 0) + (b?.input ?? 0), output: (a?.output ?? 0) + (b?.output ?? 0) };
}
