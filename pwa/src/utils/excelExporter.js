import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { AR_DAYS_JS, getMainOffice } from './timelineEngine.js';

const COLORS = {
  navy: 'FF1B365D',
  slate: 'FF2C5282',
  teal: 'FF0F4C5C',
  totalBg: 'FFE2E8F0',
  cardBg: 'FFF1F5F9',
  zebra: 'FFF8FAFC',
  white: 'FFFFFFFF',
  border: 'FFCBD5E1',
  text: 'FF1E293B',
  muted: 'FF475569',
};

const STATUS_STYLE = {
  'حضور': { bg: 'FFDCFCE7', fg: 'FF166534', bold: true },
  'حضور + مأمورية': { bg: 'FFCCFBF1', fg: 'FF115E59', bold: true },
  'حضور (يوم جاري)': { bg: 'FFE0F2FE', fg: 'FF075985', bold: true },
  'مأمورية': { bg: 'FFDBEAFE', fg: 'FF1E40AF', bold: true },
  'مأمورية (عطلة أسبوعية)': { bg: 'FFEDE9FE', fg: 'FF5B21B6', bold: true },
  'إجازة': { bg: 'FFFFEDD5', fg: 'FF9A3412', bold: true },
  'مراجعة (انقطاع GPS)': { bg: 'FFFEE2E2', fg: 'FF991B1B', bold: true },
  'عطلة رسمية': { bg: 'FFFEF9C3', fg: 'FF854D0E', bold: true },
  'عطلة أسبوعية': { bg: 'FFF1F5F9', fg: 'FF64748B', bold: false },
};

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: COLORS.border } },
  left: { style: 'thin', color: { argb: COLORS.border } },
  bottom: { style: 'thin', color: { argb: COLORS.border } },
  right: { style: 'thin', color: { argb: COLORS.border } },
};

const MED_BORDER = {
  top: { style: 'medium', color: { argb: COLORS.navy } },
  left: { style: 'thin', color: { argb: COLORS.border } },
  bottom: { style: 'medium', color: { argb: COLORS.navy } },
  right: { style: 'thin', color: { argb: COLORS.border } },
};

function setupSheet(wb, name, title, subtitle, widths, freezeRow = null) {
  const ws = wb.addWorksheet(name, {
    views: [{ rightToLeft: true, showGridLines: true, ...(freezeRow ? { state: 'frozen', ySplit: freezeRow } : {}) }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = widths.map((width) => ({ width }));
  const colCount = widths.length;

  ws.mergeCells(1, 1, 1, colCount);
  const c1 = ws.getCell(1, 1);
  c1.value = title;
  c1.font = { name: 'Calibri', size: 16, bold: true, color: { argb: COLORS.white } };
  c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
  c1.alignment = { horizontal: 'center', vertical: 'center', wrapText: true };
  ws.getRow(1).height = 36;

  ws.mergeCells(2, 1, 2, colCount);
  const c2 = ws.getCell(2, 1);
  c2.value = subtitle;
  c2.font = { name: 'Calibri', size: 11, color: { argb: 'FFE2E8F0' } };
  c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.slate } };
  c2.alignment = { horizontal: 'center', vertical: 'center', wrapText: true };
  ws.getRow(2).height = 24;
  ws.getRow(3).height = 10;

  return ws;
}

function styleHeaderRow(ws, rowNum, headers) {
  ws.getRow(rowNum).height = 28;
  headers.forEach((text, i) => {
    const cell = ws.getCell(rowNum, i + 1);
    cell.value = text;
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
    cell.alignment = { horizontal: 'center', vertical: 'center', wrapText: true };
    cell.border = MED_BORDER;
  });
}

function formatEmployeeTag(cfg) {
  const emp = cfg.employee || {};
  const parts = [];
  if (emp.name?.trim()) parts.push(`الموظف: ${emp.name.trim()}`);
  if (emp.code?.trim()) parts.push(`الكود: ${emp.code.trim()}`);
  if (emp.department?.trim()) parts.push(emp.department.trim());
  return parts.join(' — ');
}

function formatWeekendNames(cfg) {
  const days = (cfg.weekend_weekdays_js ?? [5, 6]).map((d) => AR_DAYS_JS[d]).filter(Boolean);
  return days.length ? days.join(' و') : 'العطلة الأسبوعية';
}

function sanitizeFilenamePart(str) {
  return String(str || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 32);
}

export async function buildHrWorkbookBuffer(records, summary, cfg, { concise = true } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true;

  const startStr = records[0]?.dateStr || '';
  const endStr = records[records.length - 1]?.dateStr || '';
  const totalDays = records.length;
  const company = cfg.company || 'تقرير الحضور والمأموريات';
  const empTag = formatEmployeeTag(cfg);
  const mainOffice = getMainOffice(cfg);
  const mainOfficeLabel = mainOffice ? mainOffice.name : 'المقر الرئيسي';
  const weekendNames = formatWeekendNames(cfg);

  const {
    counts,
    workTotal,
    nonWorkTotal,
    grandTotal,
    leaveRecs,
    gpsReviewRecs,
    missionRecs,
    fridayMissions,
    compOff,
    netLeaves,
    branchStats,
  } = summary;

  const baseSubtitle = [company, empTag, `الفترة من ${startStr} إلى ${endStr} (${totalDays} يومًا)`]
    .filter(Boolean)
    .join('  |  ');

  // --- Sheet 1: الملخص التنفيذي ---
  const wsSum = setupSheet(
    wb,
    'الملخص التنفيذي',
    'التقرير التنفيذي للحضور والمأموريات والإجازات',
    baseSubtitle,
    [6, 46, 18, 60]
  );

  wsSum.mergeCells('A4:D4');
  wsSum.getCell('A4').value = concise
    ? 'أولًا: الإحصاء الإجمالي للفترة'
    : 'أولًا: الإحصاء الإجمالي للفترة (محسوب تلقائيًا من السجل اليومي)';
  wsSum.getCell('A4').font = { name: 'Calibri', size: 12, bold: true, color: { argb: COLORS.navy } };
  wsSum.getCell('A4').alignment = { horizontal: 'right', vertical: 'center' };
  wsSum.getRow(4).height = 28;

  styleHeaderRow(wsSum, 5, ['م', 'البند / التصنيف', 'عدد الأيام', 'التوضيح والملاحظات']);

  const logRng = `'السجل اليومي الكامل'!$D$6:$D$${5 + records.length}`;
  const msRng = missionRecs.length ? `'كشف المأموريات'!$D$6:$D$${5 + missionRecs.length}` : null;
  const lvCell = `'كشف الإجازات'!$D$${6 + leaveRecs.length}`;

  const sumRows = [
    [
      1,
      mainOffice ? `حضور بالمقر الرئيسي (${mainOfficeLabel})` : 'حضور بالمقر الرئيسي',
      concise ? counts['حضور'] : { formula: `COUNTIF(${logRng},"حضور")`, result: counts['حضور'] },
      mainOffice ? `أيام الحضور الكاملة في ${mainOfficeLabel}` : 'أيام الحضور بالمقر الرئيسي',
      'حضور',
    ],
    [
      2,
      'حضور بالمقر الرئيسي + مأمورية',
      concise
        ? msRng
          ? { formula: `COUNTIF(${msRng},"حضور + مأمورية")`, result: counts['حضور + مأمورية'] }
          : 0
        : { formula: `COUNTIF(${logRng},"حضور + مأمورية")`, result: counts['حضور + مأمورية'] },
      'تواجد بالمقر الرئيسي مع مأمورية خارجية في نفس اليوم',
      'حضور + مأمورية',
    ],
    [
      3,
      `حضور اليوم الجاري (${endStr})`,
      concise
        ? counts['حضور (يوم جاري)']
        : { formula: `COUNTIF(${logRng},"حضور (يوم جاري)")`, result: counts['حضور (يوم جاري)'] },
      'تواجد بالمقر الرئيسي حتى تاريخ إعداد التقرير',
      'حضور (يوم جاري)',
    ],
    [
      4,
      'مأموريات خارجية كاملة (أيام العمل)',
      concise
        ? msRng
          ? { formula: `COUNTIF(${msRng},"مأمورية")`, result: counts['مأمورية'] }
          : 0
        : { formula: `COUNTIF(${logRng},"مأمورية")`, result: counts['مأمورية'] },
      'مأموريات الفروع والمواقع (تفصيلها بورقة إحصاء الفروع)',
      'مأمورية',
    ],
    [
      5,
      `مأموريات خلال العطلة الأسبوعية (${weekendNames})`,
      concise
        ? msRng
          ? { formula: `COUNTIF(${msRng},"مأمورية (عطلة أسبوعية)")`, result: counts['مأمورية (عطلة أسبوعية)'] }
          : 0
        : { formula: `COUNTIF(${logRng},"مأمورية (عطلة أسبوعية)")`, result: counts['مأمورية (عطلة أسبوعية)'] },
      'تكليفات عمل خلال العطلة الأسبوعية (تستحق بدل راحة)',
      'مأمورية (عطلة أسبوعية)',
    ],
    [
      6,
      'أيام الإجازات المؤكدة',
      concise
        ? { formula: lvCell, result: counts['إجازة'] }
        : { formula: `COUNTIF(${logRng},"إجازة")`, result: counts['إجازة'] },
      'أيام الإجازات المؤكدة ببيانات موقع سليمة (بورقة كشف الإجازات)',
      'إجازة',
    ],
    [
      7,
      'أيام للمراجعة (انقطاع GPS نهارًا)',
      concise
        ? counts['مراجعة (انقطاع GPS)']
        : { formula: `COUNTIF(${logRng},"مراجعة (انقطاع GPS)")`, result: counts['مراجعة (انقطاع GPS)'] },
      'أيام لم يسجّل الهاتف بها إشارات موقع كافية نهارًا — مفصولة للمراجعة',
      'مراجعة (انقطاع GPS)',
    ],
    [
      8,
      'عطلات رسمية',
      concise
        ? counts['عطلة رسمية']
        : { formula: `COUNTIF(${logRng},"عطلة رسمية")`, result: counts['عطلة رسمية'] },
      'العطلات الرسمية المعتمدة والمُرحّلة خلال الفترة',
      'عطلة رسمية',
    ],
    [
      9,
      `عطلات أسبوعية (${weekendNames} بدون تكليف)`,
      concise
        ? counts['عطلة أسبوعية']
        : { formula: `COUNTIF(${logRng},"عطلة أسبوعية")`, result: counts['عطلة أسبوعية'] },
      'عطلة نهاية الأسبوع الاعتيادية',
      'عطلة أسبوعية',
    ],
  ];

  let rIdx = 6;
  for (const [num, label, val, desc, stKey] of sumRows) {
    wsSum.getRow(rIdx).height = 25;
    const st = STATUS_STYLE[stKey];
    const rowBg = num % 2 === 0 ? COLORS.zebra : COLORS.white;
    const vals = [num, label, val, desc];
    vals.forEach((v, idx) => {
      const cell = wsSum.getCell(rIdx, idx + 1);
      cell.value = v;
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx === 1 ? st.bg : rowBg } };
      cell.font =
        idx === 1
          ? { name: 'Calibri', size: 11, bold: st.bold, color: { argb: st.fg } }
          : { name: 'Calibri', size: 11, bold: idx === 2, color: { argb: COLORS.text } };
      cell.alignment = { horizontal: idx === 0 || idx === 2 ? 'center' : 'right', vertical: 'center', wrapText: true };
      if (idx === 2) cell.numFmt = '0';
    });
    rIdx++;
  }

  const subtotals = [
    [
      'إجمالي أيام العمل الفعلية (حضور + مأموريات)',
      { formula: 'SUM(C6:C10)', result: workTotal },
      'تشمل أيام الحضور بالمقر الرئيسي والمأموريات الخارجية ومأموريات العطلة الأسبوعية',
      false,
    ],
    [
      'إجمالي أيام الإجازات والمراجعة والعطلات',
      { formula: 'SUM(C11:C14)', result: nonWorkTotal },
      'تشمل الإجازات المؤكدة وأيام مراجعة الـ GPS والعطلات الرسمية والأسبوعية',
      false,
    ],
    [
      'الإجمالي الكلي لأيام الفترة',
      { formula: 'SUM(C6:C14)', result: grandTotal },
      `مطابق لعدد الأيام الكلي من ${startStr} حتى ${endStr}`,
      true,
    ],
  ];
  for (const [lbl, fml, dsc, isGrand] of subtotals) {
    wsSum.getRow(rIdx).height = 32;
    wsSum.mergeCells(rIdx, 1, rIdx, 2);
    wsSum.getCell(rIdx, 1).value = lbl;
    wsSum.getCell(rIdx, 3).value = fml;
    wsSum.getCell(rIdx, 4).value = dsc;
    for (let c = 1; c <= 4; c++) {
      const cell = wsSum.getCell(rIdx, c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isGrand ? COLORS.navy : COLORS.totalBg } };
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: isGrand ? COLORS.white : COLORS.navy } };
      cell.border = MED_BORDER;
      cell.alignment = { horizontal: c === 3 ? 'center' : 'right', vertical: 'center', wrapText: true };
      if (c === 3) cell.numFmt = '0';
    }
    rIdx++;
  }

  // Section 2: Compensatory Off Settlement
  rIdx++;
  wsSum.mergeCells(rIdx, 1, rIdx, 4);
  wsSum.getCell(rIdx, 1).value = 'ثانيًا: تسوية صافي الإجازات (بعد احتساب بدل الراحة لمأموريات العطلة الأسبوعية)';
  wsSum.getCell(rIdx, 1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: COLORS.navy } };
  wsSum.getCell(rIdx, 1).alignment = { horizontal: 'right', vertical: 'center' };
  wsSum.getRow(rIdx).height = 28;
  rIdx++;

  const settleStart = rIdx;
  const wkndCount = counts['مأمورية (عطلة أسبوعية)'];
  const deductCompOff = cfg.report_options?.deduct_weekend_missions_as_comp_off !== false;
  const settleRows = [
    [
      'إجمالي أيام الإجازات المؤكدة',
      { formula: 'C11', result: counts['إجازة'] },
      'من إحصاء الفترة أعلاه (بعد استبعاد العطلات الرسمية وأيام انقطاع الـ GPS)',
      false,
    ],
    [
      '(-) رصيد بدل راحة مقابل مأموريات العطلة الأسبوعية',
      deductCompOff ? { formula: 'C10', result: compOff } : 0,
      deductCompOff
        ? `تشمل (${fridayMissions.length}) مأمورية يوم جمعة و(${Math.max(0, wkndCount - fridayMissions.length)}) مأموريات عطلة أخرى`
        : 'مُعطّل من إعدادات التقرير',
      false,
    ],
    [
      'صافي أيام الإجازات المستحقة الخصم بعد التسوية',
      { formula: `C${settleStart}-C${settleStart + 1}`, result: netLeaves },
      'الرصيد الصافي المقترح خصمه بعد مقاصة أيام بدل الراحة',
      true,
    ],
  ];
  for (const [lbl, fml, dsc, isNet] of settleRows) {
    wsSum.getRow(rIdx).height = 28;
    wsSum.mergeCells(rIdx, 1, rIdx, 2);
    wsSum.getCell(rIdx, 1).value = lbl;
    wsSum.getCell(rIdx, 3).value = fml;
    wsSum.getCell(rIdx, 4).value = dsc;
    for (let c = 1; c <= 4; c++) {
      const cell = wsSum.getCell(rIdx, c);
      cell.border = isNet ? MED_BORDER : THIN_BORDER;
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isNet ? COLORS.teal : c <= 2 ? COLORS.cardBg : COLORS.white },
      };
      cell.font = {
        name: 'Calibri',
        size: 11,
        bold: isNet || c <= 3,
        color: { argb: isNet ? COLORS.white : COLORS.text },
      };
      cell.alignment = { horizontal: c === 3 ? 'center' : 'right', vertical: 'center', wrapText: true };
      if (c === 3) cell.numFmt = '0';
    }
    rIdx++;
  }

  // --- Sheet 2: السجل اليومي الكامل (full mode only) ---
  if (!concise) {
    const wsLog = setupSheet(
      wb,
      'السجل اليومي الكامل',
      'السجل اليومي الكامل للحضور والمأموريات والإجازات',
      [empTag, `الفترة من ${startStr} إلى ${endStr}`, 'شامل كافة أيام العمل والإجازات والمراجعة والعطلات']
        .filter(Boolean)
        .join('  |  '),
      [6, 15, 13, 26, 48, 50],
      5
    );
    wsLog.mergeCells('A4:F4');
    wsLog.getCell('A4').value = 'ملاحظة: يمكنك استخدام أزرار التصفية (Filter) في الصف التالي لعرض الإجازات أو المأموريات فقط.';
    wsLog.getCell('A4').font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
    wsLog.getCell('A4').alignment = { horizontal: 'right', vertical: 'center' };
    wsLog.getRow(4).height = 22;

    styleHeaderRow(wsLog, 5, ['م', 'التاريخ', 'اليوم', 'الحالة', 'مقر العمل / الجهة', 'ملاحظات وتوضيحات']);
    records.forEach((rec, i) => {
      const r = 6 + i;
      wsLog.getRow(r).height = 24;
      const bg = i % 2 === 1 ? COLORS.zebra : COLORS.white;
      const st = STATUS_STYLE[rec.status] || STATUS_STYLE['عطلة أسبوعية'];
      const vals = [rec.idx, rec.dateStr, rec.day, rec.status, rec.location, rec.note];
      vals.forEach((v, cIdx) => {
        const cell = wsLog.getCell(r, cIdx + 1);
        cell.value = v;
        cell.border = THIN_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cIdx === 3 ? st.bg : bg } };
        cell.font =
          cIdx === 3
            ? { name: 'Calibri', size: 11, bold: st.bold, color: { argb: st.fg } }
            : { name: 'Calibri', size: 11, bold: cIdx < 2, color: { argb: COLORS.text } };
        cell.alignment = { horizontal: cIdx <= 3 ? 'center' : 'right', vertical: 'center', wrapText: true };
      });
    });
    wsLog.autoFilter = `A5:F${5 + records.length}`;
  }

  // --- Sheet 3: كشف الإجازات ---
  const wsLv = setupSheet(
    wb,
    'كشف الإجازات',
    'كشف أيام الإجازات المؤكدة (للـ HR)',
    [empTag, `الفترة من ${startStr} إلى ${endStr}`, 'مستثنى منها العطلات الأسبوعية والعطلات الرسمية وأيام انقطاع الـ GPS']
      .filter(Boolean)
      .join('  |  '),
    [6, 16, 14, 24, 52],
    5
  );
  wsLv.mergeCells('A4:E4');
  wsLv.getCell('A4').value = `ملاحظة: مستثنى العطلات الأسبوعية و(${counts['عطلة رسمية']}) عطلات رسمية، كما فُصلت (${gpsReviewRecs.length}) أيام بانقطاع GPS نهارًا للمراجعة.`;
  wsLv.getCell('A4').font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
  wsLv.getCell('A4').alignment = { horizontal: 'right', vertical: 'center' };
  wsLv.getRow(4).height = 22;

  styleHeaderRow(wsLv, 5, ['م', 'التاريخ', 'اليوم', 'التصنيف', 'البيان / التوضيح']);
  leaveRecs.forEach((rec, i) => {
    const r = 6 + i;
    wsLv.getRow(r).height = 24;
    const bg = i % 2 === 1 ? COLORS.zebra : COLORS.white;
    const st = STATUS_STYLE['إجازة'];
    const vals = [i + 1, rec.dateStr, rec.day, 'إجازة', rec.note];
    vals.forEach((v, cIdx) => {
      const cell = wsLv.getCell(r, cIdx + 1);
      cell.value = v;
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cIdx === 3 ? st.bg : bg } };
      cell.font =
        cIdx === 3
          ? { name: 'Calibri', size: 11, bold: true, color: { argb: st.fg } }
          : { name: 'Calibri', size: 11, bold: cIdx < 2, color: { argb: COLORS.text } };
      cell.alignment = { horizontal: cIdx <= 3 ? 'center' : 'right', vertical: 'center', wrapText: true };
    });
  });

  const trLv = 6 + leaveRecs.length;
  wsLv.getRow(trLv).height = 28;
  wsLv.mergeCells(trLv, 1, trLv, 3);
  wsLv.getCell(trLv, 1).value = 'إجمالي أيام الإجازات المؤكدة';
  wsLv.getCell(trLv, 4).value = leaveRecs.length ? { formula: `COUNTA(B6:B${trLv - 1})`, result: leaveRecs.length } : 0;
  wsLv.getCell(trLv, 5).value = `صافي الخصم بعد بدل الراحة = ${netLeaves} يومًا (في الملخص التنفيذي)`;
  for (let c = 1; c <= 5; c++) {
    const cell = wsLv.getCell(trLv, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.white } };
    cell.border = MED_BORDER;
    cell.alignment = { horizontal: c === 1 || c === 4 ? 'center' : 'right', vertical: 'center', wrapText: true };
    if (c === 4) cell.numFmt = '0';
  }

  if (gpsReviewRecs.length) {
    let gr = trLv + 2;
    wsLv.mergeCells(gr, 1, gr, 5);
    wsLv.getCell(gr, 1).value = 'أيام للمراجعة بسبب انقطاع إشارات الـ GPS نهارًا (غير مضافة لإجمالي الإجازات أعلاه)';
    wsLv.getCell(gr, 1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: COLORS.navy } };
    wsLv.getCell(gr, 1).alignment = { horizontal: 'right', vertical: 'center' };
    wsLv.getRow(gr).height = 26;
    gr++;
    styleHeaderRow(wsLv, gr, ['م', 'التاريخ', 'اليوم', 'التصنيف', 'البيان / التوضيح']);
    const grStart = gr + 1;
    gr++;
    const stGps = STATUS_STYLE['مراجعة (انقطاع GPS)'];
    gpsReviewRecs.forEach((rec, i) => {
      wsLv.getRow(gr).height = 24;
      const bg = i % 2 === 1 ? COLORS.zebra : COLORS.white;
      [i + 1, rec.dateStr, rec.day, rec.status, rec.note].forEach((v, cIdx) => {
        const cell = wsLv.getCell(gr, cIdx + 1);
        cell.value = v;
        cell.border = THIN_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cIdx === 3 ? stGps.bg : bg } };
        cell.font =
          cIdx === 3
            ? { name: 'Calibri', size: 11, bold: true, color: { argb: stGps.fg } }
            : { name: 'Calibri', size: 11, bold: cIdx < 2, color: { argb: COLORS.text } };
        cell.alignment = { horizontal: cIdx <= 3 ? 'center' : 'right', vertical: 'center', wrapText: true };
      });
      gr++;
    });
    wsLv.getRow(gr).height = 26;
    wsLv.mergeCells(gr, 1, gr, 3);
    wsLv.getCell(gr, 1).value = 'إجمالي أيام مراجعة الـ GPS';
    wsLv.getCell(gr, 4).value = { formula: `COUNTA(B${grStart}:B${gr - 1})`, result: gpsReviewRecs.length };
    wsLv.getCell(gr, 5).value = 'يُرجى التحقق من سجل الحضور/البصمة لهذه الأيام قبل اعتمادها';
    for (let c = 1; c <= 5; c++) {
      const cell = wsLv.getCell(gr, c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.totalBg } };
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.navy } };
      cell.border = MED_BORDER;
      cell.alignment = { horizontal: c === 1 || c === 4 ? 'center' : 'right', vertical: 'center', wrapText: true };
      if (c === 4) cell.numFmt = '0';
    }
  }

  // --- Sheet 4: كشف المأموريات ---
  const wsMs = setupSheet(
    wb,
    'كشف المأموريات',
    'كشف المأموريات والتكليفات الخارجية',
    [empTag, `الفترة من ${startStr} إلى ${endStr}`, 'تشمل مأموريات أيام العمل والعطلات الأسبوعية (بدل الراحة)']
      .filter(Boolean)
      .join('  |  '),
    [6, 16, 14, 26, 56, 46],
    5
  );
  wsMs.mergeCells('A4:F4');
  wsMs.getCell('A4').value = 'يشمل هذا الكشف جميع المأموريات الكاملة، والمأموريات المشتركة مع المقر الرئيسي، ومأموريات العطلة الأسبوعية.';
  wsMs.getCell('A4').font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
  wsMs.getCell('A4').alignment = { horizontal: 'right', vertical: 'center' };
  wsMs.getRow(4).height = 22;

  styleHeaderRow(wsMs, 5, ['م', 'التاريخ', 'اليوم', 'نوع المأمورية', 'الجهة / الفرع', 'ملاحظات للـ HR']);
  missionRecs.forEach((rec, i) => {
    const r = 6 + i;
    wsMs.getRow(r).height = rec.location.length > 46 ? 30 : 24;
    const bg = i % 2 === 1 ? COLORS.zebra : COLORS.white;
    const st = STATUS_STYLE[rec.status] || STATUS_STYLE['مأمورية'];
    [i + 1, rec.dateStr, rec.day, rec.status, rec.location, rec.note].forEach((v, cIdx) => {
      const cell = wsMs.getCell(r, cIdx + 1);
      cell.value = v;
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cIdx === 3 ? st.bg : bg } };
      cell.font =
        cIdx === 3
          ? { name: 'Calibri', size: 11, bold: true, color: { argb: st.fg } }
          : { name: 'Calibri', size: 11, bold: cIdx < 2, color: { argb: COLORS.text } };
      cell.alignment = { horizontal: cIdx <= 3 ? 'center' : 'right', vertical: 'center', wrapText: true };
    });
  });

  const trMs = 6 + missionRecs.length;
  wsMs.getRow(trMs).height = 28;
  wsMs.mergeCells(trMs, 1, trMs, 3);
  wsMs.mergeCells(trMs, 5, trMs, 6);
  wsMs.getCell(trMs, 1).value = 'إجمالي أيام المأموريات';
  wsMs.getCell(trMs, 4).value = missionRecs.length ? { formula: `COUNTA(B6:B${trMs - 1})`, result: missionRecs.length } : 0;
  wsMs.getCell(trMs, 5).value = `التفصيل: ${counts['مأمورية']} مأموريات كاملة + ${counts['حضور + مأمورية']} حضور ومأمورية + ${counts['مأمورية (عطلة أسبوعية)']} مأموريات عطلة أسبوعية`;
  for (let c = 1; c <= 6; c++) {
    const cell = wsMs.getCell(trMs, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.white } };
    cell.border = MED_BORDER;
    cell.alignment = { horizontal: c === 1 || c === 4 ? 'center' : 'right', vertical: 'center', wrapText: true };
    if (c === 4) cell.numFmt = '0';
  }

  // --- Sheet 5: إحصاء الفروع ---
  const wsBr = setupSheet(
    wb,
    'إحصاء الفروع',
    'إحصاء المأموريات حسب الفرع والموقع',
    [empTag, `الفترة من ${startStr} إلى ${endStr}`, 'محسوب تلقائيًا من ورقة كشف المأموريات'].filter(Boolean).join('  |  '),
    [6, 46, 18, 18, 20, 32],
    5
  );
  wsBr.mergeCells('A4:F4');
  wsBr.getCell('A4').value = 'ملاحظة: قد يزيد مجموع زيارات الفروع عن عدد أيام المأموريات لأن اليوم الواحد قد يتضمن زيارة أكثر من فرع.';
  wsBr.getCell('A4').font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
  wsBr.getCell('A4').alignment = { horizontal: 'right', vertical: 'center' };
  wsBr.getRow(4).height = 22;

  styleHeaderRow(wsBr, 5, ['م', 'الفرع / الموقع', 'إجمالي الزيارات', 'أيام العمل', 'العطلة الأسبوعية', 'أحدث تاريخ زيارة']);
  const msLocRng = missionRecs.length ? `'كشف المأموريات'!$E$6:$E$${5 + missionRecs.length}` : null;
  const msTypeRng = missionRecs.length ? `'كشف المأموريات'!$D$6:$D$${5 + missionRecs.length}` : null;

  branchStats.forEach((b, i) => {
    const r = 6 + i;
    wsBr.getRow(r).height = 24;
    const bg = i % 2 === 1 ? COLORS.zebra : COLORS.white;
    const vals = [
      i + 1,
      b.name,
      msLocRng ? { formula: `COUNTIF(${msLocRng},"*${b.name}*")`, result: b.total } : 0,
      msLocRng ? { formula: `COUNTIFS(${msLocRng},"*${b.name}*",${msTypeRng},"<>مأمورية (عطلة أسبوعية)")`, result: b.work } : 0,
      msLocRng ? { formula: `COUNTIFS(${msLocRng},"*${b.name}*",${msTypeRng},"مأمورية (عطلة أسبوعية)")`, result: b.wknd } : 0,
      b.lastDate,
    ];
    vals.forEach((v, cIdx) => {
      const cell = wsBr.getCell(r, cIdx + 1);
      cell.value = v;
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cIdx === 2 && b.total > 0 ? 'FFDBEAFE' : bg } };
      cell.font =
        cIdx === 2 && b.total > 0
          ? { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF1E40AF' } }
          : { name: 'Calibri', size: 11, bold: cIdx === 0, color: { argb: COLORS.text } };
      cell.alignment = { horizontal: cIdx === 1 ? 'right' : 'center', vertical: 'center', wrapText: true };
      if (cIdx >= 2 && cIdx <= 4) cell.numFmt = '0';
    });
  });

  const trBr = 6 + branchStats.length;
  wsBr.getRow(trBr).height = 28;
  wsBr.mergeCells(trBr, 1, trBr, 2);
  wsBr.getCell(trBr, 1).value = 'إجمالي زيارات الفروع والمواقع';
  wsBr.getCell(trBr, 3).value = branchStats.length ? { formula: `SUM(C6:C${trBr - 1})`, result: branchStats.reduce((a, b) => a + b.total, 0) } : 0;
  wsBr.getCell(trBr, 4).value = branchStats.length ? { formula: `SUM(D6:D${trBr - 1})`, result: branchStats.reduce((a, b) => a + b.work, 0) } : 0;
  wsBr.getCell(trBr, 5).value = branchStats.length ? { formula: `SUM(E6:E${trBr - 1})`, result: branchStats.reduce((a, b) => a + b.wknd, 0) } : 0;
  wsBr.getCell(trBr, 6).value = `أيام المأموريات الفريدة: ${missionRecs.length} يومًا`;
  for (let c = 1; c <= 6; c++) {
    const cell = wsBr.getCell(trBr, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.white } };
    cell.border = MED_BORDER;
    cell.alignment = { horizontal: c === 1 || c === 6 ? 'right' : 'center', vertical: 'center', wrapText: true };
    if (c >= 3 && c <= 5) cell.numFmt = '0';
  }

  const rawBuffer = await wb.xlsx.writeBuffer();
  // Patch ExcelJS bug: it omits <v>0</v> for formula cells whose cached numeric result is 0
  const zip = await JSZip.loadAsync(rawBuffer);
  const sheetFiles = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f));
  for (const sf of sheetFiles) {
    const xml = await zip.files[sf].async('string');
    const patched = xml.replace(/(<f(?:\s[^>]*)?>[\s\S]*?<\/f>)<\/c>/g, '$1<v>0</v></c>');
    if (patched !== xml) zip.file(sf, patched);
  }
  const buffer = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const empPart = sanitizeFilenamePart(cfg.employee?.name);
  const prefix = empPart ? `تقرير_الحضور_${empPart}` : 'تقرير_الحضور_والإجازات';
  const filename = concise
    ? `${prefix}_${startStr}_إلى_${endStr}_مختصر.xlsx`
    : `${prefix}_${startStr}_إلى_${endStr}_كامل.xlsx`;

  return { buffer, filename };
}

export async function exportHrExcel(records, summary, cfg, { concise = true } = {}) {
  const { buffer, filename } = await buildHrWorkbookBuffer(records, summary, cfg, { concise });
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}

export function buildWhatsAppSummary(records, summary, cfg) {
  const startStr = records[0]?.dateStr || '';
  const endStr = records[records.length - 1]?.dateStr || '';
  const empTag = formatEmployeeTag(cfg);
  const mainOffice = getMainOffice(cfg);
  const mainLabel = mainOffice ? `حضور بالمقر الرئيسي (${mainOffice.name})` : 'حضور بالمقر الرئيسي';
  const { counts, workTotal, leaveRecs, gpsReviewRecs, missionRecs, compOff, netLeaves } = summary;
  const lines = [
    `*ملخص الحضور والمأموريات والإجازات — ${cfg.company}*`,
    ...(empTag ? [empTag] : []),
    `الفترة: ${startStr} إلى ${endStr} (${records.length} يومًا)`,
    '',
    `• إجمالي أيام العمل الفعلية: *${workTotal}* يومًا`,
    `  - ${mainLabel}: ${counts['حضور'] + counts['حضور (يوم جاري)']}`,
    `  - حضور + مأمورية: ${counts['حضور + مأمورية']}`,
    `  - مأموريات خارجية كاملة: ${counts['مأمورية']}`,
    `  - مأموريات العطلة الأسبوعية (بدل راحة): ${counts['مأمورية (عطلة أسبوعية)']}`,
    '',
    `• الإجازات المؤكدة: *${counts['إجازة']}* يومًا`,
    `• (-) بدل راحة (مأموريات العطلة): *${compOff}* يومًا`,
    `• *صافي الإجازات المستحقة الخصم: ${netLeaves} يومًا*`,
    `• العطلات الرسمية المستبعدة: ${counts['عطلة رسمية']} يومًا`,
  ];
  if (gpsReviewRecs.length) {
    lines.push(`• أيام للمراجعة (انقطاع GPS): ${gpsReviewRecs.length} (${gpsReviewRecs.map((r) => r.dateStr).join('، ')})`);
  }
  if (leaveRecs.length) {
    lines.push('', `*تواريخ الإجازات المؤكدة (${leaveRecs.length}):*`, leaveRecs.map((r) => `${r.dateStr} (${r.day})`).join(' | '));
  }
  if (missionRecs.length) {
    lines.push('', `*عدد أيام المأموريات:* ${missionRecs.length} يومًا`);
  }
  return lines.join('\n');
}
