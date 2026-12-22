const { REASONS, TARGETS, formatClock, summarize, toCsv } = GPC;
const TYPE_LABELS = { PS: 'Problem Solving', DS: 'Data Sufficiency', CR: 'Critical Reasoning', RC: 'Reading Comprehension',
  MSR: 'Multi-Source Reasoning', TPA: 'Two-Part Analysis', GT: 'Graphs and Tables' };
const attemptType = (a) => (a.type && Object.hasOwn(TARGETS, a.type) ? a.type : 'PS');
const $ = (selector) => document.querySelector(selector);
let attempts = [];
let only = ''; // the section named in the link from its results

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function byType() {
  const selected = $('#type').value;
  return attempts.filter((a) => (!only || a.section === only) && (!selected || attemptType(a) === selected));
}

function updateTopics() {
  const previous = $('#topic').value;
  const topics = [...new Set(byType().flatMap((a) => a.topics))].sort();
  $('#topic').replaceChildren(el('option', { value: '', textContent: 'All topics' }), ...topics.map((t) => el('option', { value: t, textContent: t })));
  $('#topic').value = topics.includes(previous) ? previous : '';
}

async function load() {
  const stored = await chrome.storage.local.get(null);
  // Answers from a section still running stay out of the log until it ends.
  const s = stored.section;
  const running = s?.status === 'active' && Date.now() < s.startedAt + s.limitSeconds * 1000 ? s.id : null;
  attempts = Object.entries(stored).filter(([key]) => key.startsWith('attempt:')).map(([, value]) => value)
    .filter((a) => !running || a.section !== running)
    .sort((a, b) => b.answeredAt.localeCompare(a.answeredAt));
  const linked = location.hash.slice(1);
  only = attempts.some((a) => a.section === linked) ? linked : '';
  $('#only').hidden = !only;
  updateTopics();
  render();
}

// Changes only what was edited: the question's own page may have saved something else meanwhile.
async function patch(attempt, changes) {
  Object.assign(attempt, changes);
  const { [attempt.key]: stored } = await chrome.storage.local.get(attempt.key);
  if (stored) await chrome.storage.local.set({ [attempt.key]: { ...stored, ...changes } });
}

function row(a) {
  const type = attemptType(a);
  const link = el('a', { textContent: a.title, target: '_blank', rel: 'noreferrer' });
  if (a.url.startsWith('https://gmatclub.com/')) link.href = a.url + '#review';
  const reasons = a.reason && !REASONS[type].includes(a.reason) ? [...REASONS[type], a.reason] : REASONS[type];
  const reason = el('select', { onchange: () => patch(a, { reason: reason.value }) },
    el('option', { value: '', textContent: a.correct ? 'None' : 'Choose' }), ...reasons.map((r) => el('option', { value: r, textContent: r })));
  reason.value = a.reason;
  reason.setAttribute('aria-label', 'Reason');
  const note = el('input', { value: a.note, maxLength: 1000, onchange: () => patch(a, { note: note.value.trim() }) });
  note.setAttribute('aria-label', 'Note');
  const remove = el('button', { textContent: 'Delete', onclick: () => {
    if (remove.textContent === 'Delete') { remove.textContent = 'Confirm'; return; }
    chrome.storage.local.remove(a.key);
  } });
  remove.onblur = () => { remove.textContent = 'Delete'; };
  return el('tr', {},
    el('td', { textContent: new Date(a.answeredAt).toLocaleDateString() }),
    el('td', {}, link, el('div', { className: 'muted', textContent: [TYPE_LABELS[type], a.part && 'question ' + a.part + ' of ' + a.parts, a.difficulty, ...a.topics].filter(Boolean).join(' · ') })),
    el('td', { textContent: formatClock(a.seconds) }),
    el('td', { textContent: a.chosen, className: a.correct ? '' : 'wrong' }),
    el('td', { textContent: a.answer }),
    el('td', {}, reason), el('td', {}, note), el('td', {}, remove));
}

function commonReason(list) {
  const counts = new Map();
  for (const { reason } of list) if (reason) counts.set(reason, (counts.get(reason) || 0) + 1);
  const [reason, count] = [...counts].sort((a, b) => b[1] - a[1])[0] || [];
  return count > 1 ? ' Most common reason: ' + reason.toLowerCase() + ' (' + count + ' times).' : '';
}

function render() {
  const selected = $('#type').value;
  const scoped = byType();
  const s = summarize(scoped);
  const targetText = selected ? ' over ' + formatClock(TARGETS[selected]) : ' over target';
  $('#summary').textContent = s.total
    ? s.correct + ' of ' + s.total + ' correct (' + s.accuracy + '%). Average time ' + formatClock(s.averageSeconds)
      + ', with ' + s.overTarget + targetText + '.' + commonReason(scoped)
    : '';
  const shown = scoped.filter((a) => ($('#result').value === 'all' || !a.correct) && (!$('#topic').value || a.topics.includes($('#topic').value)));
  $('tbody').replaceChildren(...shown.map(row));
  $('table').hidden = !shown.length;
  $('#export').disabled = !attempts.length;
  $('#empty').hidden = Boolean(shown.length);
  $('#empty').textContent = attempts.length
    ? (scoped.length && scoped.every((a) => a.correct) ? 'No mistakes here. Choose “All attempts” to see your ' + scoped.length + ' right ' + (scoped.length === 1 ? 'answer.' : 'answers.') : 'Nothing matches these filters.')
    : 'Nothing here yet. Do a section, or answer any question on GMAT Club, and it appears here by itself.';
}

$('#result').onchange = render;
$('#show-all').onclick = () => {
  history.replaceState(null, '', location.pathname);
  load();
  $('#result').focus();
};
window.onhashchange = load;
$('#type').onchange = () => { updateTopics(); render(); };
$('#topic').onchange = render;
$('#export').onclick = () => {
  const byteOrderMark = String.fromCharCode(0xfeff); // lets Excel read the file as UTF-8
  const url = URL.createObjectURL(new Blob([byteOrderMark + toCsv(attempts)], { type: 'text/csv' }));
  el('a', { href: url, download: 'error-log.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
// Refresh when another tab logs an answer, but not while the user is choosing a reason or typing a note here.
chrome.storage.onChanged.addListener((changes) => {
  if (!Object.keys(changes).some((key) => key === 'section' || key.startsWith('attempt:'))) return;
  if (!document.activeElement?.closest('tbody :is(input, select)')) load();
});
load();
