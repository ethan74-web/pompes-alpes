// Fenêtre « la pompe en 3D » : relief à 50 m habillé de la nature du sol, colonne d'une pompe moyenne (forme relevée dans les
// spirales) avec l'air qui y monte, vraies traces des planeurs qui ont spiralé là, zones où la chercher, planeur sur la
// spirale conseillée, air qui la nourrit ; puis profils de vitesse selon l'altitude et Vz selon l'inclinaison.
import { Terrain, airMaterial, calm, cloudTexture, cumulus, drape, glider, newScene, ribbon, smoothTrack, three, view } from "./relief3d.js";
import { SCALES, css } from "./scales.js";

const fr = (x, n = 1) => x.toFixed(n).replace(".", ",").replace(/^-0,0$/, "0,0");
const km = x => String(Math.round(x / 50) * 50).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const cardinal = d => ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"][Math.round(((d % 360) + 360) % 360 / 45) % 8];
const vers = d => { const c = cardinal(d); return c === "est" || c === "ouest" ? "vers l'" + c : "vers le " + c; };


let V = null;
const D2R = Math.PI / 180, ACC = 8;                     // temps accéléré 8 fois
const show = { air: true, traces: true, zones: true, sol: true, chaleur: false };
export const layers3D = show;
/** Montre ou cache une couche (air, traces, zones, sol, chaleur). */
export function toggleLayer(k, on) { show[k] = on; if (V && V.G) for (const n in V.G) V.G[n].visible = show[n] !== false; if (V && V.scene) for (const o of V.labels.L) if (o.layer) o.off = show[o.layer] === false; }
export function pause3D() { if (V) V.on = false; }

/**
 * Construit la scène pour la pompe P (worker : pumpStructure).
 * C : { meta, elev, lat, lon (centre de la maille), sun: { el, az }, cu (cumulus prévu), feed, traces (promesse) }.
 */
export async function showPump3D(el, P, C) {
  const THREE = await three(), col3 = c => [c[0] / 255, c[1] / 255, c[2] / 255], climb = v => col3(SCALES.climb.col(Math.min(6, Math.max(0.3, v))));
  if (!V) { V = view(THREE, el, { fov: 40, near: 8, far: 120000, minD: 150, maxD: 14000 }); V.controls.addEventListener("start", () => { V.controls.autoRotate = false; }); }
  const my = V.job = (V.job || 0) + 1, scene = newScene(V, C.sun, [7000, 26000]);
  const { meta } = C, kx = P.dx * meta.nx / (meta.east - meta.west), kz = P.dx * meta.ny / (meta.north - meta.south);
  let dress = null, wait = 0;
  const ter = new Terrain(V, { meta, elev: C.elev, X: lon => (lon - C.lon) * kx, Z: lat => (C.lat - lat) * kz, rFine: 4500, rFar: 24000, onFine: () => { clearTimeout(wait); wait = setTimeout(() => { if (dress && V.job === my) dress(); }, 60); } });
  ter.update(0, 0);
  const G = V.G = {}; for (const k in show) { G[k] = new THREE.Group(); scene.add(G[k]); }
  const ground = (x, z) => ter.ground(x, z), L = P.levels, n = L.length, z0 = P.z0, top = L[n - 1];
  /** Colonne à l'altitude z : centre, rayon à mi-vitesse, vitesse au cœur, Vz au vario. */
  const at = z => {
    const f = Math.min(n - 1.0001, Math.max(0, (z - z0) / (P.ceil - z0) * (n - 1))), k = f | 0, t = f - k, a = L[k], b = L[k + 1], m = q => a[q] + (b[q] - a[q]) * t;
    return { x: m("x"), z: -m("y"), r: m("rHalf"), core: m("core"), vz: a.best.vz + (b.best.vz - a.best.vz) * t };
  };

  // --- colonne : largeur courante au cœur, voile jusqu'à la largeur d'une pompe large
  const half = Math.sqrt(Math.LN2), NS = 40;
  const tube = (rOf, colOf, alpha) => {
    const p = [], nr = [], t = [], hh = [], ix = [];
    L.forEach((lv, k) => {
      const r = Math.max(8, rOf(lv)), c = colOf(lv);
      for (let s = 0; s <= NS; s++) {
        const a = s / NS * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
        p.push(lv.x + r * ca, lv.z, -lv.y + r * sa); nr.push(ca, 0, sa); t.push(...c, alpha); hh.push(k / (n - 1));
        if (k < n - 1 && s < NS) { const q = k * (NS + 1) + s; ix.push(q, q + NS + 1, q + 1, q + 1, q + NS + 1, q + NS + 2); }
      }
    });
    const g = new THREE.BufferGeometry(), F = (a, m) => new THREE.Float32BufferAttribute(a, m);
    g.setAttribute("position", F(p, 3)); g.setAttribute("normal", F(nr, 3)); g.setAttribute("tint", F(t, 4)); g.setAttribute("hh", F(hh, 1)); g.setIndex(ix);
    const m = new THREE.Mesh(g, airMaterial(THREE, false)); m.renderOrder = 5; return m;
  };
  G.air.add(tube(lv => lv.rHi * half * 1.15, () => [1, 1, 1], 0.2), tube(lv => lv.rHalf, lv => climb(lv.best.vz), 0.5));
  // --- bouffées d'air qui montent, à la vitesse du modèle (temps accéléré)
  const NB = 520, B = [], pos = new Float32Array(NB * 3), pc = new Float32Array(NB * 4), ps = new Float32Array(NB);
  let sd = 12345; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < NB; k++) B.push({ z: z0 + rnd() * (P.ceil - z0), r: Math.sqrt(-Math.log(1 - 0.93 * rnd())), a: rnd() * 6.283, s: 0.7 + 0.6 * rnd(), w: rnd() * 6.283 });
  const bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.BufferAttribute(pos, 3)); bg.setAttribute("tint", new THREE.BufferAttribute(pc, 4)); bg.setAttribute("size", new THREE.BufferAttribute(ps, 1));
  const bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: cloudTexture(THREE) }, h: { value: 500 } },
    vertexShader: "attribute vec4 tint; attribute float size; varying vec4 c; uniform float h; void main(){ c = tint; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * h * projectionMatrix[1][1] / -p.z; gl_Position = projectionMatrix * p; }",
    fragmentShader: "uniform sampler2D map; varying vec4 c; void main(){ gl_FragColor = vec4(c.rgb, c.a * texture2D(map, gl_PointCoord).a); }" });
  const puffs = new THREE.Points(bg, bm); puffs.frustumCulled = false; puffs.renderOrder = 6; G.air.add(puffs);
  const Rg = half ? 1 / half : 1;                        // rayon à mi-vitesse -> rayon de la gaussienne
  const blow = dt => {
    B.forEach((b, k) => {
      const c = at(b.z), w = Math.max(0.35, c.core * Math.exp(-b.r * b.r)), f = (b.z - z0) / (P.ceil - z0);
      b.z += w * dt * ACC; b.a += 0.05 * dt * ACC / (0.4 + b.r);
      if (b.z > P.ceil) { b.z = z0 + rnd() * 60; b.a = rnd() * 6.283; b.r = Math.sqrt(-Math.log(1 - 0.93 * rnd())); }
      const flare = 1 + 1.6 * Math.exp(-(b.z - z0) / 110) + 0.7 * Math.max(0, (f - 0.9) / 0.1), r = b.r * c.r * Rg * flare + 10 * Math.sin(b.w + b.z / 60), x = c.x + r * Math.cos(b.a), z = c.z + r * Math.sin(b.a);
      const q = climb(w * 0.72), m = 0.45;
      pos[k * 3] = x; pos[k * 3 + 1] = Math.max(b.z, ground(x, z) + 8); pos[k * 3 + 2] = z;
      pc[k * 4] = q[0] * (1 - m) + m; pc[k * 4 + 1] = q[1] * (1 - m) + m; pc[k * 4 + 2] = q[2] * (1 - m) + m; pc[k * 4 + 3] = 0.6 * Math.min(1, f * 14) * Math.min(1, (1 - f) * 10); ps[k] = 52 * b.s;
    });
    bg.attributes.position.needsUpdate = bg.attributes.tint.needsUpdate = bg.attributes.size.needsUpdate = true;
  };
  if (C.cu) G.air.add(cumulus(THREE, top.x, P.ceil, -top.y, Math.min(520, 220 + 0.12 * (P.ceil - z0)), 40, 0.7));

  // --- planeur sur la spirale conseillée, avec la trace de ses derniers tours
  const bb = P.bestBank, gl = glider(THREE, 0xffffff, 3.2), NT = 220, tail = [], tp = new Float32Array(NT * 6), tg = new THREE.BufferGeometry();
  tg.setAttribute("position", new THREE.BufferAttribute(tp, 3));
  const tix = []; for (let k = 0; k < NT - 1; k++) { const a = k * 2; tix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } tg.setIndex(tix);
  const tm = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })); tm.frustumCulled = false; tm.renderOrder = 7;
  G.air.add(gl, tm);
  let ga = Math.min(z0 + 0.35 * (P.ceil - z0), P.ceil - 60), th = 0, acc = 0;
  const lg = V.labels.add("", new THREE.Vector3(), { kind: "g", cls: "strong", prio: 9, dy: -22 }); lg.layer = "air";
  const fly = dt => {
    const c = at(ga); ga += Math.max(0.3, c.vz) * dt * ACC; th += bb.V / bb.R * dt * ACC;
    if (ga > P.ceil - 40) { ga = z0 + 150; tail.length = 0; }
    const x = c.x + bb.R * Math.cos(th), z = c.z + bb.R * Math.sin(th);
    gl.position.set(x, ga, z); gl.rotation.set(0, -(th + Math.PI), -bb.deg * D2R);
    acc += dt; if (acc > 0.03) { acc = 0; tail.push([x, ga, z]); if (tail.length > NT) tail.shift(); }
    const m = tail.length; for (let k = 0; k < NT; k++) { const q = tail[Math.min(m - 1, k)] || [x, ga, z], h = 1 + 5 * Math.min(1, k / Math.max(1, m)); tp.set([q[0], q[1] - h, q[2], q[0], q[1] + h, q[2]], k * 6); }
    tg.attributes.position.needsUpdate = true;
    lg.pos.copy(gl.position); const t = `${km(ga)} m · +${fr(Math.max(0, c.vz))} m/s`; if (t !== lg.t) { lg.t = t; lg.el.textContent = t; lg.w = 0; }
  };

  // --- repères
  const lab = (t, x, y, z, o = {}) => { const l = V.labels.add(t, new THREE.Vector3(x, y, z), o); l.layer = o.layer; l.off = o.layer && show[o.layer] === false; return l; };
  lab(`<b>plafond ${km(P.ceil)} m</b>${P.ceilHi - P.ceilLo > 150 ? `<br>${km(P.ceilLo)} à ${km(P.ceilHi)} m` : ""}`, top.x, P.ceil, -top.y, { cls: "strong", prio: 10, dx: C.cu ? 0 : 0, dy: C.cu ? 26 : -20 });
  lab(`<b>départ ${km(z0)} m</b>`, 0, Math.max(z0, ground(0, 0)), 0, { cls: "strong", prio: 8, dy: 16 });
  const pas = P.ceil - z0 > 2200 ? 500 : 250;
  for (let z = Math.ceil((z0 + 120) / pas) * pas; z < P.ceil - 120; z += pas) { const c = at(z); lab(km(z) + " –", c.x, z, c.z, { cls: "tick", prio: 2, dx: -58 }); }
  lab("N ↑", 0, ground(0, -1900) + 60, -1900, { cls: "north", prio: 3 });
  if (P.lid) {
    const lid = new THREE.Mesh(new THREE.CircleGeometry(2600, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }));
    lid.position.set(0, P.lid, 0); G.air.add(lid); lab(`couvercle de l'air de vallée ~${km(P.lid)} m`, 1500, P.lid, 1500, { prio: 4, layer: "air" });
  }

  // --- ce qui est posé sur le sol : refait quand le relief fin arrive
  const paths = [];
  if (C.feed) for (const q of C.feed.paths) { const a = []; for (let k = 0; k < q.length; k += 2) a.push([(q[k] - P.i) * P.dx, (q[k + 1] - P.j) * P.dx]); if (a.length > 1) paths.push(a); }
  const bead = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xd6fbff, size: 46, map: cloudTexture(THREE), transparent: true, depthWrite: false })); bead.frustumCulled = false; bead.renderOrder = 4;
  const beads = []; paths.forEach((a, k) => { let s = 0; const cum = [0]; for (let q = 1; q < a.length; q++) cum.push(s += Math.hypot(a[q][0] - a[q - 1][0], a[q][1] - a[q - 1][1])); for (let q = 0; q < s; q += 260) beads.push({ a, cum, s, d: q }); });
  const bp = new Float32Array(beads.length * 3); bead.geometry.setAttribute("position", new THREE.BufferAttribute(bp, 3));
  const wind = dt => {
    beads.forEach((b, k) => {
      b.d = (b.d + 4 * dt * ACC) % b.s; let q = 1; while (q < b.cum.length - 1 && b.cum[q] < b.d) q++;
      const f = (b.d - b.cum[q - 1]) / Math.max(1, b.cum[q] - b.cum[q - 1]), x = b.a[q - 1][0] + (b.a[q][0] - b.a[q - 1][0]) * f, z = b.a[q - 1][1] + (b.a[q][1] - b.a[q - 1][1]) * f;
      bp.set([x, ground(x, z) + 22, z], k * 3);
    });
    if (beads.length) bead.geometry.attributes.position.needsUpdate = true;
  };
  const empty = g => { for (const m of [...g.children]) { g.remove(m); if (m !== bead) { m.geometry.dispose(); m.material.dispose(); } } };
  dress = () => {
    empty(G.zones); empty(G.sol); empty(G.chaleur);
    if (P.ell) for (const [q, w, op, da] of [[Math.sqrt(1.386 / 5.991), 16, 0.95, 0], [1, 12, 0.75, 90]]) {
      const pts = [], ca = Math.cos(P.ell.eang), sa = Math.sin(P.ell.eang);
      for (let k = 0; k <= 72; k++) { const t = k / 72 * 2 * Math.PI, u = q * P.ell.ea * Math.cos(t), v = q * P.ell.eb * Math.sin(t); pts.push([P.ell.ex + u * ca - v * sa, -(P.ell.ey + u * sa + v * ca)]); }
      G.zones.add(drape(THREE, ter, pts, w, 0xffffff, op, 10, da));
    }
    for (const a of paths) G.sol.add(drape(THREE, ter, a, 9, 0x9be7f5, 0.55, 9));
    G.sol.add(bead);
    // chaleur rendue à l'air par le sol
    const p = [], c = [], ix = [], S = 2, w = (P.w - 1) * S + 1, h = (P.h - 1) * S + 1;
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) {
      const x = (P.i0 - P.i + a / S) * P.dx, z = (P.j0 - P.j + b / S) * P.dx, q = Math.min(P.h - 1, Math.round(b / S)) * P.w + Math.min(P.w - 1, Math.round(a / S));
      p.push(x, ground(x, z) + 7, z); c.push(...col3(SCALES.heat.col(P.heat[q] * 2)));
      if (a < w - 1 && b < h - 1) { const k = b * w + a; ix.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix);
    G.chaleur.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })));
  };
  dress();
  if (P.ell) { const x = P.ell.ex + P.ell.ea * Math.cos(P.ell.eang), z = -(P.ell.ey + P.ell.ea * Math.sin(P.ell.eang)); lab("la pompe est dans ce cercle 95 fois sur 100", x, ground(x, z) + 40, z, { prio: 1, layer: "zones" }); }

  // --- vraies spirales des planeurs de la base
  Promise.resolve(C.traces).then(R => {
    if (!R || V.job !== my) return;
    for (const r of R) {
      const S = smoothTrack(r.pts.map(q => ({ t: q.t, lat: q.y, lon: q.x, alt: q.z })), 1.2), pts = S.map(q => [q.lon, q.alt, -q.lat]);
      const cs = S.map((_, k) => { const a = S[Math.max(0, k - 9)], b = S[Math.min(S.length - 1, k + 9)], v = (b.alt - a.alt) / Math.max(1, b.t - a.t); return v > 0 ? climb(v) : [0.62, 0.74, 0.95]; });
      const m = ribbon(THREE, pts, cs, 2.6, { opacity: 0.85, cut: k => S[k].gap }); m.renderOrder = 3; G.traces.add(m);
      const lp = new THREE.BufferGeometry(); lp.setAttribute("position", new THREE.Float32BufferAttribute(pts.flat(), 3)); lp.setAttribute("color", new THREE.Float32BufferAttribute(cs.flat(), 3));
      const ln = new THREE.Line(lp, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 })); ln.frustumCulled = false; G.traces.add(ln);
    }
  }).catch(() => {});

  V.frame = dt => { if (show.air) { blow(dt); fly(dt); } if (show.sol) wind(dt); bm.uniforms.h.value = V.renderer.domElement.height / 2; };
  blow(0); fly(0.01); wind(0);
  // --- caméra : la colonne entière dans l'image, du côté dégagé et de préférence éclairé
  V.on = true; V.size();
  const tan = Math.tan(20 * D2R), asp = V.camera.aspect || 1.5, H = P.ceil - z0, drift = Math.hypot(top.x, top.y), side = Math.atan2(top.x, top.y), target = new THREE.Vector3(top.x * 0.5, z0 + H * 0.48, -top.y * 0.5);
  const d = Math.min(9000, Math.max(H * 0.72 / tan, (drift * 0.5 + 550) / (tan * asp), 1900)), e = 13 * D2R; let best = null;
  for (let k = 0; k < 24; k++) {
    const a = k * 15 * D2R, ux = Math.sin(a), uz = -Math.cos(a); let c = 1e9;
    for (let f = 0.12; f <= 1; f += 0.08) { const x = target.x + ux * d * Math.cos(e) * f, z = target.z + uz * d * Math.cos(e) * f, y0 = z0 + 80 + (target.y + d * Math.sin(e) - z0 - 80) * f; c = Math.min(c, y0 - ground(x, z)); }
    // de profil par rapport à la dérive, sinon la colonne est vue en enfilade
    const s = Math.min(150, c) + 45 * Math.cos(a - (C.sun ? C.sun.az : 200) * D2R) + Math.min(90, drift * 0.1) * Math.abs(Math.sin(a - side));
    if (!best || s > best.s) best = { s, ux, uz };
  }
  V.camera.position.set(target.x + best.ux * d * Math.cos(e), target.y + d * Math.sin(e), target.z + best.uz * d * Math.cos(e));
  V.controls.target.copy(target); V.controls.autoRotate = !calm(); V.controls.autoRotateSpeed = 0.35; V.controls.update();
  toggleLayer("air", show.air);
  window.__pump3d = V;                                  // débogage dans la console
}

// ---------------------------------------------------------------- texte et graphiques
export function pumpText(P, real = []) {
  const bb = P.bestBank, at = d => P.banks.find(b => b.deg === d), b35 = at(35), b45 = at(45);
  const mid = P.levels[12], out = [];
  const last = P.levels[P.levels.length - 1], drift = Math.hypot(last.x, last.y);
  out.push(`Vz au vario <b>+${fr(Math.max(0, P.vz))} m/s</b>${P.vzLo != null ? ` (95 % : ${fr(Math.max(0, P.vzLo))} à ${fr(P.vzHi)})` : ""} · plafond <b>${km(P.ceil)} m</b>${P.ceilHi - P.ceilLo > 150 ? ` (${km(P.ceilLo)} à ${km(P.ceilHi)})` : ""}.`);
  if (real.length) {
    const v = real.map(r => r.vz).sort((a, b) => a - b), days = new Set(real.map(r => r.jour)).size, tops = real.map(r => r.top).sort((a, b) => a - b);
    out.push(`<b>Déjà prise ici</b> : ${real.length} spirale${real.length > 1 ? "s" : ""} relevée${real.length > 1 ? "s" : ""} à moins de 1,2 km, sur ${days} jour${days > 1 ? "s" : ""} ; vario médian +${fr(v[v.length >> 1])} m/s, sommets jusqu'à ${km(tops[tops.length - 1])} m. Leurs vraies traces sont dessinées en 3D, colorées par le vario.`);
  } else out.push(P.known != null && P.known < 0.3 ? "Aucune spirale relevée ici, mais nos traces passent peu dans ce secteur : pompe prévue par le calcul seul."
    : "Aucune spirale relevée à moins de 1,2 km alors que des planeurs de la base passent dans le secteur : à prendre avec prudence.");
  out.push(`Largeur habituelle : l'air monte à plus de la moitié de la vitesse du cœur sur <b>${Math.round(2 * mid.rHalf / 10) * 10} m</b> de diamètre à mi-hauteur ; une pompe sur deux est entre ${Math.round(2 * mid.rHalf * P.quart[0] / 10) * 10} et ${Math.round(2 * mid.rHalf * P.quart[1] / 10) * 10} m.`);
  const e45 = at(45).vzN, e30 = at(30).vzN, etroite = Math.abs(e45 - e30) < 0.15 ? "Même constat dans une pompe étroite." : `Dans une pompe étroite : ${fr(e45)} m/s à 45° contre ${fr(e30)} à 30°.`;
  out.push(`<b>Inclinaison : ${Math.round(bb.deg / 5) * 5}°</b> vers ${Math.round(bb.V * 3.6)} km/h (rayon ${Math.round(bb.R)} m) dans une pompe de largeur courante. De 30 à 45°, l'écart est faible (${fr(b35.vz)} m/s à 35°, ${fr(b45.vz)} à 45°) ; mieux vaut bien centrer que serrer. ${etroite}`);
  out.push(`Irrégularités : au cours d'un même tour, la vitesse de l'air varie couramment de ± ${fr(P.tour)} m/s. La force, elle, change peu avec l'altitude : un peu moins en bas, environ 20 % de moins dans le dernier dixième de la montée.`
    + (P.shear * 3.6 > 15 ? ` Le vent change de ${Math.round(P.shear * 3.6)} km/h entre le bas et le haut : pompe penchée, souvent hachée.` : ""));
  if (drift > 300) out.push(`La colonne dérive d'environ ${km(drift)} m ${vers(Math.atan2(last.x, last.y) * 180 / Math.PI)} jusqu'au plafond.`);
  if (P.shared > 0.05) out.push(`Air partagé : ${Math.round(P.shared * 100)} % de la chaleur de son bassin est aussi captée par une pompe voisine.`);
  if (P.lid) out.push(`Couvercle de l'air de vallée vers ${km(P.lid)} m : les thermiques partis du bas de la vallée s'y arrêtent souvent ; au-dessus, il faut rejoindre les pentes plus hautes.`);
  return out.join("<br>");
}

function axes(g, W, H, L0, R0, T0, B0) { return { X0: L0, X1: W - R0, Y0: T0, Y1: H - B0 }; }

export function drawProfile(c, P) {
  const g = c.getContext("2d"), W = c.width, H = c.height, cs = getComputedStyle(document.documentElement), col = k => cs.getPropertyValue(k).trim();
  g.clearRect(0, 0, W, H);
  const L = P.levels;
  const zmin = P.z0, zmax = Math.max(P.ceil, P.top) + 150;
  const vmax = Math.min(12, Math.ceil(Math.max(...L.map(l => l.core)) + 0.5)), vmin = Math.min(-1, Math.floor(Math.min(...L.map(l => l.best.vz)) - 0.85));
  const A = axes(g, W, H, 64, 16, 44, 46);
  const x = v => A.X0 + (v - vmin) / (vmax - vmin) * (A.X1 - A.X0), y = z => A.Y1 - (z - zmin) / (zmax - zmin) * (A.Y1 - A.Y0);
  g.font = "15px system-ui, sans-serif"; g.lineWidth = 1; g.strokeStyle = col("--line"); g.fillStyle = col("--muted");
  g.textAlign = "right";
  const zs = Math.max(250, Math.round((zmax - zmin) / 6 / 250) * 250);
  for (let z = Math.ceil(zmin / zs) * zs; z <= zmax; z += zs) { g.beginPath(); g.moveTo(A.X0, y(z)); g.lineTo(A.X1, y(z)); g.stroke(); g.fillText(km(z) + " m", A.X0 - 6, y(z) + 5); }
  g.textAlign = "center";
  for (let v = vmin; v <= vmax; v += vmax - vmin > 8 ? 2 : 1) { g.beginPath(); g.moveTo(x(v), A.Y0); g.lineTo(x(v), A.Y1); g.stroke(); g.fillText(String(v), x(v), A.Y1 + 20); }
  g.fillText("vitesse verticale (m/s)", (A.X0 + A.X1) / 2, H - 6);
  g.strokeStyle = col("--muted"); g.lineWidth = 1.5; g.beginPath(); g.moveTo(x(0), A.Y0); g.lineTo(x(0), A.Y1); g.stroke();
  g.setLineDash([4, 4]); g.strokeStyle = col("--fg"); g.beginPath(); g.moveTo(A.X0, y(P.ceil)); g.lineTo(A.X1, y(P.ceil)); g.stroke(); g.setLineDash([]);
  g.fillStyle = col("--fg"); g.textAlign = "left"; g.fillText("plafond " + km(P.ceil) + " m", A.X0 + 6, y(P.ceil) - 6);
  if (P.lid && P.lid > zmin && P.lid < zmax) { g.fillStyle = "rgba(251,191,36,.18)"; g.fillRect(A.X0, y(P.lid + 300), A.X1 - A.X0, y(P.lid) - y(P.lid + 300)); }
  const line = (get, color, w, dash = []) => { g.strokeStyle = color; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); L.forEach((l, k) => { const px = x(get(l)), py = y(l.z); k ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke(); g.setLineDash([]); };
  // dispersion relevée d'une pompe à l'autre : ± 0,85 m/s autour de la Vz prévue
  g.fillStyle = "rgba(240,239,236,.14)"; g.beginPath();
  L.forEach((l, k) => (k ? g.lineTo(x(l.best.vz - 0.85), y(l.z)) : g.moveTo(x(l.best.vz - 0.85), y(l.z)))); L.slice().reverse().forEach(l => g.lineTo(x(l.best.vz + 0.85), y(l.z))); g.closePath(); g.fill();
  line(l => l.core, "#ef4444", 3.5);
  line(l => l.best.vz, col("--fg"), 3);
  // légende
  g.font = "14px system-ui, sans-serif";
  const leg = [["#ef4444", "air au cœur"], [col("--fg"), "au vario"], ["rgba(240,239,236,.35)", "dispersion habituelle (± 0,85 m/s)"]];
  let lx = A.X0;
  for (const [cc, t] of leg) { g.fillStyle = cc; g.fillRect(lx, 14, 16, 4); g.fillStyle = col("--ink2"); g.fillText(t, lx + 22, 20); lx += 32 + g.measureText(t).width; }
}

export function drawBank(c, P) {
  const g = c.getContext("2d"), W = c.width, H = c.height, cs = getComputedStyle(document.documentElement), col = k => cs.getPropertyValue(k).trim();
  g.clearRect(0, 0, W, H);
  const B = P.banks, A = axes(g, W, H, 56, 20, 40, 58), all = B.flatMap(b => [b.vz, b.vzN, b.vzW]);
  const vmin = Math.floor(Math.min(0, ...all)), vmax = Math.ceil(Math.max(1, ...all) + 0.2);
  const x = d => A.X0 + (d - 25) / 35 * (A.X1 - A.X0), y = v => A.Y1 - (v - vmin) / (vmax - vmin) * (A.Y1 - A.Y0);
  g.font = "14px system-ui, sans-serif"; g.strokeStyle = col("--line"); g.fillStyle = col("--muted"); g.lineWidth = 1;
  g.textAlign = "right";
  for (let v = vmin; v <= vmax; v++) { g.beginPath(); g.moveTo(A.X0, y(v)); g.lineTo(A.X1, y(v)); g.stroke(); g.fillText(String(v), A.X0 - 6, y(v) + 5); }
  g.textAlign = "center";
  for (const b of B) if (b.deg % 5 === 0) g.fillText(b.deg + "°", x(b.deg), A.Y1 + 18);
  g.font = "13px system-ui, sans-serif";
  for (const b of B) if (b.deg === 30 || b.deg === 45 || b.deg === 57.5) g.fillText(`${Math.round(b.V * 3.6)} km/h · ${Math.round(b.R)} m`, x(b.deg), A.Y1 + 36);
  g.font = "14px system-ui, sans-serif"; g.fillText("inclinaison (vitesse et rayon de la spirale)", (A.X0 + A.X1) / 2, H - 4);
  const line = (k, color, w, dash) => { g.strokeStyle = color; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); B.forEach((b, q) => (q ? g.lineTo(x(b.deg), y(b[k])) : g.moveTo(x(b.deg), y(b[k])))); g.stroke(); g.setLineDash([]); };
  line("vzW", "#2dd4a7", 2, [7, 5]); line("vzN", "#60a5fa", 2, [7, 5]); line("vz", col("--fg"), 3, []);
  const bb = P.bestBank;
  g.fillStyle = "#f97316"; g.beginPath(); g.arc(x(bb.deg), y(bb.vz), 7, 0, 2 * Math.PI); g.fill();
  g.textAlign = "left"; let lx = A.X0;
  for (const [cc, t] of [[col("--fg"), "Vz au vario, pompe courante"], ["#2dd4a7", "large"], ["#60a5fa", "étroite"]]) { g.fillStyle = cc; g.fillRect(lx, 14, 16, 4); g.fillStyle = col("--ink2"); g.fillText(t, lx + 22, 20); lx += 36 + g.measureText(t).width; }
}
