# NeurIPS 2026 Sydney — Topic Explorer

A single-page explorer for the NeurIPS 2026 Sydney program: 6,388 papers, oral talks, workshops,
tutorials, Expo sessions and events, with the data stored in this repo.

- **Calendar view** (the opening view): every agenda slot placed by the hour, one day under another, so overlaps are visible.
- **Hierarchy view**: a topic tree (area › subtopic › theme) with counts on every branch.
- **Industry filter**: each item carries one industry tag; click an industry to filter both views and the list.
- **Other filters**: day, time of day, type, track, first-author country, text search, and "count by paper or by agenda slot".
- **Picks**: people add their name and colour and mark what they are going to. Names show on calendar slots, tree branches and list rows.

## Layout

```
public/               the site (plain HTML, CSS and JavaScript, no build step)
  index.html
  assets/app.js       page logic: filters, calendar, topic tree, list
  assets/runtime.js   loads the data, keeps filters in the URL, stores picks
  assets/styles.css
  assets/d3.min.js    D3 v7 (vendored)
  data/program.csv    the program data (see "Data")
api/picks.js          serverless function for shared picks
scripts/dev-server.js local preview server
pipeline/             the scripts and keyword rules that built data/program.csv
vercel.json           tells Vercel to serve public/ with no build
```

## Deploy on Vercel

1. Import this repo as a new project in Vercel. There is no framework and no build command; `vercel.json` sets the output folder to `public/`.
2. Deploy. The site works straight away. Until a picks store is connected (next section), each person's picks stay in their own browser.

### Shared picks (optional)

To let everyone see each other's picks, give the project a Redis store:

1. Add an **Upstash Redis** database from the Vercel Marketplace and connect it to this project.
2. Check the project's environment variables. The function reads `KV_REST_API_URL` and `KV_REST_API_TOKEN`
   (or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`).
3. Redeploy so the function picks the variables up.

The page asks `/api/picks` on load. If a store is connected it switches to shared picks and refreshes them
every 30 seconds. If not, it keeps picks in the browser and shows **Export my picks** / **Import picks**
so a team can swap them as files.

Things to know about shared picks:

- There are no accounts. Each browser holds a private random key, and the server stores that browser's picks
  under a hash of the key, so people cannot overwrite each other. Clearing site data, or using another
  device, starts a new person.
- Anyone who can open the site can read the names and picks and add their own. Put the deployment behind
  Vercel's access protection if that should be limited to your team.
- Limits: 500 people, 3,000 picks per person, names up to 40 characters.
- All picks live in one Redis hash (`neurips2026:picks`; change it with the `PICKS_KEY` variable). Delete that key to clear everyone's picks.

## Run it locally

Needs Node 18 or later. There is nothing to install.

```
npm run dev                      # http://localhost:3000, shared picks kept in memory
PICKS_STORE=none npm run dev     # no picks store: per-browser picks with export / import
```

Opening `public/index.html` straight from disk does not work, because the page fetches the data file.

## Data

`public/data/program.csv` has one row per paper, talk or event.

| Column | Meaning |
|---|---|
| `id` | NeurIPS id of the paper or event (used to store picks) |
| `kind` | Poster, Spotlight, Oral, Workshop, Tutorial, Expo talk panel, Expo demo, Expo workshop, Invited talk, Competition, Creative AI, Education track, Reproducibility (MLRC), Community |
| `track` | Main, Evaluations & Datasets, Position, "Not in paper list", or the kind for non-papers |
| `day`, `time`, `part` | Day, start–end time (AEDT), and Morning / Afternoon / Evening / All day |
| `session`, `room` | Session name and room |
| `oral` | For oral papers: the oral session, talk time and the poster session the paper is also in |
| `box`, `boxtitle` | The agenda slot the item sits in (a poster session holds about 1,000 papers) |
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

### Rebuilding the data

See `pipeline/README.md`. The raw inputs are not committed.
