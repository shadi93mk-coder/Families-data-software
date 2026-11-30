'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('../src/main/db');
const { Service } = require('../src/main/service');
const { CRITERIA, SECTIONS } = require('../src/main/form-criteria');
const excel = require('../src/main/excel');

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fdq-'));
  const db = await new Database(path.join(dir, 'f.db')).open();
  const s = new Service(db); s.ensureDefaults(); s.login('admin', 'admin');
  return { s, db, dir };
}

test('paper-form criteria are added once, grouped in sections', async () => {
  const { s } = await setup();
  assert.strictEqual(s.addFormCriteria(true), CRITERIA.length);
  assert.strictEqual(s.addFormCriteria(true), 0, 'second time adds nothing');
  assert.strictEqual(s.listSections().length, SECTIONS.length);
  const fam = s.listCriteria(false, 'family'); const mem = s.listCriteria(false, 'member');
  assert.ok(fam.length > 20 && mem.length > 20);
  assert.ok(fam.every(c => c.section_id), 'every criterion is in a section');
  // nothing from the crossed-out parts
  const all = s.listCriteria().map(c => c.label_ar).join(' ');
  for (const crossed of ['السيارة', 'صرف المدخرات', 'نوع الدخل', 'مصروف الطعام', 'مولدة']) assert.ok(!all.includes(crossed), crossed);
  // deleting one and re-adding restores only the missing one
  s.deleteCriterion(fam.find(c => c.key === 'f_sect').id);
  assert.strictEqual(s.addFormCriteria(true), 1);
});

test('conditional questions, tables and per-person values', async () => {
  const { s } = await setup();
  s.addFormCriteria(true);
  const id = s.saveFamily({
    head_name: 'رب',
    custom: {
      f_shared_home: false, f_shared_family_code: 'X-1', // hidden because "no" -> dropped
      f_amp: 'yes', f_amp_cost: '50000', f_amp_count: 2,
      f_home_condition: { fridge: { state: 'bad', note: 'معطل' }, oven: { state: 'nonsense' }, unknown_row: { state: 'good' } },
      f_relatives_aid: [{ relation: 'ابن', residence: 'ألمانيا', amount: '100' }, { relation: '', amount: '' }],
    },
    head_custom: {
      m_status: 'traveler', m_residence: 'ألمانيا', m_sends_aid: false, m_no_aid_reason: 'لا يعمل',
      m_needs: { medicine: { needed: true, cost: 30000, period: 'monthly' } },
      m_jobs: [{ role: 'worker', wage: 400000 }, { role: 'owner', wage: 600000 }],
      m_diseases: [{ disease: 'سكري' }],
    },
    members: [
      { full_name: 'ابن', custom: { m_status: 'resident', m_residence: 'hidden', m_needs: { medicine: { needed: true, cost: 20000 } }, m_diseases: [{ disease: 'ربو' }] } },
      { full_name: 'بنت', custom: { m_student: true, m_study_costs: { tuition: { cost: 1000 } } } },
    ],
  });
  const f = s.getFamily(id);
  assert.strictEqual(f.custom.f_shared_family_code, undefined, 'hidden question not stored');
  assert.strictEqual(f.custom.f_amp_cost, 50000);
  assert.deepStrictEqual(f.custom.f_home_condition, { fridge: { state: 'bad', note: 'معطل' } }, 'invalid option and unknown row dropped');
  assert.deepStrictEqual(f.custom.f_relatives_aid, [{ relation: 'ابن', residence: 'ألمانيا', amount: 100 }], 'empty rows dropped');
  assert.strictEqual(f.head_custom.m_residence, 'ألمانيا');
  assert.strictEqual(f.head_custom.m_no_aid_reason, 'لا يعمل');
  assert.strictEqual(f.members[0].custom.m_residence, undefined, 'resident -> no residence question');
  assert.strictEqual(f.members[1].custom.m_study_costs.tuition.cost, 1000);

  const q = conds => s.searchFamilies({ conditions: conds }).length;
  assert.strictEqual(q([{ field: 'c:f_amp', op: 'yes' }]), 1);
  assert.strictEqual(q([{ field: 't:f_home_condition:fridge:state', op: 'in', value: ['bad'] }]), 1);
  assert.strictEqual(q([{ field: 't:f_home_condition:fridge:state', op: 'in', value: ['good'] }]), 0);
  assert.strictEqual(q([{ field: 'ts:f_relatives_aid:amount', op: 'gte', value: 100 }]), 1);
  assert.strictEqual(q([{ field: 'm:m_status', op: 'in', value: ['traveler'] }]), 1, 'any person abroad');
  assert.strictEqual(q([{ field: 'm:m_status', op: 'notin', value: ['prisoner'] }]), 1);
  assert.strictEqual(q([{ field: 'mt:m_needs:medicine:needed', op: 'gte', value: 2 }]), 1, 'two persons need medicine');
  assert.strictEqual(q([{ field: 'mt:m_needs:medicine:cost', op: 'eq', value: 50000 }]), 1, 'sum of medicine costs');
  assert.strictEqual(q([{ field: 'mts:m_jobs:wage', op: 'eq', value: 1000000 }]), 1, 'sum of wages');
  assert.strictEqual(q([{ field: 'mtn:m_diseases', op: 'eq', value: 2 }]), 1, 'number of illnesses in the family');
  assert.strictEqual(q([{ field: 'mtt:m_diseases:disease', op: 'contains', value: 'ربو' }]), 1);
  assert.strictEqual(q([{ field: 'm:m_student', op: 'gte', value: 1 }]), 1);

  const fields = s.filterFields();
  assert.ok(fields.every(x => !x.compute), 'no functions sent to the interface');
  const st = s.stats();
  const status = st.criteriaStats.find(x => x.key === 'm_status');
  assert.strictEqual(status.byOption.traveler, 1);
  assert.strictEqual(status.byOption.resident, 1);
});

test('member criteria give points per person; type cannot be changed', async () => {
  const { s } = await setup();
  const cid = s.saveCriterion({ scope: 'member', type: 'yesno', label_ar: 'مريض', points: 5 });
  const [c] = s.listCriteria(false, 'member');
  s.saveFamily({ head_name: 'a', head_custom: { [c.key]: true }, members: [{ full_name: 'b', custom: { [c.key]: true } }, { full_name: 'c' }] });
  assert.strictEqual(s.searchFamilies({})[0].score, 10);
  assert.throws(() => s.saveCriterion({ ...c, id: cid, type: 'number' }), e => e.code === 'cannot_change_type');
  s.deleteCriterion(cid);
  assert.strictEqual(s.searchFamilies({})[0].score, 0);
});

test('excel export flattens tables and member criteria; import reads simple ones back', async () => {
  const { s, dir } = await setup();
  s.addFormCriteria(true);
  const id = s.saveFamily({ head_name: 'رب', file_no: '9', custom: { f_rooms: 3, f_home_condition: { fridge: { state: 'bad' } } },
    head_custom: { m_marital: 'married' }, members: [{ full_name: 'ابن', custom: { m_nationality: 'سورية', m_diseases: [{ disease: 'ربو' }] } }] });
  const file = path.join(dir, 'x.xlsx');
  excel.exportFamilies(s, [id], file, 'ar');
  const XLSX = require('xlsx');
  const wb = XLSX.readFile(file);
  const fam = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
  const mem = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[1]], { header: 1 });
  const cell = (sheet, header) => sheet[1][sheet[0].indexOf(header)];
  assert.strictEqual(cell(fam, 'عدد الغرف'), 3);
  assert.strictEqual(cell(fam, 'حالة المنزل والأجهزة - براد - الحالة'), 'سيئ');
  assert.strictEqual(cell(fam, 'رب الأسرة: الحالة الاجتماعية'), 'متزوج/ة');
  assert.strictEqual(cell(mem, 'الجنسية'), 'سورية');
  assert.ok(String(cell(mem, 'الأمراض')).includes('ربو'));

  s.archiveFamily(id, 'other'); s.deleteFamilyPermanently(id);
  const r = excel.importFamilies(s, file);
  assert.strictEqual(r.created, 1);
  const f = s.getFamily(s.searchFamilies({})[0].id);
  assert.strictEqual(f.custom.f_rooms, 3);
  assert.strictEqual(f.head_custom.m_marital, 'married');
  assert.strictEqual(f.members[0].custom.m_nationality, 'سورية');
});
