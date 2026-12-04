"""Scores a title and abstract against topic_rules.py and returns the best (area, subtopic)."""
import re
from topic_rules import T
C=[]
for t,s,ps in T:
    C.append((t,s,[(re.compile(p.lstrip('~'),re.I), p.startswith('~')) for p in ps]))
W={"Data, Benchmarks & Evaluation":0.6}
def assign(title, abstract=''):
    best=None; bs=0
    for t,s,ps in C:
        sc=0
        for p,tonly in ps:
            sc+=3*len(p.findall(title))
            if not tonly: sc+=min(len(p.findall(abstract)),3)
            else: sc+=0.3*min(len(p.findall(abstract)),3)
        sc*=W.get(t,1)
        if sc>bs: bs=sc; best=(t,s)
    return (best if bs>=0.9 else ("Other ML","General / uncategorized")), bs
