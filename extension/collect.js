// Adds questions from GMAT Club's list pages: the ones on the page you have open, or, when you press
// "Get my questions" on the Practice page, every official question you haven't tried.
(() => {
  const { listType, toQuestion, isOfficial, officialFilters, knownFilters } = GPC_TAGS;
  const MAX_PAGES = 200;
  const LISTS = [
    ['PS', 'problem-solving-ps-140'], ['CR', 'critical-reasoning-cr-139'], ['RC', 'reading-comprehension-rc-137'],
    ['DS', 'data-sufficiency-ds-141'], ['GT', 'graphs-and-tables-g-t-457'], ['TPA', 'two-part-analysis-tpa-455'],
    ['MSR', 'multi-source-reasoning-msr-456'],
  ];
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const number = (n) => n.toLocaleString('en-US');
  const plural = (n) => number(n) + (n === 1 ? ' question' : ' questions');
  const ask = async (message) => {
    try { return await chrome.runtime.sendMessage(message); } catch { return null; }
  };
  const UNREACHABLE = 'Could not reach the extension. Reload this page.';
  const openPractice = () => ask({ type: 'open-section' });
  const signedIn = (doc = document) => Boolean(doc.querySelector('a[href*="mode=logout"]'));

  function panel(...children) {
    document.querySelector('#gpc-collect')?.remove();
    const host = el('div', { id: 'gpc-collect' });
    host.attachShadow({ mode: 'open' }).append(el('style', { textContent: `
      :host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; }
      dialog { padding: 0; border: 0; border-radius: 10px; background: none; }
      dialog::backdrop { background: rgb(10 16 24 / .6); }
      section { width: 232px; box-sizing: border-box; padding: 14px; border-radius: 10px; background: #17212b; color: #f3f6f8;
        font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 6px 24px rgb(0 0 0 / .28); }
      dialog section { width: min(400px, calc(100vw - 32px)); padding: 24px; font-size: 16px; outline: none; }
      h2 { margin: 0 0 4px; font-size: 20px; }
      p { margin: 4px 0 10px; } .muted { color: #b4c0ca; font-size: 14px; }
      ul { list-style: none; margin: 12px 0; padding: 0; }
      li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid #33424f; }
      li.ready span:last-child { color: #7fd87f; font-weight: 600; }
      progress { width: 100%; height: 8px; accent-color: #7cc4ff; }
      button { font: inherit; width: 100%; border-radius: 6px; min-height: 36px; border: 0; cursor: pointer;
        background: #f3f6f8; color: #17212b; font-weight: 600; }
      dialog button { min-height: 44px; }
      button.quiet { min-height: 32px; margin-top: 4px; background: none; color: #b4c0ca; font-weight: 400; text-decoration: underline; }
      [hidden] { display: none; }
      :focus-visible { outline: 2px solid #7cc4ff; outline-offset: 2px; }` }),
    el('section', {}, ...children));
    document.body.append(host);
    return host;
  }

  // The same panel in the middle of the page, with the page behind it out of reach.
  function overlay(title, ...children) {
    title.id = 'title';
    const box = panel(title, ...children).shadowRoot.querySelector('section');
    const dialog = el('dialog');
    dialog.setAttribute('aria-labelledby', 'title');
    box.replaceWith(dialog);
    dialog.append(box);
    box.tabIndex = -1;
    box.autofocus = true; // so a stray press of Enter doesn't stop it
    dialog.showModal();
    return dialog;
  }

  const rowsOf = (doc) => [...doc.querySelectorAll('.topicsName')].filter((row) => row.querySelector('a.topic-link'));
  function questionsOf(rows, type, officialOnly) {
    const found = new Map();
    for (const row of rows) {
      const tags = [...row.querySelectorAll('.topic-tags a')].map((a) => a.textContent.trim());
      if (officialOnly && !tags.some(isOfficial)) continue;
      const href = row.querySelector('a.topic-link').getAttribute('href');
      const question = toQuestion(type, new URL(href, location.href).href, tags);
      if (question?.category) found.set(question.id, question);
    }
    return [...found.values()];
  }

  /* One list page: a button that adds what is on it */

  function offerThisPage() {
    if (document.querySelector('.first-post')) return;
    const type = listType(location.pathname, document.querySelector('h1')?.textContent) || listType('', document.title);
    const questions = type ? questionsOf(rowsOf(document), type) : [];
    if (!questions.length) return;
    const name = type === 'PS' ? 'Quant' : ['CR', 'RC'].includes(type) ? 'Verbal' : 'Data Insights';
    const status = el('p', { textContent: plural(questions.length) + ' on this page' });
    status.setAttribute('role', 'status');
    const add = el('button', { textContent: 'Add these questions' });
    add.onclick = async () => {
      add.disabled = true;
      const reply = await ask({ type: 'pool-add', questions });
      if (!reply?.ok) {
        status.textContent = reply?.error || UNREACHABLE;
        add.disabled = false;
        return;
      }
      status.textContent = 'Added ' + reply.added + ' new. ' + reply.total + ' ' + name
        + (reply.total === 1 ? ' question' : ' questions') + ' in your list.';
      add.remove();
    };
    panel(status, add, el('button', { className: 'quiet', textContent: 'Go to Practice', onclick: openPractice }));
  }

  /* Every official question not tried yet */

  let stopped = false;
  let firstRequest = true;

  async function getPage(url) {
    // The extension times the wait, because Chrome slows down timers in a tab you aren't looking at.
    if (!firstRequest && !(await ask({ type: 'collect-pause' }))?.ok) throw new Error(UNREACHABLE);
    firstRequest = false;
    if (stopped) throw new Error('');
    const response = await fetch(url, { credentials: 'same-origin' });
    // A refusal or a "Just a moment" check means stop, not try harder.
    if (response.status === 404) return new Document(); // past the end of a list
    if (!response.ok) throw new Error('GMAT Club asked for a break (error ' + response.status + '). Your questions so far are saved. Try again later.');
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    const desktop = GPC.desktopUrl(doc, url);
    return desktop ? getPage(desktop) : doc;
  }

  // What to tell us when a page can't be read, so one screenshot is enough to find out why.
  const details = (doc, type) => ' Details: ' + [chrome.runtime.getManifest().version, type, signedIn(doc) ? 'signed in' : 'signed out',
    doc.body?.className.trim().slice(0, 40) || 'no design', doc.title.slice(0, 40) || 'no title'].join(', ') + '.';

  // The list with GMAT Club's own filters set: official sources only, and "Not Attempted".
  async function firstPage(type, slug) {
    const list = new URL('/forum/' + slug + '/', location.origin);
    const filtersOf = (page) => officialFilters([...page.scripts].map((s) => s.textContent).join('\n'));
    let doc = location.pathname === list.pathname && signedIn() ? document : await getPage(list.href);
    let { sources, unseen } = filtersOf(doc);
    if (doc === document && !(sources.length && unseen)) {
      doc = await getPage(list.href);
      ({ sources, unseen } = filtersOf(doc));
    }
    // Some people get a page without the filter data, or without "Not Attempted", so use the numbers we know.
    const guessed = !(sources.length && unseen);
    if (!sources.length) sources = knownFilters[type].split(' ');
    if (!unseen && signedIn(doc)) unseen = knownFilters.unseen; // signed out, GMAT Club can't tell what you tried
    sources.forEach((id) => list.searchParams.append('selected_tags[]', id));
    if (unseen) list.searchParams.append('selected_timers[]', unseen);
    return { url: list.href, read: 0, guessed };
  }

  function nextUrl(doc) {
    const href = doc.querySelector('a.pagination-arrow.arrow-right')?.getAttribute('href');
    const url = href && new URL(href, location.href);
    return url && url.origin === location.origin ? url.href : null;
  }

  // The lists take turns, so all three sections have enough questions within the first couple of minutes.
  async function readLists(places, onPage) {
    const turns = LISTS.filter(([type]) => !places[type] || places[type].url);
    const resumed = new Set(Object.keys(places));
    while (turns.length) {
      const [type, slug] = turns.shift();
      const first = () => firstPage(type, slug);
      let place = places[type] || await first();
      let doc = await getPage(place.url);
      let rows = rowsOf(doc);
      // Questions you answer leave the "Not Attempted" list, so a place saved last time can be past its end now.
      if (!rows.length && place.read && resumed.has(type)) {
        place = await first();
        doc = await getPage(place.url);
        rows = rowsOf(doc);
      }
      resumed.delete(type);
      // Every other page after the first came from a link, so an empty one means something went wrong, not the end.
      if (!rows.length && place.read) throw new Error('GMAT Club sent a page I can’t read. Your questions so far are saved. Try again later.' + details(doc, type));
      if (!rows.length && place.guessed) throw new Error('GMAT Club didn’t show its question list. Open GMAT Club, check that you are signed in, then try again. Still stuck? Look for a new version of AlgoSim.' + details(doc, type));
      const read = place.read + 1;
      const url = nextUrl(doc);
      const last = Math.max(read, ...[...doc.querySelectorAll('.numbers')].map((n) => Number(n.textContent) || 0));
      places[type] = { url: rows.length && url !== place.url && read < MAX_PAGES ? url : null, read, last };
      const reply = await ask({ type: 'collect-page', questions: questionsOf(rows, type, true), places });
      if (!reply?.ok) throw new Error(reply?.error || UNREACHABLE);
      onPage(reply);
      if (places[type].url) turns.push([type, slug]);
    }
  }

  async function collect(places) {
    const title = el('h2', { textContent: 'Getting your questions' });
    const status = el('p', { textContent: 'Looking for official questions you haven’t tried.' });
    status.setAttribute('role', 'status');
    const bar = el('progress', { ariaLabel: 'Pages read' });
    const sections = el('ul');
    const go = el('button', { textContent: 'Start practising', hidden: true, onclick: openPractice });
    const hint = el('p', { className: 'muted', textContent: 'You can start in about a minute. Keep this tab open.' });
    const stop = el('button', { className: 'quiet', textContent: 'Stop' });
    stop.onclick = () => {
      stopped = true;
      stop.disabled = true;
    };
    const dialog = overlay(title, status, bar, sections, go, hint, stop);
    dialog.oncancel = (event) => {
      if (!stop.isConnected) return; // finished, so Escape closes it
      event.preventDefault();
      stop.click();
    };
    // Chrome can close it on Escape anyway, so bring it back until it has said how it ended.
    dialog.onclose = () => { if (stop.isConnected) dialog.showModal(); };

    let total = 0;
    let ready = 0;
    const onPage = (reply) => {
      total = reply.sections.reduce((sum, s) => sum + s.count, 0);
      ready = reply.sections.filter((s) => s.ready).length;
      status.textContent = plural(total) + ' in your list so far.';
      sections.replaceChildren(...reply.sections.map((s) => el('li', { className: s.ready ? 'ready' : '' },
        el('span', { textContent: s.name }), el('span', { textContent: s.ready ? '✓ Ready' : 'Not ready yet' }))));
      go.hidden = !ready;
      if (ready) hint.textContent = 'You can start now. This tab keeps adding more while it stays open.';
      const known = Object.values(places);
      if (known.length === LISTS.length) {
        bar.max = known.reduce((sum, p) => sum + p.last, 0);
        bar.value = known.reduce((sum, p) => sum + p.read, 0);
      }
    };
    let problem = null;
    try {
      await readLists(places, onPage);
    } catch (error) {
      problem = error.message;
    }
    await ask({ type: 'collect-end' });
    title.textContent = problem === null ? 'All done' : 'Stopped';
    status.textContent = problem || (total ? plural(total) + ' in your list.'
      : problem === null ? 'No new questions were found.' : 'Anything already saved is still in your list.');
    hint.textContent = ready ? 'You can close this tab.' : problem ? '' : 'Go back to Practice and press the button again to carry on.';
    go.hidden = false;
    go.textContent = ready ? 'Start practising' : 'Go to Practice';
    bar.remove();
    stop.remove();
  }

  function askToSignIn(places) {
    const login = '/forum/ucp.php';
    panel(el('p', { textContent: 'Sign in to GMAT Club first. Your questions are then collected by themselves.' }),
      ...(location.pathname === login ? [] : [el('button', { textContent: 'Sign in', onclick: () => { location.href = login + '?mode=login'; } })]),
      el('button', { className: 'quiet', textContent: 'I’m already signed in', onclick: () => collect(places) }));
  }

  async function setUp() {
    const saved = await chrome.storage.local.get('collect');
    // Only the tab that "Get my questions" opened collects, also after signing in there.
    const job = saved.collect?.running && !document.querySelector('.first-post') ? await ask({ type: 'collect-mine' }) : null;
    if (!job?.ok) offerThisPage();
    else if (signedIn()) collect(job.places);
    else askToSignIn(job.places);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setUp);
  else setUp();
})();
