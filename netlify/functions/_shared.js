// Helpers compartidos de seguridad para las funciones de Flexori.
// Sin secretos: las claves se leen de variables de entorno en cada llamada.
const SUPABASE_URL = 'https://kkkgtwripyaxgmmdsqhg.supabase.co';
const ALLOWED_ORIGINS = ['https://flexori.work', 'https://www.flexori.work'];

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeHttpsUrl(v) {
  try {
    const u = new URL(String(v || ''));
    return u.protocol === 'https:' ? u.href : '';
  } catch (e) { return ''; }
}

function corsHeaders(event, methods) {
  const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || '';
  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': methods || 'POST, OPTIONS',
    'Vary': 'Origin'
  };
}

function timingSafeEqual(a, b) {
  const x = String(a == null ? '' : a);
  const y = String(b == null ? '' : b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x.charCodeAt(i % (x.length || 1)) || 0) ^ (y.charCodeAt(i % (y.length || 1)) || 0);
  return diff === 0 && x.length > 0;
}

function adminOk(password) {
  return !!process.env.ADMIN_PASSWORD && timingSafeEqual(password, process.env.ADMIN_PASSWORD);
}

function validEmail(v) {
  const e = String(v || '').trim().toLowerCase();
  return /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e) && e.length <= 254 ? e : '';
}

function clientIp(event) {
  const h = event.headers || {};
  return String(h['cf-connecting-ip'] || h['x-forwarded-for'] || h['client-ip'] || 'unknown').split(',')[0].trim();
}

// Rate limit en memoria por isolate (defensa básica; el límite fuerte va en WAF).
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  if (buckets.size > 5000) buckets.clear();
  const rec = buckets.get(key);
  if (!rec || now - rec.start > windowMs) { buckets.set(key, { count: 1, start: now }); return true; }
  if (rec.count >= max) return false;
  rec.count++;
  return true;
}

// Verifica el JWT de Supabase Auth y devuelve el usuario (o null).
async function verifyUser(event) {
  const auth = (event.headers && (event.headers.authorization || event.headers.Authorization)) || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 4096) return null;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!key) return null;
  try {
    const r = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: key, Authorization: 'Bearer ' + token }
    });
    if (!r.ok) return null;
    const user = await r.json();
    return user && user.email ? user : null;
  } catch (e) { return null; }
}

function serviceHeaders(extra) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  return Object.assign({
    apikey: key,
    Authorization: 'Bearer ' + key,
    'Content-Type': 'application/json'
  }, extra || {});
}

// ¿El email está en waitlist y no se dio de baja del correo semanal?
async function waitlistActive(email) {
  if (!process.env.SUPABASE_SERVICE_KEY) return false;
  try {
    const r = await fetch(
      SUPABASE_URL + '/rest/v1/waitlist?email=eq.' + encodeURIComponent(email) +
      '&select=email,weekly_jobs_unsubscribed_at&limit=1',
      { headers: serviceHeaders() }
    );
    if (!r.ok) return false;
    const rows = await r.json();
    return Array.isArray(rows) && rows.length > 0 && !rows[0].weekly_jobs_unsubscribed_at;
  } catch (e) { return false; }
}

async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

module.exports = {
  SUPABASE_URL, ALLOWED_ORIGINS, esc, safeHttpsUrl, corsHeaders,
  timingSafeEqual, adminOk, validEmail, clientIp, rateLimit,
  verifyUser, serviceHeaders, waitlistActive, hmacHex
};
