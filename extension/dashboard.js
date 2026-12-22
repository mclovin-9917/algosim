const { SECTIONS } = GPC_ENGINE;
const { BAND_LABELS, topicName, analyze, summarizeRows, groupRows, minutes, advice, finishedSections, latestTotal } = GPC_ANALYSIS;
const $ = (selector) => document.querySelector(selector);
const TYPE_NAMES = { quant: 'Quant', verbal: 'Verbal', di: 'Data Insights' };
const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05']; // topics and section types, always in this order
const OVERALL = '#f8fafc';
// Bars get lighter as accuracy rises.
const accuracyColor = (pct) => ['#1757ac', '#2370cd', '#338ced', '#84b9f3', '#cce3fd'][Math.min(4, Math.floor(pct / 20))];

let sessions = []; // { section, rows, points }, oldest first
let sort = { key: 'number', down: false };

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const fixed = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '–');
const percent = (value) => (Number.isFinite(value) ? Math.round(value) + '%' : '–');
const dateOf = (section) => new Date(section.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const timeOf = (section) => new Date(section.startedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const topicsOf = (type) => GPC_ENGINE.topicsOf(type);
const topicColor = (name) => COLORS[Object.keys(TYPE_NAMES).map((t) => topicsOf(t).indexOf(name)).find((i) => i >= 0) ?? 0];

/* Charts */

function showTooltip(lines, x, y) {
  const tip = $('#tooltip');
  tip.replaceChildren(...lines.map(({ color, value, label }) => {
    const row = el('p');
    if (color) row.append(Object.assign(el('i', { className: 'key' }), { style: 'border-color:' + color }));
    if (value !== undefined) row.append(el('strong', { textContent: value }));
    row.append(label);
    return row;
  }));
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, x + 16 + box.width > innerWidth ? x - box.width - 16 : x + 16) + 'px';
  tip.style.top = Math.max(8, Math.min(y - box.height / 2, innerHeight - box.height - 8)) + 'px';
}

// One y axis. Each series is { name, color, wide, values: [number|null], dots: optional (i) => whether to draw a dot }; marks, if given, says right or wrong per x.
function lineChart({ title, note, series, labels, axis, min, max, ticks, tickText = String, tips, marks, left = 44, inTables = true }) {
  const width = Math.max(300, $('#content').clientWidth - 42);
  const height = 320;
  const right = 14;
  const x = (i) => (labels.length < 2 ? (left + width - right) / 2 : left + 10 + (i * (width - left - right - 10)) / (labels.length - 1));
  const y = (v) => 12 + ((max - v) * (height - 56)) / (max - min);
  const chart = svg('svg', { class: 'chart', viewBox: '0 0 ' + width + ' ' + height, height, tabindex: 0, role: 'img',
    'aria-label': title + '. Use the arrow keys to read each point.' + (inTables ? ' The same values are in the tables below.' : '') });
  for (const tick of ticks) {
    chart.append(svg('line', { class: 'grid', x1: left, x2: width - right, y1: y(tick), y2: y(tick) }),
      svg('text', { x: left - 8, y: y(tick) + 4, 'text-anchor': 'end' }, tickText(tick)));
  }
  const every = Math.ceil(labels.length / Math.max(2, Math.floor((width - left) / 52)));
  labels.forEach((label, i) => {
    if (i % every === 0) chart.append(svg('text', { x: x(i), y: height - 24, 'text-anchor': 'middle' }, label));
  });
  chart.append(svg('text', { x: (left + width) / 2, y: height - 4, 'text-anchor': 'middle' }, axis));
  const cross = svg('line', { class: 'cross', y1: 12, y2: height - 44, visibility: 'hidden' });
  chart.append(cross);
  for (const { color, wide, values, dots = () => true } of series) {
    const known = values.map((v, i) => [i, v]).filter(([, v]) => Number.isFinite(v));
    chart.append(svg('polyline', { points: known.map(([i, v]) => x(i) + ',' + y(v)).join(' '), fill: 'none', stroke: color,
      'stroke-width': wide ? 3 : 2, 'stroke-linejoin': 'round' }));
    known.filter(([i]) => dots(i)).forEach(([i, v]) => {
      const mark = marks?.[i];
      const paint = { fill: marks ? (mark ? 'var(--right)' : 'var(--wrong)') : color, stroke: 'var(--panel)', 'stroke-width': 2 };
      chart.append(marks && !mark
        ? svg('rect', { x: x(i) - 5.5, y: y(v) - 5.5, width: 11, height: 11, transform: 'rotate(45 ' + x(i) + ' ' + y(v) + ')', ...paint })
        : svg('circle', { cx: x(i), cy: y(v), r: marks ? 6.5 : 4.5, ...paint }));
    });
  }

  let at = -1;
  const show = (i, pointerY) => {
    at = Math.max(0, Math.min(labels.length - 1, i));
    cross.setAttribute('x1', x(at));
    cross.setAttribute('x2', x(at));
    cross.setAttribute('visibility', 'visible');
    const box = chart.getBoundingClientRect();
    showTooltip(tips(at), box.left + x(at) * (box.width / width), pointerY ?? box.top + box.height / 2);
  };
  const hide = () => {
    at = -1;
    cross.setAttribute('visibility', 'hidden');
    $('#tooltip').hidden = true;
  };
  chart.onpointermove = (event) => {
    const box = chart.getBoundingClientRect();
    const px = ((event.clientX - box.left) * width) / box.width;
    show(labels.length < 2 ? 0 : Math.round(((px - left - 10) * (labels.length - 1)) / (width - left - right - 10)), event.clientY);
  };
  chart.onpointerleave = hide;
  chart.onblur = hide;
  chart.onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    show(at < 0 ? 0 : at + step);
  };

  const legend = marks
    ? [['dot', 'Right'], ['dot no', 'Wrong']].map(([className, name]) => el('li', {}, el('i', { className }), name))
    : series.length > 1 ? series.map((s) => el('li', {}, Object.assign(el('i', { className: 'key' }), { style: 'border-color:' + s.color }), s.name)) : [];
  return el('section', { className: 'panel' }, el('h2', { textContent: title }),
    ...(note ? [el('p', { className: 'muted', textContent: note })] : []),
    ...(legend.length ? [el('ul', { className: 'legend' }, ...legend)] : []), chart);
}

const seriesTips = (heading, series, digits) => (i) => [{ label: heading(i) },
  ...series.filter((s) => Number.isFinite(s.values[i])).map((s) => ({ color: s.color, value: fixed(s.values[i], digits), label: s.name }))];

const PERCENTILE = { min: 0, max: 100, ticks: [0, 20, 40, 60, 80, 100] };

function progressCharts({ section, points }, topic) {
  const topics = topicsOf(section.type).filter((name) => (topic ? name === topic : true));
  const labels = points.map((p) => (p.question ? 'Q' + p.question : 'Start'));
  const heading = (i) => (points[i].question ? 'After question ' + points[i].question : 'Starting estimate');
  // A topic's dots mark its own questions; in between its line stays level.
  const dotsFor = (name) => (i) => points[i].topic === name;
  const lines = [{ name: 'Overall', color: OVERALL, wide: true, values: points.map((p) => p.overall) },
    ...topics.map((name) => ({ name: topicName(name), color: topicColor(name), dots: dotsFor(name), values: points.map((p) => p.topics[name]) }))];
  // Theta starts from a stand-in value, so a topic's line begins with its first answer.
  const thetas = topics.map((name) => ({ name: topicName(name), color: topicColor(name), dots: dotsFor(name),
    values: points.map((p) => (p.thetas[name] === points[0].thetas[name] ? null : p.thetas[name])) }));
  const reach = Math.max(1, Math.ceil(Math.max(...thetas.flatMap((t) => t.values).map((v) => Math.abs(v ?? 0)))));
  const thetaTicks = Array.from({ length: 2 * reach + 1 }, (_, i) => i - reach);
  return [
    lineChart({ title: 'Percentile after each question', note: '70 means better than about 70% of test takers. Dots on a topic line mark its own questions.', series: lines, labels, axis: 'Question', ...PERCENTILE, tips: seriesTips(heading, lines, 1) }),
    ...($('#technical').checked ? [lineChart({ title: 'Theta by topic', note: 'The ability estimate that picks the next question in each topic.', series: thetas, labels, axis: 'Question',
      min: -reach, max: reach, ticks: thetaTicks, tips: seriesTips(heading, thetas, 2) })] : []),
  ];
}

function difficultyChart(rows, title, single) {
  return lineChart({
    title, labels: rows.map((r, i) => (single ? 'Q' + r.number : String(i + 1))), axis: 'Question', left: 86, min: 0.5, max: 8.5,
    ticks: [1, 2, 3, 4, 5, 6, 7, 8], tickText: (band) => BAND_LABELS[band], marks: rows.map((r) => r.correct),
    series: [{ name: 'Difficulty', color: '#8a94a8', values: rows.map((r) => r.band) }],
    tips: (i) => [{ label: (single ? '' : dateOf(rows[i].section) + ', ') + 'question ' + rows[i].number },
      { value: rows[i].correct ? 'Right' : 'Wrong', label: rows[i].difficulty }, { label: topicName(rows[i].category) }],
  });
}

function trendCharts(shown, type, topic) {
  const labels = shown.map((s) => dateOf(s.section));
  const heading = (i) => TYPE_NAMES[shown[i].section.type] + ', ' + dateOf(shown[i].section) + ' ' + timeOf(shown[i].section);
  const scores = Object.keys(TYPE_NAMES).map((t, i) => ({ name: TYPE_NAMES[t], color: COLORS[i],
    values: shown.map((s) => (s.section.type === t ? s.section.result?.scaled ?? null : null)) })).filter((s) => s.values.some(Number.isFinite));
  const charts = scores.length ? [lineChart({ title: 'Score by session', inTables: false, series: scores, labels, axis: 'Session', min: 60, max: 90,
    ticks: [60, 65, 70, 75, 80, 85, 90], tips: seriesTips(heading, scores, 0) })] : [];
  if (type) {
    const answered = (s, name) => s.rows.some((r) => r.category === name);
    const topics = topicsOf(type).filter((name) => (topic ? name === topic : true)).map((name) => ({ name: topicName(name), color: topicColor(name),
      values: shown.map((s) => (answered(s, name) ? s.points.at(-1).topics[name] : null)) }));
    charts.push(lineChart({ title: 'Topic percentile at the end of each session', series: topics, labels, axis: 'Session', ...PERCENTILE,
      tips: seriesTips(heading, topics, 1) }));
  }
  return charts;
}

/* Tables */

function table(columns, rows, headings) {
  return el('table', {}, el('thead', {}, el('tr', {}, ...columns.map((c) => headings?.(c) ?? el('th', { textContent: c.label, className: c.num ? 'num' : '', scope: 'col' })))),
    el('tbody', {}, ...rows.map((row) => el('tr', {}, ...columns.map((c) => {
      const cell = el('td', { className: [c.num && 'num', c.className?.(row)].filter(Boolean).join(' ') });
      cell.append(c.show(row));
      return cell;
    })))));
}

const GROUP_COLUMNS = (label) => [
  { label, show: (g) => topicName(g.name) },
  { label: 'Right', num: true, show: (g) => g.right + ' of ' + g.total },
  { label: 'Accuracy', num: true, show: (g) => percent(g.accuracy) },
  { label: 'Average time', num: true, show: (g) => minutes(g.seconds) },
  { label: 'Average difficulty (1 to 8)', num: true, show: (g) => fixed(g.band) },
  { label: 'Lighter bars mean higher accuracy', className: () => 'bar-cell', show: (g) => {
    const bar = el('div', { className: 'bar' });
    bar.style.width = (100 * g.band) / 8 + '%';
    bar.style.background = accuracyColor(g.accuracy);
    return bar;
  } },
];

const QUESTION_COLUMNS = [
  { key: 'number', label: '#', show: (r) => {
    const link = el('a', { textContent: r.number, target: '_blank', rel: 'noreferrer', ariaLabel: 'Open question ' + r.number });
    if (String(r.url).startsWith('https://gmatclub.com/')) link.href = r.url + '#review';
    return link;
  } },
  { key: 'startedAt', label: 'Session', all: true, show: (r) => TYPE_NAMES[r.section.type] + ', ' + dateOf(r.section) },
  { key: 'category', label: 'Topic', show: (r) => topicName(r.category) },
  { key: 'correct', label: 'Result', show: (r) => (r.correct ? '✓ Right' : '✗ Wrong'), className: (r) => (r.correct ? 'right' : 'wrong') },
  { key: 'band', label: 'Difficulty', show: (r) => r.difficulty },
  { key: 'target', label: 'Target', show: (r) => BAND_LABELS[r.target] || '–' },
  { key: 'before', label: 'Percentile before', num: true, technical: true, show: (r) => fixed(r.before) },
  { key: 'after', label: 'Percentile after', num: true, show: (r) => fixed(r.after) },
  { key: 'topicAfter', label: 'Topic percentile', num: true, show: (r) => fixed(r.topicAfter) },
  { key: 'thetaBefore', label: 'Theta before', num: true, technical: true, show: (r) => fixed(r.thetaBefore, 2) },
  { key: 'thetaAfter', label: 'Theta after', num: true, technical: true, show: (r) => fixed(r.thetaAfter, 2) },
  { key: 'a', label: 'a', num: true, technical: true, show: (r) => fixed(r.a) },
  { key: 'b', label: 'b', num: true, technical: true, show: (r) => fixed(r.b, 2) },
  { key: 'seconds', label: 'Time', num: true, show: (r) => minutes(r.seconds || 0) },
];

function renderQuestions(rows, single) {
  const columns = QUESTION_COLUMNS.filter((c) => !(single && c.all) && ($('#technical').checked || !c.technical));
  if (!columns.some((c) => c.key === sort.key)) sort = { key: 'number', down: false };
  const value = (r) => (sort.key === 'startedAt' ? r.section.startedAt : r[sort.key]) ?? -Infinity;
  const ordered = [...rows].sort((p, q) => {
    const [a, b] = [value(p), value(q)];
    return (typeof a === 'string' ? a.localeCompare(b) : a - b) * (sort.down ? -1 : 1);
  });
  $('#questions').replaceChildren(table(columns, ordered, (c) => {
    const active = sort.key === c.key;
    const heading = el('th', { scope: 'col', className: c.num ? 'num' : '' }, el('button', { type: 'button',
      textContent: c.label + (active ? (sort.down ? ' ▼' : ' ▲') : ''), onclick: () => {
        sort = { key: c.key, down: active && !sort.down };
        renderQuestions(rows, single);
        $('#questions th[aria-sort] button').focus();
      } }));
    if (active) heading.setAttribute('aria-sort', sort.down ? 'descending' : 'ascending');
    return heading;
  }));
}

/* Page */

function fill(select, options, value) {
  select.replaceChildren(...options.map(([v, label]) => el('option', { value: v, textContent: label })));
  select.value = options.some(([v]) => v === value) ? value : options[0][0];
}

function render() {
  $('#tooltip').hidden = true;
  $('#empty').hidden = Boolean(sessions.length);
  $('#content').hidden = !sessions.length;
  if (!sessions.length) return;

  const types = Object.keys(TYPE_NAMES).filter((t) => sessions.some((s) => s.section.type === t));
  fill($('#type'), [['', 'All sections'], ...types.map((t) => [t, TYPE_NAMES[t]])], $('#type').value);
  const inType = sessions.filter((s) => !$('#type').value || s.section.type === $('#type').value);
  fill($('#session'), [['', 'All sessions (' + inType.length + ')'], ...[...inType].reverse().map(({ section }) => [section.id,
    TYPE_NAMES[section.type] + ', ' + dateOf(section) + ' ' + timeOf(section) + (section.result ? ', score ' + section.result.scaled : '')])], $('#session').value);
  const chosen = inType.find((s) => s.section.id === $('#session').value);
  const shown = chosen ? [chosen] : inType;
  const type = chosen?.section.type || $('#type').value;
  const topics = (type ? [type] : types).flatMap(topicsOf);
  fill($('#topic'), [['', 'All topics'], ...topics.map((t) => [t, topicName(t)])], $('#topic').value);
  const topic = $('#topic').value;
  const rows = shown.flatMap((s) => s.rows.map((r) => ({ ...r, section: s.section }))).filter((r) => !topic || r.category === topic);

  const s = summarizeRows(rows);
  const scores = shown.map((x) => x.section.result?.scaled).filter(Number.isFinite);
  const average = scores.reduce((a, b) => a + b, 0) / scores.length;
  const last = chosen?.points.at(-1);
  const latest = chosen || type || topic ? null : latestTotal(shown.map((x) => x.section), GPC_ENGINE);
  const kpis = [
    ...(chosen ? [[scores.length ? String(scores[0]) : '–', 'Estimated score'],
      [fixed(topic ? last.topics[topic] : last.overall), topic ? 'Topic percentile' : 'Overall percentile']]
      : [[String(shown.length), shown.length === 1 ? 'Session' : 'Sessions'], [scores.length ? fixed(average) : '–', 'Average score'],
        [scores.length ? String(Math.max(...scores)) : '–', 'Best score'],
        ...(latest ? [[String(latest.total), 'Latest estimated total']] : [])]),
    [percent(s.accuracy), 'Accuracy (' + s.right + ' of ' + s.total + ')'],
    [fixed(s.band), 'Average difficulty (1 to 8)'],
    chosen ? [minutes((s.seconds || 0) * s.total), 'Time used'] : [minutes(s.seconds || 0), 'Average time'],
  ];
  $('#kpis').replaceChildren(...kpis.map(([value, label]) => el('div', { className: 'kpi' }, el('strong', { textContent: value }), el('span', { textContent: label }))));

  // A blank has no topic, so blanks only count while every topic is shown.
  const blanks = chosen && !topic ? Math.max(0, chosen.section.total - chosen.section.answers.length) : 0;
  const lines = advice(rows, blanks);
  $('#next').hidden = !lines.length;
  $('#advice').replaceChildren(...lines.map((line) => el('li', { textContent: line })));

  const charts = chosen ? progressCharts(chosen, topic) : trendCharts(shown, type, topic);
  // Across sessions a difficulty line only makes sense within one topic.
  if (rows.length && (chosen || topic)) {
    charts.splice(chosen ? 1 : charts.length, 0, difficultyChart(rows, 'Difficulty trajectory' + (topic ? ': ' + topicName(topic) : ''), Boolean(chosen)));
  }
  $('#charts').replaceChildren(...charts);

  const by = $('#group');
  $('#groups').replaceChildren(rows.length ? table(GROUP_COLUMNS(by.selectedOptions[0].textContent), groupRows(rows, by.value))
    : el('p', { className: 'muted', textContent: 'No questions from this topic yet.' }));
  $('#technical-help').hidden = !$('#technical').checked;
  renderQuestions(rows, Boolean(chosen));
  $('#delete').hidden = !chosen;
}

async function load() {
  try {
    const stored = await chrome.storage.local.get(null);
    $('#technical').checked = stored.technical === true;
    sessions = finishedSections(stored).map((section) => ({ section, ...analyze(section, GPC_ENGINE) }));
  } catch {
    $('#content').hidden = false;
    $('#error').textContent = 'Could not read your saved sessions. Reload this page.';
    $('#error').hidden = false;
    return;
  }
  render();
}

for (const id of ['#type', '#session', '#topic', '#group']) $(id).onchange = render;
$('#technical').onchange = (event) => {
  chrome.storage.local.set({ technical: event.target.checked });
  // The theta chart comes and goes above the box, so hold the page still under the reader.
  const { top } = event.target.getBoundingClientRect();
  render();
  scrollBy(0, event.target.getBoundingClientRect().top - top);
};
const remove = $('#delete');
remove.onclick = async () => {
  if (remove.textContent === 'Delete session') {
    remove.textContent = 'Confirm delete';
    return;
  }
  remove.textContent = 'Delete session';
  const id = $('#session').value;
  const { section } = await chrome.storage.local.get('section');
  await chrome.storage.local.remove(['history:' + id, ...(section?.id === id && section.status === 'finished' ? ['section'] : [])]);
};
remove.onblur = () => { remove.textContent = 'Delete session'; };
let resizing;
let lastWidth = innerWidth;
window.onresize = () => {
  if (innerWidth === lastWidth) return;
  lastWidth = innerWidth;
  clearTimeout(resizing);
  resizing = setTimeout(render, 150);
};
chrome.storage.onChanged.addListener((changes) => {
  if (Object.keys(changes).some((key) => key === 'section' || key.startsWith('history:'))) load();
});

load().then(() => {
  if (!sessions.length) return;
  // Opens on the session named in the link. Without one it shows how they compare, once there are two.
  const wanted = location.hash.slice(1);
  $('#session').value = sessions.some((s) => s.section.id === wanted) ? wanted : sessions.length > 1 ? '' : sessions[0].section.id;
  render();
});
