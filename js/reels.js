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

/**
 * Vraies traces des spirales commencées à moins de R mètres du point (data/pompes/t-*.bin, tools/build_spirales.py), les plus
 * proches d'abord : [{ jour, h, vz, base, top, d, pts: [{ t, x, y, z }] }], x et y en m (est, nord) depuis le point.
 */
export async function loadTraces(meta, lat, lon, R, max = 16) {
  const v = meta.dataVersion ? "?v=" + meta.dataVersion : "", F = meta.full, dx = meta.dx, NT = 64 * dx;
  const I = await (await fetch("data/pompes/index.json" + v)).json(), has = new Set(I.tuiles || []);
  const X = (lon - F.west) / (F.east - F.west) * F.nx * dx, Y = (F.north - lat) / (F.north - F.south) * F.ny * dx, out = [], jobs = [];
  for (let j = Math.floor((Y - R) / NT); j <= Math.floor((Y + R) / NT); j++) for (let i = Math.floor((X - R) / NT); i <= Math.floor((X + R) / NT); i++) if (has.has(i + "-" + j)) jobs.push((async () => {
    const r = await fetch(`data/pompes/t-${i}-${j}.bin${v}`); if (!r.ok) return;
    const a = new Int16Array(await r.arrayBuffer());
    for (let q = 0; q < a.length;) {
      const n = a[q], x0 = a[q + 6] + i * NT - X, y0 = a[q + 7] + j * NT - Y, d = Math.hypot(x0, y0), p = q + 8; q = p + 4 * n;
      if (d > R) continue;
      const pts = []; let t = 0, x = x0, y = y0;
      for (let k = p; k < q; k += 4) { t += a[k] / 10; x += a[k + 1]; y += a[k + 2]; pts.push({ t, x, y: -y, z: a[k + 3] }); }
      out.push({ jour: I.jours[a[p - 7]], h: a[p - 6] / 10, vz: a[p - 5] / 100, base: a[p - 4], top: a[p - 3], d, pts });
    }
  })().catch(() => {}));
  await Promise.all(jobs);
  return out.sort((a, b) => a.d - b.d).slice(0, max);
}
