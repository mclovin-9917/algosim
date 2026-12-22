// Pure section runner and CSV pool parser shared by the service worker, section page and tests.
(function (root) {
  const { topicLink } = typeof module !== 'undefined' ? require('./logic.js') : root.GPC;
  const LIMIT_SECONDS = 2700; // 45 minutes
  const GRACE_SECONDS = 5;
  const DEFAULT_BAND = 4;

  function parseCsv(text) {
    const input = String(text ?? '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < input.length; i += 1) {
      const ch = input[i];
      if (inQuotes) {
        if (ch === '"') {
          if (input[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
        continue;
      }
      if (ch === '"' && field === '') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && input[i + 1] === '\n') i += 1;
        row.push(field);
        if (row.some((cell) => cell.trim() !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
    return rows;
  }

  function parseBand(raw) {
    const text = String(raw ?? '').trim();
    if (!text) return DEFAULT_BAND;
    const value = Number(text);
    return Number.isInteger(value) && value >= 1 && value <= 8 ? value : DEFAULT_BAND;
  }

  const SECTION_TYPES = ['quant', 'verbal', 'di'];
  const CATEGORIES = {
    quant: ['Counting/Sets/Series/Prob/Stats', 'Rates/Ratio/Percent', 'Equal/Unequal/ALG', 'Value/Order/Factors'],
    verbal: ['Critical Reasoning', 'Reading Comprehension'],
    di: ['Data Sufficiency', 'Graphs and Tables', 'MSRs', 'Two-Part Analysis'],
  };
  // question_type values that name a section when section_type is missing.
  const TYPE_SECTIONS = {
    'problem solving': 'quant',
    'critical reasoning': 'verbal',
    'reading comprehension': 'verbal',
    'data sufficiency': 'di',
    'graphs and tables': 'di',
    'graphics interpretation': 'di',
    'table analysis': 'di',
    'msr': 'di',
    'msrs': 'di',
    'multi-source reasoning': 'di',
    'two-part analysis': 'di',
  };

  const sectionOfCategory = (category) => SECTION_TYPES.find((type) => CATEGORIES[type].includes(category)) || null;

  function rowSection(sectionType, questionType, category) {
    const named = sectionType.toLowerCase();
    if (SECTION_TYPES.includes(named)) return named;
    return TYPE_SECTIONS[questionType.toLowerCase()] || sectionOfCategory(category) || 'quant';
  }

  function parsePool(csvText) {
    const rows = parseCsv(csvText);
    if (!rows.length) throw new Error('The CSV is missing a url column.');

    const header = rows[0].map((name) => name.trim().toLowerCase());
    if (!header.includes('url')) throw new Error('The CSV is missing a url column.');

    const pools = { quant: [], verbal: [], di: [] };
    const seen = new Set();
    let rejected = 0;

    for (let i = 1; i < rows.length; i += 1) {
      const cell = (name) => {
        const index = header.indexOf(name);
        return index === -1 ? '' : (rows[i][index] ?? '').trim();
      };
      const link = topicLink(cell('url'));
      const category = cell('category');
      const type = rowSection(cell('section_type'), cell('question_type'), category);
      // Questions are picked by category, so a row without a known one could never be used.
      if (!link || !CATEGORIES[type].includes(category) || cell('active').toLowerCase() === 'false' || seen.has(link.id)) {
        rejected += 1;
        continue;
      }
      seen.add(link.id);
      pools[type].push({ ...link, band: parseBand(cell('difficulty_index')), category, subtopic: cell('subtopic') });
    }

    return { ...pools, rejected };
  }

  // The lists as a CSV that Import reads back, with the difficulty names and anchors of the original simulator.
  const BANDS = [null, ['Very Easy', -3], ['Easy', -2], ['Easy-medium', -1], ['Medium', 0], ['Hard', 1], ['Very Hard', 2],
    ['Extreme', 3], ['Abnormally Hard', 4]];
  const COLUMNS = ['id', 'url', 'difficulty_band', 'difficulty_index', 'difficulty_anchor', 'category', 'subtopic', 'section_type',
    'question_type', 'active'];
  function poolsToCsv(pools) {
    const rows = SECTION_TYPES.flatMap((type) => (pools[type]?.questions || []).map((q) => ['q-' + q.id, q.url, BANDS[q.band][0], q.band,
      BANDS[q.band][1], q.category, q.subtopic, type.toUpperCase(),
      type === 'quant' ? 'Problem Solving' : q.category === 'MSRs' ? 'Multi-Source Reasoning' : q.category, 'True']));
    return [COLUMNS, ...rows].map((row) => row.map((v) => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n') + '\r\n';
  }

  // A question sent from a GMAT Club list page. Returns { type, question } or null.
  function checkQuestion(row) {
    if (!row || typeof row !== 'object') return null;
    const { id, url, band, category, subtopic } = row;
    const link = topicLink(url);
    const type = sectionOfCategory(category);
    if (!link || String(id) !== link.id || !type || !Number.isInteger(band) || band < 1 || band > 8) return null;
    return {
      type,
      question: { ...link, band, category, subtopic: typeof subtopic === 'string' ? subtopic : '' },
    };
  }

  // Whether the unanswered questions can fill a section, counted against the plan that needs most of each topic.
  function readiness(type, questions, engine) {
    const categories = Object.entries(engine.mostPages(type)).map(([category, pages]) => ({
      category,
      have: questions.filter((q) => q.category === category).length,
      need: pages + 1, // one spare, for a replaced question or a short set
      sets: Boolean(engine.MULTI[category]),
    }));
    const short = categories.filter((c) => c.have < c.need);
    const reason = short.length
      ? 'The ' + engine.SECTIONS[type].name + ' list is too short. ' + short.map((c) =>
        c.category + ' needs ' + c.need + (c.sets ? (c.need === 1 ? ' set' : ' sets') : '') + ' and has ' + c.have + ' unanswered.').join(' ')
      : '';
    return { categories, ready: !short.length, reason };
  }

  const makeSectionId = (now) => {
    const suffix = root.crypto?.randomUUID ? root.crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
    return 'sec-' + now + '-' + suffix;
  };

  const elapsedMs = (section, now) => now - section.startedAt;
  const isExpired = (section, now) => elapsedMs(section, now) >= section.limitSeconds * 1000;
  const isPastGrace = (section, now) => elapsedMs(section, now) > (section.limitSeconds + GRACE_SECONDS) * 1000;

  function excludedIds(section) {
    const ids = new Set(section.skipped || []);
    for (const entry of section.answers || []) ids.add(entry.id);
    if (section.current) ids.add(section.current.id);
    return [...ids];
  }

  function finish(section, reason, engine) {
    if (section.status === 'finished') return section;
    return {
      ...section,
      status: 'finished',
      current: null,
      currentAnswered: false,
      endReason: reason,
      result: engine.score(section.type, section.answers, section.total),
    };
  }

  const recordedParts = (section) => section.answers.filter((a) => a.id === section.current.id);

  // Puts the engine's next pick on the section, or returns null when the pool has nothing eligible.
  function serve(section, pool, engine, rng) {
    const remaining = section.total - section.answers.length;
    const pick = engine.nextQuestion(section.engine, pool, excludedIds(section), rng, remaining);
    if (!pick) return null;
    return {
      ...section,
      current: pick.question,
      reason: pick.reason,
      maxParts: pick.parts,
      currentAnswered: false,
    };
  }

  function start(type, pool, tabId, now, engine, rng = Math.random) {
    const { name, total } = engine.SECTIONS[type];
    const section = {
      id: makeSectionId(now),
      type,
      name,
      status: 'active',
      startedAt: now,
      limitSeconds: LIMIT_SECONDS,
      total,
      tabId,
      current: null,
      maxParts: 1,
      currentAnswered: false,
      reason: '',
      skipped: [],
      engine: engine.createState(type, rng),
      answers: [],
      result: null,
      endReason: '',
    };
    return serve(section, pool, engine, rng) || finish(section, 'empty', engine);
  }

  // Tells the engine how the current page went, using the parts recorded so far.
  function recordPage(section, engine) {
    const parts = recordedParts(section).sort((x, y) => x.part - y.part);
    if (!parts.length) return section.engine;
    return engine.recordAnswer(section.engine, section.current, parts.map((p) => p.correct));
  }

  function answer(section, message, engine, now = Date.now()) {
    if (!section || section.status !== 'active') return section;
    if (isPastGrace(section, now)) return finish(section, 'time', engine);
    if (!section.current || section.currentAnswered) return section;
    if (!message || String(message.topicId) !== String(section.current.id)) return section;

    const part = Number(message.part ?? 1);
    const parts = Number(message.parts ?? 1);
    if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || part > Math.min(parts, section.maxParts)) return section;
    const recorded = recordedParts(section);
    if (recorded.some((p) => p.part === part) || section.answers.length >= section.total) return section;

    const question = section.current;
    const entry = {
      id: question.id,
      part,
      url: question.url,
      category: question.category,
      subtopic: question.subtopic,
      band: question.band,
      chosen: message.chosen ?? null,
      answer: message.answer ?? null,
      correct: Boolean(message.correct),
      seconds: Number.isFinite(message.seconds) ? message.seconds : 0,
      reason: section.reason,
    };
    let updated = { ...section, answers: [...section.answers, entry] };
    if (recorded.length + 1 >= Math.min(section.maxParts, parts)) {
      updated = { ...updated, currentAnswered: true, engine: recordPage(updated, engine) };
    }
    if (updated.answers.length >= updated.total) return finish(updated, 'done', engine);
    // An answer submitted during the grace window is kept, then the section closes.
    if (isExpired(updated, now)) return finish(updated, 'time', engine);
    return updated;
  }

  function next(section, pool, now, engine, rng = Math.random) {
    if (!section || section.status !== 'active') return section;
    if (isExpired(section, now)) return finish(section, 'time', engine);
    if (!section.currentAnswered) return section;
    if (section.answers.length >= section.total) return finish(section, 'done', engine);
    return serve(section, pool, engine, rng) || finish(section, 'empty', engine);
  }

  function skip(section, pool, now, engine, rng = Math.random) {
    if (!section || section.status !== 'active') return section;
    if (isExpired(section, now)) return finish(section, 'time', engine);
    if (!section.current || section.currentAnswered) return section;

    // Parts already answered on a set still count, so the engine hears about them before moving on.
    const updated = { ...section, engine: recordPage(section, engine), skipped: [...section.skipped, section.current.id] };
    return serve(updated, pool, engine, rng) || finish(updated, 'empty', engine);
  }

  function end(section, reason, engine) {
    if (!section || section.status !== 'active') return section;
    return finish(section, reason === 'time' ? 'time' : 'ended', engine);
  }

  const api = {
    SECTION_TYPES,
    CATEGORIES,
    LIMIT_SECONDS,
    GRACE_SECONDS,
    DEFAULT_BAND,
    parsePool,
    poolsToCsv,
    checkQuestion,
    readiness,
    start,
    answer,
    next,
    skip,
    end,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.GPC_RUNNER = api;
})(globalThis);
