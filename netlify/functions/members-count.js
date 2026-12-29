// Contador agregado de miembros para la home (sin leer filas de waitlist con anon).
const S = require('./_shared.js');

exports.handler = async function (event) {
  const headers = Object.assign(S.corsHeaders(event, 'GET, OPTIONS'), { 'Cache-Control': 'public, max-age=3600' });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };
  if (event.httpMethod !== 'GET') return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };
  try {
    const r = await fetch(S.SUPABASE_URL + '/rest/v1/waitlist?select=email', {
      method: 'HEAD',
      headers: S.serviceHeaders({ Prefer: 'count=exact', Range: '0-0' })
    });
    const total = parseInt(String(r.headers.get('content-range') || '').split('/')[1] || '0', 10);
    return { statusCode: 200, headers, body: JSON.stringify({ total: Number.isFinite(total) ? total : 0 }) };
  } catch (e) {
    return { statusCode: 200, headers, body: JSON.stringify({ total: 0 }) };
  }
};
