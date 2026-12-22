"""
Relief fin et sol pour les vues 3D : data/relief3d/
  z-<ti>-<tj>.bin  tuile de 64 x 64 mailles de 150 m : 193 x 193 altitudes tous les 50 m (bords partagés), nord -> sud ;
                   différences d'une altitude à la suivante sur la ligne (la première : avec la ligne du dessus), Int16
                   séparés en octets bas puis hauts, gzip
  s-<ti>-<tj>.jpg  sol vu du dessus, 20 m par pixel ; sol.jpg : toute la zone, 75 m par pixel
Relief SRTM 1" et nature du sol ESA WorldCover 2021 (10 m), déjà sur le disque.   python tools/export_relief3d.py
"""
import glob, gzip, json, os, struct, sys, zlib
from multiprocessing import Pool
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dem import Dem
SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT, WC = os.path.join(SITE, "data", "relief3d"), os.path.join(SITE, "..", "data", "worldcover")
m = json.load(open(os.path.join(SITE, "data", "meta.json"), encoding="utf-8"))
nx, ny, W, E, S, N = m["nx"], m["ny"], m["west"], m["east"], m["south"], m["north"]
dlon, dlat = (E - W) / nx, (N - S) / ny
NT, FZ, PX = 64, 3, 480                              # mailles par tuile, altitudes par maille, pixels par tuile
#          arbres        arbustes      prairies       cultures       bâti           sol nu         neige          eau           humide         mousses
PAL = np.array([[52, 78, 42], [98, 112, 64], [124, 142, 78], [160, 156, 98], [158, 150, 137], [148, 142, 132], [238, 242, 247], [58, 98, 130], [92, 122, 88], [132, 134, 94]], np.float32)
LUT = np.full(256, 2, np.uint8)
for k, c in enumerate([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]): LUT[c] = k


class Cover:
    """Lecture par fenêtres des images WorldCover (TIFF en blocs, deflate)."""
    def __init__(s):
        s.F = []
        for p in sorted(glob.glob(os.path.join(WC, "*_Map.tif"))):
            f = open(p, "rb"); bo = "<" if f.read(8)[:2] == b"II" else ">"; f.seek(4); f.seek(struct.unpack(bo + "I", f.read(4))[0])
            tags = {}
            for _ in range(struct.unpack(bo + "H", f.read(2))[0]):
                e = f.read(12); t, ty, c = struct.unpack(bo + "HHI", e[:8]); tags[t] = (ty, c, e[8:])
            def vals(t):
                ty, c, raw = tags[t]; z = {3: 2, 4: 4, 12: 8, 16: 8}[ty]; q = {3: "H", 4: "I", 12: "d", 16: "Q"}[ty]
                if z * c <= 4: return struct.unpack(bo + q * c, raw[:z * c])
                f.seek(struct.unpack(bo + "I", raw)[0]); return struct.unpack(bo + q * c, f.read(z * c))
            s.F.append(dict(f=f, w=vals(256)[0], h=vals(257)[0], b=vals(322)[0], off=vals(324), cnt=vals(325), px=vals(33550)[0], lon=vals(33922)[3], lat=vals(33922)[4]))

    def window(s, lon0, lon1, lat0, lat1, lons, lats):
        out = np.full((len(lats), len(lons)), 2, np.uint8)
        for I in s.F:
            c = np.floor((lons - I["lon"]) / I["px"]).astype(int); r = np.floor((I["lat"] - lats) / I["px"]).astype(int)
            oc, orr = np.flatnonzero((c >= 0) & (c < I["w"])), np.flatnonzero((r >= 0) & (r < I["h"]))
            if not len(oc) or not len(orr): continue
            B, across = I["b"], -(-I["w"] // I["b"])
            for tr in np.unique(r[orr] // B):
                for tc in np.unique(c[oc] // B):
                    k = tr * across + tc; I["f"].seek(I["off"][k]); a = np.frombuffer(zlib.decompress(I["f"].read(I["cnt"][k])), np.uint8).reshape(B, B)
                    rr, cc = orr[r[orr] // B == tr], oc[c[oc] // B == tc]
                    out[np.ix_(rr, cc)] = LUT[a[np.ix_(r[rr] - tr * B, c[cc] - tc * B)]]
        return out


def init():
    global dem, cov
    dem, cov = Dem(), Cover()


def one(t):
    ti, tj = t; lon = lambda i: W + i * dlon; lat = lambda j: N - j * dlat
    # altitudes à 50 m (moyenne du relief à 30 m sur 3 x 3 points espacés de 20 m)
    q = np.arange(NT * FZ + 1) / FZ; La, Lo = np.meshgrid(lat(tj * NT + q), lon(ti * NT + q), indexing="ij"); z = 0
    for a in (-1, 0, 1):
        for b in (-1, 0, 1): z = z + np.nan_to_num(dem.at(La + a * dlat * .13, Lo + b * dlon * .13), nan=150.) / 9
    z = np.round(z).astype(np.int16); d = np.diff(z, axis=1, prepend=0).astype(np.int16); d[1:, 0] = np.diff(z[:, 0])
    raw = d.astype("<i2").tobytes(); open(os.path.join(OUT, f"z-{ti}-{tj}.bin"), "wb").write(gzip.compress(raw[0::2] + raw[1::2], 9, mtime=0))
    # sol à 10 m, assombri dans les creux, éclairci sur les arêtes, puis 20 m
    M = 8; n = PX * 2; p = (np.arange(-M, n + M) + .5) / n * NT; lo, la = lon(ti * NT + p), lat(tj * NT + p)
    c = cov.window(0, 0, 0, 0, lo, la); La, Lo = np.meshgrid(la, lo, indexing="ij"); h = np.nan_to_num(dem.at(La, Lo), nan=150.)
    rgb = PAL[c]; rng = np.random.default_rng(ti * 100 + tj)
    alt = np.clip((h - 1300) / 1200, 0, 1)[..., None]; herbe = ((c == 2) | (c == 1) | (c == 9))[..., None]
    rgb = np.where(herbe, rgb * (1 - alt) + np.array([146, 146, 98], np.float32) * alt, rgb)
    rgb = np.where((c == 0)[..., None], rgb * (1 - .22 * np.clip((h - 900) / 900, 0, 1)[..., None]), rgb)     # résineux plus sombres
    gy, gx = np.gradient(gaussian_filter(h, 1.5), 10.); pente = np.hypot(gx, gy); roc = np.clip((pente - .85) / .45, 0, 1)[..., None] * (c != 7)[..., None] * (h > 700)[..., None]
    rgb = rgb * (1 - roc * .8) + np.array([152, 146, 138], np.float32) * roc * .8
    champ = gaussian_filter(rng.normal(size=c.shape), 7) * 7 * 1.6; grain = rng.normal(size=c.shape)
    rgb = rgb * (1 + (np.where(c == 3, .10, .04) * champ + np.where(c == 0, .13, .035) * grain) * (c != 7))[..., None]
    rgb = rgb * (1 + np.clip((gaussian_filter(h, 1) - gaussian_filter(h, 9)) / 38, -.28, .22) * (c != 7))[..., None]
    rgb = np.clip(rgb[M:-M, M:-M], 0, 255); r2 = rgb.reshape(PX, 2, PX, 2, 3).mean((1, 3))
    Image.fromarray(r2.astype(np.uint8)).save(os.path.join(OUT, f"s-{ti}-{tj}.jpg"), quality=78, optimize=True)
    return ti, tj, rgb.reshape(128, n // 128 if n % 128 == 0 else 1, 128, -1, 3).mean((1, 3)) if n % 128 == 0 else np.asarray(Image.fromarray(r2.astype(np.uint8)).resize((128, 128), Image.BOX))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True); TX, TY = -(-nx // NT), -(-ny // NT)
    L = [(i, j) for j in range(TY) for i in range(TX)]; big = np.zeros((TY * 128, TX * 128, 3), np.uint8)
    with Pool(9, init) as P:
        for ti, tj, a in P.imap_unordered(one, L, chunksize=6): big[tj * 128:tj * 128 + 128, ti * 128:ti * 128 + 128] = a
    Image.fromarray(big[:ny * 2, :nx * 2]).save(os.path.join(OUT, "sol.jpg"), quality=80, optimize=True)
    json.dump({"nt": NT, "f": FZ, "tx": TX, "ty": TY}, open(os.path.join(OUT, "index.json"), "w"))
    t = lambda p: sum(os.path.getsize(f) for f in glob.glob(os.path.join(OUT, p))) / 1e6
    print(len(L), "tuiles ; relief", round(t("z-*"), 1), "Mo ; sol", round(t("s-*"), 1), "Mo ; ensemble", round(t("sol.jpg"), 1), "Mo")
