"""
Pompes réelles relevées sur les traces de la base, pour le site (dossier data/pompes/) :
  freq.u8        carte de fréquence à 300 m : log du rapport (densité de spirales / densité de passage en plané), lissé
                 sur 500 m et ramené vers 0 là où peu de planeurs sont passés ; octet = 128 + 40 × log
  passages.u8    connaissance du secteur : 0 (jamais survolé) à 255 (bien connu)
  spirales.i16   une spirale par ligne de NC entiers (voir COLS), positions en 1e-4 degré relatives au coin nord-ouest
  index.json     format et dates
    python tools/build_pompes.py [plis]     (plis : écrit aussi calib/plis/freq-k.u8, cartes sans les jours du pli k)
"""
import json, os, sys
import numpy as np
from scipy.ndimage import gaussian_filter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(ROOT, "calib", "igc", "banc2")
OUT = os.path.join(ROOT, "data", "pompes")
SIG, PRIOR, C, GAIN = 500.0, 3.0, 2, 150
COLS = ["lat", "lon", "base", "sommet", "latHaut", "lonHaut", "vz100", "heure10", "jour", "rayon"]


def folds(dates, n=10):
    """Pli d'un jour : hachage stable de la date (le même calcul est fait dans calib/banc2w.js)."""
    return {d: sum(int(c) * k for c, k in zip(d.replace("-", ""), (7, 3, 1, 9, 7, 3, 1, 9))) % n for d in dates}


def main():
    m = json.load(open(os.path.join(ROOT, "data", "meta.json"), encoding="utf-8"))
    nx, ny, dx = m["nx"], m["ny"], m["dx"]
    gx, gy = nx // C, ny // C
    S = [s for s in json.load(open(os.path.join(B, "base-spirales.json"), encoding="utf-8")) if s["gain"] >= GAIN]
    pts = json.load(open(os.path.join(B, "base-plane.json"), encoding="utf-8"))
    head = json.load(open(os.path.join(B, "base-tete.json"), encoding="utf-8"))
    day = {i: h["date"] for h in head["heures"] for i in h["ids"]}
    G = [p for p in pts["pts"] if p[0] in day]
    cell = lambda la, lo: (np.clip(((m["north"] - np.array(la)) / (m["north"] - m["south"]) * ny / C).astype(int), 0, gy - 1),
                           np.clip(((np.array(lo) - m["west"]) / (m["east"] - m["west"]) * nx / C).astype(int), 0, gx - 1))
    sj, si = cell([s["lat"] for s in S], [s["lon"] for s in S])
    gj, gi = cell([p[2] for p in G], [p[3] for p in G])
    sd, gd = np.array([s["date"] for s in S]), np.array([day[p[0]] for p in G])

    def freq(ks, kg):
        s = SIG / (dx * C)
        a, b = np.zeros((gy, gx)), np.zeros((gy, gx))
        np.add.at(a, (sj[ks], si[ks]), 1); np.add.at(b, (gj[kg], gi[kg]), 1)
        r = a.sum() / b.sum(); a, b = gaussian_filter(a, s), gaussian_filter(b, s); k = PRIOR / (2 * np.pi * s * s)
        return np.log((a / r + k) / (b + k)), b / (b + k)
    enc = lambda f: np.clip(np.round(128 + 40 * f), 0, 255).astype(np.uint8)
    if len(sys.argv) > 1:
        d = os.path.join(ROOT, "calib", "plis"); os.makedirs(d, exist_ok=True)
        f = folds(set(sd) | set(gd)); fs, fg = np.array([f[x] for x in sd]), np.array([f[x] for x in gd])
        for k in range(10): enc(freq(fs != k, fg != k)[0]).tofile(os.path.join(d, f"freq-{k}.u8"))
        print("plis :", [int((fs == k).sum()) for k in range(10)])
    os.makedirs(OUT, exist_ok=True)
    f, known = freq(slice(None), slice(None))
    enc(f).tofile(os.path.join(OUT, "freq.u8")); np.round(known * 255).astype(np.uint8).tofile(os.path.join(OUT, "passages.u8"))
    days = sorted(set(sd)); di = {d: k for k, d in enumerate(days)}; q = lambda x: int(round(x))
    rows = [[q((m["north"] - s["lat"]) * 1e4), q((s["lon"] - m["west"]) * 1e4), q(s["base"]), q(s["top"]), q((m["north"] - s["latTop"]) * 1e4), q((s["lonTop"] - m["west"]) * 1e4),
             q(100 * s["avg"]), q(10 * s["h"]), di[s["date"]], q(min(400, s["radius"]))] for s in S]
    np.array(rows, "<i2").tofile(os.path.join(OUT, "spirales.i16"))
    json.dump({"nx": gx, "ny": gy, "maille": dx * C, "cols": COLS, "jours": days, "n": len(rows), "passages": len(G), "vols": len({s["fichier"] for s in S})},
              open(os.path.join(OUT, "index.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    for n in sorted(os.listdir(OUT)): print(n, os.path.getsize(os.path.join(OUT, n)) // 1024, "ko")
    print(len(rows), "spirales ;", len(G), "passages ; log du rapport : max", f.max().round(2), "min", f.min().round(2), "; mailles connues à plus de 50 % :", (known > .5).mean().round(3))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
