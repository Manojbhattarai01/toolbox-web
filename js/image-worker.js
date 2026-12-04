// Heavy pixel work, off the UI thread: document detection, perspective warp,
// scan filters, background flood fill.
self.onmessage = (e) => {
  const { id, type, payload } = e.data;
  try {
    const [res, tr] = H[type](payload);
    self.postMessage({ id, ok: true, res }, tr || []);
  } catch (err) {
    self.postMessage({ id, ok: false, err: String((err && err.message) || err) });
  }
};

const H = {
  detect({ data, w, h }) { return [detectDoc(data, w, h)]; },
  warp({ data, w, h, quad, filter, maxOut }) {
    const out = warp(data, w, h, quad, maxOut || 3000);
    applyFilter(out, filter);
    return [out, [out.data.buffer]];
  },
  filter({ data, w, h, filter }) {
    const img = { data, width: w, height: h };
    applyFilter(img, filter);
    return [img, [data.buffer]];
  },
  flood({ data, w, h, tol }) { const a = flood(data, w, h, tol); return [a, [a.buffer]]; },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function gray(data, n) {
  const g = new Uint8Array(n);
  for (let i = 0; i < n; i++) g[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
  return g;
}
function boxBlur(src, w, h, r) {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h), d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w; let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + clamp(x, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / d;
      acc += src[row + Math.min(x + r + 1, w - 1)] - src[row + Math.max(x - r, 0)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[clamp(y, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / d;
      acc += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x];
    }
  }
  return out;
}

/** Find the document: Otsu threshold → largest bright blob → its four extreme corners. */
function detectDoc(data, w, h) {
  const n = w * h, b = boxBlur(gray(data, n), w, h, 2);
  const hist = new Float64Array(256);
  for (let i = 0; i < n; i++) hist[b[i]]++;
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; th = t; }
  }
  const seen = new Uint8Array(n), stack = new Int32Array(n);
  let top = null;
  for (let s = 0; s < n; s++) {
    if (seen[s] || b[s] <= th) continue;
    let sp = 0, area = 0;
    let minS = 1e9, maxS = -1e9, minD = 1e9, maxD = -1e9, pTL = 0, pBR = 0, pTR = 0, pBL = 0;
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0;
      area++;
      const S = x + y, D = x - y;
      if (S < minS) { minS = S; pTL = p; } if (S > maxS) { maxS = S; pBR = p; }
      if (D > maxD) { maxD = D; pTR = p; } if (D < minD) { minD = D; pBL = p; }
      if (x > 0 && !seen[p - 1] && b[p - 1] > th) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < w - 1 && !seen[p + 1] && b[p + 1] > th) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && !seen[p - w] && b[p - w] > th) { seen[p - w] = 1; stack[sp++] = p - w; }
      if (y < h - 1 && !seen[p + w] && b[p + w] > th) { seen[p + w] = 1; stack[sp++] = p + w; }
    }
    if (!top || area > top.area) top = { area, pts: [pTL, pTR, pBR, pBL] };
  }
  if (!top) return null;
  const ratio = top.area / n;
  if (ratio < 0.08 || ratio > 0.985) return null;
  const quad = top.pts.map((p) => [(p % w + 0.5) / w, (((p / w) | 0) + 0.5) / h]);
  // reject degenerate shapes
  const ar = polyArea(quad);
  if (ar < 0.06) return null;
  return quad;
}
function polyArea(q) {
  let a = 0;
  for (let i = 0; i < 4; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4]; a += x1 * y2 - x2 * y1; }
  return Math.abs(a) / 2;
}

/** Solve for the homography that maps `from` points onto `to` points. */
function homography(from, to) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  for (let c = 0; c < 8; c++) {
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]]; [B[c], B[piv]] = [B[piv], B[c]];
    const d = A[c][c] || 1e-12;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / d;
      if (!f) continue;
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      B[r] -= f * B[c];
    }
  }
  return B.map((b, i) => b / A[i][i]);
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function warp(data, w, h, quad, maxOut) {
  const P = quad.map(([x, y]) => [x * w, y * h]);
  let W = Math.max(dist(P[0], P[1]), dist(P[3], P[2])), Hh = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const s = Math.min(1, maxOut / Math.max(W, Hh));
  W = Math.max(8, Math.round(W * s)); Hh = Math.max(8, Math.round(Hh * s));
  const m = homography([[0, 0], [W, 0], [W, Hh], [0, Hh]], P);
  const out = new Uint8ClampedArray(W * Hh * 4);
  for (let y = 0; y < Hh; y++) {
    const yy = y + 0.5;
    for (let x = 0; x < W; x++) {
      const xx = x + 0.5, d = m[6] * xx + m[7] * yy + 1;
      let sx = (m[0] * xx + m[1] * yy + m[2]) / d - 0.5, sy = (m[3] * xx + m[4] * yy + m[5]) / d - 0.5;
      sx = clamp(sx, 0, w - 1); sy = clamp(sy, 0, h - 1);
      const x0 = sx | 0, y0 = sy | 0, x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
      const fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * w + x0) * 4, i10 = (y0 * w + x1) * 4, i01 = (y1 * w + x0) * 4, i11 = (y1 * w + x1) * 4;
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = data[i00 + c] + (data[i10 + c] - data[i00 + c]) * fx;
        const bot = data[i01 + c] + (data[i11 + c] - data[i01 + c]) * fx;
        out[o + c] = top + (bot - top) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: W, height: Hh };
}

/** Paper-white map: per-block max brightness, smoothed, sampled bilinearly. Removes shadows. */
function illumination(lum, w, h) {
  const B = Math.max(12, Math.round(Math.max(w, h) / 40)), gw = Math.ceil(w / B), gh = Math.ceil(h / B);
  let g = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    let mx = 0;
    const y1 = Math.min(h, (gy + 1) * B), x1 = Math.min(w, (gx + 1) * B);
    for (let y = gy * B; y < y1; y += 2) for (let x = gx * B; x < x1; x += 2) { const v = lum[y * w + x]; if (v > mx) mx = v; }
    g[gy * gw + gx] = mx;
  }
  for (let pass = 0; pass < 2; pass++) {
    const n = new Float32Array(g.length);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < gh && xx >= 0 && xx < gw) { s += g[yy * gw + xx]; c++; }
      }
      n[y * gw + x] = s / c;
    }
    g = n;
  }
  return (x, y) => {
    const fx = clamp((x + 0.5) / B - 0.5, 0, gw - 1), fy = clamp((y + 0.5) / B - 0.5, 0, gh - 1);
    const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(x0 + 1, gw - 1), y1 = Math.min(y0 + 1, gh - 1), ax = fx - x0, ay = fy - y0;
    const t = g[y0 * gw + x0] + (g[y0 * gw + x1] - g[y0 * gw + x0]) * ax;
    const b = g[y1 * gw + x0] + (g[y1 * gw + x1] - g[y1 * gw + x0]) * ax;
    return Math.max(48, t + (b - t) * ay);
  };
}

function applyFilter(img, f) {
  if (!f || f === 'original') return;
  const { data: d, width: w, height: h } = img, n = w * h;
  const lum = gray(d, n), L = illumination(lum, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, i = p * 4, k = 255 / L(x, y);
    if (f === 'enhance') {
      const l = lum[p] * k;
      for (let c = 0; c < 3; c++) {
        let v = d[i + c] * k;
        v = l + (v - l) * 1.25;                    // a touch more colour
        v = (v - 22) * 1.12;                       // deeper ink, whiter paper
        d[i + c] = v;
      }
    } else if (f === 'gray') {
      const v = clamp((lum[p] * k - 25) * 1.15, 0, 255);
      d[i] = d[i + 1] = d[i + 2] = v;
    } else if (f === 'bw') {
      const v = clamp((lum[p] * k - 168) * 7 + 128, 0, 255);
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  }
}

/** Background = everything connected to the border with similar colour. Returns alpha (255 = keep). */
function flood(data, w, h, tol) {
  const n = w * h, bg = new Uint8Array(n), seed = new Int32Array(n), q = new Int32Array(n);
  let qh = 0, qt = 0;
  const diff = (a, b) => Math.abs(data[a * 4] - data[b * 4]) + Math.abs(data[a * 4 + 1] - data[b * 4 + 1]) + Math.abs(data[a * 4 + 2] - data[b * 4 + 2]);
  const T = tol * 3, Tl = tol * 1.1;
  const push = (p, s) => { bg[p] = 1; seed[p] = s; q[qt++] = p; };
  for (let x = 0; x < w; x++) { push(x, x); const b = (h - 1) * w + x; if (!bg[b]) push(b, b); }
  for (let y = 1; y < h - 1; y++) { const a = y * w, b = y * w + w - 1; if (!bg[a]) push(a, a); if (!bg[b]) push(b, b); }
  while (qh < qt) {
    const p = q[qh++], x = p % w, s = seed[p];
    const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w];
    for (const r of nb) {
      if (r < 0 || r >= n || bg[r]) continue;
      const ds = diff(r, s);
      if (ds < T || (diff(r, p) < Tl && ds < T * 2)) push(r, s);
    }
  }
  let a = new Uint8Array(n);
  for (let i = 0; i < n; i++) a[i] = bg[i] ? 0 : 255;
  a = boxBlur(a, w, h, 1);
  return a;
}
