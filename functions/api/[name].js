// Adaptador Cloudflare Pages: reutiliza las funciones que vivían en Netlify.
// Las rutas pasan de /.netlify/functions/<nombre> a /api/<nombre>.
const handlers = {
  'admin-job-action': () => import('../../netlify/functions/admin-job-action.js'),
  'admin-jobs-list': () => import('../../netlify/functions/admin-jobs-list.js'),
  'admin-services': () => import('../../netlify/functions/admin-services.js'),
  'ai-proxy': () => import('../../netlify/functions/ai-proxy.js'),
  'ambassador-welcome': () => import('../../netlify/functions/ambassador-welcome.js'),
  'contact-talent': () => import('../../netlify/functions/contact-talent.js'),
  'create-checkout': () => import('../../netlify/functions/create-checkout.js'),
  'delete-account': () => import('../../netlify/functions/delete-account.js'),
  'followup-cron': () => import('../../netlify/functions/followup-cron.js'),
  'followup-response': () => import('../../netlify/functions/followup-response.js'),
  'get-audience-id': () => import('../../netlify/functions/get-audience-id.js'),
  'jobs-adzuna': () => import('../../netlify/functions/jobs-adzuna.js'),
  'jobs-getonboard': () => import('../../netlify/functions/jobs-getonboard.js'),
  'jobs-himalayas': () => import('../../netlify/functions/jobs-himalayas.js'),
  'jobs-remotejobs': () => import('../../netlify/functions/jobs-remotejobs.js'),
  'reactivation-batch': () => import('../../netlify/functions/reactivation-batch.js'),
  'reactivation-email': () => import('../../netlify/functions/reactivation-email.js'),
  'send-email': () => import('../../netlify/functions/send-email.js'),
  'service-approved-email': () => import('../../netlify/functions/service-approved-email.js'),
  'service-submitted-email': () => import('../../netlify/functions/service-submitted-email.js'),
  'stripe-webhook': () => import('../../netlify/functions/stripe-webhook.js'),
  'sync-audience': () => import('../../netlify/functions/sync-audience.js'),
  'unsubscribe-weekly': () => import('../../netlify/functions/unsubscribe-weekly.js'),
  'verify-access': () => import('../../netlify/functions/verify-access.js'),
  'weekly-jobs': () => import('../../netlify/functions/weekly-jobs.js'),
  'welcome-email': () => import('../../netlify/functions/welcome-email.js'),
  'score-email': () => import('../../netlify/functions/score-email.js'),
  'my-account': () => import('../../netlify/functions/my-account.js'),
  'admin-data': () => import('../../netlify/functions/admin-data.js'),
  'public-profile': () => import('../../netlify/functions/public-profile.js'),
  'members-count': () => import('../../netlify/functions/members-count.js')
};

// Funciones internas: solo con x-cron-secret (fail-closed si falta el secreto).
// send-email/reactivation-email/sync-audience/get-audience-id eran explotables
// por cualquiera sin credencial (auditoría 2026-12-29): quedan cerradas al público.
const cronOnly = new Set(['weekly-jobs', 'followup-cron', 'reactivation-batch',
  'send-email', 'reactivation-email', 'sync-audience', 'get-audience-id']);

function timingSafeEqual(a, b) {
  const x = String(a == null ? '' : a), y = String(b == null ? '' : b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x.charCodeAt(i % (x.length || 1)) || 0) ^ (y.charCodeAt(i % (y.length || 1)) || 0);
  return diff === 0 && x.length > 0;
}

const ALLOWED_ORIGINS = ['https://flexori.work', 'https://www.flexori.work'];

export async function onRequest(context) {
  const { request, env, params } = context;
  const name = params.name;
  const load = handlers[name];
  if (!load) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });

  if (cronOnly.has(name)) {
    const secret = request.headers.get('x-cron-secret');
    if (!env.CRON_SECRET || !timingSafeEqual(secret, env.CRON_SECRET)) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }
  }

  // Las funciones heredadas leen process.env; en Workers el entorno llega en context.env.
  const url = new URL(request.url);
  globalThis.process = { env: { ...env, URL: env.URL || url.origin } };

  // Límite de tamaño de body (ai-proxy recibe CV en base64: margen mayor).
  let rawBody = '';
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    rawBody = await request.text();
    const limit = name === 'ai-proxy' ? 6 * 1024 * 1024 : 256 * 1024;
    if (rawBody.length > limit) {
      return new Response(JSON.stringify({ error: 'Payload too large' }), { status: 413, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
  }

  const mod = await load();
  const handler = mod.handler || (mod.default && mod.default.handler);
  const headers = {};
  request.headers.forEach((v, k) => { headers[k] = v; });
  const event = {
    httpMethod: request.method,
    headers,
    queryStringParameters: Object.fromEntries(url.searchParams),
    body: rawBody,
    isBase64Encoded: false,
    path: url.pathname,
  };
  const result = await handler(event, {});
  const outHeaders = { ...(result.headers || {}) };
  outHeaders['Cache-Control'] = outHeaders['Cache-Control'] || 'no-store';
  outHeaders['X-Content-Type-Options'] = 'nosniff';
  // Nunca CORS abierto desde la API: solo el propio sitio.
  const origin = request.headers.get('origin') || '';
  if (outHeaders['Access-Control-Allow-Origin'] === '*' || ALLOWED_ORIGINS.includes(origin)) {
    outHeaders['Access-Control-Allow-Origin'] = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
    outHeaders['Vary'] = 'Origin';
  }
  return new Response(result.body ?? '', { status: result.statusCode || 200, headers: outHeaders });
}
