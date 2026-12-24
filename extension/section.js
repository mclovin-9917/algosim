const { formatClock } = GPC;
const { CATEGORIES, GRACE_SECONDS, SECTION_TYPES, parsePool, poolsToCsv, readiness } = GPC_RUNNER;
const { SECTIONS, MULTI } = GPC_ENGINE;
const { BAND_LABELS, topicName } = GPC_ANALYSIS;
const $ = (selector) => document.querySelector(selector);

let pools = {};
let answeredIds = new Set();
let section = null;
let collecting = null; // what "Get my questions" has read so far
let finished = []; // every finished section, oldest first
let showResults = false; // once, when a section has just ended; after that Practice opens on the Start buttons
let clockTimer = null;
let autoEndedSectionId = null;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const plural = (count, word) => count.toLocaleString('en-US') + ' ' + word + (count === 1 ? '' : 's');

function showError(message) {
  $('#error').textContent = message;
  $('#error').hidden = !message;
}

function showNotice(message) {
  $('#notice').textContent = message;
  $('#notice').hidden = !message;
}

function stopClock() {
  if (clockTimer !== null) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
}

function endReasonText(reason) {
  if (reason === 'time') return 'Ended when time ran out.';
  if (reason === 'ended') return 'Ended early.';
  if (reason === 'empty') return 'Ended because no more questions were left in the list.';
  return '';
}

async function sendMessage(message) {
  try {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) {
      showError(response?.error || 'Could not complete that action.');
      return false;
    }
    return true;
  } catch {
    showError('Could not reach the extension background worker. Reload the page and try again.');
    return false;
  }
}

// Older versions stored one Quant list under 'pool'.
const readPools = (stored) => (stored.pool ? { quant: stored.pool, ...stored.pools } : { ...stored.pools });

async function load() {
  try {
    const stored = await chrome.storage.local.get(null);
    pools = readPools(stored);
    const wasRunning = section?.status === 'active' ? section.id : null;
    section = stored.section || null;
    collecting = stored.collect || null;
    if (section?.status === 'finished' && (stored.seen !== section.id || wasRunning === section.id)) showResults = true;
    finished = GPC_ANALYSIS.finishedSections(stored);
    $('#enabled').checked = stored.enabled ?? true;
    answeredIds = new Set(Object.keys(stored).filter((key) => key.startsWith('attempt:')).map((key) => GPC.topicId(stored[key].url)));
  } catch {
    showError('Could not read saved data from browser storage.');
  }
  render();
}

function updateClock() {
  if (!section || section.status !== 'active') {
    stopClock();
    return;
  }
  const limitMs = section.limitSeconds * 1000;
  const elapsedMs = Date.now() - section.startedAt;
  const leftSeconds = Math.max(0, Math.ceil((limitMs - elapsedMs) / 1000));
  $('#time-left').textContent = formatClock(leftSeconds) + ' left';

  // Wait for the answer grace window before closing automatically.
  if (elapsedMs > limitMs + GRACE_SECONDS * 1000 && autoEndedSectionId !== section.id) {
    autoEndedSectionId = section.id;
    stopClock();
    sendMessage({ type: 'section-end', reason: 'time' });
  }
}

function choiceCard(type) {
  const { name, total } = SECTIONS[type];
  const questions = (pools[type]?.questions || []).filter((q) => !answeredIds.has(q.id));
  const state = readiness(type, questions, GPC_ENGINE);
  const statusId = 'status-' + type;
  const button = el('button', { type: 'button', className: 'primary big', id: 'start-' + type, textContent: 'Start ' + name, disabled: !state.ready });
  button.setAttribute('aria-describedby', statusId);
  button.onclick = () => startSection(type, button);
  const short = state.categories.filter((c) => c.have < c.need).map((c) => topicName(c.category));
  return el('div', { className: 'card choice' },
    el('h3', { textContent: name }),
    el('p', { className: 'muted', textContent: total + ' questions, 45 minutes' }),
    el('p', { id: statusId, className: state.ready ? 'right' : 'muted', textContent: state.ready
      ? '✓ Ready, ' + plural(questions.length, 'question') + ' to draw from'
      : questions.length ? 'Not ready yet. It needs more ' + short.join(', ') + '.' : 'No questions yet.' }),
    button,
    ...(questions.length ? [el('details', { id: 'topics-' + type }, el('summary', { id: 'topics-label-' + type, textContent: 'Questions by topic' }),
      el('ul', { className: 'counts' }, ...state.categories.map((c) => el('li', {},
        el('span', { textContent: topicName(c.category) }),
        el('strong', { textContent: c.sets ? plural(c.have, 'set') : String(c.have) })))))] : []));
}

// The collecting tab reports after every page, so silence means it was closed.
const COLLECT_SILENCE_MS = 30000;
const COLLECT_FORGET_MS = 10 * 60 * 1000;
let silenceTimer = null;

function renderGetQuestions() {
  const total = SECTION_TYPES.reduce((sum, type) => sum + (pools[type]?.questions.length || 0), 0);
  const quietFor = Date.now() - (collecting?.at || 0);
  const running = Boolean(collecting?.running) && quietFor < COLLECT_SILENCE_MS;
  clearTimeout(silenceTimer);
  $('#get-stuck').hidden = !collecting?.running || Boolean(collecting.seen) || running || quietFor > COLLECT_FORGET_MS;
  if (running) silenceTimer = setTimeout(render, COLLECT_SILENCE_MS - quietFor + 100);
  $('#get').hidden = Boolean(total) && !running;
  $('#get-heading').textContent = running ? 'Getting your questions' : 'Start here';
  $('#get-text').textContent = running
    ? plural(total, 'question') + ' so far. Keep the GMAT Club tab open and it adds more. You can start any section marked Ready.'
    : 'This opens GMAT Club and collects official questions you haven’t tried yet. If you’re signed out, sign in there and it carries on by itself. You can start practising in about a minute.';
  $('#get-questions').hidden = running;

  $('#more').hidden = !total || running;
  $('#more-text').textContent = plural(total, 'question') + ' in your list.';
}

async function getQuestions() {
  showError('');
  await sendMessage({ type: 'collect-start' });
}

function renderReady() {
  $('#version').textContent = chrome.runtime.getManifest().version;
  $('#steps').hidden = finished.length > 0;
  $('#steps li').classList.toggle('done', SECTION_TYPES.some((type) => pools[type]?.questions.length));
  $('#last').hidden = section?.status !== 'finished';
  $('#last-text').textContent = 'Last section: ' + (section?.name || '') + (section?.result ? ', estimated score ' + section.result.scaled : '') + '.';
  renderGetQuestions();
  $('#view-ready').hidden = false;
  // Collecting redraws these every few seconds, so keep what is open and where the keyboard is.
  const kept = [...document.querySelectorAll('#choices details[open]')].map((node) => node.id);
  const focused = document.activeElement?.id;
  $('#choices').replaceChildren(...SECTION_TYPES.map(choiceCard));
  for (const id of kept) document.getElementById(id)?.setAttribute('open', '');
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

function renderActive() {
  const answered = section.answers.length;
  const onPage = section.current ? section.answers.filter((a) => a.id === section.current.id).length : 0;
  const number = section.currentAnswered ? answered : Math.min(answered + 1, section.total);
  let text = 'Question ' + number + ' of ' + section.total;
  if (section.maxParts > 1) text += ', part ' + (section.currentAnswered ? onPage : onPage + 1);
  $('#active-heading').textContent = (section.name || 'Section') + ' section in progress';
  $('#progress').textContent = text;
  $('#replace-question').disabled = section.currentAnswered;
  $('#view-active').hidden = false;
  updateClock();
  stopClock();
  clockTimer = setInterval(updateClock, 1000);
}

function ordinal(value) {
  const n = Math.round(value);
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
  return n + suffix;
}

// One block per category: its questions in order, so the difficulty can be followed topic by topic.
function topicPath([category, items], percentiles) {
  const right = items.filter((item) => item.a.correct).length;
  const percentile = percentiles[category];
  let summary = right + ' of ' + items.length + ' right';
  if (Number.isFinite(percentile)) summary += ', about ' + ordinal(percentile) + ' percentile (unofficial)';
  return el('div', { className: 'path' },
    el('h4', { textContent: topicName(category) }),
    el('p', { className: 'muted', textContent: summary }),
    el('ol', { className: 'chips', ariaLabel: topicName(category) + ' questions in order' },
      ...items.map(({ a, number }) => el('li', { className: a.correct ? 'chip chip-right' : 'chip chip-wrong' },
        el('span', { className: 'chip-number', textContent: 'Q' + number }),
        el('strong', { textContent: BAND_LABELS[a.band] }),
        el('span', { textContent: a.correct ? '✓ Right' : '✗ Wrong' })))));
}

function renderFinished() {
  const result = section.result;
  if (result) {
    $('#score-value').textContent = 'Estimated score: ' + result.scaled;
    $('#score-range').textContent = 'Range: ' + result.low + ' to ' + result.high + '. Section scores run from 60 to 90.';
  } else {
    $('#score-value').textContent = 'Score unavailable';
    $('#score-range').textContent = '';
  }

  // Only for the newest section, which is the one shown here.
  const latest = GPC_ANALYSIS.latestTotal(finished, GPC_ENGINE);
  $('#score-total').hidden = !latest || !result;
  if (latest) {
    $('#score-total').textContent = 'Your newest scores (' + SECTION_TYPES.map((type) => SECTIONS[type].name + ' ' + latest.scores[type]).join(', ')
      + ') add up to an estimated total of ' + latest.total + '.';
  }

  $('#finished-heading').textContent = (section.name || 'Section') + ' section finished';

  const reasonNote = endReasonText(section.endReason);
  $('#end-reason').textContent = reasonNote;
  $('#end-reason').hidden = !reasonNote;

  const answers = Array.isArray(section.answers) ? section.answers : [];
  const correct = answers.filter((a) => a.correct).length;
  const usedSeconds = answers.reduce((sum, a) => sum + (Number.isFinite(a.seconds) ? a.seconds : 0), 0);
  const unanswered = Math.max(0, section.total - answers.length);
  const summaryParts = [
    correct + ' of ' + section.total + ' correct',
    'Time used ' + formatClock(Math.max(0, Math.round(usedSeconds))),
  ];
  if (unanswered) summaryParts.push(unanswered + ' unanswered, which cost more than wrong answers');
  $('#finish-summary').textContent = summaryParts.join('. ') + '.';

  const byCategory = result?.byCategory ? Object.entries(result.byCategory) : [];
  $('#by-category-block').hidden = !byCategory.length;
  $('#category-tbody').replaceChildren(
    ...byCategory.sort(([a], [b]) => a.localeCompare(b)).map(([name, stats]) =>
      el('tr', {},
        el('td', { textContent: topicName(name) }),
        el('td', { textContent: String(stats.correct) }),
        el('td', { textContent: String(stats.total) })))
  );

  const paths = new Map();
  answers.forEach((a, index) => {
    const category = a.category || 'Uncategorized';
    if (!paths.has(category)) paths.set(category, []);
    paths.get(category).push({ a, number: index + 1 });
  });
  $('#path-block').hidden = !paths.size;
  // The same percentiles as the progress page, so the two never disagree.
  const percentiles = section.type ? GPC_ANALYSIS.analyze(section, GPC_ENGINE).points.at(-1).topics : {};
  $('#paths').replaceChildren(...[...paths].map((entry) => topicPath(entry, percentiles)));
  $('#full-analysis').href = 'dashboard.html#' + section.id;
  $('#full-analysis').hidden = !GPC_ANALYSIS.worthKeeping(section);

  $('#advice').replaceChildren(...GPC_ANALYSIS.advice(answers, unanswered).map((text) => el('li', { textContent: text })));
  const mistakes = answers.length - correct;
  $('#review-mistakes').hidden = !mistakes;
  $('#review-mistakes').href = 'log.html#' + section.id;
  $('#review-mistakes').textContent = mistakes === 1 ? 'Review my mistake' : 'Review my ' + mistakes + ' mistakes';

  $('#no-answers').hidden = Boolean(answers.length);
  $('#questions-table').hidden = !answers.length;
  $('#questions-tbody').replaceChildren(
    ...answers.map((a, index) => {
      const part = MULTI[a.category] && a.part ? ', part ' + a.part : '';
      const label = 'Question ' + (index + 1) + part + ' (#' + a.id + ')';
      const link = el('a', { textContent: label, target: '_blank', rel: 'noreferrer' });
      if (typeof a.url === 'string' && a.url.startsWith('https://gmatclub.com/')) link.href = a.url + '#review';
      return el('tr', {},
        el('td', {}, link),
        el('td', { textContent: BAND_LABELS[a.band] }),
        el('td', { textContent: a.chosen || '-' }),
        el('td', { textContent: a.answer || '-' }),
        el('td', { textContent: formatClock(Math.max(0, Math.round(a.seconds || 0))) }),
        el('td', { textContent: a.correct ? 'Right' : 'Wrong', className: a.correct ? 'right' : 'wrong' }));
    })
  );

  $('#view-finished').hidden = false;
}

function markSeen() {
  if (showResults && section?.status === 'finished' && !document.hidden) chrome.storage.local.set({ seen: section.id });
}

function render() {
  stopClock();
  $('#view-ready').hidden = true;
  $('#view-active').hidden = true;
  $('#view-finished').hidden = true;

  if (section?.status === 'active') {
    renderActive();
    return;
  }
  if (section?.status === 'finished' && showResults) {
    renderFinished();
    markSeen();
    return;
  }
  renderReady();
}

async function handleImport(event) {
  const input = event.target;
  const files = [...(input.files || [])];
  input.value = '';
  if (!files.length) return;
  showError('');
  showNotice('');

  const found = new Map(SECTION_TYPES.map((type) => [type, new Map()]));
  const lines = [];
  const problems = [];
  for (const file of files) {
    let parsed;
    try {
      parsed = parsePool(await file.text());
    } catch (err) {
      problems.push(file.name + ': ' + (err?.message || 'Could not read that CSV file.'));
      continue;
    }
    const parts = [];
    for (const type of SECTION_TYPES) {
      for (const q of parsed[type]) found.get(type).set(q.id, q);
      if (parsed[type].length) parts.push(parsed[type].length + ' ' + SECTIONS[type].name);
    }
    lines.push(file.name + ': ' + (parts.join(', ') || 'no questions') + ', ' + plural(parsed.rejected, 'row') + ' left out.');
  }
  showError(problems.join(' '));
  if (!lines.length) return;

  const imported = SECTION_TYPES.filter((type) => found.get(type).size);
  if (!imported.length) {
    showNotice(lines.join(' ') + ' Nothing was added.');
    return;
  }
  try {
    const next = readPools(await chrome.storage.local.get(['pool', 'pools']));
    for (const type of imported) {
      const merged = new Map([...(next[type]?.questions || []).map((q) => [q.id, q]), ...found.get(type)]);
      next[type] = { importedAt: new Date().toISOString(), questions: [...merged.values()] };
    }
    await chrome.storage.local.set({ pools: next });
    await chrome.storage.local.remove('pool');
    pools = next;
    showNotice(lines.join(' ') + ' Saved: ' + imported.map((type) => SECTIONS[type].name + ' ' + plural(next[type].questions.length, 'question')).join(', ') + '.');
    render();
  } catch {
    showError('Could not save the question lists to browser storage.');
  }
}

async function startSection(type, button) {
  showError('');
  showNotice('');
  button.disabled = true;
  const ok = await sendMessage({ type: 'section-start', section: type });
  button.disabled = false;
  if (ok) await load();
}

async function openQuestionTab() {
  showError('');
  await sendMessage({ type: 'section-resume' });
}

async function endSection() {
  showError('');
  const ok = await sendMessage({ type: 'section-end', reason: 'ended' });
  if (ok) await load();
}

$('#get-questions').onclick = getQuestions;
$('#more-questions').onclick = getQuestions;
$('#enabled').onchange = (event) => chrome.storage.local.set({ enabled: event.target.checked });
$('#export-list').onclick = () => {
  const url = URL.createObjectURL(new Blob([poolsToCsv(pools)], { type: 'text/csv' }));
  el('a', { href: url, download: 'my-gmat-club-questions.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const clear = $('#clear-list');
clear.onclick = async () => {
  if (clear.textContent === 'Empty my question list') {
    clear.textContent = 'Confirm: empty the list';
    return;
  }
  clear.textContent = 'Empty my question list';
  await chrome.storage.local.remove(['pools', 'pool', 'collect']);
};
clear.onblur = () => { clear.textContent = 'Empty my question list'; };
$('#topic-names').textContent = Object.values(CATEGORIES).flat().join(', ');
$('#import-file').onchange = handleImport;
$('#open-tab').onclick = openQuestionTab;
let lastReplaceAt = 0;
$('#replace-question').onclick = async () => {
  if (Date.now() - lastReplaceAt < 1000) return; // a double click would replace the new question too
  lastReplaceAt = Date.now();
  showError('');
  await sendMessage({ type: 'section-skip', topicId: section.current?.id });
};
$('#start-another').onclick = async () => {
  showResults = false;
  await load();
  $('#ready-heading').focus();
};
$('#last-results').onclick = () => {
  showResults = true;
  render();
  $('#finished-heading').focus();
};

const endBtn = $('#end-section');
endBtn.onclick = () => {
  if (endBtn.textContent === 'End section') {
    endBtn.textContent = 'Confirm end';
    return;
  }
  endBtn.textContent = 'End section';
  endSection();
};
endBtn.onblur = () => { endBtn.textContent = 'End section'; };

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const answered = Object.keys(changes).some((key) => key === 'section' || key.startsWith('attempt:'));
  // Only the Start buttons depend on the list, and collecting changes it every few seconds.
  if (answered || ((changes.pools || changes.collect) && !$('#view-ready').hidden)) load();
});

async function showPinTip() {
  const settings = await chrome.action.getUserSettings?.();
  $('#pin-tip').hidden = settings?.isOnToolbar !== false;
}

document.addEventListener('visibilitychange', markSeen);
load();
showPinTip();
window.onfocus = showPinTip;
