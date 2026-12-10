"""Step 5: build the post-conference summary pages' data.

Input:   summaries/<topic>.json (the written summary: sections, groups, a note per paper),
         ../public/data/program.csv, ../public/data/stars.csv
Output:  ../public/data/summaries/<topic>.json   (the summary plus each paper's title, type, day, authors, link, stars)
         ../public/data/summaries/index.json     (the list of topics, in the order of ORDER below; this is the tab bar)

Needs no raw inputs. It stops with a message if a summary names an id that is not in the program,
lists a paper twice, or cites ([[id|label]]) a paper that it does not list.
"""
import csv, json, re, sys
from paths import HERE, OUT

SRC = HERE / "summaries"
DEST = OUT.parent / "summaries"
ORDER = ["rlvr", "interpretability", "judges"]   # tab order; topics not named here follow alphabetically
PAPER_KINDS = ("Poster", "Spotlight", "Oral")
CITE = re.compile(r"\[\[([^|\]]+)\|([^\]]+)\]\]")


def texts(topic):
    """Every piece of prose in a summary that may hold [[id|label]] citations."""
    yield from topic["takeaways"]
    for s in topic["sections"]:
        yield s["intro"]
        for g in s["groups"]:
            yield g["text"]
    for g in topic["gaps"]:
        yield from (g["problem"], g["evidence"], g["fixes"])


def build(path, rows, stars):
    topic = json.load(open(path, encoding="utf-8"))
    errors, papers = [], {}
    for s in topic["sections"]:
        for g in s["groups"]:
            for p in g["papers"]:
                pid = p["id"]
                r = rows.get(pid)
                if not r:
                    errors.append(f"{pid}: not in program.csv")
                    continue
                if pid in papers:
                    errors.append(f"{pid}: listed twice")
                # a paper with no abstract in the public list was placed from its title alone
                title_only = r["track"] == "Not in paper list" or r["kind"] not in PAPER_KINDS
                papers[pid] = {
                    "title": r["title"], "kind": r["kind"], "day": r["day"], "session": r["session"],
                    "authors": r["authors"], "url": r["url"], "section": s["id"],
                    **({"titleOnly": True} if title_only else {}),
                    **({"stars": stars[pid]} if pid in stars else {}),
                }
    for t in texts(topic):
        for pid, _ in CITE.findall(t):
            if pid not in papers:
                errors.append(f"{pid}: cited in the text but not listed under any group")
    if errors:
        sys.exit(f"{path.name}:\n  " + "\n  ".join(errors))
    topic["papers"] = papers
    with open(DEST / f"{topic['slug']}.json", "w", encoding="utf-8") as f:
        json.dump(topic, f, ensure_ascii=False, separators=(",", ":"))
    n_read = sum(1 for p in papers.values() if not p.get("titleOnly"))
    print(f"{topic['slug']}: {len(papers)} items, {n_read} read from the abstract, {len(papers) - n_read} placed from the title", file=sys.stderr)
    return {"slug": topic["slug"], "tab": topic["tab"], "title": topic["title"], "question": topic["question"], "count": len(papers)}


def main():
    rows = {r["id"]: r for r in csv.DictReader(open(OUT, encoding="utf-8"))}
    stars = {r["id"]: {"n": int(r["stars"]), "sources": r["sources"]}
             for r in csv.DictReader(open(OUT.parent / "stars.csv", encoding="utf-8"))}
    DEST.mkdir(exist_ok=True)
    files = sorted(SRC.glob("*.json"), key=lambda p: (ORDER.index(p.stem) if p.stem in ORDER else len(ORDER), p.stem))
    index = [build(p, rows, stars) for p in files]
    with open(DEST / "index.json", "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
