// Picks and scores questions. Each topic keeps its own ability estimate, as in v3.
// The plans, difficulty values and aims come from practice test averages and GMAC's published percentiles.
(function (root) {
  const TOPICS = {
    C: 'Counting/Sets/Series/Prob/Stats', R: 'Rates/Ratio/Percent', E: 'Equal/Unequal/ALG', V: 'Value/Order/Factors',
    c: 'Critical Reasoning', 3: 'Reading Comprehension', 4: 'Reading Comprehension',
    D: 'Data Sufficiency', G: 'Graphs and Tables', M: 'MSRs', T: 'Two-Part Analysis',
  };
  const SIZES = { 3: 3, 4: 4, M: 3 }; // questions a set puts in the section; every other letter is one question
  const MULTI = { 'Reading Comprehension': 4, MSRs: 3 };
  // The order of topics in a section, one letter for each page. A plan listed twice comes up twice as often.
  const SECTIONS = {
    quant: { name: 'Quantitative Reasoning', total: 21, plans: [
      'RCRCCCCEEVRVVVCRVEEVE', 'CRREECRRRCVEEVRVVEVEE', 'RCEVCECCRRVCRVVVVVEEE', 'RCEVCECCRRVCRVVVVVEEE', 'ERCCRECVRVRVVREVEVEEV',
      'CRREECRVRCCEEVRVVEVEE', 'CRCERCRERCCEEVRVVEVEE', 'CRREECRERCEEVVRVVEVEE', 'ERCCRECRRVVVVRRVCRECV', 'CRCERCRVRCEEVVRVVEVER',
      'RCERCERCRRVVRCVVVVEEE', 'ERCCRECRRVCVVREVEVEEV', 'RCEVCERCRRVVRRVEVVEEE', 'ERCCRECRRVVVVRCVEEECV',
    ] },
    verbal: { name: 'Verbal Reasoning', total: 23, plans: [
      'ccc34cc3c4ccc', 'ccc43cc3c4ccc', 'ccc34cc3c4ccc', 'ccc43cc3c4ccc', 'cc3cc33ccc4ccc', 'cc3cc33ccc4ccc', 'cc3cc33ccc4ccc',
      'ccc3c33ccc4ccc', 'ccc3c33ccc4ccc', 'ccc3c33ccc4ccc', 'cc34ccc3c4ccc', 'cc43ccc3c4ccc', 'cc3ccc3ccc4ccccc', 'ccc3cc4cc3cccccc',
      'cc4ccc3cc3cccccc', 'ccc4cc3ccc3ccccc',
    ] },
    di: { name: 'Data Insights', total: 20, plans: [
      'GGDDDDDMDGGDGGTTTT', 'GGDDDDDMDGGDGGTTTT', 'DDMTDGGDDDGGGDTTTT', 'GGDDDMDDDDGGGTGTTT', 'GGDDDMDDDDGGGTGTTT', 'GDDTDGMDDDGDGGTTTT',
      'GDDGDGMDDDGDGGTTTT', 'GGDDDDDMDTGDGGTTTT', 'DDGDDDMGDDGGGDTTTT', 'DGDGMDMDGGGDTTTT', 'DGDGMDMDGGGDTTTT', 'DGDGMDMDGGGDTTTT',
      'DGDGMDMDGGGDTTTT', 'DDGDMMGDDGGGTTTT',
    ] },
  };
  // b: difficulty, a: how sharply the question separates people, for each forum label (index 1 is Sub 505, 7 is 805+).
  const ITEMS = {
    quant: { b: [null, -1.65, -1.1, -0.67, -0.4, 0, 0.37, 0.75, 1.25], a: [null, 1.1, 1.03, 0.9, 0.95, 0.88, 0.75, 0.68, 0.68] },
    verbal: { b: [null, -1.65, -0.97, -0.66, -0.26, 0.1, 0.44, 0.85, 1.35], a: [null, 0.95, 1.1, 0.9, 0.95, 0.82, 0.68, 0.72, 0.72] },
    di: { b: [null, -1.45, -0.9, -0.57, 0, 0.23, 0.47, 1.25, 1.75], a: [null, 0.98, 0.98, 0.74, 0.77, 0.63, 0.57, 0.57, 0.57] },
  };
  // Everyone's first question aims at first. After that it is base + slope * ability in the topic. Spread is how far a question may land from its aim.
  const AIM = {
    quant: { first: -0.35, base: -0.7, slope: 0.6, spread: 0.65 },
    verbal: { first: 0, base: -0.4, slope: 0.6, spread: 0.65 },
    di: { first: 0, base: -0.2, slope: 0.6, spread: 0.8 },
  };
  const TOPIC_PULL = 0.6; // how much of the other topics' level a topic starts from
  const TOPIC_SD = 0.9;
  const SCORE_SD = 1.35;
  const BLANK_PENALTY = { quant: 1.5, verbal: 2, di: 3 }; // points for each blank, on top of counting it as wrong
  const LOWEST = 60;
  const VERSION = 4; // saved with every score, so older scores can be worked out again
  // Percent of test takers at or below each score, 60 to 90. GMAC, tests taken July 2021 to June 2026.
  const PERCENTILES = {
    quant: [1, 1.4, 1.8, 2.4, 3.1, 4.1, 5.4, 7.2, 9.1, 11.4, 13.8, 16.6, 19.9, 23.4, 27.6, 32.6, 37.7, 43.4, 50.2, 57.3, 63.9, 69.8, 75.3, 80.1, 84.6,
      87.8, 90.9, 93.4, 95.4, 96.6, 100],
    verbal: [0.7, 0.8, 0.9, 1.1, 1.3, 1.5, 1.8, 2.2, 2.8, 3.4, 4.3, 5.8, 7.8, 10.5, 14, 18.2, 23, 29.9, 37.7, 46, 54.4, 64.3, 72.9, 81.1, 87.3, 92.6,
      95.7, 97.4, 98.4, 99, 100],
    di: [3, 4, 5, 5.5, 7, 8, 10, 11, 14, 17, 20, 24, 29, 34, 40, 46, 52, 61, 69, 76, 83, 88, 93, 95, 97, 98, 98.6, 99, 99.3, 99.6, 100],
  };
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  const choice = (items, rng) => items[Math.min(items.length - 1, Math.floor(rng() * items.length))];

  // Abramowitz and Stegun 7.1.26 approximation (max error ~1.5e-7).
  const normalCdf = (x) => {
    const sign = x < 0 ? -1 : 1;
    const z = Math.abs(x) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * z);
    const poly = (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
    return 0.5 * (1 + sign * (1 - poly * Math.exp(-z * z)));
  };
  const percentile = (theta) => clamp(normalCdf(theta) * 100, 1, 99);

  const GRID = Array.from({ length: 81 }, (_, i) => (i - 40) / 10);
  // Chance of a wrong [0] and a right [1] answer at every ability, as logs.
  const LOG_P = Object.fromEntries(Object.entries(ITEMS).map(([type, { a, b }]) => [type, b.map((difficulty, band) => (band ? [1, -1].map((side) =>
    GRID.map((theta) => -Math.log(1 + Math.exp(side * a[band] * (theta - difficulty))))) : null))]));
  // Mean and spread of ability after these answers, starting from a normal curve.
  const ability = (type, answers, mean = 0, sd = 1) => {
    const logs = GRID.map((theta) => -0.5 * ((theta - mean) / sd) ** 2);
    for (const { band, correct } of answers) {
      const row = LOG_P[type][band][correct ? 1 : 0];
      for (let i = 0; i < GRID.length; i += 1) logs[i] += row[i];
    }
    const max = Math.max(...logs);
    const weights = logs.map((log) => Math.exp(log - max));
    const sum = weights.reduce((x, y) => x + y, 0);
    const centre = weights.reduce((n, w, i) => n + w * GRID[i], 0) / sum;
    return { mean: centre, sd: Math.sqrt(weights.reduce((n, w, i) => n + w * (GRID[i] - centre) ** 2, 0) / sum) };
  };
  // A topic starts from how the other topics went, then follows its own answers.
  const topicAbility = (type, answers, topic) => ability(type, answers.filter((x) => x.category === topic),
    TOPIC_PULL * ability(type, answers.filter((x) => x.category !== topic)).mean, TOPIC_SD).mean;

  const topicsOf = (type) => [...new Set([...SECTIONS[type].plans.join('')].map((letter) => TOPICS[letter]))];
  // The most pages of each topic that any plan of this section uses.
  const mostPages = (type) => Object.fromEntries(topicsOf(type).map((topic) => [topic,
    Math.max(...SECTIONS[type].plans.map((plan) => [...plan].filter((letter) => TOPICS[letter] === topic).length))]));
  const withAbilities = (state) => {
    const { mean } = ability(state.type, state.answers);
    const topics = {};
    for (const name of topicsOf(state.type)) {
      const theta = topicAbility(state.type, state.answers, name);
      topics[name] = { theta, percentile: percentile(theta) };
    }
    return { ...state, theta: mean, overall_percentile: percentile(mean), categories: topics };
  };

  const createState = (type, rng = Math.random) => withAbilities({ type, plan: choice(SECTIONS[type].plans, rng), page: 0, answers: [] });

  const nextQuestion = (state, pool, excludeIds = [], rng = Math.random, remaining = SECTIONS[state.type].total - state.answers.length) => {
    if (!pool?.length || remaining <= 0) return null;
    const blocked = new Set([...state.answers.map((x) => x.id), ...excludeIds].map(String));
    const free = pool.filter((q) => !blocked.has(String(q.id)));
    const letter = state.plan[state.page];
    // Past the plan's end (a set was shorter than planned), or with the planned topic used up, any topic that fits will do, single questions first.
    let topic = TOPICS[letter];
    let items = free.filter((q) => q.category === topic);
    if (!items.length) {
      const fits = free.filter((q) => !MULTI[q.category] || remaining >= 3);
      const singles = fits.filter((q) => !MULTI[q.category]);
      if (!fits.length) return null;
      topic = choice([...new Set((singles.length ? singles : fits).map((q) => q.category))], rng);
      items = fits.filter((q) => q.category === topic);
    }
    const { b } = ITEMS[state.type];
    const { first, base, slope, spread } = AIM[state.type];
    const { theta } = state.categories[topic];
    const aim = state.answers.length ? base + slope * theta : first;
    // Pick the difficulty first and the question second, so a long list of one difficulty can't take over.
    const bands = [...new Set(items.map((q) => q.band))].sort((x, y) => x - y);
    const weights = bands.map((band) => Math.exp(-0.5 * ((b[band] - aim) / spread) ** 2));
    let left = rng() * weights.reduce((x, y) => x + y, 0);
    const band = bands.find((_, i) => (left -= weights[i]) < 0) ?? bands.at(-1);
    const question = choice(items.filter((q) => q.band === band), rng);
    const closest = b.reduce((best, value, i) => (i && Math.abs(value - aim) < Math.abs(b[best] - aim) ? i : best), 1);
    return {
      question, parts: Math.min(SIZES[letter] || MULTI[topic] || 1, MULTI[topic] || 1, remaining),
      reason: `ability in topic: ${theta.toFixed(2)}, section: ${state.theta.toFixed(2)}, aim: ${aim.toFixed(2)}, target: ${closest}, served: ${question.band}`,
    };
  };

  const recordAnswer = (state, question, corrects) => {
    if (!corrects.length) return state;
    const { id, category, band } = question;
    return withAbilities({ ...state, page: state.page + 1, answers: [...state.answers, ...corrects.map((correct) => ({ id, category, band, correct }))] });
  };

  const scoreAt = (type, theta) => {
    const p = normalCdf(theta) * 100;
    return LOWEST + PERCENTILES[type].findIndex((below) => p <= below);
  };

  const score = (type, answers, total = SECTIONS[type].total) => {
    const blanks = Math.max(0, total - answers.length);
    const scored = [...answers, ...Array(blanks).fill({ band: 4, correct: false })];
    const { mean, sd } = ability(type, scored, 0, SCORE_SD);
    const penalty = Math.round(BLANK_PENALTY[type] * blanks);
    const scale = (theta) => {
      if (!answers.some((x) => x.correct)) return LOWEST;
      const best = scored.every((x) => x.correct) ? 90 : 89; // a 90 takes a perfect section
      return Math.max(LOWEST, Math.min(best, scoreAt(type, theta)) - penalty);
    };
    const byCategory = {};
    for (const name of topicsOf(type)) {
      const rows = answers.filter((x) => x.category === name);
      byCategory[name] = {
        correct: rows.filter((x) => x.correct).length, total: rows.length,
        percentile: rows.length ? Math.round(percentile(topicAbility(type, answers, name)) * 10) / 10 : null,
      };
    }
    const scaled = scale(mean);
    return { version: VERSION, scaled, low: scale(mean - sd), high: scale(mean + sd), percentile: PERCENTILES[type][scaled - LOWEST], theta: mean, byCategory };
  };

  // GMAC's table of totals: 205 to 805 in tens. 245 is the one sum that doesn't follow the line.
  const totalScore = (quant, verbal, di) => {
    const sum = quant + verbal + di;
    return sum === 245 ? 645 : 205 + 10 * Math.round((sum - 180) * 2 / 3);
  };

  const itemValues = (type, band) => ({ a: ITEMS[type].a[band], b: ITEMS[type].b[band] });

  const api = { VERSION, SECTIONS, MULTI, topicsOf, mostPages, itemValues, createState, nextQuestion, recordAnswer, score, totalScore };
  if (typeof module !== 'undefined') module.exports = api;
  else root.GPC_ENGINE = api;
})(globalThis);
