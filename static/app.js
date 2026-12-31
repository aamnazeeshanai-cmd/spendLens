(function () {
"use strict";
/* ============ constants ============ */
var CATS = {
  "Food & Dining": ["🍽️", "#E76F51"], "Groceries": ["🛒", "#2A9D8F"], "Transport": ["🚗", "#3A86FF"],
  "Bills & Utilities": ["🧾", "#E9B44C"], "Rent": ["🏠", "#6D597A"], "Shopping": ["🛍️", "#E56B9B"],
  "Health": ["🏥", "#D62839"], "Entertainment": ["🎬", "#00B4D8"], "Education": ["🎓", "#8AC926"], "Travel": ["✈️", "#7F5539"]
};
var REVIEW = "Needs review", REVIEW_ST = ["⚠️", "#94A3B8"];
var LIST = Object.keys(CATS);
var EXAMPLES = [
  ["Saffron Kitchen", "POS PURCHASE ORDER #4410", 1450], ["Maple Mart", "DEBIT CARD WEEKLY SHOP", 8200],
  ["Falcon Cabs", "RIDE 7781", 640], ["Nimbus Broadband", "ONLINE PAYMENT BILL", 3500],
  ["Orchid Pharmacy", "MEDS", 1200], ["Marble Footwear", "REFUND ORDER 5521", -4200],
  ["Vexor Holdings", "CARD TXN 5530", 2100], ["Jade Hotels", "BOOKING", 250000], ["", "", 900]
];
var SAMPLE_CSV = "date,merchant,description,amount\n2026-03-02,Saffron Kitchen,POS PURCHASE ORDER #4410,1450\n2026-03-03,Maple Mart,DEBIT CARD WEEKLY SHOP,8200\n2026-03-04,Falcon Cabs,RIDE 7781,640\n2026-03-05,Nimbus Broadband,ONLINE PAYMENT BILL,3500\n2026-03-06,Orchid Pharmacy,MEDS,1200\n2026-03-07,Marble Footwear,REFUND ORDER 5521,-4200\n2026-03-08,Harbor Academy,TUITION FEE,15000\n2026-03-09,Indigo Cinemas,TICKETS,1800\n2026-03-10,Zentro,CARD TXN 5530,2100\n2026-03-11,,POS PURCHASE 4410,900\n2026-03-12,Jade Hotels,BOOKING,42000\n2026-03-13,Cedar Rentals,MONTHLY RENT,36000\n";

var S = { user: null, view: "dashboard", preset: "all", from: "", to: "", tx: [], txTotal: 0, last: null, pending: null,
  cur: localStorage.getItem("sl_cur") || "PKR" };

/* ============ helpers ============ */
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function pad(n) { return String(n).padStart(2, "0"); }
function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function today() { return iso(new Date()); }
function fmtDate(s) { var d = new Date(s + "T00:00:00"); return isNaN(d) ? s : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }); }
function money(n) { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: S.cur, maximumFractionDigits: 0 }).format(n); } catch (e) { return Math.round(n).toLocaleString("en-US"); } }
function short(n) { var a = Math.abs(n); return a >= 1e6 ? (n / 1e6).toFixed(1) + "M" : a >= 1e3 ? Math.round(n / 1e3) + "k" : String(Math.round(n)); }
function pct(x) { return (x * 100).toFixed(1) + "%"; }
function rgba(hex, a) { var h = hex.replace("#", ""); return "rgba(" + parseInt(h.substr(0, 2), 16) + "," + parseInt(h.substr(2, 2), 16) + "," + parseInt(h.substr(4, 2), 16) + "," + a + ")"; }
function st(cat) { return cat === REVIEW ? REVIEW_ST : (CATS[cat] || ["📌", "#64748B"]); }
function qs(o) { return Object.keys(o).filter(function (k) { return o[k] !== "" && o[k] != null; }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); }).join("&"); }
function toast(msg) { var t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove("show"); }, 2600); }
function show(id, on) { $(id).classList.toggle("hidden", !on); }

function api(path, opts) {
  opts = opts || {};
  return fetch(path, { method: opts.method || "GET", credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Requested-With": "spendlens" },
    body: opts.body ? JSON.stringify(opts.body) : undefined }).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) {
        if (res.status === 401 && path.indexOf("/api/auth/") !== 0 && path.indexOf("/api/account") !== 0) { showAuth(); }
        var msg = typeof data.detail === "string" ? data.detail : (Array.isArray(data.detail) ? data.detail.map(function (d) { return d.msg; }).join("; ") : "Something went wrong");
        var err = new Error(msg); err.status = res.status; throw err;
      }
      return data;
    });
  });
}

/* ============ theme / currency ============ */
function applyColor(name) {
  var picks = document.querySelectorAll("#colorSel, .colorSel");
  var ok = ["teal", "ocean", "violet", "rose", "sunset"];
  if (ok.indexOf(name) < 0) name = "teal";
  document.documentElement.setAttribute("data-color", name);
  picks.forEach(function (p) { p.value = name; });
}
document.querySelectorAll(".colorSel").forEach(function (p) {
  p.onchange = function () { localStorage.setItem("sl_color", p.value); applyColor(p.value); };
});
function applyTheme() {
  applyColor(localStorage.getItem("sl_color"));
  var t = localStorage.getItem("sl_theme") || (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", t);
  $("themeBtn").textContent = t === "dark" ? "☀" : "☾";
}
$("themeBtn").onclick = function () {
  var cur = document.documentElement.getAttribute("data-theme");
  localStorage.setItem("sl_theme", cur === "dark" ? "light" : "dark"); applyTheme();
};
$("currency").value = S.cur;
$("currency").onchange = function () { S.cur = this.value; localStorage.setItem("sl_cur", S.cur); render(); };

/* ============ authentication ============ */
var authMode = "login";
function setAuthMode(m) {
  authMode = m;
  document.querySelectorAll(".tab").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-auth") === m); });
  $("authTitle").textContent = m === "login" ? "Welcome back" : "Create your account";
  $("authSub").textContent = m === "login" ? "Log in to see your dashboard." : "Pick a username and a password. That is all we ask for.";
  $("authBtn").textContent = m === "login" ? "Log in" : "Create account";
  $("aPass").setAttribute("autocomplete", m === "login" ? "current-password" : "new-password");
  show("pwHint", m === "signup"); show("authError", false);
}
document.querySelectorAll(".tab").forEach(function (b) { b.onclick = function () { setAuthMode(b.getAttribute("data-auth")); }; });
$("pwToggle").onclick = function () { var p = $("aPass"); var hide = p.type === "password"; p.type = hide ? "text" : "password"; this.textContent = hide ? "Hide" : "Show"; };
function authError(m) { var e = $("authError"); e.textContent = m; e.classList.remove("hidden"); }
function submitAuth() {
  var u = $("aUser").value.trim(), p = $("aPass").value;
  if (!u || !p) { return authError("Please enter a username and a password."); }
  show("authError", false); $("authBtn").disabled = true;
  api("/api/auth/" + (authMode === "login" ? "login" : "signup"), { method: "POST", body: { username: u, password: p } })
    .then(function (r) { $("aPass").value = ""; enter(r.username); })
    .catch(function (e) { authError(e.message); })
    .then(function () { $("authBtn").disabled = false; });
}
$("authBtn").onclick = submitAuth;
["aUser", "aPass"].forEach(function (id) { $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") { submitAuth(); } }); });

function showAuth() { S.user = null; show("app", false); show("auth", true); }
function enter(username) {
  S.user = username; show("auth", false); show("app", true);
  $("userName").textContent = username; $("avatar").textContent = username.charAt(0);
  S.tx = []; S.last = null; S.pending = null; $("importBox").innerHTML = ""; $("result").innerHTML = "";
  applyPreset("all", true); navigate("dashboard");
}
$("userBtn").onclick = function (e) { e.stopPropagation(); $("menu").classList.toggle("hidden"); };
document.addEventListener("click", function () { show("menu", false); });
$("logoutBtn").onclick = function () { api("/api/auth/logout", { method: "POST" }).then(function () { showAuth(); toast("Logged out"); }); };
$("exportAll").onclick = function () { window.location = "/api/export"; };
$("deleteBtn").onclick = function () {
  modal("Delete your account?", "This permanently removes your account and every transaction you saved. Enter your password to confirm.", true, function (pw) {
    return api("/api/account/delete", { method: "POST", body: { password: pw } }).then(function () { showAuth(); toast("Account deleted"); });
  });
};
function modal(title, text, needsPw, onOk) {
  var o = document.createElement("div"); o.className = "overlay";
  o.innerHTML = '<div class="modal"><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
    (needsPw ? '<input type="password" id="mPw" placeholder="Your password" autocomplete="current-password">' : "") +
    '<div class="error hidden" id="mErr" style="margin-top:10px"></div><div class="actions"><button class="btn ghost" id="mNo">Cancel</button><button class="btn danger" id="mYes">Delete</button></div></div>';
  document.body.appendChild(o);
  function close() { document.body.removeChild(o); }
  o.querySelector("#mNo").onclick = close;
  o.querySelector("#mYes").onclick = function () {
    var v = needsPw ? o.querySelector("#mPw").value : "";
    onOk(v).then(close).catch(function (e) { var er = o.querySelector("#mErr"); er.textContent = e.message; er.classList.remove("hidden"); });
  };
}

/* ============ navigation ============ */
var VIEWS = ["dashboard", "add", "transactions", "import", "model"];
document.querySelectorAll("#nav button").forEach(function (b) { b.onclick = function () { navigate(b.getAttribute("data-view")); }; });
function navigate(v) {
  S.view = v;
  VIEWS.forEach(function (n) { $("view-" + n).classList.toggle("active", n === v); });
  document.querySelectorAll("#nav button").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-view") === v); });
  window.scrollTo(0, 0); render();
}
function render() {
  if (!S.user) { return; }
  if (S.view === "dashboard") { loadDashboard(); }
  if (S.view === "add") { renderResult(); }
  if (S.view === "transactions") { loadTx(true); }
  if (S.view === "model") { loadModel(); }
}
var noteClosed = "";
function showNote(review, count) {
  var key = review + ":" + count;
  var text = review ? review + (review === 1 ? " transaction needs" : " transactions need") + " your review"
    : count ? "All clear: nothing needs review" : "Welcome! Add or import a transaction to get started";
  $("noteText").textContent = text;
  $("noteAct").textContent = review ? "Review now" : "Add transaction";
  $("noteBar").classList.toggle("warn", !!review);
  $("noteBar").classList.toggle("hidden", noteClosed === key);
  $("noteClose").onclick = function () { noteClosed = key; $("noteBar").classList.add("hidden"); };
  $("noteAct").onclick = function () { document.querySelector('#nav [data-view="' + (review ? "transactions" : "add") + '"]').click(); };
}
function refreshBadge() {
  api("/api/summary").then(function (s) { showNote(s.kpis.review, s.kpis.count); var n = s.kpis.review; var b = $("navCount"); b.textContent = n; b.classList.toggle("hidden", !n); });
}

/* ============ dashboard ============ */
function applyPreset(p, silent) {
  var t = new Date(), from = "", to = "";
  if (p === "month") { from = iso(new Date(t.getFullYear(), t.getMonth(), 1)); }
  else if (p === "30" || p === "90") { var d = new Date(); d.setDate(d.getDate() - Number(p)); from = iso(d); }
  else if (p === "year") { from = t.getFullYear() + "-01-01"; }
  if (p !== "all") { to = iso(t); }
  S.preset = p; S.from = from; S.to = to; $("dFrom").value = from; $("dTo").value = to;
  document.querySelectorAll("#presets .chip").forEach(function (c) { c.classList.toggle("active", c.getAttribute("data-p") === p); });
  if (!silent) { loadDashboard(); }
}
document.querySelectorAll("#presets .chip").forEach(function (c) { c.onclick = function () { applyPreset(c.getAttribute("data-p")); }; });
["dFrom", "dTo"].forEach(function (id) {
  $(id).onchange = function () {
    S.from = $("dFrom").value; S.to = $("dTo").value; S.preset = "custom";
    document.querySelectorAll("#presets .chip").forEach(function (c) { c.classList.remove("active"); });
    loadDashboard();
  };
});

function loadDashboard() {
  $("dashBody").innerHTML = '<div class="card empty">Loading…</div>';
  Promise.all([api("/api/summary?" + qs({ from: S.from, to: S.to })), api("/api/transactions?" + qs({ from: S.from, to: S.to, limit: 6 })), api("/api/summary")])
    .then(function (r) { renderDashboard(r[0], r[1].items, r[2]); })
    .catch(function (e) { if (e.status !== 401) { $("dashBody").innerHTML = '<div class="card empty">' + esc(e.message) + "</div>"; } });
}

function renderDashboard(sum, recent, all) {
  showNote(all.kpis.review, all.kpis.count);
  var nb = $("navCount"); nb.textContent = all.kpis.review; nb.classList.toggle("hidden", !all.kpis.review);
  if (all.kpis.count === 0) {
    show("banner", false); $("banner").innerHTML = "";
    $("dashBody").innerHTML = '<div class="card empty"><div class="big">🔎</div><b>No transactions yet</b>Add one yourself, import a CSV, or load sample data to see the dashboard.' +
      '<div><button class="btn primary" id="demoBtn">Load sample data</button> <button class="btn ghost" id="goAdd">Add a transaction</button></div></div>';
    $("demoBtn").onclick = function () { this.disabled = true; api("/api/demo", { method: "POST" }).then(function (r) { toast("Loaded " + r.imported + " sample transactions"); loadDashboard(); }); };
    $("goAdd").onclick = function () { navigate("add"); };
    return;
  }
  var k = sum.kpis, cats = sum.by_category.filter(function (c) { return c.category !== REVIEW && c.total > 0; });
  var top = cats.length ? cats[0] : null;
  $("banner").innerHTML = all.kpis.review ? '<div class="banner"><span style="font-size:22px">⚠️</span><div class="grow"><b>' + all.kpis.review + " transaction" + (all.kpis.review > 1 ? "s" : "") +
    ' need your review</b><span>The AI was not sure, or the amount was unusual. Pick the right category.</span></div><button class="btn primary" id="revNow">Review now</button></div>' : "";
  if (all.kpis.review) { $("revNow").onclick = function () { $("tStatus").value = "review"; $("tCat").value = ""; $("tQ").value = ""; $("tFrom").value = ""; $("tTo").value = ""; navigate("transactions"); }; }

  var strip = '<div class="strip">' +
    '<div><div class="l">Net spending</div><div class="v">' + money(k.net) + '</div><div class="s">refunds already subtracted</div></div>' +
    '<div><div class="l">Top category</div><div class="v">' + (top ? st(top.category)[0] + " " + esc(top.category) : "–") + '</div><div class="s">' + (top ? money(top.total) : "") + '</div></div>' +
    '<div><div class="l">Refunds</div><div class="v">' + money(k.refunds) + '</div><div class="s">money returned</div></div>' +
    '<div><div class="l">Transactions</div><div class="v">' + k.count + '</div><div class="s">in this period</div></div>' +
    '<div class="click" id="kRev"><div class="l">Needs review</div><div class="v">' + k.review + '</div><div class="s">' + (k.review ? "click to review" : "all clear") + '</div></div></div>';

  var pos = sum.by_category.filter(function (c) { return c.total > 0; }), tot = pos.reduce(function (a, c) { return a + c.total; }, 0) || 1,
    biggest = pos.length ? pos[0].total : 1;
  var bars = pos.map(function (c) {
    var s = st(c.category);
    return '<div class="barrow"><span>' + s[0] + " " + esc(c.category) + '</span><span class="trk"><i style="width:' + (c.total / biggest * 100).toFixed(1) + "%;background:" + s[1] + '"></i></span>' +
      '<span class="am">' + money(c.total) + " <small>" + Math.round(c.total / tot * 100) + "%</small></span></div>";
  }).join("") || '<div class="empty">No spending in this period.</div>';

  var recentHtml = recent.map(rowItem).join("") || '<div class="empty">No transactions in this period.</div>';
  $("dashBody").innerHTML = strip +
    '<div class="charts"><div class="card"><h3>Spending by category</h3><div class="sub">Share of total spending</div>' + bars + "</div>" +
    '<div class="card"><h3>Monthly spending by category</h3><div class="sub">Category and month totals (refunds excluded from bars)</div>' + monthly(sum.by_month) + "</div></div>" +
    '<div class="card"><h3>Latest transactions</h3><div class="sub">Most recent in this period</div>' + recentHtml + "</div>";
  $("kRev").onclick = function () { if (k.review) { $("revNow") ? $("revNow").click() : null; } };
}

function rowItem(r) {
  var s = st(r.category), neg = r.amount < 0;
  return '<div class="li"><div class="av" style="background:' + rgba(s[1], 0.16) + '">' + s[0] + '</div><div class="t"><b>' + esc(r.merchant || r.description || "(no text)") +
    "</b><span>" + fmtDate(r.date) + " · " + esc(r.category) + (neg ? " · refund" : "") + '</span></div><div class="a ' + (neg ? "neg" : "") + '">' + money(r.amount) + "</div></div>";
}

function niceMax(v) { if (v <= 0) { return 1; } var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
function monthly(rows) {
  var months = [], by = {}, present = {};
  rows.forEach(function (r) { if (months.indexOf(r.month) < 0) { months.push(r.month); } by[r.month] = by[r.month] || {}; by[r.month][r.category] = r.total; if (r.total > 0) { present[r.category] = 1; } });
  months.sort();
  if (!months.length) { return '<div class="empty">No data.</div>'; }
  var order = LIST.concat([REVIEW]).filter(function (c) { return present[c]; });
  var W = 660, H = 290, L = 50, B = 34, T = 10, R = 8, pw = W - L - R, ph = H - T - B;
  var totals = months.map(function (m) { return order.reduce(function (a, c) { return a + Math.max(by[m][c] || 0, 0); }, 0); });
  var max = niceMax(Math.max.apply(null, totals)), bw = Math.min(pw / months.length * 0.62, 46), svg = "";
  for (var i = 0; i <= 4; i++) {
    var y = T + ph - ph * i / 4;
    svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="var(--border)"/><text x="' + (L - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + short(max * i / 4) + "</text>";
  }
  months.forEach(function (m, idx) {
    var cx = L + pw / months.length * (idx + 0.5), acc = 0;
    order.forEach(function (c) {
      var v = Math.max(by[m][c] || 0, 0); if (!v) { return; }
      var h = v / max * ph, y0 = T + ph - acc - h; acc += h;
      svg += '<rect x="' + (cx - bw / 2) + '" y="' + y0 + '" width="' + bw + '" height="' + Math.max(h, 0.5) + '" fill="' + st(c)[1] + '"><title>' + esc(c) + " · " + m + ": " + money(v) + "</title></rect>";
    });
    if (months.length <= 12 || idx % 2 === 0) {
      var d = new Date(m + "-01T00:00:00");
      svg += '<text x="' + cx + '" y="' + (H - 12) + '" text-anchor="middle">' + d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }) + "</text>";
    }
  });
  var legend = order.map(function (c) { return '<span><i style="background:' + st(c)[1] + '"></i>' + esc(c) + "</span>"; }).join("");
  return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Monthly spending by category">' + svg + '</svg><div class="legend">' + legend + "</div>";
}

/* ============ add transaction ============ */
$("fDate").value = today();
$("examples").innerHTML = EXAMPLES.map(function (x, i) {
  return '<button class="chip" data-ex="' + i + '">' + esc(x[0] || "(no text)") + " · " + x[2] + "</button>";
}).join("");
document.querySelectorAll("[data-ex]").forEach(function (b) {
  b.onclick = function () { var x = EXAMPLES[+b.getAttribute("data-ex")]; $("fMerchant").value = x[0]; $("fDesc").value = x[1]; $("fAmt").value = x[2]; addTx(); };
});
function addErr(m) { var e = $("addError"); if (m) { e.textContent = m; e.classList.remove("hidden"); } else { e.classList.add("hidden"); } }
var adding = false;
function addTx() {
  if (adding) { return; }   // ignore double clicks and repeated Enter
  addErr("");
  var amt = $("fAmt").value.trim();
  if (amt === "" || isNaN(Number(amt))) { return addErr("Please enter the amount as a number."); }
  adding = true; adding = true; $("addBtn").disabled = true;
  api("/api/transactions", { method: "POST", body: { date: $("fDate").value || today(), merchant: $("fMerchant").value, description: $("fDesc").value, amount: Number(amt) } })
    .then(function (r) {
      S.last = r; $("fMerchant").value = ""; $("fDesc").value = ""; $("fAmt").value = "";
      renderResult(); refreshBadge(); toast(r.status === "review" ? "Saved. This one needs your review." : "Saved as " + r.category);
    })
    .catch(function (e) { addErr(e.message); })
    .then(function () { setTimeout(function () { adding = false; $("addBtn").disabled = false; }, 1000); });
}
$("addBtn").onclick = addTx;
["fMerchant", "fDesc", "fAmt"].forEach(function (id) { $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") { addTx(); } }); });

function ring(conf, color) {
  var C = 2 * Math.PI * 34;
  return '<svg width="84" height="84" viewBox="0 0 84 84"><circle cx="42" cy="42" r="34" fill="none" stroke="var(--surface2)" stroke-width="9"/><circle cx="42" cy="42" r="34" fill="none" stroke="' + color +
    '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + (C * (1 - conf)).toFixed(1) + '"/></svg>';
}
function catOptions(selected, withBlank) {
  return (withBlank ? '<option value="">Choose a category…</option>' : "") + LIST.map(function (c) { return '<option value="' + esc(c) + '"' + (c === selected ? " selected" : "") + ">" + CATS[c][0] + " " + esc(c) + "</option>"; }).join("");
}
function renderResult() {
  var r = S.last, box = $("result");
  if (!r) { box.innerHTML = '<div class="empty"><div class="big">🤖</div><b>Your result appears here</b>Enter a transaction and press “Categorize &amp; save”.</div>'; return; }
  var s = st(r.category), review = r.status === "review", corrected = r.status === "corrected";
  var top = (r.top || []).map(function (t) {
    return '<div class="r"><span>' + st(t.c)[0] + " " + esc(t.c) + '</span><span class="trk"><i style="width:' + Math.round(t.p * 100) + "%;background:" + st(t.c)[1] + '"></i></span><span class="pc">' + Math.round(t.p * 100) + "%</span></div>";
  }).join("");
  box.innerHTML = '<h3>Result</h3><div class="sub">Saved to your transactions</div><div class="res-top"><div class="ring">' + ring(r.confidence, s[1]) + "<span>" + Math.round(r.confidence * 100) + "%</span></div><div>" +
    '<div class="res-cat" style="color:' + s[1] + '">' + s[0] + " " + esc(r.category) + "</div>" +
    '<span class="badge ' + (review ? "warn" : "ok") + '">' + (review ? "Needs review" : corrected ? "Corrected by you" : "Auto-categorized") + "</span>" +
    (r.amount < 0 ? ' <span class="badge ok">Refund</span>' : "") + "</div></div>" +
    '<div class="res-line">' + esc(r.merchant || "(no merchant)") + " · " + esc(r.description || "(no description)") + " · <b>" + money(r.amount) + "</b> · " + fmtDate(r.date) + "</div>" +
    (review && r.reason ? '<p class="muted" style="margin:0 0 6px;font-size:13.5px">Why: ' + esc(r.reason) + ".</p>" : "") +
    (r.amount < 0 ? '<p class="muted" style="margin:0 0 6px;font-size:13.5px">Refunds reduce your category totals.</p>' : "") +
    '<div class="bars"><div class="muted tiny" style="margin-top:8px">Top 3 possibilities (the model’s own guess)</div>' + top + "</div>" +
    '<div class="fix ' + (review ? "warn" : "") + '"><p>' + (review ? "Choose the correct category:" : "Not right? Correct it:") + '</p><select class="in" id="fixSel" style="width:100%">' + catOptions(review ? "" : r.category, review) + "</select></div>";
  $("fixSel").onchange = function () {
    var v = this.value; if (!v) { return; }
    api("/api/transactions/" + r.id, { method: "PATCH", body: { category: v } }).then(function () {
      S.last.category = v; S.last.status = "corrected"; renderResult(); refreshBadge(); toast("Saved as " + v);
    }).catch(function (e) { toast(e.message); });
  };
}

/* ============ transactions ============ */
$("tCat").innerHTML = '<option value="">All categories</option><option value="' + REVIEW + '">⚠️ Needs review</option>' +
  LIST.map(function (c) { return '<option value="' + esc(c) + '">' + CATS[c][0] + " " + esc(c) + "</option>"; }).join("");
var timer;
["tCat", "tStatus", "tFrom", "tTo"].forEach(function (id) { $(id).onchange = function () { loadTx(true); }; });
$("tQ").oninput = function () { clearTimeout(timer); timer = setTimeout(function () { loadTx(true); }, 250); };
function txQuery(extra) {
  return qs(Object.assign({ q: $("tQ").value.trim(), category: $("tCat").value, status: $("tStatus").value, from: $("tFrom").value, to: $("tTo").value }, extra || {}));
}
function loadTx(reset) {
  if (reset) { S.tx = []; }
  api("/api/transactions?" + txQuery({ limit: 50, offset: S.tx.length })).then(function (r) {
    S.tx = S.tx.concat(r.items); S.txTotal = r.total; renderTx();
  }).catch(function (e) { if (e.status !== 401) { $("txBox").innerHTML = '<div class="empty">' + esc(e.message) + "</div>"; } });
}
function renderTx() {
  if (!S.tx.length) { $("txBox").innerHTML = '<div class="empty"><div class="big">🔍</div><b>No transactions found</b>Try different filters, or add and import some.</div>'; return; }
  var rows = S.tx.map(function (r) {
    var rev = r.status === "review", neg = r.amount < 0, s = st(r.category);
    var sel = '<select class="cat-sel ' + (rev ? "rev" : "") + '" data-fix="' + r.id + '"' + (rev ? "" : ' style="border-color:' + s[1] + '"') + ">" + catOptions(rev ? "" : r.category, rev) + "</select>" +
      (r.status === "corrected" ? ' <span class="muted" title="Corrected by you">✎</span>' : "");
    return "<tr><td style=\"white-space:nowrap\">" + fmtDate(r.date) + '</td><td class="dsc"><b>' + esc(r.merchant || r.description || "(no text)") + "</b><span>" +
      (rev && r.reason ? "⚠️ " + esc(r.reason) : esc(r.merchant ? r.description : "")) + "</span></td><td>" + sel + '</td><td><span class="cbar"><i><b style="width:' +
      Math.round(r.confidence * 100) + "%;background:" + (r.confidence >= 0.6 ? "var(--good)" : "var(--accent)") + '"></b></i>' + Math.round(r.confidence * 100) + '%</span></td><td class="num" style="font-weight:700' +
      (neg ? ";color:var(--good)" : "") + '">' + money(r.amount) + (neg ? " <small>refund</small>" : "") + '</td><td><button class="x" data-del="' + r.id + '" title="Delete" aria-label="Delete">✕</button></td></tr>';
  }).join("");
  var more = S.tx.length < S.txTotal ? '<div class="pager"><button class="btn ghost" id="more">Load more (' + (S.txTotal - S.tx.length) + " remaining)</button></div>" : "";
  $("txBox").innerHTML = '<div class="tw"><table><thead><tr><th>Date</th><th>Merchant &amp; description</th><th>Category</th><th>Confidence</th><th class="num">Amount</th><th></th></tr></thead><tbody>' + rows +
    "</tbody></table></div>" + '<div class="pager muted tiny" style="border-top:1px solid var(--border)">Showing ' + S.tx.length + " of " + S.txTotal + "</div>" + more;
  if ($("more")) { $("more").onclick = function () { loadTx(false); }; }
  document.querySelectorAll("[data-fix]").forEach(function (sel) {
    sel.onchange = function () {
      var id = sel.getAttribute("data-fix"), v = sel.value; if (!v) { return; }
      api("/api/transactions/" + id, { method: "PATCH", body: { category: v } }).then(function () { toast("Saved as " + v); refreshBadge(); loadTxKeep(); }).catch(function (e) { toast(e.message); });
    };
  });
  document.querySelectorAll("[data-del]").forEach(function (b) {
    b.onclick = function () {
      if (b.getAttribute("data-armed") !== "1") { b.setAttribute("data-armed", "1"); b.textContent = "Delete?"; setTimeout(function () { b.removeAttribute("data-armed"); b.textContent = "✕"; }, 3000); return; }
      api("/api/transactions/" + b.getAttribute("data-del"), { method: "DELETE" }).then(function () { toast("Deleted"); refreshBadge(); loadTxKeep(); });
    };
  });
}
function loadTxKeep() { var n = Math.max(S.tx.length, 50); S.tx = []; api("/api/transactions?" + txQuery({ limit: n, offset: 0 })).then(function (r) { S.tx = r.items; S.txTotal = r.total; renderTx(); }); }
$("exportBtn").onclick = function () { window.location = "/api/export?" + txQuery(); };

/* ============ import ============ */
var drop = $("drop"), file = $("file");
drop.onclick = function () { file.click(); };
["dragenter", "dragover"].forEach(function (e) { drop.addEventListener(e, function (ev) { ev.preventDefault(); drop.classList.add("over"); }); });
["dragleave", "drop"].forEach(function (e) { drop.addEventListener(e, function (ev) { ev.preventDefault(); drop.classList.remove("over"); }); });
drop.addEventListener("drop", function (ev) { if (ev.dataTransfer.files[0]) { readFile(ev.dataTransfer.files[0]); } });
file.onchange = function () { if (file.files[0]) { readFile(file.files[0]); } file.value = ""; };
function readFile(f) { var rd = new FileReader(); rd.onload = function () { prepareImport(String(rd.result), f.name); }; rd.readAsText(f); }
function parseCSV(text) {
  var rows = [], row = [], cell = "", q = false; text = text.replace(/^\uFEFF/, "");
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else { q = false; } } else { cell += ch; } }
    else if (ch === '"') { q = true; }
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") { i++; } row.push(cell); cell = ""; if (row.some(function (c) { return c.trim() !== ""; })) { rows.push(row); } row = []; }
    else { cell += ch; }
  }
  row.push(cell); if (row.some(function (c) { return c.trim() !== ""; })) { rows.push(row); }
  return rows;
}
function findCol(h, keys) {
  var low = h.map(function (x) { return x.trim().toLowerCase(); });
  for (var a = 0; a < keys.length; a++) { var i = low.indexOf(keys[a]); if (i > -1) { return i; } }
  for (var b = 0; b < keys.length; b++) { for (var j = 0; j < low.length; j++) { if (low[j].indexOf(keys[b]) > -1) { return j; } } }
  return -1;
}
function parseAmt(v) {
  var s = String(v == null ? "" : v).toLowerCase().replace(/rs\.?|pkr|usd|eur|gbp|aed|\$|€|£|,|\s/g, "");
  if (/^\(.*\)$/.test(s)) { s = "-" + s.slice(1, -1); }
  return s === "" ? "" : s;
}
function normDate(v) {
  v = String(v || "").trim(); var m; if (!v) { return ""; }
  if ((m = v.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/))) { return m[1] + "-" + pad(m[2]) + "-" + pad(m[3]); }
  if ((m = v.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/))) { return m[3] + "-" + pad(m[2]) + "-" + pad(m[1]); }
  return v;
}
function prepareImport(text, name) {
  var rows = parseCSV(text), box = $("importBox");
  if (rows.length < 2) { box.innerHTML = '<div class="empty"><div class="big">😕</div><b>That file looks empty</b>It needs a header row and at least one transaction.</div>'; return; }
  var h = rows[0], di = findCol(h, ["description", "details", "narration", "particulars", "memo", "remarks", "transaction"]),
    mi = findCol(h, ["merchant", "payee", "vendor", "name"]), ai = findCol(h, ["amount", "debit", "withdrawal", "value", "amt"]), ti = findCol(h, ["date", "posted", "time"]);
  if (di < 0 && mi < 0) { box.innerHTML = '<div class="empty"><div class="big">😕</div><b>No description or merchant column</b>Add a header such as <b>description</b> and try again.</div>'; return; }
  if (ai < 0) { box.innerHTML = '<div class="empty"><div class="big">😕</div><b>No amount column</b>Add a header such as <b>amount</b> and try again.</div>'; return; }
  var data = rows.slice(1).map(function (r) {
    return { date: ti > -1 ? normDate(r[ti]) : "", merchant: mi > -1 ? (r[mi] || "") : "", description: di > -1 ? (r[di] || "") : "", amount: parseAmt(r[ai]) };
  });
  S.pending = data;
  var prev = data.slice(0, 5).map(function (r) { return "<tr><td>" + esc(r.date || "today") + "</td><td>" + esc(r.merchant) + "</td><td>" + esc(r.description) + '</td><td class="num">' + esc(r.amount) + "</td></tr>"; }).join("");
  box.innerHTML = "<h3>Ready to import</h3><div class=\"sub\">" + esc(name) + " · " + data.length + ' rows found</div><div class="tw"><table><thead><tr><th>Date</th><th>Merchant</th><th>Description</th><th class="num">Amount</th></tr></thead><tbody>' + prev +
    '</tbody></table></div><p class="tiny muted">First 5 rows shown. Each row is checked for a valid date and amount.</p><div style="display:flex;gap:10px"><button class="btn primary" id="doImport">Import &amp; categorize ' + data.length +
    ' rows</button><button class="btn ghost" id="cancelImport">Cancel</button></div>';
  $("cancelImport").onclick = function () { S.pending = null; box.innerHTML = ""; };
  $("doImport").onclick = function () {
    this.disabled = true; this.textContent = "Working…";
    api("/api/transactions/import", { method: "POST", body: { rows: S.pending } }).then(function (r) {
      S.pending = null; refreshBadge();
      var errs = r.errors.length ? '<ul class="errlist">' + r.errors.slice(0, 8).map(function (e) { return "<li>Row " + e.row + ": " + esc(e.error) + "</li>"; }).join("") + "</ul>" : "";
      box.innerHTML = "<h3>✅ Import finished</h3><div class=\"sub\">" + esc(name) + '</div><div class="sum3"><div><b>' + r.imported + '</b><span>imported</span></div><div><b style="color:var(--accent)">' + r.needs_review +
        '</b><span>need review</span></div><div><b style="color:var(--bad)">' + r.error_count + "</b><span>rows skipped</span></div></div>" + errs +
        '<div style="display:flex;gap:10px;margin-top:14px"><button class="btn primary" id="toTx">View transactions</button><button class="btn ghost" id="toDash">Open dashboard</button></div>';
      $("toTx").onclick = function () { $("tStatus").value = ""; navigate("transactions"); }; $("toDash").onclick = function () { navigate("dashboard"); };
    }).catch(function (e) { box.innerHTML = '<div class="error">' + esc(e.message) + "</div>"; });
  };
}
$("sampleBtn").onclick = function () {
  var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: "text/csv" })); a.download = "sample_transactions.csv";
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
};

/* ============ model page ============ */
function loadModel() {
  $("modelBody").innerHTML = '<div class="card empty">Loading…</div>';
  api("/api/model-info").then(renderModel).catch(function (e) { $("modelBody").innerHTML = '<div class="card empty">' + esc(e.message) + "</div>"; });
}
function renderModel(m) {
  var d = m.dataset, o = m.overall, t6 = m.thresholds.filter(function (x) { return x.t === 0.6; })[0] || m.thresholds[0];
  var cc = Object.keys(d.class_counts).map(function (k) { return [k, d.class_counts[k]]; }).sort(function (a, b) { return b[1] - a[1]; }), mx = cc[0][1];
  var dist = cc.map(function (x) { return '<div class="barrow"><span>' + st(x[0])[0] + " " + esc(x[0]) + '</span><span class="trk"><i style="width:' + (x[1] / mx * 100) + "%;background:" + st(x[0])[1] + '"></i></span><span class="am">' + x[1] + "</span></div>"; }).join("");
  var cmp = m.comparison.map(function (c) { return "<tr><td>" + esc(c.model) + '</td><td class="num">' + pct(c.accuracy) + '</td><td class="num">' + pct(c.macro_f1) + "</td></tr>"; }).join("");
  var pc = m.per_class.map(function (c) { return "<tr><td>" + st(c.category)[0] + " " + esc(c.category) + '</td><td class="num">' + c.precision.toFixed(2) + '</td><td class="num">' + c.recall.toFixed(2) + '</td><td class="num"><span class="f1bar" style="width:' + Math.round(c.f1 * 60) + 'px"></span>' + c.f1.toFixed(2) + '</td><td class="num">' + c.support + "</td></tr>"; }).join("");
  var th = m.thresholds.map(function (x) { return "<tr" + (x.t === 0.6 ? ' style="font-weight:700"' : "") + "><td>" + x.t.toFixed(1) + '</td><td class="num">' + pct(x.auto_pct) + '</td><td class="num">' + pct(x.accuracy) + '</td><td class="num">' + pct(1 - x.auto_pct) + "</td></tr>"; }).join("");
  var rb = m.robustness.map(function (r) { return "<tr><td>" + esc(r.test) + '<br><span class="muted tiny">' + esc(r.note) + '</span></td><td class="num">' + pct(r.model_accuracy) + '</td><td class="num">' + pct(r.auto_pct) + '</td><td class="num">' + (r.auto_accuracy == null ? "n/a" : pct(r.auto_accuracy)) + "</td></tr>"; }).join("");
  var L = m.confusion.labels, M = m.confusion.matrix, n = L.length, heat = '<div class="heat" style="grid-template-columns:120px repeat(' + n + ',1fr)"><div></div>';
  L.forEach(function (l) { heat += '<div class="h" title="' + esc(l) + '">' + esc(l.split(" ")[0]) + "</div>"; });
  M.forEach(function (row, i) {
    var sum = row.reduce(function (a, b) { return a + b; }, 0) || 1; heat += '<div class="rl">' + esc(L[i]) + "</div>";
    row.forEach(function (v, j) { heat += '<div class="c" style="background:rgba(15,118,110,' + (v / sum * 0.85 + (v ? 0.05 : 0)).toFixed(2) + ');' + (i === j ? "font-weight:700" : "") + '" title="actual ' + esc(L[i]) + " → predicted " + esc(L[j]) + '">' + (v || "·") + "</div>"; });
  });
  heat += "</div>";
  $("modelBody").innerHTML =
    '<div class="stat3"><div class="card"><div class="v">' + pct(o.accuracy) + '</div><div class="l">Accuracy on unseen merchants</div></div><div class="card"><div class="v">' + pct(o.macro_f1) +
    '</div><div class="l">Macro-F1 (all classes equal)</div></div><div class="card"><div class="v">' + pct(t6.auto_pct) + '</div><div class="l">Labelled automatically at 0.6</div></div><div class="card"><div class="v">' + pct(t6.accuracy) +
    '</div><div class="l">Accuracy of those</div></div></div>' +
    '<div class="card"><h3>How it works</h3><div class="sub">From a messy statement line to a category</div><div class="steps">' +
    '<div class="step"><div class="n">1</div><b>Clean &amp; mask</b><span>Lowercase, drop banking words and digits, hide account numbers</span></div>' +
    '<div class="step"><div class="n">2</div><b>Features</b><span>TF-IDF on character n-grams (survives typos) plus amount, refund flag and day of month</span></div>' +
    '<div class="step"><div class="n">3</div><b>Classifier</b><span>Logistic Regression with balanced class weights</span></div>' +
    '<div class="step"><div class="n">4</div><b>Safety rules</b><span>Below 60% confidence, unusual amount or no text: “Needs review”</span></div></div></div>' +
    '<div class="two-col"><div class="card"><h3>The data</h3><div class="sub"><b>Synthetic</b>: fictional merchants, amounts and dates. ' + d.rows + " rows from " + d.merchants + ' merchants. Merchant-disjoint split: ' + d.train_merchants + " train / " + d.test_merchants +
    " test merchants. Missing merchant text: " + pct(d.missing_merchant_pct) + "; refunds: " + pct(d.refund_pct) + ".</div>" + dist + "</div>" +
    '<div class="card"><h3>Model comparison</h3><div class="sub">Same held-out unseen merchants</div><table><thead><tr><th>Model</th><th class="num">Accuracy</th><th class="num">Macro-F1</th></tr></thead><tbody>' + cmp + "</tbody></table>" +
    '<h3 style="margin-top:22px">Rules the app applies</h3><ul class="rules" style="margin-top:10px"><li>No merchant and no description: <b>Needs review</b></li><li>Amount above ' + money(m.rules.unusual_amount) + ": <b>Needs review</b></li><li>Confidence below " + pct(m.rules.threshold) + ": <b>Needs review</b></li><li>Negative amount = refund, subtracted from category totals</li></ul></div></div>" +
    '<div class="card"><h3>Per-class results</h3><div class="sub">Precision, recall and F1 on unseen merchants</div><div class="tw"><table><thead><tr><th>Category</th><th class="num">Precision</th><th class="num">Recall</th><th class="num">F1</th><th class="num">Support</th></tr></thead><tbody>' + pc + "</tbody></table></div></div>" +
    '<div class="card"><h3>Confusion matrix</h3><div class="sub">Rows = actual category, columns = predicted. The diagonal is correct.</div><div class="tw">' + heat + "</div></div>" +
    '<div class="two-col"><div class="card"><h3>Confidence threshold</h3><div class="sub">Confidence only. The app also sends unusual amounts and empty text to review.</div><table><thead><tr><th>Threshold</th><th class="num">Auto-labelled</th><th class="num">Accuracy of those</th><th class="num">To review</th></tr></thead><tbody>' + th + "</tbody></table></div>" +
    '<div class="card"><h3>Robustness tests</h3><div class="sub">Model alone vs. what the app labels by itself</div><table><thead><tr><th>Test</th><th class="num">Model</th><th class="num">Auto</th><th class="num">Auto acc.</th></tr></thead><tbody>' + rb + "</tbody></table></div></div>" +
    '<div class="card"><h3>Limitations</h3><ul class="rules" style="margin-top:10px"><li>Trained and tested on <b>synthetic</b> data; real bank statements would likely score lower.</li><li>When amounts are far from normal, the model gets less reliable (see the amount test), which is why large amounts are flagged.</li><li>Only 10 categories: things like cash withdrawals or transfers do not fit and may be mislabelled.</li><li>Your corrections are saved for your account but do <b>not</b> retrain the model.</li><li>Brand-new, invented merchant names with no hint words are the hardest case.</li></ul></div>';
}

/* ============ start ============ */
applyTheme(); setAuthMode("login");
api("/api/auth/me").then(function (r) { enter(r.username); }).catch(function () { showAuth(); });
})();
