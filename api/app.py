"""Whiskeyjack API: plan codes (saved in Postgres, optionally mirrored to a GitHub repo) and
crews (memory only: selfies and locations are never written to disk)."""
import base64, collections, datetime, hashlib, hmac, json, os, re, secrets, threading, time, urllib.error, urllib.request
from flask import Flask, jsonify, request

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024
ORIGINS = set(os.environ.get("ORIGINS", "https://whiskeyjack.onrender.com").split(","))
SECRET = os.environ.get("SECRET", "dev").encode()
ABC = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
PLAN, CREW = re.compile(f"^[{ABC}]{{6}}$"), re.compile(f"^[{ABC}]{{8}}$")
DATA = re.compile(r"^\d+\.[0-9a-z]+\.[0-9a-z-]+\.[\w-]+$")
h = lambda s: hashlib.sha256(s.encode()).hexdigest()

# ---------- plan storage ----------
class Memory:
    def __init__(s): s.d = {}
    def get(s, c): return s.d.get(c)
    def put(s, c, k, v): s.d[c] = (k, v)
    def drop(s, c): s.d.pop(c, None)

class Postgres:
    # Render runs gunicorn with --preload, so this module loads in a parent process and then forks.
    # Connection pools and threads don't survive a fork: open them in the process that answers requests.
    def __init__(s, url): s.url, s.pid, s.pool, s.lock = url, None, None, threading.Lock()
    @property
    def p(s):
        with s.lock:
            if s.pid != os.getpid():
                from psycopg_pool import ConnectionPool
                s.pool = ConnectionPool(s.url, min_size=1, max_size=4, open=True, timeout=15, check=ConnectionPool.check_connection)
                with s.pool.connection() as c:
                    c.execute("create table if not exists plans(code text primary key, key text not null, data text not null, updated timestamptz default now())")
                s.pid = os.getpid()
            return s.pool
    def get(s, code):
        with s.p.connection() as c: return c.execute("select key,data from plans where code=%s", (code,)).fetchone()
    def put(s, code, k, v):
        with s.p.connection() as c:
            c.execute("insert into plans(code,key,data) values(%s,%s,%s) on conflict(code) do update set data=excluded.data,updated=now()", (code, k, v))
    def drop(s, code):
        with s.p.connection() as c: c.execute("delete from plans where code=%s", (code,))

class GitHub:
    """Set GITHUB_TOKEN and DATA_REPO (owner/name) to keep plans in a repo for good."""
    def __init__(s, token, repo): s.t, s.r, s.lock = token, repo, threading.Lock()
    def call(s, code, body=None, method=None):
        q = urllib.request.Request(f"https://api.github.com/repos/{s.r}/contents/plans/{code}.json", method=method or ("PUT" if body else "GET"),
            data=json.dumps(body).encode() if body else None, headers={"Authorization": "Bearer " + s.t, "Accept": "application/vnd.github+json", "User-Agent": "whiskeyjack"})
        try: return json.load(urllib.request.urlopen(q, timeout=10))
        except urllib.error.HTTPError as e:
            if e.code == 404 and not body: return None
            raise
    def get(s, code):
        r = s.call(code)
        if not r: return None
        d = json.loads(base64.b64decode(r["content"])); return d["key"], d["data"]
    def put(s, code, k, v):
        with s.lock:
            old = s.call(code); b = {"message": "Save plan " + code, "content": base64.b64encode(json.dumps({"key": k, "data": v}).encode()).decode()}
            if old: b["sha"] = old["sha"]
            s.call(code, b)
    def drop(s, code):
        with s.lock:
            old = s.call(code)
            if old: s.call(code, {"message": "Delete plan " + code, "sha": old["sha"]}, "DELETE")

main = Postgres(os.environ["DATABASE_URL"]) if os.environ.get("DATABASE_URL") else Memory()
mirror = GitHub(os.environ["GITHUB_TOKEN"], os.environ["DATA_REPO"]) if os.environ.get("GITHUB_TOKEN") and os.environ.get("DATA_REPO") else None

def quiet(f, *a):
    try: return f(*a)
    except Exception as e: app.logger.warning("mirror: %s", type(e).__name__)
def load(code):
    r = main.get(code)
    if not r and mirror:
        r = quiet(mirror.get, code)
        if r: main.put(code, *r)
    return r
def store(code, k, v):
    main.put(code, k, v)
    if mirror: threading.Thread(target=quiet, args=(mirror.put, code, k, v), daemon=True).start()

def drop(code):
    if mirror: mirror.drop(code)   # first, so a deleted plan can't come back from the mirror
    main.drop(code)

# ---------- basics ----------
hits = collections.defaultdict(collections.deque)
def limit(kind, n, per):
    ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "").split(",")[0].strip()
    q, now = hits[(kind, ip)], time.time()
    while q and q[0] < now - per: q.popleft()
    if len(q) >= n: return False
    q.append(now)
    if len(hits) > 5000: hits.clear()
    return True
def err(msg, code): return jsonify(error=msg), code
def body():
    b = request.get_json(silent=True); return b if isinstance(b, dict) else {}

@app.after_request
def cors(r):
    o = request.headers.get("Origin")
    if o in ORIGINS:
        r.headers["Access-Control-Allow-Origin"] = o; r.headers["Vary"] = "Origin"
        r.headers["Access-Control-Allow-Headers"] = "Content-Type"; r.headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,DELETE,OPTIONS"; r.headers["Access-Control-Max-Age"] = "86400"
    r.headers["Cache-Control"] = "no-store"; return r

@app.get("/health")
def health(): return jsonify(ok=True, store=type(main).__name__, mirror=bool(mirror), pinger=ping)

# ---------- keep awake ----------
# Render's free servers sleep after 15 idle minutes, so visit our own public address every 10.
# Ski season daytime only: free sites share 750 hours a month, and running out suspends them all.
BC = datetime.timezone(datetime.timedelta(hours=-7))      # British Columbia is UTC-7 all year
ping = {"awake_hours": "6:30 am to 10 pm, November to May", "count": 0, "last": None, "ok": None}
def ski_hours(now):
    return now.month in (11, 12, 1, 2, 3, 4, 5) and 390 <= now.hour * 60 + now.minute < 1320
def keep_awake(url):
    while True:
        time.sleep(600)
        now = datetime.datetime.now(BC)
        if not ski_hours(now): continue
        try:
            with urllib.request.urlopen(url + "/health", timeout=30) as q: ok = q.status == 200
        except Exception: ok = False
        ping.update(count=ping["count"] + 1, last=now.isoformat(timespec="seconds"), ok=ok)
pinging = {"pid": None}
@app.before_request
def start_pinger():          # Render's own health check makes the first request within seconds of starting
    if os.environ.get("RENDER_EXTERNAL_URL") and pinging["pid"] != os.getpid():
        pinging["pid"] = os.getpid()
        threading.Thread(target=keep_awake, args=(os.environ["RENDER_EXTERNAL_URL"],), daemon=True).start()

@app.post("/plans")
def new_plan():
    if not limit("new", 40, 3600): return err("Too many new plans. Try again in a while.", 429)
    d = body().get("data")
    if not isinstance(d, str) or len(d) > 9000 or not DATA.match(d): return err("That plan can't be saved.", 400)
    for _ in range(9):
        code = "".join(secrets.choice(ABC) for _ in range(6))
        if not load(code): break
    key = secrets.token_urlsafe(18); store(code, h(key), d); return jsonify(code=code, key=key)

@app.route("/plans/<code>", methods=["GET", "PUT", "DELETE"])
def plan(code):
    if not PLAN.match(code): return err("That code doesn't look right.", 404)
    if not limit("plan", 150, 60): return err("Slow down a moment, then try again.", 429)
    r = load(code)
    if request.method == "GET": return jsonify(data=r[1]) if r else err("No plan has that code.", 404)
    b = body(); d, k = b.get("data"), b.get("key")
    if request.method == "DELETE":
        if not r: return err("No plan has that code.", 404)
        if not isinstance(k, str) or not hmac.compare_digest(r[0], h(k)): return err("Only the person who made this plan can delete it.", 403)
        try: drop(code)
        except Exception: return err("Couldn't delete that just now. Try again.", 502)
        return jsonify(ok=True)
    if not isinstance(d, str) or len(d) > 9000 or not DATA.match(d) or not isinstance(k, str) or len(k) < 20: return err("That plan can't be saved.", 400)
    if r and not hmac.compare_digest(r[0], h(k)): return err("Only the person who made this plan can change it.", 403)
    store(code, h(k), d); return jsonify(ok=True)

# ---------- live lift and run status, from the resort's public status page ----------
LIVE_URL = "https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx"
live = {"at": 0, "try": 0, "data": None, "why": ""}
live_lock = threading.Lock()
def parse_live(html):
    i = html.index("FR.TerrainStatusFeed"); f, _ = json.JSONDecoder().raw_decode(html, html.index("{", i))
    lifts = [[l["Name"], l["Status"], l.get("WaitTimeInMinutes"), l.get("OpenTime"), l.get("CloseTime")] for l in f["Lifts"]]
    runs = [[t["Name"], bool(t["IsOpen"]), bool(t["IsGroomed"])] for g in f["GroomingAreas"] for t in g["Trails"] or []]
    if not lifts: raise ValueError("no lifts")
    return {"lifts": lifts, "runs": runs, "date": f["Date"]}
@app.get("/live")
def get_live():
    if not limit("live", 60, 60): return err("Slow down a moment, then try again.", 429)
    with live_lock:                       # one polite request at most every 2 minutes, however many people are looking
        if time.time() - max(live["at"], live["try"]) > 120:
            live["try"] = time.time()
            try:
                q = urllib.request.Request(LIVE_URL, headers={"User-Agent": "Whiskeyjack/1.0 (+https://whiskeyjack.onrender.com)", "Accept": "text/html"})
                with urllib.request.urlopen(q, timeout=20) as r: live["data"] = parse_live(r.read(6_000_000).decode("utf-8", "replace"))
                live["at"], live["why"] = time.time(), ""
            except Exception as e:
                live["why"] = f"{type(e).__name__} {getattr(e, 'code', '')}".strip(); app.logger.warning("live: %s", live["why"])
    if not live["data"] or time.time() - live["at"] > 3600: return jsonify(error="Live status isn't available right now.", why=live["why"]), 503
    return jsonify(**live["data"], ago=round(time.time() - live["at"]))

# ---------- crews: live, private, forgotten ----------
crews, lock = {}, threading.Lock()
GONE, STALE = 12 * 3600, 30 * 60      # drop people after 12 h, positions after 30 min
def sign(p):
    n = int.from_bytes(hmac.new(SECRET, p.encode(), "sha256").digest()[:4], "big"); return "".join(ABC[n // len(ABC) ** i % len(ABC)] for i in range(3))
def crew_ok(c): return bool(CREW.match(c)) and hmac.compare_digest(sign(c[:5]), c[5:])
def sweep():
    now = time.time()
    for c in list(crews):
        m = crews[c]["m"]
        for i in list(m):
            if now - m[i]["seen"] > GONE: del m[i]
        if not m and now - crews[c]["made"] > 3600: del crews[c]

@app.post("/crews")
def new_crew():
    if not limit("new", 40, 3600): return err("Too many new crews. Try again in a while.", 429)
    p = "".join(secrets.choice(ABC) for _ in range(5)); return jsonify(code=p + sign(p))

def photo_ok(p):
    if not isinstance(p, str) or len(p) > 40000 or not p.startswith("data:image/jpeg;base64,"): return False
    try: return base64.b64decode(p[23:], validate=True)[:3] == b"\xff\xd8\xff"
    except Exception: return False

@app.post("/crews/<code>/<act>")
def crew(code, act):
    if not limit("crew", 90, 60): return err("Slow down a moment, then try again.", 429)
    if not crew_ok(code): return err("No crew has that code.", 404)
    b = body(); i, t = b.get("id"), b.get("token")
    if not all(isinstance(x, str) and 10 <= len(x) <= 64 for x in (i, t)): return err("Join the crew first.", 400)
    now = time.time()
    with lock:
        sweep(); c = crews.setdefault(code, {"m": {}, "plan": "", "made": now}); m = c["m"]; me = m.get(i)
        if me and not hmac.compare_digest(me["token"], h(t)): return err("Join the crew first.", 403)
        if act == "leave": m.pop(i, None); return jsonify(ok=True)
        if act == "photo":
            f = m.get(b.get("who")) if me else None; return jsonify(photo=f["photo"]) if f and f["photo"] else err("No photo.", 404)
        if act != "beat": return err("Not found.", 404)
        if not me:
            if len(m) >= 25: return err("This crew is full (25 people).", 409)
            me = m[i] = {"token": h(t), "photo": "", "pv": 0, "pos": None, "pt": 0}
        me["seen"] = now; me["name"] = str(b.get("name") or "Skier")[:20]; me["doing"] = str(b.get("doing") or "")[:60]
        if photo_ok(b.get("photo")): me["photo"] = b["photo"]; me["pv"] = int(now * 1000)
        p = b.get("pos")
        if p is None: me["pos"] = None
        elif isinstance(p, list) and len(p) == 2 and all(isinstance(v, (int, float)) and 0 <= v <= 6000 for v in p): me["pos"], me["pt"] = [round(v) for v in p], now
        if isinstance(b.get("plan"), str) and PLAN.match(b["plan"]): c["plan"] = b["plan"]
        return jsonify(plan=c["plan"], need=not me["photo"], people=[{"id": k, "name": v["name"], "doing": v["doing"], "pv": v["pv"], "ago": round(now - v["seen"]),
            "pos": v["pos"] if now - v["pt"] < STALE else None, "me": k == i} for k, v in m.items()])
