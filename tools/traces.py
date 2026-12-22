"""
Lecture et remise en état d'une trace IGC, pour le rejeu et les vues 3D.
 1. positions aberrantes (plus de 100 m/s d'un point à l'autre) retirées ;
 2. altitude = altitude pression (lisse) + écart lissé avec l'altitude GPS ; les pics et les trous du GPS disparaissent ;
 3. calage sur le sol : à l'arrêt avant le décollage et après l'atterrissage, l'altitude doit être celle du terrain. Les
    enregistreurs donnent presque tous l'altitude au-dessus de l'ellipsoïde, 50 m au-dessus du niveau de la mer ici ;
 4. attente au sol coupée (30 s gardées de chaque côté).
"""
import numpy as np
from scipy.ndimage import median_filter, uniform_filter1d

GEOIDE = 50.0                                        # ellipsoïde - niveau de la mer dans les Alpes du Nord (m)


def dist(la, lo, la1, lo1): return np.hypot((la1 - la) * 111320, (lo1 - lo) * 111320 * np.cos(np.radians(la)))


def read(path):
    F = []
    for raw in open(path, encoding="latin-1"):
        l = raw.strip()
        if not l.startswith("B") or len(l) < 35: continue
        try:
            t = int(l[1:3]) * 3600 + int(l[3:5]) * 60 + int(l[5:7])
            la = int(l[7:9]) + int(l[9:14]) / 60000; lo = int(l[15:18]) + int(l[18:23]) / 60000
            pa, ga = int(l[25:30]), int(l[30:35])
        except ValueError: continue
        if l[14] == "S": la = -la
        if l[23] == "W": lo = -lo
        if not (la or lo): continue
        if F and t < F[-1][0] - 43200: t += 86400
        if F and t <= F[-1][0]: continue
        F.append((t, la, lo, pa, ga if l[24] == "A" else 0))
    return np.array(F, float)


def clean(X, dem):
    """[t, lat, lon, alt au-dessus de la mer] et un compte rendu."""
    I = {}
    # --- 1 positions
    keep = [0]; bad = 0
    # premier point fiable : cohérent avec les suivants
    s = 0
    while s < len(X) - 12 and np.median(dist(X[s, 1], X[s, 2], X[s + 1:s + 12, 1], X[s + 1:s + 12, 2]) / (X[s + 1:s + 12, 0] - X[s, 0])) > 100: s += 1
    keep = [s]
    for k in range(s + 1, len(X)):
        a = X[keep[-1]]
        if dist(a[1], a[2], X[k, 1], X[k, 2]) > 100 * (X[k, 0] - a[0]) and bad < 60: bad += 1; continue
        bad = 0; keep.append(k)
    I["sauts"] = len(X) - len(keep); X = X[keep]
    t, la, lo, pa, ga = X.T
    # --- 2 altitude
    n = len(t); step = np.median(np.diff(t)); w = lambda s: int(max(3, 2 * round(s / step / 2) + 1))
    okp, okg = np.ptp(pa) > 100 and np.mean(pa == 0) < .3, np.ptp(ga) > 100 and np.mean(ga <= 0) < .8
    def despike(z, ok, lim):
        z = z.copy(); m = ok.copy()
        if m.sum() < 10: return z, m
        z = np.interp(t, t[m], z[m]); m &= np.abs(z - median_filter(z, w(25), mode="nearest")) < lim
        return np.interp(t, t[m], z[m]), m
    if okp: pa, mp = despike(pa, np.ones(n, bool), 60)
    if okg:
        # le GPS décroche parfois plusieurs minutes : on le juge contre l'altitude pression
        m = ga > 0
        if okp:
            d = ga - pa; c = np.median(d[m]); m &= np.abs(d - c) < 250
            dd = np.interp(t, t[m], d[m]); md = median_filter(dd, w(300), mode="nearest"); m &= np.abs(dd - md) < 40
            d = np.interp(t, t[m], d[m]); alt = pa + uniform_filter1d(median_filter(d, w(120), mode="nearest"), w(60), mode="nearest")
        else:
            # téléphone sans capteur de pression : altitude parfois figée pendant que le planeur avance (treuil), puis saut
            ch = np.r_[0, np.flatnonzero(np.diff(ga) != 0) + 1, n]
            for a, b in zip(ch, ch[1:]):
                if b - a > 2 and t[b - 1] - t[a] > 12 and dist(la[a], lo[a], la[b - 1], lo[b - 1]) > 14 * (t[b - 1] - t[a]) * .6: m[a + 1:b] = False
            alt, m = despike(ga, m, 40); alt = uniform_filter1d(alt, w(5), mode="nearest")
        I["gps refusé"] = int((~m).sum())
    elif okp: alt = pa.copy()
    else: return None, {"erreur": "aucune altitude"}
    # --- 3 calage au sol
    g = dem.at(la, lo); a = np.searchsorted(t, t - 8); b = np.minimum(n - 1, np.searchsorted(t, t + 8))
    v = dist(la[a], lo[a], la[b], lo[b]) / np.maximum(1, t[b] - t[a])
    fly = np.flatnonzero(uniform_filter1d((v > 14).astype(float), w(40), mode="nearest") > .9)
    if len(fly) < 20: return None, {"erreur": "pas de vol"}
    i0, i1 = fly[0], fly[-1]
    def off(sel):
        sel = sel[(v[sel] < 4) & np.isfinite(g[sel])]
        return (np.median((alt - g)[sel]), len(sel)) if len(sel) * step >= 8 else (None, 0)
    o0, o1 = off(np.arange(0, i0))[0], off(np.arange(i1, n))[0]
    lim = lambda o: o is not None and abs(o) < 130
    if lim(o0) and lim(o1): c = np.interp(t, [t[i0], t[i1]], [o0, o1]) if abs(o0 - o1) < 60 else np.full(n, o0 if abs(o0 - GEOIDE) < abs(o1 - GEOIDE) else o1)
    elif lim(o0) or lim(o1): c = np.full(n, o0 if lim(o0) else o1)
    else: c = np.full(n, GEOIDE if okg else 0.)
    I["calage"] = (None if o0 is None else round(float(o0)), None if o1 is None else round(float(o1)))
    alt = alt - c
    # nettement sous le sol : altitude fausse, remplacée par l'interpolation entre les points sains
    faux = np.isfinite(g) & (alt < g - 25); I["faux"] = float(faux.mean())
    if faux.any() and (~faux).sum() > 50:
        faux = uniform_filter1d(faux.astype(float), w(9), mode="nearest") > 0; alt = np.interp(t, t[~faux], alt[~faux])
    # jamais sous le sol (le relief à 30 m est lissé : 0 à 20 m d'erreur sur les crêtes)
    under = np.isfinite(g) & (alt < g); I["sous le sol"] = round(float(np.nanmin(np.where(np.isfinite(g), alt - g, np.nan)))) if np.isfinite(g).any() else None
    I["part sous le sol"] = float(under.mean()); alt = np.where(under, g + 2, alt)
    # --- 4 vol seul
    k = (t >= t[i0] - 30) & (t <= t[i1] + 30)
    I["trou total"] = float(np.diff(t[k])[np.diff(t[k]) > 60].sum())
    if I["faux"] > .1 or I["trou total"] > .35 * np.ptp(t[k]): return None, {**I, "erreur": "trace trop abîmée"}
    return np.c_[t, la, lo, alt][k], I
