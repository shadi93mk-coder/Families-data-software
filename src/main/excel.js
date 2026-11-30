'use strict';
// Excel import / export of families and members.

const XLSX = require('xlsx');
const { AppError } = require('./service');

// Built-in columns. Header labels are given in all three languages so an import file
// can use any of them (or the internal key).
const FAMILY_COLS = [
  { key: 'file_no', ar: 'رقم الملف', en: 'File No' },
  { key: 'head_name', ar: 'اسم رب الأسرة', en: 'Head of family' },
  { key: 'head_national_id', ar: 'الرقم الوطني', en: 'National ID' },
  { key: 'head_birth_date', ar: 'تاريخ الميلاد', en: 'Birth date' },
  { key: 'head_birth_place', ar: 'مكان الولادة', en: 'Birth place' },
  { key: 'head_father_name', ar: 'اسم الأب', en: "Father's name" },
  { key: 'head_mother_name', ar: 'اسم الأم', en: "Mother's name" },
  { key: 'head_gender', ar: 'الجنس', en: 'Gender' },
  { key: 'phone', ar: 'الهاتف', en: 'Phone' },
  { key: 'area', ar: 'المنطقة', en: 'Area' },
  { key: 'address', ar: 'العنوان', en: 'Address' },
  { key: 'notes', ar: 'ملاحظات', en: 'Notes' },
];

const MEMBER_COLS = [
  { key: 'file_no', ar: 'رقم الملف', en: 'File No' },
  { key: 'full_name', ar: 'الاسم الكامل', en: 'Full name' },
  { key: 'national_id', ar: 'الرقم الوطني', en: 'National ID' },
  { key: 'birth_date', ar: 'تاريخ الميلاد', en: 'Birth date' },
  { key: 'birth_place', ar: 'مكان الولادة', en: 'Birth place' },
  { key: 'father_name', ar: 'اسم الأب', en: "Father's name" },
  { key: 'mother_name', ar: 'اسم الأم', en: "Mother's name" },
  { key: 'gender', ar: 'الجنس', en: 'Gender' },
  { key: 'relation', ar: 'صلة القرابة', en: 'Relation' },
  { key: 'has_disability', ar: 'إعاقة', en: 'Disability' },
  { key: 'chronic_illness', ar: 'مرض مزمن', en: 'Chronic illness' },
  { key: 'occupation', ar: 'العمل/الدراسة', en: 'Occupation' },
  { key: 'notes', ar: 'ملاحظات', en: 'Notes' },
];

const SHEET_FAMILIES = { ar: 'العائلات', en: 'Families' };
const SHEET_MEMBERS = { ar: 'الأفراد', en: 'Members' };

const YES = ['1', 'yes', 'y', 'true', 'نعم', 'x', '✓'];
const GENDER = { m: ['m', 'male', 'ذكر'], f: ['f', 'female', 'أنثى', 'انثى'] };

function norm(s) { return String(s === undefined || s === null ? '' : s).trim().toLowerCase(); }

function criterionLabel(c, lang) { return c[`label_${lang}`] || c.label_ar || c.label_en || c.label_hy || c.key; }
function optionLabel(o, lang) { return o[`label_${lang}`] || o.label_ar || o.label_en || o.label_hy || o.value; }

function genderLabel(g, lang) {
  if (g === 'm') return { ar: 'ذكر', en: 'Male' }[lang];
  if (g === 'f') return { ar: 'أنثى', en: 'Female' }[lang];
  return '';
}
function yesLabel(v, lang) { return v ? { ar: 'نعم', en: 'Yes' }[lang] : { ar: 'لا', en: 'No' }[lang]; }

function parseGender(v) {
  const n = norm(v);
  if (GENDER.m.map(norm).includes(n)) return 'm';
  if (GENDER.f.map(norm).includes(n)) return 'f';
  return '';
}

function parseDate(v) {
  if (v === undefined || v === null || v === '') return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  const s = String(v).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return s;
}

const HEAD_PREFIX = { ar: 'رب الأسرة: ', en: 'Head: ' };

function fmt(type, options, v, lang) {
  if (v === undefined || v === null || v === '') return '';
  if (type === 'yesno') return yesLabel(v, lang);
  if (type === 'select') { const o = (options || []).find(x => x.value === v); return o ? optionLabel(o, lang) : v; }
  return v;
}

/** One or more spreadsheet columns per criterion: tables with fixed rows become one column per cell. */
function flatColumns(criteria, lang, prefix = '') {
  const out = [];
  for (const c of criteria) {
    const label = prefix + criterionLabel(c, lang);
    if (c.type !== 'table') {
      out.push({ header: label, criterion: c, get: vals => fmt(c.type, c.options, vals[c.key], lang) });
    } else if (c.rows.length) {
      for (const row of c.rows) {
        for (const col of c.columns) {
          out.push({ header: `${label} - ${optionLabel(row, lang)} - ${optionLabel(col, lang)}`,
            get: vals => fmt(col.type, col.options, vals[c.key] && vals[c.key][row.key] ? vals[c.key][row.key][col.key] : undefined, lang) });
        }
      }
    } else {
      out.push({ header: label, get: vals => (Array.isArray(vals[c.key]) ? vals[c.key] : []).map(r => c.columns
        .filter(col => r[col.key] !== undefined && r[col.key] !== '')
        .map(col => `${optionLabel(col, lang)}: ${fmt(col.type, col.options, r[col.key], lang)}`).join('، ')).join(' | ') });
    }
  }
  return out;
}

function sheetsFor(service, lang) {
  const famCrit = service.listCriteria(false, 'family');
  const memCrit = service.listCriteria(false, 'member');
  return {
    famCols: flatColumns(famCrit, lang),
    headCols: flatColumns(memCrit, lang, HEAD_PREFIX[lang] || HEAD_PREFIX.ar),
    memCols: flatColumns(memCrit, lang),
  };
}

function familyRows(service, ids, lang) {
  const { famCols, headCols, memCols } = sheetsFor(service, lang);
  const fam = [[...FAMILY_COLS.map(c => c[lang]), ...famCols.map(c => c.header), ...headCols.map(c => c.header),
    { ar: 'عدد الأفراد', en: 'Members' }[lang], { ar: 'النقاط', en: 'Score' }[lang]]];
  const mem = [[...MEMBER_COLS.map(c => c[lang]), ...memCols.map(c => c.header)]];
  const rowsById = new Map(service.buildRows('active').concat(service.buildRows('archived')).map(r => [r.id, r]));
  for (const id of ids) {
    const f = service.getFamily(id);
    const r = rowsById.get(id) || {};
    fam.push([
      f.file_no, f.head_name, f.head_national_id, f.head_birth_date, f.head_birth_place, f.head_father_name, f.head_mother_name,
      genderLabel(f.head_gender, lang), f.phone, f.area, f.address, f.notes,
      ...famCols.map(c => c.get(f.custom)), ...headCols.map(c => c.get(f.head_custom)),
      r.members_count, r.score,
    ]);
    for (const m of f.members) {
      mem.push([f.file_no, m.full_name, m.national_id, m.birth_date, m.birth_place, m.father_name, m.mother_name, genderLabel(m.gender, lang), m.relation,
        yesLabel(m.has_disability, lang), yesLabel(m.chronic_illness, lang), m.occupation, m.notes, ...memCols.map(c => c.get(m.custom))]);
    }
  }
  return { fam, mem };
}

function exportFamilies(service, ids, file, lang = 'ar') {
  const { fam, mem } = familyRows(service, ids, lang);
  const wb = XLSX.utils.book_new();
  if (lang === 'ar') wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fam), SHEET_FAMILIES[lang]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mem), SHEET_MEMBERS[lang]);
  XLSX.writeFile(wb, file);
  return { families: fam.length - 1, members: mem.length - 1 };
}

/** Import template: only columns that can be imported (tables are filled in the program). */
function exportTemplate(service, file, lang = 'ar') {
  const simple = list => list.filter(c => c.criterion);
  const { famCols, headCols, memCols } = sheetsFor(service, lang);
  const wb = XLSX.utils.book_new();
  if (lang === 'ar') wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...FAMILY_COLS.map(c => c[lang]), ...simple(famCols).map(c => c.header), ...simple(headCols).map(c => c.header)]]), SHEET_FAMILIES[lang]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...MEMBER_COLS.map(c => c[lang]), ...simple(memCols).map(c => c.header)]]), SHEET_MEMBERS[lang]);
  XLSX.writeFile(wb, file);
}

function exportTable(rows, header, file, sheetName, rtl) {
  const wb = XLSX.utils.book_new();
  if (rtl) wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([header, ...rows]), sheetName.slice(0, 31));
  XLSX.writeFile(wb, file);
}

function findSheet(wb, names) {
  const all = Object.values(names).map(norm);
  const n = wb.SheetNames.find(s => all.includes(norm(s)));
  return n ? wb.Sheets[n] : null;
}

function matchColumns(header, cols, criteria, headCriteria) {
  // returns array: index -> {kind:'base'|'crit'|'head', key, criterion}; tables cannot be imported
  const simple = (criteria || []).filter(c => c.type !== 'table');
  const head = (headCriteria || []).filter(c => c.type !== 'table');
  const prefixes = Object.values(HEAD_PREFIX).map(norm);
  return header.map(h => {
    const n = norm(h);
    if (!n) return null;
    const b = cols.find(c => [c.key, c.ar, c.en].map(norm).includes(n));
    if (b) return { kind: 'base', key: b.key };
    const c = simple.find(x => [x.key, x.label_ar, x.label_en, x.label_hy].map(norm).includes(n));
    if (c) return { kind: 'crit', key: c.key, criterion: c };
    for (const p of prefixes) {
      if (!n.startsWith(p)) continue;
      const rest = n.slice(p.length).trim();
      const hc = head.find(x => [x.key, x.label_ar, x.label_en, x.label_hy].map(norm).includes(rest));
      if (hc) return { kind: 'head', key: hc.key, criterion: hc };
    }
    return null;
  });
}

function parseCriterionValue(c, v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (c.type === 'yesno') return YES.map(norm).includes(norm(v));
  if (c.type === 'number') { const n = Number(v); return Number.isNaN(n) ? undefined : n; }
  if (c.type === 'date') return parseDate(v);
  if (c.type === 'select') {
    const o = c.options.find(x => [x.value, x.label_ar, x.label_en, x.label_hy].map(norm).includes(norm(v)));
    return o ? o.value : undefined;
  }
  return String(v);
}

/**
 * Imports families (and optional members sheet). Families with an existing file number are updated,
 * others are created. Returns a summary.
 */
function importFamilies(service, file) {
  service.require('editor');
  const wb = XLSX.readFile(file, { cellDates: true });
  const famSheet = findSheet(wb, SHEET_FAMILIES) || wb.Sheets[wb.SheetNames[0]];
  const memSheet = findSheet(wb, SHEET_MEMBERS) || (wb.SheetNames[1] ? wb.Sheets[wb.SheetNames[1]] : null);
  if (!famSheet) throw new AppError('empty_file');
  const famCriteria = service.listCriteria(false, 'family');
  const memCriteria = service.listCriteria(false, 'member');
  const famRows = XLSX.utils.sheet_to_json(famSheet, { header: 1, defval: '', raw: true });
  if (famRows.length < 2) throw new AppError('empty_file');
  const map = matchColumns(famRows[0], FAMILY_COLS, famCriteria, memCriteria);
  if (!map.some(m => m && m.key === 'head_name')) throw new AppError('missing_head_name_column');

  const membersByFile = new Map();
  if (memSheet) {
    const mRows = XLSX.utils.sheet_to_json(memSheet, { header: 1, defval: '', raw: true });
    if (mRows.length > 1) {
      const mMap = matchColumns(mRows[0], MEMBER_COLS, memCriteria);
      for (const row of mRows.slice(1)) {
        const m = { custom: {} };
        mMap.forEach((col, i) => {
          if (!col) return;
          if (col.kind === 'base') m[col.key] = row[i];
          else { const v = parseCriterionValue(col.criterion, row[i]); if (v !== undefined) m.custom[col.key] = v; }
        });
        if (!String(m.full_name || '').trim() || !String(m.file_no || '').trim()) continue;
        m.gender = parseGender(m.gender);
        m.birth_date = parseDate(m.birth_date);
        m.has_disability = YES.map(norm).includes(norm(m.has_disability));
        m.chronic_illness = YES.map(norm).includes(norm(m.chronic_illness));
        const k = String(m.file_no).trim();
        if (!membersByFile.has(k)) membersByFile.set(k, []);
        membersByFile.get(k).push(m);
      }
    }
  }

  const result = { created: 0, updated: 0, skipped: 0, errors: [] };
  famRows.slice(1).forEach((row, idx) => {
    const f = { custom: {}, head_custom: {} };
    map.forEach((col, i) => {
      if (!col) return;
      if (col.kind === 'base') f[col.key] = row[i];
      else {
        const v = parseCriterionValue(col.criterion, row[i]);
        if (v !== undefined) (col.kind === 'head' ? f.head_custom : f.custom)[col.key] = v;
      }
    });
    if (!String(f.head_name || '').trim()) { result.skipped++; return; }
    f.file_no = String(f.file_no || '').trim();
    f.head_gender = parseGender(f.head_gender);
    f.head_birth_date = parseDate(f.head_birth_date);
    for (const k of ['head_national_id', 'phone']) if (f[k] !== undefined) f[k] = String(f[k]);
    try {
      if (f.file_no) {
        const ex = service.db.get('SELECT id FROM families WHERE file_no = ?', [f.file_no]);
        if (ex) {
          const old = service.getFamily(ex.id);
          const merged = { ...old, ...f, id: ex.id, custom: { ...old.custom, ...f.custom }, head_custom: { ...old.head_custom, ...f.head_custom } };
          merged.members = membersByFile.has(f.file_no) ? membersByFile.get(f.file_no) : old.members;
          service.saveFamily(merged);
          result.updated++;
          return;
        }
      }
      f.members = f.file_no ? (membersByFile.get(f.file_no) || []) : [];
      service.saveFamily(f);
      result.created++;
    } catch (e) {
      result.errors.push({ row: idx + 2, code: e.code || e.message, extra: e.extra });
    }
  });
  return result;
}

module.exports = { exportFamilies, exportTemplate, importFamilies, exportTable, parseDate, parseGender };
