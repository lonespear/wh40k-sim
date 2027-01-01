"""Game-for-game comparison of two matchup dumps that used the same seeds.
   usage: python3 tools/paired.py base.json variant.json   (two --dump files from tools/matchup.js, same seeds)
   Reports side B's view: how much better B did with the variant, as a mean paired difference with a 95% interval."""
import json, math, sys
def rows(path):
    d = json.load(open(path)); d = d if isinstance(d, list) else [d]
    out = {}
    for m in d:
        for r in m.get('games', []): out[(m['a'], m['b'], r['i'])] = r
    return out
a, b = rows(sys.argv[1]), rows(sys.argv[2])
keys = sorted(set(a) & set(b))
def summarise(name, f):
    d = [f(b[k]) - f(a[k]) for k in keys]; n = len(d)
    m = sum(d) / n; sd = math.sqrt(sum((x - m) ** 2 for x in d) / (n - 1)) if n > 1 else 0
    t = 2.0 if n >= 60 else 2.05 if n >= 30 else 2.2            # t quantile, close enough for a planning read
    h = t * sd / math.sqrt(n)
    base = sum(f(a[k]) for k in keys) / n; var = sum(f(b[k]) for k in keys) / n
    print(f"{name:34s} base {base:7.2f}  variant {var:7.2f}  paired diff {m:+6.2f}  95% [{m-h:+.2f}, {m+h:+.2f}]  (n={n})")
print(f"{len(keys)} games on the same seeds and boards")
summarise("B's VP", lambda r: r['vpB'])
summarise("A's VP", lambda r: r['vpA'])
summarise("VP margin for B (B minus A)", lambda r: r['vpB'] - r['vpA'])
summarise("B's units left", lambda r: r['leftB'])
summarise("A's units left", lambda r: r['leftA'])
summarise("B wins (1/0)", lambda r: 1.0 if r['vpB'] > r['vpA'] else 0.0)
