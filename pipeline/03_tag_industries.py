"""Step 3: add one industry tag per item and write the data file the site loads.

Inputs:  work/program_topics.json, raw/nips2026.json (for abstracts)
Output:  ../public/data/program.csv
"""
import csv, json, re, collections
from paths import RAW, WORK, OUT
from industry_rules import I, GENERAL

C = [(n, [(re.compile(p.lstrip('~'), re.I), p.startswith('~')) for p in ps]) for n, ps in I]


def classify(title, abstract):
    """A title hit scores 3 (at most two per pattern). An abstract hit scores 1, or 0.3 for a generic
    pattern (at most three per pattern). The best industry wins if it reaches the threshold."""
    best, bs = GENERAL, 0
    for n, ps in C:
        sc = 0
        for p, generic in ps:
            sc += 3 * min(len(p.findall(title)), 2)
            a = min(len(p.findall(abstract)), 3) if abstract else 0
            sc += a * (0.3 if generic else 1)
        if sc > bs:
            bs, best = sc, n
    threshold = 3.0 if not abstract else 3.5
    return best if bs >= threshold else GENERAL


rows = json.load(open(WORK / 'program_topics.json'))
abstracts = {x['site'].rsplit('/', 1)[-1]: x['abstract'] for x in json.load(open(RAW / 'nips2026.json'))}
for r in rows:
    a = abstracts.get(r['id'], '') if r['kind'] in ('Poster', 'Spotlight', 'Oral') else ''
    r['industry'] = classify(r['title'], a)

cols = ['id', 'kind', 'track', 'day', 'time', 'part', 'session', 'room', 'oral', 'box', 'boxtitle',
        'l1', 'l2', 'l3', 'industry', 'title', 'authors', 'country', 'url']
with open(OUT, 'w', newline='') as f:
    w = csv.writer(f)
    w.writerow(cols)
    for r in rows:
        w.writerow([r[c] for c in cols])
print(len(rows), 'rows ->', OUT)
for k, v in collections.Counter(r['industry'] for r in rows).most_common():
    print(f'{v:6d}  {k}')
