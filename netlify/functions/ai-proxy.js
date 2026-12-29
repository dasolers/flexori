const S = require('./_shared.js');
// Proxy seguro de IA — usa Google Gemini (free tier)
// Recibe requests en formato Anthropic-style y responde en el mismo formato,
// así cv-optimizer.html y services.html no necesitan cambios.
exports.handler = async function(event) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': 'https://flexori.work',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };

  let KEY = process.env.GEMINI_KEY || process.env.GEMINI_API_KEY;

  if (!KEY) {
    return { statusCode: 503, headers, body: JSON.stringify({ error: 'AI no configurada aún' }) };
  }

  const user = await S.verifyUser(event);
  if (!user) return { statusCode: 401, headers, body: JSON.stringify({ error: 'Inicia sesión para usar la IA' }) };
  if (!S.rateLimit('ai:' + String(user.email).toLowerCase(), 20, 3600e3) ||
      !S.rateLimit('ai:ip:' + S.clientIp(event), 40, 3600e3)) {
    return { statusCode: 429, headers, body: JSON.stringify({ error: 'Límite de IA alcanzado. Intenta más tarde.' }) };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    if (!body.messages || !Array.isArray(body.messages)) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid request' }) };
    }
    if (JSON.stringify(body.messages).length > 80000) {
      return { statusCode: 413, headers, body: JSON.stringify({ error: 'Request too large' }) };
    }

    // Convertir mensajes formato Anthropic → Gemini
    const contents = body.messages.map(function(m) {
      var parts = [];
      if (typeof m.content === 'string') {
        parts.push({ text: m.content });
      } else if (Array.isArray(m.content)) {
        m.content.forEach(function(block) {
          if (block.type === 'text') parts.push({ text: block.text });
          else if (block.type === 'document' && block.source && block.source.type === 'base64') {
            parts.push({ inline_data: { mime_type: block.source.media_type, data: block.source.data } });
          } else if (block.type === 'image' && block.source && block.source.type === 'base64') {
            parts.push({ inline_data: { mime_type: block.source.media_type, data: block.source.data } });
          }
        });
      }
      return { role: m.role === 'assistant' ? 'model' : 'user', parts: parts };
    });

    const payload = {
      contents: contents,
      generationConfig: { maxOutputTokens: Math.min(body.max_tokens || 1500, 2000), thinkingConfig: { thinkingBudget: 0 } }
    };
    if (body.system) {
      payload.system_instruction = { parts: [{ text: body.system }] };
    }

    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(payload) }
    );

    const data = await res.json();

    if (!res.ok) {
      return { statusCode: res.status, headers, body: JSON.stringify({ error: (data.error && data.error.message) || 'Gemini error' }) };
    }

    // Convertir respuesta Gemini → formato Anthropic (lo que esperan las páginas)
    var text = '';
    try {
      text = data.candidates[0].content.parts.map(function(p){ return p.text || ''; }).join('');
    } catch(e) {}

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ content: [{ type: 'text', text: text }] })
    };
  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message }) };
  }
};
