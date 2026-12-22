// Spirales réellement relevées sur les vols de la base (data/pompes/, tools/build_pompes.py) : positions, altitudes, varios.
const D2R = Math.PI / 180;

export async function loadReal(meta) {
  const v = meta.dataVersion ? "?v=" + meta.dataVersion : "";
  try {
    const I = await (await fetch("data/pompes/index.json" + v)).json(), a = new Int16Array(await (await fetch("data/pompes/spirales.i16" + v)).arrayBuffer());
    const n = I.cols.length, L = [], { north, west } = meta.full;
    for (let k = 0; k < a.length; k += n) L.push({ lat: north - a[k] / 1e4, lon: west + a[k + 1] / 1e4, base: a[k + 2], top: a[k + 3], lat1: north - a[k + 4] / 1e4, lon1: west + a[k + 5] / 1e4,
      vz: a[k + 6] / 100, h: a[k + 7] / 10, jour: I.jours[a[k + 8]], r: a[k + 9] });
    return L;
  } catch (e) { return []; }
}

/** Spirales à moins de R mètres du point : x, y (m, est et nord du point), d'abord les plus proches, au plus max. */
export function realNear(L, lat, lon, R, max = 24) {
  const kx = 111320 * Math.cos(lat * D2R), ky = 111320, out = [];
  for (const s of L || []) {
    const x = (s.lon - lon) * kx, y = (s.lat - lat) * ky, d = Math.hypot(x, y);
    if (d <= R) out.push({ ...s, x, y, d, x1: (s.lon1 - lon) * kx, y1: (s.lat1 - lat) * ky });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, max);
}
