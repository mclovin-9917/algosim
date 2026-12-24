# AlgoSim

Practise official GMAT questions on GMAT Club as timed, adaptive sections, without seeing the answers first. AlgoSim is a free extension for Google Chrome.

[![Download AlgoSim](images/download.svg)](https://github.com/mclovin-9917/algosim/releases/latest/download/algosim.zip)

Version 1.3.5. You need Google Chrome on a computer and a free GMAT Club account.

AlgoSim is free. If it helps you, you can [buy me a coffee](https://buymeacoffee.com/mclovin99). The first $5 goes towards putting it on the Chrome Web Store.

![A question on GMAT Club with the AlgoSim timer in the corner](images/solve.png)

## Install

It takes about 3 minutes, and you do it once.

1. Press **Download AlgoSim** above.
2. Open your Downloads folder. On Windows, right-click **algosim.zip**, choose **Extract All** and press **Extract**. On a Mac, double-click it.
3. Move the new **algosim** folder to Documents and leave it there. Chrome needs it every time it starts.
4. In Chrome's address bar, type `chrome://extensions` and press Enter.
5. Turn on **Developer mode** (1 in the picture) and leave it on.
6. Press **Load unpacked** (2 in the picture) and choose the **algosim** folder.

![Chrome's Extensions page, with 1 on the Developer mode switch and 2 on the Load unpacked button](images/install.png)

The Practice page opens by itself. Press **Get my questions**, wait about a minute, and start your first section.

To keep AlgoSim handy, press the puzzle piece at the top right of Chrome, then the pin next to AlgoSim. The full guide with pictures is inside AlgoSim, under **Guide**, and here [as a PDF](https://github.com/mclovin-9917/algosim/raw/main/extension/guide/algosim-guide.pdf).

## What it does

- **Hides the answers.** Replies, tags and statistics stay hidden until you have answered.
- **Runs timed sections.** Quant has 21 questions, Verbal 23 and Data Insights 20, with 45 minutes each. Questions get harder or easier in each topic as you go.
- **Estimates your score.** You get 60 to 90 for each section, and a total once you have done all three.
- **Shows what to work on.** Charts follow your level by topic, question by question.
- **Keeps your error log.** Every answer is saved, with room for what went wrong and a note.

![The progress page, with a score and a chart for each topic](images/progress.png)

![The error log, with a reason and a note for each mistake](images/log.png)

## Update

The newest version is **1.3.5**. Yours is shown at the bottom of the Practice page. Chrome doesn't update AlgoSim by itself.

1. Download and extract the new version, as in steps 1 to 3 above.
2. On `chrome://extensions`, press **Load unpacked** and choose the new folder. It takes the place of the old one.
3. Refresh any open GMAT Club tabs.

Your questions, scores and error log stay. Don't press **Remove** on the old version first, because that deletes them.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Manifest file is missing" | You chose the wrong folder. Extract the zip first, then choose the folder that has the file `manifest` directly inside it. |
| Developer mode can't be turned on | Work and school computers often block it. Use your own computer. |
| AlgoSim is gone or switched off | Check that Developer mode is on. If you moved or deleted the algosim folder, press **Load unpacked** and choose it again, or download it again. Your saved work is still there. |
| "GMAT Club’s filters were not found" or "GMAT Club didn’t show its question list" | Update to the newest version, then press **Get my questions** again. If it still stops, [send us](https://github.com/mclovin-9917/algosim/issues/new) the line that starts with "Details". |
| The pages change by themselves while it gets your questions | That's normal. On some computers AlgoSim has to open the lists one by one. Leave the tab open. |
| It stopped working on GMAT Club | GMAT Club may have changed its pages. Look for a new version here. |

Something else? [Tell us what happened](https://github.com/mclovin-9917/algosim/issues/new). You need a GitHub account for that, and everyone can read it, so leave out private details.

## Good to know

- **Why Developer mode?** Chrome asks for it because AlgoSim isn't in the Chrome Web Store. All the code is [here to read](https://github.com/mclovin-9917/algosim/tree/main/extension).
- **Which browsers?** Chrome or Microsoft Edge on a computer, version 123 or newer. It doesn't work on phones, or in Firefox or Safari.
- **What can it see?** Only GMAT Club's forum pages. What you do is saved in your own browser and sent nowhere. See the [privacy policy](PRIVACY.md).
- **Is the score official?** No, it is an estimate. GMAC doesn't publish how the real test picks and scores questions.
- **Where are the questions?** On GMAT Club. AlgoSim comes with no questions. It makes a list of links from GMAT Club's own pages, under your account.

GMAT® is a registered trademark of the Graduate Management Admission Council™. The Graduate Management Admission Council does not endorse, and is not affiliated with the owner or content of AlgoSim. AlgoSim is not affiliated with or endorsed by GMAT Club either.
