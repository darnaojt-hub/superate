import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defaultConfig } from '../public/js/grading.js';

const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/data') ? '/data' : path.resolve('data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
export const DB_PATH = path.join(DATA_DIR, 'grading.db');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'faculty',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  instructor TEXT NOT NULL DEFAULT '',
  term TEXT NOT NULL DEFAULT '',
  schedule TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#e11d2a',
  config TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  sr_code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  scores TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_name TEXT NOT NULL,
  class_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(pw, stored) {
  const [, salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

export function logActivity(user, action, detail = '', classId = null) {
  db.prepare('INSERT INTO activity (user_name, class_id, action, detail) VALUES (?,?,?,?)').run(
    user?.name || user?.username || 'system',
    classId,
    action,
    detail,
  );
}

function seed() {
  const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (!users) {
    const ins = db.prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?,?,?,?)');
    ins.run('james', 'John James Martinez', hashPassword('james'), 'admin');
    ins.run('russell', 'Russell Jun Casas', hashPassword('russell'), 'admin');
    ins.run('rieven', 'Rieven Earl Saguit', hashPassword('rieven'), 'admin');
  }
  const classes = db.prepare('SELECT COUNT(*) AS n FROM classes').get().n;
  if (!classes) {
    const cfg = JSON.stringify(defaultConfig());
    const insC = db.prepare(
      'INSERT INTO classes (code, section, title, instructor, term, schedule, color, config) VALUES (?,?,?,?,?,?,?,?)',
    );
    const insS = db.prepare('INSERT INTO students (class_id, sr_code, name, scores) VALUES (?,?,?,?)');
    const c1 = insC.run('CPT 112', 'CPET 1201', 'Computer Programming', 'Mhel V. Anacio', '2nd Semester, AY 2025–2026', 'MWF 10:00–11:30', '#e11d2a', cfg).lastInsertRowid;
    const roster1 = [
      ['23-38840', 'Manalo, Weisly I.', { a1: 20, a2: 50, a3: 60, pvr1: 70, pvr2: 80, pvr3: 20, pvr4: 80, q1: 20, lq2: 80, pp: 80, pu1: 70, pu2: 90, me: 79, fe: 34 }],
      ['23-32962', 'Martinez, John James Q.', {}],
      ['23-33445', 'Casas, Russell Jun R.', {}],
      ['23-31670', 'Saguit, Rieven Earl E.', {}],
      ['23-34909', 'La Rosa, Jimyell Benedict A.', {}],
    ];
    for (const [sr, n, s] of roster1) insS.run(c1, sr, n, JSON.stringify(s));
    const c2 = insC.run('CPT 112', 'CPET 1202', 'Computer Programming', 'Mhel V. Anacio', '2nd Semester, AY 2025–2026', 'TTh 13:00–14:30', '#2563eb', cfg).lastInsertRowid;
    for (const [sr, n] of [['23-33445', 'Casas, Russell Jun R.'], ['23-31670', 'Saguit, Rieven Earl E.']]) insS.run(c2, sr, n, '{}');
    logActivity(null, 'Workspace created', 'Imported CPET 1201 and CPET 1202 class records');
  }
}
seed();

// purge expired sessions on boot
db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
