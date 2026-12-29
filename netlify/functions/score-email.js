// Correo del Score: plantilla fija generada en servidor (nunca HTML del cliente).
// Solo a emails que ya están en waitlist y no se dieron de baja, con rate limit.
const S = require('./_shared.js');

const LABELS = {
  es: { subject: s => `Tu Score Flexori: ${s}/100`, title: 'Tu Score de Empleabilidad Remota', cta: 'Mejorar mi score en Flexori' },
  en: { subject: s => `Your Flexori Score: ${s}/100`, title: 'Your Remote Employability Score', cta: 'Improve my score on Flexori' },
  fr: { subject: s => `Votre Score Flexori: ${s}/100`, title: "Votre Score d'Employabilité", cta: 'Améliorer mon score' },
  pt: { subject: s => `Seu Score Flexori: ${s}/100`, title: 'Seu Score de Empregabilidade', cta: 'Melhorar meu score' }
};
const DIMS = ['Remote History', 'Remote Tools', 'Communication', 'Reliability', 'Setup', 'Languages', 'Portfolio', 'Flexibility'];

exports.handler = async function (event) {
  const headers = S.corsHeaders(event);
  const reply = (code, obj) => ({ statusCode: code, headers, body: JSON.stringify(obj) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return reply(400, { error: 'Datos inválidos' }); }
  const email = S.validEmail(body.email);
  const score = Math.round(Number(body.score));
  const lang = LABELS[body.language] ? body.language : 'es';
  if (!email || !Number.isFinite(score) || score < 0 || score > 100) return reply(400, { error: 'Datos inválidos' });

  if (!S.rateLimit('score-email:ip:' + S.clientIp(event), 10, 3600e3) ||
      !S.rateLimit('score-email:to:' + email, 3, 24 * 3600e3)) {
    return reply(429, { error: 'Demasiadas solicitudes. Intenta más tarde.' });
  }
  if (!(await S.waitlistActive(email))) return reply(403, { error: 'Email no registrado' });

  const breakdown = Array.isArray(body.breakdown) ? body.breakdown.slice(0, 8) : [];
  const rows = breakdown.map(b => {
    const dim = DIMS.includes(b && b.dimension) ? b.dimension : '';
    const max = Number(b && b.max);
    const val = Number(b && b.score);
    if (!dim || !Number.isFinite(max) || max <= 0 || !Number.isFinite(val)) return '';
    const pct = Math.max(0, Math.min(100, Math.round((val / max) * 100)));
    return `<tr><td style="padding:6px 0;font-size:13px;color:#A8A69E;">${S.esc(dim)}</td><td style="padding:6px 0;text-align:right;font-size:13px;font-weight:600;color:#1D9E75;">${pct}%</td></tr>`;
  }).join('');

  const t = LABELS[lang];
  const html = `<div style="background:#0D1321;padding:40px 20px;font-family:Arial,sans-serif;">
    <div style="max-width:560px;margin:0 auto;background:#131B2E;border-radius:20px;padding:36px;text-align:center;">
      <p style="font-size:20px;font-weight:800;color:#fff;margin:0 0 8px;">Flexori</p>
      <p style="font-size:48px;font-weight:800;color:#1D9E75;margin:16px 0 4px;">${score}<span style="font-size:16px;color:#A8A69E;"> / 100</span></p>
      <p style="font-size:18px;font-weight:700;color:#fff;margin:0 0 24px;">${S.esc(t.title)}</p>
      ${rows ? `<table style="width:100%;border-collapse:collapse;margin-bottom:24px;">${rows}</table>` : ''}
      <a href="https://flexori.work?score=true" style="display:inline-block;background:#1D9E75;color:#0D1321;border-radius:100px;padding:14px 32px;font-size:15px;font-weight:700;text-decoration:none;">${S.esc(t.cta)} →</a>
      <p style="font-size:12px;color:#A8A69E;margin:24px 0 0;">© 2026 Flexori · <a href="https://flexori.work" style="color:#A8A69E;">flexori.work</a></p>
    </div></div>`;

  const key = process.env.RESEND_API_KEY;
  if (!key) return reply(503, { error: 'Correo no configurado' });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Flexori <hola@flexori.work>', to: [email], subject: t.subject(score), html })
  });
  if (!res.ok) return reply(502, { error: 'No pudimos enviar el correo' });
  return reply(200, { ok: true });
};
