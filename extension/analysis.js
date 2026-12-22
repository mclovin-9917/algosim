// Turns a finished section into the numbers the progress page shows. Replays the engine, so it needs no extra saved data.
(function (root) {
  const { TARGETS } = typeof module !== 'undefined' ? require('./logic.js') : root.GPC;
  const BAND_LABELS = [null, 'Sub 505', '505-555', '555-605', '605-655', '655-705', '705-805', '805+', '805+ (top)'];

  // What a topic is called on screen. Storage, CSV files and the engine keep the short names.
  const TOPIC_NAMES = { 'Value/Order/Factors': 'Values, order and factors', 'Equal/Unequal/ALG': 'Algebra and inequalities',
    'Rates/Ratio/Percent': 'Rates, ratios and percents', 'Counting/Sets/Series/Prob/Stats': 'Counting, sets, series, probability and statistics',
    MSRs: 'Multi-Source Reasoning' };
  const topicName = (topic) => TOPIC_NAMES[topic] || topic;

  // Answers to the same page follow each other, so a change of id starts a new page.
  function pagesOf(answers) {
    const pages = [];
    for (const answer of answers) {
      if (pages.at(-1)?.[0].id === answer.id) pages.at(-1).push(answer);
      else pages.push([answer]);
    }
    return pages;
  }

  const topicValues = (state, key) => Object.fromEntries(Object.entries(state.categories).map(([name, c]) => [name, c[key]]));
  const snapshot = (state, question, topic = null) => ({ question, topic, overall: state.overall_percentile,
    topics: topicValues(state, 'percentile'), thetas: topicValues(state, 'theta') });
  const targetBand = (reason) => Number(/(?:final|target): (\d)(?!.*(?:final|target): \d)/.exec(reason || '')?.[1]) || null;

  // rows: one per answer. points: where every line stands after each page, starting from the seed.
  function analyze(section, engine) {
    let state = engine.createState(section.type, () => 0);
    const points = [snapshot(state, 0)];
    const rows = [];
    for (const page of pagesOf(section.answers || [])) {
      const { id, category, band } = page[0];
      const before = points.at(-1);
      const parts = [...page].sort((x, y) => x.part - y.part);
      state = engine.recordAnswer(state, { id, category, band }, parts.map((p) => p.correct));
      const after = snapshot(state, rows.length + page.length, category);
      points.push(after);
      for (const answer of page) {
        rows.push({
          ...answer, ...engine.itemValues(section.type, answer.band), number: rows.length + 1, sectionId: section.id,
          difficulty: BAND_LABELS[answer.band], target: targetBand(answer.reason),
          before: before.overall, after: after.overall, topicAfter: after.topics[category] ?? null,
          thetaBefore: before.thetas[category] ?? null, thetaAfter: after.thetas[category] ?? null,
        });
      }
    }
    return { rows, points };
  }

  const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

  function summarizeRows(rows) {
    const right = rows.filter((r) => r.correct).length;
    return {
      total: rows.length, right, accuracy: rows.length ? (100 * right) / rows.length : null,
      band: mean(rows.map((r) => r.band)), seconds: mean(rows.map((r) => r.seconds || 0)),
    };
  }

  // Groups by 'category', 'subtopic' or 'difficulty'. Difficulty runs easiest first, the rest by name.
  function groupRows(rows, key) {
    const groups = new Map();
    for (const row of rows) {
      const name = row[key] && row[key] !== 'Unknown' ? row[key] : 'Not given';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(row);
    }
    return [...groups].map(([name, items]) => ({ name, ...summarizeRows(items) }))
      .sort((x, y) => (key === 'difficulty' ? x.band - y.band : x.name.localeCompare(y.name)));
  }

  function minutes(seconds) {
    const whole = Math.round(seconds);
    return Math.floor(whole / 60) + 'm ' + (whole % 60) + 's';
  }

  // Every other topic is a Quant one, timed as Problem Solving.
  const TOPIC_TYPES = { 'Data Sufficiency': 'DS', 'Critical Reasoning': 'CR', 'Reading Comprehension': 'RC', MSRs: 'MSR',
    'Two-Part Analysis': 'TPA', 'Graphs and Tables': 'GT' };
  const targetSeconds = (topic) => TARGETS[TOPIC_TYPES[topic] || 'PS'];

  // One to three plain sentences on what to do next, or none when there is nothing to go on.
  function advice(rows, unanswered = 0) {
    if (!rows.length && !unanswered) return [];
    const topics = groupRows(rows, 'category');
    const [weakest] = topics.filter((t) => t.total >= 2 && t.accuracy < 80).sort((x, y) => x.accuracy - y.accuracy || y.total - x.total);
    const over = (t) => t.seconds - targetSeconds(t.name);
    const [slowest] = topics.filter((t) => over(t) > 15).sort((x, y) => over(y) - over(x));
    const lines = [];
    if (weakest) lines.push('Work on ' + topicName(weakest.name) + ' first: ' + weakest.right + ' of ' + weakest.total + ' right.');
    if (slowest) lines.push('Speed up on ' + topicName(slowest.name) + ': ' + minutes(slowest.seconds) + ' a question, aim for ' + minutes(targetSeconds(slowest.name)) + '.');
    if (unanswered === 1) lines.push('1 question was left blank. A blank costs more than a wrong answer, so guess instead.');
    if (unanswered > 1) lines.push(unanswered + ' questions were left blank. A blank costs more than a wrong answer, so guess instead.');
    return lines.length ? lines : ['No weak topic stood out. Keep going with another section.'];
  }

  // Every finished section, oldest first. The latest one may not have been copied to the history yet.
  function finishedSections(stored) {
    const found = new Map(Object.entries(stored).filter(([key]) => key.startsWith('history:')).map(([, s]) => [s.id, s]));
    if (worthKeeping(stored.section)) found.set(stored.section.id, stored.section);
    return [...found.values()].sort((x, y) => x.startedAt - y.startedAt);
  }
  const worthKeeping = (s) => Boolean(s?.status === 'finished' && s.type && s.answers?.length);

  // The total on the 205 to 805 scale from the newest score in each section, or null until all three are there.
  function latestTotal(sections, engine) {
    const scores = Object.fromEntries(sections.filter((s) => s.result).map((s) => [s.type, s.result.scaled]));
    return scores.quant && scores.verbal && scores.di ? { total: engine.totalScore(scores.quant, scores.verbal, scores.di), scores } : null;
  }

  const api = { BAND_LABELS, topicName, analyze, summarizeRows, groupRows, minutes, advice, finishedSections, worthKeeping, latestTotal };
  if (typeof module !== 'undefined') module.exports = api;
  else root.GPC_ANALYSIS = api;
})(globalThis);
