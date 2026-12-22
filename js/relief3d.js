// Moteur commun aux deux vues 3D (pompe, rejeu) : three.js à la demande, relief en tuiles (150 m au loin, 50 m de près)
// habillé de la nature du sol, soleil de l'heure, étiquettes sans recouvrement, planeur, traces lissées, colonnes d'air.
const D2R = Math.PI / 180;

let threeP = null;
function loadScript(src) {
  return new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = src; s.crossOrigin = "anonymous";
    s.onload = ok; s.onerror = () => { s.remove(); ko(new Error("chargement impossible de " + src)); };
    document.head.appendChild(s);
  });
}
export function three() {
  if (!threeP) threeP = (async () => {
    await loadScript("https://unpkg.com/three@0.128.0/build/three.min.js");
    await loadScript("https://unpkg.com/three@0.128.0/examples/js/controls/OrbitControls.js");
    return window.THREE;
  })().catch(e => { threeP = null; throw e; });
  return threeP;
}
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- scène, caméra, boucle
/** Prépare rendu, caméra et commandes dans el ; frame(dt) est appelée à chaque image tant que V.on est vrai. */
export function view(THREE, el, { fov = 45, near = 10, far = 200000, minD = 120, maxD = 60000, frame }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  el.appendChild(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(fov, 1, near, far), controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.1; controls.maxPolarAngle = Math.PI * 0.56; controls.minDistance = minD; controls.maxDistance = maxD;
  const V = { THREE, el, renderer, camera, controls, scene: null, terrain: null, labels: new Labels(THREE, el), on: false, frame };
  const size = () => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h); camera.aspect = w / h;
    // V.pad, V.padX : hauteur cachée en bas, largeur cachée à gauche par un bandeau ; la vue est centrée dans le reste
    if (V.pad || V.padX) camera.setViewOffset(w, h, -(V.padX || 0) / 2, (V.pad || 0) / 2, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    if (V.on && V.scene) renderer.render(V.scene, camera);
  };
  V.size = size;
  new ResizeObserver(size).observe(el);
  let last = performance.now();
  const loop = now => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    if (!V.on || !V.scene) return;
    V.frame(dt);
    controls.update();
    // la caméra ne passe jamais sous le relief
    if (V.terrain) { const g = V.terrain.ground(camera.position.x, camera.position.z) + 40; if (camera.position.y < g) { camera.position.y = g; camera.lookAt(controls.target); } }
    if (V.sky) V.sky.position.copy(camera.position);
    renderer.render(V.scene, camera);
    V.labels.place(camera);
  };
  requestAnimationFrame(loop);
  return V;
}

/** Nouvelle scène avec ciel, brume et soleil ({ el, az } en degrés). Libère la précédente. */
export function newScene(V, sun, fog = [14000, 45000]) {
  const T = V.THREE;
  if (V.scene) disposeAll(V.scene);
  if (V.terrain) { V.terrain.dead = true; V.terrain = null; }
  V.labels.clear();
  const s = new T.Scene(), hor = new T.Color(0xc3d2df), zen = new T.Color(0x4f86bd);
  s.fog = new T.Fog(hor, fog[0], fog[1]);
  const g = new T.SphereGeometry(1000, 24, 24), p = g.attributes.position, c = new Float32Array(p.count * 3), k = new T.Color();
  for (let i = 0; i < p.count; i++) { const f = Math.min(1, Math.max(0, p.getY(i) / 1000 * 1.7)); k.copy(hor).lerp(zen, Math.pow(f, 0.65)); k.toArray(c, i * 3); }
  g.setAttribute("color", new T.BufferAttribute(c, 3));
  V.sky = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false, depthTest: false })); V.sky.renderOrder = -10; V.sky.frustumCulled = false;
  s.add(V.sky);
  // soleil de l'heure, relevé à 12° au moins pour que le relief reste lisible
  const el = Math.max(12, sun ? sun.el : 45) * D2R, az = (sun ? sun.az : 200) * D2R;
  const L = new T.DirectionalLight(0xfff1dc, 0.72); L.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  s.add(L, new T.HemisphereLight(0xcfdff2, 0x5d5a48, 0.5));
  V.scene = s;
  return s;
}
export function disposeAll(o) {
  o.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material) for (const a of [].concat(m.material)) { if (a.map && !a.map.shared) a.map.dispose(); a.dispose(); } });
}

// ---------------------------------------------------------------- étiquettes
class Labels {
  constructor(THREE, el) { this.L = []; this.el = el; this.v = new THREE.Vector3(); this.V3 = THREE.Vector3; }
  add(html, pos, { kind = "", cls = "", prio = 0, dx = 0, dy = 0 } = {}) {
    const d = document.createElement("div");
    d.className = "lbl " + cls; d.innerHTML = html; d.style.display = "none"; this.el.appendChild(d);
    const o = { el: d, pos: pos.clone ? pos : new this.V3(...pos), kind, prio, dx, dy, w: 0, h: 0 };
    this.L.push(o); this.L.sort((a, b) => b.prio - a.prio);
    return o;
  }
  clear(kind) { this.L = this.L.filter(o => { if (kind != null && o.kind !== kind) return true; o.el.remove(); return false; }); }
  /** Position à l'écran ; la moins importante de deux étiquettes qui se recouvrent est cachée. */
  place(camera) {
    const W = this.el.clientWidth, H = this.el.clientHeight, used = [], v = this.v;
    for (const o of this.L) {
      v.copy(o.pos).project(camera);
      let vis = !o.off && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      if (vis && !o.w) { o.el.style.display = ""; o.w = o.el.offsetWidth; o.h = o.el.offsetHeight; }
      const x = Math.min(W - o.w / 2 - 4, Math.max(o.w / 2 + 4, (v.x + 1) / 2 * W + o.dx)), y = Math.max(o.h / 2 + 2, (1 - v.y) / 2 * H + o.dy);
      if (vis) {
        const r = [x - o.w / 2 - 3, y - o.h / 2 - 1, x + o.w / 2 + 3, y + o.h / 2 + 1];
        if (y > H - 4 - (this.pad || 0) || used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) vis = false; else used.push(r);
      }
      o.el.style.display = vis ? "" : "none";
      if (vis) o.el.style.transform = `translate(${(x - o.w / 2).toFixed(1)}px,${(y - o.h / 2).toFixed(1)}px)`;
    }
  }
}

// ---------------------------------------------------------------- relief
const NT = 64, FZ = 3;                                  // tuiles de 64 mailles de 150 m ; 3 altitudes par maille de près
const tiles = new Map();                                // altitudes à 50 m déjà lues, gardées d'une vue à l'autre
async function fineTile(i, j, v) {
  const key = i + "-" + j;
  if (!tiles.has(key)) tiles.set(key, (async () => {
    if (typeof DecompressionStream === "undefined") return null;
    const r = await fetch(`data/relief3d/z-${key}.bin${v}`);
    if (!r.ok) throw new Error(r.status);
    const u = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const n = NT * FZ + 1, m = n * n, z = new Int16Array(m);
    for (let b = 0, q = 0; b < n; b++) for (let a = 0; a < n; a++, q++) { const d = (u[q] | u[q + m] << 8) << 16 >> 16; z[q] = d + (a ? z[q - 1] : b ? z[q - n] : 0); }
    return z;
  })().catch(() => { tiles.delete(key); return null; }));
  return tiles.get(key);
}

// grain du sol : les photos du sol ont une maille de 20 m, floue de près ; un motif neutre lui redonne une échelle
let grainTex = null;
function grain(THREE, mat, near = true) {
  if (!grainTex) {
    const N = 256, c = document.createElement("canvas"); c.width = c.height = N; const g = c.getContext("2d"), im = g.createImageData(N, N);
    let s = 99; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, L = [8, 32, 128].map(n => ({ n, v: Float32Array.from({ length: n * n }, rnd) }));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let t = 0; for (const { n, v } of L) { const a = x / N * n, b = y / N * n, i = a | 0, j = b | 0, f = a - i, h = b - j, q = (u, w) => v[(w % n) * n + u % n]; t += ((q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - h) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * h) / 3; }
      im.data.set([t * 255, t * 255, t * 255, 255], (y * N + x) * 4);
    }
    g.putImageData(im, 0, 0); grainTex = new THREE.CanvasTexture(c); grainTex.wrapS = grainTex.wrapT = THREE.RepeatWrapping; grainTex.anisotropy = 8;
  }
  mat.onBeforeCompile = sh => {
    const soft = "\n diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))), diffuseColor.rgb, 0.8) * 1.06;";
    if (!near) { sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "#include <map_fragment>" + soft); return; }
    sh.uniforms.grain = { value: grainTex };
    sh.fragmentShader = "uniform sampler2D grain;\n" + sh.fragmentShader.replace("#include <map_fragment>", "#include <map_fragment>\n diffuseColor.rgb *= 0.45 + 0.75 * texture2D(grain, vUv * 97.0).r + 0.35 * texture2D(grain, vUv * 31.0).r;" + soft);
  };
  mat.customProgramCacheKey = () => (near ? "sol-pres" : "sol-loin");
  return mat;
}

export class Terrain {
  /** meta, elev : grille de 150 m ; X(lon), Z(lat) : mètres de la scène ; rFine, rFar : rayons affichés (m). */
  constructor(V, { meta, elev, X, Z, rFine = 8000, rFar = 45000, onFine = () => {} }) {
    Object.assign(this, { V, T: V.THREE, meta, elev, rFine, rFar, onFine });
    this.v = meta.dataVersion ? "?v=" + meta.dataVersion : "";
    this.x0 = X(meta.west); this.sx = (X(meta.east) - this.x0) / meta.nx; this.z0 = Z(meta.north); this.sz = (Z(meta.south) - this.z0) / meta.ny;
    this.C = new Map(); this.group = new this.T.Group(); V.scene.add(this.group); V.terrain = this;
    const L = new this.T.TextureLoader(), an = Math.min(8, V.renderer.capabilities.getMaxAnisotropy());
    this.load = u => { const t = L.load(u); t.anisotropy = an; return t; };
    this.sol = this.load("data/relief3d/sol.jpg" + this.v); this.sol.shared = true;
    this.farMat = grain(this.T, new this.T.MeshLambertMaterial({ map: this.sol }), false);
    // sous le relief et au-delà : sol neutre, noyé dans la brume
    const p = new this.T.Mesh(new this.T.PlaneGeometry(400000, 400000).rotateX(-Math.PI / 2), new this.T.MeshBasicMaterial({ color: 0xabbac4 }));
    p.position.y = 100; this.group.add(p);
  }
  corner(i, j) {                                        // altitude au coin de quatre mailles
    const { nx, ny } = this.meta, E = this.elev, a = Math.max(0, i - 1), b = Math.min(nx - 1, i), c = Math.max(0, j - 1), d = Math.min(ny - 1, j);
    return (E[c * nx + a] + E[c * nx + b] + E[d * nx + a] + E[d * nx + b]) / 4;
  }
  /** Altitude du sol affiché au point (x, z) de la scène. */
  ground(x, z) {
    const { nx, ny } = this.meta, u = Math.min(nx - 1e-3, Math.max(0, (x - this.x0) / this.sx)), w = Math.min(ny - 1e-3, Math.max(0, (z - this.z0) / this.sz));
    const ti = Math.floor(u / NT), tj = Math.floor(w / NT), c = this.C.get(ti + "-" + tj);
    if (c && c.z) {
      const n = NT * FZ + 1, a = (u - ti * NT) * FZ, b = (w - tj * NT) * FZ, i = Math.min(n - 2, a | 0), j = Math.min(n - 2, b | 0), f = a - i, g = b - j, q = j * n + i;
      return (c.z[q] * (1 - f) + c.z[q + 1] * f) * (1 - g) + (c.z[q + n] * (1 - f) + c.z[q + n + 1] * f) * g;
    }
    const i = u | 0, j = w | 0, f = u - i, g = w - j;
    return (this.corner(i, j) * (1 - f) + this.corner(i + 1, j) * f) * (1 - g) + (this.corner(i, j + 1) * (1 - f) + this.corner(i + 1, j + 1) * f) * g;
  }
  /** Maillage d'une tuile, bordé d'une jupe qui cache les fentes entre niveaux de détail. */
  mesh(ti, tj, z) {
    const { T, meta } = this, i0 = ti * NT, j0 = tj * NT, wi = Math.min(NT, meta.nx - i0), hj = Math.min(NT, meta.ny - j0), s = z ? FZ : 1, w = wi * s + 1, h = hj * s + 1, W = w + 2, H = h + 2;
    const at = z ? (a, b) => z[b * (NT * FZ + 1) + a] : (a, b) => this.corner(i0 + a, j0 + b), dx = this.sx / s, dz = this.sz / s, drop = z ? 60 : 220;
    const pos = new Float32Array(W * H * 3), nor = new Float32Array(W * H * 3), uv = new Float32Array(W * H * 2), idx = new Uint32Array((W - 1) * (H - 1) * 6);
    const Y = new Float32Array(w * h); for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) Y[b * w + a] = at(a, b);
    for (let b = 0, q = 0; b < H; b++) for (let a = 0; a < W; a++, q++) {
      const A = Math.min(w - 1, Math.max(0, a - 1)), B = Math.min(h - 1, Math.max(0, b - 1)), edge = a === 0 || b === 0 || a === W - 1 || b === H - 1;
      const a0 = Math.max(0, A - 1), a1 = Math.min(w - 1, A + 1), b0 = Math.max(0, B - 1), b1 = Math.min(h - 1, B + 1);
      const gx = (Y[B * w + a1] - Y[B * w + a0]) / ((a1 - a0) * dx), gz = (Y[b1 * w + A] - Y[b0 * w + A]) / ((b1 - b0) * dz), l = Math.hypot(gx, 1, gz);
      pos[q * 3] = this.x0 + i0 * this.sx + A * dx; pos[q * 3 + 1] = Y[B * w + A] - (edge ? drop : 0); pos[q * 3 + 2] = this.z0 + j0 * this.sz + B * dz;
      nor[q * 3] = -gx / l; nor[q * 3 + 1] = 1 / l; nor[q * 3 + 2] = -gz / l;
      if (z) { uv[q * 2] = A / (NT * FZ); uv[q * 2 + 1] = 1 - B / (NT * FZ); } else { uv[q * 2] = (i0 + A) / meta.nx; uv[q * 2 + 1] = 1 - (j0 + B) / meta.ny; }
    }
    for (let b = 0, o = 0; b < H - 1; b++) for (let a = 0; a < W - 1; a++, o += 6) { const p = b * W + a; idx[o] = p; idx[o + 1] = p + W; idx[o + 2] = p + 1; idx[o + 3] = p + 1; idx[o + 4] = p + W; idx[o + 5] = p + W + 1; }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setAttribute("normal", new T.BufferAttribute(nor, 3)); g.setAttribute("uv", new T.BufferAttribute(uv, 2)); g.setIndex(new T.BufferAttribute(idx, 1));
    return new T.Mesh(g, z ? grain(T, new T.MeshLambertMaterial({ map: this.load(`data/relief3d/s-${ti}-${tj}.jpg${this.v}`) })) : this.farMat);
  }
  /** Tuiles autour du point (x, z) : fines jusqu'à rFine, grossières jusqu'à rFar, les autres retirées. */
  update(x, z) {
    if (this.at && Math.hypot(x - this.at[0], z - this.at[1]) < 800) return;
    this.at = [x, z];
    const { nx, ny } = this.meta, kx = NT * this.sx, kz = NT * this.sz, near = (v, a, b) => (v < a ? a - v : v > b ? v - b : 0);
    for (let tj = 0; tj < ny / NT; tj++) for (let ti = 0; ti < nx / NT; ti++) {
      const key = ti + "-" + tj, d = Math.hypot(near(x, this.x0 + ti * kx, this.x0 + (ti + 1) * kx), near(z, this.z0 + tj * kz, this.z0 + (tj + 1) * kz));
      let c = this.C.get(key);
      if (d > this.rFar) { if (c) { this.drop(c.m); this.C.delete(key); } continue; }
      if (!c) { c = { m: this.mesh(ti, tj, null), z: null }; this.group.add(c.m); this.C.set(key, c); }
      if (d < this.rFine && !c.z && !c.wait) {
        c.wait = true;
        fineTile(ti, tj, this.v).then(zz => {
          c.wait = false;
          if (!zz || this.dead || this.C.get(key) !== c) return;
          const m = this.mesh(ti, tj, zz); this.drop(c.m); this.group.add(m); c.m = m; c.z = zz; this.onFine();
        });
      } else if (d > this.rFine * 1.6 && c.z) { const m = this.mesh(ti, tj, null); this.drop(c.m); this.group.add(m); c.m = m; c.z = null; }
    }
  }
  drop(m) { this.group.remove(m); m.geometry.dispose(); if (m.material !== this.farMat) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } }
  /** Fin du chargement des tuiles fines demandées (5 s au plus). */
  async ready() { for (let k = 0; k < 50 && [...this.C.values()].some(c => c.wait); k++) await new Promise(ok => setTimeout(ok, 100)); }
}

// ---------------------------------------------------------------- traces
/**
 * Trace lissée : courbe d'Hermite passant par tous les points, un point toutes les dt secondes environ (les enregistreurs en
 * donnent un toutes les 3 à 8 s : une spirale reliée en ligne droite devient un polygone). Un trou de plus de 30 s n'est
 * pas comblé : le point qui le suit porte gap = true.
 */
export function smoothTrack(P, dt = 1.5) {
  const n = P.length, out = [], K = ["lat", "lon", "alt"];
  if (!n) return out;
  const hole = k => k < 0 || k >= n - 1 || P[k + 1].t - P[k].t > 30;
  const slope = (k, f) => { const a = hole(k - 1) ? k : k - 1, b = hole(k) ? k : k + 1; return a === b ? 0 : (P[b][f] - P[a][f]) / (P[b].t - P[a].t); };
  out.push({ t: P[0].t, lat: P[0].lat, lon: P[0].lon, alt: P[0].alt });
  for (let k = 0; k < n - 1; k++) {
    const a = P[k], b = P[k + 1], h = b.t - a.t;
    if (h > 30) { out.push({ t: b.t, lat: b.lat, lon: b.lon, alt: b.alt, gap: true }); continue; }
    const m = Math.max(1, Math.round(h / dt)), S = K.map(f => [slope(k, f), slope(k + 1, f)]);
    for (let q = 1; q <= m; q++) {
      const u = q / m, u2 = u * u, u3 = u2 * u, o = { t: a.t + h * u };
      K.forEach((f, c) => { o[f] = (2 * u3 - 3 * u2 + 1) * a[f] + (u3 - 2 * u2 + u) * h * S[c][0] + (3 * u2 - 2 * u3) * b[f] + (u3 - u2) * h * S[c][1]; });
      out.push(o);
    }
  }
  return out;
}

/** Ruban en croix (visible de partout) le long de pts [[x, y, z]] ; cols [[r, g, b]] ; cut(k) : pas de ruban avant le point k. */
export function ribbon(THREE, pts, cols, half, { opacity = 1, cut = () => false } = {}) {
  const n = pts.length, p = new Float32Array(n * 12), c = new Float32Array(n * 12), ix = new Uint32Array(Math.max(0, n - 1) * 12);
  for (let k = 0; k < n; k++) {
    const e = pts[Math.max(0, k - 1)], g = pts[Math.min(n - 1, k + 1)], [x, y, z] = pts[k];
    let dx = g[0] - e[0], dz = g[2] - e[2]; const l = Math.hypot(dx, dz) || 1; dx *= half / l; dz *= half / l;
    p.set([x - dz, y, z + dx, x + dz, y, z - dx, x, y + half, z, x, y - half, z], k * 12);
    for (let q = 0; q < 4; q++) c.set(cols[k], k * 12 + q * 3);
    if (k && !cut(k)) { const a = (k - 1) * 4, b = k * 4; ix.set([a, b, a + 1, a + 1, b, b + 1, a + 2, b + 2, a + 3, a + 3, b + 2, b + 3], (k - 1) * 12); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.setIndex(new THREE.BufferAttribute(ix, 1));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: opacity < 1, opacity, depthWrite: opacity === 1 }));
  m.frustumCulled = false;
  return m;
}

/** Bande posée sur le relief, largeur w ; pts [[x, z]]. */
export function drape(THREE, terrain, pts, w, color, opacity, lift = 12, dash = 0) {
  const p = [], ix = []; let s = 0, n = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, z0] = pts[k], [x1, z1] = pts[k + 1], d = Math.hypot(x1 - x0, z1 - z0), m = Math.max(1, Math.ceil(d / 45));
    for (let q = 0; q < m; q++) {
      const a = q / m, b = (q + 1) / m, xa = x0 + (x1 - x0) * a, za = z0 + (z1 - z0) * a, xb = x0 + (x1 - x0) * b, zb = z0 + (z1 - z0) * b, ux = -(z1 - z0) / (d || 1) * w / 2, uz = (x1 - x0) / (d || 1) * w / 2;
      s += d / m; if (dash && Math.floor(s / dash) % 2) continue;
      for (const [x, z] of [[xa - ux, za - uz], [xa + ux, za + uz], [xb - ux, zb - uz], [xb + ux, zb + uz]]) p.push(x, terrain.ground(x, z) + lift, z);
      ix.push(n, n + 1, n + 2, n + 2, n + 1, n + 3); n += 4;
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
}

// ---------------------------------------------------------------- planeur
/** Silhouette d'un planeur (15 m d'envergure, nez vers -z) : aile effilée avec dièdre, fuselage, empennage en T. */
export function glider(THREE, color, scale) {
  const mat = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.25, side: THREE.DoubleSide }), G = new THREE.Group();
  const flat = (P, F) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P.flat(), 3)); g.setIndex(F.flat()); g.computeVertexNormals(); return new THREE.Mesh(g, mat); };
  const wing = s => flat([[0, 0.25, -0.9], [0, 0.25, 0.25], [s * 5, 0.5, -0.72], [s * 5, 0.5, 0.08], [s * 7.5, 0.8, -0.4], [s * 7.5, 0.8, 0]], [[0, 1, 2], [2, 1, 3], [2, 3, 4], [4, 3, 5]]);
  const prof = [[0, -3.1], [0.28, -2.7], [0.42, -1.9], [0.42, -0.9], [0.26, 0.4], [0.13, 1.8], [0.09, 4]].map(([r, z]) => new THREE.Vector2(r, z));
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 10).rotateX(Math.PI / 2), mat);
  G.add(wing(1), wing(-1), body, flat([[0, 0, 3.1], [0, 0, 4.1], [0, 1.35, 3.7], [0, 1.35, 4.25]], [[0, 1, 2], [2, 1, 3]]), flat([[-1.35, 1.35, 4], [1.35, 1.35, 4], [0, 1.35, 3.55], [0, 1.35, 4.2]], [[0, 3, 2], [2, 3, 1]]));
  G.scale.setScalar(scale); G.rotation.order = "YXZ"; G.userData.mat = mat;
  return G;
}

// ---------------------------------------------------------------- air qui monte
/** Matière d'une colonne d'air : dense au cœur, bords fondus, sans contour dur ; en-tête et pied estompés. */
export function airMaterial(THREE, instanced) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide, uniforms: { k: { value: 1 } },
    vertexShader: `attribute vec4 tint; varying vec4 vT; varying vec3 vN; varying vec3 vP; varying float vH; attribute float hh;
      void main(){ vT = tint; vH = hh; mat4 m = modelViewMatrix${instanced ? " * instanceMatrix" : ""};
      vec4 p = m * vec4(position, 1.0); vec3 n = normal; ${instanced ? "vec3 r = vec3(length(instanceMatrix[0].xyz), 1.0, length(instanceMatrix[2].xyz)); n = mat3(viewMatrix) * vec3(n.x / r.x, 0.0, n.z / r.z);" : "n = normalMatrix * n;"}
      vN = normalize(n); vP = p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform float k; varying vec4 vT; varying vec3 vN; varying vec3 vP; varying float vH;
      void main(){ vec3 e = normalize(-vP); vec3 n = normalize(vN); float f = abs(dot(n, e)); float a = vT.a * pow(f, 1.7) * smoothstep(0.0, 0.07, vH) * (1.0 - 0.75 * smoothstep(0.86, 1.0, vH));
      gl_FragColor = vec4(vT.rgb, min(1.0, a * k)); }` });
}

let cloudTex = null;
export function cloudTexture(THREE) {
  if (cloudTex) return cloudTex;
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 46; k++) { const a = rnd() * 6.28, r = rnd() * 32, x = 64 + r * Math.cos(a), y = 64 + r * Math.sin(a), q = 12 + rnd() * 18, d = g.createRadialGradient(x, y, 0, x, y, q); d.addColorStop(0, "rgba(255,255,255,.22)"); d.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = d; g.fillRect(0, 0, 128, 128); }
  cloudTex = new THREE.CanvasTexture(c); cloudTex.shared = true;
  return cloudTex;
}
/** Cumulus : bouffées à base plate, claires dessus, grises dessous. (x, y, z) : centre de la base ; r : rayon. */
export function cumulus(THREE, x, y, z, r, n = 34, opacity = 0.75) {
  const G = new THREE.Group(), t = cloudTexture(THREE); let s = Math.abs(Math.round(x * 7 + z * 13)) % 9973 + 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < n; k++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r, h = rnd() * r * 0.75 * (1 - (d / r) ** 2), q = r * (0.55 + 0.5 * rnd()), sh = 0.74 + 0.26 * Math.min(1, h / (r * 0.4));
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, color: new THREE.Color(sh, sh, sh * 1.01), transparent: true, opacity, depthWrite: false, rotation: rnd() * 6.283 }));
    m.scale.set(q, q * 0.72, 1); m.position.set(x + d * Math.cos(a), y + h + q * 0.24, z + d * Math.sin(a)); G.add(m);
  }
  return G;
}
