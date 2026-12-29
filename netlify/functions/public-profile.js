// Perfil público: solo perfiles marcados is_public y solo columnas públicas.
// Antes profile.html leía waitlist con anon sin filtrar is_public (email y CV incluidos).
const S = require('./_shared.js');
const COLS = 'id,full_name,job_title,country,industry,availability,languages,years_remote,bio,skills,linkedin_url,is_public';

exports.handler = async function (event) {
  const headers = S.corsHeaders(event, 'GET, OPTIONS');
  const reply = (code, obj) => ({ statusCode: code, headers, body: JSON.stringify(obj) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };
  if (event.httpMethod !== 'GET') return reply(405, { error: 'Method not allowed' });
  if (!S.rateLimit('public-profile:' + S.clientIp(event), 120, 3600e3)) return reply(429, { error: 'Demasiadas solicitudes' });

  const id = String((event.queryStringParameters || {}).id || '');
  if (!/^[0-9a-zA-Z-]{1,64}$/.test(id)) return reply(400, { error: 'Perfil inválido' });

  const r = await fetch(
    S.SUPABASE_URL + '/rest/v1/waitlist?id=eq.' + encodeURIComponent(id) +
    '&is_public=eq.true&select=' + COLS + '&limit=1',
    { headers: S.serviceHeaders() }
  );
  const rows = r.ok ? await r.json() : [];
  const p = Array.isArray(rows) ? rows[0] : null;
  if (!p) return reply(404, { error: 'Perfil no encontrado' });

  // Score sin exponer el email: se busca en servidor y solo sale el número.
  let score = null;
  try {
    const er = await fetch(
      S.SUPABASE_URL + '/rest/v1/waitlist?id=eq.' + encodeURIComponent(id) + '&select=email&limit=1',
      { headers: S.serviceHeaders() }
    );
    const erows = er.ok ? await er.json() : [];
    const email = erows && erows[0] && erows[0].email;
    if (email) {
      const sr = await fetch(
        S.SUPABASE_URL + '/rest/v1/employability_scores?email=eq.' + encodeURIComponent(email) +
        '&order=created_at.desc&limit=1&select=score,total_score',
        { headers: S.serviceHeaders() }
      );
      const scores = sr.ok ? await sr.json() : [];
      if (scores && scores[0]) score = parseInt(scores[0].total_score || scores[0].score, 10) || null;
    }
  } catch (e) {}

  p.linkedin_url = S.safeHttpsUrl(p.linkedin_url);
  return reply(200, { profile: p, score });
};
