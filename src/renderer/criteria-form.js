'use strict';
/* global I18N */
// Rendering of criteria as a form: sections, conditional questions and tables.
// Uses the small helpers that app.js exposes on window.UI (h, clear, field).
(function () {
  const { t, pick } = I18N;
  const ui = () => window.UI;

  const isEmpty = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)
    || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

  function isVisible(c, values, byKey, depth = 0) {
    if (!c.show_if || depth > 10) return true;
    const parent = byKey.get(c.show_if.key);
    if (!parent || !parent.active) return true;
    if (!isVisible(parent, values, byKey, depth + 1)) return false;
    const v = values[parent.key];
    if (parent.type === 'yesno') return v === true ? c.show_if.values.includes('yes') : v === false ? c.show_if.values.includes('no') : false;
    return v !== undefined && v !== null && v !== '' && c.show_if.values.includes(String(v));
  }

  function yesNoSelect(value, onChange, disabled) {
    const { h } = ui();
    return h('select', { disabled, onchange: e => onChange(e.target.value === '' ? undefined : e.target.value === 'yes') },
      h('option', { value: '' }, '—'),
      h('option', { value: 'yes', selected: value === true }, t('yes')),
      h('option', { value: 'no', selected: value === false }, t('no')));
  }

  function optionSelect(options, value, onChange, disabled) {
    const { h } = ui();
    return h('select', { disabled, onchange: e => onChange(e.target.value === '' ? undefined : e.target.value) },
      h('option', { value: '' }, '—'), (options || []).map(o => h('option', { value: o.value, selected: o.value === value }, pick(o, 'label'))));
  }

  /** Input for a simple type (also used for table cells). */
  function simpleInput(type, options, value, onChange, disabled) {
    const { h } = ui();
    if (type === 'yesno') return yesNoSelect(value, onChange, disabled);
    if (type === 'select') return optionSelect(options, value, onChange, disabled);
    if (type === 'longtext') return h('textarea', { disabled, rows: 2, oninput: e => onChange(e.target.value) }, value || '');
    const inputType = type === 'number' ? 'number' : type === 'date' ? 'date' : 'text';
    return h('input', { type: inputType, step: inputType === 'number' ? 'any' : null, disabled, value: value === undefined || value === null ? '' : value, oninput: e => onChange(e.target.value) });
  }

  function tableInput(c, value, onChange, disabled) {
    const { h, clear } = ui();
    const wrap = h('div', { class: 'table-wrap crit-table' });
    const fixed = c.rows && c.rows.length;
    let data = fixed ? JSON.parse(JSON.stringify(value && !Array.isArray(value) ? value : {})) : JSON.parse(JSON.stringify(Array.isArray(value) ? value : []));
    const emit = () => onChange(isEmpty(data) ? undefined : data);
    function render() {
      clear(wrap);
      const head = h('tr', null, fixed ? h('th', null, '') : null, c.columns.map(col => h('th', null, pick(col, 'label'))), !fixed && !disabled ? h('th', null, '') : null);
      const cell = (rowObj, col, setRow) => h('td', null, simpleInput(col.type, col.options, rowObj ? rowObj[col.key] : undefined, v => {
        const r = setRow();
        if (v === undefined || v === '') delete r[col.key]; else r[col.key] = v;
        emit();
      }, disabled));
      let body;
      if (fixed) {
        body = c.rows.map(row => h('tr', null, h('th', { class: 'row-label' }, pick(row, 'label')),
          c.columns.map(col => cell(data[row.key], col, () => { data[row.key] = data[row.key] || {}; return data[row.key]; }))));
      } else {
        body = data.map((rowObj, i) => h('tr', null, c.columns.map(col => cell(rowObj, col, () => data[i])),
          disabled ? null : h('td', null, h('button', { class: 'btn small danger', type: 'button', onclick: () => { data.splice(i, 1); emit(); render(); } }, '✕'))));
      }
      wrap.appendChild(h('table', null, h('thead', null, head), h('tbody', null, body)));
      if (!fixed && !disabled) {
        wrap.appendChild(h('div', { style: { padding: '6px' } },
          h('button', { class: 'btn small', type: 'button', onclick: () => { data.push({}); render(); } }, '+ ', t('table.add_row'))));
      }
      if (!fixed && !data.length && disabled) wrap.appendChild(h('div', { class: 'empty' }, t('none')));
    }
    render();
    return wrap;
  }

  /**
   * Renders the criteria of one scope for one record (values object is modified in place).
   * Re-renders itself when an answer that controls conditional questions changes.
   */
  function render({ criteria, sections, values, readOnly, onChange }) {
    const { h, clear, field } = ui();
    const root = h('div', { class: 'crit-form' });
    const byKey = new Map(criteria.map(c => [c.key, c]));
    const parents = new Set(criteria.filter(c => c.show_if).map(c => c.show_if.key));
    const groups = [];
    const secMap = new Map((sections || []).map(s => [s.id, { section: s, items: [] }]));
    const other = { section: null, items: [] };
    for (const c of criteria) (secMap.get(c.section_id) || other).items.push(c);
    for (const s of (sections || [])) groups.push(secMap.get(s.id));
    groups.push(other);

    function draw() {
      clear(root);
      for (const g of groups) {
        const visible = g.items.filter(c => isVisible(c, values, byKey));
        if (!visible.length) continue;
        const simple = visible.filter(c => c.type !== 'table' && c.type !== 'longtext');
        const wide = visible.filter(c => c.type === 'table' || c.type === 'longtext');
        const box = h('div', { class: 'crit-section' }, g.section ? h('h3', null, pick(g.section, 'label')) : null);
        if (simple.length) {
          box.appendChild(h('div', { class: 'grid cols-3' }, simple.map(c => field(pick(c, 'label'),
            simpleInput(c.type, c.options, values[c.key], v => set(c, v), readOnly), c.required))));
        }
        for (const c of wide) {
          const input = c.type === 'table' ? tableInput(c, values[c.key], v => set(c, v), readOnly) : simpleInput('longtext', null, values[c.key], v => set(c, v), readOnly);
          box.appendChild(h('div', { style: { marginTop: '10px' } }, field(pick(c, 'label'), input, c.required)));
        }
        root.appendChild(box);
      }
      if (!root.childNodes.length) root.appendChild(h('div', { class: 'muted' }, t('family.no_criteria')));
    }

    function set(c, v) {
      if (v === undefined || v === '') delete values[c.key]; else values[c.key] = v;
      if (onChange) onChange();
      if (parents.has(c.key)) draw();
    }

    draw();
    return root;
  }

  /** Number of answered visible questions, for the members table. */
  function filledCount(criteria, values) {
    const byKey = new Map(criteria.map(c => [c.key, c]));
    return criteria.filter(c => isVisible(c, values || {}, byKey) && !isEmpty((values || {})[c.key])).length;
  }

  window.CriteriaForm = { render, filledCount, isVisible, simpleInput };
})();
