'use strict';
// Criteria engine: value normalisation, conditional visibility, scoring and the derived
// fields used by the filter builder and statistics.
//
// A criterion belongs to a scope:
//   family  – one value per family (stored in families.custom)
//   member  – one value per person; the head of family (families.head_custom) and every member (members.custom)
//
// Types: number | text | longtext | yesno | select | date | table
// A table has columns [{key, label_*, type: text|number|yesno|select, options}] and either
// fixed rows [{key, label_*}] (value = {rowKey: {colKey: v}}) or free rows (value = [{colKey: v}]).
// show_if = {key, values}: the criterion is shown only when another criterion of the same scope
// (yesno: 'yes'/'no', select: option values) has one of the given values.

const CRITERION_TYPES = ['number', 'text', 'longtext', 'yesno', 'select', 'date', 'table'];
const COLUMN_TYPES = ['text', 'number', 'yesno', 'select'];
const SCOPES = ['family', 'member'];

const str = v => (v === undefined || v === null ? '' : String(v).trim());
const isEmpty = v => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
  || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function parseJSON(s, def) { try { return s ? JSON.parse(s) : def; } catch (_) { return def; } }

/** Database row -> criterion object. */
function parseCriterion(r) {
  return {
    ...r,
    scope: r.scope || 'family',
    options: parseJSON(r.options, []),
    columns: parseJSON(r.columns, []),
    rows: parseJSON(r.rows, []),
    show_if: parseJSON(r.show_if, null),
    active: !!r.active,
    required: !!r.required,
  };
}

function labels(o) { return { label_ar: str(o.label_ar), label_en: str(o.label_en), label_hy: str(o.label_hy) }; }
const hasLabel = o => !!(str(o.label_ar) || str(o.label_en) || str(o.label_hy));

function cleanOptions(list, withPoints) {
  return (list || []).filter(hasLabel).map((o, i) => {
    const out = { value: str(o.value) || `o${i + 1}_${Math.random().toString(36).slice(2, 7)}`, ...labels(o) };
    if (withPoints) out.points = Number(o.points) || 0;
    return out;
  });
}

/** Validates and cleans the definition coming from the editor. Throws {code}. */
function cleanDefinition(c) {
  const err = code => Object.assign(new Error(code), { code });
  if (!CRITERION_TYPES.includes(c.type)) throw err('invalid_type');
  if (!SCOPES.includes(c.scope || 'family')) throw err('invalid_type');
  if (!hasLabel(c)) throw err('label_required');
  const options = c.type === 'select' ? cleanOptions(c.options, true) : [];
  if (c.type === 'select' && !options.length) throw err('options_required');
  let columns = [];
  let rows = [];
  if (c.type === 'table') {
    columns = (c.columns || []).filter(hasLabel).map(col => {
      const type = COLUMN_TYPES.includes(col.type) ? col.type : 'text';
      const out = { key: str(col.key) || uid('k'), ...labels(col), type };
      if (type === 'select') {
        out.options = cleanOptions(col.options, false);
        if (!out.options.length) throw err('options_required');
      }
      return out;
    });
    if (!columns.length) throw err('columns_required');
    rows = (c.rows || []).filter(hasLabel).map(r => ({ key: str(r.key) || uid('r'), ...labels(r) }));
  }
  let showIf = null;
  if (c.show_if && str(c.show_if.key) && Array.isArray(c.show_if.values) && c.show_if.values.length) {
    showIf = { key: str(c.show_if.key), values: c.show_if.values.map(String) };
  }
  return { options, columns, rows, show_if: showIf };
}

// ------------------------------------------------------------------ values
function normalizeCell(col, v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (col.type === 'number') { const n = Number(v); return Number.isNaN(n) ? undefined : n; }
  if (col.type === 'yesno') return v === true || v === 'yes' || v === 1 || v === '1' || v === 'true';
  if (col.type === 'select') return (col.options || []).some(o => o.value === v) ? v : undefined;
  const s = str(v);
  return s || undefined;
}

function normalizeRowObject(columns, r) {
  const out = {};
  for (const col of columns) {
    const nv = normalizeCell(col, r ? r[col.key] : undefined);
    if (nv !== undefined) out[col.key] = nv;
  }
  return out;
}

/** Returns the cleaned value, or undefined when empty / invalid. */
function normalizeValue(c, v) {
  if (c.type === 'table') {
    if (c.rows.length) {
      const out = {};
      for (const row of c.rows) {
        const cells = normalizeRowObject(c.columns, v && typeof v === 'object' ? v[row.key] : null);
        if (Object.keys(cells).length) out[row.key] = cells;
      }
      return Object.keys(out).length ? out : undefined;
    }
    const list = (Array.isArray(v) ? v : []).map(r => normalizeRowObject(c.columns, r)).filter(r => Object.keys(r).length);
    return list.length ? list : undefined;
  }
  if (v === undefined || v === null || v === '') return undefined;
  if (c.type === 'number') { const n = Number(v); return Number.isNaN(n) ? undefined : n; }
  if (c.type === 'yesno') return v === true || v === 'yes' || v === 1 || v === '1' || v === 'true';
  if (c.type === 'select') return c.options.some(o => o.value === v) ? v : undefined;
  const s = str(v);
  return s || undefined;
}

/** Is criterion c visible given the other values of the same record? */
function isVisible(c, values, byKey, depth = 0) {
  if (!c.show_if || depth > 10) return true;
  const parent = byKey.get(c.show_if.key);
  if (!parent || !parent.active) return true;
  if (!isVisible(parent, values, byKey, depth + 1)) return false;
  const v = values[parent.key];
  if (parent.type === 'yesno') {
    if (v === true) return c.show_if.values.includes('yes');
    if (v === false) return c.show_if.values.includes('no');
    return false;
  }
  return v !== undefined && c.show_if.values.includes(String(v));
}

/**
 * Cleans the values of one record (a family, or one person) for the active criteria of a scope.
 * Values of hidden criteria are dropped; values of inactive / unknown criteria are kept from `old`.
 * Returns {values, missing: [criterion]} where missing are required visible criteria without value.
 */
function normalizeRecord(criteria, input, old) {
  const byKey = new Map(criteria.map(c => [c.key, c]));
  const values = {};
  for (const c of criteria) {
    const nv = normalizeValue(c, input ? input[c.key] : undefined);
    if (nv !== undefined) values[c.key] = nv;
  }
  for (const c of criteria) if (!isVisible(c, values, byKey)) delete values[c.key];
  const missing = criteria.filter(c => c.required && isVisible(c, values, byKey) && values[c.key] === undefined);
  for (const [k, v] of Object.entries(old || {})) if (!byKey.has(k)) values[k] = v;
  return { values, missing };
}

// ------------------------------------------------------------------ scoring
function scoreOf(c, v) {
  if (v === undefined || v === null || v === '') return 0;
  if (c.type === 'yesno') return v === true ? Number(c.points) || 0 : 0;
  if (c.type === 'number') {
    let p = Number(v) * (Number(c.points) || 0);
    if (c.max_points !== null && c.max_points !== undefined) p = Math.min(p, c.max_points);
    return p;
  }
  if (c.type === 'select') { const o = c.options.find(x => x.value === v); return o ? Number(o.points) || 0 : 0; }
  return 0;
}

/** Family score: family criteria + member criteria for every person (head and members). */
function computeScore(criteria, famValues, personValues) {
  let s = 0;
  for (const c of criteria) {
    if (c.scope === 'member') for (const p of personValues) s += scoreOf(c, p[c.key]);
    else s += scoreOf(c, famValues[c.key]);
  }
  return Math.round(s * 100) / 100;
}

// ------------------------------------------------------------------ derived fields
// Each field: {id, type, agg, criterion, row, col, options, compute(ctx)}; ctx = {fam, persons}
const sumNum = list => list.reduce((a, v) => a + (typeof v === 'number' ? v : 0), 0);
const join = list => list.filter(v => !isEmpty(v)).map(String).join(' | ');
const uniq = list => [...new Set(list.filter(v => !isEmpty(v)).map(String))];

function tableRowsOf(c, v) {
  if (!v) return [];
  if (c.rows.length) return [];
  return Array.isArray(v) ? v : [];
}

function criteriaFields(criteria) {
  const fields = [];
  const add = f => fields.push(f);
  for (const c of criteria) {
    if (c.type === 'date' && c.scope === 'member') continue;
    const member = c.scope === 'member';
    const valuesOf = ctx => (member ? ctx.persons.map(p => p[c.key]) : [ctx.fam[c.key]]);

    if (c.type !== 'table') {
      if (!member) {
        add({ id: `c:${c.key}`, type: c.type === 'longtext' ? 'text' : c.type, criterion: c, options: c.options, compute: ctx => ctx.fam[c.key] });
      } else if (c.type === 'yesno') {
        add({ id: `m:${c.key}`, type: 'number', agg: 'count_persons', criterion: c, compute: ctx => valuesOf(ctx).filter(v => v === true).length });
      } else if (c.type === 'number') {
        add({ id: `m:${c.key}`, type: 'number', agg: 'sum_persons', criterion: c, compute: ctx => sumNum(valuesOf(ctx)) });
      } else if (c.type === 'select') {
        add({ id: `m:${c.key}`, type: 'select', agg: 'any_person', criterion: c, options: c.options, compute: ctx => uniq(valuesOf(ctx)) });
      } else {
        add({ id: `m:${c.key}`, type: 'text', agg: 'any_person', criterion: c, compute: ctx => join(valuesOf(ctx)) });
      }
      continue;
    }

    // tables
    const p = member ? 'm' : '';
    if (c.rows.length) {
      for (const row of c.rows) {
        for (const col of c.columns) {
          const cells = ctx => valuesOf(ctx).map(v => (v && v[row.key] ? v[row.key][col.key] : undefined));
          const base = { criterion: c, row, col, options: col.options };
          const id = `${p}t:${c.key}:${row.key}:${col.key}`;
          if (col.type === 'number') add({ ...base, id, type: 'number', agg: member ? 'sum_persons' : null, compute: ctx => (member ? sumNum(cells(ctx)) : cells(ctx)[0]) });
          else if (col.type === 'yesno') add(member
            ? { ...base, id, type: 'number', agg: 'count_persons', compute: ctx => cells(ctx).filter(v => v === true).length }
            : { ...base, id, type: 'yesno', compute: ctx => cells(ctx)[0] });
          else if (col.type === 'select') add({ ...base, id, type: 'select', agg: member ? 'any_person' : null, compute: ctx => (member ? uniq(cells(ctx)) : cells(ctx)[0]) });
          else add({ ...base, id, type: 'text', agg: member ? 'any_person' : null, compute: ctx => join(cells(ctx)) });
        }
      }
    } else {
      const allRows = ctx => valuesOf(ctx).flatMap(v => tableRowsOf(c, v));
      add({ id: `${p}tn:${c.key}`, type: 'number', agg: 'rows', criterion: c, compute: ctx => allRows(ctx).length });
      for (const col of c.columns) {
        const base = { criterion: c, col, options: col.options };
        const vals = ctx => allRows(ctx).map(r => r[col.key]);
        if (col.type === 'number') add({ ...base, id: `${p}ts:${c.key}:${col.key}`, type: 'number', agg: 'sum_rows', compute: ctx => sumNum(vals(ctx)) });
        else if (col.type === 'yesno') add({ ...base, id: `${p}ty:${c.key}:${col.key}`, type: 'number', agg: 'count_rows_yes', compute: ctx => vals(ctx).filter(v => v === true).length });
        else if (col.type === 'select') add({ ...base, id: `${p}tv:${c.key}:${col.key}`, type: 'select', agg: 'any_row', compute: ctx => uniq(vals(ctx)) });
        else add({ ...base, id: `${p}tt:${c.key}:${col.key}`, type: 'text', agg: 'any_row', compute: ctx => join(vals(ctx)) });
      }
    }
  }
  return fields;
}

/** Field metadata without the compute functions (sent to the user interface). */
function publicField(f) {
  const { compute, ...rest } = f; // eslint-disable-line no-unused-vars
  return rest;
}

module.exports = {
  CRITERION_TYPES, COLUMN_TYPES, SCOPES, parseCriterion, cleanDefinition, normalizeValue, normalizeRecord,
  isVisible, computeScore, scoreOf, criteriaFields, publicField, isEmpty, parseJSON,
};
