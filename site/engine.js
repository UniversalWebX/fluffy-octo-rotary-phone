// Route engine: turns the lift/run network into choices, legs and times.
(function (root) {
  const A = 0, B = 1, T = 2, N = 3, D = 4, LEN = 5, DROP = 6, G = 7, LI = 8, UP = 9;
  const RUN = 0, WALK = 1, LIFT = 2;
  const SPEED = { 1: 15, 2: 19, 3: 13, 4: 9 };           // average km/h, stops included
  const PACE = { easy: 0.7, normal: 1, fast: 1.35 };
  let data, out, names;
  // Live conditions, set by the app: pen[name index] makes closed runs a last resort, wait(lift) gives minutes in line
  const live = { pen: {}, wait: () => null };
  // Lodges and the junctions right beside them
  const HUTS = [['Chic Pea', [570, 566, 546], 'W'], ['Roundhouse Lodge', [1349, 1401, 870], 'W'], ['Rendezvous Lodge', [1353, 1403], 'B'], ['Crystal Hut', [789, 788, 1389, 790], 'B'], ['Horstman Hut', [1003, 29, 1357], 'B'], ['Glacier Creek Lodge', [654, 142, 141, 653, 1033, 1032], 'B'], ["Raven's Nest", [1369, 1249, 1248, 1208], 'W'], ['Garibaldi Lift Company', [1396, 1400, 1253, 1254, 1255], 'W'], ["Dusty's", [1368, 1276, 457], 'W']];
  const hutAt = new Map(); HUTS.forEach((h, i) => h[1].forEach(n => hutAt.set(n, i)));
  const BC = new Set([2, 3, 4, 5, 6, 7, 8, 20, 21, 22, 23, 25, 27, 28]);
  const mtn = li => BC.has(li) ? 'B' : 'W';

  function init(d) {
    data = d; names = d.names;
    out = Array.from({ length: d.edges.reduce((m, e) => Math.max(m, e[A], e[B]), 0) + 1 }, () => []);
    d.edges.forEach((e, i) => out[e[A]].push(i));
  }
  const edge = i => data.edges[i];

  // Dijkstra on skiable/walkable edges. allow(e) returns a cost multiplier or 0.
  function spread(from, allow, limit) {
    const dist = new Map([[from, 0]]), via = new Map(), done = [], open = [[0, from]], seen = new Set();
    while (open.length) {
      let m = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[m][0]) m = i;
      const [d, n] = open.splice(m, 1)[0];
      if (seen.has(n)) continue;
      seen.add(n); done.push(n);
      for (const i of out[n]) {
        const e = edge(i), k = allow(e);
        if (!k) continue;
        const nd = d + e[LEN] * k;
        if (nd > limit || nd >= (dist.has(e[B]) ? dist.get(e[B]) : Infinity)) continue;
        dist.set(e[B], nd); via.set(e[B], i); open.push([nd, e[B]]);
      }
    }
    return { dist, done, path(n) { const p = []; while (n !== from) { const i = via.get(n); p.unshift(i); n = edge(i)[A]; } return p; } };
  }

  function liftLabel(e) {
    const l = data.lifts[e[LI]];
    if (l[0].startsWith('PEAK 2')) return e[UP] ? 'PEAK 2 PEAK to Blackcomb' : 'PEAK 2 PEAK to Whistler';
    return e[UP] ? l[0] : 'Download: ' + l[0];
  }
  const nodeOf = p => p.edges.length ? edge(p.edges[p.edges.length - 1])[B] : p.start;
  function followOf(p) {
    if (!p.edges.length) return 0;
    const e = edge(p.edges[p.edges.length - 1]);
    return e[T] === RUN ? e[N] : 0;
  }

  // Everything you can do next: lifts you can reach and runs you can turn onto.
  function options(p, max) {
    const node = nodeOf(p), follow = followOf(p);
    const s = spread(node, e => {
      if (e[T] === LIFT) return 0;
      if (e[T] === WALK) return 2.5;
      if (e[D] > max) return 0;
      if (follow && e[N] === follow) return 1;
      return e[N] === 0 ? 1.15 : 0;
    }, 6000);
    const runs = new Map(), lifts = new Map();
    for (const n of s.done) for (const i of out[n]) {
      const e = edge(i), d = s.dist.get(n);
      if (e[T] === LIFT) {
        const k = e[LI] + ':' + e[UP];
        if (!lifts.has(k)) lifts.set(k, { type: 'lift', name: liftLabel(e), li: e[LI], up: e[UP], dist: d, path: s.path(n).concat(i) });
      } else if (e[T] === RUN && e[N] && e[N] !== follow && e[D] <= max) {
        const o = runs.get(e[N]);
        if (!o) runs.set(e[N], { type: 'run', name: names[e[N]], ni: e[N], d: e[D], dist: d, path: s.path(n).concat(i) });
      }
    }
    // Skip runs that only touch something else and lead nowhere at this ability level
    const good = [...runs.values()].filter(o => leadsToLift(edge(o.path[o.path.length - 1])[B], max));
    return { lifts: [...lifts.values()], runs: good };
  }

  const cache = {};
  function leadsToLift(n, max) {
    if (!cache[max]) {
      const rev = out.map(() => []), ok = new Set(), q = [];
      data.edges.forEach(e => { if (e[T] === LIFT) { if (!ok.has(e[A])) { ok.add(e[A]); q.push(e[A]); } } else if (e[D] <= max) rev[e[B]].push(e[A]); });
      while (q.length) for (const m of rev[q.pop()]) if (!ok.has(m)) { ok.add(m); q.push(m); }
      cache[max] = ok;
    }
    return cache[max].has(n);
  }

  // Best ski route from here to every other lift. Changing runs costs a little, so
  // directions stay simple. State = node + the run you are on.
  const routes = (p, max, easy) => explore(p, max, easy).lifts;
  function explore(p, max, easy) {
    const huts = new Map(), via = new Map(), first = followOf(p);
    const W = easy ? { 0: 1, 1: 1, 2: 5, 3: 40, 4: 300 } : { 0: 1, 1: 1, 2: 1, 3: 1.3, 4: 1.3 };
    const NN = names.length, s0 = nodeOf(p) * NN, best = new Map([[s0, 0]]), heap = [[0, s0]], back = new Map(), res = new Map(), seen = new Set();
    const up = i => { while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
    const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[i], heap[c]] = [heap[c], heap[i]]; i = c; } } return t; };
    const trail = x => { const path = [], nm = []; while (back.has(x)) { const v = back.get(x), e = edge(v[0]); path.unshift(v[0]); if (e[T] === RUN && e[N] && nm[0] !== e[N]) nm.unshift(e[N]); x = v[1]; } return { path, nm: nm.filter((k, i) => i || k !== first) }; };
    while (heap.length) {
      const [d, st] = pop(); if (seen.has(st)) continue; seen.add(st);
      const n = Math.floor(st / NN), on = st % NN, hi = hutAt.get(n);
      if (hi !== undefined && !huts.has(hi)) { const q = trail(st); huts.set(hi, { type: 'hut', name: HUTS[hi][0], mtn: HUTS[hi][2], dist: d, path: q.path, on: on ? names[on] : '' }); }
      for (const i of out[n]) {
        const e = edge(i);
        if (e[T] === LIFT) {
          const k = e[LI] + ':' + e[UP];
          if (!res.has(k)) { const path = trail(st).path.concat(i); res.set(k, { type: 'lift', name: liftLabel(e), li: e[LI], up: e[UP], dist: d, path }); }
          continue;
        }
        if (e[D] > max) continue;
        const nm = e[T] === RUN && e[N] ? e[N] : on;
        // "Green Acres via Jolly Green Giant": runs one turn away
        if (nm !== on && nm !== first && !via.has(nm) && d < 4500) { const q = trail(st); if (q.nm.length === 1 && q.nm[0] !== nm) via.set(nm, { type: 'run', name: names[nm], ni: nm, d: e[D], dist: q.path.reduce((a, k) => a + edge(k)[LEN], 0), via: names[q.nm[0]], path: q.path.concat(i) }); else if (!q.nm.length) via.set(nm, null); }
        const nd = d + e[LEN] * (e[T] === WALK ? 3 : W[e[D]] * (e[N] ? 1 : 1.2) * (live.pen[e[N]] || 1)) + (nm !== on ? 220 : 0), ns = e[B] * NN + nm;
        if (nd >= (best.get(ns) ?? Infinity)) continue;
        best.set(ns, nd); back.set(ns, [i, st]); heap.push([nd, ns]); up(heap.length - 1);
      }
    }
    return { lifts: [...res.values()], huts: [...huts.values()], via: [...via.values()].filter(o => o && leadsToLift(edge(o.path[o.path.length - 1])[B], max)) };
  }

  // Group the edge list into human steps: a lift, a run, or a connector.
  function steps(p) {
    const st = [];
    p.edges.forEach((i, k) => {
      const e = edge(i); let c = st[st.length - 1];
      const brk = p.breaks && p.breaks.find(b => b.at === k);
      if (brk) { st.push({ kind: 'break', brk, from: k, to: k, edges: [] }); c = null; }
      if (e[T] === LIFT) { st.push({ kind: 'lift', name: liftLabel(e), li: e[LI], up: e[UP], min: data.lifts[e[LI]][2], from: k, to: k + 1, edges: [i], len: e[LEN], drop: 0, d: 0 }); return; }
      const nm = e[T] === RUN ? e[N] : 0;
      if (c && c.kind === 'run' && (c.nm === nm || nm === 0 || c.nm === 0)) { if (!c.nm && nm) { c.nm = nm; c.name = names[nm]; c.d = 0; } }
      else { c = { kind: 'run', nm, name: names[nm], from: k, edges: [], len: 0, drop: 0, d: 0 }; st.push(c); }
      c.edges.push(i); c.to = k + 1; c.len += e[LEN]; c.drop += Math.max(0, e[DROP]);
      if (e[T] === RUN && (nm || !c.nm)) c.d = Math.max(c.d, e[D]);
      if (e[T] === RUN) { c.ski = true; c.hours = (c.hours || 0) + e[LEN] / 1000 / SPEED[e[D]]; } else c.hours = (c.hours || 0) + e[LEN] / 1000 / 4;
    });
    const end = p.breaks && p.breaks.find(b => b.at === p.edges.length);
    // Fold blips (a few metres of another run) into their neighbour
    for (let i = st.length - 1; i >= 0; i--) {
      const c = st[i]; if (c.kind !== 'run' || c.len >= 70) continue;
      const q = [st[i - 1], st[i + 1]].filter(x => x && x.kind === 'run')[0]; if (!q) continue;
      if (q === st[i - 1]) { q.edges.push(...c.edges); q.to = c.to; } else { q.edges.unshift(...c.edges); q.from = c.from; }
      q.len += c.len; q.drop += c.drop; q.hours += c.hours; q.ski = q.ski || c.ski; st.splice(i, 1);
    }
    for (let i = st.length - 1; i > 0; i--) { const a = st[i - 1], c = st[i];
      if (a.kind === 'run' && c.kind === 'run' && a.nm === c.nm) { a.edges.push(...c.edges); a.to = c.to; a.len += c.len; a.drop += c.drop; a.hours += c.hours; a.d = Math.max(a.d, c.d); st.splice(i, 1); } }
    if (end) st.push({ kind: 'break', brk: end, from: p.edges.length, to: p.edges.length, edges: [] });
    return st;
  }

  // Stages: each one starts with a lift and ends when you reach the next lift.
  function stages(p) {
    const r = [];
    for (const s of steps(p)) {
      if (s.kind === 'lift' || !r.length) r.push({ lift: s.kind === 'lift' ? s : null, items: s.kind === 'lift' ? [] : [s] });
      else r[r.length - 1].items.push(s);
    }
    let t = toMin(p.time || '09:00');
    for (const g of r) {
      g.t0 = t;
      if (g.lift) { g.wait = live.wait(g.lift.li) ?? p.wait ?? 5; t += g.lift.min + g.wait; }
      for (const i of g.items) { i.t0 = t; t += i.kind === 'break' ? i.brk.min : i.hours * 60 / PACE[p.pace || 'normal']; }
      g.t1 = t;
    }
    r.forEach((g, i) => { g.next = r[i + 1] ? r[i + 1].lift : null; });
    return r;
  }
  function stats(p) {
    const st = steps(p), g = stages(p);
    return { lifts: st.filter(s => s.kind === 'lift').length, runs: st.filter(s => s.kind === 'run' && s.nm).length,
      drop: st.reduce((a, s) => a + (s.kind === 'run' ? s.drop : 0), 0), km: st.reduce((a, s) => a + (s.kind === 'run' ? s.len : 0), 0) / 1000,
      end: g.length ? g[g.length - 1].t1 : toMin(p.time || '09:00') };
  }
  const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const clock = m => { m = Math.round(m); const h = Math.floor(m / 60) % 24; return ((h + 11) % 12 + 1) + ':' + String(m % 60).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };

  // A published plan lives in its link: one character per junction taken.
  function encode(p) {
    let n = p.start, s = '';
    for (const i of p.edges) { s += out[n].indexOf(i).toString(36); n = edge(i)[B]; }
    const meta = [p.title || '', p.by || '', p.date || '', p.time || '09:00', p.pace || 'normal', p.wait ?? 5, (p.breaks || []).map(b => [b.at, b.min, b.name]), p.note || ''];
    const bytes = new TextEncoder().encode(JSON.stringify(meta));
    let bin = ''; bytes.forEach(b => bin += String.fromCharCode(b));
    return [data.v, p.start.toString(36), s || '-', btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')].join('.');
  }
  function decode(str) {
    const [v, a, s, m] = str.split('.');
    if (+v !== data.v) throw new Error('This plan was made with a different version of the map.');
    const p = { start: parseInt(a, 36), edges: [] }; let n = p.start;
    if (!out[n]) throw new Error('This link is incomplete.');
    if (s !== '-') for (const c of s) { const i = out[n][parseInt(c, 36)]; if (i === undefined) throw new Error('This link is incomplete.'); p.edges.push(i); n = edge(i)[B]; }
    const bin = atob(m.replace(/-/g, '+').replace(/_/g, '/'));
    const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
    const str2 = (x, k) => String(x ?? '').slice(0, k);
    p.title = str2(j[0], 60); p.by = str2(j[1], 40); p.date = /^\d{4}-\d\d-\d\d$/.test(j[2]) ? j[2] : ''; p.time = /^\d\d:\d\d$/.test(j[3]) ? j[3] : '09:00';
    p.pace = PACE[j[4]] ? j[4] : 'normal'; p.wait = Math.min(60, Math.max(0, +j[5] || 0));
    p.breaks = (Array.isArray(j[6]) ? j[6] : []).map(b => ({ at: +b[0] || 0, min: Math.min(240, Math.max(0, +b[1] || 0)), name: str2(b[2], 60) })); p.note = str2(j[7], 300);
    return p;
  }

  // Facts about the skiing part of a route: length, hardest level, share of each level, run names
  function info(path) {
    const q = steps({ edges: path.filter(i => edge(i)[T] !== LIFT) }).filter(s => s.kind === 'run');
    const by = { 1: 0, 2: 0, 3: 0, 4: 0 }; let len = 0, drop = 0, hours = 0, hard = 0;
    for (const i of path) { const e = edge(i); if (e[T] === LIFT) continue; len += e[LEN]; drop += Math.max(0, e[DROP]); if (e[T] === RUN) { by[e[D]] += e[LEN]; hours += e[LEN] / 1000 / SPEED[e[D]]; if (e[LEN] > 25) hard = Math.max(hard, e[D]); } }
    return { len, drop, by, hard, min: hours * 60, names: q.map(s => s.name).filter(Boolean) };
  }
  // Replace edges [a,b) and keep breaks attached to the right place
  function splice(p, a, b, mid) {
    const d = mid.length - (b - a); p.edges.splice(a, b - a, ...mid);
    p.breaks = (p.breaks || []).map(k => ({ ...k, at: k.at <= a ? k.at : k.at >= b ? k.at + d : a + mid.length })); return p;
  }
  // Path from the end of `prefix` to the start of lift edge `target` (not including it)
  function connect(start, prefix, target, max, easy) {
    const e = edge(target), p = { start, edges: prefix };
    if (nodeOf(p) === e[A]) return [];
    for (let m = max; m <= 4; m++) { const o = routes(p, m, easy).find(x => x.li === e[LI] && x.up === e[UP]); if (o) return o.path.slice(0, -1); }
    return null;
  }
  // Everything that happens in a day, in minutes, with where you are on the map
  function timeline(p) {
    const out = [], P = PACE[p.pace || 'normal'];
    let t = toMin(p.time || '09:00');
    stages(p).forEach((g, si) => {
      const add = (kind, min, es, o) => { if (min <= 0) return; const pts = es.flatMap(i => { const q = edge(i)[G], r = []; for (let k = 0; k < q.length; k += 2) r.push([q[k], q[k + 1]]); return r; }); let c = 0; const cum = pts.map((q, i) => c += i ? Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0); out.push({ kind, t0: t, t1: t += min, pts, cum, stage: si, ...o }); };
      if (g.lift) { const e = edge(g.lift.edges[0]); add('wait', g.wait, [], { name: 'In line for ' + g.lift.name, at: e[G].slice(0, 2) }); add('lift', g.lift.min, g.lift.edges, { name: g.lift.name, li: g.lift.li }); }
      for (const i of g.items) i.kind === 'break' ? add('break', i.brk.min, [], { name: i.brk.name, at: null }) : add('run', i.hours * 60 / P, i.edges, { name: i.name || 'Crossing over', d: i.nm ? i.d : 0 });
    });
    let last = null; for (const x of out) { if (x.pts.length) last = x.pts[x.pts.length - 1]; else if (!x.at) x.at = last || [0, 0]; }
    return out;
  }
  function posAt(tl, t) {
    const x = tl.find(k => t < k.t1) || tl[tl.length - 1]; if (!x) return null;
    if (!x.pts.length) return { seg: x, x: x.at[0], y: x.at[1], a: 0 };
    const L = x.cum[x.cum.length - 1] * Math.min(1, Math.max(0, (t - x.t0) / (x.t1 - x.t0))); let i = 1; while (i < x.pts.length - 1 && x.cum[i] < L) i++;
    const a = x.pts[i - 1], b = x.pts[i] || a, u = x.cum[i] > x.cum[i - 1] ? (L - x.cum[i - 1]) / (x.cum[i] - x.cum[i - 1]) : 0;
    return { seg: x, x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }

  // Build a day. o = { max, easy, end, area: 'W' | 'B' | 'both', lunch, open(li, up, minute) }
  function autoplan(p, o) {
    const P = PACE[p.pace || 'normal'], used = {}, runsDone = {}, t0 = stats(p).end, bases = data.starts, homeIx = bases.findIndex(s => s[1] === p.start);
    const baseM = [ 'W', 'B', 'W', 'B' ], note = i => { const e = edge(i); if (e[T] === LIFT) used[e[LI]] = (used[e[LI]] || 0) + 1; else if (e[N]) runsDone[e[N]] = (runsDone[e[N]] || 0) + 1; };
    p.edges.forEach(note); let t = t0, lunch = !o.lunch || (p.breaks || []).length > 0, crossed = p.edges.some(i => edge(i)[LI] === 9), added = 0;
    let area = p.edges.length ? mountain(p) : o.area === 'both' ? baseM[homeIx] || 'W' : o.area; const cross = t0 + (o.end - t0) * .5;
    const skiMin = path => info(path).min / P, wait = li => live.wait(li) ?? p.wait ?? 5;
    // Way home from where the plan is now: ski out if it's open, or ride a gondola down
    const home = q => {
      const want = o.area === 'both' || (baseM[homeIx] || 'W') !== mountain(q) ? [0, 1, 2] : [homeIx === 3 ? 1 : homeIx];
      let bestH = null; const at = nodeOf(q), k = bases.findIndex((s, i) => i < 4 && s[1] === at); if (q.edges.length && k >= 0) return { path: [], min: 0, name: bases[k][0] };
      for (const l of routes(q, o.max, true)) {
        const e = edge(l.path[l.path.length - 1]), dl = l.name.startsWith('Download'), node = dl ? e[B] : e[A], i = bases.findIndex(s => s[1] === node); if (!want.includes(i)) continue;
        if (dl && !o.open(l.li, l.up, null)) continue; const path = dl ? l.path : l.path.slice(0, -1), shut = path.some(x => (live.pen[edge(x)[N]] || 1) > 5);
        const m = skiMin(path) + (dl ? data.lifts[l.li][2] + 3 : 0), sc = m + (shut ? 500 : 0); if (!bestH || sc < bestH.sc) bestH = { path, min: m, sc, name: bases[i][0], shut };
      } return bestH; };
    for (let n = 0; n < 30 && t < o.end - 10; n++) {
      if (!lunch && t >= 11 * 60 + 40) {
        const h = explore(p, o.max, o.easy).huts.filter(x => x.mtn === mountain(p) && !/Garibaldi|Dusty/.test(x.name) && skiMin(x.path) < 16 && !x.path.some(i => (live.pen[edge(i)[N]] || 1) > 5)).sort((a, b) => a.dist - b.dist)[0];
        if (h) { p.edges.push(...h.path); h.path.forEach(note); p.breaks.push({ at: p.edges.length, min: 45, name: 'Lunch at ' + h.name }); t += skiMin(h.path) + 45; lunch = true; continue; }
        if (t > 13 * 60 + 15) lunch = true;
      }
      if (o.area === 'both' && !crossed && t > cross) { area = area === 'W' ? 'B' : 'W'; crossed = true; }
      const here = mountain(p), c = [];
      for (const l of routes(p, o.max, o.easy)) {
        if (l.name.startsWith('Download') || /\((to|from) |Magic Chair/.test(l.name)) continue;
        const f = info(l.path), ski = f.min / P, arr = t + ski, L = data.lifts[l.li], p2 = l.li === 9;
        if (!o.open(l.li, l.up, arr) || l.path.some(i => (live.pen[edge(i)[N]] || 1) > 5)) continue;
        if (p2 ? here === area : mtn(l.li) !== area) continue;
        let km = 0; for (const i of l.path) { const e = edge(i); if (e[T] === RUN) km += e[LEN] / 1000 * (runsDone[e[N]] ? .3 : 1) * (e[D] === o.max ? 1.25 : 1); }
        const mins = ski + wait(l.li) + L[2], val = (km + (L[7] - L[6]) / 1000 * .9 + (p2 ? 9 : 0)) / (mins + 4) * (1 / (1 + (used[l.li] || 0) * .55)) * (.85 + Math.random() * .3) * (p.edges.length && L[6] < 800 ? .3 : 1) * (/Olympic/.test(l.name) ? .25 : 1);
        c.push({ l, mins, val });
      }
      c.sort((a, b) => b.val - a.val); let done = false;
      for (const x of c.slice(0, 5)) {
        const q = { start: p.start, edges: p.edges.concat(x.l.path) }, h = home(q); if (!h || t + x.mins + h.min > o.end + 5) continue;
        p.edges.push(...x.l.path); x.l.path.forEach(note); t += x.mins; done = true; added++; break;
      }
      if (!done) break;
    }
    const h = p.edges.length && home(p); if (h) p.edges.push(...h.path);
    return { added, home: h && h.name, shut: h && h.shut };
  }
  function mountain(p, upto) {
    for (let i = (upto ?? p.edges.length) - 1; i >= 0; i--) { const e = edge(p.edges[i]); if (e[T] === LIFT) return e[LI] === 9 ? (e[UP] ? 'B' : 'W') : mtn(e[LI]); }
    return [1, 3].includes(data.starts.findIndex(s => s[1] === p.start)) ? 'B' : 'W';
  }

  root.Engine = { live, explore, autoplan, mountain, mtn, HUTS,  info, splice, connect, timeline, posAt, liftLabel,  init, options, routes, steps, stages, stats, encode, decode, clock, toMin, edge, nodeOf, followOf, RUN, WALK, LIFT, A, B, T, N, D, LEN, DROP, G, LI, UP };
})(typeof window === 'undefined' ? globalThis : window);
