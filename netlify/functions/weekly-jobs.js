// Correo de empleos por rotación gratuita por lotes.
//
// Antes: un Broadcast de Resend a toda la audiencia (~1.273 contactos), que
// supera el límite gratuito de marketing (1.000 contactos) y por eso fallaba.
// Ahora: envío transaccional individual a ~80 personas/día (límite gratuito
// transaccional: 100/día y 3.000/mes; se dejan ~20 de margen para correos de
// servicio). Con ~1.273 personas el ciclo completo tarda ~16 días, así que
// cada persona recibe el correo cada 2-3 semanas.
//
// La rotación sale de Supabase (tabla waitlist), ordenando por
// weekly_jobs_sent_at más antiguo, con quienes nunca lo han recibido primero.
// Tras cada envío aceptado por Resend se actualiza weekly_jobs_sent_at.
//
// Disparo: diario vía GitHub Actions (ver docs/correo-semanal-rotacion.md).
// La ruta /api/weekly-jobs exige header x-cron-secret (functions/api/[name].js).
//
// Modos (todos tras x-cron-secret):
//   POST /api/weekly-jobs              → envía el lote del día
//   POST /api/weekly-jobs?status=true  → conteos, no envía
//   POST /api/weekly-jobs?dry_run=true → empleos y destinatarios previstos, no envía
//   ?limit=N                           → tamaño del lote (máx. 80)

const SUPABASE_URL = 'https://kkkgtwripyaxgmmdsqhg.supabase.co';
const DAILY_BATCH = 80;          // bajo el límite gratuito de 100/día
const MIN_INTERVAL_DAYS = 13;    // nadie recibe más seguido que ~cada 2 semanas
const MIN_REAL_JOBS = 3;         // con menos empleos reales se cancela la corrida
const MAX_CONSECUTIVE_FAILURES = 5;

// Categorías operativas que queremos priorizar
const OPERATIVE_CATEGORIES = [
  'customer-support',
  'marketing',
  'sales',
  'writing',
  'hr',
  'business'
];

// Keywords operativas para filtrar
const OPERATIVE_KEYWORDS = [
  'virtual assistant', 'customer support', 'customer service',
  'community manager', 'social media', 'content writer',
  'copywriter', 'data entry', 'administrative', 'marketing',
  'sales', 'account manager', 'support specialist', 'success manager',
  'bilingual', 'spanish', 'español', 'coordinator', 'operations',
  'recruiter', 'hr', 'human resources', 'project manager',
  'product manager', 'growth', 'email marketing', 'seo'
];

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Token de baja firmado (HMAC-SHA256) para el enlace de cancelación.
// Secreto: UNSUBSCRIBE_SECRET si existe; si no, CRON_SECRET.
async function unsubscribeToken(email, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(email.toLowerCase()));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function fetchOperativeJobs() {
  const jobs = [];

  try {
    const promises = OPERATIVE_CATEGORIES.map(cat =>
      fetch(`https://remotive.com/api/remote-jobs?category=${cat}&limit=10`, {
        headers: { 'Accept': 'application/json' }
      }).then(r => r.json()).catch(() => ({ jobs: [] }))
    );

    const results = await Promise.all(promises);
    results.forEach(data => {
      (data.jobs || []).forEach(j => {
        if (!j.title || !j.company_name || !j.url) return;
        jobs.push({
          title: j.title,
          company: j.company_name,
          location: j.candidate_required_location || 'Ubicación sin confirmar',
          salary: j.salary || '',
          url: j.url,
          type: j.job_type ? j.job_type.replace(/_/g, '-') : 'Jornada sin confirmar',
          category: j.category || ''
        });
      });
    });
  } catch (e) {}

  const filtered = jobs.filter(j => {
    const text = (j.title + ' ' + j.category).toLowerCase();
    return OPERATIVE_KEYWORDS.some(kw => text.includes(kw));
  });

  const seen = new Set();
  const unique = filtered.filter(j => {
    const key = (j.title + j.company).toLowerCase().replace(/\s/g, '');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Solo empleos reales. Sin fallback inventado: si hay pocos, se envían los
  // que haya (si alcanzan el mínimo) o se cancela la corrida.
  return unique.slice(0, 5);
}

function buildEmailHTML(jobs, lang, unsubscribeUrl) {
  const t = {
    es: {
      subject: '🌍 Empleos Remotos de la Semana — Flexori',
      title: 'Los mejores empleos remotos',
      subtitle: 'de esta semana',
      intro: 'Seleccionamos empleos para todos los perfiles — desde básicos hasta avanzados.',
      apply: 'Ver empleo →',
      more: 'Ver todos los empleos →',
      unsub: 'Cancelar suscripción',
      footer: 'Eres parte de la comunidad Flexori'
    },
    en: {
      subject: '🌍 Remote Jobs of the Week — Flexori',
      title: 'Best remote jobs',
      subtitle: 'this week',
      intro: 'We handpicked remote jobs for all profiles — from entry level to senior.',
      apply: 'View job →',
      more: 'View all jobs →',
      unsub: 'Unsubscribe',
      footer: 'You are part of the Flexori community'
    },
    fr: {
      subject: '🌍 Emplois à Distance de la Semaine — Flexori',
      title: 'Meilleurs emplois à distance',
      subtitle: 'cette semaine',
      intro: 'Nous avons sélectionné des emplois pour tous les profils.',
      apply: "Voir l'emploi →",
      more: 'Voir tous les emplois →',
      unsub: 'Se désabonner',
      footer: 'Vous faites partie de la communauté Flexori'
    },
    pt: {
      subject: '🌍 Vagas Remotas da Semana — Flexori',
      title: 'Melhores vagas remotas',
      subtitle: 'desta semana',
      intro: 'Selecionamos vagas para todos os perfis.',
      apply: 'Ver vaga →',
      more: 'Ver todas as vagas →',
      unsub: 'Cancelar inscrição',
      footer: 'Você faz parte da comunidade Flexori'
    }
  }[lang] || {};

  const jobCards = jobs.map(j => `
    <div style="background:#1A2338;border:1px solid rgba(29,158,117,0.2);border-radius:14px;padding:20px;margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;">
        <div style="flex:1;min-width:0;">
          <div style="font-size:15px;font-weight:700;color:#ffffff;margin-bottom:4px;">${esc(j.title)}</div>
          <div style="font-size:13px;color:#A8A69E;">${esc(j.company)} · ${esc(j.location)}</div>
        </div>
        ${j.salary ? `<span style="background:rgba(29,158,117,0.15);color:#1D9E75;border:1px solid rgba(29,158,117,0.3);border-radius:100px;padding:4px 12px;font-size:12px;font-weight:600;white-space:nowrap;flex-shrink:0;">${esc(j.salary)}</span>` : ''}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <span style="background:rgba(107,163,214,0.15);color:#6ba3d6;border:1px solid rgba(107,163,214,0.3);border-radius:100px;padding:3px 10px;font-size:11px;">${esc(j.type)}</span>
        <a href="${esc(j.url)}" style="color:#1D9E75;font-size:13px;font-weight:600;text-decoration:none;">${t.apply}</a>
      </div>
    </div>
  `).join('');

  return {
    subject: t.subject,
    html: `<div style="background:#0D1321;padding:40px 20px;font-family:'Helvetica Neue',Arial,sans-serif;">
    <div style="max-width:560px;margin:0 auto;">
      <div style="text-align:center;margin-bottom:32px;">
        <div style="display:inline-flex;align-items:center;gap:10px;background:#131B2E;border:1px solid rgba(29,158,117,0.25);border-radius:100px;padding:10px 24px;">
          <span style="font-size:22px;font-weight:900;color:#1D9E75;">F</span>
          <span style="font-size:16px;font-weight:700;color:#fff;">Flexori</span>
        </div>
      </div>
      <div style="background:#131B2E;border:1px solid rgba(29,158,117,0.2);border-radius:20px;overflow:hidden;">
        <div style="height:3px;background:linear-gradient(90deg,transparent,#1D9E75,transparent);"></div>
        <div style="padding:32px 28px;">
          <div style="text-align:center;margin-bottom:28px;">
            <div style="font-size:32px;margin-bottom:12px;">🌍</div>
            <h1 style="font-size:24px;font-weight:800;color:#fff;margin:0 0 6px;">${t.title}</h1>
            <p style="font-size:16px;color:#1D9E75;font-weight:600;margin:0 0 12px;">${t.subtitle}</p>
            <p style="font-size:14px;color:#A8A69E;margin:0;line-height:1.6;">${t.intro}</p>
          </div>
          ${jobCards}
          <div style="text-align:center;margin-top:24px;">
            <a href="https://flexori.work/jobs.html" style="display:inline-block;background:#1D9E75;color:#0D1321;border-radius:100px;padding:14px 32px;font-size:15px;font-weight:700;text-decoration:none;">${t.more}</a>
          </div>
        </div>
      </div>

      <div style="background:#131B2E;border:1px solid rgba(29,95,163,0.2);border-radius:16px;padding:24px;margin-top:16px;text-align:center;">
        <div style="font-size:14px;color:#A8A69E;margin-bottom:16px;">¿Ya completaste tu Remote Digital Passport?</div>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <a href="https://flexori.work/dashboard.html" style="display:inline-block;background:#1D9E75;color:#0D1321;border-radius:100px;padding:10px 20px;font-size:13px;font-weight:700;text-decoration:none;">Mi Dashboard →</a>
          <a href="https://flexori.work/profile.html" style="display:inline-block;background:rgba(29,95,163,0.15);border:1px solid rgba(29,95,163,0.3);color:#6ba3d6;border-radius:100px;padding:10px 20px;font-size:13px;font-weight:700;text-decoration:none;">Completar Perfil →</a>
        </div>
      </div>

      <p style="text-align:center;margin-top:24px;font-size:12px;color:rgba(168,166,158,0.5);">
        ${t.footer} · <a href="https://flexori.work" style="color:rgba(168,166,158,0.5);">flexori.work</a><br>
        <a href="${esc(unsubscribeUrl)}" style="color:rgba(168,166,158,0.4);">${t.unsub}</a>
      </p>
    </div>
  </div>`
  };
}

async function notifyFailure(key, stage, detail) {
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Flexori Alertas <hola@flexori.work>',
        to: 'hola@flexori.work',
        subject: '⚠️ Falló el correo de empleos por rotación',
        html: `<p>El envío por rotación falló en la etapa: <strong>${esc(stage)}</strong>.</p><pre style="white-space:pre-wrap;font-size:12px">${esc(JSON.stringify(detail, null, 2))}</pre><p>Revisa Cloudflare Pages → Logs y Resend.</p>`
      })
    });
  } catch (e) { console.error('notifyFailure error', e); }
}

exports.handler = async function (event, context) {
  const headers = { 'Content-Type': 'application/json' };
  const params = (event && event.queryStringParameters) || {};
  const batchSize = Math.max(1, Math.min(parseInt(params.limit) || DAILY_BATCH, DAILY_BATCH));

  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
  const RESEND_KEY = process.env.RESEND_API_KEY_FULL || process.env.RESEND_API_KEY;
  const UNSUB_SECRET = process.env.UNSUBSCRIBE_SECRET || process.env.CRON_SECRET;

  if (!SUPABASE_KEY || !RESEND_KEY || !UNSUB_SECRET) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: 'Faltan variables de entorno (SUPABASE_SERVICE_KEY, RESEND_API_KEY_FULL, UNSUBSCRIBE_SECRET o CRON_SECRET)' }) };
  }

  const supaHeaders = {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json'
  };

  // Elegibles hoy: sin baja, y nunca recibieron o recibieron hace >= MIN_INTERVAL_DAYS.
  const cutoff = new Date(Date.now() - MIN_INTERVAL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const eligibleFilter =
    `weekly_jobs_unsubscribed_at=is.null`
    + `&or=(weekly_jobs_sent_at.is.null,weekly_jobs_sent_at.lt.${encodeURIComponent(cutoff)})`;

  try {
    if (params.status === 'true') {
      const count = async (filter) => {
        // PostgREST devuelve máximo 1.000 filas por petición: paginar.
        const emails = new Set();
        for (let offset = 0; ; offset += 1000) {
          const r = await fetch(
            `${SUPABASE_URL}/rest/v1/waitlist?select=email&${filter}&order=email.asc&limit=1000&offset=${offset}`,
            { headers: supaHeaders }
          );
          const rows = await r.json();
          if (!Array.isArray(rows)) throw new Error('Supabase: ' + JSON.stringify(rows).slice(0, 200));
          rows.forEach(x => { const e = (x.email || '').toLowerCase(); if (e) emails.add(e); });
          if (rows.length < 1000) break;
        }
        return emails.size;
      };
      const total = await count('email=not.is.null');
      const eligible = await count(eligibleFilter);
      const unsubscribed = await count('weekly_jobs_unsubscribed_at=not.is.null');
      return {
        statusCode: 200, headers,
        body: JSON.stringify({
          total_en_waitlist: total,
          elegibles_hoy: eligible,
          dados_de_baja: unsubscribed,
          lote_diario: batchSize,
          dias_para_ciclo_completo_aprox: Math.ceil(Math.max(total - unsubscribed, 0) / batchSize)
        }, null, 2)
      };
    }

    const jobs = await fetchOperativeJobs();
    if (!jobs || jobs.length < MIN_REAL_JOBS) {
      // Sin empleos reales suficientes no se envía nada (nunca inventados).
      console.warn('Corrida cancelada: empleos reales insuficientes', jobs && jobs.length);
      return {
        statusCode: 200, headers,
        body: JSON.stringify({ skipped: true, reason: 'empleos reales insuficientes', jobs_found: jobs ? jobs.length : 0, enviados: 0 })
      };
    }

    // Lote del día: los que llevan más tiempo sin recibir, nunca-recibidos primero.
    const query = `${SUPABASE_URL}/rest/v1/waitlist?select=email,weekly_jobs_sent_at`
      + `&${eligibleFilter}`
      + `&order=weekly_jobs_sent_at.asc.nullsfirst,created_at.asc`
      + `&limit=${batchSize * 2}`; // margen para deduplicar correos repetidos
    const res = await fetch(query, { headers: supaHeaders });
    const rows = await res.json();
    if (!Array.isArray(rows)) {
      await notifyFailure(RESEND_KEY, 'consultar waitlist', rows);
      return { statusCode: 500, headers, body: JSON.stringify({ error: 'Supabase query failed', details: rows }) };
    }

    const seen = new Set();
    const recipients = [];
    for (const row of rows) {
      const email = (row.email || '').trim();
      const key = email.toLowerCase();
      if (!email || seen.has(key)) continue;
      seen.add(key);
      recipients.push(email);
      if (recipients.length >= batchSize) break;
    }

    if (params.dry_run === 'true') {
      return {
        statusCode: 200, headers,
        body: JSON.stringify({
          dry_run: true,
          empleos: jobs.map(j => `${j.title} — ${j.company}`),
          destinatarios_previstos: recipients.length,
          enviados: 0
        }, null, 2)
      };
    }

    // Envío en UN solo lote de Resend (hasta 100) y registro en UNA sola
    // actualización de Supabase. Cloudflare Workers gratis permite 50
    // subpeticiones por invocación: enviar y registrar correo a correo
    // (2 por persona) agotaba el límite a mitad del lote de 80.
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const batchRecipients = recipients.filter(e => validEmail.test(e));
    let sent = 0;
    const failed = recipients.length - batchRecipients.length;
    let stoppedReason = null;

    const payload = [];
    for (const email of batchRecipients) {
      const token = await unsubscribeToken(email, UNSUB_SECRET);
      const unsubscribeUrl = `https://flexori.work/api/unsubscribe-weekly?email=${encodeURIComponent(email)}&token=${token}`;
      const emailContent = buildEmailHTML(jobs, 'es', unsubscribeUrl);
      payload.push({
        from: 'Flexori <hola@flexori.work>',
        to: email,
        subject: emailContent.subject,
        html: emailContent.html,
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
        }
      });
    }

    const emailRes = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!emailRes.ok) {
      const err = await emailRes.json().catch(() => ({}));
      const msg = (err.message || err.name || '').toLowerCase();
      stoppedReason = (emailRes.status === 429 || msg.includes('quota') || msg.includes('rate') || msg.includes('limit'))
        ? 'límite diario de Resend alcanzado; se continúa mañana'
        : 'Resend rechazó el lote';
      await notifyFailure(RESEND_KEY, 'enviar lote', { status: emailRes.status, err, enviados: 0 });
      return {
        statusCode: 500, headers,
        body: JSON.stringify({ success: false, enviados: 0, fallidos: recipients.length, detenido_por: stoppedReason, error: err })
      };
    }
    sent = batchRecipients.length;

    // Registrar el envío de todo el lote para que la rotación avance.
    const inList = batchRecipients.map(e => `"${e.replace(/"/g, '')}"`).join(',');
    const patchRes = await fetch(
      `${SUPABASE_URL}/rest/v1/waitlist?email=in.(${encodeURIComponent(inList)})`,
      {
        method: 'PATCH',
        headers: { ...supaHeaders, 'Prefer': 'return=minimal' },
        body: JSON.stringify({ weekly_jobs_sent_at: new Date().toISOString() })
      }
    );
    if (!patchRes.ok) {
      await notifyFailure(RESEND_KEY, 'registrar progreso', { status: patchRes.status, enviados: sent });
      return {
        statusCode: 500, headers,
        body: JSON.stringify({ success: false, enviados: sent, fallidos: failed, detenido_por: 'no se pudo registrar el progreso en Supabase' })
      };
    }

    console.log('Rotación diaria:', sent, 'enviados,', failed, 'fallidos,', jobs.length, 'empleos');
    return {
      statusCode: 200, headers,
      body: JSON.stringify({
        success: true,
        enviados: sent,
        fallidos: failed,
        destinatarios_en_lote: recipients.length,
        empleos_mostrados: jobs.map(j => j.title),
        detenido_por: stoppedReason
      })
    };
  } catch (err) {
    console.error('weekly-jobs error', err);
    await notifyFailure(RESEND_KEY, 'excepción', { message: err.message });
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
