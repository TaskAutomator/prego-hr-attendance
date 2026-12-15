import React, { useState, useEffect } from 'react';
import { X, MapPin, Navigation, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { findNearestWorkLocation, todayIso } from '../utils/timelineEngine';

export default function GpsCheckinModal({ cfg, onLogCheckin, onClose }) {
  const allOptions = (cfg.locations || [])
    .filter((l) => l.active !== false)
    .map((l) => ({ ...l, isMain: l.id === cfg.main_office_id }))
    .sort((a, b) => (a.isMain ? -1 : b.isMain ? 1 : 0));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [coords, setCoords] = useState(null);
  const [matches, setMatches] = useState([]);
  const [selectedId, setSelectedId] = useState(() => cfg.main_office_id || allOptions[0]?.id || '');
  const [dateStr, setDateStr] = useState(todayIso());

  const locate = () => {
    if (!navigator.geolocation) {
      setError('المتصفح لا يدعم تحديد الموقع GPS — يمكنك الاختيار يدويًا بالأسفل.');
      return;
    }
    setLoading(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        setCoords({ lat: latitude, lon: longitude, acc: Math.round(accuracy) });
        const { nearest, all } = findNearestWorkLocation(latitude, longitude, cfg);
        setMatches(all);
        if (nearest) setSelectedId(nearest.id);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        setError(
          err.code === 1
            ? 'تم رفض إذن الموقع — اسمح بالوصول للـ GPS أو اختر الفرع يدويًا بالأسفل.'
            : 'تعذر تحديد الموقع حاليًا — يمكنك اختيار الفرع يدويًا بالأسفل.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  useEffect(() => {
    locate();
  }, []);

  const handleConfirm = () => {
    const chosen = allOptions.find((o) => o.id === selectedId);
    if (!chosen) return;
    onLogCheckin({
      id: `${dateStr}-${chosen.id}-${Date.now()}`,
      dateStr,
      locationId: chosen.id,
      locationName: chosen.name,
      lat: coords?.lat ?? null,
      lon: coords?.lon ?? null,
      timestamp: new Date().toISOString(),
    });
    onClose();
  };

  const displayList = matches.length ? matches : allOptions;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-l from-navy to-teal-900 text-white">
          <div className="flex items-center gap-2">
            <Navigation className="w-5 h-5 text-sky-300" />
            <div>
              <h3 className="font-bold text-base">تسجيل حضور / مأمورية بالـ GPS</h3>
              <p className="text-xs text-slate-200">يقيس المسافة الفعلية لكل فرع ويقارنها بالنطاق المحدد</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/15">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="text-xs">
              {loading ? (
                <span className="flex items-center gap-2 text-navy font-bold">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  جاري قراءة موقعك الحالي...
                </span>
              ) : coords ? (
                <div className="space-y-0.5">
                  <div className="font-bold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" />
                    تم تحديد الموقع (دقة ~{coords.acc}م)
                  </div>
                  <div className="text-slate-500 font-mono text-[11px]" dir="ltr">
                    {coords.lat.toFixed(5)}, {coords.lon.toFixed(5)}
                  </div>
                </div>
              ) : (
                <div className="text-amber-700 flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error || 'اضغط تحديث لقراءة الموقع'}</span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={locate}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-navy hover:bg-slate-100 shrink-0"
            >
              تحديث
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1.5">التاريخ</label>
            <input
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-2">اختر الفرع / المقر لتسجيله</label>
            <div className="max-h-56 overflow-y-auto space-y-1.5 border border-slate-200 rounded-xl p-2 bg-slate-50">
              {displayList.map((loc) => {
                const active = selectedId === loc.id;
                const radius = loc.radius_m || 400;
                const hasDist = typeof loc.dist === 'number';
                const inside = hasDist && loc.dist <= radius;
                const distLabel = hasDist
                  ? loc.dist < 1000
                    ? `${loc.dist} م`
                    : `${(loc.dist / 1000).toFixed(1)} كم`
                  : null;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => setSelectedId(loc.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition border ${
                      active
                        ? 'bg-navy text-white border-navy shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="min-w-0 text-right">
                      <div className="flex items-center gap-1.5 truncate">
                        <MapPin className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`} />
                        <span className="truncate">{loc.name}</span>
                      </div>
                      <div className={`text-[10px] mt-0.5 flex items-center gap-1.5 ${active ? 'text-sky-200' : 'text-slate-400'}`}>
                        <span>نطاق: {radius} م</span>
                        {loc.isMain && <span>• مقر رئيسي</span>}
                      </div>
                    </div>
                    {distLabel && (
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full shrink-0 ${
                          active
                            ? inside
                              ? 'bg-emerald-500 text-white'
                              : 'bg-white/20 text-white'
                            : inside
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {inside ? `داخل النطاق ✓ (${distLabel})` : distLabel}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-100 bg-slate-50">
          <button
            type="button"
            disabled={!selectedId}
            onClick={handleConfirm}
            className="w-full bg-emerald-600 text-white py-3 rounded-xl font-bold text-sm hover:bg-emerald-700 transition shadow-sm disabled:opacity-50"
          >
            تأكيد التسجيل لهذا اليوم
          </button>
        </div>
      </div>
    </div>
  );
}
