// Hazır bileşenler: kutu tanımını (JSON) DOM'a çizer.
// LLM çıktısı ASLA innerHTML olarak kullanılmaz; yalnızca textContent ve
// doğrulanmış http(s) URL'leri kullanılır (XSS'e karşı).

const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
  }
  for (const c of children) if (c != null) el.append(c);
  return el;
};

function renderNote(def, body) {
  body.append(h('p', { class: 'note-text', text: def.text }));
}

function renderTodo(def, body, { onChange, readOnly }) {
  const ul = h('ul', { class: 'todo' });
  def.items.forEach((it, i) => {
    const cb = h('input', { type: 'checkbox', 'aria-label': it.text });
    cb.checked = it.done;
    cb.disabled = !!readOnly;
    cb.addEventListener('change', () => {
      const items = def.items.map((x, j) => (j === i ? { ...x, done: cb.checked } : x));
      onChange?.({ ...def, items });
    });
    ul.append(h('li', { class: it.done ? 'done' : '' }, h('label', {}, cb, h('span', { text: it.text }))));
  });
  if (!def.items.length) ul.append(h('li', { class: 'muted', text: 'Liste boş. "listeye ... ekle" diyerek madde ekleyebilirsin.' }));
  body.append(ul);
}

export function countdownParts(targetIso, now = Date.now()) {
  const diff = Date.parse(targetIso) - now;
  const past = diff <= 0;
  const s = Math.max(0, Math.floor(diff / 1000));
  return { past, days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
}

function renderCountdown(def, body, { now }) {
  // Sıkı yerleşim: 2 satırlık küçük kutuya ilerleme çubuğuyla birlikte sığar.
  const days = h('span', { class: 'cd-days' });
  const hms = h('span', { class: 'cd-hms' });
  const big = h('div', { class: 'cd-big' }, days, hms);
  const dateText = new Date(def.target).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  const sub = h('div', { class: 'cd-sub', text: dateText });
  const bar = def.progress ? h('div', { class: 'progress' }, h('div', { class: 'progress-fill' })) : null;
  body.append(...[big, bar, sub].filter(Boolean));
  const tick = () => {
    const t = now ? now() : Date.now();
    const p = countdownParts(def.target, t);
    if (p.past) { days.textContent = 'Süre doldu 🎉'; hms.textContent = ''; }
    else { days.textContent = `${p.days} gün`; hms.textContent = `${p.hours} sa ${p.minutes} dk ${p.seconds} sn`; }
    if (bar) {
      const start = def.start ? Date.parse(def.start) : t;
      const total = Date.parse(def.target) - start;
      const ratio = total > 0 ? Math.min(1, Math.max(0, (t - start) / total)) : 1;
      bar.firstChild.style.width = `${(ratio * 100).toFixed(1)}%`;
      sub.textContent = `${dateText} · %${(ratio * 100).toFixed(1)} tamamlandı`;
    }
  };
  tick();
  if (now) return () => {};
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}

function renderLink(def, body) {
  const ul = h('ul', { class: 'links' });
  for (const l of def.links) {
    ul.append(h('li', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.label })));
  }
  body.append(ul);
}

function renderClock(def, body, { now }) {
  const big = h('div', { class: 'clock-big' });
  const sub = h('div', { class: 'cd-sub', text: def.timezone });
  body.append(big, sub);
  const fmt = new Intl.DateTimeFormat('tr-TR', { timeZone: def.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const tick = () => { big.textContent = fmt.format(now ? now() : new Date()); };
  tick();
  if (now) return () => {};
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}

const WMO = {
  0: ['Açık', '☀️'], 1: ['Az bulutlu', '🌤️'], 2: ['Parçalı bulutlu', '⛅'], 3: ['Kapalı', '☁️'],
  45: ['Sisli', '🌫️'], 48: ['Kırağılı sis', '🌫️'], 51: ['Hafif çisenti', '🌦️'], 53: ['Çisenti', '🌦️'], 55: ['Yoğun çisenti', '🌧️'],
  61: ['Hafif yağmur', '🌦️'], 63: ['Yağmur', '🌧️'], 65: ['Şiddetli yağmur', '🌧️'], 71: ['Hafif kar', '🌨️'], 73: ['Kar', '🌨️'],
  75: ['Yoğun kar', '❄️'], 80: ['Sağanak', '🌦️'], 81: ['Sağanak', '🌧️'], 82: ['Şiddetli sağanak', '⛈️'], 95: ['Gök gürültülü fırtına', '⛈️'],
};

function renderWeather(def, body, { fetchImpl = fetch, weatherStub }) {
  const status = h('div', { class: 'muted', text: `${def.city} için hava durumu yükleniyor…` });
  body.append(status);
  let alive = true;
  const show = (w) => {
    if (!alive) return;
    const [desc, icon] = WMO[w.code] || ['—', '🌡️'];
    status.remove();
    body.append(
      h('div', { class: 'wx-big', text: `${icon} ${Math.round(w.temp)}°C` }),
      h('div', { class: 'cd-sub', text: `${w.name} · ${desc} · rüzgâr ${Math.round(w.wind)} km/sa` }),
    );
  };
  if (weatherStub) { show(weatherStub); return () => { alive = false; }; }
  (async () => {
    try {
      const g = await fetchImpl(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=tr&name=${encodeURIComponent(def.city)}`);
      if (!g.ok) throw new Error(`geocoding HTTP ${g.status}`);
      const gj = await g.json();
      const place = gj.results?.[0];
      if (!place) throw new Error(`"${def.city}" bulunamadı`);
      const f = await fetchImpl(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code,wind_speed_10m`);
      if (!f.ok) throw new Error(`forecast HTTP ${f.status}`);
      const fj = await f.json();
      show({ name: place.name, temp: fj.current.temperature_2m, code: fj.current.weather_code, wind: fj.current.wind_speed_10m });
    } catch (err) {
      if (alive) { status.className = 'error-inline'; status.textContent = `Hava durumu alınamadı: ${err.message}`; }
    }
  })();
  return () => { alive = false; };
}

const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

function renderChart(def, body) {
  const W = 300, H = 160, pad = 24;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': def.title });
  const max = Math.max(...def.data.map((d) => d.value), 0);
  const min = Math.min(...def.data.map((d) => d.value), 0);
  const range = max - min || 1;
  const y = (v) => H - pad - ((v - min) / range) * (H - 2 * pad);
  const n = def.data.length;
  const step = (W - 2 * pad) / n;
  svg.append(s('line', { x1: pad, x2: W - pad, y1: y(0), y2: y(0), class: 'axis' }));
  const pts = [];
  def.data.forEach((d, i) => {
    const cx = pad + step * i + step / 2;
    if (def.chartType === 'bar') {
      const top = Math.min(y(d.value), y(0));
      svg.append(s('rect', { x: cx - step * 0.35, y: top, width: step * 0.7, height: Math.max(1, Math.abs(y(d.value) - y(0))), rx: 3, class: 'bar' }));
    } else pts.push(`${cx},${y(d.value)}`);
    const lbl = s('text', { x: cx, y: H - 6, class: 'lbl', 'text-anchor': 'middle' });
    lbl.textContent = d.label;
    const val = s('text', { x: cx, y: y(d.value) - 4, class: 'val', 'text-anchor': 'middle' });
    val.textContent = String(d.value);
    svg.append(lbl, val);
  });
  if (pts.length) {
    svg.append(s('polyline', { points: pts.join(' '), class: 'line' }));
    pts.forEach((p) => { const [cx, cy] = p.split(','); svg.append(s('circle', { cx, cy, r: 3, class: 'dot' })); });
  }
  body.append(svg);
}

const RENDERERS = {
  note: renderNote, todo: renderTodo, countdown: renderCountdown, link: renderLink,
  clock: renderClock, weather: renderWeather, chart: renderChart,
};

/** Kutu gövdesini çizer, temizleme fonksiyonu döndürür. Hata olursa kutu içinde mesaj gösterir (Z9). */
export function renderWidgetBody(def, body, opts = {}) {
  body.replaceChildren();
  try {
    const cleanup = RENDERERS[def.type](def, body, opts);
    return typeof cleanup === 'function' ? cleanup : () => {};
  } catch (err) {
    body.replaceChildren(h('div', { class: 'error-inline', text: `Bu kutu çizilemedi: ${err.message}` }));
    return () => {};
  }
}

export { h };
