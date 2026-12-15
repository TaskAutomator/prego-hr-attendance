import React, { useState } from 'react';
import { X, RotateCcw, Check } from 'lucide-react';
import { getMainOffice } from '../utils/timelineEngine';

const STATUS_OPTIONS = [
  'حضور',
  'مأمورية',
  'حضور + مأمورية',
  'مأمورية (عطلة أسبوعية)',
  'إجازة',
  'عطلة رسمية',
  'عطلة أسبوعية',
];

export default function EditDayModal({ record, cfg, onSave, onReset, onClose }) {
  const [status, setStatus] = useState(record.status === 'مراجعة (انقطاع GPS)' ? 'إجازة' : record.status);
  const [selectedLocs, setSelectedLocs] = useState(() => {
    if (!record.location || record.location === '—') return [];
    return record.location.split(' + ').map((s) => s.trim()).filter(Boolean);
  });
  const [note, setNote] = useState(record.note || '');

  const mainOffice = getMainOffice(cfg);
  const activeLocations = (cfg.locations || [])
    .filter((l) => l.active !== false)
    .sort((a, b) => (a.id === cfg.main_office_id ? -1 : b.id === cfg.main_office_id ? 1 : 0));

  const toggleLoc = (name) => {
    setSelectedLocs((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  };

  const needsLocation = status.includes('حضور') || status.includes('مأمورية');

  const handleSave = () => {
    let locStr = '—';
    if (needsLocation) {
      if (selectedLocs.length > 0) {
        locStr = selectedLocs.join(' + ');
      } else if (status === 'حضور') {
        locStr = mainOffice?.name || activeLocations[0]?.name || 'المقر الرئيسي';
      }
    }
    const defaultNote =
      status === 'إجازة'
        ? 'يوم إجازة (تعديل يدوي)'
        : status === 'عطلة رسمية'
        ? 'عطلة رسمية معتمدة'
        : status === 'مأمورية (عطلة أسبوعية)'
        ? 'تكليف عمل / مأمورية خلال العطلة الأسبوعية (يستحق بدل راحة)'
        : status.includes('مأمورية')
        ? 'مأمورية عمل (تعديل يدوي)'
        : 'يوم عمل بالمقر الرئيسي';

    onSave(record.dateStr, {
      status,
      location: locStr,
      note: note.trim() || defaultNote,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-navy text-white">
          <div>
            <h3 className="font-bold text-base">تعديل يوم {record.dateStr}</h3>
            <p className="text-xs text-slate-200">{record.day} — الحالة الحالية: {record.status}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/15">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-2">اختر الحالة الجديدة</label>
            <div className="grid grid-cols-2 gap-2">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setStatus(opt)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border text-right transition ${
                    status === opt
                      ? 'bg-navy text-white border-navy shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {needsLocation && (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-2">الجهة / الفرع (يمكن اختيار أكثر من فرع)</label>
              <div className="max-h-44 overflow-y-auto space-y-1.5 border border-slate-200 rounded-xl p-2 bg-slate-50">
                {activeLocations.map((loc) => {
                  const active = selectedLocs.includes(loc.name);
                  const isMain = loc.id === cfg.main_office_id;
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => toggleLoc(loc.name)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition ${
                        active ? 'bg-blue-50 text-blue-900 border border-blue-200' : 'bg-white text-slate-700 border border-transparent'
                      }`}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        <span className="truncate">{loc.name}</span>
                        {isMain && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 font-bold shrink-0">
                            مقر رئيسي
                          </span>
                        )}
                      </span>
                      {active && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1.5">ملاحظة للـ HR (اختياري — بدون ذكر ساعات)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثال: زيارة فرع أو مأمورية..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-navy/30"
            />
          </div>
        </div>

        <div className="p-4 border-t border-slate-100 flex items-center gap-2 bg-slate-50">
          <button
            type="button"
            onClick={handleSave}
            className="flex-1 bg-navy text-white py-2.5 rounded-xl font-bold text-sm hover:bg-navy-dark transition"
          >
            حفظ التعديل
          </button>
          {record.isManual && (
            <button
              type="button"
              onClick={() => onReset(record.dateStr)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 font-bold text-xs flex items-center gap-1 hover:bg-slate-100"
              title="العودة للتصنيف التلقائي"
            >
              <RotateCcw className="w-4 h-4" />
              تلقائي
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
