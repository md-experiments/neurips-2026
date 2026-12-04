"""Step 1: read the saved NeurIPS calendar page and list every agenda box with the items inside it.

Input:  raw/calendar.html  (the Sydney calendar page from neurips.cc, saved as HTML)
Output: work/cal.json
"""
import re, json, collections
from bs4 import BeautifulSoup
from paths import RAW, WORK
h=open(RAW/'calendar.html').read()
s=BeautifulSoup(h,'html.parser')
def txt(e): return re.sub(r'\s+',' ',e.get_text(' ',strip=True)).strip() if e else ''
def room(e):
    c=[x for x in e.get('class',[]) if x.startswith('room-')]
    return c[0][5:] if c else ''
out=[]
for day in s.select('div.container2'):
    dcls=[c for c in day['class'] if c.startswith('day-')][0]
    # header text
    hdr=day.find(class_=re.compile('daytitle|dayname|header')) 
    dlabel=None
    for tb in day.select('div.timebox'):
        t=txt(tb.find(class_='time'))
        for ev in tb.find_all('div',recursive=False):
            cl=ev.get('class',[])
            if 'time' in cl: continue
            if 'eventsession' in cl:
                a=ev.select_one('.title-style a')
                out.append(dict(day=dcls,time=t,type=txt(ev.select_one('.hdr-style')).rstrip(':'),title=txt(a),url=a['href'] if a else '',end=txt(ev.select_one('.end-time')),room=room(ev),items=[]))
            else:
                a=ev.select_one('.sessiontitle a')
                st=txt(ev.select_one('.sessiontime'))
                title=txt(a).replace(st,'').strip() if a else txt(ev)[:80]
                items=[]
                for b in ev.select('.eventblock'):
                    sh=txt(b.select_one('.subevent-header'))
                    for c in b.select('.content'):
                        la=c.find('a')
                        items.append(dict(kind=sh,cls=' '.join(c.get('class',[])),title=txt(c),url=la['href'] if la else ''))
                out.append(dict(day=dcls,time=t,type=' '.join(cl),title=title,url=a['href'] if a else '',end=st,room=room(ev),items=items))
# day labels
labels=[txt(x) for x in s.select('.days, .gcol.days') ]
print(labels[:10])
json.dump(out,open(WORK/'cal.json','w'))
c=collections.Counter((o['day'],o['type']) for o in out)
for k,v in sorted(c.items()): print(v,k)
print(len(out), sum(len(o['items']) for o in out))
