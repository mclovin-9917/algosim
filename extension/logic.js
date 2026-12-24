// Pure helpers shared by the content script, the log page and the tests.
(function (root) {
  const TARGETS = { PS: 129, DS: 135, CR: 117, RC: 117, MSR: 135, TPA: 135, GT: 135 };
  const REASONS = {
    PS: ['Concept gap', 'Careless error', 'Misread question', 'Ran out of time', 'Guessed'],
    DS: ['Concept gap', 'Assumed unstated info', 'Forgot to test cases', 'Misread question', 'Ran out of time', 'Guessed'],
    CR: ['Missed conclusion', 'Out of scope trap', 'Opposite trap', 'Misread argument', 'Ran out of time', 'Guessed'],
    RC: ['Missed main idea', 'Missed a detail', 'Inferred too much', 'Misread question', 'Ran out of time', 'Guessed'],
    MSR: ['Used the wrong source', 'Missed a detail', 'Calculation error', 'Misread question', 'Ran out of time', 'Guessed'],
    TPA: ['Concept gap', 'Swapped the columns', 'Calculation error', 'Misread question', 'Ran out of time', 'Guessed'],
    GT: ['Misread the graph or table', 'Calculation error', 'Misread question', 'Ran out of time', 'Guessed'],
  };
  const DIFFICULTY = /^(sub[- ]?505|505-555|555-605|605-655|655-705|705-805|805\+)/i;
  const TYPE_CODES = {
    'problem solving (ps)': 'PS',
    'data sufficiency (ds)': 'DS',
    'critical reasoning (cr)': 'CR',
    'reading comprehension (rc)': 'RC',
    'multi-source reasoning (msr)': 'MSR',
    'two-part analysis (tpa)': 'TPA',
    'graphs and tables (g&t)': 'GT',
  };
  // Reject prose mentions and later ": Section" tags; allow trailing " - Page 2" or " | GMAT Club".
  const TYPE_PATTERN = /:\s*(Problem Solving \(PS\)|Data Sufficiency \(DS\)|Critical Reasoning \(CR\)|Reading Comprehension \(RC\)|Multi-Source Reasoning \(MSR\)|Two-Part Analysis \(TPA\)|Graphs and Tables \(G&T\))(?:\s+[-|][^:]*)?\s*$/i;

  const questionType = (title) => {
    const match = TYPE_PATTERN.exec(title || '');
    if (match) return TYPE_CODES[match[1].toLowerCase()];
    // GMAT Club moves questions the exam dropped into "DS Retired Questions" and the like.
    return /:\s*(PS|DS|CR|RC) Retired Questions(?:\s+[-|][^:]*)?\s*$/i.exec(title || '')?.[1].toUpperCase() ?? null;
  };
  const attemptType = (attempt) => (attempt.type && Object.hasOwn(TARGETS, attempt.type) ? attempt.type : 'PS');

  // The topic number ends a GMAT Club link. Later pages of a topic add an offset in steps of 20 (...-217298-20.html),
  // and a title can itself end in a number (...-equal-to-5-217298.html).
  const topicId = (url) => (/-(\d{4,})-(?=\d{2,3}\.html)\d*[02468]0\.html/.exec(url || '') || /-(\d+)\.html/.exec(url || ''))?.[1] ?? null;

  // { id, url } for a link to a question, always pointing at its first page; null for anything else.
  function topicLink(href) {
    const clean = String(href ?? '').trim().split(/[?#]/)[0];
    const id = topicId(clean);
    if (!id || !/^https:\/\/gmatclub\.com\/forum\/[^\s\\]+-\d+\.html$/.test(clean)) return null;
    return { id, url: clean.replace(new RegExp('-' + id + '-\\d+\\.html$'), '-' + id + '.html') };
  }

  // GMAT Club also has a mobile design, which AlgoSim can't read. Once it shows, it stays for the visit,
  // on computers too. Asking for style 11 brings the usual design back. Null when that was already asked.
  function desktopUrl(doc, href) {
    const url = new URL(href);
    if (!doc.body?.classList.contains('mobile') || url.searchParams.has('style')) return null;
    url.searchParams.set('style', '11');
    return url.href;
  }

  function parseClock(text) {
    const match = /(\d+(?::\d{2})+)/.exec(text || '');
    return match ? match[1].split(':').reduce((total, part) => total * 60 + Number(part), 0) : null;
  }

  function formatClock(seconds) {
    return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  }

  // Logged-out pages hold a "registered users only" sentence here instead of a letter.
  function answerLetter(text) {
    const letter = (text || '').trim().toUpperCase();
    return /^[A-E]$/.test(letter) ? letter : null;
  }

  function splitTags(tags) {
    const clean = tags.map((tag) => tag.trim()).filter(Boolean);
    return {
      difficulty: clean.find((tag) => DIFFICULTY.test(tag)) || '',
      topics: clean.filter((tag) => !DIFFICULTY.test(tag)),
    };
  }

  function summarize(attempts) {
    const correct = attempts.filter((a) => a.correct).length;
    const seconds = attempts.reduce((total, a) => total + a.seconds, 0);
    return {
      total: attempts.length,
      correct,
      accuracy: attempts.length ? Math.round((100 * correct) / attempts.length) : null,
      averageSeconds: attempts.length ? Math.round(seconds / attempts.length) : null,
      overTarget: attempts.filter((a) => a.seconds > TARGETS[attemptType(a)]).length,
    };
  }

  function toCsv(attempts) {
    const cell = (value) => {
      let text = String(value ?? '');
      if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; // stop spreadsheets running it as a formula
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const rows = attempts.map((a) => [
      a.answeredAt, attemptType(a), a.title, a.part ?? '', a.url, a.difficulty, a.topics.join('; '), a.seconds, a.chosen, a.answer,
      a.correct ? 'yes' : 'no', a.reason, a.note, a.stats.difficultyPct, a.stats.correctPct, a.stats.sessions,
    ]);
    const header = ['answered_at', 'type', 'question', 'part', 'url', 'difficulty', 'topics', 'seconds', 'chosen', 'answer',
      'correct', 'reason', 'note', 'club_difficulty_pct', 'club_correct_pct', 'club_sessions'];
    return [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  const api = { TARGETS, REASONS, questionType, topicId, topicLink, desktopUrl, parseClock, formatClock, answerLetter, splitTags, summarize, toCsv };
  if (typeof module !== 'undefined') module.exports = api;
  else root.GPC = api;
})(globalThis);
