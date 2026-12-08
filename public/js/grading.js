// Shared grading engine — used by both the browser and the server.
// Pure functions only: no DOM, no Node APIs.

export const DEFAULT_SCALE = [
  { min: 98, eq: 1.0 },
  { min: 94, eq: 1.25 },
  { min: 90, eq: 1.5 },
  { min: 88, eq: 1.75 },
  { min: 85, eq: 2.0 },
  { min: 83, eq: 2.25 },
  { min: 80, eq: 2.5 },
  { min: 78, eq: 2.75 },
  { min: 75, eq: 3.0 },
  { min: -Infinity, eq: 5.0 },
];

// Default class record template. Equivalent to the original desktop app:
//   Activities 25% = avg(avg(A1..A3), avg(PVR1..4)) -> split into two 12.5% categories
//   Long Quiz 5%, Final Project 40%, Midterm 15%, Final 15% (exams transmuted: s/max*62.5+37.5)
export function defaultConfig() {
  return {
    passing: 75,
    blankMode: 'exclude', // 'exclude' = blanks are not yet graded, 'zero' = blanks count as 0
    groups: [
      { id: 'pt', name: 'Performance Task', color: '#f59e0b' },
      { id: 'fp', name: 'Final Project', color: '#10b981' },
      { id: 'me', name: 'Major Exams', color: '#8b5cf6' },
    ],
    categories: [
      {
        id: 'act', name: 'Activities', short: 'ACT', group: 'pt', weight: 12.5, transmute: false,
        items: [
          { id: 'a1', label: 'A1', max: 100 },
          { id: 'a2', label: 'A2', max: 100 },
          { id: 'a3', label: 'A3', max: 100 },
        ],
      },
      {
        id: 'pvr', name: 'Video Reports', short: 'PVR', group: 'pt', weight: 12.5, transmute: false,
        items: [
          { id: 'pvr1', label: 'PVR1', max: 100 },
          { id: 'pvr2', label: 'PVR2', max: 100 },
          { id: 'pvr3', label: 'PVR3', max: 100 },
          { id: 'pvr4', label: 'PVR4', max: 100 },
        ],
      },
      {
        id: 'lq', name: 'Long Quiz', short: 'LQ', group: 'pt', weight: 5, transmute: false,
        items: [
          { id: 'q1', label: 'Q1', max: 100 },
          { id: 'lq2', label: 'LQ2', max: 100 },
        ],
      },
      {
        id: 'proj', name: 'Project', short: 'PROJ', group: 'fp', weight: 40, transmute: false,
        items: [
          { id: 'pp', label: 'PP', max: 100 },
          { id: 'pu1', label: 'PU1', max: 100 },
          { id: 'pu2', label: 'PU2', max: 100 },
        ],
      },
      {
        id: 'mid', name: 'Midterm Exam', short: 'ME', group: 'me', weight: 15, transmute: true,
        items: [{ id: 'me', label: 'ME', max: 80 }],
      },
      {
        id: 'fin', name: 'Final Exam', short: 'FE', group: 'me', weight: 15, transmute: true,
        items: [{ id: 'fe', label: 'FE', max: 80 }],
      },
    ],
  };
}

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function isBlank(v) {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
}

export function toNum(v) {
  if (isBlank(v)) return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).trim());
  return Number.isFinite(n) ? n : null;
}

/** Percentage for one item. Transmuted items use the 62.5/37.5 base-37.5 table. */
export function itemPercent(score, max, transmute) {
  const s = toNum(score);
  if (s === null || !max) return null;
  const ratio = s / max;
  return transmute ? ratio * 62.5 + 37.5 : ratio * 100;
}

export function categoryResult(cat, scores, blankMode = 'exclude') {
  const pcts = [];
  let filled = 0;
  for (const it of cat.items) {
    const raw = scores?.[it.id];
    if (isBlank(raw)) {
      if (blankMode === 'zero') pcts.push(itemPercent(0, it.max, cat.transmute));
    } else {
      filled++;
      pcts.push(itemPercent(raw, it.max, cat.transmute));
    }
  }
  const valid = pcts.filter((p) => p !== null);
  const average = valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
  return {
    id: cat.id,
    average,
    weighted: average === null ? null : (average * cat.weight) / 100,
    filled,
    total: cat.items.length,
  };
}

export function equivalent(percent, scale = DEFAULT_SCALE) {
  if (percent === null || percent === undefined) return null;
  const p = Math.round(percent); // round half-up to a whole number before converting
  for (const s of scale) if (p >= s.min) return s.eq;
  return 5.0;
}

export function computeStudent(config, scores = {}) {
  const blankMode = config.blankMode || 'exclude';
  const cats = config.categories.map((c) => categoryResult(c, scores, blankMode));
  const totalItems = cats.reduce((a, c) => a + c.total, 0);
  const filledItems = cats.reduce((a, c) => a + c.filled, 0);
  const totalWeight = config.categories.reduce((a, c) => a + Number(c.weight || 0), 0) || 100;

  let percent = null;
  if (blankMode === 'zero') {
    percent = filledItems === 0 ? null : (cats.reduce((a, c) => a + (c.weighted || 0), 0) * 100) / totalWeight;
  } else {
    // projected grade: renormalise over the categories that have at least one score
    let w = 0;
    let s = 0;
    config.categories.forEach((c, i) => {
      if (cats[i].average !== null) {
        w += Number(c.weight);
        s += cats[i].average * Number(c.weight);
      }
    });
    percent = w > 0 ? s / w : null;
  }

  const complete = totalItems > 0 && filledItems === totalItems;
  const eq = equivalent(percent);
  const passing = config.passing ?? 75;
  let status = 'empty';
  if (percent !== null) {
    if (complete || blankMode === 'zero') status = Math.round(percent) >= passing ? 'passed' : 'failed';
    else status = Math.round(percent) >= passing ? 'on-track' : 'at-risk';
  }
  return {
    categories: cats,
    percent: percent === null ? null : round2(percent),
    equivalent: eq,
    status,
    complete,
    filledItems,
    totalItems,
    progress: totalItems ? filledItems / totalItems : 0,
  };
}

/**
 * What uniform percentage of the remaining (blank) items does the student need
 * to reach the passing mark? Returns { needed } (0..100), { secured: true } or { impossible: true }.
 */
export function neededToPass(config, scores = {}) {
  const passing = config.passing ?? 75;
  const blanks = [];
  for (const c of config.categories) for (const it of c.items) if (isBlank(scores?.[it.id])) blanks.push(it);
  if (!blanks.length) return null;
  const fill = (p) => {
    const s = { ...scores };
    for (const it of blanks) s[it.id] = (p / 100) * it.max;
    return computeStudent({ ...config, blankMode: 'zero' }, s).percent ?? 0;
  };
  if (Math.round(fill(0)) >= passing) return { secured: true };
  if (Math.round(fill(100)) < passing) return { impossible: true };
  let lo = 0;
  let hi = 100;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (Math.round(fill(mid)) >= passing) hi = mid;
    else lo = mid;
  }
  return { needed: Math.ceil(hi), items: blanks.length };
}

export function classStats(config, students) {
  const results = students.map((s) => computeStudent(config, s.scores));
  const graded = results.filter((r) => r.percent !== null);
  const pcts = graded.map((r) => r.percent);
  const avg = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
  const passed = graded.filter((r) => r.status === 'passed' || r.status === 'on-track').length;
  const dist = {};
  for (const s of DEFAULT_SCALE) dist[s.eq.toFixed(2)] = 0;
  for (const r of graded) dist[r.equivalent.toFixed(2)]++;
  const catAvg = config.categories.map((c, i) => {
    const vals = results.map((r) => r.categories[i].average).filter((v) => v !== null);
    return { id: c.id, name: c.name, short: c.short, average: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null };
  });
  const totalItems = results.reduce((a, r) => a + r.totalItems, 0);
  const filled = results.reduce((a, r) => a + r.filledItems, 0);
  return {
    count: students.length,
    graded: graded.length,
    average: avg === null ? null : round2(avg),
    highest: pcts.length ? Math.max(...pcts) : null,
    lowest: pcts.length ? Math.min(...pcts) : null,
    passRate: graded.length ? passed / graded.length : null,
    atRisk: graded.length - passed,
    distribution: dist,
    categoryAverages: catAvg,
    completion: totalItems ? filled / totalItems : 0,
    results,
  };
}

export function normLabel(s) {
  return String(s ?? '')
    .replace(/\(.*?\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function validateConfig(cfg) {
  const errors = [];
  if (!cfg || !Array.isArray(cfg.categories) || !cfg.categories.length) errors.push('At least one category is required.');
  else {
    const sum = cfg.categories.reduce((a, c) => a + Number(c.weight || 0), 0);
    if (Math.abs(sum - 100) > 0.001) errors.push(`Category weights must add up to 100% (currently ${round2(sum)}%).`);
    const ids = new Set();
    for (const c of cfg.categories) {
      if (!c.name) errors.push('Every category needs a name.');
      if (!c.items?.length) errors.push(`"${c.name}" needs at least one item.`);
      for (const it of c.items || []) {
        if (ids.has(it.id)) errors.push(`Duplicate item id ${it.id}.`);
        ids.add(it.id);
        if (!(Number(it.max) > 0)) errors.push(`Item ${it.label} needs a max score above 0.`);
      }
    }
  }
  return errors;
}
