# Spartan Grading System

A modern, web-based class record and grading platform — the web edition of the
original Tkinter desktop app (`gradingsystem.py` / `login.py`).

## Features

- **Spreadsheet-style gradebook** with sticky headers and columns, keyboard
  navigation (arrows / Enter), live computation and autosave
- **Configurable grading scheme** per class: categories, weights, items, max
  scores, exam transmutation (`score ÷ max × 62.5 + 37.5`), passing mark
- **Projected grades** while scores are incomplete, or "blank = 0" mode at end of term
- **Student report** drawer: final %, grade equivalent, rank, category breakdown,
  and the average a student needs on the remaining items to pass
- **Insights**: grade spread, category performance, item difficulty, top performers,
  intervention list
- **Dashboard** across all classes with at-risk students and an activity feed
- **Excel import/export** (also imports the legacy `student_grades.xlsx` with scores),
  printable class record / PDF
- Users & roles, password management, light/dark mode, `Ctrl+K` search

## Default grading scheme

| Group | Category | Weight |
|---|---|---|
| Performance Task (30%) | Activities A1–A3 | 12.5% |
| | Video Reports PVR1–PVR4 | 12.5% |
| | Long Quiz Q1, LQ2 | 5% |
| Final Project (40%) | PP, PU1, PU2 | 40% |
| Major Exams (30%) | Midterm (/80, transmuted) | 15% |
| | Final (/80, transmuted) | 15% |

Equivalent: 98–100 → 1.00, 94–97 → 1.25, 90–93 → 1.50, 88–89 → 1.75, 85–87 → 2.00,
83–84 → 2.25, 80–82 → 2.50, 78–79 → 2.75, 75–77 → 3.00, below 75 → 5.00
(percent rounded to a whole number first).

## Default accounts

`james`, `russell`, `rieven` — the password is the same as the username.
**Change them after the first sign-in** (Settings → Password).

## Run locally

```bash
npm install
npm start        # http://localhost:3000
npm test
```

Requires Node.js 22.13+ (uses the built-in `node:sqlite`). Data is stored in
`$DATA_DIR/grading.db` (`/data` on Railway, `./data` locally).

## Deploy (Railway)

The repo ships a `Dockerfile` and `railway.json`. Attach a volume at `/data` so
the database survives redeploys.
