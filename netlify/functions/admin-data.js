// Datos del panel admin (waitlist, embajadores, referidos) con service key en servidor.
// Antes el admin los leía con la anon key: cualquiera podía leer la waitlist completa.
const S = require('./_shared.js');

const TABLES = {
  waitlist: 'waitlist?select=email,created_at,lang&order=created_at.desc',
  ambassadors: 'ambassadors?select=id,name,email,country,ref_code,referral_count,total_referrals,paypal_email,status,created_at&order=created_at.desc',
  referrals: 'referrals?select=referred_email,ref_code,created_at&order=created_at.desc&limit=50'
};

exports.handler = async function (event) {
  const headers = S.corsHeaders(event);
  const reply = (code, obj) => ({ statusCode: code, headers, body: JSON.stringify(obj) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });
  if (!S.rateLimit('admin:' + S.clientIp(event), 30, 15 * 60e3)) return reply(429, { error: 'Demasiados intentos. Espera unos minutos.' });

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return reply(400, { error: 'Datos inválidos' }); }
  if (!S.adminOk(body.adminPassword)) return reply(401, { error: 'Unauthorized' });

  if (body.action === 'update_ambassador') {
    const id = String(body.id || '');
    if (!/^[0-9a-zA-Z-]{1,64}$/.test(id) || !['pending', 'active', 'rejected'].includes(body.status)) {
      return reply(400, { error: 'Parámetros inválidos' });
    }
    const r = await fetch(S.SUPABASE_URL + '/rest/v1/ambassadors?id=eq.' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: S.serviceHeaders({ Prefer: 'return=minimal' }),
      body: JSON.stringify({ status: body.status })
    });
    return r.ok ? reply(200, { success: true }) : reply(502, { error: 'No se pudo actualizar' });
  }

  const path = TABLES[body.action];
  if (!path) return reply(400, { error: 'Acción no válida' });

  // Paginar (PostgREST devuelve máx. 1.000 filas por petición).
  const all = [];
  for (let from = 0; from < 20000; from += 1000) {
    const r = await fetch(S.SUPABASE_URL + '/rest/v1/' + path, {
      headers: S.serviceHeaders({ 'Range-Unit': 'items', Range: from + '-' + (from + 999) })
    });
    if (!r.ok) return reply(502, { error: 'No pudimos cargar los datos' });
    const page = await r.json();
    if (!Array.isArray(page)) break;
    all.push(...page);
    if (page.length < 1000) break;
  }
  return reply(200, { rows: all, total: all.length });
};
