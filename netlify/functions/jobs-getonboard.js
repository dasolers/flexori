const F = require('../../jobs-normalize.js');

exports.handler = async function (event, context) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': 'https://flexori.work',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers, body: '' };

  try {
    const url = 'https://www.getonbrd.com/api/v0/search/jobs?query=&per_page=100&expand[]=company';
    const res = await fetch(url, { headers: { 'Accept': 'application/json', 'User-Agent': 'Flexori/1.0' } });
    if (!res.ok) throw new Error('Get on Board API error: ' + res.status);
    const data = await res.json();

    const jobs = (data.data || []).filter(j => j.attributes).map(j => {
      const a = j.attributes;
      const company = a.company && a.company.data ? a.company.data.attributes : {};
      const modality = a.remote_modality || '';
      const countries = (a.countries || []).filter(c => c && c.toLowerCase() !== 'remote');
      const fullyRemote = modality === 'fully_remote';
      return F.normalizeJob({
        id: 'gob' + j.id,
        title: a.title || '',
        company: company.name || '',
        logo: company.logo || company.logo_url || '',
        category: a.category_name || '',
        tags: [],
        // GetOnBoard no publica jornada fiable: modality_name es modalidad, no jornada.
        employmentType: 'unknown',
        eligibility: F.normalizeEligibility(
          countries.length ? countries.join(', ') : (a.remote_zone || ''),
          { countries, worldwideConfirmed: fullyRemote && !countries.length }
        ),
        workMode: F.normalizeWorkMode(modality, a.remote ? 'remote' : 'unknown'),
        url: 'https://www.getonbrd.com/jobs/' + j.id,
        date: a.published_at ? new Date(a.published_at * 1000).toISOString() : new Date().toISOString(),
        salary: F.salaryObject(a.min_salary, a.max_salary, 'USD', 'month', false),
        description: (a.description || '').replace(/<[^>]+>/g, '').slice(0, 500),
        source: 'GetOnBoard',
        language: a.lang || ''
      });
    });

    return { statusCode: 200, headers, body: JSON.stringify({ jobs, counters: F.counters(jobs) }) };
  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: err.message, jobs: [] }) };
  }
};
