# Privacy Policy

Last updated: 23 December 2026

This privacy policy covers the Chrome extension "AlgoSim: Timed Practice & Error Log". It is not affiliated with or endorsed by GMAC or GMAT Club.

## What the extension stores

All data created or imported in the extension is stored only on your device using `chrome.storage.local`:

- **Attempts** (`attempt:*`): when you submit an answer on a supported GMAT Club question page, the extension saves the timestamp, question title, canonical GMAT Club URL, difficulty and topic tags, time taken, your answer, the official answer, the question's number when the page holds several, whether it was correct, the question type, any section ID for timed sections, your selected error reason, your notes, and the forum statistics shown on the page (difficulty percentile, percent correct, and session count).
- **Notes and reasons**: any reason or note you add on the question panel or in the error log is saved inside that attempt record.
- **Settings** (`enabled`, `small`, `technical`, `seen`): whether the extension works on question pages, whether its panel is shrunk to its clock, whether the progress page shows technical numbers, and which section's results you have already been shown.
- **Question lists** (`pools`, when used by the timed sections): question URLs, topic IDs, difficulty bands, categories, and subtopics that you collect with "Get my questions", add with the "Add these questions" button on a GMAT Club list page, or import from a CSV, along with a timestamp.
- **Collecting progress** (`collect`): how far "Get my questions" has read in each GMAT Club list, the tab it runs in, and when it last read a page.
- **Section state** (`section`, when used by the adaptive section feature): progress for the current or most recent timed section, including start time, time limit, question count, tab ID, current question, skipped IDs, adaptive state, answers, score summary, and end reason.
- **Past sections** (`history:*`): a copy of each finished timed section (its questions, answers, times and score summary) for the progress page.

## Where data stays

- Everything stays in `chrome.storage.local` inside your Chrome browser profile.
- The extension sends your data nowhere. It only loads GMAT Club's own pages, under your account, as if you were browsing:
  - its question lists, after you press "Get my questions" or "Get more questions";
  - each question page of a timed section, in your tab, from the moment you press Start until the section ends.
- "Look for a new version" is an ordinary link to AlgoSim's download page on GitHub. AlgoSim never checks for updates by itself.
- "Buy me a coffee" is an ordinary link to buymeacoffee.com, a separate site with its own privacy policy. It opens only if you press it. AlgoSim sends nothing there, and nothing in AlgoSim depends on it.
- During a timed section it also starts GMAT Club's question timer for you. On any page with a set of questions, it moves to the next one after you answer.
- The extension has no analytics, tracking, telemetry, ads, or third-party servers.
- It only requests the `storage` permission and access to `https://gmatclub.com/forum/*` to run its content script.

## How it is used

The saved data is used only to show your error log, run your timed sections and avoid repeating questions. Nobody else can see it: it is not sold, shared, transferred or used for ads, credit decisions or anything unrelated to the extension.

## What GMAT Club collects

The extension does not replace GMAT Club's own platform. When you browse, log in, or submit answers on GMAT Club, GMAT Club still receives and records your activity under its own terms and privacy policy.

## Exporting and deleting your data

- **Export**: open the error log and press **Export CSV** to download your attempts as `error-log.csv`. On the Practice page, **Save my question list as CSV** does the same for your question list.
- **Delete individual attempts**: in the error log, click **Delete** and then **Confirm** on any row to remove that attempt from the log. An answer from a timed section also stays in that past section until you delete the section.
- **Delete a past section**: on the progress page, choose the session, then click **Delete session** and **Confirm delete**.
- **Empty your question list**: on the Practice page, open "Use your own question list", then click **Empty my question list** and confirm.
- **Turn off logging and hiding**: on the Practice page, untick "Use AlgoSim on question pages". Timed sections always hide answers and save your work, even when it is unticked.
- **Delete everything**: uninstall the extension from `chrome://extensions`. Chrome deletes all `chrome.storage.local` data owned by the extension when it is uninstalled.

## Contact

Open an issue at https://github.com/mclovin-9917/algosim/issues. Issues are public, so leave out anything private.
