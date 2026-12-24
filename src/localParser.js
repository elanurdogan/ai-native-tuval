// "Yerel mod": API anahtarı olmadan çalışan, kural tabanlı (LLM'siz) yorumlayıcı.
// Amaç: (1) anahtarsız deneme, (2) testlerde deterministik bir taban çizgisi.
// LLM kadar akıllı değildir; README'de bu açıkça belirtilir.

import { validateEnvelope } from './schema.js';

const MONTHS = {
  ocak: 1, şubat: 2, subat: 2, mart: 3, nisan: 4, mayıs: 5, mayis: 5, haziran: 6,
  temmuz: 7, ağustos: 8, agustos: 8, eylül: 9, eylul: 9, ekim: 10, kasım: 11, kasim: 11, aralık: 12, aralik: 12,
};

const CITY_TZ = {
  istanbul: 'Europe/Istanbul', ankara: 'Europe/Istanbul', izmir: 'Europe/Istanbul', 'i̇stanbul': 'Europe/Istanbul',
  londra: 'Europe/London', london: 'Europe/London', paris: 'Europe/Paris', berlin: 'Europe/Berlin',
  'new york': 'America/New_York', tokyo: 'Asia/Tokyo', dublin: 'Europe/Dublin', 'los angeles': 'America/Los_Angeles',
  amsterdam: 'Europe/Amsterdam', dubai: 'Asia/Dubai', moskova: 'Europe/Moscow', sydney: 'Australia/Sydney',
};

const lower = (s) => s.toLocaleLowerCase('tr-TR');
const pad = (n) => String(n).padStart(2, '0');
const isoLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function parseTurkishDate(text, now = new Date()) {
  const t = lower(text);
  let y, m, d, hh = 9, mm = 0;
  const time = t.match(/(?:saat\s*)?(\d{1,2})[:.](\d{2})(?!\.\d)/);
  let m1 = t.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (m1) { d = +m1[1]; m = +m1[2]; y = +m1[3]; }
  if (!m1) {
    m1 = t.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m1) { y = +m1[1]; m = +m1[2]; d = +m1[3]; }
  }
  if (!m1) {
    const re = new RegExp(`(\\d{1,2})\\s+(${Object.keys(MONTHS).join('|')})(?:\\s+(\\d{4}))?`);
    const m2 = t.match(re);
    if (m2) { d = +m2[1]; m = MONTHS[m2[2]]; y = m2[3] ? +m2[3] : undefined; }
  }
  if (!m) {
    const rel = t.match(/(\d+)\s*gün\s*sonra/);
    if (rel) {
      const x = new Date(now.getTime() + +rel[1] * 86400000);
      y = x.getFullYear(); m = x.getMonth() + 1; d = x.getDate();
    } else if (/yarın/.test(t)) {
      const x = new Date(now.getTime() + 86400000);
      y = x.getFullYear(); m = x.getMonth() + 1; d = x.getDate();
    } else if (/yılbaşı|yeni yıl/.test(t)) {
      y = now.getFullYear() + 1; m = 1; d = 1; hh = 0;
    } else return null;
  }
  if (time && !(m1 && time.index === m1.index)) { hh = +time[1]; mm = +time[2]; }
  if (y === undefined) {
    y = now.getFullYear();
    if (new Date(y, m - 1, d, hh, mm) < now) y += 1;
  }
  const dt = new Date(y, m - 1, d, hh, mm);
  if (Number.isNaN(dt.getTime())) return null;
  return isoLocal(dt);
}

function cityFrom(text) {
  // "İstanbul hava durumu", "Ankara'da hava", "hava durumu: İzmir"
  const after = text.match(/hava(?:\s*durumu)?\s*[:\-]\s*([^\s,.!?]+(?:\s+[A-ZÇĞİÖŞÜ][^\s,.!?]*)?)/i);
  if (after) return after[1].replace(/['’].*$/, '');
  const before = text.match(/([A-ZÇĞİÖŞÜ][\wçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜ][\wçğıöşü]+)?)(?:['’][a-zçğıöşü]+)?\s+(?:için\s+)?hava/);
  if (before) return before[1];
  const anyCap = text.match(/\b([A-ZÇĞİÖŞÜ][\wçğıöşü]+)/);
  return anyCap ? anyCap[1].replace(/['’].*$/, '') : 'İstanbul';
}

function tzFrom(text) {
  const t = lower(text);
  for (const [city, tz] of Object.entries(CITY_TZ)) if (t.includes(city)) return { tz, city };
  return { tz: 'Europe/Istanbul', city: null };
}

function itemsFrom(text) {
  const afterColon = text.includes(':') ? text.slice(text.indexOf(':') + 1) : '';
  const src = afterColon || '';
  return src.split(/,|;|\bve\b|\n/).map((s) => s.trim()).filter(Boolean).map((s) => ({ text: s, done: false }));
}

function urlsFrom(text) {
  const out = [];
  const re = /(https?:\/\/[^\s,]+)|\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|edu|tr|app|ai)(?:\/[^\s,]*)?)/gi;
  let m;
  while ((m = re.exec(text))) {
    const url = m[1] || `https://${m[2]}`;
    let label;
    try { label = new URL(url).hostname.replace(/^www\./, ''); } catch { continue; }
    out.push({ label, url });
  }
  return out;
}

function chartDataFrom(text) {
  const out = [];
  const re = /([A-Za-zÇĞİÖŞÜçğıöşü][\wÇĞİÖŞÜçğıöşü]*)\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/g;
  let m;
  while ((m = re.exec(text))) {
    if (/^(grafik|chart|çubuk|çizgi|bar|line)$/i.test(m[1])) continue;
    out.push({ label: m[1], value: Number(m[2].replace(',', '.')) });
  }
  return out;
}

function findTarget(text, widgets) {
  const t = lower(text);
  const typeWords = {
    countdown: ['geri sayım', 'sayaç'], todo: ['yapılacak', 'liste', 'todo'], note: ['not'],
    weather: ['hava'], clock: ['saat'], link: ['bağlantı', 'link'], chart: ['grafik'],
  };
  // önce başlık eşleşmesi
  for (const w of widgets) if (w.def.title && t.includes(lower(w.def.title))) return w;
  for (const w of [...widgets].reverse()) {
    if ((typeWords[w.def.type] || []).some((k) => t.includes(k))) return w;
  }
  return null;
}

function localUpdate(text, target) {
  const t = lower(text);
  const def = structuredClone(target.def);
  let changed = false;
  if (/büyüt|genişlet|büyük/.test(t)) { def.w = Math.min(12, def.w + 2); def.h = Math.min(8, def.h + 1); changed = true; }
  if (/küçült|daralt|küçük/.test(t)) { def.w = Math.max(1, def.w - 1); def.h = Math.max(1, def.h - 1); changed = true; }
  if (def.type === 'countdown' && /ilerleme|progress/.test(t)) {
    def.progress = true;
    if (!def.start) def.start = isoLocal(new Date());
    changed = true;
  }
  const title = text.match(/başlığ[ıi]n?[ıi]?\s+["“']?([^"”']+?)["”']?\s+(?:yap|olsun)/i);
  if (title) { def.title = title[1].trim(); changed = true; }
  if (def.type === 'todo' && /ekle/.test(t)) {
    const what = text.match(/[:]\s*(.+)$/) || text.match(/(?:listeye|yapılacaklara)\s+(.+?)\s+ekle/i);
    if (what) { def.items = [...def.items, ...what[1].split(/,|\bve\b/).map((s) => ({ text: s.trim(), done: false })).filter((i) => i.text)]; changed = true; }
  }
  return changed ? def : null;
}

export function localInterpret(request, widgets = [], now = new Date()) {
  const text = String(request || '').trim();
  const t = lower(text);
  let env;

  const target = widgets.length ? findTarget(text, widgets) : null;
  if (target && /\bsil\b|kaldır|sil$/.test(t)) {
    env = { action: 'delete', targetId: target.id, message: `"${target.def.title}" kutusunu siliyorum.` };
  } else if (target && /ekle|iyileştir|büyüt|küçült|değiştir|başlığ|yap$/.test(t) && localUpdate(text, target)) {
    env = { action: 'update', targetId: target.id, widget: localUpdate(text, target), message: `"${target.def.title}" kutusunu güncelledim.` };
  } else if (/geri sayım|geri say|kaç gün|sayaç/.test(t)) {
    const target2 = parseTurkishDate(text, now);
    const name = text.match(/(\S+)\s+(?:sınavım|sınavına|sınavı|için)/i);
    const title = /final/i.test(text) ? 'Final' : /vize/i.test(text) ? 'Vize' : /yılbaşı/i.test(t) ? 'Yılbaşı' : name ? name[1] : 'Geri sayım';
    env = { action: 'create', widget: { type: 'countdown', title, target: target2, progress: /ilerleme/.test(t), start: /ilerleme/.test(t) ? isoLocal(now) : undefined } };
  } else if (/hava/.test(t)) {
    const city = cityFrom(text);
    env = { action: 'create', widget: { type: 'weather', title: `${city} hava durumu`, city } };
  } else if (/\bsaat\b|saati|saat dilimi/.test(t)) {
    const { tz, city } = tzFrom(text);
    env = { action: 'create', widget: { type: 'clock', title: city ? `${city[0].toLocaleUpperCase('tr-TR')}${city.slice(1)} saati` : 'Saat', timezone: tz } };
  } else if (/grafik|chart|çizelge/.test(t)) {
    env = { action: 'create', widget: { type: 'chart', title: 'Grafik', chartType: /çizgi|line/.test(t) ? 'line' : 'bar', data: chartDataFrom(text.replace(/^[^:]*:/, '')) } };
  } else if (/yapılacak|todo|görev|alışveriş listesi|liste/.test(t)) {
    env = { action: 'create', widget: { type: 'todo', title: /alışveriş/.test(t) ? 'Alışveriş listesi' : 'Yapılacaklar', items: itemsFrom(text) } };
  } else if (/https?:\/\/|bağlantı|link|\.com|\.org|\.io/.test(t)) {
    env = { action: 'create', widget: { type: 'link', title: 'Bağlantılar', links: urlsFrom(text) } };
  } else if (text) {
    const body = text.replace(/^(not\s*(al|ekle|yaz)?\s*[:\-]?\s*)/i, '');
    env = { action: 'create', widget: { type: 'note', title: 'Not', text: body } };
  } else {
    env = { action: 'none', message: 'Boş istek.' };
  }

  const v = validateEnvelope(env, widgets.map((w) => w.id));
  if (!v.ok) return { action: 'none', message: `Yerel mod bunu anlayamadı: ${v.errors.join(' ')}` };
  return v.value;
}
