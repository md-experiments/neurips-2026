"""Step 6: read the neurips.cc page of every workshop and competition and keep what it shows:
organisers, the event's own website and, where the page shows one, the schedule (talks, panels, poster
sessions and the papers inside them).

Signed out, neurips.cc shows the schedule of a competition but not of a workshop ("Log in and register to
view live content"). A workshop page saved while signed in has the same schedule table, so putting such a
page in raw/events/ gives that workshop its official schedule too.

Inputs:  ../public/data/program.csv (which events), raw/events/<id>.html (downloaded here when missing)
Output:  details/<id>.json  (see README.md, "Inside workshops and competitions")

A details file whose "source" is "workshop website" was written from the workshop's own site. This step only
adds organisers and the website link to it, unless the saved neurips.cc page now shows a schedule, which then
replaces it.
"""
import csv, json, re, sys, time, urllib.request
from bs4 import BeautifulSoup
from paths import RAW, HERE, OUT

PAGES = RAW / 'events'
DETAILS = HERE / 'details'
PAGES.mkdir(parents=True, exist_ok=True)
DETAILS.mkdir(exist_ok=True)
TODAY = time.strftime('%Y-%m-%d')


def txt(e):
    return re.sub(r'\s+', ' ', e.get_text(' ', strip=True)).strip() if e else ''


def hhmm(s):
    m = re.match(r'(\d+):(\d+)\s*([AP]M)', s.strip(), re.I)
    if not m:
        return ''
    h, mi, ap = int(m.group(1)), int(m.group(2)), m.group(3).upper()
    if ap == 'PM' and h != 12:
        h += 12
    if ap == 'AM' and h == 12:
        h = 0
    return f'{h:02d}:{mi:02d}'


def item_type(title, badge=''):
    t = (badge + ' ' + title).lower()
    if re.search(r'\b(coffee|lunch|break|tea)\b', t):
        return 'break'
    if re.search(r'poster', t):
        return 'posters'
    if re.search(r'\b(panel|debate|fireside|discussion|breakout|q\s*&\s*a)\b', t):
        return 'panel'
    if re.search(r'\b(welcome|opening|closing|remarks|award|ceremony|wrap[- ]?up|introduction)\b', t):
        return 'other'
    return 'talk'


def link(a):
    h = a.get('href', '') if a else ''
    return 'https://neurips.cc' + h if h.startswith('/') else h


def parse(html):
    """What one event page shows. `schedule` is None when the page hides it or has none."""
    s = BeautifulSoup(html, 'html.parser')
    m = s.find('main') or s
    buttons = [a.get('href', '') for a in m.select('.action-buttons a')]
    site = [h for h in buttons if h.startswith('http') and 'openreview.net' not in h]
    organizers = [x.strip() for x in txt(m.select_one('.event-organizers')).split('⋅') if x.strip()]
    rows = m.select('tr.schedule-row')
    if not rows:
        return organizers, (site[0] if site else ''), None
    items, papers = [], []
    for r in rows:
        a = r.select_one('.schedule-event-name a')
        name = txt(r.select_one('.schedule-event-name'))
        start = hhmm(txt(r.select_one('.schedule-time')))
        who = ', '.join(x.strip() for x in txt(r.select_one('.schedule-authors')).split('⋅') if x.strip())
        out = r.select_one('.schedule-abstract-link a')
        nid = (a.get('href', '').rstrip('/').rsplit('/', 1)[-1] if a else '')
        badge = txt(r.select_one('.schedule-event-type'))
        if name.startswith('→') or not start:
            # a paper listed under the row before it (a poster session, or a block of talks)
            title = name.lstrip('→ ').strip()
            papers.append(dict(id=nid, title=title, authors=who, url=link(a), link=link(out),
                               session=items[-1]['title'] if items else '', award=''))
            continue
        t = item_type(name, badge)
        items.append(dict(id=nid, start=start, end='', type=t, title=name, speakers=who, url=link(a), link=link(out),
                          session={'posters': name, 'panel': 'Panel', 'break': 'Break'}.get(t, badge or ('Talk' if t == 'talk' else name))))
    for a, b in zip(items, items[1:]):
        a['end'] = b['start']
    return organizers, (site[0] if site else ''), dict(items=items, papers=papers)


events = [r for r in csv.DictReader(open(OUT)) if r['kind'] in ('Workshop', 'Competition')]
shown = hidden = 0
for ev in events:
    page = PAGES / f"{ev['id']}.html"
    if not page.exists():
        req = urllib.request.Request(ev['url'], headers={'User-Agent': 'Mozilla/5.0'})
        try:
            page.write_bytes(urllib.request.urlopen(req, timeout=60).read())
        except Exception as e:  # keep going: the other events still get their details
            print('could not download', ev['url'], e, file=sys.stderr)
            continue
        time.sleep(1)
    organizers, site, sched = parse(page.read_text(errors='replace'))
    f = DETAILS / f"{ev['id']}.json"
    d = json.load(open(f)) if f.exists() else dict(id=ev['id'], title=ev['title'], items=[], papers=[], notes='')
    d['id'], d['title'] = ev['id'], ev['title']
    d['organizers'] = organizers
    d['website'] = d.get('website') or site
    if sched:
        shown += 1
        d.update(source='neurips.cc', schedule_source=ev['url'], papers_source=ev['url'] if sched['papers'] else '',
                 retrieved=d.get('retrieved', TODAY) if d.get('source') == 'neurips.cc' else TODAY,
                 items=sched['items'], papers=sched['papers'], notes='')
    else:
        hidden += 1
        d.setdefault('source', 'workshop website' if d.get('items') or d.get('papers') else '')
    keys = ['id', 'title', 'website', 'organizers', 'source', 'schedule_source', 'papers_source', 'retrieved', 'notes', 'items', 'papers']
    d = {k: d.get(k, '') for k in keys} | {k: v for k, v in d.items() if k not in keys}
    json.dump(d, open(f, 'w'), ensure_ascii=False, indent=1)
print(len(events), 'events;', shown, 'pages show a schedule,', hidden, 'do not')
