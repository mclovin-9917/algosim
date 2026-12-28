// Adds questions from GMAT Club's list pages: the ones on the page you have open, or, when you press
// "Get my questions" on the Practice page, every official question you haven't tried.
(() => {
  const { listType, toQuestion, isOfficial, officialFilters, knownFilters } = GPC_TAGS;
  const MAX_PAGES = 200;
  const LISTS = [
    ['PS', 'problem-solving-ps-140', 'Problem Solving'], ['CR', 'critical-reasoning-cr-139', 'Critical Reasoning'],
    ['RC', 'reading-comprehension-rc-137', 'Reading Comprehension'], ['DS', 'data-sufficiency-ds-141', 'Data Sufficiency'],
    ['GT', 'graphs-and-tables-g-t-457', 'Graphs and Tables'], ['TPA', 'two-part-analysis-tpa-455', 'Two-Part Analysis'],
    ['MSR', 'multi-source-reasoning-msr-456', 'Multi-Source Reasoning'],
  ];
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const number = (n) => n.toLocaleString('en-US');
  const plural = (n) => number(n) + (n === 1 ? ' question' : ' questions');
  // Chrome can drop a message while the extension is waking up. Sending the same one again does no harm.
  const ask = async (message) => {
    for (let left = 2; left; left -= 1) {
      try { return await chrome.runtime.sendMessage(message); } catch { /* tried once more, then reported */ }
    }
    return null;
  };
  const UNREACHABLE = 'Could not reach the extension. Reload this page.';
  const openPractice = () => ask({ type: 'open-section' });
  const LOGIN = '/forum/ucp.php';
  const signedIn = (doc = document) => Boolean(doc.querySelector('[href*="logout" i], [action*="logout" i], [onclick*="logout" i]'));
  // The "are you a person" page that can come instead of a list.
  // Its title is translated into the browser's language, so the page's own markers decide.
  const isCheck = (doc) => /^(just a moment|attention required)/i.test(doc.title.trim())
    || Boolean(doc.querySelector('#challenge-form, #challenge-running, [src*="/cdn-cgi/challenge-platform/"]'))
    || [...doc.scripts].some((script) => script.textContent.includes('_cf_chl_opt'));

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

  const linkOf = (a) => GPC.topicLink(new URL(a.getAttribute('href'), location.origin).href);
  const TOPIC = 'a.topic-link';

  // The questions on a list page. If GMAT Club names things differently, each row is the biggest piece of the page
  // around a question's link that holds no other question.
  function rowsOf(doc) {
    const rows = [...doc.querySelectorAll('.topicsName')].filter((row) => row.querySelector(TOPIC))
      .map((row) => ({ link: row.querySelector(TOPIC), tags: tagsOf(row, '.topic-tags a') }));
    if (rows.some((row) => GPC_TAGS.bandFromTags(row.tags))) return rows;
    const links = [...doc.querySelectorAll('a[href*="/forum/"]')].filter(linkOf);
    const ids = new Map(links.map((a) => [a, linkOf(a).id]));
    const found = new Map();
    for (const link of links) {
      const id = ids.get(link);
      if (found.has(id)) continue;
      const alone = (node) => [...node.querySelectorAll('a[href*="/forum/"]')].every((a) => !ids.has(a) || ids.get(a) === id);
      let row = link;
      while (row.parentElement && row.parentElement !== doc.body && alone(row.parentElement)) row = row.parentElement;
      const tags = tagsOf(row, 'a, span, li').filter((tag) => tag !== link.textContent.trim());
      if (GPC_TAGS.bandFromTags(tags)) found.set(id, { link, tags });
    }
    return [...found.values()];
  }
  const tagsOf = (row, selector) => [...row.querySelectorAll(selector)].filter((node) => !node.children.length || selector.startsWith('.'))
    .map((node) => node.textContent.trim()).filter(Boolean);

  function questionsOf(rows, type, officialOnly) {
    const found = new Map();
    for (const { link, tags } of rows) {
      if (officialOnly && !tags.some(isOfficial)) continue;
      const question = toQuestion(type, linkOf(link)?.url, tags);
      if (question?.category) found.set(question.id, question);
    }
    return [...found.values()];
  }

  /* One list page: a button that adds what is on it */

  function offerThisPage() {
    if (document.querySelector('.first-post') || GPC.topicId(location.pathname)) return;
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
  let worked = false;  // a list was read in the background on this visit
  let visible = false; // the lists open in this tab one after the other, for when the background copies are no use
  const VISIBLE = new Error('Read the lists in this tab instead');
  const problem = (text, again = true) => Object.assign(new Error(text), { again });

  // The extension times the wait, because Chrome slows down timers in a tab you aren't looking at.
  async function pause() {
    if (!(await ask({ type: 'collect-pause' }))?.ok) throw problem(UNREACHABLE);
    if (stopped) throw problem('', false);
  }

  // A page read in the background: { doc, href, gone }.
  async function load(url) {
    let response = null;
    let text = '';
    for (let left = 3; left; left -= 1) {
      if (!firstRequest) await pause();
      firstRequest = false;
      try {
        response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(60000) });
        text = await response.text();
        // Only a hiccup is worth asking again. A refusal means stop, not try harder.
        if (![500, 502, 504].includes(response.status) && response.status < 520) break;
      } catch {
        response = null;
      }
    }
    if (!response) {
      if (worked || !navigator.onLine) throw problem('GMAT Club didn’t answer. Check your internet connection, then try again. Your questions so far are saved.');
      throw VISIBLE; // something on this computer may be blocking background requests
    }
    if (response.status === 404) return { doc: new Document(), href: url, gone: true }; // past the end of a list
    const doc = new DOMParser().parseFromString(text, 'text/html');
    // A check can't be done in the background. In the tab, the person can do it, and AlgoSim carries on after.
    if (isCheck(doc) || response.headers.get('cf-mitigated') === 'challenge') throw VISIBLE;
    if (!response.ok) throw problem('GMAT Club asked for a break (error ' + response.status + '). Your questions so far are saved. Try again later.', false);
    const desktop = GPC.desktopUrl(doc, url);
    if (desktop) return load(desktop);
    if (signedIn() && !signedIn(doc)) throw VISIBLE; // the copy isn't the page this person sees
    return { doc, href: response.url || url };
  }

  const isList = (type, href, doc) => listType(new URL(href).pathname, doc.querySelector('h1')?.textContent) === type;

  // The same, by opening the page in this tab. This script then starts again there and finds its place in what was saved.
  async function openHere(type, places) {
    const place = places[type];
    const tries = place.tries || 0;
    const desktop = GPC.desktopUrl(document, location.href);
    if (tries && (tries > 2 || (isList(type, location.href, document) && !desktop))) {
      const wait = place.url.includes('selected_timers') ? 30 : 10; // half seconds, for rows that a script draws later
      for (let left = wait; left && !rowsOf(document).length; left -= 1) await new Promise((done) => { setTimeout(done, 500); });
      return { doc: document, href: location.href };
    }
    places[type] = { ...place, tries: tries + 1 };
    await save(places);
    await pause();
    location.href = tries && desktop ? desktop : place.url;
    return new Promise(() => {}); // the page is on its way out
  }

  async function save(places, questions = []) {
    const reply = await ask({ type: 'collect-page', questions, places, visible });
    if (!reply?.ok) throw problem(reply?.error || UNREACHABLE);
    return reply;
  }

  // What to tell us when a page can't be read, so one screenshot is enough to find out why.
  const details = (type, { doc, href, gone }) => 'Details: ' + [chrome.runtime.getManifest().version, type, visible ? 'tab' : 'background',
    ...(gone ? ['page missing'] : [signedIn(doc) ? 'signed in' : 'signed out', doc.body?.className.trim().replace(/\s+/g, ' ').slice(0, 40) || 'no design',
    doc.querySelectorAll('a[href*="/forum/"]').length + ' links', doc.querySelectorAll('.topic-tags a').length + ' tags',
    new URL(href).pathname.slice(0, 50), doc.title.trim().slice(0, 40) || 'no title'])].join(', ') + '.';

  const filtersOf = (doc) => officialFilters([...doc.scripts].map((s) => s.textContent).join('\n'));

  /*
   * How a list is read. Each list is a queue of searches, each a filtered GMAT Club list read page by page.
   * The first search asks for every official source at once. If GMAT Club gives nothing for it, or ignores the
   * filter, each source becomes a search of its own. A list's place holds:
   *   url    the next page to read, or null once the list is done
   *   start  the first page of the search being read
   *   queue  the first pages of the searches still to come
   *   whole  true while the search is the one for every source at once
   *   read   pages read in this search; pages, in all of them; last, how many pages this search seems to have
   *   found  questions taken from this list
   */
  const tagsIn = (href) => [...new URL(href).searchParams].filter(([name]) => name.startsWith('selected_tags')).map(([, id]) => id);
  function withTags(href, ids) {
    const url = new URL(href);
    const timers = [...url.searchParams].filter(([name]) => name.startsWith('selected_timers')).map(([, id]) => id);
    url.pathname = url.pathname.replace(/index-\d+\.html$/, '');
    url.search = '';
    ids.forEach((id) => url.searchParams.append('selected_tags[]', id));
    timers.forEach((id) => url.searchParams.append('selected_timers[]', id));
    return url.href;
  }
  const searchFrom = (start, queue = [], whole = false) => ({ url: start, start, queue, whole, read: 0, last: 1 });

  // The official sources, and "Not Attempted", from the page when GMAT Club still lists them, or else the numbers we know.
  async function firstPlace(type, slug) {
    const url = new URL('/forum/' + slug + '/', location.origin);
    let { sources, unseen } = location.pathname === url.pathname && signedIn() ? filtersOf(document) : { sources: [], unseen: null };
    if (!visible && !(sources.length && unseen)) ({ sources, unseen } = filtersOf((await load(url.href)).doc));
    if (!sources.length) sources = knownFilters[type].split(' ');
    if (!unseen && signedIn()) unseen = knownFilters.unseen; // signed out, GMAT Club can't tell what you tried
    if (unseen) url.searchParams.append('selected_timers[]', unseen);
    return { ...searchFrom(withTags(url.href, sources), [], true), pages: 0, found: 0 };
  }

  // What a place keeps from one search to the next: not the retries, nor the mark of a place saved last time.
  const fresh = ({ again, tries, old, ...place }) => place;
  // The next search, once this one is done.
  const advance = ({ queue: [next, ...queue], ...place }) => ({ ...fresh(place), ...(next ? searchFrom(next, queue) : { url: null, queue: [] }) });
  // The same search one source at a time.
  const split = (place) => advance({ ...place, queue: tagsIn(place.start).map((id) => withTags(place.start, [id])) });

  // Question rows are the ones with a difficulty, which leaves out pinned guides.
  const questionIds = (rows) => rows.filter((row) => GPC_TAGS.bandFromTags(row.tags)).map((row) => linkOf(row.link)?.id).filter(Boolean);

  // An empty list still links to its pinned guides or carries GMAT Club's filter data. A page with neither isn't a list,
  // and asking for it again source by source would take very long and find nothing.
  function looksLikeList(doc) {
    const { sources, unseen } = filtersOf(doc);
    return Boolean(sources.length || unseen) || [...doc.querySelectorAll('a[href*="/forum/"]')].some(linkOf);
  }

  // The first page of each list without filters, read once a visit: what a filter that does nothing looks like.
  const plains = {};
  async function plainOf(type, href) {
    if (!(type in plains)) {
      const page = await load(new URL(href).origin + new URL(href).pathname);
      plains[type] = isList(type, page.href, page.doc) ? questionIds(rowsOf(page.doc)) : [];
      if (plains[type].length) worked = true;
    }
    return plains[type];
  }
  // A filter GMAT Club ignores gives back the same questions as no filter at all.
  const ignored = (ids, plain) => ids.length >= 10 && ids.filter((id) => plain.includes(id)).length >= 0.9 * ids.length;

  function nextUrl(doc, from) {
    const here = new URL(from);
    const folder = (url) => url.pathname.replace(/index-\d+\.html$/, '');
    const offset = (url) => Number(/index-(\d+)\.html$/.exec(url.pathname)?.[1] || 0);
    const urls = (selector) => [...doc.querySelectorAll(selector)].map((a) => new URL(a.getAttribute('href'), location.href))
      .filter((url) => url.origin === location.origin);
    const url = urls('a.pagination-arrow.arrow-right[href]')[0]
      || urls('a[href*="index-"]').filter((u) => folder(u) === folder(here) && offset(u) > offset(here)).sort((a, b) => offset(a) - offset(b))[0];
    if (!url) return null;
    url.searchParams.delete('sid'); // an old session number could sign you out
    if (!url.search) url.search = here.search;
    return url.href === here.href ? null : url.href;
  }

  // The lists take turns, so all three sections have enough questions within the first couple of minutes.
  // A list that can't be read is marked and left, so it doesn't hold up the others.
  async function readLists(places, onPage) {
    const pages = (place) => place?.pages || 0;
    for (;;) {
      const turn = LISTS.filter(([type]) => !places[type] || (places[type].url && !places[type].failed))
        .sort(([a], [b]) => pages(places[a]) - pages(places[b]))[0];
      if (!turn) return;
      const [type, slug] = turn;
      let page;
      try {
        places[type] ||= await firstPlace(type, slug);
        page = visible ? await openHere(type, places) : await load(places[type].url);
      } catch (error) {
        if (error !== VISIBLE) throw error;
        visible = true;
        continue;
      }
      const place = places[type];
      const listed = !page.gone && isList(type, page.href, page.doc) && looksLikeList(page.doc);
      const rows = listed ? rowsOf(page.doc) : [];
      const ids = questionIds(rows);

      // The list without filters, where it helps to judge this page.
      let plain = null;
      if (!visible && (ids.length ? !place.read : !page.gone && !worked)) {
        try {
          plain = await plainOf(type, place.url);
        } catch (error) {
          if (error !== VISIBLE) throw error;
          visible = true;
          continue;
        }
      }

      if (!ids.length) {
        if (plain && !plain.length) {
          visible = true; // the lists show nothing in the background, so read them in the tab
          continue;
        }
        const strange = !listed && !page.gone; // a page, but not this list
        let next;
        if (strange && !place.again) next = { ...place, again: true, tries: 0 }; // once more, in case it was a hiccup
        else if (strange && !place.pages) next = { ...place, failed: details(type, page) };
        // Questions you answer leave the "Not Attempted" list, so a place saved last time can be past its end now.
        else if (place.read && place.old) next = { ...fresh(place), ...searchFrom(place.start, place.queue, place.whole) };
        else if (place.whole && !place.read) next = split(place);
        else next = advance(place);
        if (!next.url && !next.found && !next.failed) next.note = details(type, page);
        places[type] = next;
        await save(places);
        // Two lists that can't be read, and nothing read at all, means the rest won't do better.
        const tried = Object.values(places);
        if (tried.filter((p) => p.failed).length > 1 && !tried.some((p) => p.pages)) return;
        continue;
      }

      if (plain && ignored(ids, plain)) {
        places[type] = place.whole ? split(place) : advance(place);
        if (!places[type].url && !places[type].found) places[type].note = details(type, page);
        await save(places);
        continue;
      }

      const read = place.read + 1;
      const last = Math.max(read, ...[...page.doc.querySelectorAll('.numbers')].map((n) => Number(n.textContent) || 0));
      // The search's own source filter picks the official questions; rows no longer say where a question is from.
      const questions = questionsOf(rows, type, !tagsIn(place.start).length);
      const url = read < MAX_PAGES ? nextUrl(page.doc, place.url) : null;
      const { again, tries, old, ...kept } = place;
      places[type] = { ...kept, url, read, last, pages: pages(place) + 1, found: (place.found || 0) + questions.length };
      if (!url) places[type] = advance(places[type]);
      if (!places[type].url && !places[type].found) places[type].note = details(type, page);
      worked ||= !visible;
      onPage(await save(places, questions));
    }
  }

  async function collect({ places, sections: soFar, ...job }) {
    visible = Boolean(job.visible);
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
      ask({ type: 'collect-end' }); // at once, in case this tab is just opening the next page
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
        bar.max = known.reduce((sum, p) => sum + (p.pages || 0) + (p.url ? p.last - p.read : 0) + (p.queue?.length || 0), 0);
        bar.value = known.reduce((sum, p) => sum + (p.pages || 0), 0);
      }
    };
    if (soFar?.some((s) => s.count)) onPage({ sections: soFar });
    let error = null;
    try {
      await readLists(places, onPage);
    } catch (caught) {
      error = stopped ? problem('', false) : caught;
    }
    await ask({ type: 'collect-end' });
    const failed = LISTS.filter(([type]) => places[type]?.failed);
    if (!error && failed.length && !total) {
      error = problem((signedIn() ? 'GMAT Club didn’t show its question list. Press "Try again". Still stuck? Look for a new version of AlgoSim. '
        : 'GMAT Club shows you as signed out in this browser. Sign in, and AlgoSim carries on by itself. ') + places[failed[0][0]].failed);
    }
    const note = Object.values(places).find((p) => p.note)?.note;
    title.textContent = error ? 'Stopped' : 'All done';
    status.textContent = error?.message || (total ? plural(total) + ' in your list.'
      : error ? 'Anything already saved is still in your list.'
      : note ? 'No new questions were found. ' + note : 'No new questions were found. GMAT Club says you have already tried every official one.');
    // Lists read to the end without a single question: everything there was tried, or GMAT Club changed its filters.
    const empty = LISTS.filter(([type]) => places[type]?.note);
    hint.textContent = !error && failed.length ? 'AlgoSim couldn’t read all of ' + failed.map(([, , name]) => name).join(', ')
      + '. Press "Get more questions" in Practice later to try again. ' + places[failed[0][0]].failed
      : !error && total && empty.length ? 'No new official questions came up in ' + empty.map(([, , name]) => name).join(', ')
      + '. If you haven’t tried them all, look for a new version of AlgoSim. ' + places[empty[0][0]].note
      : ready ? 'You can close this tab.' : error?.message ? '' : 'Go back to Practice and press the button again to carry on.';
    go.hidden = false;
    go.textContent = ready ? 'Start practising' : 'Go to Practice';
    if (error?.again) {
      const again = el('button', { textContent: signedIn() ? 'Try again' : 'Sign in', className: ready ? 'quiet' : '', onclick: async () => {
        const reply = await ask({ type: 'collect-again' });
        if (reply?.ok) location.href = signedIn() ? '/forum/' + LISTS[0][1] + '/' : LOGIN + '?mode=login';
        else status.textContent = reply?.error || UNREACHABLE;
      } });
      if (ready) go.after(again);
      else {
        go.before(again);
        go.className = 'quiet';
      }
    }
    bar.remove();
    stop.remove();
  }

  function askToSignIn(job) {
    const carryOn = () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      collect(job);
    };
    // Someone may sign in without this page loading again, or in another tab.
    const look = () => { if (!document.hidden && location.pathname !== LOGIN) location.reload(); };
    const timer = setInterval(() => { if (signedIn()) carryOn(); }, 1000);
    document.addEventListener('visibilitychange', look);
    panel(el('p', { textContent: 'Sign in to GMAT Club first. Your questions are then collected by themselves.' }),
      ...(location.pathname === LOGIN ? [] : [el('button', { textContent: 'Sign in', onclick: () => { location.href = LOGIN + '?mode=login'; } })]),
      el('button', { className: 'quiet', textContent: 'I’m already signed in', onclick: async () => {
        await ask({ type: 'collect-mine', guest: true }); // so it isn't asked again on the next page
        carryOn();
      } }));
  }

  async function setUp() {
    if (isCheck(document)) return; // for the person to do; the list loads after it
    const saved = await chrome.storage.local.get('collect');
    // Only the tab that "Get my questions" opened collects, also after signing in there.
    const job = saved.collect?.running && !document.querySelector('.first-post') ? await ask({ type: 'collect-mine' }) : null;
    if (!job?.ok) offerThisPage();
    else if (signedIn() || (job.guest && location.pathname !== LOGIN)) collect(job);
    else askToSignIn(job);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setUp);
  else setUp();
})();
