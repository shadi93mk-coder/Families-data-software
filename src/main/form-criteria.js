'use strict';
// Criteria of the paper survey form (family sheet + per-person sheets).
// Sections marked with an X on the paper form are intentionally not included:
//   family: loan/rent/mortgage row, selling household items, spending savings, property, car,
//           monthly expenses table, income type
//   person: "type of work" column, electricity of the business (amperes/generator/battery/solar/grid)
// Everything here can be edited, deactivated or deleted from the Criteria page.

const o = (value, ar, en) => ({ value, label_ar: ar, label_en: en });
const r = (key, ar, en) => ({ key, label_ar: ar, label_en: en });
const col = (key, ar, en, type = 'text', options) => ({ key, label_ar: ar, label_en: en, type, ...(options ? { options } : {}) });
const yes = key => ({ key, values: ['yes'] });

const PERIOD = [o('monthly', 'شهري', 'Monthly'), o('yearly', 'سنوي', 'Yearly')];
const CONDITION = [o('good', 'جيد', 'Good'), o('fair', 'متوسط', 'Fair'), o('bad', 'سيئ', 'Bad'), o('none', 'غير موجود', 'Not available')];
const AID_COLS = [
  col('org', 'الجهة الداعمة', 'Supporting organization'),
  col('amount', 'قيمة المساعدة', 'Aid amount', 'number'),
  col('times', 'عدد مرات المساعدة', 'Number of times', 'number'),
];

const SECTIONS = [
  { key: 'f_general', scope: 'family', sort_order: 10, label_ar: 'بيانات عامة', label_en: 'General information' },
  { key: 'f_housing', scope: 'family', sort_order: 20, label_ar: 'السكن', label_en: 'Housing' },
  { key: 'f_power', scope: 'family', sort_order: 30, label_ar: 'الكهرباء والطاقة', label_en: 'Electricity and power' },
  { key: 'f_aid', scope: 'family', sort_order: 40, label_ar: 'المساعدات من جهات أخرى', label_en: 'Aid from other sources' },
  { key: 'f_notes', scope: 'family', sort_order: 50, label_ar: 'ملاحظات', label_en: 'Notes' },
  { key: 'm_personal', scope: 'member', sort_order: 10, label_ar: 'البيانات الشخصية', label_en: 'Personal information' },
  { key: 'm_status', scope: 'member', sort_order: 20, label_ar: 'حالة الفرد', label_en: 'Person status' },
  { key: 'm_health', scope: 'member', sort_order: 30, label_ar: 'الحالة الصحية', label_en: 'Health' },
  { key: 'm_work', scope: 'member', sort_order: 40, label_ar: 'العمل', label_en: 'Work' },
  { key: 'm_education', scope: 'member', sort_order: 50, label_ar: 'التعليم', label_en: 'Education' },
];

const F = (section, key, ar, en, type, extra = {}) => ({ scope: 'family', section, key, label_ar: ar, label_en: en, type, ...extra });
const M = (section, key, ar, en, type, extra = {}) => ({ scope: 'member', section, key, label_ar: ar, label_en: en, type, ...extra });

const CRITERIA = [
  // ---------------------------------------------------------------- family: general
  F('f_general', 'f_funder', 'الممول', 'Funder', 'text'),
  F('f_general', 'f_partner', 'الشريك', 'Partner organization', 'text'),
  F('f_general', 'f_case_status', 'الحالة', 'Case status', 'text'),
  F('f_general', 'f_family_book', 'رقم دفتر العائلة', 'Family book number', 'text'),
  F('f_general', 'f_sect', 'الطائفة', 'Denomination', 'text'),
  F('f_general', 'f_mobile', 'موبايل', 'Mobile', 'text'),
  F('f_general', 'f_building_no', 'رقم البناء', 'Building number', 'text'),
  F('f_general', 'f_floor', 'الطابق', 'Floor', 'text'),
  F('f_general', 'f_shared_home', 'تسكن مع عائلة أخرى', 'Lives with another family', 'yesno'),
  F('f_general', 'f_shared_family_code', 'رمز العائلة الأخرى', 'Code of the other family', 'text', { show_if: yes('f_shared_home') }),
  F('f_general', 'f_shared_notes', 'ملاحظات السكن المشترك', 'Notes on shared housing', 'text', { show_if: yes('f_shared_home') }),

  // ---------------------------------------------------------------- family: housing
  F('f_housing', 'f_housing_type', 'السكن الحالي', 'Current housing', 'select', {
    options: [o('owned', 'ملك', 'Owned'), o('rent', 'أجار', 'Rented'), o('mortgage', 'رهن', 'Mortgage'), o('hosted', 'استضافة', 'Hosted'), o('other', 'أخرى', 'Other')],
  }),
  F('f_housing', 'f_displaced', 'نازح', 'Displaced', 'yesno'),
  F('f_housing', 'f_rooms', 'عدد الغرف', 'Number of rooms', 'number'),
  F('f_housing', 'f_home_condition', 'حالة المنزل والأجهزة', 'Home and appliances condition', 'table', {
    columns: [col('state', 'الحالة', 'Condition', 'select', CONDITION), col('note', 'ملاحظات', 'Notes')],
    rows: [
      r('fridge', 'براد', 'Refrigerator'), r('washer', 'غسالة', 'Washing machine'), r('electric_heater', 'مدفأة كهربائية', 'Electric heater'),
      r('diesel_heater', 'مدفأة مازوت', 'Diesel heater'), r('oven', 'فرن', 'Oven'), r('humidity', 'رطوبة', 'Humidity'), r('fan', 'مروحة', 'Fan'),
      r('ac', 'مكيف', 'Air conditioner'), r('cracks', 'تشققات', 'Cracks'), r('glass', 'زجاج', 'Windows / glass'),
      r('wiring', 'التمديدات الكهربائية', 'Electrical wiring'), r('plumbing', 'التمديدات الصحية', 'Plumbing'),
      r('living_room', 'غرفة المعيشة', 'Living room'), r('beds', 'الأسرّة', 'Beds'),
    ],
  }),

  // ---------------------------------------------------------------- family: electricity
  F('f_power', 'f_amp', 'يوجد اشتراك أمبير', 'Has an ampere subscription', 'yesno'),
  F('f_power', 'f_amp_cost', 'قيمة مصروف الأمبير', 'Ampere cost', 'number', { show_if: yes('f_amp') }),
  F('f_power', 'f_amp_count', 'عدد الأمبيرات', 'Number of amperes', 'number', { show_if: yes('f_amp') }),
  F('f_power', 'f_amp_aid_org', 'جهة المساعدة بالأمبير', 'Ampere aid: organization', 'text', { show_if: yes('f_amp') }),
  F('f_power', 'f_amp_aid_amount', 'قيمة المساعدة بالأمبير', 'Ampere aid: amount', 'number', { show_if: yes('f_amp') }),
  F('f_power', 'f_amp_aid_times', 'عدد مرات المساعدة بالأمبير', 'Ampere aid: number of times', 'number', { show_if: yes('f_amp') }),
  F('f_power', 'f_solar', 'يوجد طاقة شمسية', 'Has solar power', 'yesno'),
  F('f_power', 'f_battery', 'يوجد بطارية', 'Has a battery', 'yesno'),
  F('f_power', 'f_grid', 'تصل الكهرباء إلى المنزل', 'Grid electricity reaches the home', 'yesno'),

  // ---------------------------------------------------------------- family: aid from others
  F('f_aid', 'f_other_aid', 'المساعدات التي تتلقاها العائلة', 'Aid the family receives', 'table', {
    columns: [...AID_COLS, col('note', 'ملاحظة', 'Note')],
    rows: [r('food_basket', 'سلة غذائية', 'Food basket'), r('food', 'طعام', 'Food'), r('elderly_salary', 'رواتب مسنين', 'Elderly allowance'),
      r('renovation', 'ترميم', 'Renovation'), r('other', 'أخرى', 'Other')],
  }),
  F('f_aid', 'f_relatives_aid', 'مساعدة من الأقارب', 'Help from relatives', 'table', {
    columns: [col('relation', 'الصفة الأسرية', 'Relationship'), col('residence', 'مكان الإقامة', 'Place of residence'),
      col('amount', 'قيمة المساعدة', 'Aid amount', 'number'), col('times', 'عدد مرات المساعدة', 'Number of times', 'number')],
  }),

  // ---------------------------------------------------------------- family: notes
  F('f_notes', 'f_notes_family', 'ملاحظات العائلة', 'Family notes', 'longtext'),
  F('f_notes', 'f_notes_partner', 'ملاحظات الشريك', 'Partner notes', 'longtext'),
  F('f_notes', 'f_notes_team', 'ملاحظات الفريق', 'Team notes', 'longtext'),

  // ---------------------------------------------------------------- person: personal
  M('m_personal', 'm_nationality', 'الجنسية', 'Nationality', 'text'),
  M('m_personal', 'm_marital', 'الحالة الاجتماعية', 'Marital status', 'select', {
    options: [o('single', 'عازب/عزباء', 'Single'), o('married', 'متزوج/ة', 'Married'), o('divorced', 'مطلق/ة', 'Divorced'),
      o('widowed', 'أرمل/ة', 'Widowed'), o('separated', 'منفصل/ة', 'Separated')],
  }),

  // ---------------------------------------------------------------- person: status
  M('m_status', 'm_status', 'حالة الفرد', 'Person status', 'select', {
    options: [o('resident', 'مقيم', 'Resident'), o('traveler', 'مسافر', 'Abroad'), o('married_out', 'زواج', 'Married (moved out)'),
      o('military', 'عسكري', 'Military service'), o('prisoner', 'سجين', 'Prisoner'), o('martyr', 'شهيد', 'Martyr'),
      o('missing', 'مفقود', 'Missing'), o('deceased', 'متوفي', 'Deceased'), o('separated_out', 'منفصل/غير مقيم', 'Separated / not resident'),
      o('divorced_out', 'مطلق/غير مقيم', 'Divorced / not resident')],
  }),
  M('m_status', 'm_status_year', 'سنة الحالة', 'Year of status', 'number', { show_if: { key: 'm_status', values: ['traveler', 'married_out'] } }),
  M('m_status', 'm_residence', 'مكان الإقامة', 'Place of residence', 'text', { show_if: { key: 'm_status', values: ['traveler', 'married_out'] } }),
  M('m_status', 'm_sends_aid', 'تستلم منه مساعدة', 'Sends help to the family', 'yesno', { show_if: { key: 'm_status', values: ['traveler', 'married_out'] } }),
  M('m_status', 'm_sends_aid_org', 'جهة المساعدة', 'Aid: source', 'text', { show_if: yes('m_sends_aid') }),
  M('m_status', 'm_sends_aid_amount', 'قيمة المساعدة', 'Aid: amount', 'number', { show_if: yes('m_sends_aid') }),
  M('m_status', 'm_sends_aid_period', 'مدة المساعدة', 'Aid: duration', 'text', { show_if: yes('m_sends_aid') }),
  M('m_status', 'm_no_aid_reason', 'سبب عدم وجود مساعدة', 'Reason for no help', 'text', { show_if: { key: 'm_sends_aid', values: ['no'] } }),

  // ---------------------------------------------------------------- person: health
  M('m_health', 'm_diseases', 'الأمراض', 'Illnesses', 'table', {
    columns: [col('disease', 'المرض', 'Illness'), col('description', 'وصف المرض', 'Description')],
  }),
  M('m_health', 'm_needs', 'الاحتياجات', 'Needs', 'table', {
    columns: [col('needed', 'يحتاج', 'Needed', 'yesno'), col('cost', 'المصروف', 'Cost', 'number'), col('period', 'نوع المصروف', 'Period', 'select', PERIOD)],
    rows: [r('medicine', 'أدوية', 'Medicine'), r('diapers', 'حفاضات', 'Diapers'), r('milk', 'حليب', 'Milk')],
  }),
  M('m_health', 'm_medical_aid', 'تتم مساعدته بالأدوية أو العمليات أو الحليب أو الحفاضات', 'Receives help with medicine, surgery, milk or diapers', 'yesno'),
  M('m_health', 'm_medical_aid_details', 'تفاصيل المساعدات الطبية', 'Medical aid details', 'table', {
    columns: AID_COLS,
    rows: [r('medicine_boxes', 'علب أدوية', 'Medicine boxes'), r('medicine_value', 'قيمة الأدوية', 'Medicine value'), r('surgery', 'عمليات', 'Surgery'),
      r('milk', 'حليب', 'Milk'), r('diapers', 'حفاضات', 'Diapers')],
    show_if: yes('m_medical_aid'),
  }),
  M('m_health', 'm_needs_supplies', 'بحاجة إلى مستلزمات طبية أو عملية جراحية', 'Needs medical supplies or surgery', 'yesno'),
  M('m_health', 'm_supplies_what', 'ما هي العملية أو المستلزمات', 'Which surgery / supplies', 'text', { show_if: yes('m_needs_supplies') }),
  M('m_health', 'm_supplies_cost', 'قيمتها', 'Their cost', 'number', { show_if: yes('m_needs_supplies') }),

  // ---------------------------------------------------------------- person: work
  M('m_work', 'm_jobs', 'العمل الحالي', 'Current work', 'table', {
    columns: [
      col('role', 'صفة الشخص', 'Role', 'select', [o('worker', 'عامل', 'Employee'), o('owner', 'صاحب العمل', 'Owner'), o('partner', 'شريك', 'Partner')]),
      col('wage', 'الأجر الشهري', 'Monthly wage', 'number'),
      col('experience', 'سنوات الخبرة', 'Years of experience', 'number'),
      col('sector', 'جهة العمل', 'Sector', 'select', [o('public', 'حكومي', 'Public'), o('private', 'خاص', 'Private')]),
      col('hours', 'الدوام', 'Working time', 'select', [o('full', 'كلي', 'Full time'), o('part', 'جزئي', 'Part time')]),
      col('place', 'اسم المحل / المؤسسة', 'Shop / company name'),
      col('place_type', 'نوع المحل', 'Premises', 'select', [o('owned', 'ملك', 'Owned'), o('rent', 'أجار', 'Rented'), o('loan', 'إعارة', 'Lent')]),
      col('rent', 'قيمة الأجار', 'Rent', 'number'),
      col('rent_period', 'نوع المصروف', 'Rent period', 'select', PERIOD),
      col('description', 'الوصف', 'Description'),
    ],
  }),
  M('m_work', 'm_small_project', 'استفاد من مساعدة مشاريع صغيرة', 'Received small-project support', 'yesno'),
  M('m_work', 'm_small_project_details', 'تفاصيل تمويل المشاريع الصغيرة', 'Small-project funding details', 'table', {
    columns: [
      col('year', 'سنة التمويل', 'Year', 'number'),
      col('kind', 'نوع المساعدة', 'Kind of support', 'select', [o('rent', 'أجار', 'Rent'), o('renovation', 'مساعدة ترميم', 'Renovation'), o('equipment', 'مساعدة بعدة أو بضاعة', 'Equipment / goods')]),
      col('org', 'الجهة الداعمة', 'Supporting organization'),
      col('amount', 'قيمة المساعدة', 'Amount', 'number'),
      col('duration', 'مدة المساعدة', 'Duration'),
      col('installment', 'قيمة القسط', 'Installment', 'number'),
      col('installment_period', 'نوع القسط', 'Installment period', 'select', PERIOD),
    ],
    show_if: yes('m_small_project'),
  }),
  M('m_work', 'm_military_aid', 'تمت مساعدته في بدل العسكرية (للذكور)', 'Helped with military exemption fee (males)', 'yesno'),
  M('m_work', 'm_military_aid_org', 'جهة المساعدة في بدل العسكرية', 'Military fee aid: organization', 'text', { show_if: yes('m_military_aid') }),
  M('m_work', 'm_military_aid_amount', 'قيمة المساعدة في بدل العسكرية', 'Military fee aid: amount', 'number', { show_if: yes('m_military_aid') }),
  M('m_work', 'm_military_aid_period', 'مدة المساعدة في بدل العسكرية', 'Military fee aid: duration', 'text', { show_if: yes('m_military_aid') }),

  // ---------------------------------------------------------------- person: education
  M('m_education', 'm_educated', 'متعلم', 'Educated', 'yesno'),
  M('m_education', 'm_education_details', 'التحصيل العلمي', 'Education', 'table', {
    columns: [
      col('level', 'التحصيل العلمي', 'Level', 'select', [o('primary', 'ابتدائي', 'Primary'), o('preparatory', 'إعدادي', 'Middle school'),
        o('secondary', 'ثانوي', 'Secondary'), o('institute', 'معهد', 'Institute'), o('university', 'جامعي', 'University'), o('postgraduate', 'دراسات عليا', 'Postgraduate')]),
      col('degree', 'الدرجة', 'Degree / grade'),
      col('school', 'اسم المدرسة / الجامعة', 'School / university'),
      col('school_type', 'نوع المدرسة / الجامعة', 'Type', 'select', [o('public', 'حكومي', 'Public'), o('private', 'خاص', 'Private')]),
    ],
    show_if: yes('m_educated'),
  }),
  M('m_education', 'm_student', 'طالب حالياً', 'Currently a student', 'yesno'),
  M('m_education', 'm_study_costs', 'مصاريف الدراسة', 'Study costs', 'table', {
    columns: [col('cost', 'المصروف', 'Cost', 'number'), col('period', 'نوع المصروف', 'Period', 'select', PERIOD)],
    rows: [r('tuition', 'القسط الدراسي', 'Tuition'), r('transport', 'مواصلات', 'Transport')],
    show_if: yes('m_student'),
  }),
  M('m_education', 'm_study_aid', 'المساعدات الدراسية', 'Study aid received', 'table', {
    columns: AID_COLS,
    rows: [r('school_fee', 'قسط مدرسي', 'School fee'), r('student_support', 'دعم طلابي', 'Student support')],
    show_if: yes('m_student'),
  }),
];

module.exports = { SECTIONS, CRITERIA };
