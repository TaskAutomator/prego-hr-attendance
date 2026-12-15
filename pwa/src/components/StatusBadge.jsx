import React from 'react';

const CLASSES = {
  'حضور': 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'حضور + مأمورية': 'bg-teal-100 text-teal-800 border-teal-200',
  'حضور (يوم جاري)': 'bg-sky-100 text-sky-800 border-sky-200',
  'مأمورية': 'bg-blue-100 text-blue-800 border-blue-200',
  'مأمورية (عطلة أسبوعية)': 'bg-violet-100 text-violet-800 border-violet-200',
  'إجازة': 'bg-orange-100 text-orange-800 border-orange-200',
  'مراجعة (انقطاع GPS)': 'bg-red-100 text-red-800 border-red-200',
  'عطلة رسمية': 'bg-amber-100 text-amber-800 border-amber-200',
  'عطلة أسبوعية': 'bg-slate-100 text-slate-600 border-slate-200',
};

export default function StatusBadge({ status }) {
  const cls = CLASSES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border whitespace-nowrap ${cls}`}>
      {status}
    </span>
  );
}
