const F = require('../../jobs-normalize.js');

exports.handler = async function (event, context) {
  const headers = {
    'Access-Control-Allow-Origin': 'https://flexori.work',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    // Carga general + páginas siguientes: Himalayas devuelve 20 por llamada;
    // offset permite ver más allá de la primera página (donde casi todo es full-time).
    const pages = [0, 20, 40, 60, 80];
    const results = await Promise.allSettled(pages.map(async (offset) => {
      const r = await fetch('https://himalayas.app/jobs/api?limit=20&offset=' + offset, {
        headers: { 'Accept': 'application/json' }
      });
      if (!r.ok) return [];
      const d = await r.json();
      return d.jobs || [];
    }));
    const raw = results.filter(r => r.status === 'fulfilled').flatMap(r => r.value);

    const jobs = raw.map(j => {
      const restrictions = Array.isArray(j.locationRestrictions) ? j.locationRestrictions : null;
      return F.normalizeJob({
        id: 'hm_' + (j.guid || j.applicationLink || j.title),
        title: j.title,
        company: j.companyName || j.company || '',
        logo: j.companyLogo || '',
        category: j.categories ? j.categories[0] : '',
        tags: (j.categories || []).slice(0, 4),
        employmentType: F.normalizeEmployment(j.employmentType),
        eligibility: F.normalizeEligibility(
          restrictions && restrictions.length ? restrictions.join(', ') : '',
          { countries: restrictions || [], worldwideConfirmed: Array.isArray(restrictions) && restrictions.length === 0 }
        ),
        workMode: 'remote',
        salary: F.salaryObject(j.minSalary, j.maxSalary, j.currency, j.salaryPeriod, false),
        date: j.pubDate || new Date().toISOString(),
        url: j.applicationLink || j.url || '',
        description: j.description ? j.description.replace(/<[^>]+>/g, '').slice(0, 300) : (j.excerpt || ''),
        source: 'Himalayas'
      });
    });

    return { statusCode: 200, headers, body: JSON.stringify({ jobs, counters: F.counters(jobs) }) };
  } catch (err) {
    return { statusCode: 200, headers, body: JSON.stringify({ jobs: [], error: err.message }) };
  }
};
