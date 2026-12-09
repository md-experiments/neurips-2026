"""Step 4: star the papers that outside shortlists picked.

Input:   shortlists.json, ../public/data/program.csv
Output:  ../public/data/stars.csv   (id, stars, sources)

A paper is starred when Latent Space (swyx) or alphaXiv picked it, or when two or more sources did.
Its stars are the number of sources that picked it. Papers not in the Sydney program are skipped.
"""
import csv, json, re, sys
from paths import HERE, OUT

ALWAYS = {"LS", "AX"}   # one of these is enough for a star


def norm(s):
    return re.sub(r"[^a-z0-9π.]+", " ", s.lower()).strip()


def main():
    rows = list(csv.DictReader(open(OUT, encoding="utf-8")))
    papers = [(norm(r["title"]), r) for r in rows if r["kind"] in ("Poster", "Spotlight", "Oral")]
    spec = json.load(open(HERE / "shortlists.json", encoding="utf-8"))
    lists, renamed = spec["sources"], spec["renamed"]
    picked, missing, unclear = {}, [], []
    for key, src in lists.items():
        for title in src["titles"]:
            t = norm(renamed.get(title, title))
            # the listed title is the paper's title, or its leading part up to a word break
            hits = [r for n, r in papers if n == t or n.startswith(t + " ")]
            if len(hits) != 1:
                (unclear if hits else missing).append((key, title, [h["title"] for h in hits]))
                continue
            picked.setdefault(hits[0]["id"], []).append(key)
    out = []
    for pid, keys in picked.items():
        if len(keys) >= 2 or ALWAYS & set(keys):
            out.append((pid, len(keys), "; ".join(lists[k]["name"] for k in keys)))
    out.sort(key=lambda r: (-r[1], int(r[0])))
    with open(OUT.parent / "stars.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "stars", "sources"])
        w.writerows(out)
    print(f"{len(out)} starred of {len(picked)} matched", file=sys.stderr)
    for key, title, hits in unclear:
        print(f"  several matches, skipped: [{key}] {title}: {hits}", file=sys.stderr)
    for key, title, _ in missing:
        print(f"  not in the Sydney program: [{key}] {title}", file=sys.stderr)


if __name__ == "__main__":
    main()
