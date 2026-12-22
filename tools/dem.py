"""Relief SRTM 1" (../data/dem) : mosaïque et interpolation, pour les autres outils."""
import glob, os, re
import numpy as np
from scipy.ndimage import map_coordinates
DEM = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "data", "dem")


class Dem:
    def __init__(s):
        T = {tuple(map(int, re.search(r"N(\d+)E(\d+)", f).groups())): f for f in glob.glob(os.path.join(DEM, "*.hgt"))}
        la, lo = sorted({k[0] for k in T}), sorted({k[1] for k in T})
        s.top, s.left, s.bot, s.right = la[-1] + 1, lo[0], la[0], lo[-1] + 1
        s.z = np.full(((s.top - s.bot) * 3600 + 1, (s.right - s.left) * 3600 + 1), np.nan, np.float32)
        for (a, o), f in T.items():
            t = np.fromfile(f, ">i2").reshape(3601, 3601).astype(np.float32); t[t < -500] = np.nan
            j, i = (s.top - 1 - a) * 3600, (o - s.left) * 3600; s.z[j:j + 3601, i:i + 3601] = t
        s.z = np.nan_to_num(s.z, nan=-9999)

    def at(s, lat, lon):
        """Altitude bilinéaire (nan hors données)."""
        r = map_coordinates(s.z, [(s.top - np.asarray(lat, float)) * 3600, (np.asarray(lon, float) - s.left) * 3600], order=1, mode="constant", cval=-9999)
        return np.where(r < -100, np.nan, r)
