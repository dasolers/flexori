// Baja del correo de empleos por rotación (weekly-jobs).
//
// El enlace de cada correo lleva email + token HMAC firmado con
// UNSUBSCRIBE_SECRET (o CRON_SECRET si no existe el primero), igual que en
// weekly-jobs.js. Sin token válido no se da de baja a nadie.
//
// GET  /api/unsubscribe-weekly?email=...&token=...  → página de confirmación
//      (los clientes de correo precargan enlaces; la baja solo ocurre al
//      confirmar con POST, para evitar bajas accidentales).
// POST con confirm=1 (formulario) o List-Unsubscribe=One-Click (RFC 8058,
//      botón de baja del propio cliente de correo) → registra la baja en
//      waitlist.weekly_jobs_unsubscribed_at.

const SUPABASE_URL = 'https://kkkgtwripyaxgmmdsqhg.supabase.co';

async function expectedToken(email, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(email.toLowerCase()));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function page(title, bodyHtml) {
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
    body: `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} — Flexori</title></head>
<body style="margin:0;background:#0D1321;font-family:Helvetica,Arial,sans-serif;color:#fff;">
<div style="max-width:480px;margin:60px auto;padding:32px 28px;background:#131B2E;border:1px solid rgba(29,158,117,0.25);border-radius:20px;text-align:center;">
<div style="font-size:20px;font-weight:800;color:#1D9E75;margin-bottom:20px;">Flexori</div>
${bodyHtml}
</div></body></html>`
  };
}

exports.handler = async function (event) {
  const params = (event && event.queryStringParameters) || {};
  const email = (params.email || '').trim();
  const token = (params.token || '').trim();
  const secret = process.env.UNSUBSCRIBE_SECRET || process.env.CRON_SECRET;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

  if (!email || !token || !secret || !SUPABASE_KEY) {
    return page('Enlace no válido', '<p style="color:#A8A69E;line-height:1.6;">Este enlace de baja no es válido. Si quieres dejar de recibir el correo de empleos, escríbenos a hola@flexori.work.</p>');
  }

  const valid = timingSafeEqual(token, await expectedToken(email, secret));
  if (!valid) {
    return page('Enlace no válido', '<p style="color:#A8A69E;line-height:1.6;">Este enlace de baja no es válido. Si quieres dejar de recibir el correo de empleos, escríbenos a hola@flexori.work.</p>');
  }

  const isPost = event && event.httpMethod === 'POST';
  const body = (event && event.body) || '';
  const oneClick = body.includes('List-Unsubscribe=One-Click');
  const confirmed = oneClick || body.includes('confirm=1');

  if (!isPost || !confirmed) {
    const action = `/api/unsubscribe-weekly?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`;
    return page('Cancelar suscripción', `
      <h1 style="font-size:20px;margin:0 0 12px;">¿Dejar de recibir el correo de empleos?</h1>
      <p style="color:#A8A69E;line-height:1.6;margin:0 0 24px;">Ya no te enviaremos el correo periódico de empleos remotos de Flexori. Tu cuenta y tu perfil no se borran.</p>
      <form method="POST" action="${action}">
        <input type="hidden" name="confirm" value="1">
        <button type="submit" style="background:#1D9E75;color:#0D1321;border:0;border-radius:100px;padding:14px 32px;font-size:15px;font-weight:700;cursor:pointer;">Sí, cancelar suscripción</button>
      </form>`);
  }

  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/waitlist?email=eq.${encodeURIComponent(email)}`,
    {
      method: 'PATCH',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify({ weekly_jobs_unsubscribed_at: new Date().toISOString() })
    }
  );

  if (!res.ok) {
    console.error('unsubscribe-weekly: fallo al registrar baja', res.status);
    return page('Algo falló', '<p style="color:#A8A69E;line-height:1.6;">No pudimos registrar tu baja. Escríbenos a hola@flexori.work y lo hacemos manualmente.</p>');
  }

  return page('Suscripción cancelada', `
    <h1 style="font-size:20px;margin:0 0 12px;">Listo, suscripción cancelada</h1>
    <p style="color:#A8A69E;line-height:1.6;margin:0;">Ya no recibirás el correo periódico de empleos. Puedes seguir usando Flexori cuando quieras en <a href="https://flexori.work" style="color:#1D9E75;">flexori.work</a>.</p>`);
};
