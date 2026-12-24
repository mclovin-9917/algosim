(() => {
  const { TARGETS, REASONS, questionType, topicId, formatClock, splitTags } = GPC;
  const { text } = GPC_SITE;
  const html = document.documentElement;
  let site = null;   // the page layout in use, from site.js
  let phase = 'off'; // off -> ready -> answered -> revealed, or unknown when the layout isn't recognised
  let type = null;
  let ui = null;
  let section = null; // set only while this page is the current question of a timed section
  let attempts = [];  // one per answered part, in the order they were answered
  let seconds = {};   // last clock reading per part
  let advance = 'waiting'; // waiting -> loading, or failed, which brings up a button to retry
  let autoStarted = false;
  let lastStartAt = 0;
  let startTries = 0;
  let looked = 0; // ms this question was on screen, in case GMAT Club's timer was never started
  let lastTick = Date.now();
  let small = false; // the panel shrinks to its clock while solving, if the user asks

  // The title is parsed before the body, so hiding starts before anything is painted.
  const titleWatcher = new MutationObserver(checkTitle);
  titleWatcher.observe(document, { childList: true, subtree: true, characterData: true });
  checkTitle();
  document.addEventListener('DOMContentLoaded', setUp);

  function checkTitle() {
    const match = questionType(document.title);
    if (match) html.classList.add('gpc-hide');
    if (match || document.body) titleWatcher.disconnect();
  }

  async function setUp() {
    type = questionType(document.title);
    const readable = Boolean(type && document.querySelector('.first-post'));
    const desktop = topicId(location.pathname) && GPC.desktopUrl(document, location.href);
    html.classList.toggle('gpc-hide', readable || Boolean(type && desktop));
    if (!readable && !topicId(location.pathname)) return;
    const stored = await chrome.storage.local.get(['enabled', 'section', 'small']);
    section = ownSection(stored.section);
    if (desktop && (section || (type && stored.enabled !== false))) {
      location.replace(desktop);
      return;
    }
    html.classList.toggle('gpc-hide', readable);
    // A section still needs its panel on a page that was moved or retired, or there is no way past it.
    if (!readable && !section) return;
    small = Boolean(stored.small);
    if (stored.enabled === false && !section && !answeredIn(stored.section)) {
      html.classList.remove('gpc-hide');
      return;
    }
    // The same question can be open in another tab; only the section's own tab may answer it.
    const mine = section ? await isMine() : !answeredIn(stored.section);
    site = readable ? GPC_SITE.find() : null;
    // Links from the error log and the results end in #review, to go straight to the explanations.
    const reviewing = site && !section && location.hash === '#review';
    phase = !mine ? 'elsewhere' : !site ? 'unknown' : reviewing ? 'revealed' : section?.currentAnswered ? 'answered' : 'ready';
    if (reviewing) html.classList.remove('gpc-hide');
    buildPanel();
    chrome.storage.onChanged.addListener((changes) => {
      if (!changes.section) return;
      const updated = ownSection(changes.section.newValue);
      // Start afresh when a section takes this question in another tab, or lets go of it.
      if (phase === 'elsewhere' ? !updated && !answeredIn(changes.section.newValue) : !section && updated && !attempts.length) {
        location.reload();
        return;
      }
      if (!section || phase === 'elsewhere') return;
      section = updated;
      // The next question is about to load here, and nothing may show the result before it does.
      if (!section && inTime(changes.section.newValue)) phase = 'leaving';
      render();
    });
    if (phase === 'elsewhere' || phase === 'revealed') return;
    setInterval(tickSection, 250);
    if (!site) return;
    new MutationObserver(checkAnswer).observe(document.querySelector('.first-post'),
      { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    setInterval(tick, 250);
  }

  // A section left behind past its time no longer holds its question back.
  const inTime = (s) => s?.status === 'active' && Date.now() < s.startedAt + (s.limitSeconds + 5) * 1000;
  const ownSection = (s) => (inTime(s) && s.current?.id === topicId(location.pathname) ? s : null);
  // Its results wait for the end of the section too.
  const answeredIn = (s) => inTime(s) && s.current?.id !== topicId(location.pathname) && s.answers.some((a) => a.id === topicId(location.pathname));
  const sectionSecondsLeft = () => Math.ceil(section.startedAt / 1000 + section.limitSeconds - Date.now() / 1000);

  // Practice asks which question this tab is showing before it sends you back to it.
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message === 'which-topic') reply(topicId(location.pathname));
  });

  // The Back button can bring back a page that had already handed over to the next question.
  addEventListener('pageshow', (event) => { if (event.persisted && (section || phase === 'leaving')) location.reload(); });

  async function isMine() {
    try { return Boolean((await chrome.runtime.sendMessage({ type: 'section-mine' }))?.ok); } catch { return false; }
  }

  async function send(message) {
    let reply;
    try { reply = await chrome.runtime.sendMessage(message); } catch { /* reported below */ }
    if (!reply?.ok) {
      ui.status.textContent = reply?.error || 'Could not reach the extension. Reload this page.';
      if (small) resize();
    }
    return Boolean(reply?.ok);
  }

  const sendAnswer = (attempt) => send({ type: 'section-answer', topicId: section.current.id, part: attempt.part,
    parts: site.parts().length, chosen: attempt.chosen, answer: attempt.answer, correct: attempt.correct, seconds: attempt.seconds });

  async function nextQuestion() {
    advance = 'loading';
    let sent = section.currentAnswered;
    if (!sent && attempts.length && attempts.every((a) => a.answer)) {
      sent = true;
      for (const attempt of attempts) sent = await sendAnswer(attempt) && sent;
    }
    if (sent && await send({ type: 'section-next' })) return;
    advance = 'failed';
    render();
  }

  // Moves on by itself: to the next part of a set, or in a section to the next question.
  function moveOn() {
    // A section counts only the first questions of a long set, so don't let it wander past them.
    if (section && phase === 'ready' && !assignedParts().includes(site.activePart())) {
      site.showPart(nextPart());
      return;
    }
    const attempt = latest();
    // Give GMAT Club's statistics a moment to load so they are saved with the attempt.
    const settled = !attempt || (attempt.answer && (attempt.stats.correctPct !== null || Date.now() - Date.parse(attempt.answeredAt) > 1500));
    if (!settled) return;
    if (section?.currentAnswered) {
      if (advance === 'waiting') nextQuestion();
      return;
    }
    const part = phase === 'ready' && partsDone().size ? nextPart() : null;
    if (part && advance === 'waiting') {
      if (site.activePart() === part) advance = 'arrived';
      else site.showPart(part);
    }
  }

  function tickSection() {
    if (!section) return;
    const left = sectionSecondsLeft();
    ui.clock.textContent = formatClock(Math.max(0, left));
    ui.clock.classList.toggle('over', left < 300);
    // GMAT Club's timer ignores clicks while it is still loading, so try again until it runs.
    if (phase === 'ready' && !autoStarted) {
      if (site.running() || startTries >= 5) autoStarted = true;
      else if (Date.now() - lastStartAt > 1000) {
        lastStartAt = Date.now();
        startTries += 1;
        start();
      }
    }
    // An answer submitted at the last second still counts for 5 seconds.
    if (left < -5) {
      section = null;
      send({ type: 'section-end', reason: 'time' });
      render();
    }
  }

  const latest = () => attempts.at(-1);
  const partsNeeded = () => (section ? Math.min(section.maxParts || 1, site.parts().length) : site.parts().length);
  // After a reload the section still knows which parts were answered.
  const sectionParts = () => (section ? section.answers.filter((a) => a.id === section.current.id).map((a) => a.part) : []);
  const partsDone = () => new Set([...sectionParts(), ...attempts.map((a) => a.part)]);
  const assignedParts = () => site.parts().slice(0, partsNeeded());
  const nextPart = () => assignedParts().find((part) => !partsDone().has(part));

  function checkAnswer() {
    if (phase !== 'ready') return;
    const done = partsDone();
    for (const { part, chosen } of site.submitted()) {
      if (!done.has(part) && assignedParts().includes(part)) recordAttempt(part, chosen);
    }
  }

  function recordAttempt(part, chosen) {
    const canonical = document.querySelector('link[rel="canonical"]')?.href || '';
    const total = site.parts().length;
    const attempt = {
      key: 'attempt:' + Date.now() + ':' + crypto.randomUUID().slice(0, 8),
      answeredAt: new Date().toISOString(),
      type,
      url: canonical.startsWith('https://gmatclub.com/') ? canonical : location.href.split('#')[0],
      title: text('h1') || document.title.trim(),
      ...splitTags([...document.querySelectorAll('#taglist a')].map((a) => a.textContent)),
      ...(total > 1 && { part, parts: total }),
      seconds: seconds[part] || Math.round(looked / 1000),
      chosen,
      answer: null,
      correct: null,
      reason: '',
      note: '',
      stats: { difficultyPct: null, correctPct: null, sessions: null },
      ...(section && { section: section.id }),
    };
    attempts.push(Object.defineProperty(attempt, 'part', { value: part, enumerable: total > 1 }));
    looked = 0;
    if (!nextPart()) phase = 'answered';
    advance = 'waiting';
    resolveAnswer(attempt);
    render();
  }

  // The official answer can arrive after the submission, so nothing is logged until it does.
  function resolveAnswer(attempt) {
    const answer = site.answer(attempt.part);
    if (!answer) return;
    attempt.answer = answer;
    attempt.correct = attempt.chosen === answer;
    save(attempt);
    if (section) sendAnswer(attempt);
  }

  async function save(attempt) {
    try {
      await chrome.storage.local.set({ [attempt.key]: attempt });
      ui.status.textContent = 'Saved to your error log.';
    } catch {
      ui.status.textContent = 'Not saved. Reload this page and try again.';
    }
  }

  // Changes only what was edited: the error log may have edited or deleted the same attempt meanwhile.
  async function patch(attempt, changes) {
    Object.assign(attempt, changes);
    const { [attempt.key]: stored } = await chrome.storage.local.get(attempt.key);
    if (stored) await save({ ...stored, ...changes });
  }

  function start() {
    site.toggleTimer();
    const top = site.anchor().getBoundingClientRect().top;
    // GMAT Club's banners push the question off screen; 110px clears its fixed header.
    if (top < 110 || top > innerHeight / 2) scrollBy({ top: top - 110 });
  }

  function reveal() {
    phase = 'revealed';
    html.classList.remove('gpc-hide', 'gpc-answered');
    render();
  }

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function resize() {
    small = !small;
    chrome.storage.local.set({ small });
    render();
  }

  function buildPanel() {
    const host = el('div', { id: 'gpc-panel' });
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.append(el('style', { textContent: `
      :host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; }
      section { width: 232px; box-sizing: border-box; padding: 14px; border-radius: 10px; background: #17212b; color: #f3f6f8;
        font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 6px 24px rgb(0 0 0 / .28); }
      .clock { font-size: 32px; line-height: 1.1; font-weight: 600; font-variant-numeric: tabular-nums; }
      .clock.over { color: #ffb84d; }
      header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      header button.quiet { width: auto; min-height: 28px; margin: 0; padding: 0 4px; font-size: 13px; }
      a { display: block; margin-top: 10px; color: inherit; text-align: center; }
      section.small { width: auto; padding: 8px 12px; } .small .clock { font-size: 20px; } .small > :not(header) { display: none; }
      p { margin: 4px 0 10px; } .muted { color: #b4c0ca; font-size: 13px; }
      button, select, textarea { font: inherit; width: 100%; box-sizing: border-box; border-radius: 6px; }
      button { min-height: 36px; border: 0; cursor: pointer; background: #f3f6f8; color: #17212b; font-weight: 600; }
      button.quiet { min-height: 32px; margin-top: 4px; background: none; color: #b4c0ca; font-weight: 400; text-decoration: underline; }
      select, textarea { margin: 2px 0 8px; padding: 7px; border: 1px solid #8a9aa7; background: #22303c; color: inherit; }
      :focus-visible { outline: 2px solid #7cc4ff; outline-offset: 2px; }` }));
    ui = {
      clock: el('div', { className: 'clock', textContent: '00:00' }),
      fold: el('button', { className: 'quiet', onclick: resize }),
      body: el('div'),
      status: el('p', { className: 'muted' }),
    };
    ui.status.setAttribute('role', 'status');
    ui.panel = el('section', {}, el('header', {}, ui.clock, ui.fold), ui.body, ui.status);
    ui.panel.setAttribute('aria-label', 'Practice panel');
    shadow.append(ui.panel);
    document.body.append(host);
    render();
  }

  function tick() {
    if (phase === 'ready') {
      const now = Date.now();
      if (!document.hidden) looked += Math.min(1000, now - lastTick); // a sleeping computer doesn't count
      lastTick = now;
      checkAnswer();
      if (phase === 'ready') {
        const part = site.activePart();
        if (!partsDone().has(part)) seconds[part] = site.seconds();
        if (!section) {
          const spent = seconds[part] || 0;
          ui.clock.textContent = formatClock(spent);
          ui.clock.classList.toggle('over', spent > TARGETS[type]);
          ui.toggle.textContent = site.running() ? 'Pause' : spent ? 'Resume' : 'Start';
        }
      }
    }
    const waiting = attempts.filter((a) => !a.answer);
    waiting.forEach(resolveAnswer);
    if (waiting.some((a) => a.answer)) render();
    const attempt = latest();
    if (attempt?.answer && attempt.stats.correctPct === null && site.activePart() === attempt.part) {
      const stats = site.stats(); // the statistics load a moment after the answer
      if (stats.correctPct !== null) {
        patch(attempt, { stats });
      }
    }
    if (phase === 'ready' || phase === 'answered') moveOn();
  }

  const hasAnswer = () => Boolean(site.answer(site.parts()[0]));
  const signInButton = () => el('button', { textContent: 'Sign in', onclick: () => {
    open('/forum/ucp.php?mode=login', '_blank');
    // The question only gets its answer when it loads again after signing in.
    addEventListener('focus', () => location.reload(), { once: true });
  } });

  function renderSection() {
    const set = site && partsNeeded() > 1;
    const done = section.answers.length;
    const number = Math.min(done + (section.currentAnswered ? 0 : 1), section.total);
    const nodes = [el('p', { textContent: section.name + ', question ' + number + ' of ' + section.total })];
    if (section.currentAnswered && advance !== 'failed') {
      nodes.push(el('p', { className: 'muted', textContent: 'Answer saved. Loading the next question.' }));
    } else if (section.currentAnswered || (phase === 'answered' && attempts.length && attempts.every((a) => a.answer))) {
      nodes.push(el('button', { textContent: 'Next question', onclick: nextQuestion }));
    } else if (attempts.some((a) => !a.answer)) {
      nodes.push(el('p', { className: 'muted', textContent: 'Waiting for GMAT Club’s answer.' }));
    } else if (phase === 'unknown') {
      nodes.push(el('p', { className: 'muted', textContent: 'This page can’t be read. Reload it first. If that doesn’t help, replace it.' }),
        el('button', { textContent: 'Reload this page', onclick: () => location.reload() }));
    } else {
      nodes.push(el('p', { className: 'muted', textContent: set
        ? 'Part ' + (partsDone().size + 1) + ' of ' + partsNeeded() + ' on this page. ' + site.how : site.how }));
    }
    if (phase === 'ready' && !hasAnswer()) {
      nodes.push(el('p', { textContent: 'GMAT Club isn’t giving an answer for this question. Sign in if you’re signed out. If you’re already signed in, replace it.' }), signInButton());
    }
    if (!section.currentAnswered) {
      nodes.push(el('button', { className: 'quiet', textContent: sectionParts().length ? 'Skip the rest of this set' : 'Replace a broken question',
        onclick: () => send({ type: 'section-skip', topicId: section.current.id, 
          broken: phase === 'unknown' && /topic (does not|doesn[’']t) exist/i.test(document.body.textContent) }) }));
    }
    ui.body.replaceChildren(...nodes);
  }

  function render() {
    // Only while solving: every later step has something to read or press.
    const folds = phase === 'ready' && hasAnswer();
    ui.fold.hidden = !folds;
    ui.fold.textContent = small ? 'Open' : 'Shrink';
    ui.fold.setAttribute('aria-expanded', String(!small));
    ui.panel.classList.toggle('small', small && folds);
    if (phase === 'elsewhere') {
      ui.clock.remove();
      ui.body.replaceChildren(el('p', { textContent: 'This question belongs to your timed section. Its result comes at the end.' }),
        el('button', { textContent: 'Go to my section', onclick: () => send({ type: 'section-resume' }) }));
      return;
    }
    if (phase === 'leaving') {
      ui.body.replaceChildren(el('p', { className: 'muted', textContent: 'Loading the next question.' }));
      return;
    }
    if (section) {
      renderSection();
      return;
    }
    if (phase === 'unknown') {
      ui.clock.remove();
      ui.body.replaceChildren(
        el('p', { textContent: 'This page doesn’t look like a question I can read, so replies stay hidden and nothing is logged.' }),
        el('button', { textContent: 'Show the full page', onclick: reveal }),
        el('a', { textContent: 'Look for a new version', href: 'https://mclovin-9917.github.io/algosim/#update', target: '_blank', rel: 'noreferrer' }),
      );
      return;
    }
    const attempt = latest();
    if (phase === 'ready') {
      const total = site.parts().length;
      ui.toggle = el('button', { textContent: 'Start', onclick: start });
      ui.body.replaceChildren(
        el('p', { className: 'muted', textContent: 'Target ' + formatClock(TARGETS[type]) + (total > 1 ? ' each. ' : '. ') + site.how
          + (total > 1 ? ' ' + attempts.length + ' of ' + total + ' answered.' : '') }),
        ui.toggle,
        el('button', { className: 'quiet', textContent: attempts.length ? 'Show results now' : 'Show answers without solving', onclick: reveal }),
      );
      if (!hasAnswer()) {
        ui.status.textContent = 'GMAT Club isn’t giving an answer for this question. If you’re signed out, sign in so your answer can be saved.';
        ui.body.append(signInButton());
      }
      return;
    }
    if (phase === 'answered') {
      if (attempt) ui.clock.textContent = formatClock(attempt.seconds);
      const summary = !attempt ? 'You already answered this question.'
        : attempts.length > 1 ? 'All ' + attempts.length + ' questions answered.' : 'You chose ' + attempt.chosen + '.';
      ui.body.replaceChildren(
        el('p', { textContent: summary + (attempt && !attempt.answer ? ' Waiting for GMAT Club’s answer before logging it.' : '') }),
        el('button', { textContent: 'Show result', onclick: reveal }),
      );
      return;
    }
    if (!attempt) {
      ui.clock.remove();
      ui.status.textContent = '';
      const again = () => {
        history.replaceState(null, '', location.pathname + location.search);
        location.reload();
      };
      ui.body.replaceChildren(el('p', { textContent: 'Answers and explanations are showing. Scroll down to read them.' }),
        el('button', { textContent: 'Hide them and try it', onclick: again }), logButton('quiet'));
      return;
    }
    if (!attempt.answer) {
      ui.body.replaceChildren(el('p', { textContent: 'You chose ' + attempt.chosen + '. GMAT Club hasn’t given an official answer, so this isn’t logged yet.' }));
      return;
    }
    const outcome = (a) => (a.correct ? a.chosen + ' is correct.' : 'You chose ' + a.chosen + '. The answer is ' + a.answer + '.');
    if (attempts.length > 1 || site.parts().length > 1) {
      ui.body.replaceChildren(
        ...attempts.map((a) => el('p', { textContent: a.part + ': ' + outcome(a) })),
        el('p', { className: 'muted', textContent: 'Add reasons and notes in the error log.' }), logButton());
      return;
    }
    const nodes = [el('p', { textContent: outcome(attempt) })];
    if (!attempt.correct) {
      const reason = el('select', { onchange: () => patch(attempt, { reason: reason.value }) },
        el('option', { value: '', textContent: 'Choose a reason' }), ...REASONS[type].map((r) => el('option', { value: r, textContent: r })));
      nodes.push(el('label', {}, 'What went wrong?', reason));
    }
    const note = el('textarea', { rows: 2, maxLength: 1000, onchange: () => patch(attempt, { note: note.value.trim() }) });
    nodes.push(el('label', {}, 'Note', note), logButton());
    ui.body.replaceChildren(...nodes);
  }

  const logButton = (className = '') => el('button', { className, textContent: 'Open error log', onclick: () => chrome.runtime.sendMessage('open-log') });
})();
