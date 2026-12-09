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

With the 30 Nov 2026 inputs this reproduces the committed `program.csv` exactly.

## Files

- `topic_rules.py`: keyword rules for topic area and subtopic. `topic_assign.py` scores a title and abstract against them.
- `topic_overrides.json`: hand-set topics for workshops and tutorials whose titles the rules misread.
- `industry_rules.py`: keyword rules for the industry tag. Edit these and rerun step 3 to change the tags.
- `paths.py`: where the scripts read and write.

The theme level (`l3`) comes from clustering (TF-IDF and k-means) inside each subtopic, so theme names can change when the inputs change.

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
