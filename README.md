# NeurIPS 2026 Sydney — Topic Explorer

A single-page explorer for the NeurIPS 2026 Sydney program: 6,388 papers, oral talks, workshops,
tutorials, Expo sessions and events, plus 2,820 talks, panels, poster sessions and papers inside the workshops and competitions,
with the data stored in this repo.

- **Post-conference summaries**: the tabs after "Program" each open a written summary of what the Sydney papers say about one
  topic (so far: RL with verifiable rewards, interpreting model decisions, and automated judging of work no program can check). Each has the main findings, the techniques grouped
  by what they do, a table of weaknesses and proposed fixes, and every paper it rests on with a one-line note.
  **Download as Markdown** saves the whole summary as a `.md` file with links to each paper. See "Summaries".
- **Calendar view** (the opening view, counting by agenda slot): every agenda slot placed by the hour, one day under another, so overlaps are visible.
- **Inside workshops and competitions**: each workshop and competition is one slot on the calendar. **See inside** opens its own
  agenda by the hour (talks, panels, poster sessions) and lists its accepted papers. All of these are searchable, can be picked,
  upvoted and commented on, and say which workshop they belong to. See "Inside workshops and competitions" under "Data".
- **Past days**: a day that has ended in Sydney is left out of the calendar, the day filter and the list by default. **Show past days** brings them back with everything they had (who went, comments, upvotes). After the last day (Sat Dec 12) the whole program shows again.
- **Back**: a bar fixed at the top has a Back button. Every filter, view change and opened panel is a step in the browser
  history, so Back (in the page or the browser's own) returns to the previous view at the same scroll position.
- **Hierarchy view**: a topic tree (area › subtopic › theme) with counts on every branch.
- **Industry filter**: each item carries one industry tag; click an industry to filter both views and the list.
- **Other filters**: day, time of day, type, track, first-author country, text search, and "count by paper or by agenda slot".
- **Picks**: people sign in with Google (optional; browsing needs no account) and mark what they are going to. Names show on calendar slots, tree branches and list rows.
- **Paper talk**: every paper, event and agenda slot has a comment thread (the 💬 button) that updates live.
  **See latest chats** shows the 10 threads with the most recent comments, newest first, and filters the page to them.
- **Stars**: a ★ marks a paper that outside shortlists picked: Latent Space (swyx), alphaXiv's Sydney top 20, or any two of
  those plus AI Connections, Paper Digest, Nebius and the NeurIPS awards. One ★ per source. **★ Starred** shows only these papers.
- **Upvotes**: the ▲ button on every paper, event and agenda slot is a +1 for "interesting" (separate from "Going").
  **Most upvoted** shows the 20 with the most upvotes, highest first.

## Layout

```
public/                        the site (plain HTML, CSS and JavaScript, no build step)
  index.html                   the program explorer
  summaries.html               the post-conference summaries (summaries.html?topic=<slug>)
  assets/tabs.js               the tab bar on both pages: "Program", then one tab per summary
  assets/summaries.js          draws a summary
  assets/app.js                page logic: filters, calendar, topic tree, list, sign-in, Paper talk
  assets/runtime.js            loads the data, keeps filters in the URL, talks to Firebase
  assets/firebase-config.js    which Firebase project to use (set to null to run without one)
  assets/styles.css
  assets/d3.min.js             D3 v7 (vendored)
  assets/vendor/               Firebase web SDK 13.4.0 (vendored: app, auth, firestore)
  data/program.csv             the program data (see "Data")
  data/event_details.csv       each workshop's and competition's website and where its agenda was read from
  data/summaries/              one file per summary plus index.json (built by pipeline/05_build_summaries.py)
firestore.rules                the Firestore rules this site needs
scripts/dev-server.js          local preview server
pipeline/                      the scripts and keyword rules that built data/program.csv
  details/                     one file per workshop and competition: what happens inside it
vercel.json                    tells Vercel to serve public/ with no build
```

## Deploy on Vercel

Import this repo as a new project in Vercel. There is no framework, no build command and no environment
variables; `vercel.json` sets the output folder to `public/`.

## Firebase setup (sign-in, picks and comments)

The site uses the Firebase project named in `public/assets/firebase-config.js`. Those values identify the
project and are meant to be public. Three things have to be switched on in the Firebase console
(the labels there may differ slightly):

1. **Google sign-in**: Authentication → Sign-in method → enable **Google**.
2. **Authorised domain**: Authentication → Settings → Authorized domains → add the domain the site is served
   from (for example `your-project.vercel.app`, plus any custom domain). Preview deployments have their own
   domains and need adding too if you want to sign in there.
3. **Firestore and its rules**: create a Firestore database if the project has none, then add the rules from
   `firestore.rules` and publish them.
   **If the project already has rules for another app, do not replace them.** Copy the `signedIn` function
   and the three `match /neurips2026_...` blocks into the existing rules.

`firestore.rules` changes when a feature needs new data (upvotes added the `neurips2026_votes` block), so publish it
again after pulling such a change. Until then the new feature shows "That wasn't saved".

Until these are done the site still works for browsing, but sign-in fails with a message saying what is missing,
and saving shows "That wasn't saved".

### What is stored

| Collection | One document per | Fields |
|---|---|---|
| `neurips2026_picks` | person (their Firebase user id) | `name`, `color`, `picks` (comma-separated item ids), `updated` |
| `neurips2026_votes` | person (their Firebase user id) | `votes` (comma-separated ids of what they upvoted), `updated` |
| `neurips2026_threads` | comment thread (item id, or `slot-<agenda slot id>`) | `count`, `updated` |
| `neurips2026_threads/{thread}/comments` | comment | `uid`, `name`, `color`, `text`, `at` |

The `neurips2026_` prefix keeps these apart from anything else in the same Firebase project.

### Who can do what

With the rules as written:

- Anyone who opens the site can read who is going where and every comment, without signing in.
- Anyone with a Google account can sign in, add themselves, upvote and comment. People can only change their own
  picks and upvotes and delete their own comments.

To limit reading to signed-in people, change `allow read: if true;` to `allow read: if signedIn();` in the
four places it appears. To limit the site to one organisation, also require an email domain, for example
`request.auth.token.email.matches('.*@example[.]com')`.

### Running without Firebase

Set `window.NX_FIREBASE = null` in `public/assets/firebase-config.js`. Picks then stay in each person's
browser, with **Export my picks** / **Import picks** to swap them as files, and Paper talk is switched off.

## Run it locally

Needs Node 18 or later. There is nothing to install.

```
npm run dev      # http://localhost:3000
```

Opening `public/index.html` straight from disk does not work, because the page fetches the data file.
Signing in on `localhost` works if `localhost` is in the Firebase project's authorised domains.

To test against the Firebase emulators instead of the real project, add this line to `firebase-config.js`
while testing (do not commit it):

```js
window.NX_FIREBASE_EMULATORS = {auth: 'http://127.0.0.1:9099', firestore: {host: '127.0.0.1', port: 8080}};
```

## Data

`public/data/program.csv` has one row per paper, talk or event.

| Column | Meaning |
|---|---|
| `id` | NeurIPS id of the paper or event (used to store picks and comment threads) |
| `kind` | Poster, Spotlight, Oral, Workshop, Tutorial, Expo talk panel, Expo demo, Expo workshop, Invited talk, Competition, Creative AI, Education track, Reproducibility (MLRC), Community, and for what is inside a workshop or competition: Workshop talk, Workshop panel, Workshop session, Workshop paper, Competition talk, Competition panel, Competition session, Competition paper |
| `track` | Main, Evaluations & Datasets, Position, "Not in paper list", or the kind for non-papers |
| `day`, `time`, `part` | Day, start–end time (AEDT), and Morning / Afternoon / Evening / All day |
| `session`, `room` | Session name and room. Inside a workshop, `session` is the part of it ("Invited talk", "Poster session 1") |
| `oral` | For oral papers: the oral session, talk time and the poster session the paper is also in |
| `box`, `boxtitle` | The agenda slot the item sits in (a poster session holds about 1,000 papers; a workshop holds its own row, then its talks and papers) |
| `l1`, `l2`, `l3` | Topic area, subtopic and theme |
| `industry` | Industry tag, or "General AI/ML (no specific industry)" |
| `title`, `authors`, `country`, `url` | Title, first six authors, country of the first affiliation, link to neurips.cc |

### Where it came from

- **Schedule**: the official NeurIPS 2026 Sydney calendar on neurips.cc, saved on 30 Nov 2026. It does not update itself.
- **Authors, track, spotlight status, country, abstracts**: the public NeurIPS 2026 paper list from Paper Copilot (from OpenReview).
  1,734 calendar papers are not in that list; they have no authors or country and are tagged from their title only.
  Abstracts are used for tagging but are not stored in this repo.
- **Topics**: NeurIPS has no official topic label on most 2026 papers. Area and subtopic are keyword rules
  (`pipeline/topic_rules.py`); the theme is an automatic clustering inside each subtopic.
- **Industry**: keyword rules (`pipeline/industry_rules.py`). Most papers are general methods, so about
  78% get "General AI/ML (no specific industry)".

Both sets of tags are automatic, so expect some items in the wrong place.

### Inside workshops and competitions

The calendar has one line per workshop and competition. What happens inside each one is kept in `pipeline/details/<id>.json`
(organisers, website, timed agenda, accepted papers) and added to `program.csv` as rows in the same agenda slot.
`public/data/event_details.csv` has each event's own website, where its agenda was read from and on what date.

- **Competitions** (9): agenda and papers from each competition's page on neurips.cc.
- **Workshops** (48): neurips.cc shows a workshop's agenda only to signed-in attendees. The agendas here were read from each
  workshop's own website on 9 Dec 2026 by an AI model (Claude): 27 sites are linked from neurips.cc and 21 were found by search
  and matched on title, organisers, day and room. 47 have an agenda; the site of "Machine Learning for Simulations in Biology
  and Chemistry" could not be reached. 41 list papers, though for some of those only the papers given a talk.
- Organisers are from neurips.cc for all 57.

Things to know: many workshop sites call their schedule tentative; an invited talk with no published title shows as
"Invited talk: <speaker>"; a paper is placed at its poster session's time where the site says which session, otherwise at the
first poster session, or across the whole workshop if there is none; one workshop ("Self-Evolving Diversity-Driven Search…", EvoRobust) is 10:15–11:15 on the official
calendar but 10:25–17:00 on its own site, and both are shown as given. The bar above an opened workshop links to the source page.
To replace a workshop's agenda with the official one, see `pipeline/README.md`.

### Rebuilding the data

See `pipeline/README.md`. The raw inputs are not committed.

## Summaries

Each summary is one hand-editable file, `pipeline/summaries/<slug>.json`: a question, the short findings, sections of prose with
the papers under each (an id and a one-line note), and a table of weaknesses and fixes. `[[id|label]]` in any text links to that
paper. `python3 pipeline/05_build_summaries.py` checks the ids against `program.csv`, adds each paper's title, authors, day, link
and stars, and writes `public/data/summaries/`. A new file there becomes a new tab; nothing else needs editing.

The three published summaries were written by an AI model (Claude) on 9 and 10 Dec 2026 from the papers' abstracts, not the full papers.
Candidates came from searching titles and abstracts (the Paper Copilot list, see "Data"), and each abstract was read before the
paper was placed. Papers with no abstract in that list are placed from the title alone and marked "title only" on the page.
Numbers are the ones authors give in their abstracts.
The third summary (automated judging) also lists workshop papers; none of those has an abstract in the list, so all are "title only".

## Third-party code

- `public/assets/d3.min.js`: D3 v7, ISC licence.
- `public/assets/vendor/firebase-*.js`: Firebase JavaScript SDK 13.4.0, Apache-2.0 licence. The only change is that
  the files import each other by relative path instead of from Google's CDN.
