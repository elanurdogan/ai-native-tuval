// Basit yerel oturum (Z1) ve kalıcılık (Z7): her şey tarayıcının localStorage'ında.
// Şifre düz metin saklanmaz: rastgele tuz + SHA-256 özeti saklanır.
// Not: Bu, sunucusuz bir sitede "kullanıcı adı ile yerel oturum"dur; aynı tarayıcıyı
// paylaşan kullanıcıları birbirinden ayırır, gerçek bir kimlik doğrulama sunucusu değildir.

const USERS = 'tuval:users';
const SESSION = 'tuval:session';
const canvasKey = (u) => `tuval:canvas:${u}`;
const settingsKey = (u) => `tuval:settings:${u}`;

const read = (k, dflt) => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : dflt;
  } catch {
    return dflt;
  }
};
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function normalizeUsername(u) {
  return String(u || '').trim().toLocaleLowerCase('tr-TR');
}

/** Giriş yapar; kullanıcı yoksa kaydeder. Dönüş: {ok, created?, error?} */
export async function login(username, password) {
  const u = normalizeUsername(username);
  if (!/^[a-z0-9çğıöşü_.-]{3,30}$/.test(u)) return { ok: false, error: 'Kullanıcı adı 3-30 karakter olmalı (harf, rakam, _ . -).' };
  if (!password || password.length < 4) return { ok: false, error: 'Şifre en az 4 karakter olmalı.' };
  const users = read(USERS, {});
  if (!users[u]) {
    const salt = crypto.getRandomValues(new Uint32Array(4)).join('-');
    users[u] = { salt, hash: await sha256(`${salt}:${password}`), created: new Date().toISOString() };
    write(USERS, users);
    localStorage.setItem(SESSION, u);
    return { ok: true, created: true, username: u };
  }
  const hash = await sha256(`${users[u].salt}:${password}`);
  if (hash !== users[u].hash) return { ok: false, error: 'Şifre yanlış.' };
  localStorage.setItem(SESSION, u);
  return { ok: true, created: false, username: u };
}

export function currentUser() {
  const u = localStorage.getItem(SESSION);
  return u && read(USERS, {})[u] ? u : null;
}

export function logout() {
  localStorage.removeItem(SESSION);
}

export function loadCanvas(u) {
  const c = read(canvasKey(u), { widgets: [] });
  return Array.isArray(c.widgets) ? c : { widgets: [] };
}

export function saveCanvas(u, canvas) {
  write(canvasKey(u), canvas);
}

export function loadSettings(u) {
  return { provider: 'gemini', apiKey: '', model: '', mode: 'llm', ...read(settingsKey(u), {}) };
}

export function saveSettings(u, s) {
  write(settingsKey(u), s);
}
