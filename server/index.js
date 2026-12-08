import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, hashPassword, verifyPassword, logActivity } from './db.js';
import { exportClass, parseUpload } from './excel.js';
import { defaultConfig, validateConfig, computeStudent, classStats } from '../public/js/grading.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const SESSION_DAYS = 14;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// ---------- helpers ----------
const parseCookies = (h = '') =>
  Object.fromEntries(
    h.split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))];
    }),
  );

function setSession(res, req, token) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sgs_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}

const publicUser = (u) => u && { id: u.id, username: u.username, name: u.name, role: u.role };

function auth(req, res, next) {
  const token = parseCookies(req.headers.cookie).sgs_session;
  if (token) {
    const row = db
      .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?')
      .get(token, Date.now());
    if (row) {
      req.user = row;
      return next();
    }
  }
  res.status(401).json({ error: 'Please sign in.' });
}

const adminOnly = (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only.' }));

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function loadClass(id) {
  const c = db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
  if (!c) return null;
  return { ...c, config: JSON.parse(c.config) };
}
const loadStudents = (classId) =>
  db
    .prepare('SELECT * FROM students WHERE class_id = ? ORDER BY name COLLATE NOCASE')
    .all(classId)
    .map((s) => ({ ...s, scores: JSON.parse(s.scores) }));

const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);

function cleanScores(cfg, scores) {
  const allowed = new Set(cfg.categories.flatMap((c) => c.items.map((i) => i.id)));
  const out = {};
  for (const [k, v] of Object.entries(scores || {})) {
    if (!allowed.has(k)) continue;
    if (v === '' || v === null || v === undefined) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0 && n <= 100000) out[k] = n;
  }
  return out;
}

// ---------- auth ----------
const attempts = new Map();
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const a = attempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 10 * 60 * 1000) Object.assign(a, { n: 0, t: Date.now() });
  if (a.n >= 10) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  const username = str(req.body?.username, 60);
  const password = String(req.body?.password ?? '');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!u || !verifyPassword(password, u.password_hash)) {
    a.n++;
    attempts.set(ip, a);
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  attempts.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(token, u.id, Date.now() + SESSION_DAYS * 86400000);
  setSession(res, req, token);
  logActivity(u, 'Signed in');
  res.json({ user: publicUser(u), weakPassword: verifyPassword(u.username, u.password_hash) });
});

app.post('/api/logout', (req, res) => {
  const token = parseCookies(req.headers.cookie).sgs_session;
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', 'sgs_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
  res.json({ ok: true });
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api', auth);

app.get('/api/me', (req, res) => res.json({ user: publicUser(req.user), weakPassword: verifyPassword(req.user.username, req.user.password_hash) }));

app.post('/api/me/password', (req, res) => {
  const { current, next } = req.body || {};
  if (!verifyPassword(String(current ?? ''), req.user.password_hash)) return res.status(400).json({ error: 'Current password is incorrect.' });
  if (String(next ?? '').length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(next)), req.user.id);
  logActivity(req.user, 'Changed password');
  res.json({ ok: true });
});

app.patch('/api/me', (req, res) => {
  const name = str(req.body?.name, 80);
  if (!name) return res.status(400).json({ error: 'Name is required.' });
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id);
  res.json({ user: publicUser({ ...req.user, name }) });
});

// ---------- users (admin) ----------
app.get('/api/users', adminOnly, (req, res) => {
  res.json({ users: db.prepare('SELECT id, username, name, role, created_at FROM users ORDER BY id').all() });
});
app.post('/api/users', adminOnly, (req, res) => {
  const username = str(req.body?.username, 40).toLowerCase();
  const name = str(req.body?.name, 80);
  const password = String(req.body?.password ?? '');
  const role = req.body?.role === 'admin' ? 'admin' : 'faculty';
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) return res.status(400).json({ error: 'Username: 3–40 letters, numbers, dot, dash or underscore.' });
  if (!name) return res.status(400).json({ error: 'Name is required.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'That username is taken.' });
  db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)').run(username, name, hashPassword(password), role);
  logActivity(req.user, 'Added user', `${name} (@${username})`);
  res.json({ ok: true });
});
app.patch('/api/users/:id', adminOnly, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  if (req.body?.password) {
    if (String(req.body.password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(req.body.password)), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? ').run(u.id);
  }
  if (req.body?.role && u.id !== req.user.id) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(req.body.role === 'admin' ? 'admin' : 'faculty', u.id);
  if (req.body?.name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(str(req.body.name, 80), u.id);
  logActivity(req.user, 'Updated user', `@${u.username}`);
  res.json({ ok: true });
});
app.delete('/api/users/:id', adminOnly, (req, res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: "You can't delete your own account." });
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  logActivity(req.user, 'Removed user', `@${u.username}`);
  res.json({ ok: true });
});

// ---------- dashboard ----------
app.get('/api/dashboard', (req, res) => {
  const classes = db.prepare('SELECT * FROM classes WHERE archived = 0 ORDER BY code, section').all();
  const summary = classes.map((c) => {
    const cfg = JSON.parse(c.config);
    const studs = loadStudents(c.id);
    const st = classStats(cfg, studs);
    const atRisk = studs
      .map((s, i) => ({ id: s.id, name: s.name, sr_code: s.sr_code, ...st.results[i] }))
      .filter((r) => r.status === 'failed' || r.status === 'at-risk')
      .map((r) => ({ id: r.id, name: r.name, sr_code: r.sr_code, percent: r.percent, equivalent: r.equivalent, status: r.status }));
    const { results, ...rest } = st;
    void results;
    return { id: c.id, code: c.code, section: c.section, title: c.title, color: c.color, stats: rest, atRisk };
  });
  const activity = db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 12').all();
  res.json({ classes: summary, activity });
});

// ---------- classes ----------
app.get('/api/classes', (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count
       FROM classes c ORDER BY c.archived, c.code, c.section`,
    )
    .all();
  res.json({
    classes: rows.map((c) => {
      const cfg = JSON.parse(c.config);
      const st = classStats(cfg, loadStudents(c.id));
      return { ...c, config: undefined, average: st.average, passRate: st.passRate, completion: st.completion };
    }),
  });
});

app.post('/api/classes', (req, res) => {
  const b = req.body || {};
  const code = str(b.code, 40);
  const section = str(b.section, 40);
  if (!code || !section) return res.status(400).json({ error: 'Course code and section are required.' });
  let cfg = defaultConfig();
  if (b.copyFrom) {
    const src = loadClass(b.copyFrom);
    if (src) cfg = src.config;
  }
  const r = db
    .prepare('INSERT INTO classes (code, section, title, instructor, term, schedule, color, config) VALUES (?,?,?,?,?,?,?,?)')
    .run(code, section, str(b.title), str(b.instructor), str(b.term), str(b.schedule), str(b.color, 9) || '#e11d2a', JSON.stringify(cfg));
  logActivity(req.user, 'Created class', `${code} · ${section}`, r.lastInsertRowid);
  res.json({ id: Number(r.lastInsertRowid) });
});

app.get('/api/classes/:id', (req, res) => {
  const c = loadClass(req.params.id);
  if (!c) return res.status(404).json({ error: 'Class not found.' });
  res.json({ class: c, students: loadStudents(c.id) });
});

app.patch('/api/classes/:id', (req, res) => {
  const c = loadClass(req.params.id);
  if (!c) return res.status(404).json({ error: 'Class not found.' });
  const b = req.body || {};
  const next = {
    code: b.code !== undefined ? str(b.code, 40) : c.code,
    section: b.section !== undefined ? str(b.section, 40) : c.section,
    title: b.title !== undefined ? str(b.title) : c.title,
    instructor: b.instructor !== undefined ? str(b.instructor) : c.instructor,
    term: b.term !== undefined ? str(b.term) : c.term,
    schedule: b.schedule !== undefined ? str(b.schedule) : c.schedule,
    color: b.color !== undefined ? str(b.color, 9) : c.color,
    archived: b.archived !== undefined ? (b.archived ? 1 : 0) : c.archived,
    config: c.config,
  };
  if (!next.code || !next.section) return res.status(400).json({ error: 'Course code and section are required.' });
  if (b.config) {
    const errs = validateConfig(b.config);
    if (errs.length) return res.status(400).json({ error: errs[0], errors: errs });
    next.config = {
      passing: Math.min(100, Math.max(0, Number(b.config.passing) || 75)),
      blankMode: b.config.blankMode === 'zero' ? 'zero' : 'exclude',
      groups: (b.config.groups || []).map((g) => ({ id: str(g.id, 40), name: str(g.name, 60), color: str(g.color, 9) })),
      categories: b.config.categories.map((cat) => ({
        id: str(cat.id, 40),
        name: str(cat.name, 60),
        short: str(cat.short, 12) || str(cat.name, 4).toUpperCase(),
        group: str(cat.group, 40),
        weight: Number(cat.weight),
        transmute: !!cat.transmute,
        items: cat.items.map((it) => ({ id: str(it.id, 40), label: str(it.label, 16), max: Number(it.max) })),
      })),
    };
  }
  db.prepare(
    `UPDATE classes SET code=?, section=?, title=?, instructor=?, term=?, schedule=?, color=?, archived=?, config=?, updated_at=datetime('now') WHERE id=?`,
  ).run(next.code, next.section, next.title, next.instructor, next.term, next.schedule, next.color, next.archived, JSON.stringify(next.config), c.id);
  logActivity(req.user, b.config ? 'Updated grading scheme' : 'Updated class', `${next.code} · ${next.section}`, c.id);
  res.json({ class: loadClass(c.id) });
});

app.delete('/api/classes/:id', (req, res) => {
  const c = loadClass(req.params.id);
  if (!c) return res.status(404).json({ error: 'Class not found.' });
  db.prepare('DELETE FROM classes WHERE id = ?').run(c.id);
  logActivity(req.user, 'Deleted class', `${c.code} · ${c.section}`);
  res.json({ ok: true });
});

// ---------- students ----------
app.post('/api/classes/:id/students', (req, res) => {
  const c = loadClass(req.params.id);
  if (!c) return res.status(404).json({ error: 'Class not found.' });
  const name = str(req.body?.name, 120);
  if (!name) return res.status(400).json({ error: 'Student name is required.' });
  const r = db
    .prepare('INSERT INTO students (class_id, sr_code, name, email, scores) VALUES (?,?,?,?,?)')
    .run(c.id, str(req.body?.sr_code, 40), name, str(req.body?.email, 120), JSON.stringify(cleanScores(c.config, req.body?.scores)));
  logActivity(req.user, 'Added student', `${name} → ${c.section}`, c.id);
  const s = db.prepare('SELECT * FROM students WHERE id = ?').get(r.lastInsertRowid);
  res.json({ student: { ...s, scores: JSON.parse(s.scores) } });
});

app.patch('/api/students/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  const c = loadClass(s.class_id);
  const b = req.body || {};
  let scores = JSON.parse(s.scores);
  if (b.scores) {
    // partial merge: a key set to null/'' clears that score
    for (const [k, v] of Object.entries(b.scores)) {
      if (v === null || v === '') delete scores[k];
      else scores[k] = v;
    }
    scores = cleanScores(c.config, scores);
  }
  const name = b.name !== undefined ? str(b.name, 120) : s.name;
  if (!name) return res.status(400).json({ error: 'Student name is required.' });
  db.prepare(`UPDATE students SET sr_code=?, name=?, email=?, notes=?, scores=?, updated_at=datetime('now') WHERE id=?`).run(
    b.sr_code !== undefined ? str(b.sr_code, 40) : s.sr_code,
    name,
    b.email !== undefined ? str(b.email, 120) : s.email,
    b.notes !== undefined ? str(b.notes, 2000) : s.notes,
    JSON.stringify(scores),
    s.id,
  );
  const u = db.prepare('SELECT * FROM students WHERE id = ?').get(s.id);
  res.json({ student: { ...u, scores: JSON.parse(u.scores) }, result: computeStudent(c.config, scores) });
});

app.delete('/api/students/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  db.prepare('DELETE FROM students WHERE id = ?').run(s.id);
  logActivity(req.user, 'Removed student', s.name, s.class_id);
  res.json({ ok: true });
});

// coalesce grade-entry activity: one log line per user/class every 10 minutes
const lastGradeLog = new Map();
app.post('/api/classes/:id/touch', (req, res) => {
  const key = `${req.user.id}:${req.params.id}`;
  const now = Date.now();
  if (!lastGradeLog.has(key) || now - lastGradeLog.get(key) > 600000) {
    const c = loadClass(req.params.id);
    if (c) logActivity(req.user, 'Entered grades', `${c.code} · ${c.section}`, c.id);
    lastGradeLog.set(key, now);
  }
  res.json({ ok: true });
});

// ---------- import / export ----------
app.post(
  '/api/classes/:id/import',
  express.raw({ type: () => true, limit: '10mb' }),
  wrap(async (req, res) => {
    const c = loadClass(req.params.id);
    if (!c) return res.status(404).json({ error: 'Class not found.' });
    const filename = String(req.query.filename || 'upload.xlsx');
    let parsed;
    try {
      parsed = await parseUpload(req.body, filename, c.config);
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Could not read that file.' });
    }
    const mode = req.query.mode === 'replace' ? 'replace' : 'merge';
    let added = 0;
    let updated = 0;
    const existing = loadStudents(c.id);
    const bySr = new Map(existing.filter((s) => s.sr_code).map((s) => [s.sr_code.toLowerCase(), s]));
    const byName = new Map(existing.map((s) => [s.name.toLowerCase().replace(/\s+/g, ' '), s]));
    db.exec('BEGIN');
    try {
      if (mode === 'replace') db.prepare('DELETE FROM students WHERE class_id = ?').run(c.id);
      for (const row of parsed.rows) {
        const match = mode === 'merge' && ((row.sr_code && bySr.get(row.sr_code.toLowerCase())) || byName.get(row.name.toLowerCase().replace(/\s+/g, ' ')));
        if (match) {
          const scores = cleanScores(c.config, { ...match.scores, ...row.scores });
          db.prepare(`UPDATE students SET sr_code=?, name=?, scores=?, updated_at=datetime('now') WHERE id=?`).run(row.sr_code || match.sr_code, row.name, JSON.stringify(scores), match.id);
          updated++;
        } else {
          db.prepare('INSERT INTO students (class_id, sr_code, name, scores) VALUES (?,?,?,?)').run(c.id, row.sr_code, row.name, JSON.stringify(cleanScores(c.config, row.scores)));
          added++;
        }
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    logActivity(req.user, 'Imported roster', `${added} added, ${updated} updated → ${c.section}`, c.id);
    res.json({ added, updated, matchedItems: parsed.matchedItems.length });
  }),
);

app.get(
  '/api/classes/:id/export.xlsx',
  wrap(async (req, res) => {
    const c = loadClass(req.params.id);
    if (!c) return res.status(404).json({ error: 'Class not found.' });
    const buf = await exportClass(c, loadStudents(c.id));
    const fname = `${c.code}_${c.section}_ClassRecord.xlsx`.replace(/[^\w.-]+/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    logActivity(req.user, 'Exported class record', `${c.code} · ${c.section}`, c.id);
    res.send(Buffer.from(buf));
  }),
);

app.get('/api/template.xlsx', wrap(async (req, res) => {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Roster');
  ws.columns = [{ header: 'SR-CODE', width: 14 }, { header: 'Name', width: 34 }];
  ws.getRow(1).font = { bold: true };
  ws.addRow(['23-00001', 'Dela Cruz, Juan P.']);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="roster_template.xlsx"');
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// ---------- static ----------
app.use('/vendor/chart.js', express.static(path.join(ROOT, 'node_modules/chart.js/dist'), { maxAge: '7d' }));
app.use(express.static(path.join(ROOT, 'public'), { maxAge: '1h', index: false }));
app.get('*', (req, res) => res.sendFile(path.join(ROOT, 'public/index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.listen(PORT, () => console.log(`Spartan Grading System running on :${PORT}`));
