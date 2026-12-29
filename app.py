"""SpendLens: AI expense tracker (FastAPI + SQLite + scikit-learn).   Run:  python app.py

Security / privacy design
  * Passwords are hashed with PBKDF2-HMAC-SHA256 and a random salt (never stored in plain text).
  * Login creates a random session token; only its SHA-256 hash is stored. The cookie is HttpOnly.
  * Every query filters by the logged-in user's id, so records are private per user.
  * Only a username and a password hash are collected (no e-mail, name or phone number).
  * Long digit runs (account / phone numbers) are masked before storage and prediction.
  * Changing requests must carry a custom header (basic CSRF protection); 5 failed logins lock an
    account/IP combination for 5 minutes.
"""
import csv
import hashlib
import hmac
import io
import json
import math
import re
import secrets
import socket
import sqlite3
import sys
import threading
import time
import webbrowser
from datetime import date, datetime, timedelta
from pathlib import Path

import joblib
import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import core

BASE = Path(__file__).resolve().parent
DB_PATH = BASE / "data" / "app.db"
MODEL_PATH = BASE / "models" / "model.joblib"
METRICS_PATH = BASE / "models" / "metrics.json"
DEMO_PATH = BASE / "data" / "demo_transactions.csv"
COOKIE, SESSION_DAYS = "sl_session", 7
MAX_IMPORT_ROWS = 2000

if not MODEL_PATH.exists():
    print("\nModel not found. Run these first:\n  python generate_data.py\n  python train.py\n  python evaluate.py\n")
    sys.exit(1)
model = joblib.load(MODEL_PATH)
CLASSES = [str(c) for c in model.classes_]

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
  salt TEXT NOT NULL, pw_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at REAL NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS transactions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, date TEXT NOT NULL,
  merchant TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', amount REAL NOT NULL,
  category TEXT NOT NULL, predicted TEXT NOT NULL, confidence REAL NOT NULL, status TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, date);
"""


def init_db():
    DB_PATH.parent.mkdir(exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA journal_mode=WAL")      # lets several requests read while one writes
    conn.executescript(SCHEMA)
    conn.commit()
    conn.close()


def get_db():
    # one connection per request; check_same_thread=False because FastAPI may run a request's
    # dependencies and endpoint on different worker threads (the connection is never used concurrently)
    conn = sqlite3.connect(DB_PATH, timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
    finally:
        conn.close()


app = FastAPI(title="SpendLens", docs_url=None, redoc_url=None)


@app.middleware("http")
async def security(request: Request, call_next):
    if request.url.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS"):
        if request.headers.get("x-requested-with") != "spendlens":
            return JSONResponse({"detail": "Blocked: missing security header"}, status_code=403)
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "same-origin"
    resp.headers["Content-Security-Policy"] = ("default-src 'self'; style-src 'self' 'unsafe-inline'; "
                                               "img-src 'self' data:; script-src 'self'; frame-ancestors 'none'")
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


# ----------------------------------------------------------------- authentication
USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,30}$")
FAILS = {}


def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 200_000)
    return salt.hex(), digest.hex()


def sha(token):
    return hashlib.sha256(token.encode()).hexdigest()


def check_lock(key):
    entry = FAILS.get(key)
    if entry and entry[0] >= 5 and time.time() - entry[1] < 300:
        raise HTTPException(429, "Too many failed attempts. Try again in a few minutes.")


def record_fail(key):
    entry = FAILS.get(key)
    if not entry or time.time() - entry[1] >= 300:
        FAILS[key] = [1, time.time()]
    else:
        entry[0] += 1


def start_session(db, response, user_id):
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO sessions(token_hash, user_id, expires_at) VALUES(?,?,?)",
               (sha(token), user_id, time.time() + SESSION_DAYS * 86400))
    db.execute("DELETE FROM sessions WHERE expires_at < ?", (time.time(),))
    db.commit()
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", max_age=SESSION_DAYS * 86400, path="/")


def current_user(request: Request, db=Depends(get_db)):
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(401, "Please log in")
    row = db.execute("SELECT u.id, u.username, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id "
                     "WHERE s.token_hash = ?", (sha(token),)).fetchone()
    if not row or row["expires_at"] < time.time():
        raise HTTPException(401, "Session expired. Please log in again.")
    return {"id": row["id"], "username": row["username"]}


class Credentials(BaseModel):
    username: str
    password: str


@app.post("/api/auth/signup")
def signup(body: Credentials, response: Response, db=Depends(get_db)):
    username = body.username.strip()
    if not USERNAME_RE.match(username):
        raise HTTPException(422, "Username must be 3-30 characters: letters, numbers or underscore.")
    if not 8 <= len(body.password) <= 128:
        raise HTTPException(422, "Password must be 8-128 characters.")
    if body.password.lower() == username.lower():
        raise HTTPException(422, "Password must be different from the username.")
    if db.execute("SELECT 1 FROM users WHERE lower(username)=lower(?)", (username,)).fetchone():
        raise HTTPException(409, "That username is already taken.")
    salt, digest = hash_password(body.password)
    cur = db.execute("INSERT INTO users(username, salt, pw_hash, created_at) VALUES(?,?,?,?)",
                     (username, salt, digest, datetime.now().isoformat(timespec="seconds")))
    db.commit()
    start_session(db, response, cur.lastrowid)
    return {"username": username}


@app.post("/api/auth/login")
def login(body: Credentials, request: Request, response: Response, db=Depends(get_db)):
    key = body.username.strip().lower() + "|" + (request.client.host if request.client else "")
    check_lock(key)
    row = db.execute("SELECT * FROM users WHERE lower(username)=lower(?)", (body.username.strip(),)).fetchone()
    ok = False
    if row:
        _, digest = hash_password(body.password, bytes.fromhex(row["salt"]))
        ok = hmac.compare_digest(digest, row["pw_hash"])
    else:
        hash_password(body.password)               # same work either way (avoids timing hints)
    if not ok:
        record_fail(key)
        raise HTTPException(401, "Invalid username or password.")
    FAILS.pop(key, None)
    start_session(db, response, row["id"])
    return {"username": row["username"]}


@app.post("/api/auth/logout")
def logout(request: Request, response: Response, db=Depends(get_db)):
    token = request.cookies.get(COOKIE)
    if token:
        db.execute("DELETE FROM sessions WHERE token_hash=?", (sha(token),))
        db.commit()
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@app.get("/api/auth/me")
def me(user=Depends(current_user)):
    return {"username": user["username"]}


class DeleteAccount(BaseModel):
    password: str


@app.post("/api/account/delete")
def delete_account(body: DeleteAccount, response: Response, user=Depends(current_user), db=Depends(get_db)):
    row = db.execute("SELECT salt, pw_hash FROM users WHERE id=?", (user["id"],)).fetchone()
    _, digest = hash_password(body.password, bytes.fromhex(row["salt"]))
    if not hmac.compare_digest(digest, row["pw_hash"]):
        raise HTTPException(401, "Wrong password.")
    db.execute("DELETE FROM users WHERE id=?", (user["id"],))       # cascades to sessions + transactions
    db.commit()
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


# ----------------------------------------------------------------- validation + prediction
class TxnIn(BaseModel):
    date: str | None = None
    merchant: str | None = ""
    description: str | None = ""
    amount: float | str | None = None


def validate_txn(raw):
    """Validate and normalise one transaction. Raises ValueError with a human-readable message."""
    merchant = core.mask_identifiers((raw.get("merchant") or "").strip())[:80]
    description = core.mask_identifiers((raw.get("description") or "").strip())[:200]
    d = str(raw.get("date") or "").strip() or date.today().isoformat()
    try:
        parsed = datetime.strptime(d[:10], "%Y-%m-%d").date()
    except ValueError:
        raise ValueError("Date must look like YYYY-MM-DD")
    if parsed > date.today() + timedelta(days=1):
        raise ValueError("Date cannot be in the future")
    if parsed < date(2000, 1, 1):
        raise ValueError("Date is too old")
    amt = raw.get("amount")
    if amt is None or str(amt).strip() == "":
        raise ValueError("Amount is required")
    try:
        amount = float(str(amt).replace(",", "").strip())
    except ValueError:
        raise ValueError("Amount must be a number")
    if not math.isfinite(amount):
        raise ValueError("Amount must be a finite number")
    if amount == 0:
        raise ValueError("Amount cannot be zero (use a negative amount for a refund)")
    if abs(amount) > 10_000_000:
        raise ValueError("Amount is too large")
    return {"date": parsed.isoformat(), "merchant": merchant, "description": description, "amount": round(amount, 2)}


def predict_many(items):
    frame = core.make_frame([i["merchant"] for i in items], [i["description"] for i in items],
                            [i["amount"] for i in items], [i["date"] for i in items])
    probs = model.predict_proba(frame)
    out = []
    for row, text, item in zip(probs, frame["text"], items):
        order = row.argsort()[::-1][:3]
        top = [{"c": CLASSES[i], "p": round(float(row[i]), 4)} for i in order]
        guess, conf = top[0]["c"], top[0]["p"]
        label, status, reason = core.decide(guess, conf, text, item["amount"])
        out.append({"category": label, "predicted": guess, "confidence": conf, "status": status,
                    "reason": reason, "top": top})
    return out


def save_many(db, user_id, items, preds):
    now = datetime.now().isoformat(timespec="seconds")
    ids = []
    for it, p in zip(items, preds):
        cur = db.execute("INSERT INTO transactions(user_id,date,merchant,description,amount,category,predicted,"
                         "confidence,status,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                         (user_id, it["date"], it["merchant"], it["description"], it["amount"], p["category"],
                          p["predicted"], p["confidence"], p["status"], p["reason"], now))
        ids.append(cur.lastrowid)
    db.commit()
    return ids


def row_dict(r):
    return {k: r[k] for k in ("id", "date", "merchant", "description", "amount", "category", "predicted",
                              "confidence", "status", "reason")}


def bad(msg):
    raise HTTPException(422, msg)


@app.post("/api/predict")
def predict_only(body: TxnIn, user=Depends(current_user)):
    try:
        item = validate_txn(body.model_dump())
    except ValueError as e:
        bad(str(e))
    return {**item, **predict_many([item])[0]}


@app.post("/api/transactions")
def add_transaction(body: TxnIn, user=Depends(current_user), db=Depends(get_db)):
    try:
        item = validate_txn(body.model_dump())
    except ValueError as e:
        bad(str(e))
    pred = predict_many([item])[0]
    tid = save_many(db, user["id"], [item], [pred])[0]
    return {"id": tid, **item, **pred}


class ImportIn(BaseModel):
    rows: list[dict]


@app.post("/api/transactions/import")
def import_rows(body: ImportIn, user=Depends(current_user), db=Depends(get_db)):
    if len(body.rows) > MAX_IMPORT_ROWS:
        bad(f"Too many rows (maximum {MAX_IMPORT_ROWS} per import).")
    good, errors = [], []
    for n, raw in enumerate(body.rows, start=2):                 # row 1 of the CSV is the header
        try:
            good.append(validate_txn(raw))
        except ValueError as e:
            errors.append({"row": n, "error": str(e)})
    preds = predict_many(good) if good else []
    if good:
        save_many(db, user["id"], good, preds)
    return {"imported": len(good), "needs_review": sum(p["status"] == "review" for p in preds),
            "error_count": len(errors), "errors": errors[:25]}


@app.post("/api/demo")
def load_demo(user=Depends(current_user), db=Depends(get_db)):
    if not DEMO_PATH.exists():
        bad("Sample file not found. Run train.py first.")
    with open(DEMO_PATH, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    good = []
    for raw in rows:
        try:
            good.append(validate_txn(raw))
        except ValueError:
            pass
    preds = predict_many(good)
    save_many(db, user["id"], good, preds)
    return {"imported": len(good), "needs_review": sum(p["status"] == "review" for p in preds)}


# ----------------------------------------------------------------- queries
def filters(user_id, d_from=None, d_to=None, category=None, status=None, q=None):
    where, args = ["user_id = ?"], [user_id]
    if d_from:
        where.append("date >= ?")
        args.append(d_from)
    if d_to:
        where.append("date <= ?")
        args.append(d_to)
    if category:
        where.append("category = ?")
        args.append(category)
    if status in ("auto", "review", "corrected"):
        where.append("status = ?")
        args.append(status)
    if q:
        where.append("(lower(merchant) LIKE ? OR lower(description) LIKE ? OR lower(category) LIKE ?)")
        like = "%" + q.lower().replace("%", "") + "%"
        args += [like, like, like]
    return " AND ".join(where), args


def ymd(value):
    if not value:
        return None
    try:
        return datetime.strptime(value[:10], "%Y-%m-%d").date().isoformat()
    except ValueError:
        bad("Dates must look like YYYY-MM-DD")


@app.get("/api/transactions")
def list_transactions(request: Request, user=Depends(current_user), db=Depends(get_db)):
    p = request.query_params
    where, args = filters(user["id"], ymd(p.get("from")), ymd(p.get("to")), p.get("category"), p.get("status"), p.get("q"))
    limit = min(max(int(p.get("limit", 50) or 50), 1), 200)
    offset = max(int(p.get("offset", 0) or 0), 0)
    total = db.execute(f"SELECT COUNT(*) FROM transactions WHERE {where}", args).fetchone()[0]
    rows = db.execute(f"SELECT * FROM transactions WHERE {where} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?",
                      args + [limit, offset]).fetchall()
    return {"items": [row_dict(r) for r in rows], "total": total}


class CategoryIn(BaseModel):
    category: str


@app.patch("/api/transactions/{tid}")
def correct(tid: int, body: CategoryIn, user=Depends(current_user), db=Depends(get_db)):
    if body.category not in CLASSES:
        bad("Unknown category")
    cur = db.execute("UPDATE transactions SET category=?, status='corrected', reason='' WHERE id=? AND user_id=?",
                     (body.category, tid, user["id"]))
    db.commit()
    if cur.rowcount == 0:
        raise HTTPException(404, "Transaction not found")
    return {"ok": True}


@app.delete("/api/transactions/{tid}")
def delete_transaction(tid: int, user=Depends(current_user), db=Depends(get_db)):
    cur = db.execute("DELETE FROM transactions WHERE id=? AND user_id=?", (tid, user["id"]))
    db.commit()
    if cur.rowcount == 0:
        raise HTTPException(404, "Transaction not found")
    return {"ok": True}


@app.get("/api/summary")
def summary(request: Request, user=Depends(current_user), db=Depends(get_db)):
    p = request.query_params
    where, args = filters(user["id"], ymd(p.get("from")), ymd(p.get("to")))
    k = db.execute(f"SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS net, "
                   f"COALESCE(SUM(CASE WHEN amount>0 THEN amount END),0) AS gross, "
                   f"COALESCE(SUM(CASE WHEN amount<0 THEN -amount END),0) AS refunds, "
                   f"COALESCE(SUM(CASE WHEN status='review' THEN 1 ELSE 0 END),0) AS review "
                   f"FROM transactions WHERE {where}", args).fetchone()
    cats = db.execute(f"SELECT category, SUM(amount) AS total, COUNT(*) AS count FROM transactions WHERE {where} "
                      f"GROUP BY category ORDER BY total DESC", args).fetchall()
    months = db.execute(f"SELECT substr(date,1,7) AS month, category, SUM(amount) AS total FROM transactions "
                        f"WHERE {where} GROUP BY month, category ORDER BY month", args).fetchall()
    return {"kpis": dict(k), "by_category": [dict(r) for r in cats], "by_month": [dict(r) for r in months]}


@app.get("/api/export")
def export(request: Request, user=Depends(current_user), db=Depends(get_db)):
    p = request.query_params
    where, args = filters(user["id"], ymd(p.get("from")), ymd(p.get("to")), p.get("category"), p.get("status"), p.get("q"))
    rows = db.execute(f"SELECT * FROM transactions WHERE {where} ORDER BY date DESC, id DESC", args).fetchall()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["date", "merchant", "description", "amount", "category", "confidence", "status"])
    for r in rows:
        w.writerow([r["date"], r["merchant"], r["description"], r["amount"], r["category"],
                    round(r["confidence"], 3), r["status"]])
    return PlainTextResponse(buf.getvalue(), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=spendlens_transactions.csv"})


@app.get("/api/model-info")
def model_info(user=Depends(current_user)):
    if not METRICS_PATH.exists():
        raise HTTPException(404, "Run evaluate.py to create models/metrics.json")
    info = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    info["rules"] = {"threshold": core.THRESHOLD, "unusual_amount": core.UNUSUAL_AMOUNT}
    return info


@app.get("/")
def index():
    return FileResponse(BASE / "static" / "index.html", headers={"Cache-Control": "no-store"})


app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")


def free_port(start=8000):
    for port in range(start, start + 11):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
    return start


def main():
    init_db()
    port = free_port()
    url = f"http://127.0.0.1:{port}"
    print("\n  SpendLens is running at  " + url)
    print("  (your browser should open automatically)")
    print("  Press Ctrl+C in this window to stop.\n")
    threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


init_db()
if __name__ == "__main__":
    main()
