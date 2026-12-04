"""Step 2: turn the calendar into one row per paper, talk or event, with schedule, topic area and subtopic
(keyword rules) and a theme (clusters inside each subtopic).

Inputs:  work/cal.json, raw/nips2026.json (Paper Copilot paper list: authors, track, status, abstracts)
Output:  work/program_topics.json
"""
import json, re, collections, numpy as np, unicodedata
from paths import RAW, WORK, HERE
from topic_assign import assign
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.cluster import KMeans
cal=json.load(open(WORK/'cal.json'))
pc=json.load(open(RAW/'nips2026.json'))
pcid={x['site'].rsplit('/',1)[-1]:x for x in pc}
DAYS={f'day-{i}':d for i,d in enumerate(['Sat Dec 5','Sun Dec 6','Mon Dec 7','Tue Dec 8','Wed Dec 9','Thu Dec 10','Fri Dec 11','Sat Dec 12'],1)}
def norm(t): 
    t=unicodedata.normalize('NFKD',t).lower().replace('’',"'")
    return re.sub(r'[^a-z0-9]+',' ',t).strip()
def hm(s, pm_hint=None):
    s=s.strip().lower().replace('.','')
    if s=='noon': return 12,0
    m=re.match(r'(\d+)(?::(\d+))?\s*(am|pm)?',s)
    h=int(m.group(1)); mi=int(m.group(2) or 0); ap=m.group(3)
    if ap=='pm' and h!=12: h+=12
    if ap is None and pm_hint is not None and h<pm_hint: h+=12
    return h,mi
def fmt(h,m): return f'{h:02d}:{m:02d}'
def when(o):
    sh,sm=hm(o['time'])
    e=o['end']
    m=re.search(r'ends ([\d:]+ ?[AP]M)',e)
    if m: eh,em=hm(m.group(1))
    else:
        m=re.search(r'\[[\d:]+-([\d:]+)\]',e); eh,em=hm(m.group(1),pm_hint=sh if sh<12 else sh-0) if m else (sh+1,sm)
        if eh<sh: eh+=12
    return sh,sm,eh,em
def part(sh,eh):
    if eh-sh>=6: return 'All day'
    return 'Morning' if sh<12 else ('Afternoon' if sh<17 else 'Evening')
def roomname(r): 
    r=r.replace('-',' ').title()
    r=re.sub(r'\bC(\d)(\d)\b',r'C\1.\2',r); r=re.sub(r'\bE(\d)(\d)\b',r'E\1.\2',r)
    return r.replace('Icc','ICC').replace('Tiktok','TikTok')
rows=[]; notes=collections.Counter()
def add(**r): rows.append(r)
seen_titles=set()
COMMUNITY={'Affinity Event':'Affinity events','Affinity Poster Session':'Affinity events','Social':'Socials','Town Hall':'Talks, awards & town hall',
 'Award':'Talks, awards & town hall','Test Of Time':'Talks, awards & town hall','Talk':'Talks, awards & town hall','Remarks':'Talks, awards & town hall','Reception':'Socials'}
KIND={'Expo Talk Panel':'Expo talk panel','Expo Demonstration':'Expo demo','Expo Workshop':'Expo workshop','Sydney Invited Talk':'Invited talk','Competition':'Competition',
 'Workshop':'Workshop','Tutorial':'Tutorial'}
# oral titles -> (session obj, talk time)
oral_map={}
for o in cal:
    if o['title'].startswith('Orals '):
        for it in o['items']:
            m=re.match(r'\[([\d:]+)\]\s*(.*)',it['title']); oral_map[norm(m.group(2))]=(o,m.group(1),m.group(2))
used_oral=set()
for o in cal:
    d=DAYS[o['day']]; t=o['type']; title=o['title']
    if t in ('Break','') : continue
    if title.startswith('Sydney Poster Session'):
        sh,sm,eh,em=when(o); n=title.split()[-1]
        for it in o['items']:
            pid=it['url'].rsplit('/',1)[-1]; x=pcid.get(pid)
            ptitle=it['title']
            kind='Poster'; track='Not in paper list'; authors=''; country=''; abstract=''
            if x:
                kind=x['status']; track={'main':'Main','Evaluations & Datasets':'Evaluations & Datasets','Position':'Position'}[x['track']]
                au=x['author'].split(';'); authors=', '.join(au[:6])+(f' +{len(au)-6}' if len(au)>6 else '')
                c=[c for c in x.get('aff_country_unique','').split(';') if c]; country=c[0] if c else ''
                abstract=x['abstract']
                if norm(x['title'])!=norm(ptitle): notes['title_updated_in_calendar']+=1
                if x['session']!=title: notes['session_corrected']+=1
            else: notes['not_in_paper_list']+=1
            r=dict(id=pid,title=ptitle,kind=kind,track=track,day=d,time=f'{fmt(sh,sm)}–{fmt(eh,em)}',part=part(sh,eh),session=f'Poster session {n}',room=roomname(o['room']) or 'Hall 1-4',
                   authors=authors,country=country,url=it['url'],_abs=abstract,oral='',box=o['url'].rstrip('/').rsplit('/',1)[-1],boxtitle=title)
            k=norm(ptitle)
            if k in oral_map:
                so,tt,_=oral_map[k]; used_oral.add(k)
                h,mi=hm(tt,pm_hint=12); 
                r.update(kind='Oral',oral=f"{so['title']} · talk {DAYS[so['day']]} {fmt(h,mi)}; poster in Poster session {n}",
                         day=DAYS[so['day']],time=f'{fmt(h,mi)}–{fmt(h,mi+15) if mi<45 else fmt(h+1,mi-45)}',part='Afternoon',room=roomname(so['room']),session=so['title'].split(' ',2)[0]+' '+so['title'].split(' ',2)[1],box=so['url'].rstrip('/').rsplit('/',1)[-1],boxtitle=so['title'])
                if x and x['status']!='Oral': notes['oral_status_from_calendar']+=1
            elif kind=='Oral': r['kind']='Spotlight' if False else 'Oral'; notes['pc_oral_no_slot']+=1
            add(**r)
        continue
    if title.startswith('Orals '): continue
    sh,sm,eh,em=when(o)
    base=dict(day=d,time=f'{fmt(sh,sm)}–{fmt(eh,em)}',part=part(sh,eh),room=roomname(o['room']),authors='',country='',url=o['url'],_abs='',oral='',box=o['url'].rstrip('/').rsplit('/',1)[-1] or norm(title)[:40],boxtitle=title)
    if t in KIND:
        key=(t,norm(title))
        if key in seen_titles: notes['dup_'+t]+=1; continue
        seen_titles.add(key)
        add(id=o['url'].rstrip('/').rsplit('/',1)[-1] or norm(title)[:40],title=title,kind=KIND[t],track=KIND[t],session=KIND[t]+'s',**base); continue
    if t in COMMUNITY:
        add(id=o['url'].rstrip('/').rsplit('/',1)[-1],title=title,kind='Community',track='Community',session=t,l1f='Community & Events',l2f=COMMUNITY[t],**base); continue
    if title.startswith('Creative AI Panel'):
        add(id=o['url'].rstrip('/').rsplit('/',1)[-1],title=title,kind='Creative AI',track='Creative AI',session='Creative AI',**base); continue
    if 'creative-ai' in t or 'education-track' in t or 'reproducibility' in t:
        k={'c':'Creative AI','e':'Education track','r':'Reproducibility (MLRC)'}[[c for c in 'cer' if t.startswith({'c':'creative','e':'education','r':'reproduc'}[c])][0]]
        seen=set()
        for it in o['items']:
            m=re.match(r'\[([\d:]+)\]\s*(.*)',it['title']); tt,nm=(m.group(1),m.group(2)) if m else (None,it['title'])
            if re.search(r'opening remarks|closing remarks|icebreaker|break$|lunch|lightning talks|prizegiving|title tbd|poster session',nm,re.I): continue
            if norm(nm) in seen: notes['dup_'+k]+=1; continue
            seen.add(norm(nm))
            b=dict(base); 
            b['url']=o['url']
            add(id=f"{k[:3].lower()}-{len(rows)}",title=nm,kind=k,track=k,session=title,**b)
        continue
    notes['skipped_'+t]+=1
notes['orals_in_calendar']=len(oral_map); notes['oral_titles_unmatched']=len(set(oral_map)-used_oral)
print([oral_map[k][2] for k in set(oral_map)-used_oral])
ov=json.load(open(HERE/'topic_overrides.json'))
ovn={norm(k):v for k,v in ov.items()}
for r in rows:
    if 'l1f' in r: r['l1'],r['l2']=r.pop('l1f'),r.pop('l2f'); continue
    if norm(r['title']) in ovn: r['l1'],r['l2']=ovn[norm(r['title'])]; continue
    (a,b),_=assign(r['title'],r['_abs'] or r['title']); r['l1'],r['l2']=a,b
for r in rows:
    if r['kind']=='Creative AI' and r['l1']=='Other ML': r['l1'],r['l2']='Community & Events','Creative AI'
    if r['l1']=='Other ML' and r['kind'] not in ('Poster','Spotlight','Oral'): r['l1'],r['l2']='Community & Events','Other events'
    if r['l1']=='Other ML': r['l1'],r['l2']='Other / unclassified','Not matched to a topic'
# level 3
txt=[(r['title']+' ')*2+r['_abs'] for r in rows]
vec=TfidfVectorizer(ngram_range=(1,2),min_df=2,max_df=0.3,sublinear_tf=True,stop_words='english',token_pattern=r'(?u)\b[a-zA-Z][a-zA-Z0-9\-]+\b')
X=vec.fit_transform(txt); terms=np.array(vec.get_feature_names_out())
BAD=set('mathsf mathbb mathcal mathrm frac textbf emph model models learning method methods propose proposed paper approach results based show large language llm llms data task tasks performance using framework neural network networks new novel existing'.split())
groups=collections.defaultdict(list)
for i,r in enumerate(rows): groups[(r['l1'],r['l2'])].append(i)
for g,idx in groups.items():
    n=len(idx)
    if n<30 or g[0]=='Community & Events':
        for i in idx: rows[i]['l3']='(all '+g[1]+')'
        continue
    k=int(min(8,max(2,round(n/40))))
    km=KMeans(n_clusters=k,n_init=10,random_state=0).fit(X[idx])
    gm=np.asarray(X[idx].mean(axis=0)).ravel(); used=set(); labels={}
    for c in range(k):
        m=[idx[j] for j in range(n) if km.labels_[j]==c]
        cm=np.asarray(X[m].mean(axis=0)).ravel(); top=[]
        for t in terms[np.argsort(-(cm-0.5*gm))]:
            if t in BAD or any(t in u or u in t for u in top): continue
            top.append(t)
            if len(top)==3: break
        lab=' · '.join(top)
        while lab in used: lab+=' ′'
        used.add(lab); labels[c]=lab
    for j,i in enumerate(idx): rows[i]['l3']=labels[km.labels_[j]]
for r in rows: r.pop('_abs')
ids=collections.Counter(r['id'] for r in rows); print('dup ids',[k for k,v in ids.items() if v>1][:10])
json.dump(rows,open(WORK/'program_topics.json','w'))
print(len(rows)); print(collections.Counter(r['kind'] for r in rows)); print('boxes',len(set(r['box'] for r in rows))); print(dict(notes))
print(collections.Counter((r['day'],r['part']) for r in rows))
print(collections.Counter(r['l1'] for r in rows).most_common())
