importScripts('logic.js', 'engine.js', 'runner.js', 'analysis.js');

const HANDLED_TYPES = new Set(['section-start', 'section-answer', 'section-next', 'section-skip', 'section-resume', 'section-end', 'section-mine', 'pool-add',
  'collect-start', 'collect-again', 'collect-mine', 'collect-page', 'collect-end']);
const LIST_URL = 'https://gmatclub.com/forum/';
const MAX_ADDED = 2000;
const COLLECT_URL = 'https://gmatclub.com/forum/problem-solving-ps-140/';
const COLLECT_PAUSE_MS = 4000; // between list pages, to go easy on GMAT Club
const COLLECT_WAIT_MS = 3 * 60 * 60 * 1000; // long enough to sign up first, or for the computer to sleep a while
const fail = (error) => ({ ok: false, error });

const isSectionPage = (sender) =>
  typeof sender?.url === 'string' && sender.url.split(/[?#]/)[0] === chrome.runtime.getURL('section.html');

// Goes back to the page if it is already open, so tabs don't pile up. fresh reloads it, so Practice shows its Start buttons.
async function openPage(file, fresh) {
  const url = chrome.runtime.getURL(file);
  const { section, seen } = await chrome.storage.local.get(['section', 'seen']);
  if (section?.status === 'finished' && seen !== section.id) fresh = false; // its results haven't been shown yet
  const pages = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
  const open = pages.find((page) => page.documentUrl?.split(/[?#]/)[0] === url);
  if (open) {
    try {
      // The log may still be showing one section only; '#' brings everything back.
      await chrome.tabs.update(open.tabId, { active: true, ...(file === 'log.html' && { url: url + '#' }) });
      await chrome.windows.update(open.windowId, { focused: true });
      if (fresh) await chrome.tabs.reload(open.tabId);
      return;
    } catch { /* it was just closed */ }
  }
  await chrome.tabs.create({ url });
}
const openLog = () => openPage('log.html');
const openSection = (fresh = false) => openPage('section.html', fresh);

// Only this worker writes 'section', so messages run one at a time through this queue.
let queue = Promise.resolve();
function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

async function showQuestionTab(tabId, url) {
  if (!GPC.topicLink(url)) {
    throw new Error('The question link is invalid.');
  }
  if (Number.isInteger(tabId)) {
    try {
      const tab = await chrome.tabs.update(tabId, { url, active: true });
      if (tab?.id != null) return tab.id;
    } catch { /* the tab was closed; open a new one below */ }
  }
  const tab = await chrome.tabs.create({ url });
  return tab.id;
}

// Saved before navigating, so the question page always finds the section it belongs to.
async function saveAndShow(section) {
  await chrome.storage.local.set({ section });
  const tabId = await showQuestionTab(section.tabId, section.current.url);
  if (tabId !== section.tabId) await chrome.storage.local.set({ section: { ...section, tabId } });
}

// Brings what older versions stored up to date.
async function readStorage() {
  const stored = await chrome.storage.local.get(null);
  if (stored.pool) {
    stored.pools = { quant: stored.pool, ...stored.pools };
    await chrome.storage.local.set({ pools: stored.pools });
    await chrome.storage.local.remove('pool');
    delete stored.pool;
  }
  // A section started before engine v4 has no plan to follow, so it can't go on.
  if (stored.section?.status === 'active' && !stored.section.engine?.plan) {
    stored.section = { ...stored.section, status: 'finished', current: null, endReason: 'ended', result: null };
    await chrome.storage.local.set({ section: stored.section });
  }
  // Scores from an older version are worked out again, so the progress page compares like with like.
  for (const [key, past] of Object.entries(stored)) {
    if (key !== 'section' && !key.startsWith('history:')) continue;
    if (past?.status !== 'finished' || !past.type || past.result?.version === GPC_ENGINE.VERSION) continue;
    stored[key] = { ...past, result: GPC_ENGINE.score(past.type, past.answers, past.total) };
    await chrome.storage.local.set({ [key]: stored[key] });
  }
  // Starting a section replaces the last one, so keep a copy for the progress page first.
  if (GPC_ANALYSIS.worthKeeping(stored.section) && !stored['history:' + stored.section.id]) {
    const { engine, ...kept } = stored.section;
    await chrome.storage.local.set({ ['history:' + kept.id]: kept });
  }
  return stored;
}

async function addToPools(message, sender, pools) {
  if (!sender.tab || typeof sender.url !== 'string' || !sender.url.startsWith(LIST_URL)) {
    return fail('Questions can only be added from a GMAT Club list page.');
  }
  if (!Array.isArray(message.questions) || message.questions.length > MAX_ADDED) {
    return fail('That question list could not be read.');
  }
  const next = { ...pools };
  const touched = new Set();
  const known = new Set(GPC_RUNNER.SECTION_TYPES.flatMap((type) => (pools[type]?.questions || []).map((q) => q.id)));
  let added = 0;
  for (const row of message.questions) {
    const checked = GPC_RUNNER.checkQuestion(row);
    if (!checked) continue;
    touched.add(checked.type);
    if (known.has(checked.question.id)) continue;
    known.add(checked.question.id);
    next[checked.type] = {
      importedAt: new Date().toISOString(),
      questions: [...(next[checked.type]?.questions || []), checked.question],
    };
    added += 1;
  }
  if (added) await chrome.storage.local.set({ pools: next });
  // total is the size of the list or lists this page belongs to.
  const total = [...touched].reduce((sum, type) => sum + (next[type]?.questions.length || 0), 0);
  return { ok: true, added, total, pools: next };
}

// Carries on where the last run stopped, or starts over once every list was read to its end.
// A list that gave nothing last time is tried again from its start.
// Places saved before version 2 can point at a list read without the source filter, which now finds nothing.
const JOB_VERSION = 2;
function newJob(collect) {
  if (collect?.v !== JOB_VERSION) return { places: {}, running: true, at: Date.now(), tabId: null, v: JOB_VERSION };
  const pages = (place) => (place.done || 0) + place.read;
  const saved = Object.entries(collect?.places || {}).filter(([, place]) => (place.url ? pages(place) : pages(place) > 1));
  const places = saved.some(([, place]) => place.url)
    ? Object.fromEntries(saved.map(([type, { tries, again, failed, note, ...place }]) => [type, { ...place, old: true }])) : {};
  return { places, running: true, at: Date.now(), tabId: null, v: JOB_VERSION };
}

// Collecting: the Practice page opens one GMAT Club tab, and collect.js there sends each page it reads.
async function handleCollect(message, sender, pools, collect, done) {
  if (message.type === 'collect-start') {
    if (!isSectionPage(sender)) return fail('Start from the Practice page.');
    const job = newJob(collect);
    await chrome.storage.local.set({ collect: job });
    const tab = await chrome.tabs.create({ url: COLLECT_URL });
    await chrome.storage.local.set({ collect: { ...job, tabId: tab.id } });
    return { ok: true };
  }
  if (message.type === 'collect-again' && collect && sender.tab?.id === collect.tabId) {
    await chrome.storage.local.set({ collect: { ...newJob(collect), tabId: collect.tabId, guest: collect.guest } });
    return { ok: true };
  }
  const mine = collect?.running && sender.tab?.id === collect.tabId && Date.now() - collect.at < COLLECT_WAIT_MS;
  if (!mine) return fail('This tab has stopped collecting. Go to Practice and press the button there to carry on.');
  const sections = (all) => GPC_RUNNER.SECTION_TYPES.map((type) => {
    const questions = (all[type]?.questions || []).filter((q) => !done.has(q.id));
    return { name: GPC_ENGINE.SECTIONS[type].name, count: questions.length, ready: GPC_RUNNER.readiness(type, questions, GPC_ENGINE).ready };
  });
  if (message.type === 'collect-mine') {
    const guest = Boolean(message.guest || collect.guest);
    // seen tells Practice that AlgoSim is running in that tab.
    if (!collect.seen || guest !== Boolean(collect.guest)) await chrome.storage.local.set({ collect: { ...collect, seen: true, guest } });
    return { ok: true, places: collect.places, visible: collect.visible, guest, sections: sections(pools) };
  }
  if (message.type === 'collect-end') {
    await chrome.storage.local.set({ collect: { ...collect, running: false } });
    return { ok: true };
  }
  const reply = await addToPools(message, sender, pools);
  if (!reply.ok) return reply;
  await chrome.storage.local.set({ collect: { ...collect, places: message.places, visible: Boolean(message.visible), at: Date.now() } });
  return { ok: true, sections: sections(reply.pools) };
}

// Chrome can give a tab a new number, such as after it was put to sleep to save memory.
chrome.tabs.onReplaced.addListener((added, removed) => enqueue(async () => {
  const { collect, section } = await chrome.storage.local.get(['collect', 'section']);
  if (collect?.tabId === removed) await chrome.storage.local.set({ collect: { ...collect, tabId: added } });
  if (section?.tabId === removed) await chrome.storage.local.set({ section: { ...section, tabId: added } });
}));

async function handleMessage(message, sender) {
  const { pools = {}, section, collect, ...rest } = await readStorage();
  // Questions already in the error log are never served again.
  const done = new Set(Object.keys(rest).filter((key) => key.startsWith('attempt:')).map((key) => GPC.topicId(rest[key].url)));
  if (message.type.startsWith('collect-')) return handleCollect(message, sender, pools, collect, done);
  if (message.type === 'pool-add') {
    const { pools: saved, ...reply } = await addToPools(message, sender, pools);
    return reply;
  }

  const type = message.type === 'section-start' ? message.section : section?.type;
  const pool = GPC_RUNNER.SECTION_TYPES.includes(type) ? pools[type]?.questions || [] : [];
  const questions = pool.filter((q) => !done.has(q.id));
  const now = Date.now();

  if (message.type === 'section-start') {
    if (!isSectionPage(sender)) return fail('Sections can only be started from the section page.');
    if (section && section.status === 'active') {
      return fail('A section is already active. End it before starting another.');
    }
    if (!GPC_RUNNER.SECTION_TYPES.includes(type)) return fail('Choose Quant, Verbal or Data Insights.');
    if (!pool.length) return fail('There are no ' + GPC_ENGINE.SECTIONS[type].name + ' questions yet. Press "Get my questions" first.');
    const readiness = GPC_RUNNER.readiness(type, questions, GPC_ENGINE);
    if (!readiness.ready) return fail(readiness.reason);

    const started = GPC_RUNNER.start(type, questions, null, now, GPC_ENGINE);
    if (started.status === 'finished') {
      await chrome.storage.local.set({ section: started });
      return { ok: true };
    }
    await saveAndShow(started);
    return { ok: true };
  }

  if (!section || section.status !== 'active') {
    // The question tab and the section page can both report that time is up.
    return message.type === 'section-end' ? { ok: true } : fail('There is no active section.');
  }

  if (message.type === 'section-resume') {
    // Out of time: Practice ends the section and shows the results.
    if (now > section.startedAt + (section.limitSeconds + GPC_RUNNER.GRACE_SECONDS) * 1000) {
      await openSection();
      return { ok: true };
    }
    let showing = null;
    try { showing = await chrome.tabs.sendMessage(section.tabId, 'which-topic'); } catch { /* closed, or on another site */ }
    // The tab may have wandered off, so load the question again unless it is still there.
    if (showing !== section.current.id) await saveAndShow(section);
    const { section: shown } = await chrome.storage.local.get('section');
    const tab = await chrome.tabs.update(shown.tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    return { ok: true };
  }

  if (message.type === 'section-end') {
    if (!isSectionPage(sender) && sender.tab?.id !== section.tabId) {
      return fail('This tab is not part of the active section.');
    }
    const updated = GPC_RUNNER.end(section, message.reason, GPC_ENGINE);
    await chrome.storage.local.set({ section: updated });
    if (!isSectionPage(sender)) await openSection();
    return { ok: true };
  }

  // The section page can also replace a question, in case its tab shows nothing to press.
  const fromSectionPage = message.type === 'section-skip' && isSectionPage(sender);
  if (!fromSectionPage && sender.tab?.id !== section.tabId) return fail('This tab is not part of the active section.');
  if (message.type === 'section-mine') return { ok: true };
  // A second click on Replace arrives after the question has already changed.
  if (message.type === 'section-skip' && String(message.topicId) !== String(section.current?.id)) return { ok: true };

  if (message.type === 'section-answer') {
    const updated = GPC_RUNNER.answer(section, message, GPC_ENGINE, now);
    if (updated === section) return { ok: true };
    await chrome.storage.local.set({ section: updated });
    if (updated.status === 'finished') await openSection();
    return { ok: true };
  }

  if (message.type === 'section-skip' && message.broken) {
    // GMAT Club says the topic is gone, so take it off the list for good.
    const kept = pool.filter((q) => q.id !== section.current.id);
    await chrome.storage.local.set({ pools: { ...pools, [type]: { ...pools[type], questions: kept } } });
  }
  const updated = message.type === 'section-next'
    ? GPC_RUNNER.next(section, questions, now, GPC_ENGINE)
    : GPC_RUNNER.skip(section, questions, now, GPC_ENGINE);
  if (updated === section) return { ok: true };
  if (updated.status === 'finished') {
    await chrome.storage.local.set({ section: updated });
    await openSection();
    return { ok: true };
  }
  await saveAndShow(updated);
  return { ok: true };
}

chrome.action.onClicked.addListener(() => openSection(true));
chrome.runtime.onInstalled.addListener(({ reason }) => {
  enqueue(readStorage); // migrates old storage before the Practice page reads it
  if (reason === 'install') openSection();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender?.id !== chrome.runtime.id) {
    sendResponse(fail('Unexpected sender.'));
    return false;
  }
  if (message === 'open-log') {
    openLog();
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === 'open-section') {
    openSection(true);
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === 'collect-pause') {
    setTimeout(() => sendResponse({ ok: true }), COLLECT_PAUSE_MS);
    return true;
  }
  if (!message || typeof message !== 'object' || !HANDLED_TYPES.has(message.type)) {
    sendResponse(fail('Unknown message.'));
    return false;
  }
  enqueue(() => handleMessage(message, sender))
    .then(sendResponse)
    .catch((err) => sendResponse(fail(err?.message || 'Something went wrong.')));
  return true;
});
