#!/usr/bin/env python3
"""research/market.json из уже размеченных строк вакансий (research/vacancies.tsv: компания~id | название | компания | города | зарплата | навыки | отрасли | английский | лет | бронь).

Разметка сделана регулярками из analyze.py прямо на странице DOU, полные тексты вакансий не сохранялись.
"""
import json, re
from collections import Counter
from pathlib import Path
HERE = Path(__file__).parent
ns = {"__file__": str(HERE / "analyze.py")}
exec((HERE / "analyze.py").read_text().replace("\nmain()\n", "\n"), ns)
rows = [l.split("\t") for l in (HERE / "vacancies.tsv").read_text().splitlines()]
n = len(rows)
lvl = [next((l for l, rx in ns["LEVELS"] if re.search(rx, r[1], re.I)), "Не указан в названии") for r in rows]
sk = [set(r[5].split()) for r in rows]
groups = [{"group": g, "skills": sorted(({"id": i, "name": nm, "count": sum(i in s for s in sk), "share": round(sum(i in s for s in sk) * 100 / n),
           "junior": sum(i in s and l.startswith("Junior") for s, l in zip(sk, lvl))} for i, (nm, _) in d.items()), key=lambda x: -x["count"])} for g, d in ns["SKILLS"].items()]
dom, eng = list(ns["DOMAINS"]), [e for e, _ in ns["ENGLISH"]]
url = lambda s: "https://jobs.dou.ua/companies/{}/vacancies/{}/".format(*s.split("~"))
years = Counter("не указан" if r[8] == "0" else r[8] for r in rows)
out = {"source": "https://jobs.dou.ua/vacancies/?category=Embedded", "collected": "2026-12-22", "total": n, "listed": 165, "stopped": "", "groups": groups,
       "levels": Counter(lvl).most_common(), "english": Counter("не указан" if r[7] == "-1" else eng[int(r[7])] for r in rows).most_common(),
       "years": sorted(years.items(), key=lambda x: (not x[0].isdigit(), int(x[0]) if x[0].isdigit() else 0)),
       "domains": sorted(((d, sum(str(i) in r[6] for r in rows)) for i, d in enumerate(dom)), key=lambda x: -x[1]),
       "remote": sum("віддалено" in r[3] for r in rows), "reservation": sum(r[9] == "1" for r in rows),
       "cities": Counter(c.strip() for r in rows for c in r[3].split(",") if c.strip()).most_common(12),
       "salaries": [{"title": r[1], "company": r[2], "salary": r[4], "level": l} for r, l in zip(rows, lvl) if r[4]],
       "vacancies": [{"title": r[1], "company": r[2], "cities": r[3], "url": url(r[0]), "level": l, "salary": r[4], "skills": [i for d in ns["SKILLS"].values() for i in d if i in s]} for r, l, s in zip(rows, lvl, sk)]}
json.dump(out, open(HERE / "market.json", "w"), ensure_ascii=False, indent=1)
for g in groups: print(g["group"] + ": " + ", ".join(f'{s["name"]} {s["share"]}%' for s in g["skills"]))
for k in ("levels", "english", "years", "domains", "cities", "remote", "reservation"): print(k, out[k])
