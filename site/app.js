(async () => {
const E = window.Engine, $ = s => document.querySelector(s), panel = $('#panel'), app = $('#app'), dlg = $('#dlg');
const COL = { 1: '#2f8f46', 2: '#1f66c1', 3: '#15191c', 4: '#15191c' }, LV = { 1: 'Green', 2: 'Blue', 3: 'Black', 4: 'Double black' };
const HUTS = { 'Whistler Village Gondola': 'Roundhouse Lodge', 'Emerald 6 Express': 'Roundhouse Lodge', 'Big Red Express': 'Roundhouse Lodge', 'Garbanzo Express': 'Chic Pea', 'Creekside Gondola': "Raven's Nest", 'Blackcomb Gondola': 'Rendezvous Lodge', 'Catskinner Express': 'Rendezvous Lodge', 'PEAK 2 PEAK to Blackcomb': 'Rendezvous Lodge', 'PEAK 2 PEAK to Whistler': 'Roundhouse Lodge', 'Crystal Ridge Express': 'Crystal Hut', '7th Heaven Express': 'Horstman Hut' };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('wj-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('wj-' + k, JSON.stringify(v)); } catch {} } };

// tiny element helper; text always goes in as text
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) el[k] = v; else if (k === 'value') el.value = v; else el.setAttribute(k, v); }
  for (const k of kids.flat(9)) if (k != null && k !== false) el.append(k);
  return el;
}
const svg = (inner, cls, vb = '0 0 20 20') => { const t = document.createElement('template'); t.innerHTML = `<svg class="${cls || ''}" viewBox="${vb}" aria-hidden="true">${inner}</svg>`; return t.content.firstChild; };
const SYM = { 0: '<circle cx="10" cy="10" r="4.5" fill="#8b9ba6"/>', 1: '<circle cx="10" cy="10" r="8" fill="#2f8f46"/>', 2: '<rect x="2.5" y="2.5" width="15" height="15" fill="#1f66c1"/>', 3: '<path d="M10 0l7.5 10L10 20 2.500 10z" fill="#15191c"/>', 4: '<path d="M5.500 2l4.500 8-4.500 8L1 10zM14.500 2l4.500 8-4.500 8L10 10z" fill="#15191c"/>' };
const sym = d => svg(SYM[d] || SYM[0], 'sym');
const CHAIR = '<path d="M2 6l28-3M16 4.500V11M9 11h14v5M9 11v13M9 18h13v6" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/>';
const GOND = '<path d="M2 6l28-3M16 4.500V9M7 9h18l2 9-3 8H8l-3-8zM5.500 18h21M16 9v9" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linejoin="round" stroke-linecap="round"/>';
const liftIcon = li => svg(D.lifts[li][1] === 'gondola' ? GOND : CHAIR, 'sym', '0 0 32 30');
const dist = m => m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km';
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); };

panel.append(h('div', { class: 'scroll' }, h('p', { class: 'mut' }, 'Loading the mountain…')));
let D; const img = new Image();
try {
  [D] = await Promise.all([fetch('data.json').then(r => { if (!r.ok) throw 0; return r.json(); }), new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = 'map.webp'; })]);
} catch { panel.replaceChildren(h('div', { class: 'scroll' }, h('h1', {}, "The map didn't load"), h('p', {}, 'Check your connection, then try again.'), h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again'))); return; }
E.init(D);

/* ---------- state ---------- */
const S = { view: 'home', plan: null, max: store.get('max', 2), stage: 0, opts: [], hover: null, shared: false, gps: null };
const blank = start => ({ id: Date.now().toString(36), start, edges: [], breaks: [], title: '', by: store.get('by', ''), date: '', time: '09:00', pace: 'normal', wait: 5, note: '' });
const save = () => { if (!S.plan || S.shared) return; const a = store.get('plans', []).filter(p => p.id !== S.plan.id); if (S.plan.edges.length) a.unshift(S.plan); store.set('plans', a.slice(0, 40)); };

/* ---------- map ---------- */
const cv = $('#map'), cx = cv.getContext('2d'), wrap = $('#mapwrap');
const V = { s: 1, x: 0, y: 0 }; let cw = 1, ch = 1, dpr = 1, raf = 0, anim = null, pulse = 0;
const path2 = g => { const p = new Path2D(); p.moveTo(g[0], g[1]); for (let i = 2; i < g.length; i += 2) p.lineTo(g[i], g[i + 1]); return p; };
const P2 = D.edges.map(e => path2(e[E.G])), CL = D.closed.map(c => path2(c[1]));
const byName = new Map(); D.edges.forEach((e, i) => { if (e[E.T] === E.RUN && e[E.N]) { const k = e[E.N]; if (!byName.has(k)) byName.set(k, []); byName.get(k).push(i); } });
const mid = g => { let L = 0; const seg = []; for (let i = 2; i < g.length; i += 2) { const l = Math.hypot(g[i] - g[i - 2], g[i + 1] - g[i - 1]); seg.push(l); L += l; } let t = L / 2; for (let i = 0; i < seg.length; i++) { if (t <= seg[i]) { const u = t / (seg[i] || 1), a = i * 2; return { x: g[a] + (g[a + 2] - g[a]) * u, y: g[a + 1] + (g[a + 3] - g[a + 1]) * u, a: Math.atan2(g[a + 3] - g[a + 1], g[a + 2] - g[a]), L }; } t -= seg[i]; } return { x: g[0], y: g[1], a: 0, L }; };
const runLab = [...byName].map(([n, es]) => { const i = es.reduce((a, b) => D.edges[a][E.LEN] > D.edges[b][E.LEN] ? a : b); return { n: D.names[n], len: es.reduce((a, b) => a + D.edges[b][E.LEN], 0), d: D.edges[i][E.D], ...mid(D.edges[i][E.G]) }; }).sort((a, b) => b.len - a.len);
const liftEdges = []; D.edges.forEach((e, i) => { if (e[E.T] === E.LIFT && e[E.UP]) liftEdges.push(i); });
const partial = n => /\((to|from) /.test(n);
const liftLab = liftEdges.filter(i => !partial(D.lifts[D.edges[i][E.LI]][0])).map(i => ({ n: D.lifts[D.edges[i][E.LI]][0].replace(/ Express| 6 Express/, ''), ...mid(D.edges[i][E.G]) }));
const PLACES = D.starts.map(s => { const e = D.edges.find(e => e[E.A] === s[1] && e[E.T] === E.LIFT); return { n: s[0], x: e[E.G][0], y: e[E.G][1] }; });

function size() { dpr = Math.min(2.5, devicePixelRatio || 1); cw = wrap.clientWidth; ch = wrap.clientHeight; cv.width = cw * dpr; cv.height = ch * dpr; }
const cover = () => Math.max(cw / D.w, ch / D.h), minS = () => Math.max(Math.min(cw / D.w, ch / D.h), cover() * .72);
function clamp() { V.s = Math.min(5, Math.max(minS(), V.s)); const f = (v, c, w) => w < c ? (c - w) / 2 : Math.min(0, Math.max(c - w, v)); V.x = f(V.x, cw, D.w * V.s); V.y = f(V.y, ch, D.h * V.s); }
const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };
function flyTo(b, pad = 50, ms = 650) {
  const s = Math.min(3.2, Math.max(minS(), Math.min((cw - pad * 2) / Math.max(60, b[2] - b[0]), (ch - pad * 2) / Math.max(60, b[3] - b[1]))));
  const c = { s, x: cw / 2 - s * (b[0] + b[2]) / 2, y: ch / 2 - s * (b[1] + b[3]) / 2 }, a = { ...V }; const o = { ...V }; Object.assign(V, c); clamp(); const to = { ...V }; Object.assign(V, o);
  if (matchMedia('(prefers-reduced-motion:reduce)').matches || document.hidden) ms = 0;
  anim = { a, to, t: performance.now(), ms }; redraw();
}
const bounds = es => { const b = [1e9, 1e9, -1e9, -1e9]; for (const i of es) { const g = D.edges[i][E.G]; for (let k = 0; k < g.length; k += 2) { b[0] = Math.min(b[0], g[k]); b[2] = Math.max(b[2], g[k]); b[1] = Math.min(b[1], g[k + 1]); b[3] = Math.max(b[3], g[k + 1]); } } return b; };
const home = () => flyTo([120, 120, D.w - 120, D.h - 60], 0);

function stroke(i, w, c, dash) { cx.lineWidth = w / V.s; cx.strokeStyle = c; cx.setLineDash(dash ? dash.map(x => x / V.s) : []); cx.stroke(P2[i]); }
function route(es, on) {
  const k = Math.min(1.35, Math.max(.9, V.s));
  for (const i of es) stroke(i, (on ? 11 : 6) * k, on ? '#fff' : '#ffffffb0');
  for (const i of es) { const l = D.edges[i][E.T] === E.LIFT; stroke(i, (on ? 6.5 : 3.5) * k, on ? '#e2461f' : '#e2461f99', l ? [9 * k, 7 * k] : null); }
}
function arrows(es) {
  let left = 40; const step = 85; cx.fillStyle = '#fff'; cx.strokeStyle = '#a92f0e'; cx.setLineDash([]);
  for (const i of es) { if (D.edges[i][E.T] === E.LIFT) continue; const g = D.edges[i][E.G];
    for (let k = 2; k < g.length; k += 2) { const dx = g[k] - g[k - 2], dy = g[k + 1] - g[k - 1], L = Math.hypot(dx, dy) * V.s; let at = left;
      while (at <= L) { const u = at / L; cx.save(); cx.translate(g[k - 2] + dx * u, g[k - 1] + dy * u); cx.rotate(Math.atan2(dy, dx)); cx.scale(1 / V.s, 1 / V.s); cx.beginPath(); cx.moveTo(8, 0); cx.lineTo(-5, -6.5); cx.lineTo(-2, 0); cx.lineTo(-5, 6.5); cx.closePath(); cx.lineWidth = 2; cx.stroke(); cx.fill(); cx.restore(); at += step; }
      left = at - L; } }
}
let boxes = [];
function label(t, x, y, o = {}) {
  const X = x * V.s + V.x, Y = y * V.s + V.y; if (X < -40 || Y < -20 || X > cw + 40 || Y > ch + 20) return;
  cx.font = `${o.w || 650} ${o.s || 12.5}px Overpass,sans-serif`; const w = cx.measureText(t).width, hh = (o.s || 12.5) + 4;
  let a = o.a || 0; if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), bw = w * c + hh * s + 6, bh = w * s + hh * c, bx = [X - bw / 2, Y - bh / 2, X + bw / 2, Y + bh / 2];
  if (!o.force && boxes.some(b => b[0] < bx[2] && b[2] > bx[0] && b[1] < bx[3] && b[3] > bx[1])) return; boxes.push(bx);
  cx.save(); cx.translate(X, Y); cx.rotate(a); cx.textAlign = 'center'; cx.textBaseline = 'middle';
  if (o.bg) { cx.fillStyle = o.bg; cx.beginPath(); cx.roundRect(-w / 2 - 7, -hh / 2 - 2, w + 14, hh + 4, 5); cx.fill(); }
  else { cx.lineWidth = 3.5; cx.lineJoin = 'round'; cx.strokeStyle = '#ffffffe8'; cx.strokeText(t, 0, o.dy || 0); }
  cx.fillStyle = o.c || '#15191c'; cx.fillText(t, 0, (o.dy || 0) + (o.bg ? 1 : 0)); cx.restore();
}
function pin(g, end, txt, col) {
  const k = end ? g.length - 2 : 0, X = g[k] * V.s + V.x, Y = g[k + 1] * V.s + V.y;
  cx.beginPath(); cx.arc(X, Y, 8, 0, 7); cx.fillStyle = col; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = '#fff'; cx.stroke();
  if (txt) label(txt, g[k], g[k + 1] + 24 / V.s, { bg: col, c: '#fff', force: 1, w: 700, s: 13 });
}
function draw(now) {
  raf = 0;
  if (anim) { const u = anim.ms ? Math.min(1, Math.max(0, now - anim.t) / anim.ms) : 1, k = 1 - (1 - u) ** 3; const { a, to } = anim; V.s = a.s * (to.s / a.s) ** k; const q = to.s === a.s ? k : (V.s - a.s) / (to.s - a.s); V.x = a.x + (to.x - a.x) * q; V.y = a.y + (to.y - a.y) * q; if (u >= 1) anim = null; else redraw(); }
  clamp(); boxes = [];
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.fillStyle = '#5f8580'; cx.fillRect(0, 0, cw, ch); cx.translate(V.x, V.y); cx.scale(V.s, V.s); cx.lineCap = cx.lineJoin = 'round';
  cx.imageSmoothingQuality = 'high'; cx.drawImage(img, 0, 0, D.w, D.h);
  const ski = S.view === 'ski', dim = ski ? .3 : S.plan ? .62 : .9, rw = Math.min(3, 1.2 + V.s * .9);
  cx.globalAlpha = dim;
  D.edges.forEach((e, i) => { if (e[E.T] === E.RUN && e[E.D] <= (S.plan && !ski ? S.max : 4)) stroke(i, rw, e[E.N] ? COL[e[E.D]] : COL[e[E.D]] + '88'); });
  cx.globalAlpha = ski ? .3 : .8; CL.forEach(p => { cx.lineWidth = 1.8 / V.s; cx.strokeStyle = '#8a4a3c'; cx.setLineDash([2 / V.s, 5 / V.s]); cx.stroke(p); });
  cx.globalAlpha = ski ? .5 : 1;
  for (const i of liftEdges) { if (partial(D.lifts[D.edges[i][E.LI]][0])) continue; const p2 = D.edges[i][E.G]; stroke(i, V.s < .4 ? 1.4 : 2.2, '#3b2430'); cx.fillStyle = '#3b2430'; for (const k of [0, p2.length - 2]) { cx.beginPath(); cx.arc(p2[k], p2[k + 1], (V.s < .4 ? 2.2 : 3.6) / V.s, 0, 7); cx.fill(); } }
  cx.globalAlpha = 1;
  let cur = null;
  if (S.plan) {
    if (ski) { const st = E.stages(S.plan); cur = stageEdges(st[S.stage]); st.forEach((g, i) => { if (i !== S.stage) route(stageEdges(g), false); }); route(cur, true); arrows(cur); }
    else { route(S.plan.edges, true); if (V.s > .5) arrows(S.plan.edges); }
    if (S.view === 'plan' && !S.shared) for (const o of S.opts) { if (o.type !== 'run' || S.hover === o) continue; const i = o.path[o.path.length - 1]; stroke(i, 9, '#ffffffd0'); stroke(i, 5, COL[o.d]); }
    if (S.hover) { const es = S.hover.type === 'run' ? S.hover.path.concat(follow(S.hover)) : S.hover.path; for (const i of es) stroke(i, 12, '#fff'); for (const i of es) stroke(i, 7, '#f7a928'); }
  }
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (S.plan) {
    if (ski) { const e0 = D.edges[cur[0]], e1 = D.edges[cur[cur.length - 1]], st = E.stages(S.plan)[S.stage]; pin(e1[E.G], 1, st.next ? st.next.name : 'Finish', '#24313b'); pin(e0[E.G], 0, st.lift ? 'Load here' : 'Start', '#e2461f'); }
    else { const n = S.plan.edges.length, s = PLACES[D.starts.findIndex(s => s[1] === S.plan.start)]; if (n) pin(D.edges[S.plan.edges[n - 1]][E.G], 1, S.shared ? 'Finish' : 'You are here', '#e2461f'); else if (s) pin([s.x, s.y], 0, 'Start here', '#e2461f'); }
  }
  for (const p of PLACES) label(p.n, p.x, p.y + 22 / V.s, { s: 14, w: 800, bg: '#24313be6', c: '#fff' });
  if (cur) { const seen = new Set(); for (const s of E.stages(S.plan)[S.stage].items) if (s.nm && !seen.has(s.nm)) { seen.add(s.nm); const i = s.edges.reduce((a, b) => D.edges[a][E.LEN] > D.edges[b][E.LEN] ? a : b), m = mid(D.edges[i][E.G]); label(s.name, m.x, m.y - 16 / V.s, { bg: COL[s.d] || '#24313b', c: '#fff', s: 13.5, w: 700 }); } }
  else if (S.view === 'plan' && !S.shared && V.s > .8) for (const o of S.opts) if (o.type === 'run') { const m = mid(D.edges[o.path[o.path.length - 1]][E.G]); label(o.name, m.x, m.y - 13 / V.s, { bg: COL[o.d], c: '#fff', s: 12.5, w: 700 }); }
  if (!ski || V.s > .9) for (const l of liftLab) if (V.s > .42) label(l.n, l.x, l.y, { a: l.a, bg: '#fffffff0', c: '#3b2430', s: 12, w: 750 });
  if (V.s > .75 && !ski) for (const l of runLab) if (l.d <= (S.plan ? S.max : 4) && l.L * V.s > 34 && l.len * V.s > (V.s > 1.8 ? 60 : 420)) label(l.n, l.x, l.y, { a: l.a, c: COL[l.d], dy: -8, s: 12 });
  if (S.gps) { const X = S.gps.x * V.s + V.x, Y = S.gps.y * V.s + V.y; cx.beginPath(); cx.arc(X, Y, 18, 0, 7); cx.fillStyle = '#1f66c133'; cx.fill(); cx.beginPath(); cx.arc(X, Y, 8, 0, 7); cx.fillStyle = '#1f66c1'; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = '#fff'; cx.stroke(); }
}
const stageEdges = g => [...(g.lift ? g.lift.edges : []), ...g.items.flatMap(i => i.edges)];
function follow(o) { // the rest of a run below the point where you join it
  const nm = D.edges[o.path[o.path.length - 1]][E.N], res = [], q = [D.edges[o.path[o.path.length - 1]][E.B]], seen = new Set(q);
  while (q.length) { const n = q.pop(); for (const i of byName.get(nm)) if (D.edges[i][E.A] === n) { res.push(i); const b = D.edges[i][E.B]; if (!seen.has(b)) { seen.add(b); q.push(b); } } }
  return res;
}
function hit(X, Y) {
  if (S.view !== 'plan' || S.shared) return null;
  const x = (X - V.x) / V.s, y = (Y - V.y) / V.s; let best = null, bd = 20 / V.s;
  for (const o of S.opts) { const e = D.edges[o.path[o.path.length - 1]], g = e[E.G]; const lim = o.type === 'lift' ? 1 : 0;
    for (let k = 2; k < g.length; k += 2) { const dx = g[k] - g[k - 2], dy = g[k + 1] - g[k - 1], u = Math.max(0, Math.min(1, ((x - g[k - 2]) * dx + (y - g[k - 1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - g[k - 2] - dx * u, y - g[k - 1] - dy * u) + lim * 6 / V.s; if (d < bd) { bd = d; best = o; } } }
  return best;
}
const ptr = new Map(); let moved = 0, pinch = 0;
const zoomAt = (X, Y, k) => { anim = null; const s = V.s; V.s = Math.min(5, Math.max(minS(), s * k)); V.x = X - (X - V.x) * V.s / s; V.y = Y - (Y - V.y) * V.s / s; redraw(); };
const loc = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, loc(e)); if (ptr.size === 1) moved = 0; anim = null; pinch = 0; };
cv.onpointermove = e => {
  const p = loc(e), o = ptr.get(e.pointerId);
  if (!o) { const t = hit(...p); if (t !== S.hover) { S.hover = t; cv.classList.toggle('hit', !!t); document.querySelectorAll('.opt.hov').forEach(b => b.classList.remove('hov')); if (t && t.el) t.el.classList.add('hov'); redraw(); } return; }
  if (ptr.size === 1) { V.x += p[0] - o[0]; V.y += p[1] - o[1]; moved += Math.abs(p[0] - o[0]) + Math.abs(p[1] - o[1]); if (moved > 6) cv.classList.add('drag'); }
  ptr.set(e.pointerId, p);
  if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch); pinch = d; moved = 99; }
  redraw();
};
cv.onpointerup = cv.onpointercancel = e => { const p = loc(e); ptr.delete(e.pointerId); pinch = 0; cv.classList.remove('drag'); if (e.type === 'pointerup' && moved < 7 && !ptr.size) { const t = hit(...p); if (t) choose(t); } };
cv.onpointerleave = () => { if (S.hover && !ptr.size) { S.hover = null; redraw(); } };
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(...loc(e), Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016))); }, { passive: false });
$('#zin').onclick = () => zoomAt(cw / 2, ch / 2, 1.5); $('#zout').onclick = () => zoomAt(cw / 2, ch / 2, 1 / 1.5);
$('#fit').onclick = () => S.view === 'ski' ? focusStage() : S.plan && S.plan.edges.length ? flyTo(bounds(S.plan.edges)) : home();
new ResizeObserver(() => { const c = [(cw / 2 - V.x) / V.s, (ch / 2 - V.y) / V.s]; size(); V.x = cw / 2 - c[0] * V.s; V.y = ch / 2 - c[1] * V.s; redraw(); }).observe(wrap);

/* location on the map */
let watch = null, zz = null;
function project(lat, lon) {
  const g = D.geo; if (lat < g.la0 || lat > g.la1 || lon < g.lo0 || lon > g.lo1) return null;
  if (!zz) { const b = atob(g.z), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); zz = new DataView(u.buffer); }
  const i = (lon - g.lo0) / (g.lo1 - g.lo0) * (g.W - 1) / g.st, j = (g.la1 - lat) / (g.la1 - g.la0) * (g.H - 1) / g.st, a = Math.min(g.gw - 2, Math.floor(i)), b = Math.min(g.gh - 2, Math.floor(j)), u = i - a, v = j - b, q = (x, y) => zz.getUint16((y * g.gw + x) * 2, true);
  const z = (q(a, b) * (1 - u) + q(a + 1, b) * u) * (1 - v) + (q(a, b + 1) * (1 - u) + q(a + 1, b + 1) * u) * v, x = (lon + 122.92) * g.KX, y = (lat - 50.08) * g.KY;
  return { x: (x * g.R[0] + y * g.R[1] - g.U0) * g.S, y: (g.V1 - ((x * g.F[0] + y * g.F[1]) * g.CF + z * g.CZ)) * g.S };
}
$('#gps').onclick = () => {
  const b = $('#gps');
  if (watch != null) { navigator.geolocation.clearWatch(watch); watch = null; S.gps = null; b.classList.remove('on'); redraw(); return; }
  if (!navigator.geolocation) return toast("This browser can't share your location");
  let first = true; b.classList.add('on'); const off = () => { navigator.geolocation.clearWatch(watch); watch = null; S.gps = null; b.classList.remove('on'); };
  watch = navigator.geolocation.watchPosition(p => { const q = project(p.coords.latitude, p.coords.longitude); if (!q) { off(); return toast("You're not on the mountain yet"); } S.gps = q; if (first) { first = false; flyTo([q.x - 250, q.y - 250, q.x + 250, q.y + 250]); } redraw(); }, () => { off(); toast('Turn on location access to see where you are'); }, { enableHighAccuracy: true });
};

/* ---------- panel ---------- */
function shell(back, body, foot) {
  S.hover = null;
  panel.replaceChildren(h('header', { class: 'top' }, h('img', { src: 'icon.svg', alt: '' }), h('b', {}, 'Whiskeyjack'), back), h('div', { class: 'scroll' }, body), foot ? h('div', { class: 'foot' }, foot) : '');
  app.classList.toggle('ski', S.view === 'ski'); redraw();
}
function levels(cb) {
  return h('div', { class: 'levels', role: 'group', 'aria-label': 'Hardest runs to show' }, [1, 2, 3, 4].map(l => h('button', { 'aria-pressed': String(S.max === l), onclick: () => { S.max = l; store.set('max', l); cb(); } }, sym(l), l === 4 ? 'Double' : LV[l])));
}
const PRE = [
  ['Easy first day', 'Green runs on Whistler, gondola down', 1, 0, ['Whistler Village Gondola', 'Emerald 6 Express', 'Emerald 6 Express', 'Emerald 6 Express', 'Emerald 6 Express', 'Emerald 6 Express', '~Lunch|60|Roundhouse Lodge', 'Emerald 6 Express', 'Download: Whistler Village Gondola']],
  ['Both mountains', 'Blue cruising with a PEAK 2 PEAK ride', 2, 0, ['Whistler Village Gondola', 'Emerald 6 Express', 'Harmony 6 Express', 'Harmony 6 Express', 'Symphony Express', 'Emerald 6 Express', 'PEAK 2 PEAK to Blackcomb', '~Lunch|45|Rendezvous Lodge', 'Jersey Cream Express', '7th Heaven Express', '7th Heaven Express', '=Blackcomb Gondola']],
  ['High alpine', 'Black runs, Symphony and Showcase', 3, 1, ['Blackcomb Gondola', 'Glacier Express', 'Showcase Quad', 'Showcase Quad', 'Glacier Express', 'Showcase Quad', 'Glacier Express', 'Jersey Cream Express', '~Lunch|40|Rendezvous Lodge', 'PEAK 2 PEAK to Whistler', 'Harmony 6 Express', 'Symphony Express', 'Harmony 6 Express', '=Whistler Village Gondola']]];
function preset(p) {
  const q = blank(D.starts[p[3]][1]); q.title = p[0];
  for (const s of p[4]) {
    if (s[0] === '~') { const [, m, n] = s.split('|'); q.breaks.push({ at: q.edges.length, min: +m, name: 'Lunch at ' + n }); continue; }
    const end = s[0] === '=', o = E.routes(q, p[2]).find(r => r.name === s.slice(end ? 1 : 0)); if (!o) { console.warn('preset gap', p[0], s); continue; }
    q.edges.push(...(end ? o.path.slice(0, -1) : o.path));
  }
  S.max = Math.max(S.max, p[2]); return q;
}
function viewHome() {
  Object.assign(S, { view: 'home', plan: null, opts: [], shared: false }); if (location.hash) history.replaceState(null, '', location.pathname);
  const mine = store.get('plans', []).filter(p => p && Array.isArray(p.edges) && p.edges.every(i => D.edges[i]));
  shell(null, [
    h('h1', {}, 'Where does your day start?'),
    h('ul', { class: 'list' }, D.starts.map(s => h('li', {}, h('button', { class: 'opt', onclick: () => open(blank(s[1])) }, h('span', { class: 'n' }, s[0], h('small', {}, s[2])))))),
    mine.length ? [h('h2', {}, 'Your plans'), h('ul', { class: 'list' }, mine.map(p => h('li', {}, h('button', { class: 'opt', onclick: () => open(p) }, h('span', { class: 'n' }, p.title || 'Untitled day', h('small', {}, line(p)))))))] : null,
    h('h2', {}, 'Or start from a ready-made day'),
    h('ul', { class: 'list' }, PRE.map(p => h('li', {}, h('button', { class: 'opt', onclick: () => open(preset(p)) }, sym(p[2]), h('span', { class: 'n' }, p[0], h('small', {}, p[1])))))),
  ]); home();
}
const line = p => { const s = E.stats(p); return `${s.lifts} lift${s.lifts === 1 ? '' : 's'}, ${Math.round(s.drop).toLocaleString()} m of skiing down${p.date ? ', ' + day(p.date) : ''}`; };
const day = d => new Date(d + 'T12:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
function open(p, shared) { S.plan = p; S.shared = !!shared; S.view = 'plan'; S.stage = 0; if (shared) viewShared(); else { save(); viewPlan(); } p.edges.length ? flyTo(bounds(p.edges)) : near(); }
function near() { const e = S.opts.filter(o => o.type === 'lift').flatMap(o => o.path.slice(-1)); if (e.length) flyTo(bounds(e.concat(S.opts.filter(o => o.type === 'run').flatMap(o => o.path.slice(-1)))), 60); }

function choose(o) {
  const n = S.plan.edges.length; S.plan.edges.push(...(o.home ? o.path.slice(0, -1) : o.path)); save(); viewPlan();
  if (o.home) { flyTo(bounds(S.plan.edges)); return toast('Your day ends at ' + o.home); }
  const e = S.opts.flatMap(x => x.type === 'run' ? x.path.slice(-1) : []); const last = S.plan.edges.slice(o.type === 'lift' ? -1 : n);
  const b = bounds(e.length ? e.concat(o.type === 'lift' ? [] : last) : last); if (o.type === 'lift') { const g = D.edges[last[0]][E.G], x = g[g.length - 2], y = g[g.length - 1]; flyTo([Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], 60); } else flyTo(b, 60);
}
function undo() {
  const p = S.plan, k = p.breaks.findIndex(b => b.at === p.edges.length);
  if (k >= 0) p.breaks.splice(k, 1); else { const st = E.steps(p).filter(s => s.kind !== 'break'); if (st.length) p.edges.length = st[st.length - 1].from; p.breaks = p.breaks.filter(b => b.at <= p.edges.length); }
  save(); viewPlan(); p.edges.length ? flyTo(bounds(p.edges.slice(-12))) : near();
}
const optBtn = o => { const b = h('button', { class: 'opt', onclick: () => choose(o), onpointerenter: e => { if (e.pointerType === 'mouse') { S.hover = o; redraw(); } }, onpointerleave: () => { S.hover = null; redraw(); }, onfocus: e => { if (e.target.matches(':focus-visible')) { S.hover = o; redraw(); } }, onblur: () => { S.hover = null; redraw(); } }, o.type === 'lift' ? liftIcon(o.li) : sym(o.d), h('span', { class: 'n' }, o.home ? 'Ski out to ' + o.home : o.name, o.type === 'lift' && !o.home ? h('small', {}, `${D.lifts[o.li][2]} min ride`) : null), h('span', { class: 'far' }, o.dist < 25 ? 'here' : dist(o.dist))); o.el = b; return h('li', {}, b); };
function legs(p) {
  const li = [];
  for (const g of E.stages(p)) {
    if (g.lift) li.push(h('li', { class: 'lift' }, h('span', { class: 'tm' }, E.clock(g.t0)), liftIcon(g.lift.li), h('span', { class: 'nm' }, g.lift.name, h('small', {}, `${g.lift.min} min ride`))));
    for (const i of g.items) li.push(i.kind === 'break' ? h('li', {}, h('span', { class: 'tm' }, E.clock(i.t0)), svg('<path d="M4 6h10v5a4 4 0 01-4 4H8a4 4 0 01-4-4zM14 7h2a2 2 0 010 4h-2M7 1v3M11 1v3" fill="none" stroke="#5c6d79" stroke-width="1.800"/>', 'sym'), h('span', { class: 'nm' }, i.brk.name, h('small', {}, i.brk.min + ' min'))) : h('li', {}, h('span', { class: 'tm' }), sym(i.nm ? i.d : 0), h('span', { class: 'nm' }, i.name || 'Short connector', h('small', {}, dist(i.len)))));
  }
  return h('ul', { class: 'legs' }, li);
}
// Season hours 2026/27: most lifts close 3:30 pm to Jan 15, then 4 pm
function late(p) {
  const early = !p.date || p.date <= '2027-01-15', close = early ? 930 : 960, g = E.stages(p).find(g => g.lift && g.t0 > close);
  return g ? h('div', { class: 'warn' }, `You'd reach ${g.lift.name} around ${E.clock(g.t0)}. Most lifts close at ${early ? '3:30 pm until January 15' : '4 pm'}, and some close earlier, so shorten the day or start sooner.`) : null;
}
function viewPlan() {
  const p = S.plan; S.view = 'plan';
  const o = E.options(p, S.max), far = E.routes(p, S.max), have = new Set(o.lifts.map(l => l.name)), n = p.edges.length, last = E.steps(p).filter(s => s.kind !== 'break').pop();
  const hide = l => last && last.kind === 'lift' && l.li === last.li;           // no riding straight back on
  const pref = l => partial(l.name) && !/from/.test(l.name) ? 1 : 0;
  const down = o.lifts.filter(l => l.name.startsWith('Download') && !(last && last.kind === 'lift' && last.name.startsWith('Download') && l.li === last.li)).sort((a, b) => a.dist - b.dist);
  const lifts = o.lifts.filter(l => !hide(l) && !l.name.startsWith('Download')).sort((a, b) => a.dist - b.dist || pref(a) - pref(b)), runs = o.runs.sort((a, b) => a.dist - b.dist);
  const more = far.filter(l => !have.has(l.name) && !l.name.startsWith('Download')).sort((a, b) => a.dist - b.dist);
  const homes = n ? D.starts.slice(0, 3).map(s => { const f = far.find(l => D.edges[l.path[l.path.length - 1]][E.A] === s[1]); return f && f.path.length > 1 && { ...f, home: s[0] }; }).filter(Boolean) : [];
  S.opts = [...lifts, ...runs];
  const field = (l, el) => h('label', {}, l, el), set = (k, f = x => x) => e => { p[k] = f(e.target.value); if (k === 'by') store.set('by', p.by); save(); if (k !== 'title' && k !== 'by' && k !== 'note') refresh(); };
  const itin = h('div'); const refresh = () => { const s = E.stats(p); itin.replaceChildren(...[h('p', { class: 'sum' }, h('b', {}, `${s.lifts} lift${s.lifts === 1 ? '' : 's'}`), `, ${Math.round(s.drop).toLocaleString()} m down, ${s.km.toFixed(1)} km. Done around `, h('b', {}, E.clock(s.end)), '.'), late(p), legs(p)].filter(Boolean)); };
  if (n) refresh();
  const hut = last && last.kind === 'lift' && HUTS[last.name], brk = p.breaks.some(b => b.at === n);
  const title = !n ? 'Pick your first lift' : !last || last.kind === 'lift' ? `Top of ${last.name.replace(/^Download: /, '')}`.replace(/^Top of PEAK 2 PEAK to (.*)/, 'PEAK 2 PEAK, $1 side') : `On ${D.names[E.followOf(p)] || last.name || 'the way'}`;
  const dl = last && last.kind === 'lift' && last.name.startsWith('Download');
  shell(h('button', { onclick: viewHome }, 'My plans'), [
    h('h1', {}, dl ? 'Bottom of ' + last.name.slice(10) : title),
    h('p', { class: 'mut' }, !n ? 'Tap a lift here or on the map.' : 'Choose what comes next, here or on the map.'),
    levels(viewPlan),
    lifts.length ? [h('h2', {}, last && last.kind === 'run' ? 'Lifts from this run' : 'Lifts from here'), h('ul', { class: 'list' }, lifts.map(optBtn))] : null,
    runs.length ? [h('h2', {}, last && last.kind === 'run' ? 'Turn onto another run' : 'Runs from here'), h('ul', { class: 'list' }, runs.map(optBtn))] : null,
    !lifts.length && !runs.length && !dl ? h('div', { class: 'warn' }, `There's no ${LV[S.max].toLowerCase()} way down from here. Pick a harder level above, or undo the last step.`) : null,
    down.length ? h('details', {}, h('summary', {}, 'Ride a gondola down'), h('ul', { class: 'list' }, down.map(optBtn))) : null,
    n && more.length ? h('details', {}, h('summary', {}, 'Take me straight to a lift'), h('p', { class: 'mut' }, 'Picks the runs for you.'), h('ul', { class: 'list' }, more.map(optBtn))) : null,
    homes.length ? h('details', {}, h('summary', {}, 'End the day'), h('ul', { class: 'list' }, homes.map(optBtn))) : null,
    n && !brk ? h('details', {}, h('summary', {}, 'Add a break'), breakForm(hut)) : null,
    n ? h('details', { open: '' }, h('summary', {}, 'Your day so far'), itin) : null,
    h('details', {}, h('summary', {}, 'Day settings'),
      field('Plan name', h('input', { value: p.title, maxlength: 60, placeholder: 'Boxing Day with the crew', oninput: set('title') })),
      h('div', { class: 'row' }, field('Date', h('input', { type: 'date', value: p.date, onchange: set('date') })), field('First lift', h('input', { type: 'time', value: p.time, onchange: set('time', x => x || '09:00') }))),
      h('div', { class: 'row' }, field('Pace', h('select', { onchange: set('pace') }, [['easy', 'Taking it easy'], ['normal', 'Steady'], ['fast', 'Fast laps']].map(([v, t]) => h('option', { value: v, selected: p.pace === v ? '' : null }, t)))), field('Wait per lift (min)', h('input', { type: 'number', min: 0, max: 60, value: p.wait, onchange: set('wait', x => Math.min(60, Math.max(0, +x || 0))) }))),
      n ? h('button', { class: 'btn', onclick: () => { ask('Delete this plan?', 'It will be removed from this device. Links you already shared keep working.', 'Delete plan', () => { store.set('plans', store.get('plans', []).filter(q => q.id !== p.id)); viewHome(); }); } }, 'Delete plan') : null),
  ], [n ? h('button', { class: 'btn', onclick: undo }, 'Undo') : null, n ? h('button', { class: 'btn', onclick: startSki }, 'Ski it') : null, h('button', { class: 'btn pri', disabled: n ? null : '', onclick: publish }, 'Publish plan')]);
}
function breakForm(hut) {
  const nm = h('input', { value: hut ? 'Lunch at ' + hut : 'Lunch', maxlength: 60 }), mn = h('input', { type: 'number', min: 5, max: 240, value: 45 });
  return [h('div', { class: 'row' }, h('label', { style: 'flex:2' }, 'What', nm), h('label', {}, 'Minutes', mn)), h('button', { class: 'btn', onclick: () => { S.plan.breaks.push({ at: S.plan.edges.length, min: Math.min(240, Math.max(5, +mn.value || 45)), name: nm.value.trim() || 'Break' }); save(); viewPlan(); } }, 'Add break')];
}
function ask(t, m, y, fn) { dlg.replaceChildren(h('h1', {}, t), h('p', {}, m), h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Keep it'), h('button', { class: 'btn pri', onclick: () => { dlg.close(); fn(); } }, y))); dlg.showModal(); }
function publish() {
  const p = S.plan, link = () => location.origin + location.pathname + '#/plan/' + E.encode(p);
  const out = h('input', { readonly: '', value: link(), 'aria-label': 'Plan link', onfocus: e => e.target.select() });
  const f = (k, l, a) => h('label', {}, l, h('input', { ...a, value: p[k], oninput: e => { p[k] = e.target.value; if (k === 'by') store.set('by', p.by); save(); out.value = link(); } }));
  const copy = async () => { try { await navigator.clipboard.writeText(out.value); toast('Link copied'); } catch { out.focus(); out.select(); toast('Press copy to grab the link'); } };
  dlg.replaceChildren(h('h1', {}, 'Publish your plan'), f('title', 'Plan name', { maxlength: 60, placeholder: 'Boxing Day with the crew' }), f('by', 'Your name (optional)', { maxlength: 40 }), f('note', 'Note for your group (optional)', { maxlength: 300, placeholder: 'Meet at the gondola at 8:45' }),
    h('label', {}, 'Link', out), h('p', { class: 'mut' }, 'Anyone with this link can open the plan and follow it. If you change the plan later, publish again to get a new link.'),
    h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Close'), navigator.share ? h('button', { class: 'btn', onclick: () => navigator.share({ title: p.title || 'Ski plan', url: out.value }).catch(() => {}) }, 'Share') : null, h('button', { class: 'btn pri', onclick: copy }, 'Copy link')));
  dlg.showModal();
}
function viewShared() {
  const p = S.plan, s = E.stats(p); S.view = 'plan'; S.opts = [];
  shell(h('button', { onclick: viewHome }, 'Plan my own'), [h('h1', {}, p.title || 'A day at Whistler Blackcomb'), h('p', { class: 'mut' }, [p.by && 'By ' + p.by, p.date && day(p.date)].filter(Boolean).join(', ')), p.note ? h('p', {}, p.note) : null,
    h('p', { class: 'sum' }, h('b', {}, `${s.lifts} lift${s.lifts === 1 ? '' : 's'}`), `, ${Math.round(s.drop).toLocaleString()} m down, ${s.km.toFixed(1)} km. Done around `, h('b', {}, E.clock(s.end)), '.'), late(p), legs(p)],
    [h('button', { class: 'btn', onclick: () => { const c = JSON.parse(JSON.stringify(p)); c.id = Date.now().toString(36); S.max = Math.max(S.max, ...E.steps(p).map(x => x.d || 0)); history.replaceState(null, '', location.pathname); open(c); toast('Copied to your plans'); } }, 'Edit a copy'), h('button', { class: 'btn pri', disabled: p.edges.length ? null : '', onclick: startSki }, 'Ski this plan')]);
}

/* ---------- ski mode: one card per lift ---------- */
const key = () => E.encode(S.plan).split('.')[2].slice(0, 200);
function startSki() { const r = store.get('ski', null), n = E.stages(S.plan).length; S.stage = r && r.k === key() && r.i < n && Date.now() - r.t < 12 * 36e5 ? r.i : 0; S.view = 'ski'; viewSki(); if (S.stage) toast('Picking up where you left off'); }
function focusStage() { flyTo(bounds(stageEdges(E.stages(S.plan)[S.stage])), 55, 900); }
function viewSki() {
  const st = E.stages(S.plan), g = st[S.stage], N = st.length; store.set('ski', { k: key(), i: S.stage, t: Date.now() });
  const go = i => { S.stage = i; viewSki(); };
  const leave = () => { S.view = 'plan'; S.shared ? viewShared() : viewPlan(); flyTo(bounds(S.plan.edges)); };
  shell(h('button', { onclick: leave }, 'Exit'), [
    h('div', { class: 'bar', role: 'img', 'aria-label': `Lift ${S.stage + 1} of ${N}` }, st.map((_, i) => h('i', { class: i < S.stage ? 'd' : i === S.stage ? 'c' : '' }))),
    g.lift ? h('div', { class: 'ride' }, svg(D.lifts[g.lift.li][1] === 'gondola' ? GOND : CHAIR, '', '0 0 32 30'), h('div', {}, h('b', {}, g.lift.name), h('small', {}, `${g.lift.min} min ride, around ${E.clock(g.t0)}`))) : null,
    g.items.length ? h('p', { class: 'now' }, g.lift ? 'Then ski' : 'Ski') : null,
    h('ol', { class: 'big' }, g.items.map(i => i.kind === 'break' ? h('li', {}, sym(0), h('div', {}, h('b', {}, i.brk.name), h('small', {}, i.brk.min + ' min'))) : h('li', {}, sym(i.nm ? i.d : 0), h('div', {}, h('b', {}, i.name || (g.next ? 'Cross to ' + g.next.name : 'Short connector')), h('small', {}, (i.nm ? LV[i.d] + ', ' : '') + dist(i.len)))))),
    !g.items.length && g.next ? h('p', { class: 'now' }, 'The next lift is right there.') : null,
    h('p', { class: 'mut', style: 'margin-top:14px' }, 'Check signs and lift status on the hill. Closures and conditions change through the day.')],
  [S.stage ? h('button', { class: 'btn', onclick: () => go(S.stage - 1) }, 'Back') : null,
    g.next ? h('button', { class: 'next', onclick: () => go(S.stage + 1) }, 'Next', h('small', {}, `I'm at ${g.next.name}`)) : h('button', { class: 'next', onclick: () => { store.set('ski', null); leave(); const s = E.stats(S.plan); toast(`That's the day: ${s.lifts} lifts, ${Math.round(s.drop).toLocaleString()} m down`); } }, 'Finish the day')]);
  focusStage();
}

/* ---------- start ---------- */
function fromLink() {
  const m = location.hash.match(/^#\/plan\/(.+)$/); if (!m) return false;
  try { open(E.decode(m[1]), true); } catch (e) { viewHome(); ask2(e); } return true;
}
function ask2(e) { dlg.replaceChildren(h('h1', {}, "That plan link didn't open"), h('p', {}, (/map|incomplete/.test(e.message) ? e.message : 'This link is incomplete.') + ' Ask for the link again, or plan your own day.'), h('div', { class: 'acts' }, h('button', { class: 'btn pri', onclick: () => dlg.close() }, 'Got it'))); dlg.showModal(); }
size(); V.s = cover(); clamp();
addEventListener('hashchange', fromLink);
document.addEventListener('keydown', e => { if (S.view === 'ski' && !dlg.open && !/INPUT|BUTTON/.test(e.target.tagName)) { if (e.key === 'ArrowRight') $('.next')?.click(); } });
if (!fromLink()) viewHome();
document.fonts?.ready.then(redraw);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
