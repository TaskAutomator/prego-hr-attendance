import React, { useState, useMemo } from 'react';
import {
  X,
  MapPin,
  Clock,
  ExternalLink,
  Home,
  Building2,
  Shield,
  PlusCircle,
  EyeOff,
  Edit3,
  Radio,
  Calendar,
  Search,
  Crosshair,
  Loader2,
  ArrowLeft,
} from 'lucide-react';
import {
  getDayStops,
  searchVisitsByPlace,
  parseCoordsOrUrl,
  AR_DAYS_JS,
} from '../utils/timelineEngine';
import StatusBadge from './StatusBadge';

const CATEGORY_STYLE = {
  main: { badge: 'bg-teal-100 text-teal-800 border-teal-200', dot: 'bg-teal-600' },
  branch: { badge: 'bg-blue-100 text-blue-800 border-blue-200', dot: 'bg-blue-600' },
  home: { badge: 'bg-slate-200 text-slate-700 border-slate-300', dot: 'bg-slate-500' },
  excluded: { badge: 'bg-amber-100 text-amber-800 border-amber-200', dot: 'bg-amber-500' },
  unknown: { badge: 'bg-violet-100 text-violet-900 border-violet-200', dot: 'bg-violet-600' },
};

function formatDist(m) {
  if (typeof m !== 'number') return '';
  return m < 1000 ? `${m} م` : `${(m / 1000).toFixed(1)} كم`;
}

export default function DayRouteModal({
  initialDate,
  initialMode = 'day', // 'day' | 'place'
  compactTimeline,
  cfg,
  checkins,
  records,
  onQuickAddBranch,
  onQuickAddExclusion,
  onOpenEditDay,
  onClose,
}) {
  const [mode, setMode] = useState(initialMode);
  const [dateStr, setDateStr] = useState(initialDate);

  // Reverse place search state ("متى زرت مكانًا؟")
  const [placeInput, setPlaceInput] = useState('');
  const [selectedLocId, setSelectedLocId] = useState('');
  const [searchRadius, setSearchRadius] = useState(500);
  const [locating, setLocating] = useState(false);
  const [geoErr, setGeoErr] = useState('');

  const activeLocations = useMemo(() => (cfg.locations || []).filter((l) => l.active !== false), [cfg.locations]);

  const dayRecord = useMemo(() => records.find((r) => r.dateStr === dateStr) || null, [records, dateStr]);
  const dayData = useMemo(
    () => (dateStr ? getDayStops(compactTimeline, cfg, dateStr, checkins) : { stops: [], workGpsPts: 0, hasTimeline: false }),
    [compactTimeline, cfg, dateStr, checkins]
  );

  const arDayName = useMemo(() => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return AR_DAYS_JS[dt.getUTCDay()] || '';
  }, [dateStr]);

  const parsedTarget = useMemo(() => {
    if (selectedLocId) {
      const loc = activeLocations.find((l) => l.id === selectedLocId);
      if (loc) return { lat: loc.lat, lon: loc.lon, label: loc.name, defaultRadius: loc.radius_m || 500 };
    }
    const pt = parseCoordsOrUrl(placeInput);
    if (pt) return { lat: pt[0], lon: pt[1], label: `${pt[0].toFixed(5)}, ${pt[1].toFixed(5)}` };
    return null;
  }, [selectedLocId, activeLocations, placeInput]);

  const placeSearchResult = useMemo(() => {
    if (!parsedTarget) return null;
    return searchVisitsByPlace(compactTimeline, parsedTarget.lat, parsedTarget.lon, searchRadius, checkins, cfg);
  }, [compactTimeline, parsedTarget, searchRadius, checkins, cfg]);

  const handleUseMyGps = () => {
    if (!navigator.geolocation) {
      setGeoErr('المتصفح لا يدعم قراءة الـ GPS');
      return;
    }
    setLocating(true);
    setGeoErr('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        setSelectedLocId('');
        setPlaceInput(`${lat}, ${lon}`);
        setLocating(false);
      },
      () => {
        setLocating(false);
        setGeoErr('تعذر تحديد موقعك — الصق رابط خرائط جوجل أو اختر فرعًا من القائمة');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleAddAsBranch = (stop) => {
    const name = window.prompt(
      'اكتب اسم الفرع / مقر العمل لهذا الموقع:',
      stop.nearestBranch ? `فرع قرب ${stop.nearestBranch.name}` : 'فرع عمل جديد'
    );
    if (!name || !name.trim()) return;
    onQuickAddBranch({ name: name.trim(), lat: stop.lat, lon: stop.lon, radius_m: 400 });
  };

  const handleAddAsExclusion = (stop) => {
    const name = window.prompt('اكتب وصف المكان الشخصي لاستبعاده (محلي فقط — لا يظهر للـ HR):', 'مكان شخصي / عائلي');
    if (!name || !name.trim()) return;
    onQuickAddExclusion({ name: name.trim(), lat: stop.lat, lon: stop.lon, radius_m: 350 });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-gradient-to-l from-navy to-slate-800 text-white">
          <div className="min-w-0">
            <h3 className="font-extrabold text-base flex items-center gap-2">
              <MapPin className="w-5 h-5 text-sky-300 shrink-0" />
              مستكشف التحركات الخاص
            </h3>
            <p className="text-[11px] text-sky-200 mt-0.5">
              بحث محلي داخل خزنتك المشفّرة فقط (لا يُصدّر للـ HR)
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/15 shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-4 pt-3 pb-2 bg-slate-50 border-b border-slate-200">
          <div className="grid grid-cols-2 bg-slate-200/80 p-1 rounded-2xl gap-1">
            <button
              type="button"
              onClick={() => setMode('day')}
              className={`py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                mode === 'day' ? 'bg-navy text-white shadow-xs' : 'text-slate-600 hover:text-navy'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              أين كنت يوم...؟
            </button>
            <button
              type="button"
              onClick={() => setMode('place')}
              className={`py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                mode === 'place' ? 'bg-navy text-white shadow-xs' : 'text-slate-600 hover:text-navy'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              متى زرت مكانًا؟
            </button>
          </div>
        </div>

        {/* MODE 1: DAY ROUTE ("أين كنت يوم...؟") */}
        {mode === 'day' && (
          <>
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 flex-1 bg-white border border-slate-200 rounded-xl px-3 py-1.5">
                  <Calendar className="w-4 h-4 text-navy shrink-0" />
                  <input
                    type="date"
                    value={dateStr}
                    onChange={(e) => setDateStr(e.target.value)}
                    className="flex-1 text-xs font-bold bg-transparent focus:outline-none"
                  />
                  <span className="text-[11px] font-bold text-slate-400">{arDayName}</span>
                </div>
                {dayRecord && (
                  <button
                    type="button"
                    onClick={() => onOpenEditDay(dayRecord)}
                    className="px-3 py-2 rounded-xl bg-navy text-white text-xs font-bold flex items-center gap-1 shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    تعديل اليوم
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-bold">التصنيف:</span>
                  {dayRecord ? <StatusBadge status={dayRecord.status} /> : <span className="text-slate-400">خارج نطاق التقرير الحالي</span>}
                </div>
                <div className="flex items-center gap-1 text-slate-600 font-bold">
                  <Radio
                    className={`w-3.5 h-3.5 ${
                      dayData.workGpsPts >= (cfg.thresholds?.min_workday_gps_points_09_18 ?? 3)
                        ? 'text-emerald-600'
                        : 'text-red-500'
                    }`}
                  />
                  <span>إشارات GPS نهارًا: {dayData.workGpsPts}</span>
                </div>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1">
              {!dayData.hasTimeline && dayData.stops.length === 0 ? (
                <div className="text-center py-8 space-y-2">
                  <MapPin className="w-10 h-10 text-slate-300 mx-auto" />
                  <div className="text-sm font-bold text-slate-600">لم يتم استيراد ملف المخطط الزمني بعد</div>
                  <p className="text-xs text-slate-400">
                    ارفع ملف `Timeline.json` من الشاشة الرئيسية لتتمكن من رؤية خط سيرك التفصيلي في أي يوم.
                  </p>
                </div>
              ) : dayData.stops.length === 0 ? (
                <div className="text-center py-8 space-y-2 bg-slate-50 rounded-2xl border border-dashed border-slate-200 p-4">
                  <Clock className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="text-sm font-bold text-slate-700">لا توجد وقفات مسجّلة في هذا اليوم</div>
                  <p className="text-xs text-slate-500">
                    {dayData.workGpsPts < (cfg.thresholds?.min_workday_gps_points_09_18 ?? 3)
                      ? 'يبدو أن الـ GPS أو المخطط الزمني لم يكن يسجّل في هذا اليوم.'
                      : 'لم يسجّل الهاتف وقفات طويلة (Visits) في هذا التاريخ.'}
                  </p>
                </div>
              ) : (
                <div className="relative pr-4 space-y-3 before:content-[''] before:absolute before:right-1.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                  {dayData.stops.map((stop) => {
                    const st = CATEGORY_STYLE[stop.category] || CATEGORY_STYLE.unknown;
                    return (
                      <div key={stop.id} className="relative bg-slate-50 rounded-2xl border border-slate-200 p-3 space-y-2">
                        <span className={`absolute -right-[15px] top-4 w-3 h-3 rounded-full ring-4 ring-white ${st.dot}`} />

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-navy font-mono" dir="ltr">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            <span>{stop.endTime ? `${stop.startTime} → ${stop.endTime}` : stop.startTime}</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold border ${st.badge}`}>
                            {stop.durationLabel}
                          </span>
                        </div>

                        <div className="flex items-start gap-1.5">
                          {stop.category === 'home' ? (
                            <Home className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                          ) : stop.category === 'main' || stop.category === 'branch' ? (
                            <Building2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                          ) : (
                            <MapPin className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-slate-900">{stop.label}</div>
                            {stop.lat != null && stop.lon != null && (
                              <div className="text-[10px] text-slate-400 font-mono" dir="ltr">
                                {stop.lat.toFixed(5)}, {stop.lon.toFixed(5)}
                                {stop.matchedDist != null ? ` • داخل نطاق ${stop.matchedRadius}م (${stop.matchedDist}م)` : ''}
                              </div>
                            )}
                            {stop.category === 'unknown' && stop.nearestBranch && (
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                أقرب فرع: <strong>{stop.nearestBranch.name}</strong> (يبعد {formatDist(stop.nearestBranch.dist)} — النطاق {stop.nearestBranch.radius_m}م)
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {stop.mapsUrl && (
                            <a
                              href={stop.mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 text-navy font-bold text-[11px] flex items-center gap-1 hover:bg-slate-100"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              افتح على خرائط جوجل
                            </a>
                          )}
                          {stop.category === 'unknown' && stop.lat != null && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleAddAsBranch(stop)}
                                className="px-2.5 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 font-bold text-[11px] flex items-center gap-1 hover:bg-blue-100"
                              >
                                <PlusCircle className="w-3.5 h-3.5" />
                                اعتباره فرع عمل
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAddAsExclusion(stop)}
                                className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold text-[11px] flex items-center gap-1 hover:bg-amber-100"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                                استبعاد (شخصي)
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* MODE 2: REVERSE PLACE SEARCH ("متى زرت مكانًا؟") */}
        {mode === 'place' && (
          <>
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  اختر فرعًا من القائمة أو الصق رابط خرائط جوجل / إحداثيات لأي مكان
                </label>
                <select
                  value={selectedLocId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedLocId(id);
                    const found = activeLocations.find((l) => l.id === id);
                    if (found) {
                      setPlaceInput(`${found.lat}, ${found.lon}`);
                      setSearchRadius(found.radius_m || 500);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                >
                  <option value="">— بحث عن أي مكان آخر (رابط جوجل مابس أو GPS) —</option>
                  {activeLocations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} (نطاق {l.radius_m}م)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={placeInput}
                  onChange={(e) => {
                    setSelectedLocId('');
                    setPlaceInput(e.target.value);
                  }}
                  placeholder="الصق رابط خرائط جوجل أو 30.0501, 31.2400"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                  dir="ltr"
                />
                <button
                  type="button"
                  disabled={locating}
                  onClick={handleUseMyGps}
                  className="px-2.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
                  title="البحث عن زياراتك السابقة لموقعك الحالي"
                >
                  {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crosshair className="w-3.5 h-3.5" />}
                  موقعي الآن
                </button>
              </div>

              {geoErr && <div className="text-[11px] text-amber-800 font-semibold">{geoErr}</div>}

              {/* Radius pills */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-slate-600">نطاق البحث:</span>
                <div className="flex gap-1.5">
                  {[200, 500, 1000, 2000].map((rad) => (
                    <button
                      key={rad}
                      type="button"
                      onClick={() => setSearchRadius(rad)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                        searchRadius === rad
                          ? 'bg-navy text-white border-navy'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {rad >= 1000 ? `${rad / 1000} كم` : `${rad} م`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              {!parsedTarget ? (
                <div className="text-center py-8 space-y-2">
                  <Search className="w-10 h-10 text-slate-300 mx-auto" />
                  <div className="text-sm font-bold text-slate-600">حدد المكان لتعرف كل التواريخ التي زرته فيها</div>
                  <p className="text-xs text-slate-400">
                    اختر فرعًا من القائمة أعلاه، أو انسخ رابط أي مكان من Google Maps والصقه هنا، أو اضغط «موقعي الآن».
                  </p>
                </div>
              ) : !placeSearchResult?.hasTimeline && placeSearchResult?.matches.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">
                  ارفع ملف `Timeline.json` أولًا من الشاشة الرئيسية للبحث في سجل زياراتك.
                </div>
              ) : placeSearchResult?.matches.length === 0 ? (
                <div className="text-center py-8 space-y-1.5 bg-slate-50 rounded-2xl border border-dashed border-slate-200 p-4">
                  <div className="text-sm font-bold text-slate-700">لم تُسجّل أي زيارة ضمن نطاق {formatDist(searchRadius)}</div>
                  <p className="text-xs text-slate-500">جرّب توسيع نطاق البحث إلى 1 كم أو 2 كم بالأعلى.</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between bg-blue-50 border border-blue-200 rounded-xl px-3 py-2 text-xs font-extrabold text-blue-900">
                    <span>تم العثور على {placeSearchResult.matches.length} زيارة</span>
                    <span>في {placeSearchResult.uniqueDays} يومًا مختلفًا</span>
                  </div>

                  {placeSearchResult.matches.map((m) => (
                    <div key={m.id} className="bg-slate-50 rounded-2xl border border-slate-200 p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-extrabold text-sm text-navy font-mono">
                          {m.dateStr} <span className="font-arabic text-xs text-slate-500">({m.day})</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-blue-100 text-blue-800">
                          {m.durationLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span className="font-mono font-bold" dir="ltr">
                          {m.endTime ? `${m.startTime} → ${m.endTime}` : m.startTime}
                        </span>
                        <span>يبعد {formatDist(m.dist)} عن النقطة</span>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setDateStr(m.dateStr);
                            setMode('day');
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-navy text-white text-[11px] font-bold flex items-center gap-1"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          عرض خط سير هذا اليوم كاملًا
                        </button>
                        {m.mapsUrl && (
                          <a
                            href={m.mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 text-navy text-[11px] font-bold flex items-center gap-1"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            الخريطة
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </>
        )}

        {/* Privacy Footer */}
        <div className="px-4 py-2.5 bg-emerald-50 border-t border-emerald-200 text-[11px] text-emerald-900 font-semibold flex items-center gap-1.5">
          <Shield className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>هذه التفاصيل والساعات تظهر لك وحدك لمراجعة أيامك ولا تُدرج أبدًا في ملف الـ HR.</span>
        </div>
      </div>
    </div>
  );
}
