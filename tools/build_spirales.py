"""
Vraies traces de spirales pour la vue 3D des pompes : data/pompes/t-<ti>-<tj>.bin, une par tuile de relief (64 mailles).
Int16 ; pour chaque spirale : [n, jour, 10 x heure, 100 x vario moyen, base, sommet, x0, y0] puis n fois [dt (s x 10), dx, dy, z],
x vers l'est et y vers le sud en mètres (maille de 150 m) depuis le coin nord-ouest de la tuile, dx et dy d'un point au suivant.
Ajoute aussi un demi-tour avant et après. Met à jour les altitudes de spirales.i16.   python tools/build_spirales.py
"""
import json, os
import numpy as np
SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(SITE, "data", "pompes")
m = json.load(open(os.path.join(SITE, "data", "meta.json"), encoding="utf-8")); I = json.load(open(os.path.join(OUT, "index.json"), encoding="utf-8"))
S = [s for s in json.load(open(os.path.join(SITE, "calib", "igc", "banc2", "base-spirales.json"), encoding="utf-8")) if s["gain"] >= 150]
R = np.fromfile(os.path.join(OUT, "spirales.i16"), "<i2").reshape(-1, len(I["cols"])).copy(); assert len(R) == len(S)
J = {d: k for k, d in enumerate(I["jours"])}; C, T, no, dz = {}, {}, 0, []
PX, PY = m["dx"] * m["nx"] / (m["east"] - m["west"]), m["dx"] * m["ny"] / (m["north"] - m["south"]); NT = 64 * m["dx"]
for f in {s["fichier"] for s in S}:
    p = os.path.join(SITE, "calib", "propres", f + ".npy"); C[f] = np.load(p) if os.path.exists(p) else None
for r, s in zip(R, S):
    X = C[s["fichier"]]
    if X is None: no += 1; r[2] = -1; continue
    q = X[(X[:, 0] >= s["t0"] - 12) & (X[:, 0] <= s["t1"] + 12)]
    if len(q) < 8 or np.diff(q[:, 0]).max() > 20: no += 1; continue
    k = [0]
    for a in range(1, len(q)):
        if q[a, 0] - q[k[-1], 0] >= 2: k.append(a)
    q = q[k][:600]; b, h = np.interp([s["t0"], s["t1"]], X[:, 0], X[:, 3]); r[2], r[3] = round(b), round(h); dz.append(b - s["base"])
    x, y = (q[:, 2] - m["west"]) * PX, (m["north"] - q[:, 1]) * PY; ti, tj = int(x[0] // NT), int(y[0] // NT); x, y = np.round(x - ti * NT), np.round(y - tj * NT)
    a = np.c_[np.r_[0, np.diff(q[:, 0])] * 10, np.r_[0, np.diff(x)], np.r_[0, np.diff(y)], q[:, 3]]
    T.setdefault((ti, tj), []).append(np.r_[[len(q), J[s["date"]], round(10 * s["h"]), round(100 * s["avg"]), b, h, x[0], y[0]], np.round(a).ravel()])
import glob
for f in glob.glob(os.path.join(OUT, "t-*.bin")): os.remove(f)
for (i, j), L in T.items():
    a = np.concatenate(L); assert np.abs(a).max() < 32767; a.astype("<i2").tofile(os.path.join(OUT, f"t-{i}-{j}.bin"))
R = R[R[:, 2] >= 0]; R.tofile(os.path.join(OUT, "spirales.i16")); I["n"] = len(R); I["tuiles"] = sorted(f"{i}-{j}" for i, j in T)
json.dump(I, open(os.path.join(OUT, "index.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
sz = [os.path.getsize(f) for f in glob.glob(os.path.join(OUT, "t-*.bin"))]
print(len(S), "spirales,", no, "sans trace ;", len(T), "tuiles,", round(sum(sz) / 1e6, 2), "Mo, max", max(sz) // 1024, "ko ; altitude corrigée de", np.percentile(dz, [5, 50, 95]).round())
