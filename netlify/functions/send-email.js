exports.handler = async function(event, context) {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: {
        'Access-Control-Allow-Origin': 'https://flexori.work',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
      },
      body: ''
    };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const headers = {
    'Access-Control-Allow-Origin': 'https://flexori.work',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };

  try {
    const { to, subject, html, addToAudience } = JSON.parse(event.body);
    const RESEND_API_KEY = process.env.RESEND_API_KEY;
    const RESEND_API_KEY_FULL = process.env.RESEND_API_KEY_FULL;
    const AUDIENCE_ID = '6e26b2aa-f4b4-4214-8b62-201be98e1a25';

    // Agregar al Audience de Resend si se solicita
    if (addToAudience && to && RESEND_API_KEY_FULL) {
      await fetch(`https://api.resend.com/audiences/${AUDIENCE_ID}/contacts`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY_FULL}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: to,
          unsubscribed: false
        })
      });
    }

    // Enviar email
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: 'Flexori <hola@flexori.work>',
        to: [to],
        subject: subject,
        html: html
      })
    });

    const data = await response.json();

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ success: true, id: data.id })
    };

  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: err.message })
    };
  }
};
