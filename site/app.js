(async () => {
const E = window.Engine, $ = s => document.querySelector(s), panel = $('#panel'), app = $('#app'), dlg = $('#dlg');
const COL = { 1: '#2f8f46', 2: '#1f66c1', 3: '#15191c', 4: '#15191c' }, LV = { 1: 'Green', 2: 'Blue', 3: 'Black', 4: 'Double black' };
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
let tt; const toast = (m, ms = 2800) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms); };

panel.append(h('div', { class: 'scroll' }, h('p', { class: 'mut' }, 'Loading the mountain…')));
let D; const img = new Image();
try {
  [D] = await Promise.all([fetch('data.json').then(r => { if (!r.ok) throw 0; return r.json(); }), new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = 'map.webp'; })]);
} catch { panel.replaceChildren(h('div', { class: 'scroll' }, h('h1', {}, "The map didn't load"), h('p', {}, 'Check your connection, then try again.'), h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again'))); return; }
E.init(D);

/* ---------- state ---------- */
const S = { view: 'home', plan: null, max: store.get('max', 2), tab: 'my', auto: store.get('auto', { end: '15:00', area: 'both', lunch: true }), live: null, ctx: null, easy: store.get('easy', true), layers: false, edit: null, hist: [], cum: 0, sim: null, people: [], stage: 0, opts: [], hover: null, shared: false, gps: null };
const blank = start => ({ id: Date.now().toString(36), start, edges: [], breaks: [], title: '', by: store.get('by', ''), date: '', time: '09:00', pace: 'normal', wait: 5, note: '' });
const save = () => { if (!S.plan || S.shared || S.edit || S.demo) return; push(); const a = store.get('plans', []).filter(p => p.id !== S.plan.id); if (S.plan.edges.length) a.unshift(S.plan); store.set('plans', a.slice(0, 40)); };

/* ---------- code server ---------- */
const API = /^(localhost|127)/.test(location.hostname) ? 'http://localhost:8124' : 'https://whiskeyjack-api-f9d2.onrender.com';
async function api(path, method = 'GET', body) {
  const slow = setTimeout(() => toast('Waking up the code server. This can take a minute.', 9000), 2500), c = new AbortController(), stop = setTimeout(() => c.abort(), 80000);
  try {
    const q = await fetch(API + path, { method, signal: c.signal, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    const j = await q.json().catch(() => ({})); if (!q.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Try again.'), { status: q.status }); return j;
  } catch (e) { throw e.status ? e : Object.assign(new Error("Can't reach the code server. Check your signal and try again."), { status: 0 }); } finally { clearTimeout(slow); clearTimeout(stop); }
}
let pt = 0; const pushNow = p => api('/plans/' + p.code, 'PUT', { key: p.key, data: E.encode(p) }).catch(e => toast(e.message));
function push() { const p = S.plan; if (!p.key || !p.edges.length) return; clearTimeout(pt); pt = setTimeout(() => pushNow(p), 1200); }
const cleanCode = c => String(c).toUpperCase().replace(/[^0-9A-Z]/g, '');
const nice = c => c.length === 8 ? c.slice(0, 4) + ' ' + c.slice(4) : c.slice(0, 3) + ' ' + c.slice(3);
async function openCode(raw) {
  const c = cleanCode(raw); if (c.length === 8) return joinCrew(c);
  if (c.length !== 6) return toast('Plan codes have 6 characters. Crew codes have 8.');
  const mine = store.get('plans', []).find(p => p.code === c), cache = store.get('codes', {});
  try { const d = (await api('/plans/' + c)).data; cache[c] = d; store.set('codes', cache); }
  catch (e) { if (e.status === 404 && mine) { pushNow(mine); return open(mine); } if (e.status || !cache[c]) { toast(e.message); if (S.view === 'load') viewHome(); return; } toast("You're offline, so this is your last copy"); }
  try { const p = E.decode(cache[c]); p.code = c; if (mine) { open(Object.assign(mine, p)); } else open(p, true); history.replaceState(null, '', '#/c/' + c); } catch (e) { viewHome(); toast(e.message); }
}

/* ---------- live lifts and runs, from the resort's status page ---------- */
const ST = ['Closed', 'Open', 'On hold', 'Scheduled', 'Unknown'], CK = { Closed: '#c0341d', Open: '#2f8f46', 'On hold': '#b87503', Scheduled: '#1f66c1' };
const key = n => n.toLowerCase().replace(/&|\band\b/g, 'n').replace(/\b(upper|lower|middle|mid|main|right|left|bypass|cat track|weasel|fallaway|glades?|trail|entrance)\b/g, '').replace(/[^a-z0-9]/g, '');
const SAME = { gs: 'gsrun', rossgold: 'rosssgold', krummholz: 'krummholtz', mathewstraverse: 'matthewstraverse', mckonkeys: 'mcconkeys', magiccastlegreen: 'castlegreen', magiccastleblue: 'castleblue', blackcombracecentre: 'racecenter', fluteroad: 'oldfluteroad', jeffsodetojoy: 'jeffsodetojoy', piccoloface: 'piccolo', enchantedforestadventure: 'enchantedforestadventurezone', twistnshout: 'twistnshout' };
const keyIx = new Map(); D.names.forEach((n, i) => { if (n) { const k = key(n); if (!keyIx.has(k)) keyIx.set(k, []); keyIx.get(k).push(i); } });
const here = o => new Date().toLocaleString('sv-SE', { timeZone: 'America/Vancouver', ...o }), today = () => here().slice(0, 10);
// Live info applies to plans for today. Once the lifts have shut, you're planning another day.
const liveOn = p => S.live && (!p || ((!p.date || p.date === today()) && nowMin() < 960));
const mins = t => t ? E.toMin(t) : null, nowMin = () => E.toMin(here().slice(11, 16));
function digest(q) {
  const lifts = new Map(q.lifts.map(l => [l[0].replace(/\s+/g, ' '), { s: ST[l[1]] || String(l[1]), wait: l[2], open: l[3], close: l[4] }])), runs = {};
  const find = n => { const m = n.match(/^(Whistler Village|Blackcomb|Excalibur) Gondola(?: \((to|from))?/); if (!m) return lifts.get(n) || null; const a = lifts.get(m[1] + ' Gondola - Lower'), b = lifts.get(m[1] + ' Gondola - Upper'); if (m[2]) return (m[2] === 'to' ? a : b) || null; return a && b ? { ...a, s: a.s === 'Open' && b.s !== 'Open' ? b.s : a.s, close: b.close } : null; };
  for (const [n, open, groomed] of q.runs) { let k = key(n); k = SAME[k] || k; const ids = k === 'harmonyhorseshoes' ? D.names.flatMap((x, i) => /^Horseshoe \d/.test(x) ? [i] : []) : k === 'camelhumps' ? D.names.flatMap((x, i) => /^Camel Hump/.test(x) ? [i] : []) : keyIx.get(k) || []; for (const i of ids) { const o = runs[i] ||= { open: 0, shut: 0, groomed: 0 }; open ? o.open++ : o.shut++; if (groomed) o.groomed++; } }
  return { at: Date.now() - q.ago * 1000, li: D.lifts.map(l => find(l[0])), runs, all: q.runs };
}
const runSt = ni => { const o = S.live?.runs[ni]; return !o ? null : !o.open ? 'Closed' : o.shut ? 'Partly open' : 'Open'; };
// What to say about a lift. Wait times only mean something while it's running.
function liftSt(li) {
  const o = S.live?.li[li]; if (!o) return { s: '', t: S.live ? 'No live info' : '', c: '#5c6d79' };
  let t = o.s; if (o.s === 'Open') t = o.wait == null ? 'Open' : o.wait < 1 ? 'No wait' : `${o.wait} min wait`; else if (o.s === 'Scheduled') t = mins(o.open) > nowMin() ? 'Opens ' + E.clock(mins(o.open)).replace(' am', '').replace(' pm', '') : 'Opening soon';
  return { ...o, t, c: CK[o.s] || '#5c6d79' };
}
const badge = q => q.t ? h('span', { class: 'bdg', style: `--c:${q.c}` }, q.t) : null;
const runBadge = ni => { const q = runSt(ni); return q && q !== 'Open' ? h('span', { class: 'bdg', style: `--c:${q === 'Closed' ? CK.Closed : CK['On hold']}` }, q) : null; };
function conditions(p) {
  const on = liveOn(p); E.live.pen = {}; if (on) for (const i in S.live.runs) { const q = runSt(i); E.live.pen[i] = q === 'Closed' ? 25 : q === 'Partly open' ? 1.25 : 1; }
  E.live.wait = li => { if (!on) return null; const o = S.live.li[li]; return o && o.s === 'Open' && o.wait != null ? o.wait : null; };
}
// Can you load this lift at that time? No live info means use the usual hours.
const canRide = p => (li, up, t) => { const o = liveOn(p) ? S.live.li[li] : null; if (o && (o.s === 'Closed' || o.s === 'On hold')) return false; if (liveOn(p) && !o) return false; if (t == null) return true; return t >= (mins(o?.open) ?? 540) - 8 && t <= (mins(o?.close) ?? 930); };
let lt = 0;
async function getLive() {
  clearTimeout(lt); const first = !S.live;
  try { const q = await fetch(API + '/live'); if (q.ok) { S.live = digest(await q.json()); redraw(); if (S.view === 'live') viewLive(); else if (S.view === 'home') { const b = $('#livebtn'); if (b) b.replaceWith(liveBtn()); } else if (first && S.view === 'plan' && !S.shared && !S.demo) { const y = panel.querySelector('.scroll').scrollTop; viewPlan(); panel.querySelector('.scroll').scrollTop = y; } } } catch {}
  if (S.live && Date.now() - S.live.at > 36e5) S.live = null;
  lt = setTimeout(function again() { if (document.hidden) lt = setTimeout(again, 15000); else getLive(); }, S.live ? 150000 : 60000);
}

/* ---------- the bird, dressed for wherever you are ---------- */
const HAT = c => c ? `<g><path d="M29 21C28 9 45 6 48 20z" fill="${c}"/><path d="M27.500 22.500c6-4.500 15-5 21.500-1.500l-.5-4c-7-3-15-2.500-21 1.500z" fill="${c === '#15191c' ? '#4a545c' : '#ffd9cf'}"/><circle cx="38" cy="8.500" r="3.800" fill="#fff" stroke="${c}" stroke-width="1"/></g>` : '';
const BODY = (c, wing) => `<path d="M12 40c4-15 14-23 26-22 6 .5 9 4 10 8l7 3-7 2c-1 10-9 17-20 17l-8 7-2-1 4-8c-4-1-7-3-10-6z" fill="#e6edf1" stroke="#24313b" stroke-width="1.200" stroke-linejoin="round"/><path d="M24 20c5-3 13-4 18 0 3 2 5 4 6 6-7 1-13-1-24-6z" fill="#6d7f8c"/>${wing === false ? '' : '<path class="wing" d="M15 42c8 0 16-3 22-9 0 9-7 14-16 14z" fill="#8fa0ac"/>'}<circle cx="43" cy="26" r="2.200" fill="#24313b"/>${HAT(c)}`;
const RED = '#d4341a', BLK = '#15191c';
function birdArt({ k = 'perch', m = '' } = {}, cable = true) {
  const c = m === 'B' ? BLK : m === 'W' ? RED : '', legs = '<path d="M26 47v7M31 47v7" stroke="#e2461f" stroke-width="2"/>';
  if (k === 'chair') return `${cable ? '<path d="M2 9L62 1" stroke="#24313b" stroke-width="2"/>' : ''}<path d="M50 3v46M50 49H12V36M12 49v3h38" stroke="#24313b" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><g transform="translate(3 9) scale(.78)">${BODY(c)}</g><path d="M22 50v7M28 50v7" stroke="#e2461f" stroke-width="2"/><path d="M15 58.500h21" stroke="#1f66c1" stroke-width="2.500" stroke-linecap="round"/>`;
  if (k === 'gondola') return `${cable ? '<path d="M2 7L62 3" stroke="#24313b" stroke-width="2"/>' : ''}<path d="M32 5v9" stroke="#24313b" stroke-width="3"/><rect x="8" y="13" width="48" height="46" rx="12" fill="#e2461f" stroke="#24313b" stroke-width="1.500"/><svg x="13" y="18" width="38" height="25" viewBox="0 0 38 25"><rect width="38" height="25" rx="6" fill="#dff0fa"/><g transform="translate(-9 -.5) scale(.8)">${BODY(c)}</g></svg><path d="M32 45v12" stroke="#a92f0e" stroke-width="1.500"/>`;
  if (k === 'p2p') return `<path d="M0 12L64 5M0 21L64 14" stroke="#24313b" stroke-width="1.800"/><g class="dangle"><path d="M22 36C15 30 14 20 17 11M36 33c5-6 7-10 8-16" stroke="#8fa0ac" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="17" cy="10.500" r="2.600" fill="#24313b"/><circle cx="44" cy="16.500" r="2.600" fill="#24313b"/><g transform="translate(6 19) scale(.78)">${BODY(c, false)}<path d="M25 47l-2 8M31 47l1 8" stroke="#e2461f" stroke-width="2.400" stroke-linecap="round"/></g></g>`;
  if (k === 'ski') return `<g transform="translate(0 -1) rotate(6 32 40)">${BODY(c)}${legs}</g><path d="M8 52l42 6c4 .5 6-1 7-3" stroke="#e2461f" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M36 38l-9 17" stroke="#24313b" stroke-width="1.800" stroke-linecap="round"/>`;
  if (k === 'cafe') return `${BODY(c)}${legs}<path d="M8 55h50" stroke="#24313b" stroke-width="2.500" stroke-linecap="round"/><path d="M44 44h10v7a3 3 0 01-3 3h-4a3 3 0 01-3-3zM54 46h2a2 2 0 010 4h-2" fill="#fff" stroke="#24313b" stroke-width="1.500"/><path d="M47 41c-1-2 1-2 0-4M51 41c-1-2 1-2 0-4" stroke="#8b9ba6" stroke-width="1.300" fill="none"/>`;
  return `${BODY(c)}${legs}<path d="M18 55h22" stroke="#24313b" stroke-width="2.500" stroke-linecap="round"/>`;
}
const SAY = { chair: 'on a chairlift', gondola: 'in a gondola', p2p: 'dangling from the PEAK 2 PEAK', ski: 'skiing', cafe: 'on a break', perch: 'ready to go' };
const birdURL = c => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64"><rect width="64" height="64" fill="#cfe2ee"/>${birdArt(c)}</svg>`);
const rideKind = li => li === 9 ? 'p2p' : D.lifts[li][1] === 'gondola' ? 'gondola' : 'chair';
const ctxAt = p => { if (!p || !p.edges.length) return { k: 'perch' }; const n = p.edges.length, m = E.mountain(p); return { k: p.breaks.some(b => b.at === n) ? 'cafe' : 'ski', m }; };
const upto = i => { const st = E.stages(S.plan); let n = 0; for (let k = 0; k <= i && k < st.length; k++) for (const x of [st[k].lift, ...st[k].items]) if (x) n = Math.max(n, x.to); return n; };
function ctxSki() { const g = E.stages(S.plan)[S.stage]; if (!g.lift) return { k: 'ski', m: E.mountain(S.plan, 0) }; const after = E.mountain(S.plan, g.lift.to), before = E.mountain(S.plan, g.lift.from); let onLift = true; if (S.gps && S.track) { const t = S.track.filter(p => p.stage === S.stage), e = D.edges[g.lift.edges[0]][E.G], a = e[e.length - 2], b = e[e.length - 1]; const top = t.find(p => Math.hypot(p.x - a, p.y - b) < 6); onLift = !top || S.cum < top.cum; } return onLift ? { k: rideKind(g.lift.li), m: g.lift.li === 9 ? before : after } : { k: 'ski', m: after }; }
const ctxSim = seg => { const st = E.stages(S.plan)[seg.stage], m = E.mountain(S.plan, st.lift ? st.lift.to : 0), b = E.mountain(S.plan, st.lift ? st.lift.from : 0); return seg.kind === 'lift' ? { k: rideKind(seg.li), m: seg.li === 9 ? b : m } : seg.kind === 'break' ? { k: 'cafe', m } : seg.kind === 'wait' ? { k: 'perch', m: b } : { k: 'ski', m }; };
function setBird(c) { const k = JSON.stringify(c); if (S.bk === k && $('.logo')) return; S.bk = k; const el = $('.logo'); if (el) el.replaceWith(logo(c)); }
const logo = c => { const v = svg(birdArt(c), 'logo', '0 0 64 64'); v.removeAttribute('aria-hidden'); v.setAttribute('role', 'img'); v.setAttribute('aria-label', `Whiskeyjack ${SAY[c?.k || 'perch']}`); return v; };

/* ---------- map ---------- */
const fx = $('#fx'), fc = fx.getContext('2d'), cv = $('#map'), cx = cv.getContext('2d'), wrap = $('#mapwrap');
const V = { s: 1, x: 0, y: 0 }; let cw = 1, ch = 1, dpr = 1, raf = 0, anim = null, pulse = 0;
const path2 = g => { const p = new Path2D(); p.moveTo(g[0], g[1]); for (let i = 2; i < g.length; i += 2) p.lineTo(g[i], g[i + 1]); return p; };
const P2 = D.edges.map(e => path2(e[E.G])), CL = D.closed.map(c => path2(c[1]));
const byName = new Map(); D.edges.forEach((e, i) => { if (e[E.T] === E.RUN && e[E.N]) { const k = e[E.N]; if (!byName.has(k)) byName.set(k, []); byName.get(k).push(i); } });
const mid = g => { let L = 0; const seg = []; for (let i = 2; i < g.length; i += 2) { const l = Math.hypot(g[i] - g[i - 2], g[i + 1] - g[i - 1]); seg.push(l); L += l; } let t = L / 2; for (let i = 0; i < seg.length; i++) { if (t <= seg[i]) { const u = t / (seg[i] || 1), a = i * 2; return { x: g[a] + (g[a + 2] - g[a]) * u, y: g[a + 1] + (g[a + 3] - g[a + 1]) * u, a: Math.atan2(g[a + 3] - g[a + 1], g[a + 2] - g[a]), L }; } t -= seg[i]; } return { x: g[0], y: g[1], a: 0, L }; };
const runLab = [...byName].map(([n, es]) => { const i = es.reduce((a, b) => D.edges[a][E.LEN] > D.edges[b][E.LEN] ? a : b); return { n: D.names[n], len: es.reduce((a, b) => a + D.edges[b][E.LEN], 0), d: D.edges[i][E.D], ...mid(D.edges[i][E.G]) }; }).sort((a, b) => b.len - a.len);
const liftEdges = []; D.edges.forEach((e, i) => { if (e[E.T] === E.LIFT && e[E.UP]) liftEdges.push(i); });
const partial = n => /\((to|from) /.test(n);
const liftLab = liftEdges.filter(i => !partial(D.lifts[D.edges[i][E.LI]][0])).map(i => ({ li: D.edges[i][E.LI], n: D.lifts[D.edges[i][E.LI]][0].replace(/ Express| 6 Express/, ''), ...mid(D.edges[i][E.G]) }));
const PLACES = D.starts.map(s => { const e = D.edges.find(e => e[E.A] === s[1] && e[E.T] === E.LIFT); return { n: s[0], x: e[E.G][0], y: e[E.G][1] }; });

function size() { dpr = Math.min(2.5, devicePixelRatio || 1); cw = wrap.clientWidth; ch = wrap.clientHeight; cv.width = cw * dpr; cv.height = ch * dpr; fx.width = cw * dpr; fx.height = ch * dpr; }
const cover = () => Math.max(cw / D.w, ch / D.h), minS = () => Math.max(Math.min(cw / D.w, ch / D.h), cover() * .72);
function clamp() { V.s = Math.min(5, Math.max(minS(), V.s)); const f = (v, c, w) => w < c ? (c - w) / 2 : Math.min(0, Math.max(c - w, v)); V.x = f(V.x, cw, D.w * V.s); V.y = f(V.y, ch, D.h * V.s); }
const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };
function flyTo(b, pad = 50, ms = 650, top = 1.7) {
  const s = Math.min(top, Math.max(minS(), Math.min((cw - pad * 2) / Math.max(60, b[2] - b[0]), (ch - pad * 2) / Math.max(60, b[3] - b[1]))));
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
  if (V.s < .45) return;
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
  const sim = S.view === 'sim', ski = S.view === 'ski', homeV = ['home', 'crew', 'live', 'load'].includes(S.view), plan = S.view === 'plan', all = S.layers && !ski && !sim;
  const rw = Math.min(3, 1.1 + V.s * .9), st = S.plan ? E.stages(S.plan) : [], lv = liveOn(S.plan);
  cx.globalAlpha = all ? .85 : homeV ? .6 : .16;
  D.edges.forEach((e, i) => { if (e[E.T] === E.RUN && (homeV || all || e[E.D] <= S.max)) { const shut = lv && runSt(e[E.N]) === 'Closed'; if (shut) cx.globalAlpha *= .45; stroke(i, homeV || all ? rw : 1.3, shut ? '#8a4a3c' : COL[e[E.D]], shut ? [3, 5] : null); if (shut) cx.globalAlpha /= .45; } });
  if (homeV || all) { cx.globalAlpha = .6; CL.forEach(p => { cx.lineWidth = 1.8 / V.s; cx.strokeStyle = '#8a4a3c'; cx.setLineDash([2 / V.s, 5 / V.s]); cx.stroke(p); }); }
  cx.globalAlpha = homeV || all ? .9 : .38;
  for (const i of liftEdges) { if (partial(D.lifts[D.edges[i][E.LI]][0])) continue; const p2 = D.edges[i][E.G]; const q = lv ? liftSt(D.edges[i][E.LI]) : {}; stroke(i, V.s < .4 ? 1.3 : 2, '#3b2430', q.s === 'Closed' ? [4, 6] : null); cx.fillStyle = q.s ? q.c : '#3b2430'; for (const k of [0, p2.length - 2]) { cx.beginPath(); cx.arc(p2[k], p2[k + 1], (V.s < .4 ? 2.6 : 4.2) / V.s, 0, 7); cx.fill(); } }
  cx.globalAlpha = 1;
  let cur = null; const last = st[st.length - 1];
  if (S.plan) {
    if (ski) { cur = stageEdges(st[S.stage]); st.forEach((g, i) => { if (i !== S.stage) for (const e of stageEdges(g)) stroke(e, 2, '#e2461f66'); }); route(cur, true); arrows(cur); }
    else if (plan && !S.shared && last) { st.forEach(g => { if (g !== last) for (const e of stageEdges(g)) { stroke(e, 4.5, '#ffffff99'); stroke(e, 2.4, '#e2461fa0'); } }); const l = stageEdges(last); route(l, true); arrows(l); }
    else for (const e of S.plan.edges) { stroke(e, 7, '#ffffffc0'); stroke(e, 4, sim ? '#e2461f99' : '#e2461f'); }
    if (S.edit && S.edit.tail.length) for (const e of S.edit.tail) stroke(e, 3, '#24313b99', [4, 6]);
    if (plan && !S.shared && S.tab === 'my') for (const o of S.opts) { if (o.type !== 'run' || o.via || S.hover === o) continue; const i = o.path[o.path.length - 1]; stroke(i, 9, '#ffffffd0'); stroke(i, 5, COL[o.d]); }
    if (S.hover) { const es = S.hover.type === 'run' ? S.hover.path.concat(follow(S.hover)) : S.hover.path; for (const i of es) stroke(i, 12, '#fff'); for (const i of es) stroke(i, 7, '#f7a928'); }
  }
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (S.plan && !sim) {
    if (ski) { const e0 = D.edges[cur[0]], e1 = D.edges[cur[cur.length - 1]], g = st[S.stage]; pin(e1[E.G], 1, g.next ? g.next.name : 'Finish', '#24313b'); pin(e0[E.G], 0, g.lift ? 'Load here' : 'Start', '#e2461f'); }
    else { const n = S.plan.edges.length, s = PLACES[D.starts.findIndex(s => s[1] === S.plan.start)]; if (n) { if (S.shared) pin(D.edges[S.plan.edges[n - 1]][E.G], 1, 'Finish', '#e2461f'); } else if (s) pin([s.x, s.y], 0, 'Start here', '#e2461f'); }
  }
  if (cur) { const seen = new Set(); for (const s of st[S.stage].items) if (s.nm && !seen.has(s.nm)) { seen.add(s.nm); const i = s.edges.reduce((a, b) => D.edges[a][E.LEN] > D.edges[b][E.LEN] ? a : b), m = mid(D.edges[i][E.G]); label(s.name, m.x, m.y - 16 / V.s, { bg: COL[s.d] || '#24313b', c: '#fff', s: 13.5, w: 700 }); } }
  if (plan && !S.shared) { let k = 0; for (const o of S.opts) { if (o.type === 'run') { if (o.via || (V.s < .8 && k > 3)) continue; k++; const m = mid(D.edges[o.path[o.path.length - 1]][E.G]); label(o.name, m.x, m.y - 13 / V.s, { bg: COL[o.d], c: '#fff', s: 12.5, w: 700 }); } else if (o.type === 'hut') { const m = hutXY(o); if (m) label(o.name, m[0], m[1] + 14 / V.s, { bg: '#f7a928', c: '#24313b', s: 12.5, w: 750 }); } else { const g = D.edges[o.path[o.path.length - 1]][E.G]; label(short(o.name), g[0], g[1] + 15 / V.s, { bg: '#fffffff5', c: '#24313b', s: 13, w: 750 }); } } }
  if (homeV || V.s < .7) for (const p of PLACES) label(p.n, p.x, p.y + 22 / V.s, { s: 13.5, w: 750, bg: '#24313be6', c: '#fff' });
  if (homeV || all ? V.s > .42 : V.s > 1.7) for (const l of liftLab) label(l.n + (lv && liftSt(l.li).s === 'Open' && liftSt(l.li).wait > 0 ? ` ${liftSt(l.li).wait} min` : lv && liftSt(l.li).s === 'Closed' ? ' closed' : ''), l.x, l.y, { a: l.a, bg: '#fffffff0', c: '#3b2430', s: 12, w: 700 });
  if ((homeV || all) && V.s > 1.05) for (const l of runLab) if (l.d <= (S.plan ? S.max : 4) && l.L * V.s > 40 && l.len * V.s > (V.s > 1.9 ? 90 : 900)) label(l.n, l.x, l.y, { a: l.a, c: COL[l.d], dy: -8, s: 12 });
  wake();
}

/* ---------- moving things: chairs, people, skier, snow ---------- */
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const along = pts => { let c = 0; return { pts, cum: pts.map((q, i) => c += i ? Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0) }; };
const pairs = g => { const p = []; for (let k = 0; k < g.length; k += 2) p.push([g[k], g[k + 1]]); return p; };
const at = (a, L) => { let i = 1; while (i < a.pts.length - 1 && a.cum[i] < L) i++; const p = a.pts[i - 1], q = a.pts[i] || p, u = (L - a.cum[i - 1]) / (a.cum[i] - a.cum[i - 1] || 1); return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, Math.atan2(q[1] - p[1], q[0] - p[0])]; };
const CH = new Map(liftEdges.filter(i => !partial(D.lifts[D.edges[i][E.LI]][0])).map(i => [i, along(pairs(D.edges[i][E.G]))]));
let flakes = [], fraf = 0, ft = 0; const faces = new Map();
const snow = (n, burst) => { if (!still) for (let i = 0; i < n; i++) flakes.push({ x: Math.random() * cw, y: burst ? -Math.random() * ch * .7 : Math.random() * ch, r: 1 + Math.random() * 2.4, v: 18 + Math.random() * (burst ? 120 : 30), w: Math.random() * 6, burst, c: burst ? ['#fff', '#f7a928', '#e2461f', '#1f66c1', '#2f8f46'][i % 5] : '#fff' }); };
const wake = () => { if (!fraf) fraf = requestAnimationFrame(tickFx); };
const sx = x => x * V.s + V.x, sy = y => y * V.s + V.y;
function face(p, x, y, r, ring) {
  let f = p.photo && faces.get(p.photo); if (p.photo && !f) { f = new Image(); f.onload = wake; f.src = p.photo; if (faces.size > 80) faces.clear(); faces.set(p.photo, f); }
  fc.save(); fc.shadowColor = '#0006'; fc.shadowBlur = 6; fc.beginPath(); fc.arc(x, y, r + 3, 0, 7); fc.fillStyle = ring; fc.fill(); fc.restore();
  fc.save(); fc.beginPath(); fc.arc(x, y, r, 0, 7); fc.clip(); fc.fillStyle = '#5c6d79'; fc.fillRect(x - r, y - r, r * 2, r * 2);
  if (f && f.complete && f.naturalWidth) fc.drawImage(f, x - r, y - r, r * 2, r * 2); else { fc.fillStyle = '#fff'; fc.font = `750 ${r}px Overpass,sans-serif`; fc.textAlign = 'center'; fc.textBaseline = 'middle'; fc.fillText((p.name || '?')[0].toUpperCase(), x, y + 1); } fc.restore();
  fc.font = '700 12.500px Overpass,sans-serif'; const w = fc.measureText(p.name).width; fc.fillStyle = '#24313b'; fc.beginPath(); fc.roundRect(x - w / 2 - 6, y + r + 5, w + 12, 18, 6); fc.fill(); fc.fillStyle = '#fff'; fc.textAlign = 'center'; fc.textBaseline = 'middle'; fc.fillText(p.name, x, y + r + 15);
}
function tickFx(now) {
  fraf = 0; const dt = Math.min(.1, (now - ft) / 1000); ft = now; let live = false;
  fc.setTransform(dpr, 0, 0, dpr, 0, 0); fc.clearRect(0, 0, cw, ch);
  const act = S.view === 'ski' && S.plan ? E.stages(S.plan)[S.stage].lift?.edges[0] : null;
  if (!still) for (const [i, a] of CH) {
    if (S.plan && S.view !== 'sim' && i !== act) continue; if (S.view === 'sim' && !S.plan.edges.includes(i)) continue; live = true;
    const L = a.cum[a.cum.length - 1], gon = D.lifts[D.edges[i][E.LI]][1] === 'gondola', gap = gon ? 95 : 60, off = (now / 1000 * (i === act ? 26 : 13)) % gap, k = Math.min(1.5, .6 + V.s * .6);
    for (let l = off; l < L; l += gap) { const [x, y] = at(a, l), X = sx(x), Y = sy(y); if (X < 0 || Y < 0 || X > cw || Y > ch) continue; fc.fillStyle = '#fff'; fc.strokeStyle = '#3b2430'; fc.lineWidth = 1.4; fc.beginPath(); gon ? fc.roundRect(X - 4 * k, Y, 8 * k, 7 * k, 2.5 * k) : fc.roundRect(X - 4 * k, Y + k, 8 * k, 3 * k, k); fc.fill(); fc.stroke(); }
  }
  if (S.view === 'ski' && S.gps && S.track) { fc.lineWidth = 7; fc.strokeStyle = '#2f8f46'; fc.lineCap = fc.lineJoin = 'round'; fc.beginPath(); let on = false; for (const p of S.track) if (p.stage === S.stage && p.cum <= S.cum) { on ? fc.lineTo(sx(p.x), sy(p.y)) : fc.moveTo(sx(p.x), sy(p.y)); on = true; } fc.stroke(); }
  if (S.view === 'sim' && S.sim) { live = stepSim(dt) || live; const m = S.sim, p = E.posAt(m.tl, m.t); fc.lineWidth = 5; fc.strokeStyle = '#2f8f46'; fc.lineCap = fc.lineJoin = 'round'; fc.beginPath(); for (const g of m.tl) { if (g.t0 > m.t || !g.pts.length) continue; const lim = g.t1 <= m.t ? 1e9 : g.cum[g.cum.length - 1] * (m.t - g.t0) / (g.t1 - g.t0); fc.moveTo(sx(g.pts[0][0]), sy(g.pts[0][1])); g.pts.forEach((q, i) => { if (g.cum[i] <= lim) fc.lineTo(sx(q[0]), sy(q[1])); }); if (lim < 1e9) fc.lineTo(sx(p.x), sy(p.y)); } fc.stroke();
    const w = p.seg.kind === 'run' && m.on && !still ? Math.sin(now / 160) * 4 : 0; face({ name: p.seg.kind === 'lift' ? 'Riding up' : p.seg.kind === 'run' ? 'Skiing' : p.seg.kind === 'wait' ? 'In line' : 'Break', photo: birdURL(ctxSim(p.seg)) }, sx(p.x) + w, sy(p.y), 21, '#f7a928'); setBird(ctxSim(p.seg)); }
  for (const p of S.people) if (!p.me && p.pos) face(p, sx(p.pos[0]), sy(p.pos[1]), 16, p.ago < 60 ? '#2f8f46' : '#8b9ba6');
  if (S.gps) { const X = sx(S.gps.x), Y = sy(S.gps.y); if (!still) { live = true; const u = now / 1400 % 1; fc.beginPath(); fc.arc(X, Y, 10 + u * 22, 0, 7); fc.fillStyle = `rgba(31,102,193,${.35 * (1 - u)})`; fc.fill(); } fc.beginPath(); fc.arc(X, Y, 9, 0, 7); fc.fillStyle = '#1f66c1'; fc.fill(); fc.lineWidth = 3; fc.strokeStyle = '#fff'; fc.stroke(); }
  if (S.view === 'plan' && S.plan && !S.shared && S.plan.edges.length) { const g = D.edges[S.plan.edges[S.plan.edges.length - 1]][E.G]; face({ name: 'You are here', photo: birdURL(ctxAt(S.plan)) }, sx(g[g.length - 2]), sy(g[g.length - 1]) + (still ? 0 : Math.sin(now / 420) * 2), 21, '#e2461f'); live = live || !still; }
  if (S.view === 'ski' && S.plan) { const c = ctxSki(); setBird(c); if (S.gps) face({ name: 'You', photo: birdURL(c) }, sx(S.gps.x), sy(S.gps.y), 20, '#1f66c1'); }
  if (flakes.length) { live = true; for (const f of flakes) { f.y += f.v * dt; f.x += Math.sin(now / 900 + f.w) * 12 * dt; if (!f.burst && f.y > ch) { f.y = -4; f.x = Math.random() * cw; } fc.beginPath(); fc.arc(f.x, f.y, f.burst ? f.r * 1.5 : f.r, 0, 7); fc.fillStyle = f.c; fc.globalAlpha = .85; fc.fill(); } fc.globalAlpha = 1; flakes = flakes.filter(f => !f.burst || f.y < ch); }
  if (live && !document.hidden) wake();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { ft = performance.now(); redraw(); wake(); } });
const short = n => n.replace(/ Express| 6 Express/, ''), hutXY = o => { const last = o.path[o.path.length - 1] ?? S.plan.edges[S.plan.edges.length - 1]; if (last === undefined) return null; const g = D.edges[last][E.G]; return [g[g.length - 2], g[g.length - 1]]; };
const stageEdges = g => [...(g.lift ? g.lift.edges : []), ...g.items.flatMap(i => i.edges)];
function follow(o) { // the rest of a run below the point where you join it
  const nm = D.edges[o.path[o.path.length - 1]][E.N], res = [], q = [D.edges[o.path[o.path.length - 1]][E.B]], seen = new Set(q);
  while (q.length) { const n = q.pop(); for (const i of byName.get(nm)) if (D.edges[i][E.A] === n) { res.push(i); const b = D.edges[i][E.B]; if (!seen.has(b)) { seen.add(b); q.push(b); } } }
  return res;
}
function hit(X, Y) {
  if (S.view !== 'plan' || S.shared) return null;
  const x = (X - V.x) / V.s, y = (Y - V.y) / V.s; let best = null, bd = 20 / V.s;
  for (const o of S.opts) { if (o.type === 'hut') { const m = hutXY(o); if (m) { const d = Math.hypot(x - m[0], y - m[1] - 14 / V.s); if (d < bd) { bd = d; best = o; } } continue; } if (o.via) continue; const e = D.edges[o.path[o.path.length - 1]], g = e[E.G]; const lim = o.type === 'lift' ? 1 : 0;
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
$('#lay').onclick = () => { S.layers = !S.layers; $('#lay').classList.toggle('on', S.layers); $('#lay').setAttribute('aria-pressed', S.layers); toast(S.layers ? 'Showing every run' : 'Showing just your plan'); redraw(); };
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
function stopGps() { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; S.gps = null; $('#gps').classList.remove('on'); sess(); if (S.crew?.share) { S.crew.share = false; store.set('crew', S.crew); beat(); } redraw(); }
function startGps() {
  if (watch != null) return; if (!navigator.geolocation) return toast("This browser can't share your location");
  let first = true; $('#gps').classList.add('on');
  watch = navigator.geolocation.watchPosition(p => { const q = project(p.coords.latitude, p.coords.longitude);
    if (!q) { S.gps = null; if (first) { first = false; toast("Location is on. You'll show up once you're on the mountain."); } redraw(); return; }
    S.gps = q; if (first) { first = false; if (S.view !== 'ski') flyTo([q.x - 250, q.y - 250, q.x + 250, q.y + 250]); } track(q); redraw(); },
    e => { if (e.code === 1) { stopGps(); toast('Turn on location access to track your day'); } }, { enableHighAccuracy: true, maximumAge: 4000 });
  sess(); try { navigator.wakeLock?.request('screen').catch(() => {}); } catch {}
}
$('#gps').onclick = () => watch != null ? stopGps() : startGps();

// Follow the plan by GPS. Only ever moves forward, and moves on when you reach the next lift.
function buildTrack() { S.track = []; let c = 0, prev = null; for (const g of E.timeline(S.plan)) for (const q of g.pts) { const n = prev ? Math.max(1, Math.ceil(Math.hypot(q[0] - prev[0], q[1] - prev[1]) / 8)) : 1; for (let k = 1; k <= n; k++) { const x = prev ? prev[0] + (q[0] - prev[0]) * k / n : q[0], y = prev ? prev[1] + (q[1] - prev[1]) * k / n : q[1]; if (prev) c += Math.hypot(q[0] - prev[0], q[1] - prev[1]) / n; S.track.push({ x, y, cum: c, stage: g.stage }); } prev = q; } }
const span = i => { const t = S.track.filter(p => p.stage === i); return t.length ? [t[0].cum, t[t.length - 1].cum] : [0, 0]; };
function track(q) {
  if (S.view !== 'ski' || !S.track) return; let best = null, bs = 1e9;
  for (const p of S.track) { if (p.cum < S.cum || p.stage > S.stage + 1) continue; const d = Math.hypot(p.x - q.x, p.y - q.y); if (d > 28) continue; const k = d + (p.cum - S.cum) * .012; if (k < bs) { bs = k; best = p; } }
  if (!best) return showProg(); S.cum = best.cum; const [, end] = span(S.stage), n = E.stages(S.plan).length;
  if (S.stage < n - 1 && (best.stage > S.stage || end - S.cum < 14)) { S.stage++; S.cum = Math.max(S.cum, span(S.stage)[0]); const g = E.stages(S.plan)[S.stage]; rideFx(g.lift); viewSki(); } else { sess(); showProg(); }
}
function showProg() { const el = $('#prog'); if (!el || !S.track) return; const [a, b] = span(S.stage), u = b > a ? Math.min(1, Math.max(0, (S.cum - a) / (b - a))) : 0, g = E.stages(S.plan)[S.stage], len = stageEdges(g).reduce((m, i) => m + D.edges[i][E.LEN], 0); el.replaceChildren(S.gps ? h('div', { class: 'pg' }, h('i', { style: `width:${u * 100}%` })) : '', h('span', {}, S.gps ? `${dist(len * (1 - u))} to ${g.next ? g.next.name : 'the finish'}` : watch != null ? 'Looking for you on the mountain…' : '')); }

// The whole ski day is saved after every change, so a reload lands right back here
function sess() { if (S.view === 'ski' && !S.demo) store.set('sess', { on: true, plan: S.plan, shared: S.shared, stage: S.stage, cum: S.cum, gps: watch != null, t: Date.now() }); }
const endSess = () => store.set('sess', null);

/* ---------- panel ---------- */
function shell(back, body, foot) {
  S.ctx = S.view === 'ski' ? ctxSki() : S.view === 'plan' ? ctxAt(S.plan) : S.view === 'sim' ? ctxSim(E.posAt(S.sim.tl, S.sim.t).seg) : { k: 'perch' }; S.bk = JSON.stringify(S.ctx);
  S.hover = null;
  panel.replaceChildren(h('header', { class: 'top' }, logo(S.ctx), h('b', {}, 'Whiskeyjack'), back), h('div', { class: 'scroll' }, body), foot ? h('div', { class: 'foot' }, foot) : '');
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
const bird = (c, x) => svg(`<g class="bird">${birdArt(x)}</g>`, c || 'mascot', '4 2 56 58');
const more5 = (items, n = 5) => { const ul = h('ul', { class: 'list' }, items.slice(0, n)); if (items.length <= n) return ul; const b = h('button', { class: 'lnk', onclick: () => { ul.append(...items.slice(n)); b.remove(); } }, `Show ${items.length - n} more`); return [ul, b]; };
function liveBtn() { const L = S.live, seen = D.lifts.map((l, i) => i).filter(i => !partial(D.lifts[i][0]) && L?.li[i]), up = seen.filter(i => L.li[i].s === 'Open').length; return h('button', { class: 'opt livebtn', id: 'livebtn', onclick: viewLive }, h('i', { class: 'dot', style: `--c:${!L ? '#8b9ba6' : up ? CK.Open : CK.Scheduled}` }), h('span', { class: 'n' }, 'Lifts and runs right now', h('small', {}, !L ? 'Checking the mountain…' : up ? `${up} of ${seen.length} lifts open` : 'No lifts running at the moment'))); }
function viewLive() {
  Object.assign(S, { view: 'live', plan: null, opts: [], edit: null, sim: null }); const L = S.live, y = panel.querySelector('.scroll')?.scrollTop || 0, keep = panel.querySelector('.board');
  const row = i => { const q = liftSt(i); return h('li', { class: 'lv' }, liftIcon(i), h('span', { class: 'n' }, D.lifts[i][0], q.open ? h('small', {}, `${E.clock(mins(q.open))} to ${E.clock(mins(q.close))}`) : null), badge(q)); };
  const list = m => h('ul', { class: 'list' }, D.lifts.map((l, i) => i).filter(i => !partial(D.lifts[i][0]) && E.mtn(i) === m).sort((a, b) => (L.li[a] ? 0 : 1) - (L.li[b] ? 0 : 1)).map(row));
  const open = L ? L.all.filter(x => x[1]) : [], inp = h('input', { placeholder: 'Find a run', 'aria-label': 'Find a run', oninput: () => paint() }), box = h('ul', { class: 'list' });
  const paint = () => { const f = inp.value.trim().toLowerCase(); box.replaceChildren(...L.all.filter(x => !f || x[0].toLowerCase().includes(f)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, f ? 40 : 12).map(x => h('li', { class: 'lv' }, h('span', { class: 'n' }, x[0]), x[2] && x[1] ? h('span', { class: 'bdg', style: `--c:${CK.Scheduled}` }, 'Groomed') : null, h('span', { class: 'bdg', style: `--c:${x[1] ? CK.Open : CK.Closed}` }, x[1] ? 'Open' : 'Closed')))); }; if (L) paint();
  shell(h('button', { onclick: viewHome }, 'Home'), [h('div', { class: 'board' }), h('h1', {}, 'On the mountain now'), !L ? h('p', {}, 'Live info isn’t loading at the moment. It’ll show up here as soon as it’s back.') : [h('p', { class: 'mut' }, `Updated ${Math.max(0, Math.round((Date.now() - L.at) / 6e4)) || 'less than 1'} min ago from the `, h('a', { href: 'https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx', target: '_blank', rel: 'noopener' }, 'resort’s status page'), '. Wait times show once a lift is running.'), h('h2', {}, 'Whistler'), list('W'), h('h2', {}, 'Blackcomb'), list('B'), h('h2', {}, `Runs: ${open.length} of ${L.all.length} open, ${open.filter(x => x[2]).length} groomed`), inp, h('div', { style: 'height:8px' }), box]]);
  if (keep) panel.querySelector('.scroll').scrollTop = y; else home();
}
/* ---------- install to the home screen ---------- */
let askInstall = null; const UA = navigator.userAgent, isIOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1), isAndroid = /Android/.test(UA);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); askInstall = e; paintInstall(); });
addEventListener('appinstalled', () => { askInstall = null; store.set('noinstall', Date.now() + 3e10); paintInstall(); toast('Whiskeyjack is on your home screen!'); });
const paintInstall = () => { const x = $('#install'); if (x) x.replaceWith(installCard()); };
function installCard() {
  const box = h('div', { id: 'install' }); if (installed() || Date.now() < store.get('noinstall', 0) || !(askInstall || isIOS || isAndroid)) { box.hidden = true; return box; }
  box.append(h('img', { src: 'icon-192.png', alt: '' }), h('div', { class: 'n' }, h('b', {}, 'Get the app'), h('small', {}, 'Full screen, and it works without signal')), h('button', { class: 'btn pri', onclick: doInstall }, 'Install'), h('button', { class: 'x', 'aria-label': 'Not now', onclick: () => { store.set('noinstall', Date.now() + 7 * 864e5); paintInstall(); } }, '×'));
  return box;
}
async function doInstall() {
  if (askInstall) { const a = askInstall; askInstall = null; a.prompt(); const c = await a.userChoice.catch(() => ({})); if (c.outcome !== 'accepted') store.set('noinstall', Date.now() + 7 * 864e5); return paintInstall(); }
  const share = svg('<path d="M10 13V2M6 5.500L10 1.500l4 4M6 8.500H4v9.500h12V8.500h-2" fill="none" stroke="#1f66c1" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"/>', 'sym');
  const step = (...k) => h('li', {}, h('span', {}, ...k)), steps = isIOS ? [step('Tap the Share button ', share, ' in your browser. It may be inside the ', h('b', {}, '…'), ' menu.'), step('Scroll down and tap ', h('b', {}, 'Add to Home Screen'), '.'), step('Tap ', h('b', {}, 'Add'), '.')] : [step('Open your browser’s menu, usually ', h('b', {}, '⋮'), '.'), step('Tap ', h('b', {}, 'Install app'), ' or ', h('b', {}, 'Add to Home screen'), '.')];
  dlg.replaceChildren(h('h1', {}, 'Add it to your home screen'), h('ol', { class: 'how' }, steps), isIOS && store.get('plans', []).length ? h('p', { class: 'mut' }, 'The app starts fresh on iPhone. Get a code for any plan you want to keep, then type it in there.') : '', h('div', { class: 'acts' }, h('button', { class: 'btn pri', onclick: () => dlg.close() }, 'Got it'))); dlg.showModal();
}
function viewHome() {
  Object.assign(S, { view: 'home', plan: null, opts: [], shared: false, edit: null, hist: [], sim: null }); if (location.hash) history.replaceState(null, '', location.pathname);
  if (!flakes.length) snow(45);
  const mine = store.get('plans', []).filter(p => p && Array.isArray(p.edges) && p.edges.every(i => D.edges[i]));
  const inp = h('input', { placeholder: 'Enter a code', 'aria-label': 'Plan or crew code', maxlength: 10, autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' });
  shell(null, [
    h('div', { class: 'hello' }, bird(), h('div', { class: 'say' }, h('h1', {}, mine.length ? 'Welcome back! Where to today?' : "Hey! Let's plan a great ski day."))),
    installCard(),
    h('form', { class: 'code', onsubmit: e => { e.preventDefault(); openCode(inp.value); } }, inp, h('button', { class: 'btn pri' }, 'Open')),
    mine.length ? [h('h2', {}, 'Your plans'), more5(mine.map(p => h('li', { class: 'mine' }, h('button', { class: 'opt', onclick: () => open(p) }, h('span', { class: 'n' }, p.title || 'Untitled day', h('small', {}, line(p))), p.code ? h('span', { class: 'tag' }, nice(p.code)) : null), h('button', { class: 'del', 'aria-label': 'Delete ' + (p.title || 'untitled day'), onclick: () => delPlan(p) }, svg('<path d="M3 5.500h14M8 5V3h4v2M5 5.500l1 12h8l1-12M8.500 8.500v6M11.500 8.500v6" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"/>', 'sym')))), 4)] : null,
    liveBtn(),
    h('h2', {}, 'Start a new day at'),
    h('div', { class: 'grid2' }, D.starts.map(s => h('button', { class: 'opt', onclick: () => open(blank(s[1])) }, h('span', { class: 'n' }, s[0])))),
    h('h2', {}, 'Or borrow one of ours'),
    h('ul', { class: 'list' }, PRE.map(p => h('li', {}, h('button', { class: 'opt', onclick: () => open(preset(p)) }, sym(p[2]), h('span', { class: 'n' }, p[0], h('small', {}, p[1])))))),
    h('div', { class: 'grid2', style: 'margin-top:20px' }, h('button', { class: 'btn', onclick: crewHome }, S.crew ? 'Your crew' : 'Ski with friends'), h('button', { class: 'btn', onclick: tour }, 'Show me how')),
  ]); home();
}
const delPlan = p => ask(`Delete ${p.title || 'this plan'}?`, p.key ? `This also deletes code ${nice(p.code)}, so friends won't be able to open it any more.` : 'It will be removed from this device.', 'Delete plan', async () => {
  clearTimeout(pt); if (p.key) try { await api('/plans/' + p.code, 'DELETE', { key: p.key }); } catch (e) { if (e.status !== 404) return toast(e.message); }
  store.set('plans', store.get('plans', []).filter(q => q.id !== p.id)); if (p.code) { const c = store.get('codes', {}); delete c[p.code]; store.set('codes', c); } viewHome(); toast('Plan deleted');
});
const line = p => { const s = E.stats(p); return `${s.lifts} lift${s.lifts === 1 ? '' : 's'}, ${Math.round(s.drop).toLocaleString()} m of skiing down${p.date ? ', ' + day(p.date) : ''}`; };
const day = d => new Date(d + 'T12:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
function open(p, shared) { S.plan = p; S.shared = !!shared; S.view = 'plan'; S.stage = 0; S.edit = null; S.hist = []; flakes = flakes.filter(f => f.burst); if (shared) viewShared(); else { save(); viewPlan(); } if (p.code) history.replaceState(null, '', '#/c/' + p.code); p.edges.length ? flyTo(bounds(p.edges)) : near(); }
function near() { const e = S.opts.filter(o => o.type === 'lift').flatMap(o => o.path.slice(-1)); if (e.length) flyTo(bounds(e.concat(S.opts.filter(o => o.type === 'run').flatMap(o => o.path.slice(-1)))), 60); }

const snap = () => { S.hist.push(JSON.stringify([S.plan.edges, S.plan.breaks])); if (S.hist.length > 60) S.hist.shift(); };
function choose(o) {
  if (o.type === 'hut') { snap(); const p = S.plan; p.edges.push(...o.path); const lunch = E.stats(p).end; p.breaks.push({ at: p.edges.length, min: o.min || 30, name: (lunch > 675 && lunch < 840 ? 'Lunch at ' : 'Break at ') + o.name }); save(); viewPlan(); if (o.path.length) flyTo(bounds(o.path)); return toast(`Break added at ${o.name}`); }
  snap(); const n = S.plan.edges.length, ed = S.edit, tgt = o.path[o.path.length - 1];
  if (ed && ed.tail.length && o.type === 'lift' && !o.home && tgt === ed.tail[0]) { S.plan.edges.push(...o.path.slice(0, -1)); return rejoin(); }
  S.plan.edges.push(...(o.home ? o.path.slice(0, -1) : o.path)); save(); viewPlan();
  if (o.home) { flyTo(bounds(S.plan.edges)); return toast('Nice! Your day ends at ' + o.home); }
  const e = S.opts.flatMap(x => x.type === 'run' && !x.via && x.dist < 900 ? x.path.slice(-1) : []), st = E.stages(S.plan), last = o.type === 'lift' ? stageEdges(st[st.length - 1]) : S.plan.edges.slice(n);
  flyTo(bounds(e.length ? e.concat(o.type === 'lift' ? [] : last) : last), 60);
}
function rejoin() { const ed = S.edit, at0 = S.plan.edges.length; S.plan.edges.push(...ed.tail); S.plan.breaks.push(...ed.brk.map(b => ({ ...b, at: b.at + at0 }))); S.edit = null; S.hist = [ed.orig]; save(); viewPlan(); flyTo(bounds(S.plan.edges)); toast('Lap updated. The rest of your day is unchanged.'); }
function undo() {
  const p = S.plan;
  if (S.hist.length) [p.edges, p.breaks] = JSON.parse(S.hist.pop());
  else if (!S.edit) { const k = p.breaks.findIndex(b => b.at === p.edges.length); if (k >= 0) p.breaks.splice(k, 1); else { const st = E.steps(p).filter(s => s.kind !== 'break'); if (st.length) p.edges.length = st[st.length - 1].from; p.breaks = p.breaks.filter(b => b.at <= p.edges.length); } }
  save(); viewPlan(); p.edges.length ? flyTo(bounds(p.edges.slice(-12))) : near();
}
// Editing one lap of an existing plan
function lap(i, act) {
  const p = S.plan, st = E.stages(p), g = st[i], a = g.lift ? g.lift.to : 0, b = st[i + 1] ? st[i + 1].lift.from : p.edges.length, tgt = p.edges[b], done = m => { save(); viewPlan(); flyTo(bounds(p.edges)); toast(m); };
  const before = JSON.stringify([p.edges, p.breaks]); S.hist.push(before);
  if (act === 'change') { S.edit = { orig: before, tail: p.edges.slice(b), brk: p.breaks.filter(k => k.at >= b && b < p.edges.length).map(k => ({ ...k, at: k.at - b })), to: st[i + 1]?.lift.name }; p.breaks = p.breaks.filter(k => k.at <= a); p.edges.length = a; S.hist = []; viewPlan(); panel.querySelector('.scroll').scrollTop = 0; return near(); }
  if (act === 'easy') { const m = E.connect(p.start, p.edges.slice(0, a), tgt, S.max, true), w = m && E.info(p.edges.slice(a, b)), v = m && E.info(m); E.splice(p, a, b, m || p.edges.slice(a, b)); return done(m && (v.hard < w.hard || v.by[1] > w.by[1]) ? `Easier way found: ${v.names.join(', ')}` : 'This lap is already the easiest way'); }
  if (act === 'again') { const li = p.edges[g.lift.from], m = E.connect(p.start, p.edges.slice(0, a), li, S.max, S.easy); if (!m) { S.hist.pop(); return toast("You can't ski straight back to that lift"); } E.splice(p, a, a, [...m, li]); return done(`Another lap on ${g.lift.name}`); }
  if (act === 'end') { p.edges.length = b; p.breaks = p.breaks.filter(k => k.at <= b); return done('Your day now ends here'); }
  if (act === 'remove') {
    if (tgt === undefined) { const c = g.lift ? g.lift.from : 0; p.edges.length = c; p.breaks = p.breaks.filter(k => k.at <= c); return done('Lap removed'); }
    const f = g.lift ? g.lift.from : 0, near2 = E.connect(p.start, p.edges.slice(0, f), tgt, S.max, S.easy);
    if (near2 && E.info(near2).len < 500) { E.splice(p, f, b, near2); return done('Lap removed'); }
    const c = i && st[i - 1].lift ? st[i - 1].lift.to : 0, m = E.connect(p.start, p.edges.slice(0, c), tgt, S.max, S.easy);
    if (!m) { S.hist.pop(); return toast(`You need this lap to get to ${st[i + 1].lift.name}`); } E.splice(p, c, b, m); return done('Lap removed');
  }
}
const mix = by => { const t = by[1] + by[2] + by[3] + by[4]; return t ? h('span', { class: 'mix', role: 'img', 'aria-label': [1, 2, 3, 4].filter(d => by[d] / t > .02).map(d => `${Math.round(by[d] / t * 100)}% ${LV[d].toLowerCase()}`).join(', ') }, [1, 2, 3, 4].map(d => by[d] ? h('i', { style: `flex:${by[d]};background:${COL[d]}` }) : null)) : null; };
const CUP = '<path d="M4 6h10v5a4 4 0 01-4 4H8a4 4 0 01-4-4zM14 7h2a2 2 0 010 4h-2M7 1v3M11 1v3" fill="none" stroke="#a86400" stroke-width="1.800"/>';
const shutRuns = path => liveOn(S.plan) ? [...new Set(path.map(i => D.edges[i]).filter(e => e[E.T] === E.RUN && e[E.N] && e[E.LEN] > 40 && runSt(e[E.N]) === 'Closed').map(e => D.names[e[E.N]]))] : [];
const shutOn = path => { const x = shutRuns(path); return x.length ? h('span', { class: 'bdg', style: `--c:${CK.Closed}` }, x.slice(0, 2).join(' and ') + ' closed') : null; };
const wayBtn = o => { const f = E.info(o.path), el = optBtn(o), b = el.firstChild; const far = f.len > 260; b.replaceChildren(far ? sym(f.hard || 1) : liftIcon(o.li), h('span', { class: 'n' }, o.home ? 'Ski out to ' + o.home : o.name, h('small', {}, far ? f.names.slice(0, 3).join(', ') + (f.names.length > 3 ? ' and more' : '') : 'Right here'), o.home || !liveOn(S.plan) ? null : badge(liftSt(o.li)), shutOn(o.path), far ? mix(f.by) : null), h('span', { class: 'far' }, far ? h('span', {}, dist(f.len), h('br'), Math.max(1, Math.round(f.min)) + ' min') : `${D.lifts[o.li][2]} min ride`)); return el; };
const optBtn = o => { const b = h('button', { class: 'opt', onclick: () => choose(o), onpointerenter: e => { if (e.pointerType === 'mouse') { S.hover = o; redraw(); } }, onpointerleave: () => { S.hover = null; redraw(); }, onfocus: e => { if (e.target.matches(':focus-visible')) { S.hover = o; redraw(); } }, onblur: () => { S.hover = null; redraw(); } }, o.type === 'lift' ? liftIcon(o.li) : o.type === 'hut' ? svg(CUP, 'sym') : sym(o.d), h('span', { class: 'n' }, o.home ? 'Ski out to ' + o.home : o.name, o.via ? h('em', {}, ' via ' + o.via) : null, o.type === 'hut' ? h('small', {}, o.on ? 'On ' + o.on : 'Right by the lift') : null, o.type === 'run' && liveOn(S.plan) ? runBadge(o.ni) : null, o.type === 'lift' && !o.home ? h('small', {}, `${D.lifts[o.li][2]} min ride`) : null, o.type === 'lift' && !o.home && liveOn(S.plan) ? badge(liftSt(o.li)) : null), h('span', { class: 'far' }, o.dist < 25 ? 'here' : dist(o.dist))); o.el = b; return h('li', {}, b); };
function legs(p, edit) {
  const li = [], st = E.stages(p);
  st.forEach((g, n) => {
    if (g.lift) li.push(h('li', { class: 'lift' }, h('span', { class: 'tm' }, E.clock(g.t0)), liftIcon(g.lift.li), h('span', { class: 'nm' }, g.lift.name, h('small', {}, `${g.lift.min} min ride, ${g.wait < 1 ? 'no line' : Math.round(g.wait) + ' min in line'}`), liveOn(p) && !['Open', ''].includes(liftSt(g.lift.li).s) ? badge(liftSt(g.lift.li)) : null),
      edit ? h('button', { class: 'edit', 'aria-expanded': 'false', 'aria-label': 'Edit the lap on ' + g.lift.name, onclick: e => { const x = e.target.closest('li').nextElementSibling; panel.querySelectorAll('.chips').forEach(c => { if (c !== x) { c.hidden = true; c.previousElementSibling.querySelector('.edit').setAttribute('aria-expanded', 'false'); } }); x.hidden = !x.hidden; e.target.setAttribute('aria-expanded', String(!x.hidden)); } }, 'Edit') : null));
    if (g.lift && edit) li.push(h('li', { class: 'chips', hidden: '' }, [['Change runs', 'change'], st[n + 1] && ['Easiest way', 'easy'], ['Lap it again', 'again'], st[n + 1] && ['End day here', 'end'], ['Remove', 'remove']].filter(Boolean).map(([t, a]) => h('button', { onclick: () => lap(n, a) }, t))));
    for (const i of g.items) li.push(i.kind === 'break' ? h('li', {}, h('span', { class: 'tm' }, E.clock(i.t0)), svg('<path d="M4 6h10v5a4 4 0 01-4 4H8a4 4 0 01-4-4zM14 7h2a2 2 0 010 4h-2M7 1v3M11 1v3" fill="none" stroke="#5c6d79" stroke-width="1.800"/>', 'sym'), h('span', { class: 'nm' }, i.brk.name, h('small', {}, i.brk.min + ' min')), edit ? h('button', { class: 'edit', onclick: () => { snap(); p.breaks.splice(p.breaks.indexOf(i.brk), 1); save(); viewPlan(); } }, 'Remove') : null) : h('li', {}, h('span', { class: 'tm' }), sym(i.nm ? i.d : 0), h('span', { class: 'nm' }, i.name || 'Short connector', h('small', {}, dist(i.len)), i.nm && liveOn(p) ? runBadge(i.nm) : null)));
  });
  return h('ul', { class: 'legs' }, li);
}
// Season hours 2026/27: most lifts close 3:30 pm to Jan 15, then 4 pm
function late(p) {
  const early = !p.date || p.date <= '2027-01-15', st = E.stages(p), on = liveOn(p), shut = [...new Set([...(on ? st.filter(g => g.lift && ['Closed', 'On hold'].includes(liftSt(g.lift.li).s)).map(g => g.lift.name) : []), ...shutRuns(p.edges)])];
  const cl = g => (on && mins(S.live.li[g.lift.li]?.close)) || (early ? 930 : 960), g = st.find(g => g.lift && g.t0 > cl(g));
  return [shut.length ? h('div', { class: 'warn' }, h('b', {}, 'Closed right now: '), shut.slice(0, 5).join(', ') + (shut.length > 5 ? ` and ${shut.length - 5} more` : '') + '. Tap Edit on that lap to go another way.') : null,
    g ? h('div', { class: 'warn' }, `You'd reach ${g.lift.name} around ${E.clock(g.t0)}, but it closes at ${E.clock(cl(g))}. Shorten the day or start sooner.`) : null];
}
function viewPlan() {
  const p = S.plan; S.view = 'plan';
  conditions(p); const o = E.options(p, S.max), x = E.explore(p, S.max, S.easy), far = x.lifts, n = p.edges.length, last = E.steps(p).filter(s => s.kind !== 'break').pop(), ed = S.edit;
  const isDl = l => l.name.startsWith('Download'), same = l => last && last.kind === 'lift' && l.li === last.li, pref = l => /\(to /.test(l.name) ? 1 : 0;
  const bad = l => liveOn(p) && ['Closed', 'On hold'].includes(liftSt(l.li).s) ? 1 : 0, minor = r => /Access|Connector|Exit|Terrain Park|Carpet|Kids/.test(r.name) || lenOf(r.ni) < 280 ? 1 : 0, shutR = r => liveOn(p) && runSt(r.ni) === 'Closed' ? 1 : 0;
  const down = o.lifts.filter(l => isDl(l) && !(same(l) && isDl(last))), lifts = far.filter(l => !isDl(l) && !(same(l) && l.path.length < 4) && !(partial(l.name) && l.dist > 700)).sort((a, b) => bad(a) - bad(b) || a.dist - b.dist || pref(a) - pref(b));
  const direct = new Set(o.runs.map(r => r.ni)), rank = a => a.map(r => [r, minor(r) * 3 + shutR(r) * 4]).sort((a, b) => a[1] - b[1] || a[0].dist - b[0].dist), A = rank(o.runs), B = rank(x.via.filter(r => !direct.has(r.ni) && !minor(r) && lenOf(r.ni) > 340));
  const good = l => l.filter(r => !r[1]), rest = l => l.filter(r => r[1]), g1 = good(A), g2 = good(B), runs = [...g1.slice(0, 4), ...g2.slice(0, 4), ...g1.slice(4), ...g2.slice(4), ...rest(A), ...rest(B)].map(r => r[0]);
  const huts = n ? x.huts.filter(q => q.dist < 5200 && !p.breaks.some(b => b.at === n)).sort((a, b) => a.dist - b.dist).slice(0, 3) : [];
  const homes = n && !ed ? D.starts.slice(0, 3).map(s => { const f = far.find(l => D.edges[l.path[l.path.length - 1]][E.A] === s[1]); return f && f.path.length > 1 && { ...f, home: s[0] }; }).filter(Boolean) : [];
  const auto = S.tab === 'auto'; S.opts = auto ? [] : n ? [...runs.slice(0, 9), ...lifts.slice(0, 5), ...huts] : lifts.slice(0, 8);
  const field = (l, el) => h('label', {}, l, el), set = (k, f = x => x) => e => { p[k] = f(e.target.value); if (k === 'by') store.set('by', p.by); save(); if (k === 'date' || k === 'time' || k === 'pace' || k === 'wait') S.sim = null; if (k !== 'title' && k !== 'by' && k !== 'note') refresh(); };
  const itin = h('div'); const refresh = () => { const s = E.stats(p); itin.replaceChildren(...[h('p', { class: 'sum' }, h('b', {}, `${s.lifts} lift${s.lifts === 1 ? '' : 's'}`), `, ${Math.round(s.drop).toLocaleString()} m down, ${s.km.toFixed(1)} km. Done around `, h('b', {}, E.clock(s.end)), '.'), ...late(p), h('div', { class: 'acts', style: 'margin:4px 0 12px' }, h('button', { class: 'btn', onclick: startSim }, 'Simulate the day'), h('button', { class: 'btn', onclick: () => { const c = JSON.parse(JSON.stringify(p)); delete c.code; delete c.key; c.id = Date.now().toString(36); c.title = (c.title || 'My day') + ' copy'; open(c); toast('Made a copy to play with'); } }, 'Duplicate')), legs(p, !ed)].filter(Boolean)); };
  if (n) refresh();
  const brk = p.breaks.find(b => b.at === n);
  const title = !n ? 'Pick your first lift' : !last || last.kind === 'lift' ? `Top of ${last.name.replace(/^Download: /, '')}`.replace(/^Top of PEAK 2 PEAK to (.*)/, 'PEAK 2 PEAK, $1 side') : `On ${D.names[E.followOf(p)] || last.name || 'the way'}`;
  const dl = last && last.kind === 'lift' && last.name.startsWith('Download');
  shell(h('button', { onclick: viewHome }, 'My plans'), [
    ed ? h('div', { class: 'warn' }, h('b', {}, ed.to ? `Changing the way to ${ed.to}` : 'Changing the end of your day'), h('div', { class: 'acts', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: () => { [p.edges, p.breaks] = JSON.parse(ed.orig); S.edit = null; S.hist = []; viewPlan(); flyTo(bounds(p.edges)); } }, 'Cancel'), h('button', { class: 'btn', onclick: () => { if (!ed.tail.length) { S.edit = null; save(); return viewPlan(); } const m = E.connect(p.start, p.edges, ed.tail[0], S.max, S.easy); if (!m) return toast(`No way to ${ed.to} from here`); p.edges.push(...m); rejoin(); } }, ed.to ? 'Finish it for me' : 'Done'))) : null,
    h('div', { class: 'seg', role: 'group', 'aria-label': 'How to plan' }, [['my', 'My Plan'], ['auto', 'Autoplan']].map(([k, t]) => h('button', { 'aria-pressed': String(S.tab === k), onclick: () => { S.tab = k; viewPlan(); } }, t))),
    auto ? autoForm(n, ed) : [
      h('h1', {}, brk ? brk.name : dl ? 'Bottom of ' + last.name.slice(10) : !n ? 'Which lift first?' : title), n ? null : h('p', { class: 'mut' }, 'Tap one here or on the map.'),
      n ? levels(viewPlan) : null,
      n && runs.length ? [h('h2', {}, 'Runs from here'), more5(runs.map(optBtn), 8)] : null,
      n && lifts.length ? [h('h2', {}, 'Or choose your next lift'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: S.easy ? '' : null, onchange: e => { S.easy = e.target.checked; store.set('easy', S.easy); viewPlan(); } }), 'Find the easiest way down'), more5(lifts.map(wayBtn), 4)] : more5(lifts.map(optBtn), 6),
      huts.length ? [h('h2', {}, 'Stop for a break'), h('ul', { class: 'list' }, huts.map(optBtn))] : null,
      n && !lifts.length && !runs.length && !dl ? h('div', { class: 'warn' }, `There's no ${LV[S.max].toLowerCase()} way down from here. Pick a harder level above, or undo.`) : null,
      down.length ? h('details', {}, h('summary', {}, 'Ride a gondola down'), h('ul', { class: 'list' }, down.map(optBtn))) : null,
      homes.length ? h('details', {}, h('summary', {}, 'End the day'), h('ul', { class: 'list' }, homes.map(wayBtn))) : null,
      n && !brk ? h('details', {}, h('summary', {}, 'Take a break right here'), breakForm()) : null],
    n ? h('section', { class: 'day' }, h('h2', {}, ed ? 'So far' : 'Your day'), itin) : null,
    h('details', {}, h('summary', {}, 'Day settings'),
      field('Plan name', h('input', { value: p.title, maxlength: 60, placeholder: 'Boxing Day with the crew', oninput: set('title') })),
      h('div', { class: 'row' }, field('Date', h('input', { type: 'date', value: p.date, onchange: set('date') })), field('First lift', h('input', { type: 'time', value: p.time, onchange: set('time', x => x || '09:00') }))),
      h('div', { class: 'row' }, field('Pace', h('select', { onchange: set('pace') }, [['easy', 'Taking it easy'], ['normal', 'Steady'], ['fast', 'Fast laps']].map(([v, t]) => h('option', { value: v, selected: p.pace === v ? '' : null }, t)))), field('Wait per lift (min)', h('input', { type: 'number', min: 0, max: 60, value: p.wait, onchange: set('wait', x => Math.min(60, Math.max(0, +x || 0))) }))),
      n ? h('button', { class: 'btn', onclick: () => delPlan(p) }, 'Delete plan') : null),
  ], [n || S.hist.length ? h('button', { class: 'btn', onclick: undo }, 'Undo') : null, n && !ed ? h('button', { class: 'btn', id: 'skiit', onclick: startSki }, 'Ski it') : null, h('button', { class: 'btn pri', id: 'share', disabled: n && !ed ? null : '', onclick: publish }, p.code ? 'Code: ' + nice(p.code) : 'Get a code')]);
}
const lens = {}; D.edges.forEach(e => { if (e[E.T] === E.RUN) lens[e[E.N]] = (lens[e[E.N]] || 0) + e[E.LEN]; }); const lenOf = i => lens[i] || 0;
function autoForm(n, ed) {
  const a = S.auto, p = S.plan, put = (k, v) => { a[k] = v; store.set('auto', a); };
  const go = () => {
    const before = JSON.stringify([p.edges, p.breaks]), base = S.autoBase && S.autoBase.id === p.id && S.autoBase.out === before ? S.autoBase.from : before; [p.edges, p.breaks] = JSON.parse(base); conditions(p);
    const end = E.toMin(a.end), q = E.autoplan(p, { max: S.max, easy: S.easy, end, area: a.area, lunch: a.lunch, open: canRide(p) });
    if (!q.added) { [p.edges, p.breaks] = JSON.parse(before); return toast(E.stats(p).end > end - 25 ? 'There’s not enough time left. Pick a later finish.' : 'No lifts are open for that. Try another mountain, level or start time.', 4200); }
    S.hist.push(before); S.autoBase = { id: p.id, from: base, out: JSON.stringify([p.edges, p.breaks]) }; save(); viewPlan(); flyTo(bounds(p.edges)); snow(60, true); wake(); toast(q.home ? `${q.added} lifts, finishing at ${q.home}${q.shut ? '. The run out is closed, so check signs' : ''}` : `${q.added} lifts added`, 4000);
  };
  const again = S.autoBase && S.autoBase.id === p.id && S.autoBase.out === JSON.stringify([p.edges, p.breaks]);
  return [h('h1', {}, again ? 'Here’s your day!' : n ? 'I’ll plan the rest' : 'I’ll plan it for you'), h('p', { class: 'mut' }, liveOn(p) ? 'Uses what’s open and how long the lines are right now.' : 'Uses the usual lift hours for that day.'), levels(viewPlan),
    h('h2', {}, 'Where'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Where' }, [['W', 'Whistler'], ['B', 'Blackcomb'], ['both', 'Both']].map(([k, t]) => h('button', { 'aria-pressed': String(a.area === k), onclick: () => { put('area', k); viewPlan(); } }, t))),
    h('div', { class: 'row' }, h('label', {}, 'Start', h('input', { type: 'time', value: p.time, onchange: e => { p.time = e.target.value || '09:00'; save(); viewPlan(); } })), h('label', {}, 'Finish by', h('input', { type: 'time', value: a.end, onchange: e => put('end', e.target.value || '15:00') }))),
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: a.lunch ? '' : null, onchange: e => put('lunch', e.target.checked) }), 'Stop for lunch'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: S.easy ? '' : null, onchange: e => { S.easy = e.target.checked; store.set('easy', S.easy); } }), 'Stick to the easiest ways down'),
    h('button', { class: 'btn pri wide', disabled: ed ? '' : null, onclick: go }, again ? 'Try a different day' : n ? 'Plan the rest of my day' : 'Plan my day')];
}
function breakForm() {
  const nm = h('input', { value: 'Break', maxlength: 60 }), mn = h('input', { type: 'number', min: 5, max: 240, value: 45 });
  return [h('div', { class: 'row' }, h('label', { style: 'flex:2' }, 'What', nm), h('label', {}, 'Minutes', mn)), h('button', { class: 'btn', onclick: () => { snap(); S.plan.breaks.push({ at: S.plan.edges.length, min: Math.min(240, Math.max(5, +mn.value || 45)), name: nm.value.trim() || 'Break' }); save(); viewPlan(); } }, 'Add break')];
}
function ask(t, m, y, fn) { dlg.replaceChildren(h('h1', {}, t), h('p', {}, m), h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Keep it'), h('button', { class: 'btn pri', onclick: () => { dlg.close(); fn(); } }, y))); dlg.showModal(); }
function publish() {
  const p = S.plan, copy = async (t, m) => { try { await navigator.clipboard.writeText(t); toast(m); } catch { toast('Press and hold the code to copy it'); } };
  const f = (k, l, a) => h('label', {}, l, h('input', { ...a, value: p[k], oninput: e => { p[k] = e.target.value; if (k === 'by') store.set('by', p.by); save(); } }));
  const url = () => location.origin + location.pathname + '#/c/' + p.code, box = h('div');
  const show = () => box.replaceChildren(p.code ? h('div', {}, h('div', { class: 'bigcode' }, nice(p.code)), h('p', { class: 'mut' }, 'Friends type this on the home screen. Your edits save to the same code, and only you can change it.'),
    h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => copy(p.code, 'Code copied') }, 'Copy code'), h('button', { class: 'btn', onclick: () => navigator.share ? navigator.share({ title: p.title || 'Ski plan', url: url() }).catch(() => {}) : copy(url(), 'Link copied') }, 'Share link'), h('button', { class: 'btn pri', onclick: () => dlg.close() }, 'Done')))
    : h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Not now'), h('button', { class: 'btn pri', onclick: async e => { const b = e.target; b.disabled = true; b.textContent = 'Saving…'; try { const q = await api('/plans', 'POST', { data: E.encode(p) }); p.code = q.code; p.key = q.key; save(); history.replaceState(null, '', '#/c/' + p.code); show(); viewPlan(); snow(90, true); wake(); } catch (x) { toast(x.message); b.disabled = false; b.textContent = 'Get my code'; } } }, 'Get my code')));
  show();
  dlg.replaceChildren(h('h1', {}, p.code ? 'Your plan code' : 'Save it with a code'), f('title', 'Plan name', { maxlength: 60, placeholder: 'Boxing Day with the crew' }), f('by', 'First name or nickname (optional)', { maxlength: 40 }), f('note', 'Note for your group (optional)', { maxlength: 300, placeholder: 'Meet at the gondola at 8:45' }), box);
  dlg.showModal();
}
function viewShared() {
  const p = S.plan; conditions(p); const s = E.stats(p); S.view = 'plan'; S.opts = [];
  shell(h('button', { onclick: viewHome }, 'Plan my own'), [h('h1', {}, p.title || 'A day at Whistler Blackcomb'), h('p', { class: 'mut' }, [p.by && 'By ' + p.by, p.date && day(p.date)].filter(Boolean).join(', ')), p.note ? h('p', {}, p.note) : null,
    h('p', { class: 'sum' }, h('b', {}, `${s.lifts} lift${s.lifts === 1 ? '' : 's'}`), `, ${Math.round(s.drop).toLocaleString()} m down, ${s.km.toFixed(1)} km. Done around `, h('b', {}, E.clock(s.end)), '.'), ...late(p), h('div', { class: 'acts', style: 'margin:4px 0 12px' }, h('button', { class: 'btn', onclick: startSim }, 'Simulate the day')), legs(p)],
    [h('button', { class: 'btn', onclick: () => { const c = JSON.parse(JSON.stringify(p)); delete c.code; delete c.key; c.id = Date.now().toString(36); S.max = Math.max(S.max, ...E.steps(p).map(x => x.d || 0)); history.replaceState(null, '', location.pathname); open(c); toast('Copied to your plans'); } }, 'Edit a copy'), h('button', { class: 'btn pri', disabled: p.edges.length ? null : '', onclick: startSki }, 'Ski this plan')]);
}

/* ---------- ski mode: one card per lift ---------- */
function startSki(resume) {
  S.view = 'ski'; S.cum = 0; S.stage = 0; buildTrack(); const r = store.get('sess', null);
  if (resume === true || (r && r.on && Date.now() - r.t < 12 * 36e5 && E.encode(r.plan).split('.')[2] === E.encode(S.plan).split('.')[2])) { S.stage = Math.min(r.stage, E.stages(S.plan).length - 1); S.cum = r.cum || 0; if (S.stage || S.cum) toast('Picking up right where you left off'); }
  viewSki(); if (resume === true && r.gps) startGps();
}
function focusStage() { flyTo(bounds(stageEdges(E.stages(S.plan)[S.stage])), 55, 900); }
function viewSki() {
  conditions(S.plan); const st = E.stages(S.plan), g = st[S.stage], N = st.length; sess();
  const go = (i, fx) => { S.stage = i; S.cum = span(i)[0]; if (fx) rideFx(st[i].lift); viewSki(); };
  const leave = () => { endSess(); S.view = 'plan'; S.shared ? viewShared() : viewPlan(); flyTo(bounds(S.plan.edges)); };
  shell(h('button', { onclick: leave }, 'Exit'), [
    h('div', { class: 'bar', role: 'img', 'aria-label': `Lift ${S.stage + 1} of ${N}` }, st.map((_, i) => h('i', { class: i < S.stage ? 'd' : i === S.stage ? 'c' : '' }))),
    g.lift ? h('div', { class: 'ride' }, svg(D.lifts[g.lift.li][1] === 'gondola' ? GOND : CHAIR, '', '0 0 32 30'), h('div', {}, h('b', {}, g.lift.name), h('small', {}, `${g.lift.min} min ride, around ${E.clock(g.t0)}`)), liveOn(S.plan) ? badge(liftSt(g.lift.li)) : null) : null,
    g.items.length ? h('p', { class: 'now' }, g.lift ? 'Then ski' : 'Ski') : null,
    h('ol', { class: 'big' }, g.items.map(i => i.kind === 'break' ? h('li', {}, sym(0), h('div', {}, h('b', {}, i.brk.name), h('small', {}, i.brk.min + ' min'))) : h('li', {}, sym(i.nm ? i.d : 0), h('div', {}, h('b', {}, i.name || (g.next ? 'Cross to ' + g.next.name : 'Short connector')), h('small', {}, (i.nm ? LV[i.d] + ', ' : '') + dist(i.len)), i.nm && liveOn(S.plan) ? runBadge(i.nm) : null)))),
    h('div', { id: 'prog' }), watch == null ? h('button', { class: 'lnk', onclick: () => { startGps(); viewSki(); } }, 'Track my progress with location') : null,
    !g.items.length && g.next ? h('p', { class: 'now' }, 'The next lift is right there.') : null,
    h('p', { class: 'mut', style: 'margin-top:14px' }, 'Check signs and lift status on the hill. Closures and conditions change through the day.')],
  [S.stage ? h('button', { class: 'btn', onclick: () => go(S.stage - 1) }, 'Back') : null,
    g.next ? h('button', { class: 'next', onclick: () => go(S.stage + 1, true) }, 'Next', h('small', {}, `I'm at ${g.next.name}` + (liveOn(S.plan) && liftSt(g.next.li).t && liftSt(g.next.li).s ? ` (${liftSt(g.next.li).t.toLowerCase()})` : ''))) : h('button', { class: 'next', onclick: () => { leave(); snow(160, true); wake(); const s = E.stats(S.plan); toast(`That's the day: ${s.lifts} lifts, ${Math.round(s.drop).toLocaleString()} m down`); } }, 'Finish the day')]);
  showProg(); focusStage(); if (S.crew) beat();
}

/* ---------- lift ride animation ---------- */
function rideFx(l) {
  if (still || !l) return; $('#ride')?.remove(); const k = rideKind(l.li), c = S.view === 'ski' ? ctxSki() : { k, m: '' }, two = k === 'p2p';
  const car = `<g transform="translate(${k === 'chair' ? '-94 -8' : two ? '-58 -30' : '-60 -10'}) scale(1.9)">${birdArt({ ...c, k }, false).replace(/^<path d="M0 12L64 5M0 21L64 14"[^>]*>/, '')}</g>`;
  const el = h('div', { id: 'ride', onclick: e => e.currentTarget.remove() }, svg(`<path d="M0 230L90 110l55 60 75-110 90 120 60-50 130 110v80H0z" fill="#b9cedb"/><g class="hills"><path d="M-60 270L60 200l110 50 120-70 130 70 140-50v110H-60z" fill="#eef4f7"/><path d="M20 262l9-24 9 24zM52 270l10-27 10 27zM330 256l10-28 10 28zM372 268l9-24 9 24zM210 262l9-26 9 26z" fill="#4d7a72"/></g><path d="M-20 252L520 22" stroke="#24313b" stroke-width="3"/>${two ? '<path d="M-20 271L520 41" stroke="#24313b" stroke-width="3"/>' : ''}<g class="car">${car}</g>`, '', '0 0 500 300'), h('b', {}, l.name), h('span', {}, two ? `Hold on tight! ${l.min} minutes across.` : k === 'gondola' ? `Doors closing. ${l.min} minutes to the top.` : `Bar down! ${l.min} minutes to the top.`)); app.append(el); setTimeout(() => el.classList.add('out'), 2300); setTimeout(() => el.remove(), 2750);
}

/* ---------- simulator ---------- */
const hm = m => { m = Math.round(m); return m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${m % 60} min`; };
function startSim() {
  conditions(S.plan);
  const tl = E.timeline(S.plan); S.sim = { tl, t: tl[0].t0, speed: S.sim?.speed || 20, on: true, a: tl[0].t0, b: tl[tl.length - 1].t1 }; S.view = 'sim'; const m = S.sim, sum = k => tl.filter(x => k.includes(x.kind)).reduce((a, x) => a + x.t1 - x.t0, 0);
  const leave = () => { S.sim = null; S.view = 'plan'; S.shared ? viewShared() : viewPlan(); flyTo(bounds(S.plan.edges)); };
  m.clock = h('div', { class: 'simclock' }); m.now = h('p', { class: 'now' }); m.left = h('p', { class: 'mut' }); m.bar = h('input', { type: 'range', min: m.a, max: m.b, step: 'any', 'aria-label': 'Time of day', oninput: e => { m.t = +e.target.value; paintSim(); camSim(true); wake(); } });
  m.play = h('button', { class: 'btn pri', onclick: () => { if (m.t >= m.b) m.t = m.a; m.on = !m.on; paintSim(); wake(); } });
  const sp = h('div', { class: 'seg', role: 'group', 'aria-label': 'Speed' }, [1, 2, 5, 10, 20].map(k => h('button', { 'aria-pressed': String(m.speed === k), onclick: e => { m.speed = k; [...sp.children].forEach(b => b.setAttribute('aria-pressed', String(b === e.target))); paintSim(); } }, k + 'x')));
  const cell = (n, t) => h('div', {}, h('b', {}, hm(n)), h('small', {}, t));
  shell(h('button', { onclick: leave }, 'Exit'), [h('h1', {}, `This day takes about ${hm(m.b - m.a)}`), m.clock, m.now, m.bar, sp, m.left, h('div', { class: 'four' }, cell(sum(['run']), 'skiing'), cell(sum(['lift']), 'on lifts'), cell(sum(['wait']), 'in lines'), cell(sum(['break']), 'on breaks'))],
    [h('button', { class: 'btn', onclick: () => { const x = m.tl.find(k => k.kind === 'wait' && k.t0 > m.t + .01); m.t = x ? x.t0 : m.b; paintSim(); camSim(true); wake(); } }, 'Skip to next lift'), m.play]);
  paintSim(); camSim(true); wake();
}
function paintSim() { const m = S.sim, p = E.posAt(m.tl, m.t); m.clock.textContent = E.clock(m.t); m.now.textContent = m.t >= m.b ? 'All done. Time for hot chocolate!' : (p.seg.kind === 'lift' ? (p.seg.name.startsWith('PEAK') ? 'Riding the ' : 'Riding ') : p.seg.kind === 'run' && p.seg.d ? 'Skiing ' : '') + p.seg.name; m.bar.value = m.t; m.left.textContent = `${hm(m.b - m.t)} of the day left. At ${m.speed}x that's ${hm(Math.max(0, (m.b - m.t) / m.speed))} to watch.`; m.play.textContent = m.on ? 'Pause' : m.t >= m.b ? 'Watch again' : 'Play'; }
let camT = 0, paintT = 0; function camSim(force) { const p = E.posAt(S.sim.tl, S.sim.t), X = sx(p.x), Y = sy(p.y), now = performance.now(); if (force || (now - camT > 900 && (X < cw * .22 || X > cw * .78 || Y < ch * .22 || Y > ch * .78))) { camT = now; const r = 300; flyTo([p.x - r, p.y - r * ch / cw, p.x + r, p.y + r * ch / cw], 0, 800); } }
function stepSim(dt) { const m = S.sim; if (!m.on) return false; m.t = Math.min(m.b, m.t + dt * m.speed / 60); if (m.t >= m.b) { m.on = false; snow(140, true); } const n = performance.now(); if (n - paintT > 200 || !m.on) { paintT = n; paintSim(); } camSim(); return m.on; }

/* ---------- crew: friends on the map ---------- */
S.crew = store.get('crew', null); let bt = 0; const rid = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, '0')).join('');
async function crewHome() { if (S.crew) return viewCrew(); dlg.replaceChildren(h('h1', {}, 'Ski with friends'), h('p', {}, 'Start a crew and share its code. Everyone adds a selfie, and anyone who turns on location shows up on the map.'), h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => { dlg.close(); toast('Type the 8-character crew code on the home screen'); } }, 'I have a code'), h('button', { class: 'btn pri', onclick: async e => { e.target.disabled = true; try { joinCrew((await api('/crews', 'POST', {})).code); } catch (x) { toast(x.message); e.target.disabled = false; } } }, 'Start a crew'))); dlg.showModal(); }
function joinCrew(code) {
  if (S.crew && S.crew.code === code) return viewCrew(); let stream = null, shot = '';
  const nm = h('input', { value: store.get('by', ''), maxlength: 20, placeholder: 'First name or nickname' }), vid = h('video', { autoplay: '', playsinline: '', muted: '' }), pic = h('img', { alt: 'Your selfie', hidden: '' }), msg = h('p', { class: 'mut' }, 'Starting your camera…'), snapB = h('button', { class: 'btn', disabled: '', type: 'button' }, 'Take selfie');
  const file = h('input', { type: 'file', accept: 'image/*', capture: 'user', hidden: '' }), stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const grab = (src, w, hh) => { const c = document.createElement('canvas'), k = Math.min(w, hh); c.width = c.height = 160; const g = c.getContext('2d'); g.translate(160, 0); g.scale(-1, 1); g.drawImage(src, (w - k) / 2, (hh - k) / 2, k, k, 0, 0, 160, 160); shot = c.toDataURL('image/jpeg', .72); pic.src = shot; pic.hidden = false; vid.hidden = true; stop(); snapB.textContent = 'Retake'; msg.textContent = 'Looking good!'; joinB.disabled = false; };
  const cam = async () => { shot = ''; joinB.disabled = true; pic.hidden = true; vid.hidden = false; try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 480 } }); if (!dlg.open) return stop(); vid.muted = true; vid.srcObject = stream; snapB.disabled = false; snapB.textContent = 'Take selfie'; msg.textContent = 'Say powder!'; } catch { vid.hidden = true; msg.textContent = "Your camera isn't available here."; snapB.disabled = false; snapB.textContent = 'Choose a photo'; alt.hidden = false; } };
  snapB.onclick = () => shot ? cam() : stream ? grab(vid, vid.videoWidth, vid.videoHeight) : file.click();
  file.onchange = () => { const f = file.files[0]; if (!f) return; const i = new Image(); i.onload = () => grab(i, i.naturalWidth, i.naturalHeight); i.src = URL.createObjectURL(f); };
  const done = async photo => { const name = nm.value.trim(); if (!name) { nm.focus(); return toast('Add a name so friends know who you are'); } store.set('by', name); joinB.disabled = true; S.crew = { code, id: rid(8), token: rid(16), name, photo, share: false }; try { await beat(true); store.set('crew', S.crew); dlg.close(); viewCrew(); snow(80, true); } catch (e) { S.crew = null; joinB.disabled = false; toast(e.message); } };
  const joinB = h('button', { class: 'btn pri', disabled: '', onclick: () => done(shot) }, 'Join crew'), alt = h('button', { class: 'lnk', hidden: '', onclick: () => done('') }, 'Use my initial instead');
  dlg.replaceChildren(h('h1', {}, 'Selfie time!'), h('div', { class: 'cam' }, vid, pic), msg, file, snapB, alt, h('label', { style: 'margin-top:14px' }, 'Your name', nm), h('p', { class: 'mut' }, 'Anyone with the crew code can see your selfie and name. Your location stays off until you turn it on. Only share the code with people you know.'), h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'), joinB));
  dlg.onclose = () => { stop(); dlg.onclose = null; }; if (!dlg.open) dlg.showModal(); cam();
}
const doing = () => S.view === 'ski' && S.plan ? (g => g.lift ? 'Around ' + g.lift.name : 'Skiing')(E.stages(S.plan)[S.stage]) : 'Hanging out';
async function beat(first) {
  const c = S.crew; if (!c) return; clearTimeout(bt);
  try {
    const b = { id: c.id, token: c.token, name: c.name, doing: c.share ? doing() : '', pos: c.share && S.gps ? [Math.round(S.gps.x), Math.round(S.gps.y)] : null }; if (first === true && c.photo) b.photo = c.photo; if (c.plan) b.plan = c.plan;
    let q = await api(`/crews/${c.code}/beat`, 'POST', b); if (q.need && c.photo && first !== true) q = await api(`/crews/${c.code}/beat`, 'POST', { ...b, photo: c.photo });
    const old = new Map(S.people.map(p => [p.id, p])); for (const p of q.people) { const o = old.get(p.id); p.photo = p.me ? c.photo : o && o.pv === p.pv ? o.photo : ''; if (p.pv && !p.photo) api(`/crews/${c.code}/photo`, 'POST', { id: c.id, token: c.token, who: p.id }).then(f => { p.photo = f.photo; wake(); if (S.view === 'crew') paintCrew(); }).catch(() => {}); }
    S.people = q.people; S.crewPlan = q.plan; wake(); if (S.view === 'crew') paintCrew();
  } catch (e) { if (first === true) throw e; }
  finally { if (S.crew) bt = setTimeout(() => document.hidden ? beatLater() : beat(), 12000); }
}
const beatLater = () => { bt = setTimeout(() => document.hidden ? beatLater() : beat(), 12000); };
let crewBox = null; const ava = p => p.photo ? h('img', { class: 'ava', src: p.photo, alt: '' }) : h('span', { class: 'ava' }, (p.name || '?')[0].toUpperCase());
function paintCrew() { crewBox?.replaceChildren(...S.people.map(p => h('li', {}, h('button', { class: 'opt', disabled: p.pos || p.me ? null : '', onclick: () => p.pos ? flyTo([p.pos[0] - 260, p.pos[1] - 260, p.pos[0] + 260, p.pos[1] + 260]) : toast('Turn on your location to show up on the map') }, ava(p), h('span', { class: 'n' }, p.name + (p.me ? ' (you)' : ''), h('small', {}, p.pos ? p.doing || 'On the mountain' : 'Location off')), h('span', { class: 'far' }, p.pos ? (p.ago < 60 ? 'now' : Math.round(p.ago / 60) + ' min ago') : '')))), ...(S.people.length < 2 ? [h('li', { class: 'mut' }, 'Just you so far. Share the code to get your friends on here.')] : [])); }
function viewCrew() {
  if (dlg.open) dlg.close(); const c = S.crew, back = S.plan && !S.shared ? S.plan : null; Object.assign(S, { view: 'crew', plan: null, opts: [], edit: null, sim: null }); crewBox = h('ul', { class: 'list' }); paintCrew();
  const sw = h('input', { type: 'checkbox', checked: c.share ? '' : null, onchange: e => { c.share = e.target.checked; store.set('crew', c); c.share ? startGps() : 0; beat(); toast(c.share ? 'Your crew can see you while you are on the mountain' : 'Your location is hidden'); } });
  const mine = store.get('plans', []).filter(p => p.code);
  shell(h('button', { onclick: viewHome }, 'Home'), [h('h1', {}, 'Your crew'), h('div', { class: 'bigcode' }, nice(c.code)), h('div', { class: 'acts', style: 'margin:0 0 14px' }, h('button', { class: 'btn', onclick: async () => { const u = location.origin + location.pathname + '#/c/' + c.code; try { navigator.share ? await navigator.share({ title: 'Join my ski crew', url: u }) : (await navigator.clipboard.writeText(u), toast('Invite link copied')); } catch {} } }, 'Invite friends')), h('label', { class: 'chk' }, sw, 'Share my location with this crew'), h('p', { class: 'mut' }, 'Works while this app is open on your screen, and only on the mountain.'), h('h2', {}, 'Who’s here'), crewBox,
    S.crewPlan ? [h('h2', {}, 'Crew plan'), h('button', { class: 'btn', onclick: () => openCode(S.crewPlan) }, 'Open ' + nice(S.crewPlan))] : null,
    mine.length ? h('details', {}, h('summary', {}, 'Set the crew plan'), h('ul', { class: 'list' }, mine.map(p => h('li', {}, h('button', { class: 'opt', onclick: () => { c.plan = p.code; store.set('crew', c); beat().then(() => { delete c.plan; store.set('crew', c); viewCrew(); }); toast('Crew plan set'); } }, h('span', { class: 'n' }, p.title || 'Untitled day'), h('span', { class: 'tag' }, nice(p.code))))))) : null],
    [h('button', { class: 'btn', onclick: () => ask('Leave this crew?', 'Your selfie and location are deleted right away.', 'Leave crew', () => { clearTimeout(bt); api(`/crews/${c.code}/leave`, 'POST', { id: c.id, token: c.token }).catch(() => {}); S.crew = null; S.people = []; S.crewPlan = ''; store.set('crew', null); viewHome(); }) }, 'Leave crew')]);
  home(); beat();
}

/* ---------- tutorial, on the real screens ---------- */
function tour() {
  const keep = { tab: S.tab, max: S.max }, demo = () => { const p = preset(PRE[1]); p.code = ''; return p; }; let i = 0;
  const calm = (p, v) => { S.plan = p; S.shared = false; S.hist = []; S.edit = null; S.max = 2; S.tab = 'my'; S.demo = true; v(); };
  const cutTo = n => { const p = demo(); const st = E.stages(p); p.edges.length = st[n].lift.to; p.breaks = []; return p; };
  const T = [
    ['Welcome to Whiskeyjack', "I'll show you around in under a minute. Nothing here gets saved.", () => viewHome(), '.hello'],
    ['Build it in My Plan', 'At the top of a lift, tap a run. You’ll see the ones right there, and ones a turn away, like Green Acres via Jolly Green Giant.', () => calm(cutTo(1), viewPlan), '.scroll .list'],
    ['Or jump to a lift', 'Pick your next lift and I’ll find the way. Badges show the wait and what’s closed.', () => calm(cutTo(1), viewPlan), '.scroll .chk'],
    ['Too much choice?', 'Autoplan builds a whole day around your level, your finish time and what’s open.', () => calm(cutTo(1), () => { S.tab = 'auto'; viewPlan(); }), '.wide'],
    ['Change any lap', 'Tap Edit on a lap to swap runs, do it again or remove it. The rest of your day stays put.', () => calm(demo(), () => { viewPlan(); panel.querySelector('.edit')?.click(); }), '.day .chips'],
    ['Save it with a code', 'Get a 6-character code. Friends type it on the home screen and your plan opens.', () => calm(demo(), viewPlan), '#share'],
    ['Watch it first', 'The simulator plays your day at up to 20 times speed, so you know how long it takes.', () => calm(demo(), () => { startSim(); }), '.four'],
    ['Then go ski it', "Each card is one lift and the runs after it. Tap Next when you reach the next chair, or turn on location and it moves along by itself.", () => calm(demo(), () => { S.view = 'ski'; S.stage = 1; S.cum = 0; buildTrack(); viewSki(); }), '.next'],
    ['Bring your friends', 'Start a crew, take a selfie and see each other on the map. Have a great day out there!', () => viewHome(), '.scroll .grid2:last-child']];
  const ring = h('div', { id: 'ring' }), card = h('div', { id: 'tour', role: 'dialog', 'aria-label': 'Tutorial' });
  const end = () => { ring.remove(); card.remove(); S.tab = keep.tab; S.max = keep.max; store.set('tour', 1); S.demo = false; endSess(); viewHome(); };
  const show = () => { const t = T[i]; t[2](); card.replaceChildren(bird('mini'), h('div', {}, h('b', {}, t[0]), h('p', {}, t[1]), h('div', { class: 'row2' }, h('span', { class: 'mut' }, `${i + 1} of ${T.length}`), h('button', { class: 'lnk', onclick: end }, i < T.length - 1 ? 'Skip' : ''), i ? h('button', { class: 'btn', onclick: () => { i--; show(); } }, 'Back') : null, h('button', { class: 'btn pri', onclick: () => { if (++i >= T.length) end(); else show(); } }, i < T.length - 1 ? 'Next' : "Let's go"))));
    const el = panel.querySelector(t[3]), n0 = i, t0 = performance.now(); el?.scrollIntoView({ block: 'center' });
    const place = () => { if (i !== n0 || !ring.isConnected) return; const q = el?.getBoundingClientRect(); ring.hidden = !q || !q.height; if (q) { const lim = panel.querySelector('.scroll').contains(el) ? panel.querySelector('.scroll').getBoundingClientRect() : { top: 0, bottom: innerHeight }, tp = Math.max(lim.top + 2, q.top - 7), bt2 = Math.min(lim.bottom - 2, q.bottom + 7); ring.style.cssText = `left:${q.left - 7}px;top:${tp}px;width:${q.width + 14}px;height:${bt2 - tp}px`; } if (performance.now() - t0 < 700) requestAnimationFrame(place); };
    place(); card.querySelector('.pri').focus({ preventScroll: true }); };
  document.body.append(ring, card); show();
}

/* ---------- start ---------- */
function fromLink() {
  const c = location.hash.match(/^#\/c\/(\w+)$/); if (c) { S.view = 'load'; if (cleanCode(c[1]).length === 8) viewHome(); openCode(c[1]); return true; }
  const m = location.hash.match(/^#\/plan\/(.+)$/); if (!m) return false;
  try { open(E.decode(m[1]), true); } catch (e) { viewHome(); ask2(e); } return true;
}
function ask2(e) { dlg.replaceChildren(h('h1', {}, "That plan link didn't open"), h('p', {}, (/map|incomplete/.test(e.message) ? e.message : 'This link is incomplete.') + ' Ask for the link again, or plan your own day.'), h('div', { class: 'acts' }, h('button', { class: 'btn pri', onclick: () => dlg.close() }, 'Got it'))); dlg.showModal(); }
size(); V.s = cover(); clamp();
addEventListener('hashchange', fromLink);
document.addEventListener('keydown', e => { if (S.view === 'ski' && !dlg.open && !/INPUT|BUTTON/.test(e.target.tagName)) { if (e.key === 'ArrowRight') $('.next')?.click(); } });
getLive(); // also wakes the code server early
const ss = store.get('sess', null);
if (ss && ss.on && Date.now() - ss.t < 12 * 36e5 && ss.plan.edges.every(i => D.edges[i])) { S.plan = ss.plan; S.shared = ss.shared; startSki(true); }
else if (!fromLink()) { viewHome(); if (!store.get('tour', 0) && !store.get('plans', []).length) tour(); }
if (S.crew) { beat(); if (S.crew.share) startGps(); }
document.fonts?.ready.then(redraw);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
