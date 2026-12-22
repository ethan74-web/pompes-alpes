// Fenêtre « la pompe en 3D » : relief autour du départ, colonne d'une pompe moyenne (forme relevée dans les spirales),
// spirales réelles d'autres jours au même endroit, zones où la trouver, spirale conseillée, air qui la nourrit ; profils de vitesse selon l'altitude et Vz selon l'inclinaison.
// three.js n'est chargé qu'à la première ouverture.
import { SCALES, css } from "./scales.js";

const fr = (x, n = 1) => x.toFixed(n).replace(".", ",").replace(/^-0,0$/, "0,0");
const km = x => String(Math.round(x / 50) * 50).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const cardinal = d => ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"][Math.round(((d % 360) + 360) % 360 / 45) % 8];
const vers = d => { const c = cardinal(d); return c === "est" || c === "ouest" ? "vers l'" + c : "vers le " + c; };

let threeP = null;
function loadScript(src) {
  return new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = src; s.crossOrigin = "anonymous";
    s.onload = ok; s.onerror = () => ko(new Error("chargement impossible de " + src));
    document.head.appendChild(s);
  });
}
export function three() {
  if (!threeP) threeP = (async () => {
    await loadScript("https://unpkg.com/three@0.128.0/build/three.min.js");
    await loadScript("https://unpkg.com/three@0.128.0/examples/js/controls/OrbitControls.js");
    return window.THREE;
  })();
  return threeP;
}

let R = null;
function setup(THREE, el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  el.appendChild(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(42, 1, 20, 80000);
  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.autoRotate = true; controls.autoRotateSpeed = 0.5;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.addEventListener("start", () => { controls.autoRotate = false; });
  R = { THREE, renderer, camera, controls, scene: null, el, labels: [], on: false };
  new ResizeObserver(resize).observe(el);
  const loop = () => {
    requestAnimationFrame(loop);
    if (!R.on || !R.scene) return;
    controls.update();
    renderer.render(R.scene, camera);
    placeLabels();
  };
  loop();
}
function resize() {
  if (!R) return;
  const w = R.el.clientWidth, h = R.el.clientHeight;
  if (!w || !h) return;
  R.renderer.setSize(w, h);
  R.camera.aspect = w / h; R.camera.updateProjectionMatrix();
}
function placeLabels() {
  const w = R.el.clientWidth, h = R.el.clientHeight, v = new R.THREE.Vector3();
  for (const L of R.labels) {
    v.copy(L.pos).project(R.camera);
    const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
    L.el.style.display = vis ? "" : "none";
    if (vis) { L.el.style.left = ((v.x + 1) / 2 * w) + "px"; L.el.style.top = ((1 - v.y) / 2 * h) + "px"; }
  }
}
export function pause3D() { if (R) R.on = false; }

/**
 * Construit la scène pour la pompe P (worker : pumpStructure) ; feed : trajets d'alimentation éventuels ;
 * real : spirales relevées autour, sur d'autres vols [{ x, y, x1, y1 (m, est et nord), base, top, vz, r }].
 */
export async function showPump3D(el, P, feed, real = []) {
  const THREE = await three();
  if (!R) setup(THREE, el);
  R.on = true;
  for (const L of R.labels) L.el.remove();
  R.labels = [];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x10161b);
  scene.add(new THREE.HemisphereLight(0xe8eef8, 0x3a352b, 0.85));
  const sun = new THREE.DirectionalLight(0xffffff, 0.75); sun.position.set(-0.5, 1, 0.8); scene.add(sun);
  let base = 1e9;
  for (const e of P.elev) base = Math.min(base, e);
  const X = ii => (ii + P.i0 - P.i) * P.dx, Z = jj => (jj + P.j0 - P.j) * P.dx, Y = z => z - base;
  // relief coloré par la chaleur rendue à l'air
  const n = P.w * P.h, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), heat = SCALES.heat.col;
  for (let jj = 0; jj < P.h; jj++) for (let ii = 0; ii < P.w; ii++) {
    const q = jj * P.w + ii, c = heat(P.heat[q] * 2), g = 0.55;
    pos.set([X(ii), Y(P.elev[q]), Z(jj)], q * 3);
    col.set([(c[0] * g + 90 * (1 - g)) / 255, (c[1] * g + 88 * (1 - g)) / 255, (c[2] * g + 80 * (1 - g)) / 255], q * 3);
  }
  const idx = [];
  for (let jj = 0; jj < P.h - 1; jj++) for (let ii = 0; ii < P.w - 1; ii++) {
    const a = jj * P.w + ii, b = a + 1, c = a + P.w, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  tg.setAttribute("color", new THREE.BufferAttribute(col, 3));
  tg.setIndex(idx); tg.computeVertexNormals();
  scene.add(new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  const ground = (x, z) => {
    const ii = Math.round(x / P.dx + P.i - P.i0), jj = Math.round(z / P.dx + P.j - P.j0);
    if (ii < 0 || jj < 0 || ii >= P.w || jj >= P.h) return null;
    return Y(P.elev[jj * P.w + ii]);
  };
  // colonne prévue : l'air y monte à plus de la moitié de la vitesse du cœur ; voiles : largeur d'une pompe étroite ou large
  // (quartiles relevés dans les spirales). Volontairement translucide : c'est une pompe moyenne, pas un tube solide.
  const L = P.levels, NS = 32, half = Math.sqrt(Math.LN2);
  const tube = (rOf, colOf, opacity) => {
    const p = new Float32Array(L.length * NS * 3), c = new Float32Array(L.length * NS * 3), ix = [];
    L.forEach((lv, k) => {
      const r = Math.max(4, rOf(lv)), cc = colOf(lv);
      for (let s = 0; s < NS; s++) {
        const t = s / NS * 2 * Math.PI, o = (k * NS + s) * 3;
        p[o] = lv.x + r * Math.cos(t); p[o + 1] = Y(lv.z); p[o + 2] = -lv.y + r * Math.sin(t);
        c[o] = cc[0] / 255; c[o + 1] = cc[1] / 255; c[o + 2] = cc[2] / 255;
      }
      if (k < L.length - 1) for (let s = 0; s < NS; s++) {
        const a = k * NS + s, b = k * NS + (s + 1) % NS, d = a + NS, e = b + NS;
        ix.push(a, d, b, b, d, e);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    g.setIndex(ix); g.computeVertexNormals();
    return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
  };
  const vcol = lv => SCALES.climb.col(Math.min(6, Math.max(0.3, lv.best.vz)));
  scene.add(tube(lv => lv.rLo * half, vcol, 0.42), tube(lv => lv.rHalf, vcol, 0.22), tube(lv => lv.rHi * half, () => [235, 240, 245], 0.10));
  // où la chercher : zones à 50 % et 95 % posées sur le relief
  if (P.ell) for (const [q, color, op] of [[Math.sqrt(1.386 / 5.991), 0xffffff, 0.95], [1, 0xffffff, 0.45]]) {
    const pts = [], ca = Math.cos(P.ell.eang), sa = Math.sin(P.ell.eang);
    for (let k = 0; k <= 72; k++) {
      const t = k / 72 * 2 * Math.PI, u = q * P.ell.ea * Math.cos(t), v = q * P.ell.eb * Math.sin(t);
      const x = P.ell.ex + u * ca - v * sa, z = -(P.ell.ey + u * sa + v * ca), y = ground(x, z);
      if (y != null) pts.push(new THREE.Vector3(x, y + 30, z)); else if (pts.length > 1) { scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.splice(0)), new THREE.LineBasicMaterial({ color, transparent: true, opacity: op }))); }
    }
    if (pts.length > 1) scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity: op })));
  }
  // spirales réellement relevées ici d'autres jours : hélices à leur place, leur rayon et leur altitude, couleur = vario moyen
  for (const r of real) {
    const turns = Math.min(30, Math.max(2, (r.top - r.base) / Math.max(0.4, r.vz) / 24)), n = Math.round(turns * 20), pts = [];
    for (let k = 0; k <= n; k++) {
      const f = k / n, t = f * turns * 2 * Math.PI;
      pts.push(new THREE.Vector3(r.x + (r.x1 - r.x) * f + r.r * Math.cos(t), Y(r.base + (r.top - r.base) * f), -(r.y + (r.y1 - r.y) * f) + r.r * Math.sin(t)));
    }
    const c = SCALES.climb.col(Math.min(6, Math.max(0.3, r.vz)));
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255), transparent: true, opacity: 0.75 })));
  }
  const mid = L[Math.round(L.length / 2)], bb = P.bestBank;
  const gl = new THREE.Mesh(new THREE.TorusGeometry(bb.R, 4, 6, 64), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
  gl.rotation.x = Math.PI / 2; gl.position.set(mid.x, Y(mid.z), -mid.y); scene.add(gl);
  // points de convergence d'où l'air chaud part vraiment, et trajets de l'air près du sol
  const smax = P.sources.length ? P.sources[0][2] : 1;
  for (const [ii, jj, wt] of P.sources) {
    const x = (ii - P.i) * P.dx, z = (jj - P.j) * P.dx, y = ground(x, z);
    if (y == null) continue;
    const s = new THREE.Mesh(new THREE.SphereGeometry(10 + 40 * Math.sqrt(wt / smax), 12, 8), new THREE.MeshBasicMaterial({ color: 0xa5f3fc, transparent: true, opacity: 0.85 }));
    s.position.set(x, y + 10, z); scene.add(s);
  }
  if (feed) for (const path of feed.paths) {
    const pts = [];
    for (let k = 0; k < path.length; k += 2) {
      const x = (path[k] - P.i) * P.dx, z = (path[k + 1] - P.j) * P.dx, y = ground(x, z);
      if (y != null) pts.push(new THREE.Vector3(x, y + 25, z));
    }
    if (pts.length > 1) scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xa5f3fc })));
  }
  // repères
  const label = (text, x, y, z, cls = "") => {
    const d = document.createElement("div");
    d.className = "lbl " + cls; d.textContent = text; R.el.appendChild(d);
    R.labels.push({ el: d, pos: new THREE.Vector3(x, y, z) });
  };
  const top = L[L.length - 1];
  label(P.ceilHi - P.ceilLo > 150 ? `plafond ${km(P.ceil)} m (${km(P.ceilLo)} à ${km(P.ceilHi)})` : `plafond ${km(P.ceil)} m`, top.x, Y(top.z) + 120, -top.y);
  label(`départ ${km(P.z0)} m`, 0, Y(P.z0) - 90, 0);
  label(`${Math.round(bb.deg / 5) * 5}° · ${Math.round(bb.V * 3.6)} km/h`, mid.x + bb.R + 160, Y(mid.z), -mid.y);
  if (P.lid) {
    const lid = new THREE.Mesh(new THREE.PlaneGeometry(P.w * P.dx, P.h * P.dx), new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
    lid.rotation.x = -Math.PI / 2; lid.position.set(X((P.w - 1) / 2), Y(P.lid), Z((P.h - 1) / 2)); scene.add(lid);
    label(`couvercle de l'air de vallée ~${km(P.lid)} m`, X(0) + 500, Y(P.lid) + 60, Z(0) + 300);
  }
  const span = Math.max(P.w, P.h) * P.dx;
  label("N", 0, Y(P.z0) + 40, Z(0) + 200, "north");
  // règle des altitudes au coin nord-est (au fond, vu depuis le sud-ouest)
  const cx = X(P.w - 1), cz = Z(0);
  const z1 = Math.ceil(base / 500) * 500, z2 = Math.max(P.ceil, P.top) + 300;
  const rp = [];
  for (let z = z1; z <= z2; z += 500) { rp.push(new THREE.Vector3(cx, Y(z), cz), new THREE.Vector3(cx + 120, Y(z), cz)); label(`${km(z)} m`, cx - 260, Y(z), cz); }
  rp.push(new THREE.Vector3(cx, Y(z1), cz), new THREE.Vector3(cx, Y(z2 - 300), cz));
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rp), new THREE.LineBasicMaterial({ color: 0x8b8f93 })));
  R.scene = scene;
  // caméra : depuis le sud-ouest, un peu au-dessus, assez loin pour voir le relief et toute la colonne (dérive comprise)
  const H = Math.max(P.ceil, P.top) - base, dr = Math.hypot(top.x, top.y);
  const target = new THREE.Vector3(top.x * 0.4, (Y(P.z0) + Y(P.ceil)) / 2, -top.y * 0.4);
  const d = 1.15 * Math.max(span, H * 1.5, dr + span * 0.6);
  R.camera.position.set(target.x - d * 0.55, target.y + d * 0.42, target.z + d * 0.72);
  R.controls.target.copy(target); R.controls.autoRotate = true; R.controls.update();
  resize();
}

// ---------------------------------------------------------------- texte et graphiques
export function pumpText(P, real = []) {
  const bb = P.bestBank, at = d => P.banks.find(b => b.deg === d), b35 = at(35), b45 = at(45);
  const mid = P.levels[12], out = [];
  const last = P.levels[P.levels.length - 1], drift = Math.hypot(last.x, last.y);
  out.push(`Vz au vario <b>+${fr(Math.max(0, P.vz))} m/s</b>${P.vzLo != null ? ` (95 % : ${fr(Math.max(0, P.vzLo))} à ${fr(P.vzHi)})` : ""} · plafond <b>${km(P.ceil)} m</b>${P.ceilHi - P.ceilLo > 150 ? ` (${km(P.ceilLo)} à ${km(P.ceilHi)})` : ""}.`);
  if (real.length) {
    const v = real.map(r => r.vz).sort((a, b) => a - b), days = new Set(real.map(r => r.jour)).size, tops = real.map(r => r.top).sort((a, b) => a - b);
    out.push(`<b>Déjà prise ici</b> : ${real.length} spirale${real.length > 1 ? "s" : ""} relevée${real.length > 1 ? "s" : ""} à moins de 1,2 km, sur ${days} jour${days > 1 ? "s" : ""} ; vario médian +${fr(v[v.length >> 1])} m/s, sommets jusqu'à ${km(tops[tops.length - 1])} m. Elles sont tracées en 3D à leur vraie place.`);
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
