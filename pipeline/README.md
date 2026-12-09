# Data pipeline

These scripts built `public/data/program.csv`. Run them again if the NeurIPS schedule changes or you edit the keyword rules.

## Inputs (not committed)

Put these in `pipeline/raw/`:

- `calendar.html`: the Sydney calendar page (`neurips.cc/virtual/2026/loc/sydney/calendar`), saved as HTML while signed in.
  If the browser saved an `.mht` file, extract its HTML part first.
- `nips2026.json`: the NeurIPS 2026 paper list from Paper Copilot (`papercopilot/paperlists`, `nips/nips2026.json`).

## Run

Needs Python 3 with `beautifulsoup4`, `numpy` and `scikit-learn`.

```
cd pipeline
python3 01_parse_calendar.py     # raw/calendar.html      -> work/cal.json
python3 02_build_program.py      # + raw/nips2026.json    -> work/program_topics.json   (about a minute)
python3 03_tag_industries.py     # + industry tags        -> ../public/data/program.csv
```

With the 30 Nov 2026 inputs, steps 1–3 followed by steps 6–7 (below) reproduce the committed `program.csv`.

## Files

- `topic_rules.py`: keyword rules for topic area and subtopic. `topic_assign.py` scores a title and abstract against them.
- `topic_overrides.json`: hand-set topics for workshops and tutorials whose titles the rules misread.
- `industry_rules.py`: keyword rules for the industry tag. Edit these and rerun step 3 to change the tags.
- `paths.py`: where the scripts read and write.

The theme level (`l3`) comes from clustering (TF-IDF and k-means) inside each subtopic, so theme names can change when the inputs change.

## Inside workshops and competitions

The calendar gives one line per workshop and competition. Two more steps add what happens inside each one. They need
no raw inputs: step 6 downloads the pages it needs into `raw/events/`.

```
python3 06_event_pages.py     # neurips.cc page of each workshop and competition -> details/<id>.json
python3 07_add_details.py     # details/*.json -> rows in ../public/data/program.csv, and ../public/data/event_details.csv
```

Run both after steps 1–3, since step 3 writes `program.csv` afresh. Step 7 can be rerun on its own after editing a details file.

`details/<id>.json` is one hand-editable file per event: `organizers`, `website`, `source`, `schedule_source`, `papers_source`,
`retrieved`, `notes`, then

- `items`: the timed agenda. Each has `start` and `end` (Sydney time, `HH:MM`), `type` (`talk`, `panel`, `posters`, `break`,
  `other`), `session` (the event's own label, such as "Invited talk" or "Poster session 1"), `title`, `speakers`, `url`.
- `papers`: accepted papers. Each has `title`, `authors`, `url`, `session` (its poster session, if known), `award`.

Where the schedules come from:

- **Competitions**: neurips.cc shows their schedule to everyone, so step 6 reads it from there (`source` is `neurips.cc`).
- **Workshops**: neurips.cc shows a workshop's schedule only when signed in. The committed files were instead read from
  each workshop's own website on 9 Dec 2026 (`source` is `workshop website`; `notes` says what was assumed), by an AI model
  (Claude), not by a script. Step 6 leaves those files alone apart from organisers and the website link.
  To use the official schedule for a workshop, save its neurips.cc page while signed in as `raw/events/<id>.html` and rerun
  steps 6 and 7: a page that shows a schedule replaces what was read from the website.

Step 7 leaves out breaks and opening or closing remarks, shows a paper that is also a talk once (as the talk), gives each
other paper the time of its poster session (the first one when the site does not say which; the whole workshop when there
is none), and prints a `check:` line for any item whose time falls outside the event's hours.

## Stars

`python3 04_star_shortlists.py` reads `shortlists.json` (papers picked by outside shortlists, by source) and the committed
`program.csv`, and writes `../public/data/stars.csv`. It needs no raw inputs. It prints the shortlisted titles it could not
find in the Sydney program; add a title that changed to `renamed` in `shortlists.json`.

## Summaries

`python3 05_build_summaries.py` reads `summaries/*.json` (the written post-conference summaries), the committed `program.csv`
and `stars.csv`, and writes `../public/data/summaries/<slug>.json` and `index.json` (the tab list; tab order is `ORDER` in the
script). It needs no raw inputs. It stops if a summary names an id that is not in the program, lists a paper twice, or cites
(`[[id|label]]`) a paper it does not list.

To start a new topic, copy one of the files in `summaries/`, change `slug`, and fill it in. Abstracts for choosing papers are in
`raw/nips2026.json` (not committed); a paper whose track in `program.csv` is "Not in paper list" has none and shows as "title only".
