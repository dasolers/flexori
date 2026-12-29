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
  'welcome-email': () => import('../../netlify/functions/welcome-email.js')
};

// Funciones que solo debe invocar un cron (antes Netlify bloqueaba su URL pública).
const cronOnly = new Set(['weekly-jobs', 'followup-cron', 'reactivation-batch']);

export async function onRequest(context) {
  const { request, env, params } = context;
  const name = params.name;
  const load = handlers[name];
  if (!load) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });

  if (cronOnly.has(name)) {
    const secret = request.headers.get('x-cron-secret');
    if (!env.CRON_SECRET || secret !== env.CRON_SECRET) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }
  }

  // Las funciones heredadas leen process.env; en Workers el entorno llega en context.env.
  const url = new URL(request.url);
  globalThis.process = { env: { ...env, URL: env.URL || url.origin } };

  const mod = await load();
  const handler = mod.handler || (mod.default && mod.default.handler);
  const headers = {};
  request.headers.forEach((v, k) => { headers[k] = v; });
  const event = {
    httpMethod: request.method,
    headers,
    queryStringParameters: Object.fromEntries(url.searchParams),
    body: request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text(),
    isBase64Encoded: false,
    path: url.pathname,
  };
  const result = await handler(event, {});
  return new Response(result.body ?? '', { status: result.statusCode || 200, headers: result.headers || {} });
}
