import { icon } from './icons.js';
import {
  computeStudent, classStats, neededToPass, validateConfig, DEFAULT_SCALE, round2, isBlank, toNum,
} from './grading.js';

// ============================================================================
// Utilities
// ============================================================================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? '—' : Number(n).toFixed(d));
const pct = (n) => (n === null || n === undefined ? '—' : `${Math.round(n * 100)}%`);
const initials = (name) => String(name || '?').replace(/,/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const uid = () => Math.random().toString(36).slice(2, 8);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const gradeClass = (eq) => (eq === null || eq === undefined ? 'gx' : eq <= 1.5 ? 'g1' : eq <= 2.5 ? 'g2' : eq <= 3 ? 'g3' : 'g5');
const STATUS_LABEL = { passed: 'Passed', failed: 'Failed', 'on-track': 'On track', 'at-risk': 'At risk', empty: 'No grades' };
const COLORS = ['#e11d2a', '#ea580c', '#d97706', '#16a34a', '#0d9488', '#2563eb', '#7c3aed', '#db2777', '#44403c'];
const timeAgo = (iso) => {
  const d = new Date(iso.replace(' ', 'T') + 'Z');
  const s = (Date.now() - d) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
};
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const shade = (hex, amt) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, '0')).join('')}`;
};
const heroBg = (c) => `linear-gradient(135deg, ${c} 0%, ${shade(c, -0.18)} 100%)`;

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
  if (opts.body instanceof Blob || opts.body instanceof ArrayBuffer) init.body = opts.body;
  else if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  const res = await fetch('/api' + path, init);
  if (res.status === 401 && path !== '/login' && path !== '/me') { state.user = null; navigate('/login'); throw new Error('Session expired.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed.'), { data });
  return data;
}

function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === 'ok' ? 'checkCircle' : 'alert')}<span>${esc(msg)}</span>`;
  $('#toasts').append(el);
  setTimeout(() => { el.style.transition = 'opacity .3s, transform .3s'; el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; }, 3200);
  setTimeout(() => el.remove(), 3600);
}

function setBusy(btn, busy) {
  if (!btn) return;
  if (busy) { btn.dataset.html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>'; }
  else { btn.disabled = false; if (btn.dataset.html) btn.innerHTML = btn.dataset.html; }
}

// ============================================================================
// State & routing
// ============================================================================
const state = { user: null, weakPassword: false, classes: [], charts: [] };

function navigate(path, replace = false) {
  if (location.pathname !== path) history[replace ? 'replaceState' : 'pushState']({}, '', path);
  route();
}
window.addEventListener('popstate', () => route());
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/"]');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || a.hasAttribute('download')) return;
  e.preventDefault();
  navigate(a.getAttribute('href'));
});

function destroyCharts() { state.charts.forEach((c) => c.destroy()); state.charts = []; }

async function route() {
  closeOverlays();
  destroyCharts();
  const path = location.pathname;
  if (!state.user) {
    try { const me = await api('/me'); state.user = me.user; state.weakPassword = me.weakPassword; } catch { /* not signed in */ }
  }
  if (!state.user) { if (path !== '/login') history.replaceState({}, '', '/login'); return renderLogin(); }
  if (path === '/login') return navigate('/', true);

  let m;
  if ((m = path.match(/^\/classes\/(\d+)\/print$/))) return renderPrint(Number(m[1]));
  await loadClasses();
  if (path === '/' || path === '') return shell(renderDashboard, { nav: 'home' });
  if (path === '/classes') return shell(renderClasses, { nav: 'classes' });
  if ((m = path.match(/^\/classes\/(\d+)(?:\/(insights|scheme))?$/))) return shell((el) => renderClass(el, Number(m[1]), m[2] || 'sheet'), { nav: 'class-' + m[1] });
  if (path === '/users') return shell(renderUsers, { nav: 'users' });
  if (path === '/settings') return shell(renderSettings, { nav: 'settings' });
  shell((el) => { el.innerHTML = `<div class="page"><div class="empty-state">${icon('alert')}<b>Page not found</b><a class="btn" href="/">Go to dashboard</a></div></div>`; }, {});
}

async function loadClasses() {
  const { classes } = await api('/classes');
  state.classes = classes;
}

// ============================================================================
// Login
// ============================================================================
function helmetSVG() {
  return `<svg viewBox="0 0 320 360" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="hm" x1="0" x2="1"><stop offset="0" stop-color="#f5f5f4"/><stop offset=".5" stop-color="#ffffff"/><stop offset="1" stop-color="#d6d3d1"/></linearGradient>
    <linearGradient id="cr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3b47"/><stop offset="1" stop-color="#a50e1c"/></linearGradient>
    <linearGradient id="sh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#f5f5f4"/><stop offset=".5" stop-color="#e7e5e4"/><stop offset="1" stop-color="#d6d3d1"/></linearGradient>
  </defs>
  <path d="M74 176C74 34 246 34 246 176h-18C228 72 92 72 92 176Z" fill="url(#cr)"/>
  <g stroke="#7f0a16" stroke-width="2.2" opacity=".4" fill="none">${Array.from({ length: 17 }, (_, i) => { const a = Math.PI * (0.06 + i * 0.055); const r1 = 70, r2 = 84; return `<line x1="${(160 - Math.cos(a) * r1).toFixed(1)}" y1="${(150 - Math.sin(a) * r1 * 1.08).toFixed(1)}" x2="${(160 - Math.cos(a) * r2).toFixed(1)}" y2="${(150 - Math.sin(a) * r2 * 1.12).toFixed(1)}"/>`; }).join('')}</g>
  <path d="M96 196c0-64 28-100 64-100s64 36 64 100v58c0 16-10 26-24 32l-16 6v-52c-16-8-32-8-48 0v52l-16-6c-14-6-24-16-24-32Z" fill="url(#hm)" stroke="#a8a29e" stroke-width="2"/>
  <path d="M154 100v86h12v-86" fill="#e7e5e4" stroke="#a8a29e" stroke-width="1.5"/>
  <path d="M108 186c12-14 30-16 44-8v14c-14-4-30-2-44 8Z" fill="#292524"/>
  <path d="M212 186c-12-14-30-16-44-8v14c14-4 30-2 44 8Z" fill="#292524"/>
  <path d="M60 226 160 198l100 28v54c0 40-40 70-100 90-60-20-100-50-100-90Z" fill="url(#sh)" stroke="#c8102e" stroke-width="10" stroke-linejoin="round"/>
  <path d="M160 198v172" stroke="#d6d3d1" stroke-width="1.5" opacity=".6"/>
  <g transform="translate(160 286) scale(2.7) translate(-50 -48)" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M60 34H42a6 6 0 0 0 0 12h14a6 6 0 0 1 0 12H38" stroke="#c8102e" stroke-width="7"/>
    <path d="M38 68h24v-5" stroke="#7f1d3a" stroke-width="4.5"/>
  </g>
</svg>`;
}

function renderLogin() {
  document.title = 'Sign in · Spartan Grading System';
  $('#app').innerHTML = `
  <div class="login">
    <section class="login-panel">
      <div class="login-brand"><img src="/img/logo.svg" alt="" /><div>Spartan Grading System<small>Class records · Analytics</small></div></div>
      <form class="login-form" id="login-form" autocomplete="on" novalidate>
        <div><h1>Log in</h1></div>
        <p class="lead">Welcome back, Spartan. Sign in to manage your class records.</p>
        <div id="login-err"></div>
        <label class="field"><span>Username</span>
          <div class="input-group">${icon('user')}<input class="input" name="username" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" required autofocus /></div>
        </label>
        <label class="field"><span>Password</span>
          <div class="input-group">${icon('lock')}<input class="input" name="password" type="password" autocomplete="current-password" autocapitalize="off" autocorrect="off" required />
            <button type="button" class="pw-toggle" aria-label="Show password">${icon('eye')}</button></div>
        </label>
        <button class="btn btn-login" type="submit">Log in ${icon('chevron')}</button>
      </form>
      <div class="login-foot"><span>@batstate-u</span><button type="button" id="about-btn">About</button></div>
    </section>
    <section class="login-hero" aria-hidden="true">
      <div class="stripes"><i></i><i></i></div>
      <div class="dots" style="left:42%;top:3%"></div>
      <div class="dots" style="left:26%;bottom:4%"></div>
      <div class="ribbons"><span class="ribbon r1">Spartan</span><span class="ribbon r2">Grading</span><span class="ribbon r3">System</span></div>
      <svg class="skyline" viewBox="0 0 1000 300" preserveAspectRatio="xMidYMax slice">
        <rect x="0" y="250" width="1000" height="50" fill="#d6d3d1"/>
        <g fill="#e7e5e4" stroke="#a8a29e" stroke-width="1.5">
          <rect x="430" y="70" width="520" height="190"/>
          <rect x="560" y="20" width="260" height="60" fill="#f5f5f4"/>
        </g>
        <g fill="#b91c1c" opacity=".85"><rect x="430" y="62" width="520" height="10"/><rect x="560" y="14" width="260" height="8"/></g>
        <g fill="#7dd3fc" opacity=".55">${Array.from({ length: 4 }, (_, r) => Array.from({ length: 12 }, (_, c) => `<rect x="${450 + c * 41}" y="${90 + r * 38}" width="28" height="22" rx="2"/>`).join('')).join('')}</g>
        <rect x="640" y="200" width="100" height="60" fill="#57534e"/>
        <g fill="#65a30d" opacity=".75"><circle cx="420" cy="240" r="26"/><circle cx="960" cy="236" r="30"/><circle cx="380" cy="252" r="18"/></g>
      </svg>
      <div class="hero-art">${helmetSVG()}</div>
      <div class="hero-card">
        <h4>Live class record</h4>
        ${[['WM', '#e11d2a', 92, 'Passed'], ['JM', '#2563eb', 86, 'Passed'], ['RC', '#16a34a', 78, 'On track'], ['RS', '#d97706', 71, 'At risk']]
          .map(([i, c, v, s]) => `<div class="hc-row"><span class="hc-av" style="background:${c}">${i}</span><span class="hc-bar"><i style="width:${v}%;background:${c}"></i></span><span style="width:64px;text-align:right">${v}% <small style="color:#a8a29e">${s === 'At risk' ? '⚠' : ''}</small></span></div>`).join('')}
      </div>
    </section>
  </div>`;

  const form = $('#login-form');
  $('.pw-toggle', form).onclick = (e) => {
    const inp = form.password;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    e.currentTarget.innerHTML = icon(show ? 'eyeOff' : 'eye');
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    setBusy(btn, true);
    $('#login-err').innerHTML = '';
    try {
      const r = await api('/login', { method: 'POST', body: { username: form.username.value, password: form.password.value } });
      state.user = r.user;
      state.weakPassword = r.weakPassword;
      navigate('/');
    } catch (err) {
      setBusy(btn, false);
      $('#login-err').innerHTML = `<div class="login-err">${icon('alert')}${esc(err.message)}</div>`;
    }
  };
  $('#about-btn').onclick = showAbout;
}

function showAbout() {
  modal({
    title: 'About Spartan Grading System',
    body: `
      <div class="stack">
        <div class="row"><img src="/img/logo.svg" width="52" alt="" /><div><b>Spartan Grading System</b><div class="muted">Version 2.0 · Web edition</div></div></div>
        <p class="muted" style="margin:0">A modern class-record platform: automatic grade computation, transmuted exams, live analytics, Excel import/export and printable class records.</p>
        <div><div class="eyebrow">Credits</div>
          <div class="list card">${['Casas, Russell Jun R.', 'Martinez, John James Q.', 'Manalo, Weisly I.', 'Saguit, Rieven Earl E.', 'La Rosa, Jimyell Benedict A.']
            .map((n, i) => `<div class="list-item"><span class="avatar" style="background:${COLORS[i]}">${initials(n)}</span><div class="li-main"><b>${esc(n)}</b></div></div>`).join('')}</div>
        </div>
        <a class="btn" href="mailto:spartangradingsystem@gmail.com">${icon('info')} spartangradingsystem@gmail.com</a>
      </div>`,
    foot: '<button class="btn btn-primary" data-close>Close</button>',
  });
}

// ============================================================================
// Shell
// ============================================================================
function shell(render, { nav }) {
  const u = state.user;
  const active = state.classes.filter((c) => !c.archived);
  $('#app').innerHTML = `
  <div class="shell" id="shell">
    <aside class="sidebar">
      <a class="brand" href="/"><img src="/img/logo.svg" alt="" /><div><b>Spartan Grading</b><small>System</small></div></a>
      <a class="nav-item ${nav === 'home' ? 'active' : ''}" href="/">${icon('home')} Dashboard</a>
      <a class="nav-item ${nav === 'classes' ? 'active' : ''}" href="/classes">${icon('book')} All classes <span class="count">${active.length}</span></a>
      <div class="nav-label">My classes <button id="nav-new" title="New class">${icon('plus')}</button></div>
      ${active.map((c) => `<a class="nav-item ${nav === 'class-' + c.id ? 'active' : ''}" href="/classes/${c.id}"><span class="dot" style="background:${esc(c.color)}"></span><span style="min-width:0"><span style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.section)}</span><span class="nav-sub">${esc(c.code)} · ${c.student_count} students</span></span></a>`).join('') || '<div class="nav-item" style="opacity:.6">No classes yet</div>'}
      <div class="nav-label">Workspace</div>
      ${u.role === 'admin' ? `<a class="nav-item ${nav === 'users' ? 'active' : ''}" href="/users">${icon('users')} Users</a>` : ''}
      <a class="nav-item ${nav === 'settings' ? 'active' : ''}" href="/settings">${icon('settings')} Settings</a>
      <div class="me"><span class="avatar">${esc(initials(u.name))}</span><div style="min-width:0"><b>${esc(u.name)}</b><small>@${esc(u.username)} · ${esc(u.role)}</small></div>
        <button class="btn btn-ghost btn-sm btn-icon" id="logout" title="Sign out">${icon('logout')}</button></div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="btn btn-ghost btn-icon menu-toggle" id="menu-toggle" aria-label="Menu">${icon('menu')}</button>
        <nav class="crumbs" id="crumbs"></nav>
        <div class="spacer"></div>
        <button class="search-btn" id="open-palette">${icon('search')}<span>Search students, classes…</span><span class="kbd">Ctrl K</span></button>
        <button class="btn btn-ghost btn-icon" id="theme-toggle" title="Toggle theme">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>
      </header>
      <div id="view"></div>
    </div>
  </div>`;
  $('#logout').onclick = async () => { await api('/logout', { method: 'POST' }).catch(() => {}); state.user = null; navigate('/login'); };
  $('#theme-toggle').onclick = (e) => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    localStorage.setItem('sgs-theme', t);
    e.currentTarget.innerHTML = icon(t === 'dark' ? 'sun' : 'moon');
    route();
  };
  $('#menu-toggle').onclick = () => $('#shell').classList.toggle('nav-open');
  $('#shell').addEventListener('click', (e) => { if (e.target.id === 'shell') $('#shell').classList.remove('nav-open'); });
  $('#nav-new').onclick = () => newClassModal();
  $('#open-palette').onclick = openPalette;
  render($('#view'));
}

function crumbs(parts) {
  $('#crumbs').innerHTML = parts.map((p, i) => (i < parts.length - 1 ? `<a href="${p[1]}">${esc(p[0])}</a>${icon('chevron')}` : `<b>${esc(p[0])}</b>`)).join('');
  document.title = `${parts[parts.length - 1][0]} · Spartan Grading System`;
}

// ============================================================================
// Charts
// ============================================================================
function chartTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  return { text: dark ? '#b8b2ad' : '#57534e', grid: dark ? 'rgba(255,255,255,.06)' : 'rgba(28,25,23,.06)', dark };
}
function makeChart(canvas, cfg) {
  if (!window.Chart || !canvas) return;
  const t = chartTheme();
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.weight = 600;
  Chart.defaults.color = t.text;
  const chart = new Chart(canvas, cfg);
  state.charts.push(chart);
  return chart;
}
const scaleOpts = (extra = {}) => {
  const t = chartTheme();
  return { grid: { color: t.grid, drawTicks: false }, border: { display: false }, ticks: { padding: 8 }, ...extra };
};
const eqColor = (k) => { const v = parseFloat(k); return v <= 1.5 ? '#16a34a' : v <= 2.5 ? '#0ea5e9' : v <= 3 ? '#f59e0b' : '#e11d2a'; };

// ============================================================================
// Dashboard
// ============================================================================
async function renderDashboard(el) {
  crumbs([['Dashboard', '/']]);
  el.innerHTML = `<div class="page"><div class="boot" style="height:50vh"><img src="/img/logo.svg" alt=""/></div></div>`;
  const data = await api('/dashboard');
  const cls = data.classes;
  const totalStudents = cls.reduce((a, c) => a + c.stats.count, 0);
  const graded = cls.reduce((a, c) => a + c.stats.graded, 0);
  const avg = graded ? cls.reduce((a, c) => a + (c.stats.average || 0) * c.stats.graded, 0) / graded : null;
  const passing = cls.reduce((a, c) => a + (c.stats.passRate || 0) * c.stats.graded, 0);
  const atRisk = cls.flatMap((c) => c.atRisk.map((s) => ({ ...s, cls: c })));
  const completion = cls.length ? cls.reduce((a, c) => a + c.stats.completion, 0) / cls.length : 0;
  const dist = {};
  for (const s of DEFAULT_SCALE) dist[s.eq.toFixed(2)] = 0;
  cls.forEach((c) => Object.entries(c.stats.distribution).forEach(([k, v]) => (dist[k] += v)));
  const first = state.user.name.split(' ')[0];

  el.innerHTML = `
  <div class="page">
    ${state.weakPassword ? `<div class="banner">${icon('shield')}<span>You're still using the default password. Change it to keep your class records secure.</span><a class="btn btn-sm" href="/settings">Change password</a></div>` : ''}
    <div class="page-head">
      <div><div class="eyebrow">${icon('sparkles')} ${new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <h1>${greeting()}, ${esc(first)} 👋</h1><p>Here's how your classes are performing today.</p></div>
      <div class="spacer"></div>
      <button class="btn" id="dash-new">${icon('plus')} New class</button>
      ${cls[0] ? `<a class="btn btn-primary" href="/classes/${cls[0].id}">${icon('sheet')} Open gradebook</a>` : ''}
    </div>
    <div class="kpis">
      <div class="card kpi hero"><div class="kpi-label"><span class="kpi-icon">${icon('target')}</span>Overall average</div>
        <div class="kpi-value">${fmt(avg)}<small>%</small></div><div class="kpi-foot">${graded} of ${totalStudents} students graded</div></div>
      <div class="card kpi"><div class="kpi-label"><span class="kpi-icon">${icon('trend')}</span>Passing rate</div>
        <div class="kpi-value">${graded ? Math.round((passing / graded) * 100) : '—'}<small>%</small></div><div class="kpi-foot">Passed or on track to pass</div></div>
      <div class="card kpi"><div class="kpi-label"><span class="kpi-icon">${icon('flame')}</span>Needs attention</div>
        <div class="kpi-value">${atRisk.length}</div><div class="kpi-foot">Failing or at risk of failing</div></div>
      <div class="card kpi"><div class="kpi-label"><span class="kpi-icon">${icon('book')}</span>Classes</div>
        <div class="kpi-value">${cls.length}</div><div class="kpi-foot">${totalStudents} students enrolled</div></div>
      <div class="card kpi"><div class="kpi-label"><span class="kpi-icon">${icon('check')}</span>Grading progress</div>
        <div class="kpi-value">${Math.round(completion * 100)}<small>%</small></div><div class="progress" style="margin-top:10px"><i style="width:${completion * 100}%"></i></div></div>
    </div>
    <div class="dash-grid">
      <div class="stack" style="gap:20px">
        <div class="card"><div class="card-head"><div><h3>Grade distribution</h3><p>Final grade equivalents across all classes</p></div></div>
          <div class="card-body"><div class="chart-box"><canvas id="ch-dist"></canvas></div></div></div>
        <div class="card"><div class="card-head"><div><h3>Your classes</h3><p>Averages and grading progress</p></div><div class="spacer"></div><a class="btn btn-sm btn-ghost" href="/classes">View all ${icon('chevron')}</a></div>
          <div class="card-body"><div class="class-cards">${cls.map(classCard).join('') || '<div class="empty-state">No classes yet.</div>'}</div></div></div>
      </div>
      <div class="stack" style="gap:20px;align-content:start">
        <div class="card"><div class="card-head"><div><h3>Needs attention</h3><p>Students below the passing mark</p></div><span class="spacer"></span><span class="badge failed plain">${atRisk.length}</span></div>
          <div class="list">${atRisk.slice(0, 8).map((s) => `
            <a class="list-item" href="/classes/${s.cls.id}?student=${s.id}"><span class="avatar" style="background:${esc(s.cls.color)}">${esc(initials(s.name))}</span>
              <div class="li-main"><b>${esc(s.name)}</b><small>${esc(s.cls.section)} · ${fmt(s.percent)}%</small></div>
              <span class="badge ${s.status}">${STATUS_LABEL[s.status]}</span></a>`).join('') || `<div class="empty-state">${icon('trophy')}<b>Everyone is on track</b>No students below the passing mark.</div>`}</div></div>
        <div class="card"><div class="card-head"><div><h3>Recent activity</h3><p>Latest changes in your workspace</p></div></div>
          <div class="list">${data.activity.map((a) => `
            <div class="list-item"><span class="feed-dot">${icon(activityIcon(a.action))}</span><div class="li-main"><b>${esc(a.action)}</b><small>${esc(a.user_name)}${a.detail ? ' · ' + esc(a.detail) : ''}</small></div><small class="faint">${timeAgo(a.at)}</small></div>`).join('')}</div></div>
      </div>
    </div>
  </div>`;
  $('#dash-new').onclick = () => newClassModal();
  bindClassCards(el);
  makeChart($('#ch-dist'), {
    type: 'bar',
    data: { labels: Object.keys(dist), datasets: [{ data: Object.values(dist), backgroundColor: Object.keys(dist).map(eqColor), borderRadius: 8, maxBarThickness: 44 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { title: (i) => `Grade ${i[0].label}`, label: (i) => ` ${i.raw} student${i.raw === 1 ? '' : 's'}` } } },
      scales: { x: scaleOpts({ grid: { display: false } }), y: scaleOpts({ beginAtZero: true, ticks: { precision: 0, padding: 8 } }) } },
  });
}

function activityIcon(a) {
  if (/grade/i.test(a)) return 'edit';
  if (/import/i.test(a)) return 'upload';
  if (/export/i.test(a)) return 'download';
  if (/student/i.test(a)) return 'user';
  if (/user/i.test(a)) return 'users';
  if (/sign/i.test(a)) return 'lock';
  if (/scheme/i.test(a)) return 'sliders';
  return 'book';
}

function classCard(c) {
  const st = c.stats || { average: c.average, passRate: c.passRate, completion: c.completion, count: c.student_count };
  return `
  <div class="card class-card" data-href="/classes/${c.id}" tabindex="0">
    <div class="cc-top" style="background:${heroBg(c.color)}"><small>${esc(c.code)}${c.archived ? ' · Archived' : ''}</small><h3>${esc(c.section)}</h3><p>${esc(c.title || '—')}</p></div>
    <div class="cc-body">
      <div class="cc-stats"><div><b>${st.count ?? c.student_count}</b><span>Students</span></div><div><b>${st.average === null ? '—' : fmt(st.average, 1)}</b><span>Average</span></div><div><b>${pct(st.passRate)}</b><span>Passing</span></div></div>
      <div><div class="row" style="justify-content:space-between;font-size:12px;font-weight:600;color:var(--text-3);margin-bottom:6px"><span>Grading progress</span><span>${Math.round((st.completion || 0) * 100)}%</span></div>
      <div class="progress"><i style="width:${(st.completion || 0) * 100}%;background:${esc(c.color)}"></i></div></div>
    </div>
  </div>`;
}
function bindClassCards(el) {
  $$('.class-card[data-href]', el).forEach((c) => {
    c.onclick = () => navigate(c.dataset.href);
    c.onkeydown = (e) => { if (e.key === 'Enter') navigate(c.dataset.href); };
  });
}

// ============================================================================
// Classes list
// ============================================================================
function renderClasses(el) {
  crumbs([['Classes', '/classes']]);
  const active = state.classes.filter((c) => !c.archived);
  const archived = state.classes.filter((c) => c.archived);
  el.innerHTML = `
  <div class="page">
    <div class="page-head"><div><div class="eyebrow">${icon('book')} Class records</div><h1>Classes</h1><p>Every section you handle, with its own grading scheme.</p></div>
      <div class="spacer"></div><button class="btn btn-primary" id="cl-new">${icon('plus')} New class</button></div>
    <div class="class-cards">${active.map(classCard).join('')}<button class="card class-card new" id="cl-new2">${icon('plus')} Create a class</button></div>
    ${archived.length ? `<h3 style="margin:32px 0 14px;font-size:15px" class="muted">Archived</h3><div class="class-cards">${archived.map(classCard).join('')}</div>` : ''}
  </div>`;
  $('#cl-new').onclick = $('#cl-new2').onclick = () => newClassModal();
  bindClassCards(el);
}

function classFormFields(c = {}) {
  const color = c.color || COLORS[0];
  return `
  <div class="stack">
    <div class="grid-2">
      <label class="field"><span>Course code *</span><input class="input" name="code" value="${esc(c.code || '')}" placeholder="CPT 112" required /></label>
      <label class="field"><span>Section *</span><input class="input" name="section" value="${esc(c.section || '')}" placeholder="CPET 1201" required /></label>
    </div>
    <label class="field"><span>Descriptive title</span><input class="input" name="title" value="${esc(c.title || '')}" placeholder="Computer Programming" /></label>
    <div class="grid-2">
      <label class="field"><span>Instructor</span><input class="input" name="instructor" value="${esc(c.instructor ?? state.user.name)}" /></label>
      <label class="field"><span>Schedule</span><input class="input" name="schedule" value="${esc(c.schedule || '')}" placeholder="MWF 10:00–11:30" /></label>
    </div>
    <label class="field"><span>Term</span><input class="input" name="term" value="${esc(c.term || '')}" placeholder="1st Semester, AY 2026–2027" /></label>
    <div class="field"><span>Color</span><div class="swatches">${COLORS.map((k) => `<button type="button" data-color="${k}" class="${k === color ? 'on' : ''}" style="background:${k}" aria-label="${k}"></button>`).join('')}</div><input type="hidden" name="color" value="${esc(color)}" /></div>
  </div>`;
}
function bindSwatches(root) {
  $$('.swatches button', root).forEach((b) => (b.onclick = () => {
    $$('.swatches button', root).forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    $('input[name=color]', root).value = b.dataset.color;
  }));
}
const formData = (form) => Object.fromEntries(new FormData(form).entries());

function newClassModal() {
  const opts = state.classes.map((c) => `<option value="${c.id}">${esc(c.code)} · ${esc(c.section)}</option>`).join('');
  const m = modal({
    title: 'Create a class',
    subtitle: 'Set up a new class record. You can fine-tune the grading scheme afterwards.',
    body: `<form id="nc-form">${classFormFields({})}
      <label class="field" style="margin-top:14px"><span>Grading scheme</span><select class="input" name="copyFrom"><option value="">Default Spartan scheme (Activities, LQ, Project, Exams)</option>${opts ? `<optgroup label="Copy scheme from">${opts}</optgroup>` : ''}</select></label>
      <div id="nc-err" style="margin-top:12px"></div></form>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="nc-save">${icon('plus')} Create class</button>`,
  });
  bindSwatches(m);
  $('#nc-save', m).onclick = async (e) => {
    const f = $('#nc-form', m);
    const d = formData(f);
    setBusy(e.currentTarget, true);
    try {
      const r = await api('/classes', { method: 'POST', body: { ...d, copyFrom: d.copyFrom ? Number(d.copyFrom) : undefined } });
      toast('Class created');
      navigate(`/classes/${r.id}`);
    } catch (err) {
      setBusy(e.currentTarget, false);
      $('#nc-err', m).innerHTML = `<div class="form-err">${esc(err.message)}</div>`;
    }
  };
}

// ============================================================================
// Class page
// ============================================================================
const cls = { data: null, students: [], filter: 'all', sort: 'name', q: '', pending: new Map(), saveState: 'idle' };

async function renderClass(el, id, tab) {
  el.innerHTML = `<div class="page page-wide"><div class="boot" style="height:50vh"><img src="/img/logo.svg" alt=""/></div></div>`;
  let data;
  try { data = await api(`/classes/${id}`); } catch (e) { el.innerHTML = `<div class="page"><div class="empty-state">${icon('alert')}<b>${esc(e.message)}</b></div></div>`; return; }
  cls.data = data.class;
  cls.students = data.students;
  const c = cls.data;
  crumbs([['Classes', '/classes'], [`${c.code} · ${c.section}`, `/classes/${c.id}`]]);
  el.innerHTML = `
  <div class="page page-wide">
    <div class="class-hero" style="background:${heroBg(c.color)}">
      <div class="eyebrow">${icon('book')} ${esc(c.code)}${c.archived ? ' · Archived' : ''}</div>
      <h1>${esc(c.section)}</h1>
      <div class="meta">
        ${c.title ? `<span>${icon('file')} ${esc(c.title)}</span>` : ''}
        ${c.instructor ? `<span>${icon('user')} ${esc(c.instructor)}</span>` : ''}
        ${c.schedule ? `<span>${icon('clock')} ${esc(c.schedule)}</span>` : ''}
        ${c.term ? `<span>${icon('calendar')} ${esc(c.term)}</span>` : ''}
      </div>
      <div class="hero-actions">
        <button class="btn btn-sm" id="cl-import">${icon('upload')} Import</button>
        <a class="btn btn-sm" href="/api/classes/${c.id}/export.xlsx" download>${icon('download')} Excel</a>
        <a class="btn btn-sm" href="/classes/${c.id}/print" target="_blank">${icon('printer')} Print</a>
        <button class="btn btn-sm btn-icon" id="cl-more" aria-label="More">${icon('more')}</button>
      </div>
      <div class="hero-stats" id="hero-stats"></div>
    </div>
    <nav class="tabs">
      <a href="/classes/${c.id}" class="${tab === 'sheet' ? 'on' : ''}">${icon('sheet')} Gradebook</a>
      <a href="/classes/${c.id}/insights" class="${tab === 'insights' ? 'on' : ''}">${icon('chart')} Insights</a>
      <a href="/classes/${c.id}/scheme" class="${tab === 'scheme' ? 'on' : ''}">${icon('sliders')} Grading scheme</a>
    </nav>
    <div id="tab-body"></div>
  </div>`;
  updateHeroStats();
  $('#cl-import').onclick = () => importModal();
  $('#cl-more').onclick = (e) => classMenu(e.currentTarget);
  const body = $('#tab-body');
  if (tab === 'insights') renderInsights(body);
  else if (tab === 'scheme') renderScheme(body);
  else renderSheet(body);

  const sid = new URLSearchParams(location.search).get('student');
  if (sid) { const s = cls.students.find((x) => x.id === Number(sid)); if (s) openStudent(s); }
}

function updateHeroStats() {
  const st = classStats(cls.data.config, cls.students);
  const el = $('#hero-stats');
  if (!el) return;
  el.innerHTML = `
    <div><b>${st.count}</b><span>Students</span></div>
    <div><b>${fmt(st.average)}</b><span>Class average</span></div>
    <div><b>${pct(st.passRate)}</b><span>Passing rate</span></div>
    <div><b>${st.highest === null ? '—' : fmt(st.highest)}</b><span>Highest</span></div>
    <div><b>${Math.round(st.completion * 100)}%</b><span>Graded</span></div>`;
}

function classMenu(anchor) {
  const c = cls.data;
  popMenu(anchor, [
    ['edit', 'Edit class details', () => editClassModal()],
    ['copy', 'Duplicate scheme to new class', () => newClassModal()],
    ['download', 'Download roster template', () => (location.href = '/api/template.xlsx')],
    null,
    [c.archived ? 'book' : 'archive', c.archived ? 'Restore class' : 'Archive class', async () => {
      await api(`/classes/${c.id}`, { method: 'PATCH', body: { archived: !c.archived } });
      toast(c.archived ? 'Class restored' : 'Class archived');
      route();
    }],
    ['trash', 'Delete class', () => confirmModal({
      title: `Delete ${c.section}?`,
      body: `This permanently deletes the class record and all <b>${cls.students.length}</b> students' grades. This cannot be undone.`,
      confirm: 'Delete class', danger: true,
      onConfirm: async () => { await api(`/classes/${c.id}`, { method: 'DELETE' }); toast('Class deleted'); navigate('/classes'); },
    }), 'danger'],
  ]);
}

function editClassModal() {
  const c = cls.data;
  const m = modal({
    title: 'Edit class details',
    body: `<form id="ec-form">${classFormFields(c)}<div id="ec-err" style="margin-top:12px"></div></form>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="ec-save">Save changes</button>`,
  });
  bindSwatches(m);
  $('#ec-save', m).onclick = async (e) => {
    setBusy(e.currentTarget, true);
    try {
      await api(`/classes/${c.id}`, { method: 'PATCH', body: formData($('#ec-form', m)) });
      toast('Class updated');
      route();
    } catch (err) { setBusy(e.currentTarget, false); $('#ec-err', m).innerHTML = `<div class="form-err">${esc(err.message)}</div>`; }
  };
}

// ---------------------------------------------------------------------------
// Gradebook sheet
// ---------------------------------------------------------------------------
function visibleStudents() {
  const cfg = cls.data.config;
  let list = cls.students.map((s) => ({ s, r: computeStudent(cfg, s.scores) }));
  const q = cls.q.trim().toLowerCase();
  if (q) list = list.filter(({ s }) => s.name.toLowerCase().includes(q) || s.sr_code.toLowerCase().includes(q));
  if (cls.filter === 'passing') list = list.filter(({ r }) => r.status === 'passed' || r.status === 'on-track');
  if (cls.filter === 'failing') list = list.filter(({ r }) => r.status === 'failed' || r.status === 'at-risk');
  if (cls.filter === 'incomplete') list = list.filter(({ r }) => !r.complete);
  const by = {
    name: (a, b) => a.s.name.localeCompare(b.s.name),
    sr: (a, b) => a.s.sr_code.localeCompare(b.s.sr_code),
    high: (a, b) => (b.r.percent ?? -1) - (a.r.percent ?? -1),
    low: (a, b) => (a.r.percent ?? 999) - (b.r.percent ?? 999),
  };
  return list.sort(by[cls.sort]);
}

function renderSheet(root) {
  root.innerHTML = `
    <div class="toolbar">
      <div class="input-group">${icon('search')}<input class="input" id="sh-q" placeholder="Search by name or SR-code…" value="${esc(cls.q)}" /></div>
      <div class="seg" id="sh-filter">${[['all', 'All'], ['passing', 'Passing'], ['failing', 'At risk'], ['incomplete', 'Incomplete']].map(([k, l]) => `<button data-k="${k}" class="${cls.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select class="input" id="sh-sort" style="width:auto">${[['name', 'Sort: Name'], ['sr', 'Sort: SR-code'], ['high', 'Sort: Highest grade'], ['low', 'Sort: Lowest grade']].map(([k, l]) => `<option value="${k}" ${cls.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="spacer"></div>
      <span class="save-state" id="save-state">${icon('cloud')} All changes saved</span>
      <button class="btn btn-primary" id="sh-add">${icon('plus')} Add student</button>
    </div>
    <div class="entry-tip">${icon('edit')}<span><b>How to enter grades:</b> <span class="tip-desk">click any score box and type the score, or click <b>Grades</b> beside a student to fill in all their scores at once.</span><span class="tip-mob">tap a student, then type each score. Use <b>Next student</b> to move down the list.</span> Everything saves automatically.</span></div>
    <div class="mobile-list" id="mobile-list"></div>
    <div class="sheet-wrap" id="sheet-wrap"></div>
    <div class="sheet-hint">
      <span>${icon('keyboard')} <span class="kbd">↑</span><span class="kbd">↓</span><span class="kbd">Enter</span> move between rows · <span class="kbd">←</span><span class="kbd">→</span> move across</span>
      <span><i class="legend-sw" style="background:var(--danger)"></i> Below passing (${cls.data.config.passing}%)</span>
      <span><span class="tm" style="font-size:10px;padding:0 5px;border-radius:4px;background:var(--primary-soft);color:var(--primary-text);font-weight:700">T</span> Transmuted: score ÷ max × 62.5 + 37.5</span>
      <span>${icon('info')} Blank scores are ${cls.data.config.blankMode === 'zero' ? 'counted as zero' : 'not yet graded (projected grade)'}</span>
    </div>`;
  $('#sh-q').oninput = debounce((e) => { cls.q = e.target.value; drawTable(); }, 120);
  $$('#sh-filter button').forEach((b) => (b.onclick = () => { cls.filter = b.dataset.k; $$('#sh-filter button').forEach((x) => x.classList.toggle('on', x === b)); drawTable(); }));
  $('#sh-sort').onchange = (e) => { cls.sort = e.target.value; drawTable(); };
  $('#sh-add').onclick = () => addStudentModal();
  drawTable();
}

function drawTable() {
  const cfg = cls.data.config;
  const groups = cfg.groups || [];
  const rows = visibleStudents();
  // group header cells
  const grpCells = [];
  let i = 0;
  while (i < cfg.categories.length) {
    const g = cfg.categories[i].group;
    let span = 0;
    let w = 0;
    let j = i;
    while (j < cfg.categories.length && cfg.categories[j].group === g) { span += cfg.categories[j].items.length + 2; w += Number(cfg.categories[j].weight); j++; }
    const gi = groups.find((x) => x.id === g);
    grpCells.push(`<th class="grp" colspan="${span}" style="background:${esc(gi?.color || '#57534e')}">${esc(gi?.name || 'Other')} · ${round2(w)}%</th>`);
    i = j;
  }
  const head = `
    <thead>
      <tr><th class="stick c-no" rowspan="3" style="background:var(--surface-2)">#</th><th class="stick c-sr" rowspan="3" style="background:var(--surface-2)">SR-Code</th><th class="stick c-name" rowspan="3" style="background:var(--surface-2);padding-left:12px">Student</th>
        ${grpCells.join('')}<th class="grp c-end" colspan="3" style="background:#1c1917">Results</th></tr>
      <tr>${cfg.categories.map((c) => `<th class="cat" colspan="${c.items.length + 2}">${esc(c.name)}<em>${round2(c.weight)}%</em>${c.transmute ? '<span class="tm">T</span>' : ''}</th>`).join('')}
        <th class="c-end r-final" rowspan="2">Final %</th><th class="c-end r-eq" rowspan="2">Grade</th><th class="c-end r-rm" rowspan="2">Remarks</th></tr>
      <tr>${cfg.categories.map((c) => c.items.map((it) => `<th>${esc(it.label)}<span class="max">/${it.max}</span></th>`).join('') + `<th class="calc">Ave</th><th class="calc">Wtd</th>`).join('')}</tr>
    </thead>`;
  const body = rows.map(({ s, r }, idx) => rowHTML(s, r, idx)).join('');
  const colCount = 3 + cfg.categories.reduce((a, c) => a + c.items.length + 2, 0) + 3;
  const st = classStats(cfg, cls.students);
  const foot = `
    <tfoot><tr><td class="stick c-no"></td><td class="stick c-sr"></td><td class="stick c-name" style="padding-left:12px">Class average · ${st.graded}/${st.count} graded</td>
      ${cfg.categories.map((c, ci) => c.items.map((it) => { const v = cls.students.map((s) => toNum(s.scores[it.id])).filter((x) => x !== null); return `<td>${v.length ? fmt(v.reduce((a, b) => a + b, 0) / v.length, 1) : ''}</td>`; }).join('') + `<td class="calc">${fmt(st.categoryAverages[ci].average)}</td><td class="calc"></td>`).join('')}
      <td class="c-end r-final">${fmt(st.average)}</td><td class="c-end r-eq"></td><td class="c-end r-rm">${pct(st.passRate)} pass</td></tr></tfoot>`;
  $('#mobile-list').innerHTML = rows.map(({ s, r }) => `
    <button class="m-card" data-open="${s.id}">
      <span class="avatar" style="background:${esc(cls.data.color)}">${esc(initials(s.name))}</span>
      <span class="m-main"><b>${esc(s.name)}</b><small>${esc(s.sr_code || 'No SR-code')} · ${r.filledItems}/${r.totalItems} scores</small>
        <span class="progress"><i style="width:${r.progress * 100}%;background:${esc(cls.data.color)}"></i></span></span>
      <span class="m-res"><b style="${r.status === 'failed' || r.status === 'at-risk' ? 'color:var(--danger)' : ''}">${r.percent === null ? '—' : fmt(r.percent, 1) + '%'}</b><span class="grade-pill ${gradeClass(r.equivalent)}">${r.equivalent === null ? '—' : r.equivalent.toFixed(2)}</span></span>
      <span class="m-cta">${icon('edit')} Enter grades</span>
    </button>`).join('') + `<button class="btn btn-block" id="m-add">${icon('plus')} Add student</button>`;
  $('#m-add').onclick = () => addStudentModal();
  $$('#mobile-list [data-open]').forEach((b) => (b.onclick = () => openStudent(cls.students.find((x) => x.id === Number(b.dataset.open)))));
  $('#sheet-wrap').innerHTML = `<table class="sheet">${head}<tbody>${body || `<tr><td colspan="${colCount}"><div class="empty-state">${icon('users')}<b>${cls.students.length ? 'No students match' : 'No students yet'}</b>${cls.students.length ? 'Try a different search or filter.' : 'Add students one by one or import an Excel roster.'}</div></td></tr>`}
    <tr class="add-row"><td class="stick c-no"></td><td class="stick c-sr"></td><td class="stick c-name" style="padding:0"><button id="add-inline">${icon('plus')} Add student</button></td><td colspan="${colCount - 6}"></td><td class="c-end r-final"></td><td class="c-end r-eq"></td><td class="c-end r-rm"></td></tr></tbody>${foot}</table>`;
  $('#add-inline').onclick = () => addStudentModal();
  bindSheet();
}

function rowHTML(s, r, idx) {
  const cfg = cls.data.config;
  const cells = cfg.categories.map((c, ci) => {
    const cr = r.categories[ci];
    const inputs = c.items.map((it) => {
      const v = s.scores[it.id];
      const n = toNum(v);
      const p = n === null ? null : (n / it.max) * 100;
      const cl = n !== null && n > it.max ? 'bad' : p !== null && !c.transmute && p < cfg.passing ? 'low' : '';
      return `<td><input data-item="${it.id}" data-max="${it.max}" inputmode="decimal" enterkeyhint="next" placeholder="·" value="${isBlank(v) ? '' : esc(v)}" class="${cl}" aria-label="${esc(s.name)} ${esc(it.label)}" /></td>`;
    }).join('');
    return `${inputs}<td class="calc ${cr.average !== null && cr.average < cfg.passing ? 'fail' : ''}" data-cat="${c.id}">${fmt(cr.average)}</td><td class="calc w" data-catw="${c.id}">${fmt(cr.weighted)}</td>`;
  }).join('');
  return `<tr data-sid="${s.id}">
    <td class="stick c-no">${idx + 1}</td>
    <td class="stick c-sr"><input data-field="sr_code" value="${esc(s.sr_code)}" placeholder="—" aria-label="SR-code" /></td>
    <td class="stick c-name"><div class="nm"><span class="avatar" style="width:26px;height:26px;border-radius:8px;font-size:10px;background:${esc(cls.data.color)}">${esc(initials(s.name))}</span><button data-open="${s.id}" title="Open student">${esc(s.name)}</button>
      <button class="btn btn-sm enter-btn" data-open="${s.id}" title="Enter scores">${icon('edit')}<span>Grades</span></button><span class="row-act"><button class="btn btn-ghost btn-sm btn-icon" data-rowmenu="${s.id}" aria-label="Row actions">${icon('more')}</button></span></div></td>
    ${cells}
    ${resultCells(r)}
  </tr>`;
}

function resultCells(r) {
  return `<td class="c-end r-final final" data-r="final" style="${r.status === 'failed' || r.status === 'at-risk' ? 'color:var(--danger)' : ''}">${fmt(r.percent)}</td>
    <td class="c-end r-eq" data-r="eq"><span class="grade-pill ${gradeClass(r.equivalent)}">${r.equivalent === null ? '—' : r.equivalent.toFixed(2)}</span></td>
    <td class="c-end r-rm" data-r="rm"><span class="badge ${r.status}">${STATUS_LABEL[r.status]}</span></td>`;
}

function bindSheet() {
  const wrap = $('#sheet-wrap');
  const table = $('table.sheet', wrap);
  table.addEventListener('input', (e) => {
    const inp = e.target;
    if (inp.tagName !== 'INPUT') return;
    const tr = inp.closest('tr[data-sid]');
    const s = cls.students.find((x) => x.id === Number(tr.dataset.sid));
    if (inp.dataset.field) {
      s[inp.dataset.field] = inp.value;
      queueSave(s.id, { [inp.dataset.field]: inp.value });
      return;
    }
    const raw = inp.value.trim().replace(',', '.');
    const n = raw === '' ? null : Number(raw);
    const invalid = raw !== '' && (!Number.isFinite(n) || n < 0);
    const over = Number.isFinite(n) && n > Number(inp.dataset.max);
    inp.classList.toggle('bad', invalid || over);
    if (invalid) return;
    if (n === null) delete s.scores[inp.dataset.item];
    else s.scores[inp.dataset.item] = n;
    queueSave(s.id, { scores: { [inp.dataset.item]: n } });
    refreshRow(tr, s);
  });
  table.addEventListener('focusin', (e) => {
    const tr = e.target.closest('tr[data-sid]');
    $$('tr.focus-row', table).forEach((x) => x !== tr && x.classList.remove('focus-row'));
    tr?.classList.add('focus-row');
    if (e.target.tagName === 'INPUT') e.target.select();
  });
  table.addEventListener('keydown', (e) => {
    const inp = e.target;
    if (inp.tagName !== 'INPUT') return;
    const td = inp.closest('td');
    const tr = td.parentElement;
    const inputsInRow = $$('input', tr);
    const col = inputsInRow.indexOf(inp);
    const go = (rowEl, c) => { const target = rowEl && $$('input', rowEl)[c]; if (target) { e.preventDefault(); target.focus(); } };
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) go(tr.nextElementSibling?.matches('[data-sid]') ? tr.nextElementSibling : null, col);
    else if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) go(tr.previousElementSibling, col);
    else if (e.key === 'ArrowRight' && inp.selectionStart === inp.value.length && inp.selectionEnd === inp.value.length) go(tr, col + 1);
    else if (e.key === 'ArrowLeft' && inp.selectionStart === 0 && inp.selectionEnd === 0) go(tr, col - 1);
    else if (e.key === 'ArrowRight' && inp.selectionStart === 0 && inp.selectionEnd === inp.value.length) go(tr, col + 1);
    else if (e.key === 'ArrowLeft' && inp.selectionStart === 0 && inp.selectionEnd === inp.value.length) go(tr, col - 1);
    else if (e.key === 'Escape') inp.blur();
  });
  table.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open]');
    if (open) { const s = cls.students.find((x) => x.id === Number(open.dataset.open)); if (s) openStudent(s); return; }
    const rm = e.target.closest('[data-rowmenu]');
    if (rm) {
      const s = cls.students.find((x) => x.id === Number(rm.dataset.rowmenu));
      popMenu(rm, [
        ['eye', 'View report', () => openStudent(s)],
        ['edit', 'Edit details', () => editStudentModal(s)],
        null,
        ['trash', 'Remove from class', () => confirmModal({
          title: `Remove ${s.name}?`, body: 'Their scores in this class will be deleted.', confirm: 'Remove', danger: true,
          onConfirm: async () => { await api(`/students/${s.id}`, { method: 'DELETE' }); cls.students = cls.students.filter((x) => x.id !== s.id); drawTable(); updateHeroStats(); toast('Student removed'); },
        }), 'danger'],
      ]);
    }
  });
}

function refreshRow(tr, s) {
  const cfg = cls.data.config;
  const r = computeStudent(cfg, s.scores);
  cfg.categories.forEach((c, ci) => {
    const cr = r.categories[ci];
    const a = $(`[data-cat="${c.id}"]`, tr);
    a.textContent = fmt(cr.average);
    a.classList.toggle('fail', cr.average !== null && cr.average < cfg.passing);
    $(`[data-catw="${c.id}"]`, tr).textContent = fmt(cr.weighted);
    c.items.forEach((it) => {
      const inp = $(`[data-item="${it.id}"]`, tr);
      const n = toNum(inp.value);
      if (!inp.classList.contains('bad')) inp.classList.toggle('low', n !== null && !c.transmute && (n / it.max) * 100 < cfg.passing);
    });
  });
  const tmp = document.createElement('tbody');
  tmp.innerHTML = `<tr>${resultCells(r)}</tr>`;
  ['final', 'eq', 'rm'].forEach((k) => $(`[data-r="${k}"]`, tr).replaceWith(tmp.firstElementChild.children[0]));
  updateHeroStatsDebounced();
}
const updateHeroStatsDebounced = debounce(updateHeroStats, 250);

function setSaveState(s) {
  cls.saveState = s;
  const el = $('#save-state');
  if (!el) return;
  el.className = `save-state ${s}`;
  el.innerHTML = s === 'saving' ? '<span class="spinner" style="width:13px;height:13px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span> Saving…'
    : s === 'error' ? `${icon('alert')} Not saved — retrying` : `${icon('cloud')} All changes saved`;
}

const saveCallbacks = [];
function queueSave(id, patch, onSaved) {
  const cur = cls.pending.get(id) || {};
  cls.pending.set(id, { ...cur, ...patch, scores: { ...(cur.scores || {}), ...(patch.scores || {}) } });
  if (onSaved) saveCallbacks.push(onSaved);
  setSaveState('saving');
  flushSaves();
}
let touched = false;
const flushSaves = debounce(async () => {
  const entries = [...cls.pending.entries()];
  cls.pending.clear();
  try {
    await Promise.all(entries.map(([id, p]) => {
      const body = { ...p };
      if (!Object.keys(body.scores || {}).length) delete body.scores;
      return api(`/students/${id}`, { method: 'PATCH', body });
    }));
    if (!touched && cls.data) { touched = true; api(`/classes/${cls.data.id}/touch`, { method: 'POST' }).catch(() => {}); setTimeout(() => (touched = false), 60000); }
    if (!cls.pending.size) { setSaveState('saved'); saveCallbacks.splice(0).forEach((f) => f()); }
  } catch {
    for (const [id, p] of entries) if (!cls.pending.has(id)) cls.pending.set(id, p);
    setSaveState('error');
    setTimeout(flushSaves, 3000);
  }
}, 500);
window.addEventListener('beforeunload', (e) => { if (cls.pending.size || cls.saveState === 'saving') { e.preventDefault(); e.returnValue = ''; } });

function studentFields(s = {}) {
  return `<div class="stack">
    <label class="field"><span>Full name *</span><input class="input" name="name" value="${esc(s.name || '')}" placeholder="Dela Cruz, Juan P." required autofocus /><small>Format: Last name, First name M.I.</small></label>
    <div class="grid-2">
      <label class="field"><span>SR-Code</span><input class="input" name="sr_code" value="${esc(s.sr_code || '')}" placeholder="23-00001" /></label>
      <label class="field"><span>Email</span><input class="input" name="email" type="email" value="${esc(s.email || '')}" placeholder="optional" /></label>
    </div></div>`;
}

function addStudentModal() {
  const m = modal({
    title: 'Add student', subtitle: `Add a student to ${cls.data.section}.`,
    body: `<form id="as-form">${studentFields()}<label class="check" style="margin-top:14px"><input type="checkbox" id="as-more" checked /> Add another after saving</label><div id="as-err" style="margin-top:12px"></div><button hidden></button></form>`,
    foot: `<button class="btn" data-close>Close</button><button class="btn btn-primary" id="as-save">${icon('plus')} Add student</button>`,
  });
  const save = async () => {
    const f = $('#as-form', m);
    const btn = $('#as-save', m);
    setBusy(btn, true);
    try {
      const { student } = await api(`/classes/${cls.data.id}/students`, { method: 'POST', body: formData(f) });
      cls.students.push(student);
      drawTable();
      updateHeroStats();
      toast(`${student.name} added`);
      setBusy(btn, false);
      if ($('#as-more', m).checked) { f.reset(); $('#as-more', m).checked = true; f.name.focus(); $('#as-err', m).innerHTML = ''; } else closeOverlays();
    } catch (err) { setBusy(btn, false); $('#as-err', m).innerHTML = `<div class="form-err">${esc(err.message)}</div>`; }
  };
  $('#as-save', m).onclick = save;
  $('#as-form', m).onsubmit = (e) => { e.preventDefault(); save(); };
}

function editStudentModal(s) {
  const m = modal({
    title: 'Edit student',
    body: `<form id="es-form">${studentFields(s)}<div id="es-err" style="margin-top:12px"></div></form>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="es-save">Save</button>`,
  });
  $('#es-save', m).onclick = async (e) => {
    setBusy(e.currentTarget, true);
    try {
      const { student } = await api(`/students/${s.id}`, { method: 'PATCH', body: formData($('#es-form', m)) });
      Object.assign(s, student);
      closeOverlays();
      drawTable();
      toast('Student updated');
    } catch (err) { setBusy(e.currentTarget, false); $('#es-err', m).innerHTML = `<div class="form-err">${esc(err.message)}</div>`; }
  };
}

// ---------------------------------------------------------------------------
// Student drawer
// ---------------------------------------------------------------------------
function studentSummaryHTML(s) {
  const cfg = cls.data.config;
  const r = computeStudent(cfg, s.scores);
  const need = neededToPass(cfg, s.scores);
  const st = classStats(cfg, cls.students);
  const ranked = st.results.map((x, i) => ({ p: x.percent, id: cls.students[i].id })).filter((x) => x.p !== null).sort((a, b) => b.p - a.p);
  const rank = ranked.findIndex((x) => x.id === s.id) + 1;
  const color = r.status === 'failed' || r.status === 'at-risk' ? '#e11d2a' : r.status === 'empty' ? '#a8a29e' : '#16a34a';
  const C = 2 * Math.PI * 50;
  let callout = '';
  if (r.status === 'empty') callout = `<div class="callout info">${icon('info')}<div><b>No scores yet</b><p>Type scores in the boxes below — they save automatically.</p></div></div>`;
  else if (need?.secured) callout = `<div class="callout ok">${icon('trophy')}<div><b>Passing is secured</b><p>Even with zero on the remaining items, this student passes.</p></div></div>`;
  else if (need?.impossible) callout = `<div class="callout bad">${icon('alert')}<div><b>Cannot reach ${cfg.passing}% anymore</b><p>Even perfect scores on the remaining items won't reach the passing mark. Consider intervention.</p></div></div>`;
  else if (need?.needed !== undefined) callout = `<div class="callout ${need.needed > 85 ? 'warn' : 'info'}">${icon('target')}<div><b>Needs an average of ${need.needed}% on the ${need.items} remaining item${need.items === 1 ? '' : 's'}</b><p>That's what it takes to finish at ${cfg.passing}% or higher.</p></div></div>`;
  else if (r.status === 'failed') callout = `<div class="callout bad">${icon('alert')}<div><b>Failed</b><p>Final grade is below the ${cfg.passing}% passing mark.</p></div></div>`;
  else callout = `<div class="callout ok">${icon('checkCircle')}<div><b>Passed</b><p>All items graded — final standing is passing.</p></div></div>`;
  const off = C * (1 - Math.min(100, r.percent ?? 0) / 100);
  return `
      <div class="ring-wrap">
        <div class="ring"><svg viewBox="0 0 116 116"><circle cx="58" cy="58" r="50" fill="none" stroke="var(--surface-3)" stroke-width="12"/><circle cx="58" cy="58" r="50" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}" style="transition:stroke-dashoffset .6s var(--ease),stroke .3s"/></svg>
          <div class="ring-txt"><div><b>${fmt(r.percent, 1)}</b><small>FINAL %</small></div></div></div>
        <div class="stack" style="gap:8px">
          <div class="row"><span class="grade-pill ${gradeClass(r.equivalent)}" style="font-size:18px;height:36px;min-width:64px">${r.equivalent === null ? '—' : r.equivalent.toFixed(2)}</span><span class="badge ${r.status}">${STATUS_LABEL[r.status]}</span></div>
          <div class="muted" style="font-size:13px">${rank ? `Rank <b style="color:var(--text)">#${rank}</b> of ${ranked.length}` : 'Not ranked yet'} · ${Math.round(r.progress * 100)}% graded</div>
          <div class="progress" style="width:min(180px,100%)"><i style="width:${r.progress * 100}%"></i></div>
        </div>
      </div>
      ${callout}
      <div><div class="eyebrow">Category breakdown</div><div class="bars">
        ${cfg.categories.map((c, i) => { const v = r.categories[i].average; const bad = v !== null && v < cfg.passing; return `<div class="bar-row"><span>${esc(c.name)} <span class="faint">${round2(c.weight)}%</span></span><span class="track"><i style="width:${Math.min(100, v ?? 0)}%;background:${bad ? '#e11d2a' : esc(cls.data.color)}"></i><span class="pass-line" style="left:${cfg.passing}%"></span></span><span class="v" style="${bad ? 'color:var(--danger)' : ''}">${fmt(v, 1)}</span></div>`; }).join('')}
      </div></div>`;
}

function openStudent(s) {
  const cfg = cls.data.config;
  const order = visibleStudents().map((x) => x.s);
  const pos = order.findIndex((x) => x.id === s.id);
  const prev = order[pos - 1];
  const next = order[pos + 1];
  const d = drawer(`
    <div class="drawer-head"><span class="avatar" style="width:48px;height:48px;border-radius:14px;font-size:16px;background:${esc(cls.data.color)}">${esc(initials(s.name))}</span>
      <div style="min-width:0"><h2>${esc(s.name)}</h2><div class="muted" style="font-size:13px">${esc(s.sr_code || 'No SR-code')} · ${esc(cls.data.section)}</div></div>
      <button class="btn btn-ghost btn-icon close" data-close aria-label="Close">${icon('x')}</button></div>
    <div class="drawer-body">
      <div class="score-entry">
        <div class="row" style="justify-content:space-between"><div class="eyebrow" style="margin:0">${icon('edit')} Enter scores</div><span class="save-state saved" id="d-save">${icon('cloud')} Saved</span></div>
        ${cfg.categories.map((c) => `
          <div class="se-cat"><div class="se-head"><b>${esc(c.name)}</b><span class="faint">${round2(c.weight)}%${c.transmute ? ' · transmuted' : ''}</span></div>
            <div class="se-grid">${c.items.map((it) => `<label class="se-item"><span>${esc(it.label)}</span><div class="se-box"><input class="input" data-item="${it.id}" data-max="${it.max}" inputmode="decimal" enterkeyhint="next" placeholder="—" value="${isBlank(s.scores[it.id]) ? '' : esc(s.scores[it.id])}" /><em>/ ${it.max}</em></div></label>`).join('')}</div></div>`).join('')}
      </div>
      <div id="st-summary" class="stack" style="gap:18px">${studentSummaryHTML(s)}</div>
      <label class="field"><span>Notes</span><textarea class="input" id="st-notes" placeholder="Private notes about this student…">${esc(s.notes || '')}</textarea><small id="notes-state">Saved automatically</small></label>
      <div class="row"><button class="btn" id="st-edit">${icon('edit')} Edit details</button></div>
    </div>
    <div class="drawer-foot">
      <button class="btn" id="st-prev" ${prev ? '' : 'disabled'}>${icon('chevron', 'flip')} Previous</button>
      <span class="faint" style="font-size:12.5px;font-weight:600">${pos + 1} of ${order.length}</span>
      <button class="btn btn-primary" id="st-next" ${next ? '' : 'disabled'}>Next student ${icon('chevron')}</button>
    </div>`);
  const refresh = debounce(() => { $('#st-summary', d).innerHTML = studentSummaryHTML(s); }, 150);
  const inputs = $$('.se-box input', d);
  inputs.forEach((inp, i) => {
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const n = inputs[i + 1]; if (n) n.focus(); else inp.blur(); }
    });
    inp.addEventListener('input', () => {
      const raw = inp.value.trim().replace(',', '.');
      const n = raw === '' ? null : Number(raw);
      const invalid = raw !== '' && (!Number.isFinite(n) || n < 0);
      const over = Number.isFinite(n) && n > Number(inp.dataset.max);
      inp.classList.toggle('bad', invalid || over);
      if (invalid) return;
      if (n === null) delete s.scores[inp.dataset.item];
      else s.scores[inp.dataset.item] = n;
      const ds = $('#d-save', d);
      ds.className = 'save-state saving';
      ds.textContent = 'Saving…';
      queueSave(s.id, { scores: { [inp.dataset.item]: n } }, () => { ds.className = 'save-state saved'; ds.innerHTML = `${icon('cloud')} Saved`; });
      refresh();
    });
  });
  if (!Object.keys(s.scores).length) setTimeout(() => inputs[0]?.focus(), 350);
  $('#st-notes', d).oninput = debounce(async (e) => {
    $('#notes-state', d).textContent = 'Saving…';
    await api(`/students/${s.id}`, { method: 'PATCH', body: { notes: e.target.value } });
    s.notes = e.target.value;
    $('#notes-state', d).textContent = 'Saved';
  }, 600);
  $('#st-edit', d).onclick = () => editStudentModal(s);
  if (prev) $('#st-prev', d).onclick = () => openStudent(prev);
  if (next) $('#st-next', d).onclick = () => openStudent(next);
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------
function importModal() {
  const m = modal({
    title: 'Import students & scores',
    subtitle: 'Upload an Excel (.xlsx) or CSV file. We match the SR-Code and Name columns, plus any score columns whose headers match this class\'s items (A1, PVR1, Q1, ME…).',
    body: `
      <div class="stack">
        <label class="dropzone" id="dz">${icon('upload')}<b>Drop a file here or click to browse</b><span class="muted" id="dz-name">.xlsx or .csv · up to 10 MB</span><input type="file" id="dz-file" accept=".xlsx,.csv" hidden /></label>
        <div class="seg" id="imp-mode"><button class="on" data-k="merge">Merge with existing</button><button data-k="replace">Replace roster</button></div>
        <div class="callout info">${icon('info')}<div><b>Tip</b><p>Works with exports from the old desktop app (student_grades.xlsx) — scores come in automatically. <a href="/api/template.xlsx" style="text-decoration:underline">Download a blank template</a>.</p></div></div>
        <div id="imp-err"></div>
      </div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="imp-go" disabled>${icon('upload')} Import</button>`,
  });
  let file = null;
  let mode = 'merge';
  const dz = $('#dz', m);
  const pick = (f) => { file = f; $('#dz-name', m).textContent = f ? `${f.name} · ${(f.size / 1024).toFixed(1)} KB` : ''; $('#imp-go', m).disabled = !f; };
  $('#dz-file', m).onchange = (e) => pick(e.target.files[0]);
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); pick(e.dataTransfer.files[0]); };
  $$('#imp-mode button', m).forEach((b) => (b.onclick = () => { mode = b.dataset.k; $$('#imp-mode button', m).forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#imp-go', m).onclick = async (e) => {
    setBusy(e.currentTarget, true);
    try {
      const r = await api(`/classes/${cls.data.id}/import?mode=${mode}&filename=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
      toast(`Imported: ${r.added} added, ${r.updated} updated${r.matchedItems ? `, ${r.matchedItems} score columns` : ''}`);
      route();
    } catch (err) { setBusy(e.currentTarget, false); $('#imp-err', m).innerHTML = `<div class="form-err">${esc(err.message)}</div>`; }
  };
}

// ---------------------------------------------------------------------------
// Insights
// ---------------------------------------------------------------------------
function renderInsights(root) {
  const cfg = cls.data.config;
  const st = classStats(cfg, cls.students);
  const withRes = cls.students.map((s, i) => ({ s, r: st.results[i] })).filter((x) => x.r.percent !== null);
  const top = [...withRes].sort((a, b) => b.r.percent - a.r.percent).slice(0, 6);
  const low = withRes.filter((x) => x.r.status === 'failed' || x.r.status === 'at-risk').sort((a, b) => a.r.percent - b.r.percent);
  const bins = Array.from({ length: 10 }, (_, i) => ({ label: i === 9 ? '90–100' : `${i * 10}–${i * 10 + 9}`, n: 0, lo: i * 10 }));
  withRes.forEach(({ r }) => { bins[Math.min(9, Math.floor(r.percent / 10))].n++; });
  const visibleBins = bins.slice(3);
  visibleBins[0].label = '< 40';
  visibleBins[0].n = bins.slice(0, 4).reduce((a, b) => a + b.n, 0);
  const items = cfg.categories.flatMap((c) => c.items.map((it) => ({ c, it })));
  const itemAvg = items.map(({ c, it }) => {
    const v = cls.students.map((s) => toNum(s.scores[it.id])).filter((x) => x !== null).map((n) => (c.transmute ? (n / it.max) * 62.5 + 37.5 : (n / it.max) * 100));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  });
  root.innerHTML = `
    <div class="ins-grid">
      <div class="card"><div class="card-head"><div><h3>Final grade spread</h3><p>How many students fall into each percentage band</p></div></div><div class="card-body"><div class="chart-box"><canvas id="ch-hist"></canvas></div></div></div>
      <div class="card"><div class="card-head"><div><h3>Category performance</h3><p>Class average per category vs passing mark</p></div></div><div class="card-body"><div class="chart-box"><canvas id="ch-cat"></canvas></div></div></div>
      <div class="card" style="grid-column:1/-1"><div class="card-head"><div><h3>Item difficulty</h3><p>Average score per assessment item — lower bars point to topics worth revisiting</p></div></div><div class="card-body"><div class="chart-box" style="height:240px"><canvas id="ch-items"></canvas></div></div></div>
      <div class="card"><div class="card-head"><div><h3>Top performers</h3><p>Highest final percentages</p></div></div>
        <div class="list rank">${top.map(({ s, r }, i) => `<div class="list-item" data-open="${s.id}" style="cursor:pointer"><span class="pos">${i + 1}</span><div class="li-main"><b>${esc(s.name)}</b><small>${esc(s.sr_code)}</small></div><b>${fmt(r.percent)}%</b><span class="grade-pill ${gradeClass(r.equivalent)}">${r.equivalent.toFixed(2)}</span></div>`).join('') || `<div class="empty-state">${icon('trophy')}<b>No grades yet</b></div>`}</div></div>
      <div class="card"><div class="card-head"><div><h3>Intervention list</h3><p>Students below ${cfg.passing}% and what they need</p></div></div>
        <div class="list">${low.map(({ s, r }) => { const n = neededToPass(cfg, s.scores); return `<div class="list-item" data-open="${s.id}" style="cursor:pointer"><span class="avatar" style="background:#e11d2a">${esc(initials(s.name))}</span><div class="li-main"><b>${esc(s.name)}</b><small>${n?.needed !== undefined ? `Needs ${n.needed}% avg on ${n.items} remaining` : n?.impossible ? 'Cannot reach passing' : 'All items graded'}</small></div><b style="color:var(--danger)">${fmt(r.percent)}%</b></div>`; }).join('') || `<div class="empty-state">${icon('checkCircle')}<b>No one is at risk</b>Great work, class!</div>`}</div></div>
    </div>`;
  $$('[data-open]', root).forEach((el) => (el.onclick = () => openStudent(cls.students.find((x) => x.id === Number(el.dataset.open)))));
  const color = cls.data.color;
  makeChart($('#ch-hist'), {
    type: 'bar',
    data: { labels: visibleBins.map((b) => b.label), datasets: [{ data: visibleBins.map((b) => b.n), backgroundColor: visibleBins.map((b) => (b.lo >= 70 ? (b.lo >= 80 ? color : '#f59e0b') : '#e11d2a')), borderRadius: 8, maxBarThickness: 48 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: scaleOpts({ grid: { display: false } }), y: scaleOpts({ beginAtZero: true, ticks: { precision: 0, padding: 8 } }) } },
  });
  makeChart($('#ch-cat'), {
    type: 'bar',
    data: { labels: st.categoryAverages.map((c) => c.name), datasets: [
      { label: 'Average', data: st.categoryAverages.map((c) => (c.average === null ? null : round2(c.average))), backgroundColor: st.categoryAverages.map((c) => (c.average !== null && c.average < cfg.passing ? '#e11d2a' : color)), borderRadius: 8, maxBarThickness: 26 },
    ] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: scaleOpts({ min: 0, max: 100 }), y: scaleOpts({ grid: { display: false } }) } },
  });
  makeChart($('#ch-items'), {
    type: 'line',
    data: { labels: items.map(({ it }) => it.label), datasets: [
      { label: 'Average %', data: itemAvg.map((v) => (v === null ? null : round2(v))), borderColor: color, backgroundColor: color + '22', fill: true, tension: 0.35, pointRadius: 4, pointBackgroundColor: color, spanGaps: true },
      { label: 'Passing', data: items.map(() => cfg.passing), borderColor: '#a8a29e', borderDash: [6, 6], pointRadius: 0, borderWidth: 1.5 },
    ] },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } }, scales: { x: scaleOpts({ grid: { display: false } }), y: scaleOpts({ min: 0, max: 100 }) } },
  });
}

// ---------------------------------------------------------------------------
// Grading scheme editor
// ---------------------------------------------------------------------------
function renderScheme(root) {
  const cfg = JSON.parse(JSON.stringify(cls.data.config));
  const draw = () => {
    const sum = cfg.categories.reduce((a, c) => a + Number(c.weight || 0), 0);
    const ok = Math.abs(sum - 100) < 0.001;
    root.innerHTML = `
    <div class="dash-grid">
      <div class="stack" style="gap:14px">
        <div class="weight-meter ${ok ? '' : 'bad'}"><span>Total weight</span><span class="wm-bar">${cfg.categories.map((c, i) => `<i style="width:${Math.min(100, c.weight)}%;background:${COLORS[i % COLORS.length]}" title="${esc(c.name)}"></i>`).join('')}</span><span>${round2(sum)}%</span>${ok ? icon('checkCircle') : icon('alert')}</div>
        ${cfg.categories.map((c, ci) => `
          <div class="cat-edit" data-ci="${ci}">
            <div class="cat-row">
              <label class="field"><span>Category</span><input class="input" data-k="name" value="${esc(c.name)}" /></label>
              <label class="field"><span>Weight %</span><input class="input" data-k="weight" type="number" min="0" max="100" step="0.5" value="${c.weight}" /></label>
              <label class="field"><span>Group</span><select class="input" data-k="group">${cfg.groups.map((g) => `<option value="${g.id}" ${g.id === c.group ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
              <label class="check" style="height:40px" title="Exam-style transmutation: score ÷ max × 62.5 + 37.5"><input type="checkbox" data-k="transmute" ${c.transmute ? 'checked' : ''} /> Transmute</label>
              <div class="row" style="gap:2px"><button class="btn btn-ghost btn-sm btn-icon" data-move="-1" title="Move up" ${ci === 0 ? 'disabled' : ''} style="transform:rotate(-90deg)">${icon('chevron')}</button><button class="btn btn-ghost btn-sm btn-icon" data-move="1" title="Move down" ${ci === cfg.categories.length - 1 ? 'disabled' : ''} style="transform:rotate(90deg)">${icon('chevron')}</button></div>
              <button class="btn btn-ghost btn-sm btn-icon btn-danger" data-delcat title="Remove category">${icon('trash')}</button>
            </div>
            <div class="items">${c.items.map((it, ii) => `<span class="item-chip" data-ii="${ii}"><input class="lbl" data-ik="label" value="${esc(it.label)}" aria-label="Item label" /><span>/</span><input class="mx" data-ik="max" type="number" min="1" value="${it.max}" aria-label="Max score" /><button data-delitem title="Remove item">${icon('x')}</button></span>`).join('')}
              <button class="add-chip" data-additem>${icon('plus')} Item</button></div>
          </div>`).join('')}
        <div class="row"><button class="btn" id="sc-addcat">${icon('plus')} Add category</button><div class="spacer"></div><button class="btn" id="sc-reset">Discard changes</button><button class="btn btn-primary" id="sc-save" ${ok ? '' : 'disabled'}>${icon('check')} Save scheme</button></div>
        <div id="sc-err"></div>
      </div>
      <div class="stack" style="gap:20px;align-content:start">
        <div class="card"><div class="card-head"><div><h3>Rules</h3><p>How final grades are computed</p></div></div><div class="card-body stack">
          <label class="field"><span>Passing mark (%)</span><input class="input" id="sc-pass" type="number" min="0" max="100" value="${cfg.passing}" /></label>
          <div class="field"><span>Blank scores</span><div class="seg" id="sc-blank"><button data-k="exclude" class="${cfg.blankMode !== 'zero' ? 'on' : ''}">Not yet graded</button><button data-k="zero" class="${cfg.blankMode === 'zero' ? 'on' : ''}">Count as zero</button></div>
            <small>${cfg.blankMode === 'zero' ? 'Blanks are 0 — use at end of term.' : 'Shows a projected grade from what has been graded so far.'}</small></div>
          <div class="field"><span>Groups</span>${cfg.groups.map((g, gi) => `<div class="row" data-gi="${gi}"><input type="color" value="${esc(g.color)}" data-gk="color" style="width:40px;height:36px;border:0;background:none;padding:0" /><input class="input" data-gk="name" value="${esc(g.name)}" /></div>`).join('')}</div>
        </div></div>
        <div class="card"><div class="card-head"><div><h3>Grade scale</h3><p>Percentage (rounded) → equivalent</p></div></div>
          <table class="scale-table">${DEFAULT_SCALE.map((s, i) => `<tr><td>${i === DEFAULT_SCALE.length - 1 ? `Below ${DEFAULT_SCALE[i - 1].min}` : i === 0 ? `${s.min} – 100` : `${s.min} – ${DEFAULT_SCALE[i - 1].min - 1}`}</td><td style="text-align:right"><span class="grade-pill ${gradeClass(s.eq)}">${s.eq.toFixed(2)}</span></td></tr>`).join('')}</table></div>
      </div>
    </div>`;
    bind();
  };
  const bind = () => {
    $$('.cat-edit', root).forEach((box) => {
      const c = cfg.categories[Number(box.dataset.ci)];
      $$('[data-k]', box).forEach((inp) => (inp.onchange = inp.oninput = () => {
        const k = inp.dataset.k;
        c[k] = k === 'transmute' ? inp.checked : k === 'weight' ? Number(inp.value) : inp.value;
        if (k === 'name') c.short = inp.value.slice(0, 4).toUpperCase();
        if (k === 'weight' && inp.type === 'number') { const pos = inp.selectionStart; const el = document.activeElement === inp; draw(); if (el) { const n = $(`.cat-edit[data-ci="${box.dataset.ci}"] [data-k=weight]`, root); n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* number */ } } }
      }));
      $$('.item-chip', box).forEach((chip) => {
        const it = c.items[Number(chip.dataset.ii)];
        $$('[data-ik]', chip).forEach((inp) => (inp.oninput = () => { it[inp.dataset.ik] = inp.dataset.ik === 'max' ? Number(inp.value) : inp.value; }));
        $('[data-delitem]', chip).onclick = () => { if (c.items.length > 1) { c.items.splice(Number(chip.dataset.ii), 1); draw(); } else toast('A category needs at least one item', 'err'); };
      });
      $('[data-additem]', box).onclick = () => { c.items.push({ id: `${c.id}_${uid()}`, label: `${c.short || 'I'}${c.items.length + 1}`, max: c.items[c.items.length - 1]?.max || 100 }); draw(); };
      $('[data-delcat]', box).onclick = () => { if (cfg.categories.length > 1) { cfg.categories.splice(Number(box.dataset.ci), 1); draw(); } };
      $$('[data-move]', box).forEach((b) => (b.onclick = () => { const i = Number(box.dataset.ci); const j = i + Number(b.dataset.move); [cfg.categories[i], cfg.categories[j]] = [cfg.categories[j], cfg.categories[i]]; draw(); }));
    });
    $('#sc-addcat', root).onclick = () => { const id = 'cat_' + uid(); cfg.categories.push({ id, name: 'New category', short: 'NEW', group: cfg.groups[0]?.id, weight: 0, transmute: false, items: [{ id: `${id}_1`, label: 'N1', max: 100 }] }); draw(); };
    $('#sc-reset', root).onclick = () => renderScheme(root);
    $('#sc-pass', root).oninput = (e) => (cfg.passing = Number(e.target.value));
    $$('#sc-blank button', root).forEach((b) => (b.onclick = () => { cfg.blankMode = b.dataset.k; draw(); }));
    $$('[data-gi]', root).forEach((row) => $$('[data-gk]', row).forEach((inp) => (inp.oninput = () => (cfg.groups[Number(row.dataset.gi)][inp.dataset.gk] = inp.value))));
    $('#sc-save', root).onclick = async (e) => {
      const errs = validateConfig(cfg);
      if (errs.length) { $('#sc-err', root).innerHTML = `<div class="form-err">${errs.map(esc).join('<br>')}</div>`; return; }
      setBusy(e.currentTarget, true);
      try {
        const r = await api(`/classes/${cls.data.id}`, { method: 'PATCH', body: { config: cfg } });
        cls.data = r.class;
        toast('Grading scheme saved — grades recalculated');
        updateHeroStats();
        renderScheme(root);
      } catch (err) { setBusy(e.currentTarget, false); $('#sc-err', root).innerHTML = `<div class="form-err">${esc(err.message)}</div>`; }
    };
  };
  draw();
}

// ============================================================================
// Print view
// ============================================================================
async function renderPrint(id) {
  const { class: c, students } = await api(`/classes/${id}`);
  const cfg = c.config;
  const st = classStats(cfg, students);
  document.title = `${c.code} ${c.section} — Class Record`;
  document.documentElement.dataset.theme = 'light';
  $('#app').innerHTML = `
  <div class="print-bar"><button class="btn btn-primary" onclick="window.print()">${icon('printer')} Print / Save as PDF</button><a class="btn" href="/classes/${c.id}">${icon('chevron')} Back to gradebook</a><span class="muted">Tip: choose landscape and “Fit to page”.</span></div>
  <div class="print-doc">
    <div class="pd-head"><img src="/img/logo.svg" alt="" /><div><h1>Class Record — ${esc(c.code)} ${esc(c.title)}</h1><p>Spartan Grading System</p></div></div>
    <div class="pd-meta">
      <div><b>Section</b>${esc(c.section)}</div><div><b>Instructor</b>${esc(c.instructor)}</div><div><b>Term</b>${esc(c.term)}</div><div><b>Schedule</b>${esc(c.schedule)}</div>
      <div><b>Students</b>${st.count}</div><div><b>Class average</b>${fmt(st.average)}%</div><div><b>Passing rate</b>${pct(st.passRate)}</div><div><b>Printed</b>${new Date().toLocaleString('en-PH')}</div>
    </div>
    <table>
      <thead>
        <tr><th rowspan="2">#</th><th rowspan="2">SR-Code</th><th rowspan="2">Name</th>${cfg.categories.map((x) => `<th colspan="${x.items.length + 1}">${esc(x.name)} (${round2(x.weight)}%)</th>`).join('')}<th rowspan="2">Final %</th><th rowspan="2">Grade</th><th rowspan="2">Remarks</th></tr>
        <tr>${cfg.categories.map((x) => x.items.map((it) => `<th>${esc(it.label)}<br>/${it.max}</th>`).join('') + '<th>Ave</th>').join('')}</tr>
      </thead>
      <tbody>${students.map((s, i) => { const r = st.results[i]; const bad = r.status === 'failed' || r.status === 'at-risk'; return `<tr><td>${i + 1}</td><td>${esc(s.sr_code)}</td><td class="l">${esc(s.name)}</td>${cfg.categories.map((x, ci) => x.items.map((it) => `<td>${isBlank(s.scores[it.id]) ? '' : esc(s.scores[it.id])}</td>`).join('') + `<td class="${r.categories[ci].average !== null && r.categories[ci].average < cfg.passing ? 'fail' : ''}"><b>${fmt(r.categories[ci].average)}</b></td>`).join('')}<td><b>${fmt(r.percent)}</b></td><td class="${bad ? 'fail' : ''}"><b>${r.equivalent === null ? '' : r.equivalent.toFixed(2)}</b></td><td class="${bad ? 'fail' : ''}">${STATUS_LABEL[r.status]}</td></tr>`; }).join('')}</tbody>
    </table>
    <div class="sign"><div>${esc(c.instructor) || '&nbsp;'}<small>Instructor</small></div><div>&nbsp;<small>Department Chair</small></div><div>&nbsp;<small>Dean</small></div></div>
  </div>`;
}

// ============================================================================
// Users & settings
// ============================================================================
async function renderUsers(el) {
  crumbs([['Users', '/users']]);
  const { users } = await api('/users');
  el.innerHTML = `
  <div class="page">
    <div class="page-head"><div><div class="eyebrow">${icon('users')} Workspace</div><h1>Users</h1><p>Faculty and admins who can sign in to this grading system.</p></div><div class="spacer"></div><button class="btn btn-primary" id="u-add">${icon('plus')} Add user</button></div>
    <div class="card"><table class="table"><thead><tr><th>User</th><th>Username</th><th>Role</th><th>Added</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr><td><div class="row"><span class="avatar">${esc(initials(u.name))}</span><b>${esc(u.name)}</b>${u.id === state.user.id ? '<span class="badge plain on-track">You</span>' : ''}</div></td><td class="muted">@${esc(u.username)}</td><td><span class="badge plain ${u.role === 'admin' ? 'failed' : 'empty'}">${esc(u.role)}</span></td><td class="muted">${new Date(u.created_at.replace(' ', 'T') + 'Z').toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' })}</td>
        <td style="text-align:right"><button class="btn btn-ghost btn-sm" data-reset="${u.id}" data-name="${esc(u.name)}">${icon('lock')} Reset password</button>${u.id !== state.user.id ? `<button class="btn btn-ghost btn-sm btn-icon btn-danger" data-del="${u.id}" data-name="${esc(u.name)}" title="Remove">${icon('trash')}</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>
  </div>`;
  $('#u-add').onclick = () => {
    const m = modal({
      title: 'Add user',
      body: `<form id="u-form" class="stack"><label class="field"><span>Full name</span><input class="input" name="name" required /></label>
        <div class="grid-2"><label class="field"><span>Username</span><input class="input" name="username" required /></label><label class="field"><span>Role</span><select class="input" name="role"><option value="faculty">Faculty</option><option value="admin">Admin</option></select></label></div>
        <label class="field"><span>Temporary password</span><input class="input" name="password" type="text" value="${uid()}${uid()}" required /><small>Share this with the user and ask them to change it after signing in.</small></label><div id="u-err"></div></form>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="u-save">Add user</button>`,
    });
    $('#u-save', m).onclick = async (e) => {
      setBusy(e.currentTarget, true);
      try { await api('/users', { method: 'POST', body: formData($('#u-form', m)) }); toast('User added'); route(); } catch (err) { setBusy(e.currentTarget, false); $('#u-err', m).innerHTML = `<div class="form-err">${esc(err.message)}</div>`; }
    };
  };
  $$('[data-reset]', el).forEach((b) => (b.onclick = () => {
    const m = modal({
      title: `Reset password for ${b.dataset.name}`,
      body: `<label class="field"><span>New password</span><input class="input" id="rp" value="${uid()}${uid()}" /></label><div id="rp-err" style="margin-top:12px"></div>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" id="rp-save">Reset password</button>`,
    });
    $('#rp-save', m).onclick = async () => {
      try { await api(`/users/${b.dataset.reset}`, { method: 'PATCH', body: { password: $('#rp', m).value } }); toast('Password reset'); closeOverlays(); } catch (err) { $('#rp-err', m).innerHTML = `<div class="form-err">${esc(err.message)}</div>`; }
    };
  }));
  $$('[data-del]', el).forEach((b) => (b.onclick = () => confirmModal({
    title: `Remove ${b.dataset.name}?`, body: 'They will no longer be able to sign in. Class records are not affected.', confirm: 'Remove user', danger: true,
    onConfirm: async () => { await api(`/users/${b.dataset.del}`, { method: 'DELETE' }); toast('User removed'); route(); },
  })));
}

function renderSettings(el) {
  crumbs([['Settings', '/settings']]);
  const theme = document.documentElement.dataset.theme;
  el.innerHTML = `
  <div class="page" style="max-width:880px">
    <div class="page-head"><div><div class="eyebrow">${icon('settings')} Preferences</div><h1>Settings</h1><p>Manage your profile, security and appearance.</p></div></div>
    <div class="stack" style="gap:20px">
      <div class="card"><div class="card-head"><div><h3>Profile</h3><p>How your name appears across the app</p></div></div>
        <form class="card-body stack" id="pf"><div class="grid-2"><label class="field"><span>Display name</span><input class="input" name="name" value="${esc(state.user.name)}" /></label><label class="field"><span>Username</span><input class="input" value="@${esc(state.user.username)}" disabled /></label></div>
        <div class="row"><div class="spacer"></div><button class="btn btn-primary">Save profile</button></div></form></div>
      <div class="card"><div class="card-head"><div><h3>Password</h3><p>Use at least 6 characters</p></div></div>
        <form class="card-body stack" id="pw"><div class="grid-3"><label class="field"><span>Current password</span><input class="input" type="password" name="current" autocomplete="current-password" /></label><label class="field"><span>New password</span><input class="input" type="password" name="next" autocomplete="new-password" /></label><label class="field"><span>Confirm new password</span><input class="input" type="password" name="confirm" autocomplete="new-password" /></label></div>
        <div id="pw-err"></div><div class="row"><div class="spacer"></div><button class="btn btn-primary">Update password</button></div></form></div>
      <div class="card"><div class="card-head"><div><h3>Appearance</h3><p>Choose light or dark mode</p></div><div class="spacer"></div><div class="seg" id="th"><button data-k="light" class="${theme === 'light' ? 'on' : ''}">${'Light'}</button><button data-k="dark" class="${theme === 'dark' ? 'on' : ''}">Dark</button></div></div></div>
      <div class="card"><div class="card-head"><div><h3>Keyboard shortcuts</h3><p>Work faster in the gradebook</p></div></div>
        <div class="card-body"><table class="scale-table">
          <tr><td><span class="kbd">Ctrl</span> <span class="kbd">K</span></td><td>Search students &amp; classes</td></tr>
          <tr><td><span class="kbd">↑</span> <span class="kbd">↓</span> <span class="kbd">Enter</span></td><td>Move between rows in the gradebook</td></tr>
          <tr><td><span class="kbd">←</span> <span class="kbd">→</span></td><td>Move across score cells</td></tr>
          <tr><td><span class="kbd">Esc</span></td><td>Close dialogs and panels</td></tr></table></div></div>
    </div>
  </div>`;
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/me', { method: 'PATCH', body: formData(e.target) }); state.user = r.user; toast('Profile saved'); route(); } catch (err) { toast(err.message, 'err'); }
  };
  $('#pw').onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    if (d.next !== d.confirm) { $('#pw-err').innerHTML = '<div class="form-err">New passwords don\'t match.</div>'; return; }
    try { await api('/me/password', { method: 'POST', body: d }); state.weakPassword = false; e.target.reset(); $('#pw-err').innerHTML = ''; toast('Password updated'); } catch (err) { $('#pw-err').innerHTML = `<div class="form-err">${esc(err.message)}</div>`; }
  };
  $$('#th button').forEach((b) => (b.onclick = () => { document.documentElement.dataset.theme = b.dataset.k; localStorage.setItem('sgs-theme', b.dataset.k); route(); }));
}

// ============================================================================
// Overlays: modal, drawer, menu, confirm, palette
// ============================================================================
function closeOverlays() { $('#modal-root').innerHTML = ''; $('.menu')?.remove(); }

function modal({ title, subtitle = '', body, foot = '', size = '' }) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay" data-close></div><div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-head"><div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div><button class="btn btn-ghost btn-icon btn-sm close" data-close aria-label="Close">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  $$('[data-close]', root).forEach((b) => (b.onclick = closeOverlays));
  const m = $('.modal', root);
  setTimeout(() => $('input:not([type=hidden]):not([disabled]), select, textarea', m)?.focus(), 30);
  return m;
}

function drawer(html) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay" data-close></div><aside class="drawer" role="dialog" aria-modal="true">${html}</aside>`;
  $$('[data-close]', root).forEach((b) => (b.onclick = () => {
    closeOverlays();
    if (location.search) history.replaceState({}, '', location.pathname);
    if (cls.data && $('#sheet-wrap')) drawTable();
  }));
  return $('.drawer', root);
}

function confirmModal({ title, body, confirm = 'Confirm', danger, onConfirm }) {
  const m = modal({ title, body: `<p style="margin:0" class="muted">${body}</p>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'btn-primary' : 'btn-dark'}" id="cf-go">${esc(confirm)}</button>` });
  $('#cf-go', m).onclick = async (e) => {
    setBusy(e.currentTarget, true);
    try { await onConfirm(); closeOverlays(); } catch (err) { setBusy(e.currentTarget, false); toast(err.message, 'err'); }
  };
}

function popMenu(anchor, items) {
  $('.menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.innerHTML = items.map((it, i) => (it ? `<button data-i="${i}" class="${it[3] || ''}">${icon(it[0])}${esc(it[1])}</button>` : '<hr>')).join('');
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth;
  menu.style.top = `${r.bottom + window.scrollY + 6}px`;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
  if (r.bottom + menu.offsetHeight > window.innerHeight) menu.style.top = `${r.top + window.scrollY - menu.offsetHeight - 6}px`;
  $$('button', menu).forEach((b) => (b.onclick = () => { menu.remove(); items[Number(b.dataset.i)][2](); }));
  setTimeout(() => document.addEventListener('click', function off(e) { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', off); } }), 0);
}

async function openPalette() {
  if ($('.palette')) return;
  const root = $('#modal-root');
  root.innerHTML = `<div class="overlay" data-close></div><div class="palette"><span class="pi">${icon('search')}</span><input placeholder="Search students, classes, pages…" id="pl-q" /><div class="results" id="pl-r"></div></div>`;
  $('[data-close]', root).onclick = closeOverlays;
  const all = [];
  const pages = [['Dashboard', '/', 'home'], ['All classes', '/classes', 'book'], ['Settings', '/settings', 'settings']];
  if (state.user.role === 'admin') pages.push(['Users', '/users', 'users']);
  pages.forEach(([t, h, i]) => all.push({ t, h, i, sub: 'Page', kind: 'Pages' }));
  state.classes.forEach((c) => all.push({ t: `${c.code} · ${c.section}`, h: `/classes/${c.id}`, i: 'book', sub: `${c.student_count} students`, kind: 'Classes' }));
  const draw = (q) => {
    const ql = q.toLowerCase();
    const list = all.filter((x) => !ql || x.t.toLowerCase().includes(ql) || (x.sr || '').includes(ql)).slice(0, 30);
    let kind = '';
    $('#pl-r').innerHTML = list.map((x, i) => `${x.kind !== kind ? `<div class="group-label">${(kind = x.kind)}</div>` : ''}<div class="res ${i === 0 ? 'on' : ''}" data-h="${x.h}">${icon(x.i)}<span>${esc(x.t)}</span><small>${esc(x.sub)}</small></div>`).join('') || '<div class="empty-state">No results</div>';
    $$('.res', root).forEach((r) => (r.onclick = () => { closeOverlays(); navigate(r.dataset.h); }));
  };
  draw('');
  const q = $('#pl-q');
  q.focus();
  q.oninput = () => draw(q.value);
  q.onkeydown = (e) => {
    const rs = $$('.res', root);
    const i = rs.findIndex((r) => r.classList.contains('on'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); rs[i]?.classList.remove('on'); const n = rs[(i + (e.key === 'ArrowDown' ? 1 : -1) + rs.length) % rs.length]; n?.classList.add('on'); n?.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter' && rs[i]) { closeOverlays(); navigate(rs[i].dataset.h); }
  };
  // load students across classes (lazy)
  const details = await Promise.all(state.classes.map((c) => api(`/classes/${c.id}`).catch(() => null)));
  details.filter(Boolean).forEach(({ class: c, students }) => students.forEach((s) => all.push({ t: s.name, sr: s.sr_code.toLowerCase(), h: `/classes/${c.id}?student=${s.id}`, i: 'user', sub: `${s.sr_code} · ${c.section}`, kind: 'Students' })));
  if ($('#pl-q')) draw($('#pl-q').value);
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && state.user) { e.preventDefault(); openPalette(); }
  if (e.key === 'Escape' && $('#modal-root').innerHTML) { const c = $('#modal-root [data-close]'); c ? c.click() : closeOverlays(); }
});

route();
