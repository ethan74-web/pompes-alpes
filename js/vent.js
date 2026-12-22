// Flèches de vent de la carte : un canevas à l'échelle de l'écran, redessiné après chaque déplacement ou zoom. L'écart entre
// flèches reste d'environ 58 pixels à tous les zooms ; chaque flèche est la moyenne du vent dans son carré.
const GAP = 58, PAD = 0.25, VIDE = -32768;

/** Grille { s : pas en mailles, w, h, d : Int16Array [u, v…] en cm/s }. Lue ainsi par la carte et par les balises. */
export function windLayer(L, pane) {
  return new (L.Layer.extend({
    onAdd(map) {
      const c = this._c = L.DomUtil.create("canvas", "leaflet-zoom-hide", map.getPane(pane));
      c.style.position = "absolute"; c.style.pointerEvents = "none";
      map.on("moveend resize", this.draw, this); map.on("zoomstart", this.hide, this); this.draw();
    },
    onRemove(map) { map.off("moveend resize", this.draw, this); map.off("zoomstart", this.hide, this); this._c.remove(); },
    hide() { this._c.style.display = "none"; },
    /** G : grille ou null ; meta : emprise de la carte calculée ; color : couleur des flèches. */
    set(G, meta, color) { this.G = G; this.meta = meta; this.color = color; if (this._map) this.draw(); },
    draw() {
      const map = this._map, c = this._c, g = c.getContext("2d"), G = this.G, m = this.meta, S = map.getSize(), r = Math.min(2, window.devicePixelRatio || 1);
      const off = map.containerPointToLayerPoint(S.multiplyBy(-PAD)).round(), W = Math.round(S.x * (1 + 2 * PAD)), H = Math.round(S.y * (1 + 2 * PAD));
      L.DomUtil.setPosition(c, off); c.style.display = "";
      if (c.width !== W * r || c.height !== H * r) { c.width = W * r; c.height = H * r; c.style.width = W + "px"; c.style.height = H + "px"; }
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
      this.count = 0;
      if (!G || !m) return;
      g.setTransform(r, 0, 0, r, 0, 0); g.lineCap = g.lineJoin = "round";
      const lon = i => m.west + i / m.nx * (m.east - m.west), lat = j => m.north - j / m.ny * (m.north - m.south);
      const at = (i, j) => map.latLngToLayerPoint([lat(j), lon(i)]).subtract(off), a0 = at(0, 0), a1 = at(m.nx, m.ny);
      const k = Math.max(1, GAP / ((a1.x - a0.x) / m.nx * G.s)), path = new Path2D(), nw = map.layerPointToLatLng(off), se = map.layerPointToLatLng(off.add([W, H]));
      const bi = v => Math.floor((v - m.west) / (m.east - m.west) * m.nx / G.s / k), bj = v => Math.floor((m.north - v) / (m.north - m.south) * m.ny / G.s / k);
      for (let b = Math.max(0, bj(nw.lat)); b <= Math.min(Math.ceil(G.h / k) - 1, bj(se.lat)); b++) for (let a = Math.max(0, bi(nw.lng)); a <= Math.min(Math.ceil(G.w / k) - 1, bi(se.lng)); a++) {
        let u = 0, v = 0, n = 0; const q0 = Math.floor(b * k), q1 = Math.floor(b * k + k), p0 = Math.floor(a * k), p1 = Math.floor(a * k + k);
        for (let q = q0; q < Math.min(G.h, q1); q++) for (let p = p0; p < Math.min(G.w, p1); p++) { const o = (q * G.w + p) * 2; if (G.d[o] !== VIDE) { u += G.d[o]; v += G.d[o + 1]; n++; } }
        if (n < (q1 - q0) * (p1 - p0) / 2) continue;
        u /= n * 100; v /= n * 100;
        const s = Math.hypot(u, v); if (s < 0.4) continue;
        const P = at((a + 0.5) * k * G.s, (b + 0.5) * k * G.s), l = Math.min(30, 11 + s * 2.2) / 2, x = u / s, y = -v / s, h = Math.min(7, l * 0.75), X = P.x + x * l, Y = P.y + y * l;
        path.moveTo(P.x - x * l, P.y - y * l); path.lineTo(X, Y);
        path.moveTo(X - x * h - y * h * 0.6, Y - y * h + x * h * 0.6); path.lineTo(X, Y); path.lineTo(X - x * h + y * h * 0.6, Y - y * h - x * h * 0.6);
        this.count++;
      }
      g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 3.6; g.stroke(path);
      g.strokeStyle = this.color; g.lineWidth = 1.7; g.stroke(path);
    },
  }))();
}

/** Vent de la grille au point (i, j) en mailles : [u, v] m/s, ou null hors de la zone calculée. */
export function windIn(G, i, j) {
  const a = Math.floor(i / G.s), b = Math.floor(j / G.s), o = (b * G.w + a) * 2;
  return a < 0 || b < 0 || a >= G.w || b >= G.h || G.d[o] === VIDE ? null : [G.d[o] / 100, G.d[o + 1] / 100];
}
