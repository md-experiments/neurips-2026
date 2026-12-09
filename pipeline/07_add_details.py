"""Step 7: put what happens inside each workshop and competition into the program, as rows of their own.

Inputs:  details/<id>.json (one per workshop or competition), ../public/data/program.csv
Outputs: ../public/data/program.csv (rewritten), ../public/data/event_details.csv

Each talk, panel, poster session and accepted paper becomes a row in the same agenda slot (`box`) as its
workshop, right after the workshop's own row, with its own time, speakers and link. `session` holds the
part of the workshop it belongs to ("Invited talk", "Poster session 1", ...). Topic and industry are copied
from the workshop. The workshop's row gets its organisers as `authors`. event_details.csv has one line per
workshop or competition: its own website, where its schedule was read from and when.

Running it again replaces the rows it added before, so it is safe to rerun after editing a details file.
"""
import csv, hashlib, json, re, collections, unicodedata
from paths import HERE, OUT

DETAILS = HERE / 'details'
COLS = ['id', 'kind', 'track', 'day', 'time', 'part', 'session', 'room', 'oral', 'box', 'boxtitle',
        'l1', 'l2', 'l3', 'industry', 'title', 'authors', 'country', 'url']
EVENTS = OUT.parent / 'event_details.csv'
PARENTS = ('Workshop', 'Competition')
KIND = {'talk': 'talk', 'panel': 'panel', 'posters': 'session', 'other': 'session'}
# rows of a schedule that are not worth a line of their own
SKIP = re.compile(r'^\W*(opening|closing|welcome|concluding|final)\b.{0,40}$|^\W*(opening|closing|welcome)?\s*remarks\W*$|'
                  r'\b(coffee|lunch|tea)\b|^\W*break\W*$|^\W*(set[- ]?up|doors open|registration|wrap[- ]?up)\b', re.I)


def norm(t):
    t = unicodedata.normalize('NFKD', t).lower()
    return re.sub(r'[^a-z0-9]+', ' ', t).strip()


def clean(t):
    return re.sub(r'\s+', ' ', str(t or '')).strip()


def people(s, most=6):
    """Names as the program shows them: the first six, then how many more."""
    if isinstance(s, list):
        names = [clean(x) for x in s if clean(x)]
    else:
        s = clean(s)
        if len(s) < 140:
            return s
        if '(' in s:   # names with affiliations cannot be split safely: keep as written, up to a point
            return s if len(s) <= 300 else s[:300].rsplit(',', 1)[0] + ' …'
        names = [x.strip() for x in re.split(r'\s*[,;⋅·]\s*', s) if x.strip()]
    return ', '.join(names[:most]) + (f' +{len(names) - most}' if len(names) > most else '')


def mins(t):
    h, m = t.split(':')
    return int(h) * 60 + int(m)


def valid(t):
    return bool(re.fullmatch(r'\d\d:\d\d', t or '')) and mins(t) < 24 * 60


def part(start):
    return 'Morning' if mins(start) < 12 * 60 else ('Afternoon' if mins(start) < 17 * 60 else 'Evening')


rows = [r for r in csv.DictReader(open(OUT))]
# drop what an earlier run added
rows = [r for r in rows if not (r['box'] != r['id'] and r['kind'].split(' ')[0] in PARENTS and r['kind'] not in PARENTS)]
used = {r['id'] for r in rows}
out, events, stats, problems = [], [], collections.Counter(), []

for r in rows:
    out.append(r)
    f = DETAILS / f"{r['id']}.json"
    if r['kind'] not in PARENTS or not f.exists():
        continue
    d = json.load(open(f))
    site = clean(d.get('website'))
    if d.get('organizers'):
        r['authors'] = people(d['organizers'])
    ev_start, ev_end = r['time'].split('–')
    base = {k: r[k] for k in ('track', 'day', 'room', 'box', 'boxtitle', 'l1', 'l2', 'l3', 'industry')}
    base.update(country='', oral='')
    fallback = clean(d.get('schedule_source')) or site or r['url']

    def new_id(given, title):
        i = clean(given)
        if not i or i in used:
            i = r['id'] + '-' + hashlib.sha1(norm(title).encode()).hexdigest()[:8]
            n = 2
            while i in used:
                i = i.rsplit('.', 1)[0] + f'.{n}'
                n += 1
        used.add(i)
        return i

    kids, by_title, posters = [], {}, []
    items = [it for it in d.get('items', []) if valid(it.get('start'))]
    for n, it in enumerate(items):
        title = clean(it.get('title'))
        if not title or it.get('type') == 'break' or SKIP.search(title):
            continue
        start = it['start']
        later = [x['start'] for x in items[n + 1:] if mins(x['start']) > mins(start)]
        end = it.get('end') if valid(it.get('end')) and it['end'] != start else (later[0] if later else ev_end)
        if mins(end) < mins(start):
            problems.append(f"{r['id']}: '{title[:50]}' ends before it starts ({start}–{end})")
            end = start
        if not mins(ev_start) - 60 <= mins(start) <= mins(ev_end) + 180:
            problems.append(f"{r['id']}: '{title[:50]}' at {start} is outside the event's hours {r['time']}")
        kind = KIND.get(it.get('type'), 'talk')
        row = dict(base, id=new_id(it.get('id'), title), kind=f"{r['kind']} {kind}", time=f'{start}–{end}', part=part(start),
                   session=clean(it.get('session')) or title, title=title, authors=people(it.get('speakers')),
                   url=clean(it.get('url')) or fallback)
        kids.append(row)
        by_title.setdefault(norm(title), row)
        if it.get('type') == 'posters':
            posters.append(row)
        stats[row['kind']] += 1

    for p in d.get('papers', []):
        title = clean(p.get('title'))
        if not title:
            continue
        talk = by_title.get(norm(title))
        if talk and talk['kind'].endswith('talk'):
            # already on the schedule as a talk: one row, with the paper's authors and link
            if clean(p.get('authors')) and len(talk['authors']) < 3:
                talk['authors'] = people(p['authors'])
            if clean(p.get('url')) and talk['url'] == fallback:
                talk['url'] = clean(p['url'])
            continue
        if norm(title) in by_title and by_title[norm(title)]['kind'].endswith('paper'):
            continue   # listed twice
        ses = clean(p.get('session'))
        slot = next((x for x in posters if ses and norm(ses) in (norm(x['session']), norm(x['title']))), None) or (posters[0] if posters else None)
        award = clean(p.get('award'))
        row = dict(base, id=new_id(p.get('id'), title), kind=f"{r['kind']} paper",
                   time=slot['time'] if slot else r['time'], part=slot['part'] if slot else r['part'],
                   session=ses or (slot['session'] if slot else 'Accepted papers'), title=title, authors=people(p.get('authors')),
                   url=clean(p.get('url')) or clean(d.get('papers_source')) or fallback,
                   oral=award[:1].upper() + award[1:] if award else '')
        kids.append(row)
        by_title[norm(title)] = row
        stats[row['kind']] += 1
    out.extend(kids)
    events.append(dict(id=r['id'], site=site, source=clean(d.get('source')) if kids else '',
                       schedule_url=clean(d.get('schedule_source')) if kids else '', retrieved=clean(d.get('retrieved')) if kids else '',
                       inside=len(kids)))
    stats['events with details' if kids else 'events without details'] += 1

ids = collections.Counter(r['id'] for r in out)
assert max(ids.values()) == 1, [k for k, v in ids.items() if v > 1][:5]
with open(OUT, 'w', newline='') as f:
    w = csv.DictWriter(f, COLS, lineterminator='\r\n')
    w.writeheader()
    w.writerows(out)
with open(EVENTS, 'w', newline='') as f:
    w = csv.DictWriter(f, ['id', 'site', 'source', 'schedule_url', 'retrieved', 'inside'], lineterminator='\r\n')
    w.writeheader()
    w.writerows(events)
print(len(out), 'rows ->', OUT)
for k, v in sorted(stats.items()):
    print(f'{v:6d}  {k}')
for p in problems:
    print('check:', p)
