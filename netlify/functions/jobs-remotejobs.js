const F = require('../../jobs-normalize.js');

/* RemoteJobs.org — API pública gratuita sin clave (verificado 2026-12-29).
   Términos: enlace visible a RemoteJobs.org y mantener intacto el enlace
   de aplicación; descripciones de terceros pertenecen a sus dueños, por eso
   se muestra solo un extracto corto y se enlaza a la oferta original. */
exports.handler = async function (event, context) {
  const headers = {
    'Access-Control-Allow-Origin': 'https://flexori.work',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  const queries = [
    'type=part-time&country=ES&workArrangement=remote&limit=50',
    'type=part-time&workArrangement=remote&limit=50'
  ];
  try {
    const results = await Promise.allSettled(queries.map(async (q) => {
      const r = await fetch('https://remotejobs.org/api/v1/jobs?' + q, {
        headers: { 'Accept': 'application/json', 'User-Agent': 'Flexori/1.0 (+https://flexori.work)' }
      });
      if (!r.ok) return [];
      const d = await r.json();
      return d.data || [];
    }));
    const raw = results.filter(r => r.status === 'fulfilled').flatMap(r => r.value);
    const seen = new Set();
    const jobs = raw.filter(j => {
      const k = String(j.id || j.url);
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).map(j => {
      const loc = j.location_normalization || {};
      const allowed = loc.allowed_countries || [];
      const worldwide = loc.scope === 'worldwide' && loc.status === 'known';
      return F.normalizeJob({
        id: 'rj_' + (j.id || j.url),
        title: j.title || '',
        company: typeof j.company === 'string' ? j.company : (j.company && j.company.name) || '',
        logo: '',
        category: (j.category && j.category.name) || j.category || '',
        tags: [],
        employmentType: F.normalizeEmployment(j.employment_types || j.type),
        eligibility: F.normalizeEligibility(j.location || '', {
          countries: allowed,
          worldwideConfirmed: worldwide
        }),
        workMode: F.normalizeWorkMode(loc.work_arrangement || 'remote', 'remote'),
        salary: F.salaryObject(j.salary_min, j.salary_max, j.salary_currency, j.salary_period, false, j.salary_text || ''),
        date: j.posted_at || new Date().toISOString(),
        url: j.apply_url || j.url || '',
        description: (j.description || '').replace(/<[^>]+>/g, '').slice(0, 300),
        source: 'RemoteJobs.org',
        attribution: 'https://remotejobs.org'
      });
    });
    return { statusCode: 200, headers, body: JSON.stringify({ jobs, counters: F.counters(jobs) }) };
  } catch (err) {
    return { statusCode: 200, headers, body: JSON.stringify({ jobs: [], error: err.message }) };
  }
};
