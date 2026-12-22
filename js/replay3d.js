// Rejeu d'un vol en 3D : relief habillé de la nature du sol (50 m autour du planeur), soleil de l'heure, trace lissée colorée
// par la Vz, ombre au sol, autres planeurs avec leur traîne, pompes prévues à l'heure du rejeu : colonnes d'air du départ au
// plafond, penchées par la dérive (couleur = Vz prévue, opacité = fiabilité, largeur grossie d'un tiers), cumulus au sommet.
import { SCALES } from "./scales.js";
import { Terrain, airMaterial, cloudTexture, glider, newScene, ribbon, three, view } from "./relief3d.js";

const fr = (x, n = 1) => x.toFixed(n).replace(".", ",").replace(/^-0,0$/, "0,0");
const km = x => String(Math.round(x / 50) * 50).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const D = 111320, D2R = Math.PI / 180;
const vcol = v => v >= 0.2 ? SCALES.climb.col(Math.min(6, v)).map(c => c / 255) : v > -1 ? [0.93, 0.95, 0.97] : [0.42, 0.62, 1];
const FAR = 24000, MAXP = 170;                          // pompes montrées : les plus proches, à moins de 24 km

let V = null;
export function pauseReplay3D() { if (V) V.on = false; }
/** Bandeau de commande de w × h px en bas à gauche : la vue se centre au-dessus, ou à sa droite s'il laisse la place (téléphone couché). */
export function setPad(w, h) {
  if (!V) return;
  const side = w < 0.7 * V.el.clientWidth, x = side ? w : 0, y = side ? 0 : h;
  if (V.padX !== x || V.pad !== y) { V.padX = x; V.pad = V.labels.pad = y; V.size(); }
}
export function setFollow(on) { if (V) V.follow = on; }

/** C : { meta, elev, S (trace lissée), vz (Vz de chaque point de S), sun: { el, az } }. */
export async function openReplay3D(el, C) {
  const THREE = await three();
  if (!V) { V = view(THREE, el, { fov: 50, near: 15, far: 160000, minD: 120, maxD: 60000 }); V.follow = true; window.__replay3d = V; }
  V.on = true;
  if (V.S === C.S && V.scene) { V.size(); return; }
  V.S = C.S;
  const { S } = C, n = S.length, lat0 = S[0].lat, lon0 = S[0].lon, cl = Math.cos(lat0 * D2R), scene = newScene(V, C.sun, [16000, 60000]);
  V.X = lon => (lon - lon0) * D * cl; V.Z = lat => -(lat - lat0) * D;
  const ter = new Terrain(V, { meta: C.meta, elev: C.elev, X: V.X, Z: V.Z, rFine: 7000, rFar: 55000 });
  // trace : ruban pour la partie volée (doublé d'un trait, visible de loin), trait pâle pour la suite
  const pts = S.map(f => [V.X(f.lon), f.alt, V.Z(f.lat)]), cs = Array.from(C.vz, vcol);
  const rib = ribbon(THREE, pts, cs, 9, { cut: k => S[k].gap });
  const P = new THREE.Float32BufferAttribute(pts.flat(), 3), ix = []; for (let k = 1; k < n; k++) ix.push(...(S[k].gap ? [k, k] : [k - 1, k]));
  const seg = m => { const g = new THREE.BufferGeometry(); g.setAttribute("position", P); g.setAttribute("color", new THREE.Float32BufferAttribute(cs.flat(), 3)); g.setIndex(ix); const l = new THREE.LineSegments(g, m); l.frustumCulled = false; return l; };
  const past = seg(new THREE.LineBasicMaterial({ vertexColors: true })), future = seg(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 }));
  // ombre au sol des dernières minutes et trait vertical sous le planeur
  const NS = 260, sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(NS * 6), 3));
  const si = []; for (let k = 0; k < NS - 1; k++) { const a = k * 2; si.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } sg.setIndex(si);
  const sh = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0x0a0f0a, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); sh.frustumCulled = false;
  const stick = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })); stick.frustumCulled = false;
  const gl = glider(THREE, 0xffffff, 7);                 // agrandi 7 fois pour rester visible
  scene.add(rib, past, future, sh, stick, gl);
  V.track = { rib, past, future, sh, stick, NS }; V.glider = gl; V.mates = []; V.spots = new THREE.Group(); scene.add(V.spots); V.spotKey = null; V.pos = null; V.first = true;
  V.frame = () => {
    if (!V.pos) return;
    if (V.follow) { const d = gl.position.clone().sub(V.controls.target); V.camera.position.add(d); V.controls.target.add(d); }
    ter.update(V.follow ? gl.position.x : V.controls.target.x, V.follow ? gl.position.z : V.controls.target.z);
  };
  V.size();
}

/** Planeur au point (lat, lon, alt), entre les points k et k + 1 de la trace lissée ; cap et inclinaison en radians. */
export function updateReplay3D(k, p, hd, bank) {
  if (!V || !V.scene || !V.track) return;
  const x = V.X(p.lon), z = V.Z(p.lat), T = V.track, g = V.terrain.ground(x, z), S = V.S;
  V.glider.position.set(x, p.alt, z); V.glider.rotation.set(0, -hd, -bank);
  if (V.first) {                                         // derrière et au-dessus du planeur
    V.first = false; const a = hd + 0.6;
    V.camera.position.set(x - Math.sin(a) * 2300, p.alt + 850, z + Math.cos(a) * 2300); V.controls.target.set(x, p.alt, z); V.terrain.update(x, z);
  }
  T.stick.position.set(x, p.alt, z); T.stick.scale.set(1, Math.max(1, p.alt - g), 1);
  T.rib.geometry.setDrawRange(0, 12 * k); T.past.geometry.setDrawRange(0, 2 * k); T.future.geometry.setDrawRange(2 * k, Infinity);
  // ombre : 6 dernières minutes, reposée sur le sol affiché
  const a = T.sh.geometry.attributes.position, st = Math.max(1, Math.floor(260 / T.NS)); let last = [x, z];
  for (let q = 0; q < T.NS; q++) {
    const i = Math.max(0, k - q * st), f = q ? S[i] : p, u = V.X(f.lon), w = V.Z(f.lat); let dx = last[0] - u, dz = last[1] - w; const l = Math.hypot(dx, dz) || 1; dx *= 9 / l; dz *= 9 / l;
    const y = V.terrain.ground(u, w) + 9; a.setXYZ(q * 2, u - dz, y, w + dx); a.setXYZ(q * 2 + 1, u + dz, y, w - dx); last = [u, w];
  }
  a.needsUpdate = true;
  V.pos = { lat: p.lat, lon: p.lon, alt: p.alt };
}

/** Autres planeurs du même jour : [{ lat, lon, alt, hd, bank, col, name, S, k }], avec la traîne de leurs 4 dernières minutes. */
export function setReplayMates(L) {
  if (!V || !V.scene || !V.mates) return;
  const THREE = V.THREE, M = V.mates, NT = 160;
  while (M.length < L.length) {
    const g = glider(THREE, 0xffffff, 6), b = new THREE.BufferGeometry(); b.setAttribute("position", new THREE.BufferAttribute(new Float32Array(NT * 3), 3));
    const t = new THREE.Line(b, new THREE.LineBasicMaterial({ color: 0xffffff })); t.frustumCulled = false; V.scene.add(g, t);
    M.push({ g, t, l: V.labels.add("", new THREE.Vector3(), { kind: "mate", cls: "strong", prio: 6, dy: -16 }) });
  }
  M.forEach((o, i) => {
    const m = L[i]; o.g.visible = o.t.visible = !!m; o.l.off = !m;
    if (!m) return;
    o.g.position.set(V.X(m.lon), m.alt, V.Z(m.lat)); o.g.rotation.set(0, -m.hd, -m.bank);
    if (o.name !== m.name + m.col) { o.name = m.name + m.col; o.g.userData.mat.color.set(m.col); o.g.userData.mat.emissive.set(m.col); o.t.material.color.set(m.col); o.l.el.innerHTML = `<span style="color:${m.col}">${m.name}</span>`; o.l.w = 0; }
    o.l.pos.copy(o.g.position);
    const a = o.t.geometry.attributes.position; let stop = null;
    for (let q = 0; q < NT; q++) { const f = q ? m.S[Math.max(0, m.k - q + 1)] : m, use = stop || f; a.setXYZ(q, V.X(use.lon), use.alt, V.Z(use.lat)); if (!stop && f.gap) stop = f; }
    a.needsUpdate = true;
  });
}

/** Pompes de l'heure (spots avec lat, lon) au-dessus de la fiabilité minimale, autour du planeur ; étiquettes des plus proches. */
export function setReplaySpots(spots, minP, key) {
  if (!V || !V.scene || !V.pos || !V.spots) return;
  const THREE = V.THREE, hx = V.X(V.pos.lon), hz = V.Z(V.pos.lat);
  if (key === V.spotKey && Math.hypot(hx - V.spotAt[0], hz - V.spotAt[1]) < 2500) return;
  V.spotKey = key; V.spotAt = [hx, hz];
  for (const c of V.spots.children) { c.geometry.dispose(); c.material.dispose(); }
  V.spots.clear(); V.labels.clear("spot");
  const L = (spots || []).filter(s => s.prob >= minP && s.vz >= 0.3 && s.ceil - s.elev >= 200).map(s => ({ s, x: V.X(s.lon), z: V.Z(s.lat) }))
    .map(o => ({ ...o, d: Math.hypot(o.x - hx, o.z - hz) })).filter(o => o.d < FAR).sort((a, b) => a.d - b.d).slice(0, MAXP);
  if (!L.length) return;
  // colonne unité ouverte (rayon 1, hauteur 1) ; chaque pompe la dilate et la penche
  const NC = 24, NH = 8, p = [], nr = [], hh = [], ix = [];
  for (let b = 0; b <= NH; b++) for (let a = 0; a <= NC; a++) {
    const t = a / NC * 2 * Math.PI, f = b / NH; p.push(Math.cos(t), f, Math.sin(t)); nr.push(Math.cos(t), 0, Math.sin(t)); hh.push(f);
    if (b < NH && a < NC) { const q = b * (NC + 1) + a; ix.push(q, q + NC + 1, q + 1, q + 1, q + NC + 1, q + NC + 2); }
  }
  const g = new THREE.InstancedBufferGeometry(), F = (a, m) => new THREE.Float32BufferAttribute(a, m);
  g.setAttribute("position", F(p, 3)); g.setAttribute("normal", F(nr, 3)); g.setAttribute("hh", F(hh, 1)); g.setIndex(ix);
  const tint = new Float32Array(L.length * 4), mesh = new THREE.InstancedMesh(g, airMaterial(THREE, true), L.length), m4 = new THREE.Matrix4(), cp = [], cc = [], cz = [];
  L.forEach(({ s, x, z }, k) => {
    const y0 = Math.min(s.elev, V.terrain.ground(x, z)) - 5, H = s.ceil - y0, r = 175, c = vcol(Math.max(0.3, s.vz));
    m4.set(r, s.tx, 0, x, 0, H, 0, y0, 0, -s.ty, r, z, 0, 0, 0, 1); mesh.setMatrixAt(k, m4);
    tint.set([...c, Math.min(0.85, 0.26 + 1.1 * s.prob)], k * 4);
    if (s.cu) for (let q = 0; q < 6; q++) { const a = q * 2.4 + k, d = q ? 230 : 0; cp.push(x + s.tx + d * Math.cos(a), s.ceil + 110 + (q % 3) * 45, z - s.ty + d * Math.sin(a)); const w = 0.86 + 0.07 * (q % 3); cc.push(w, w, w, 0.5); cz.push(620); }
  });
  g.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 4)); mesh.frustumCulled = false; mesh.renderOrder = 3; V.spots.add(mesh);
  if (cp.length) {
    const b = new THREE.BufferGeometry(); b.setAttribute("position", F(cp, 3)); b.setAttribute("tint", F(cc, 4)); b.setAttribute("size", F(cz, 1));
    const m = new THREE.Points(b, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: cloudTexture(THREE) }, h: { value: V.renderer.domElement.height / 2 } },
      vertexShader: "attribute vec4 tint; attribute float size; varying vec4 c; uniform float h; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); c = tint; c.a *= smoothstep(300.0, 1200.0, -p.z) * (1.0 - smoothstep(16000.0, 26000.0, -p.z)); gl_PointSize = min(1000.0, size * h * projectionMatrix[1][1] / -p.z); gl_Position = projectionMatrix * p; }",
      fragmentShader: "uniform sampler2D map; varying vec4 c; void main(){ gl_FragColor = vec4(c.rgb, c.a * texture2D(map, gl_PointCoord).a); }" }));
    m.frustumCulled = false; m.renderOrder = 4; V.spots.add(m);
  }
  L.slice(0, 9).forEach(({ s, x, z }, k) => V.labels.add(`+${fr(Math.max(0, s.vz))} m/s · ${km(s.ceil)} m<br><small>fiabilité ${Math.round(s.prob * 100)} %</small>`, new THREE.Vector3(x + s.tx, s.ceil, z - s.ty), { kind: "spot", cls: "spot3d", prio: 5 - k * 0.1, dy: -14 }));
}
