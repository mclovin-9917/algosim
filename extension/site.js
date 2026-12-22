// Everything that depends on GMAT Club's markup lives here. When their page changes, fix this file and hide.css.
(function (root) {
  const { parseClock, answerLetter } = GPC;
  const text = (selector) => document.querySelector(selector)?.textContent.trim() || '';
  const number = (pattern, value) => {
    const match = pattern.exec(value);
    return match ? Number(match[1].replace(/,/g, '')) : null;
  };

  // Parts answered by hand on this visit, so a past attempt reopened for review isn't logged again.
  const picked = new Set();
  document.addEventListener('change', (event) => {
    const fieldset = event.target.closest?.('.first-post .gc-q-item fieldset[data-question]');
    if (fieldset) picked.add(Number(fieldset.dataset.question));
  }, true);

  // The question widget GMAT Club launched in late 2026. A page holds one or more numbered questions (parts),
  // and each part has one or more answers (slots): options, a table of picks or dropdowns.
  const fieldsets = () => [...document.querySelectorAll('.first-post .gc-q-item fieldset[data-question]')];
  const partOf = (fieldset) => Number(fieldset.dataset.question);
  const inSlotOrder = (slots) => Object.keys(slots).sort().map((slot) => [].concat(slots[slot]).join('+')).join(', ');
  const pickedSlots = (fieldset) => {
    const slots = {};
    for (const control of fieldset.querySelectorAll('input:checked, select')) {
      const slot = /\[([^\]]+)\]/.exec(control.name)?.[1];
      if (!slot || !control.value) continue;
      if (control.type === 'checkbox') (slots[slot] ||= []).push(control.value);
      else slots[slot] = control.value;
    }
    return slots;
  };
  const widget = {
    matches: () => fieldsets().length > 0,
    anchor: () => document.querySelector('.first-post .gc-q-item'),
    how: 'Pick your answer, then press Submit.',
    parts: () => fieldsets().map(partOf),
    activePart: () => {
      const all = fieldsets();
      return partOf(all.find((f) => f.classList.contains('gc-q-active')) || all[0]);
    },
    showPart(part) {
      const all = this.parts();
      const step = all.indexOf(part) - all.indexOf(this.activePart());
      if (!step) return;
      const label = step > 0 ? 'Next question' : 'Previous question';
      document.querySelector('.first-post .gc-qw-partnav button[aria-label="' + label + '"]')?.click();
    },
    seconds() {
      const ownClock = text('.first-post .gc-qw-partnav-top .tabular-nums');
      return parseClock(ownClock) ?? parseClock(text('.first-post .gc-qw-clock')) ?? 0;
    },
    running: () => Boolean(document.querySelector('.first-post .gc-qw-timer .fa-pause')),
    toggleTimer: () => document.querySelector('.first-post .gc-qw-timer')?.click(),
    // A submitted part is locked. "Show Answer" also locks it, but nobody picked anything then.
    submitted: () => fieldsets()
      .filter((f) => f.classList.contains('gc-q-locked') && picked.has(partOf(f)))
      .map((f) => ({ part: partOf(f), chosen: inSlotOrder(pickedSlots(f)) }))
      .filter((s) => s.chosen),
    answer(part) {
      try {
        const official = JSON.parse(this.anchor().dataset.official || '{}')[part];
        if (official && Object.values(official).every((value) => value?.length)) return inSlotOrder(official);
      } catch { /* treated as no answer yet */ }
      return null;
    },
    stats() {
      // While loading, the panel holds a "00% correct" placeholder marked aria-busy.
      const panel = document.querySelector('.first-post .gc-qw-history-panel [aria-busy="true"]')
        ? '' : text('.first-post .gc-qw-history-panel');
      return {
        difficultyPct: number(/harder than\s*(\d+)%/i, panel),
        correctPct: number(/(\d+)% correct/i, panel),
        sessions: number(/([\d,]+)\s*sessions?/i, panel),
      };
    },
  };

  // The timer it replaced, in case some topics still use it.
  let clickedLetter = null;
  const oldTimer = {
    matches: () => Boolean(document.querySelector('.first-post #timer_abcde')),
    anchor: () => document.querySelector('.first-post .item.timer'),
    how: 'Answer with GMAT Club’s A–E buttons.',
    seconds: () => parseClock(text('#timer_display')) ?? 0,
    running: () => Boolean(document.querySelector('#timer_play.playing')),
    toggleTimer: () => document.querySelector('#timer_play .play')?.click(),
    parts: () => [1],
    activePart: () => 1,
    showPart: () => {},
    submitted: () => (clickedLetter ? [{ part: 1, chosen: clickedLetter }] : []),
    answer: () => answerLetter(text('.correctAnswerBlock .correctAnswer .answerType')) || answerLetter(text('.showAnswerMessage')),
    stats: () => ({
      difficultyPct: number(/(\d+)\s*%/, text('#timer_difficulty')),
      correctPct: number(/(\d+)\s*%/, text('.timerResultLeft .question b')),
      sessions: number(/based on\s+([\d,]+)/i, text('.timerResultLeft .question')),
    }),
  };
  document.addEventListener('click', (event) => {
    const option = event.target.closest?.('#timer_abcde [id^="timer_answer_"]');
    if (!option || !oldTimer.answer()) return; // logged out: GMAT Club shows its login prompt
    clickedLetter = answerLetter(option.id.slice('timer_answer_'.length));
    document.documentElement.classList.add('gpc-answered');
  }, true);

  root.GPC_SITE = { find: () => [widget, oldTimer].find((layout) => layout.matches()) || null, text };
})(globalThis);
