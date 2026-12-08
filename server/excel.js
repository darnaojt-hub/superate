import ExcelJS from 'exceljs';
import { computeStudent, normLabel, toNum, classStats } from '../public/js/grading.js';

const RED = 'FFC8102E';
const DARK = 'FF1F1B1A';

const argb = (hex) => 'FF' + String(hex || '#999999').replace('#', '').toUpperCase().padStart(6, '0');
const fill = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
const thin = { style: 'thin', color: { argb: 'FFD4D4D8' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };

export async function exportClass(cls, students) {
  const cfg = cls.config;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Spartan Grading System';
  wb.created = new Date();
  const ws = wb.addWorksheet('Class Record', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 7 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  });

  // column layout
  const cols = [{ key: 'no', w: 5 }, { key: 'sr', w: 12 }, { key: 'name', w: 32 }];
  const catSpans = [];
  for (const c of cfg.categories) {
    const start = cols.length + 1;
    for (const it of c.items) cols.push({ key: it.id, w: 7 });
    cols.push({ key: c.id + '_ave', w: 8 }, { key: c.id + '_w', w: 8 });
    catSpans.push({ c, start, end: cols.length });
  }
  const fStart = cols.length + 1;
  cols.push({ key: 'pct', w: 10 }, { key: 'eq', w: 9 }, { key: 'remark', w: 13 });
  ws.columns = cols.map((c) => ({ key: c.key, width: c.w }));
  const last = cols.length;

  // title block
  ws.mergeCells(1, 1, 1, last);
  const t = ws.getCell(1, 1);
  t.value = 'SPARTAN GRADING SYSTEM — CLASS RECORD';
  t.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
  t.fill = fill(RED);
  t.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;
  const meta = [
    [`${cls.code} · ${cls.title}`, `Section: ${cls.section}`],
    [`Instructor: ${cls.instructor}`, `Term: ${cls.term}`],
    [`Schedule: ${cls.schedule}`, `Generated: ${new Date().toLocaleString('en-PH')}`],
  ];
  meta.forEach((m, i) => {
    const r = 2 + i;
    ws.mergeCells(r, 1, r, 8);
    ws.getCell(r, 1).value = m[0];
    ws.mergeCells(r, 9, r, Math.max(16, 9));
    ws.getCell(r, 9).value = m[1];
    ws.getRow(r).font = { size: 10, color: { argb: 'FF3F3F46' } };
  });

  // header bands (rows 5,6,7)
  const groupRow = 5;
  const catRow = 6;
  const itemRow = 7;
  ws.mergeCells(groupRow, 1, catRow, 3);
  ws.getCell(groupRow, 1).value = 'STUDENT';
  ws.getCell(itemRow, 1).value = '#';
  ws.getCell(itemRow, 2).value = 'SR-CODE';
  ws.getCell(itemRow, 3).value = 'NAME';
  const groups = cfg.groups || [];
  for (const g of groups) {
    const spans = catSpans.filter((s) => s.c.group === g.id);
    if (!spans.length) continue;
    const s = spans[0].start;
    const e = spans[spans.length - 1].end;
    const w = spans.reduce((a, x) => a + Number(x.c.weight), 0);
    ws.mergeCells(groupRow, s, groupRow, e);
    const cell = ws.getCell(groupRow, s);
    cell.value = `${g.name.toUpperCase()} (${w}%)`;
    cell.fill = fill(argb(g.color));
  }
  for (const { c, start, end } of catSpans) {
    if (!groups.some((g) => g.id === c.group)) {
      ws.mergeCells(groupRow, start, groupRow, end);
      ws.getCell(groupRow, start).value = c.name.toUpperCase();
      ws.getCell(groupRow, start).fill = fill('FF71717A');
    }
    ws.mergeCells(catRow, start, catRow, end);
    ws.getCell(catRow, start).value = `${c.name} (${c.weight}%)${c.transmute ? ' · transmuted' : ''}`;
    c.items.forEach((it, i) => (ws.getCell(itemRow, start + i).value = `${it.label}\n/${it.max}`));
    ws.getCell(itemRow, end - 1).value = 'AVE';
    ws.getCell(itemRow, end).value = `${c.weight}%`;
  }
  ws.mergeCells(groupRow, fStart, catRow, last);
  ws.getCell(groupRow, fStart).value = 'RESULTS';
  ws.getCell(groupRow, fStart).fill = fill(RED);
  ws.getCell(itemRow, fStart).value = 'FINAL %';
  ws.getCell(itemRow, fStart + 1).value = 'GRADE';
  ws.getCell(itemRow, fStart + 2).value = 'REMARKS';

  for (const r of [groupRow, catRow, itemRow]) {
    const row = ws.getRow(r);
    row.height = r === itemRow ? 30 : 20;
    for (let c = 1; c <= last; c++) {
      const cell = row.getCell(c);
      cell.font = { bold: true, size: 9, color: { argb: r === groupRow ? 'FFFFFFFF' : 'FF27272A' } };
      if (r === groupRow && !cell.fill?.fgColor) cell.fill = fill(DARK);
      if (r === catRow) cell.fill = fill('FFF4F4F5');
      if (r === itemRow) cell.fill = fill('FFE4E4E7');
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = border;
    }
  }

  const remarkText = { passed: 'PASSED', failed: 'FAILED', 'on-track': 'IN PROGRESS', 'at-risk': 'AT RISK', empty: '—' };
  students.forEach((s, idx) => {
    const res = computeStudent(cfg, s.scores);
    const vals = { no: idx + 1, sr: s.sr_code, name: s.name };
    cfg.categories.forEach((c, i) => {
      for (const it of c.items) vals[it.id] = toNum(s.scores[it.id]);
      const cr = res.categories[i];
      vals[c.id + '_ave'] = cr.average === null ? null : Math.round(cr.average * 100) / 100;
      vals[c.id + '_w'] = cr.weighted === null ? null : Math.round(cr.weighted * 100) / 100;
    });
    vals.pct = res.percent;
    vals.eq = res.equivalent === null ? null : res.equivalent;
    vals.remark = remarkText[res.status];
    const row = ws.addRow(vals);
    row.height = 18;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = border;
      cell.font = { size: 10 };
      cell.alignment = { horizontal: col === 3 ? 'left' : 'center', vertical: 'middle' };
      if (idx % 2) cell.fill = fill('FFFAFAFA');
    });
    for (const { c, end } of catSpans) {
      const ave = row.getCell(end - 1);
      ave.numFmt = '0.00';
      ave.font = { size: 10, bold: true, color: { argb: ave.value !== null && ave.value < cfg.passing ? 'FFDC2626' : 'FF18181B' } };
      row.getCell(end).numFmt = '0.00';
      row.getCell(end).font = { size: 10, color: { argb: 'FF71717A' } };
      void c;
    }
    const p = row.getCell(fStart);
    p.numFmt = '0.00';
    p.font = { bold: true, size: 10 };
    const eq = row.getCell(fStart + 1);
    eq.numFmt = '0.00';
    const failing = res.status === 'failed' || res.status === 'at-risk';
    eq.font = { bold: true, size: 11, color: { argb: failing ? 'FFDC2626' : 'FF15803D' } };
    const rm = row.getCell(fStart + 2);
    rm.font = { bold: true, size: 9, color: { argb: failing ? 'FFDC2626' : res.status === 'empty' ? 'FFA1A1AA' : 'FF15803D' } };
  });

  // summary sheet
  const st = classStats(cfg, students);
  const sum = wb.addWorksheet('Summary');
  sum.columns = [{ width: 28 }, { width: 18 }];
  sum.addRow(['Class Summary']).font = { bold: true, size: 14, color: { argb: RED } };
  sum.addRow([`${cls.code} · ${cls.section}`]);
  sum.addRow([]);
  const rows = [
    ['Students', st.count],
    ['With grades', st.graded],
    ['Class average (%)', st.average],
    ['Highest (%)', st.highest],
    ['Lowest (%)', st.lowest],
    ['Passing rate', st.passRate === null ? null : Math.round(st.passRate * 1000) / 10 + '%'],
    ['At risk / failed', st.atRisk],
    ['Grading completion', Math.round(st.completion * 1000) / 10 + '%'],
  ];
  for (const r of rows) {
    const row = sum.addRow(r);
    row.getCell(1).font = { bold: true };
    row.eachCell((c) => (c.border = border));
  }
  sum.addRow([]);
  sum.addRow(['Grade distribution']).font = { bold: true };
  for (const [k, v] of Object.entries(st.distribution)) sum.addRow([k, v]).eachCell((c) => (c.border = border));
  sum.addRow([]);
  sum.addRow(['Grading scheme']).font = { bold: true };
  for (const c of cfg.categories) sum.addRow([`${c.name}${c.transmute ? ' (transmuted)' : ''}`, `${c.weight}%`]).eachCell((x) => (x.border = border));

  return wb.xlsx.writeBuffer();
}

/**
 * Parse an uploaded .xlsx or .csv roster / class record.
 * Recognises SR-CODE + Name columns and any column whose header matches an item label
 * (e.g. the legacy student_grades.xlsx export: A1, PVR1, Q1, LQ2, PP, ME (15%), FE(15%) ...).
 */
export async function parseUpload(buffer, filename, cfg) {
  const wb = new ExcelJS.Workbook();
  let ws;
  if (/\.csv$/i.test(filename)) {
    const { Readable } = await import('node:stream');
    ws = await wb.csv.read(Readable.from(buffer));
  } else {
    await wb.xlsx.load(buffer);
    ws = wb.worksheets[0];
  }
  if (!ws) throw new Error('The file has no worksheet.');

  const cellText = (v) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') {
      if ('result' in v) return String(v.result ?? '');
      if ('richText' in v) return v.richText.map((r) => r.text).join('');
      if ('text' in v) return String(v.text);
    }
    return String(v);
  };

  // find header row within first 15 rows
  let headerRow = null;
  let map = null;
  const itemByLabel = new Map();
  for (const c of cfg.categories) for (const it of c.items) itemByLabel.set(normLabel(it.label), it.id);
  for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
    const vals = ws.getRow(r).values.map(cellText);
    const norm = vals.map(normLabel);
    const nameIdx = norm.findIndex((v) => v === 'name' || v === 'studentname' || v === 'fullname' || v === 'names');
    if (nameIdx > 0) {
      headerRow = r;
      map = { name: nameIdx, sr: norm.findIndex((v) => ['srcode', 'sr', 'studentno', 'studentnumber', 'id', 'idno', 'srcodes'].includes(v)), items: {} };
      norm.forEach((v, i) => {
        if (itemByLabel.has(v)) map.items[i] = itemByLabel.get(v);
      });
      break;
    }
  }
  if (!headerRow) throw new Error('Could not find a header row with a "Name" column.');

  const out = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const vals = ws.getRow(r).values;
    const name = cellText(vals[map.name]).trim();
    if (!name) continue;
    const scores = {};
    for (const [col, id] of Object.entries(map.items)) {
      const n = toNum(cellText(vals[col]));
      if (n !== null) scores[id] = n;
    }
    out.push({ sr_code: map.sr > 0 ? cellText(vals[map.sr]).trim() : '', name, scores });
  }
  return { rows: out, matchedItems: Object.values(map.items) };
}
