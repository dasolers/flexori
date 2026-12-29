// Datos de la propia cuenta (plan y LinkedIn) sin exponer la service_role al navegador.
// La identidad sale del JWT de Supabase verificado en servidor.
const S = require('./_shared.js');

exports.handler = async function (event) {
  const headers = S.corsHeaders(event);
  const reply = (code, obj) => ({ statusCode: code, headers, body: JSON.stringify(obj) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });
  if (!S.rateLimit('my-account:' + S.clientIp(event), 60, 3600e3)) return reply(429, { error: 'Demasiadas solicitudes' });

  const user = await S.verifyUser(event);
  if (!user) return reply(401, { error: 'Sesión inválida o expirada' });
  const email = String(user.email).toLowerCase();

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return reply(400, { error: 'Datos inválidos' }); }

  if (body.action === 'plan') {
    const r = await fetch(
      S.SUPABASE_URL + '/rest/v1/subscribers?email=eq.' + encodeURIComponent(email) +
      '&select=plan,status,token_expires_at&limit=1',
      { headers: S.serviceHeaders() }
    );
    const rows = r.ok ? await r.json() : [];
    const s = Array.isArray(rows) ? rows[0] : null;
    const active = !!s && s.status === 'active' && (!s.token_expires_at || new Date(s.token_expires_at) > new Date());
    return reply(200, { plan: active ? s.plan : 'free', status: active ? 'active' : 'free' });
  }

  if (body.action === 'set_linkedin') {
    const url = S.safeHttpsUrl(body.linkedin_url);
    let host = '';
    try { host = new URL(url).hostname; } catch (e) {}
    if (!url || !(host === 'linkedin.com' || host.endsWith('.linkedin.com'))) {
      return reply(400, { error: 'Debe ser una URL de LinkedIn' });
    }
    const r = await fetch(S.SUPABASE_URL + '/rest/v1/waitlist?email=eq.' + encodeURIComponent(email), {
      method: 'PATCH',
      headers: S.serviceHeaders({ Prefer: 'return=minimal' }),
      body: JSON.stringify({ linkedin_url: url })
    });
    if (!r.ok) return reply(502, { error: 'No pudimos guardar tu LinkedIn' });
    return reply(200, { ok: true, linkedin_url: url });
  }

  return reply(400, { error: 'Acción no válida' });
};
