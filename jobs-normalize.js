/* Flexori — normalización honesta de ofertas.
   Regla: si la fuente no lo confirma, es «unknown» («sin confirmar»).
   Nunca se convierte un hueco en full-time ni en worldwide.
   UMD: navegador (window.FlexoriJobs) y Node (require) para las funciones. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FlexoriJobs = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EUROPE = ['spain','españa','espana','portugal','france','francia','germany','alemania','deutschland','italy','italia','netherlands','holanda','belgium','bélgica','ireland','irlanda','united kingdom','uk','england','inglaterra','poland','polonia','romania','rumanía','greece','grecia','sweden','suecia','norway','noruega','denmark','dinamarca','finland','finlandia','austria','switzerland','suiza','czech','chequia','hungary','hungría','croatia','croacia','bulgaria','slovakia','eslovaquia','slovenia','eslovenia','estonia','latvia','letonia','lithuania','lituania','luxembourg','luxemburgo','malta','cyprus','chipre','iceland','islandia','ukraine','ucrania','serbia','albania','montenegro','bosnia','macedonia','moldova','georgia','armenia'];
  var LATAM = ['latam','latin america','américa latina','america latina','colombia','mexico','méxico','argentina','chile','peru','perú','brazil','brasil','venezuela','ecuador','guatemala','costa rica','bolivia','uruguay','paraguay','panama','panamá','dominican republic','república dominicana','honduras','el salvador','nicaragua','cuba','puerto rico'];
  var USA = ['usa','united states','estados unidos','u.s.','canada','canadá','north america','américa del norte'];
  var WORLDWIDE_WORDS = ['worldwide','anywhere in the world','anywhere','global','remote - worldwide','world wide','todo el mundo','mundial'];

  function text(v) {
    if (Array.isArray(v)) return v.filter(Boolean).join(' ');
    return v == null ? '' : String(v);
  }
  function low(v) { return text(v).toLowerCase().trim(); }

  function normalizeEmployment(value) {
    var t = low(value).replace(/[_-]+/g, ' ');
    if (!t) return 'unknown';
    if (/(part time|parttime|teilzeit|medio tiempo|media jornada|per diem)/.test(t)) return 'part_time';
    if (/(intern|internship|practic|becari|volunteer|voluntari)/.test(t)) return 'internship';
    if (/(freelance|autonom|independent contractor)/.test(t)) return 'freelance';
    if (/(temporary|temp\b|fixed term|befristet|temporal)/.test(t)) return 'temporary';
    if (/(contract|contractor|contrato|unbefristeter arbeitsvertrag)/.test(t) && !/(full time|fulltime|vollzeit|tiempo completo)/.test(t)) return 'contract';
    if (/(full time|fulltime|vollzeit|tiempo completo|jornada completa|permanent)/.test(t)) return 'full_time';
    if (/(contract|contractor|contrato)/.test(t)) return 'contract';
    return 'unknown';
  }

  function regionsFor(txt) {
    var t = ' ' + low(txt) + ' ';
    var regions = [];
    function has(list) { return list.some(function (w) { return t.indexOf(w) !== -1; }); }
    if (/\beurope\b|\beuropa\b|\bemea\b|\beu\b/.test(t) || has(EUROPE)) regions.push('europe');
    if (has(LATAM)) regions.push('latam');
    if (has(USA)) regions.push('usa');
    if (/\b(spain|españa|espana)\b/.test(t)) regions.push('spain');
    if (/\b(asia|apac|pacific|india|singapore|japan|australia)\b/.test(t)) regions.push('asia');
    return regions;
  }

  /* eligibility: {kind:'worldwide'|'restricted'|'unknown', countries:[], regions:[], text:''}
     opts.worldwideConfirmed: la fuente lo afirma sin contradicción (array vacío Himalayas,
     jobGeo Anywhere, fully_remote GetOnBoard, scope worldwide RemoteJobs). */
  function normalizeEligibility(locationText, opts) {
    opts = opts || {};
    var txt = text(locationText).trim();
    var countries = Array.isArray(opts.countries) ? opts.countries.filter(Boolean) : [];
    if (opts.worldwideConfirmed && !countries.length) {
      return { kind: 'worldwide', countries: [], regions: ['worldwide'], text: txt || 'Worldwide' };
    }
    if (countries.length) {
      return { kind: 'restricted', countries: countries, regions: regionsFor(countries.join(' ') + ' ' + txt), text: txt || countries.join(', ') };
    }
    var t = low(txt);
    if (!t || t === 'remote' || t === 'flexible/remote' || t === 'flexible / remote' || t === 'remoto') {
      return { kind: 'unknown', countries: [], regions: [], text: txt };
    }
    var regions = regionsFor(txt);
    var saysWorldwide = WORLDWIDE_WORDS.some(function (w) { return t.indexOf(w) !== -1; });
    if (saysWorldwide && !regions.length) {
      return { kind: 'worldwide', countries: [], regions: ['worldwide'], text: txt };
    }
    if (regions.length || t.length > 1) {
      return { kind: 'restricted', countries: [], regions: regions, text: txt };
    }
    return { kind: 'unknown', countries: [], regions: [], text: txt };
  }

  function normalizeWorkMode(value, fallback) {
    var t = low(value);
    if (/(hybrid|híbrido|hibrido)/.test(t)) return 'hybrid';
    if (/(on ?site|presencial|no_remote|no remote|in office|in-office)/.test(t)) return 'onsite';
    if (/(remote|remoto|fully_remote|remote_local|temporarily_remote|work from home|teletrabajo)/.test(t)) return 'remote';
    return fallback || 'unknown';
  }

  function salaryObject(min, max, currency, period, predicted, rawText) {
    var lo = Number(min) || null, hi = Number(max) || null;
    if (!lo && !hi && !rawText) return null;
    var cur = currency || '';
    var per = period || '';
    var label = rawText || '';
    if (!label && (lo || hi)) {
      var fmt = function (n) { return n >= 1000 ? Math.round(n / 100) / 10 + 'k' : String(Math.round(n)); };
      label = (cur === 'EUR' ? '€' : cur === 'USD' || !cur ? '$' : cur + ' ') +
        (lo && hi && hi !== lo ? fmt(lo) + '–' + fmt(hi) : fmt(hi || lo)) +
        (per ? '/' + ({ annual: 'año', yearly: 'año', year: 'año', monthly: 'mes', month: 'mes', hourly: 'hora', hour: 'hora', weekly: 'semana', week: 'semana' }[low(per)] || per) : '') +
        (predicted ? ' (estimado)' : '');
    }
    return { min: lo, max: hi, currency: cur, period: per, predicted: !!predicted, text: label };
  }

  var LABELS = {
    es: { full_time: 'Tiempo completo', part_time: 'Medio tiempo', contract: 'Contrato', freelance: 'Freelance', temporary: 'Temporal', internship: 'Prácticas', unknown: 'Jornada sin confirmar',
      worldwide: 'Worldwide confirmado', eligUnknown: 'Ubicación sin confirmar', remote: 'Remoto', hybrid: 'Híbrido', onsite: 'Presencial', modeUnknown: 'Modalidad sin confirmar' },
    en: { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', freelance: 'Freelance', temporary: 'Temporary', internship: 'Internship', unknown: 'Schedule unconfirmed',
      worldwide: 'Worldwide confirmed', eligUnknown: 'Location unconfirmed', remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site', modeUnknown: 'Work mode unconfirmed' },
    fr: { full_time: 'Temps plein', part_time: 'Temps partiel', contract: 'Contrat', freelance: 'Freelance', temporary: 'Temporaire', internship: 'Stage', unknown: 'Horaire non confirmé',
      worldwide: 'Mondial confirmé', eligUnknown: 'Lieu non confirmé', remote: 'À distance', hybrid: 'Hybride', onsite: 'Présentiel', modeUnknown: 'Modalité non confirmée' },
    pt: { full_time: 'Tempo integral', part_time: 'Meio período', contract: 'Contrato', freelance: 'Freelance', temporary: 'Temporário', internship: 'Estágio', unknown: 'Jornada não confirmada',
      worldwide: 'Mundial confirmado', eligUnknown: 'Local não confirmado', remote: 'Remoto', hybrid: 'Híbrido', onsite: 'Presencial', modeUnknown: 'Modalidade não confirmada' }
  };
  function labels(lang) { return LABELS[lang] || LABELS.es; }
  function employmentLabel(job, lang) { return labels(lang)[job.employmentType || 'unknown']; }
  function eligibilityLabel(job, lang) {
    var e = job.eligibility || { kind: 'unknown', text: '' };
    if (e.kind === 'worldwide') return labels(lang).worldwide;
    if (e.kind === 'unknown') return labels(lang).eligUnknown;
    return e.text || (e.countries || []).join(', ') || labels(lang).eligUnknown;
  }
  function workModeLabel(job, lang) {
    var m = job.workMode || 'unknown';
    return labels(lang)[m === 'unknown' ? 'modeUnknown' : m];
  }

  /* Filtro «¿desde dónde puedo aplicar?» */
  function canApplyFrom(job, region) {
    if (!region) return true;
    var e = job.eligibility || { kind: 'unknown', regions: [] };
    if (region === 'unknown') return e.kind === 'unknown';
    if (region === 'worldwide') return e.kind === 'worldwide';
    if (e.kind === 'worldwide') return true;
    if (e.kind === 'unknown') return false;
    var r = e.regions || [];
    if (region === 'spain') {
      // Solo España, o región Europa/EMEA como tal; un país europeo concreto
      // (p. ej. solo Polonia) no permite aplicar desde España.
      return r.indexOf('spain') !== -1 || /\b(europe|europa|emea)\b/i.test(e.text || '');
    }
    return r.indexOf(region) !== -1;
  }

  function matchEmployment(job, filter) {
    if (!filter) return true;
    var type = job.employmentType || 'unknown';
    if (filter === 'unknown') return type === 'unknown';
    if (filter === 'contract') return type === 'contract' || type === 'freelance';
    return type === filter;
  }

  /* Completa un job ya mapeado por su fuente con los campos canónicos.
     La fuente puede pasar employmentType/eligibility/workMode/salary ya
     estructurados, o type/location/salary en texto para normalizar aquí. */
  function normalizeJob(job) {
    if (!job) return job;
    if (!job.employmentType) job.employmentType = normalizeEmployment(job.type);
    if (!job.eligibility) job.eligibility = normalizeEligibility(job.location, job._eligibilityOpts);
    if (!job.workMode) job.workMode = normalizeWorkMode(job._workModeHint, job.source ? 'remote' : 'unknown');
    if (job.salary && typeof job.salary === 'string') {
      job.salaryText = job.salary;
      job.salary = salaryObject(null, null, '', '', false, job.salary);
    } else if (job.salary && typeof job.salary === 'object') {
      job.salaryText = job.salary.text || '';
    } else {
      job.salary = null; job.salaryText = '';
    }
    job.locationText = job.eligibility.text || text(job.location);
    job.location = eligibilityLabel(job, 'es');
    job.type = job.employmentType;
    delete job._eligibilityOpts; delete job._workModeHint;
    return job;
  }

  function counters(jobs) {
    var c = { total: jobs.length, part_time: 0, full_time: 0, contract: 0, europe: 0, spain: 0, worldwide: 0, unknownType: 0, unknownLocation: 0 };
    jobs.forEach(function (j) {
      if (j.employmentType === 'part_time') c.part_time++;
      if (j.employmentType === 'full_time') c.full_time++;
      if (j.employmentType === 'contract' || j.employmentType === 'freelance') c.contract++;
      if (j.employmentType === 'unknown') c.unknownType++;
      if (canApplyFrom(j, 'europe')) c.europe++;
      if (canApplyFrom(j, 'spain')) c.spain++;
      if (j.eligibility && j.eligibility.kind === 'worldwide') c.worldwide++;
      if (j.eligibility && j.eligibility.kind === 'unknown') c.unknownLocation++;
    });
    return c;
  }

  return {
    normalizeEmployment: normalizeEmployment,
    normalizeEligibility: normalizeEligibility,
    normalizeWorkMode: normalizeWorkMode,
    salaryObject: salaryObject,
    normalizeJob: normalizeJob,
    employmentLabel: employmentLabel,
    eligibilityLabel: eligibilityLabel,
    workModeLabel: workModeLabel,
    canApplyFrom: canApplyFrom,
    matchEmployment: matchEmployment,
    counters: counters,
    regionsFor: regionsFor
  };
});
