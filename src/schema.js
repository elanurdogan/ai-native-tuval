// Kutu (widget) kataloğu ve şema doğrulayıcı.
// LLM serbest HTML üretmez; yalnızca bu katalogdaki bir "type" seçip alanlarını doldurur.
// Bu dosya hem tarayıcıda hem de Node testlerinde kullanılır (bağımlılık yok).

export const WIDGET_TYPES = ['note', 'todo', 'countdown', 'link', 'clock', 'weather', 'chart'];
export const ACTIONS = ['create', 'update', 'delete', 'none'];

export const CATALOG = {
  note: 'Serbest metin notu. Alan: text (string).',
  todo: 'Yapılacaklar listesi. Alan: items ([{text, done}]).',
  countdown: 'Bir tarihe geri sayım. Alanlar: target (ISO tarih-saat, örn. 2027-01-15T09:00), start (isteğe bağlı ISO, ilerleme çubuğunun başlangıcı), progress (bool, ilerleme çubuğu göster).',
  link: 'Bağlantı listesi. Alan: links ([{label, url}]); url http/https olmalı.',
  clock: 'Saat. Alan: timezone (IANA, örn. Europe/Istanbul, America/New_York).',
  weather: 'Hava durumu (Open-Meteo). Alan: city (şehir adı).',
  chart: 'Basit grafik. Alanlar: chartType ("bar" | "line"), data ([{label, value(sayı)}]).',
};

const DEFAULT_SIZE = {
  note: [3, 2], todo: [3, 3], countdown: [3, 2], link: [3, 2],
  clock: [2, 2], weather: [3, 2], chart: [4, 3],
};

const isStr = (v) => typeof v === 'string';
const clampInt = (v, lo, hi, dflt) => {
  const n = Number.isFinite(v) ? Math.round(v) : dflt;
  return Math.min(hi, Math.max(lo, n));
};

export function isHttpUrl(u) {
  if (!isStr(u)) return false;
  try {
    const p = new URL(u);
    return p.protocol === 'http:' || p.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidTimezone(tz) {
  if (!isStr(tz) || !tz) return false;
  try {
    new Intl.DateTimeFormat('tr-TR', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isDateLike(s) {
  return isStr(s) && /^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(Date.parse(s));
}

/**
 * Bir kutu tanımını doğrular ve normalize eder.
 * @returns {{ok: true, value: object} | {ok: false, errors: string[]}}
 */
export function validateWidget(def) {
  const errors = [];
  if (!def || typeof def !== 'object' || Array.isArray(def)) {
    return { ok: false, errors: ['Kutu tanımı bir JSON nesnesi değil.'] };
  }
  const type = def.type;
  if (!WIDGET_TYPES.includes(type)) {
    return { ok: false, errors: [`Bilinmeyen kutu türü: ${JSON.stringify(type)}. İzin verilenler: ${WIDGET_TYPES.join(', ')}`] };
  }
  const [dw, dh] = DEFAULT_SIZE[type];
  const out = {
    type,
    title: isStr(def.title) && def.title.trim() ? def.title.trim().slice(0, 60) : defaultTitle(type),
    w: clampInt(def.w, 1, 12, dw),
    h: clampInt(def.h, 1, 8, dh),
  };

  switch (type) {
    case 'note':
      if (!isStr(def.text)) errors.push('note için "text" (string) gerekli.');
      else out.text = def.text.slice(0, 2000);
      break;
    case 'todo': {
      if (!Array.isArray(def.items)) { errors.push('todo için "items" dizisi gerekli.'); break; }
      const items = def.items
        .filter((it) => it && isStr(it.text) && it.text.trim())
        .slice(0, 30)
        .map((it) => ({ text: it.text.trim().slice(0, 200), done: it.done === true }));
      out.items = items;
      break;
    }
    case 'countdown':
      if (!isDateLike(def.target)) errors.push('countdown için geçerli bir "target" ISO tarihi gerekli (örn. 2027-01-15T09:00).');
      else out.target = def.target;
      if (def.start != null && def.start !== '') {
        if (!isDateLike(def.start)) errors.push('"start" geçerli bir ISO tarihi değil.');
        else out.start = def.start;
      }
      out.progress = def.progress === true;
      break;
    case 'link': {
      if (!Array.isArray(def.links) || def.links.length === 0) { errors.push('link için en az bir öğeli "links" dizisi gerekli.'); break; }
      const links = [];
      for (const l of def.links.slice(0, 20)) {
        if (!l || !isHttpUrl(l.url)) { errors.push(`Geçersiz ya da güvensiz bağlantı: ${JSON.stringify(l && l.url)}`); continue; }
        links.push({ label: isStr(l.label) && l.label.trim() ? l.label.trim().slice(0, 80) : new URL(l.url).hostname, url: l.url });
      }
      out.links = links;
      break;
    }
    case 'clock':
      if (def.timezone == null || def.timezone === '') out.timezone = 'Europe/Istanbul';
      else if (!isValidTimezone(def.timezone)) errors.push(`Geçersiz saat dilimi: ${JSON.stringify(def.timezone)}`);
      else out.timezone = def.timezone;
      break;
    case 'weather':
      if (!isStr(def.city) || !def.city.trim()) errors.push('weather için "city" gerekli.');
      else out.city = def.city.trim().slice(0, 80);
      break;
    case 'chart': {
      out.chartType = def.chartType === 'line' ? 'line' : 'bar';
      if (!Array.isArray(def.data) || def.data.length === 0) { errors.push('chart için en az bir öğeli "data" dizisi gerekli.'); break; }
      const data = def.data
        .filter((d) => d && isStr(d.label) && Number.isFinite(Number(d.value)))
        .slice(0, 24)
        .map((d) => ({ label: d.label.slice(0, 30), value: Number(d.value) }));
      if (data.length === 0) errors.push('chart verisinde geçerli {label, value} öğesi yok.');
      out.data = data;
      break;
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

/**
 * LLM'in döndürdüğü zarfı (envelope) doğrular:
 * { action: create|update|delete|none, targetId?, widget?, message? }
 */
export function validateEnvelope(env, existingIds = []) {
  if (!env || typeof env !== 'object' || Array.isArray(env)) {
    return { ok: false, errors: ['Model yanıtı bir JSON nesnesi değil.'] };
  }
  const action = env.action;
  if (!ACTIONS.includes(action)) return { ok: false, errors: [`Bilinmeyen eylem: ${JSON.stringify(action)}`] };
  const message = isStr(env.message) ? env.message.slice(0, 300) : '';
  if (action === 'none') return { ok: true, value: { action, message: message || 'Bu isteği bir kutuya çeviremedim.' } };
  if (action === 'update' || action === 'delete') {
    if (!existingIds.includes(env.targetId)) {
      return { ok: false, errors: [`Hedef kutu bulunamadı: ${JSON.stringify(env.targetId)}`] };
    }
  }
  if (action === 'delete') return { ok: true, value: { action, targetId: env.targetId, message } };
  const w = validateWidget(env.widget);
  if (!w.ok) return w;
  return { ok: true, value: { action, targetId: action === 'update' ? env.targetId : undefined, widget: w.value, message } };
}

export function defaultTitle(type) {
  return {
    note: 'Not', todo: 'Yapılacaklar', countdown: 'Geri sayım', link: 'Bağlantılar',
    clock: 'Saat', weather: 'Hava durumu', chart: 'Grafik',
  }[type];
}

// Gemini responseSchema (OpenAPI alt kümesi). Düz bir nesne: tüm alanlar isteğe bağlı,
// türe özgü zorunlulukları validateWidget denetler.
export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    action: { type: 'STRING', enum: ACTIONS },
    targetId: { type: 'STRING' },
    message: { type: 'STRING' },
    widget: {
      type: 'OBJECT',
      properties: {
        type: { type: 'STRING', enum: WIDGET_TYPES },
        title: { type: 'STRING' },
        w: { type: 'INTEGER', minimum: 1, maximum: 12 },
        h: { type: 'INTEGER', minimum: 1, maximum: 8 },
        text: { type: 'STRING' },
        items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { text: { type: 'STRING' }, done: { type: 'BOOLEAN' } }, required: ['text'], propertyOrdering: ['text', 'done'] } },
        target: { type: 'STRING' },
        start: { type: 'STRING' },
        progress: { type: 'BOOLEAN' },
        links: { type: 'ARRAY', items: { type: 'OBJECT', properties: { label: { type: 'STRING' }, url: { type: 'STRING' } }, required: ['url'], propertyOrdering: ['label', 'url'] } },
        timezone: { type: 'STRING' },
        city: { type: 'STRING' },
        chartType: { type: 'STRING', enum: ['bar', 'line'] },
        data: { type: 'ARRAY', items: { type: 'OBJECT', properties: { label: { type: 'STRING' }, value: { type: 'NUMBER' } }, required: ['label', 'value'], propertyOrdering: ['label', 'value'] } },
      },
      required: ['type', 'title'],
      // türe özgü alanlar önce, boyut en sonda (sıcaklık 0'da "w" alanında görülen sayı döngüsünü önler)
      propertyOrdering: ['type', 'title', 'text', 'items', 'target', 'start', 'progress', 'links', 'timezone', 'city', 'chartType', 'data', 'w', 'h'],
    },
  },
  required: ['action'],
  propertyOrdering: ['action', 'targetId', 'widget', 'message'],
};
