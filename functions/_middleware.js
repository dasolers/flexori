// No servir el código del repo como estático (auditoría 2026-12-29):
// Cloudflare Pages publica la raíz, así que sin esto cualquiera descargaba
// netlify/functions/* (con secretos hardcodeados), docs/, supabase/ y *.toml.
const BLOCKED_PREFIXES = ['/netlify/', '/docs/', '/supabase/', '/.github/', '/.wrangler/', '/functions/'];
const BLOCKED_FILES = new Set(['/netlify.toml', '/wrangler.toml', '/package.json', '/package-lock.json']);

export async function onRequest(context) {
  const { pathname } = new URL(context.request.url);
  const lower = pathname.toLowerCase();
  if (BLOCKED_PREFIXES.some(p => lower.startsWith(p)) || BLOCKED_FILES.has(lower) || lower.endsWith('.toml')) {
    return new Response('Not found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
    });
  }
  return context.next();
}
