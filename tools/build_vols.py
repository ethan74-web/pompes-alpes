"""
Traces de la base de recalage pour le rejeu du site (data/vols/) : un fichier binaire compact par vol et un index.
    python -I tools/build_vols.py
Format d'un vol (little-endian) : Int32 [n, t0 (s UTC), lat0·1e5, lon0·1e5, alt0 (m)] puis, pour chaque point suivant,
Int16 [dt (s), dlat·1e5, dlon·1e5, dalt (m)]. Points espacés d'au moins 3 s, trace remise en état par tools/traces.py
(altitude au-dessus de la mer, calée sur le sol). Les traces complètes propres vont dans calib/propres/ (non publié). Le fichier IGC d'origine (en-têtes,
nom du pilote, signature) n'est pas publié : seulement la position et l'altitude.
"""
import json, os, struct, sys
from multiprocessing import Pool
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dem import Dem
from traces import clean, read

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IGC = os.path.join(ROOT, "calib", "igc")
OUT = os.path.join(ROOT, "data", "vols")
STEP = 3

# pilotes désignés par leurs initiales (prénom + 3 premières lettres du nom), à la demande de l'auteur du site
PILOTES = {
    "a": "EGon", "b": "EAde", "c": "FPou", "d": "JDBer",
    "e": "LGra", "f": "JJBod", "g": "DHyv", "h": "ESch",
}


def thin(X, step=STEP):
    out = [X[0]]
    for f in X[1:]:
        if f[0] >= out[-1][0] + step: out.append(f)
    return out


def encode(fx):
    q = [(int(t), round(la * 1e5), round(lo * 1e5), round(a)) for t, la, lo, a in fx]
    b = bytearray(struct.pack("<5i", len(q), *q[0]))
    for p, c in zip(q, q[1:]):
        d = [c[k] - p[k] for k in range(4)]
        if any(abs(x) > 32767 for x in d): raise ValueError("saut trop grand")
        b += struct.pack("<4h", *d)
    return bytes(b)


CLEAN = os.path.join(ROOT, "calib", "propres")
dem = None
def init():
    global dem
    dem = Dem()


def one(v):
    X = read(os.path.join(IGC, v["fichier"]))
    if len(X) < 60: return 0, 0, {"erreur": "trop court"}
    X, I = clean(X, dem)
    if X is None: return 0, 0, I
    np.save(os.path.join(CLEAN, v["fichier"] + ".npy"), X)
    fx = thin(X); I["t0"] = int(X[0, 0]); I["trou"] = float(np.diff(X[:, 0]).max())
    open(os.path.join(OUT, f"{v['id']}.bin"), "wb").write(encode(fx))
    return len(fx), round((X[-1, 0] - X[0, 0]) / 60), I


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    os.makedirs(OUT, exist_ok=True)
    cat = json.load(open(os.path.join(IGC, "catalogue.json"), encoding="utf-8"))
    oth = json.load(open(os.path.join(IGC, "vols-autres.json"), encoding="utf-8"))
    todo, seen = [], set()
    for v in cat + oth:
        if v["id"] in seen or not os.path.exists(os.path.join(IGC, v["fichier"])): continue
        seen.add(v["id"]); todo.append(v)
    os.makedirs(CLEAN, exist_ok=True)
    with Pool(8, init) as P: res = P.map(one, todo, chunksize=4)
    vols, infos = [], {}
    for v, (n, mn, I) in zip(todo, res):
        infos[v["fichier"]] = I
        if not n:
            print("écarté", v["fichier"], I); f = os.path.join(OUT, f"{v['id']}.bin")
            if os.path.exists(f): os.remove(f)
            continue
        vols.append({"id": v["id"], "date": v["date"], "p": v["pilote"], "planeur": v.get("planeur", ""),
                     "km": v.get("km"), "min": mn, "t0": I["t0"], "terrain": v.get("aerodrome") or "Challes-les-Eaux"})
    json.dump(infos, open(os.path.join(ROOT, "calib", "propres", "infos.json"), "w", encoding="utf-8"), ensure_ascii=False)
    vols.sort(key=lambda v: (v["p"], v["date"], v["t0"]))
    pil = [{"p": k, "nom": n, "n": sum(v["p"] == k for v in vols)} for k, n in PILOTES.items()]
    json.dump({"pilotes": [x for x in pil if x["n"]], "vols": vols}, open(os.path.join(OUT, "index.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    tot = sum(os.path.getsize(os.path.join(OUT, f"{v['id']}.bin")) for v in vols)
    print(f"{len(vols)} vols, {tot / 1e6:.1f} Mo")


if __name__ == "__main__":
    main()
