import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultConfig, computeStudent, equivalent, neededToPass, validateConfig } from '../public/js/grading.js';

const weisly = { a1: 20, a2: 50, a3: 60, pvr1: 70, pvr2: 80, pvr3: 20, pvr4: 80, q1: 20, lq2: 80, pp: 80, pu1: 70, pu2: 90, me: 79, fe: 34 };

test('matches the original desktop app computation', () => {
  const r = computeStudent(defaultConfig(), weisly);
  assert.equal(r.percent, 72.22); // student_grades.xlsx: 72.22
  assert.equal(r.equivalent, 5);
  assert.equal(r.status, 'failed');
  assert.equal(r.complete, true);
});

test('transmuted exams', () => {
  const r = computeStudent(defaultConfig(), weisly);
  const mid = r.categories.find((c) => c.id === 'mid');
  assert.equal(Math.round(mid.average * 100) / 100, 99.22);
});

test('grade scale has no gaps (fixes 88+ → 1.75 bug)', () => {
  assert.equal(equivalent(99), 1);
  assert.equal(equivalent(97.6), 1);
  assert.equal(equivalent(97.4), 1.25);
  assert.equal(equivalent(93.5), 1.25);
  assert.equal(equivalent(92), 1.5);
  assert.equal(equivalent(88), 1.75);
  assert.equal(equivalent(84.5), 2.0);
  assert.equal(equivalent(75), 3);
  assert.equal(equivalent(74.4), 5);
});

test('blank scores give a projected grade', () => {
  const r = computeStudent(defaultConfig(), { a1: 90 });
  assert.equal(r.percent, 90);
  assert.equal(r.status, 'on-track');
  const z = computeStudent({ ...defaultConfig(), blankMode: 'zero' }, {});
  assert.equal(z.percent, null);
});

test('needed to pass', () => {
  const n = neededToPass(defaultConfig(), { a1: 90, a2: 90 });
  assert.ok(n.needed > 0 && n.needed <= 100);
  assert.equal(neededToPass(defaultConfig(), weisly), null);
});

test('config validation', () => {
  assert.deepEqual(validateConfig(defaultConfig()), []);
  const bad = defaultConfig(); bad.categories[0].weight = 50;
  assert.ok(validateConfig(bad)[0].includes('100%'));
});
