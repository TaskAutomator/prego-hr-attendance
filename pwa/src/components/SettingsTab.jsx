import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  RotateCcw,
  Download,
  Upload,
  Building2,
  Calendar,
  Sliders,
  UserCheck,
  Navigation,
  Share2,
  Edit3,
  Check,
  X,
  Home,
  Shield,
  ShieldCheck,
  Lock,
  KeyRound,
  Crosshair,
  Loader2,
  AlertTriangle,
  Fingerprint,
  Cloud,
  RefreshCw,
} from 'lucide-react';
import { isBiometricAvailable } from '../utils/biometricAuth';
import {
  AR_DAYS_JS,
  parseCoordsOrUrl,
  haversineMeters,
  encodeTeamConfig,
  getMainOffice,
} from '../utils/timelineEngine';
import { DEFAULT_CONFIG } from '../data/defaultConfig';

function formatDist(m) {
  if (typeof m !== 'number') return '';
  return m < 1000 ? `${Math.round(m)} م` : `${(m / 1000).toFixed(1)} كم`;
}

export default function SettingsTab({
  cfg,
  compactTimeline,
  account,
  remembered,
  syncStatus,
  onUpdateCfg,
  onToast,
  onSyncNow,
  onToggleBiometric,
  onToggleRememberMe,
  onChangePassword,
  onUpdateAutoLock,
  onExportEncryptedBackup,
  onImportEncryptedBackup,
  onWipeTimeline,
  onDeleteAccount,
  onLockNow,
}) {
  // New branch form
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchCoords, setNewBranchCoords] = useState('');
  const [newBranchRadius, setNewBranchRadius] = useState(400);

  // Inline branch editor
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({ name: '', coords: '', radius_m: 400 });

  // Live GPS measurement for branches
  const [livePos, setLivePos] = useState(null);
  const [locating, setLocating] = useState(false);

  // Personal home / exclusions
  const [manualHomeCoords, setManualHomeCoords] = useState(() =>
    cfg.home?.lat != null && cfg.home?.lon != null ? `${cfg.home.lat}, ${cfg.home.lon}` : ''
  );
  const [newExName, setNewExName] = useState('');
  const [newExCoords, setNewExCoords] = useState('');
  const [newExRadius, setNewExRadius] = useState(350);

  // Holidays
  const [newHolDate, setNewHolDate] = useState('');
  const [newHolName, setNewHolName] = useState('');

  // Security forms
  const [showPassForm, setShowPassForm] = useState(false);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [secBusy, setSecBusy] = useState(false);

  const [backupPass, setBackupPass] = useState('');
  const [showBackupBox, setShowBackupBox] = useState(false);

  const [deletePass, setDeletePass] = useState('');
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [bioSupported, setBioSupported] = useState(false);

  React.useEffect(() => {
    isBiometricAvailable().then(setBioSupported).catch(() => setBioSupported(false));
  }, []);

  const mainOffice = getMainOffice(cfg);
  const locations = cfg.locations || [];
  const weekendSet = new Set(cfg.weekend_weekdays_js ?? [5, 6]);

  const captureGps = (onResult) => {
    if (!navigator.geolocation) {
      onToast('المتصفح لا يدعم تحديد الموقع GPS', 'error');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        setLivePos({ lat, lon, acc: Math.round(pos.coords.accuracy) });
        setLocating(false);
        if (onResult) onResult(lat, lon);
      },
      () => {
        setLocating(false);
        onToast('تعذر قراءة موقعك الحالي — تأكد من تفعيل إذن الموقع', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const updateEmployee = (field, value) => {
    onUpdateCfg({
      ...cfg,
      employee: { ...(cfg.employee || {}), [field]: value },
    });
  };

  const toggleWeekendDay = (dayJs) => {
    const next = new Set(weekendSet);
    if (next.has(dayJs)) next.delete(dayJs);
    else next.add(dayJs);
    onUpdateCfg({
      ...cfg,
      weekend_weekdays_js: Array.from(next).sort((a, b) => a - b),
    });
  };

  const toggleBranch = (id) => {
    const updatedLocs = locations.map((b) =>
      b.id === id ? { ...b, active: b.active === false ? true : false } : b
    );
    const nextMain =
      cfg.main_office_id === id && updatedLocs.find((b) => b.id === id)?.active === false ? '' : cfg.main_office_id;
    onUpdateCfg({ ...cfg, locations: updatedLocs, main_office_id: nextMain });
  };

  const startEditBranch = (br) => {
    setEditingId(br.id);
    setEditDraft({
      name: br.name,
      coords: `${br.lat}, ${br.lon}`,
      radius_m: br.radius_m || 400,
    });
  };

  const saveEditBranch = (id) => {
    const parsed = parseCoordsOrUrl(editDraft.coords);
    if (!editDraft.name.trim() || !parsed) {
      onToast('أدخل اسمًا وإحداثيات صحيحة أو رابط خرائط جوجل', 'error');
      return;
    }
    const updatedLocs = locations.map((b) =>
      b.id === id
        ? {
            ...b,
            name: editDraft.name.trim(),
            lat: parsed[0],
            lon: parsed[1],
            radius_m: Math.max(50, Math.min(3000, Number(editDraft.radius_m) || 400)),
          }
        : b
    );
    onUpdateCfg({ ...cfg, locations: updatedLocs });
    setEditingId(null);
    onToast('تم تحديث بيانات الفرع والمسافة المسموحة');
  };

  const addBranch = (e) => {
    e.preventDefault();
    const parsed = parseCoordsOrUrl(newBranchCoords);
    if (!newBranchName.trim() || !parsed) {
      onToast('أدخل اسم الفرع وإحداثيات صحيحة أو رابط خرائط جوجل', 'error');
      return;
    }
    const id = 'CUSTOM_' + Date.now();
    const updated = {
      ...cfg,
      locations: [
        ...locations,
        {
          id,
          name: newBranchName.trim(),
          lat: parsed[0],
          lon: parsed[1],
          radius_m: Math.max(50, Math.min(3000, Number(newBranchRadius) || 400)),
          active: true,
          kind: 'branch',
          custom: true,
        },
      ],
    };
    onUpdateCfg(updated);
    setNewBranchName('');
    setNewBranchCoords('');
    setNewBranchRadius(400);
    onToast('تمت إضافة الفرع بنجاح');
  };

  const removeBranch = (id) => {
    const br = locations.find((b) => b.id === id);
    if (!window.confirm(`هل تريد حذف "${br?.name || 'هذا الفرع'}"؟`)) return;
    const updatedLocs = locations.filter((b) => b.id !== id);
    const nextMain = cfg.main_office_id === id ? '' : cfg.main_office_id;
    onUpdateCfg({ ...cfg, locations: updatedLocs, main_office_id: nextMain });
    if (editingId === id) setEditingId(null);
    onToast('تم حذف الفرع');
  };

  const shareTeamLink = async () => {
    try {
      const encoded = encodeTeamConfig(cfg);
      const url = `${window.location.origin}${window.location.pathname}#team=${encoded}`;
      const shareText = `رابط إعدادات فروع ومسافات ${cfg.company} (بدون أي بيانات شخصية — افتحه لتحديث الفروع على موبايلك):\n${url}`;
      if (navigator.share) {
        try {
          await navigator.share({ title: `إعدادات فريق ${cfg.company}`, text: shareText, url });
          return;
        } catch {
          // fallback
        }
      }
      await navigator.clipboard.writeText(url);
      onToast('تم نسخ رابط مشاركة الفروع للفريق — أرسله على واتساب');
    } catch {
      onToast('تعذر إنشاء رابط المشاركة', 'error');
    }
  };

  const saveManualHome = () => {
    if (!manualHomeCoords.trim()) {
      onUpdateCfg({
        ...cfg,
        home: { ...(cfg.home || {}), lat: null, lon: null },
      });
      onToast('تم مسح إحداثيات المنزل اليدوية');
      return;
    }
    const parsed = parseCoordsOrUrl(manualHomeCoords);
    if (!parsed) {
      onToast('إحداثيات المنزل غير صحيحة', 'error');
      return;
    }
    onUpdateCfg({
      ...cfg,
      home: { ...(cfg.home || {}), lat: parsed[0], lon: parsed[1] },
    });
    onToast('تم حفظ موقع المنزل مشفّرًا داخل خزنتك فقط');
  };

  const addExclusion = (e) => {
    e.preventDefault();
    const parsed = parseCoordsOrUrl(newExCoords);
    if (!newExName.trim() || !parsed) {
      onToast('أدخل وصفًا وإحداثيات صحيحة للمكان المستبعد', 'error');
      return;
    }
    const nextEx = [
      ...(cfg.personal_exclusions || []),
      {
        id: 'EX_' + Date.now(),
        name: newExName.trim(),
        lat: parsed[0],
        lon: parsed[1],
        radius_m: Number(newExRadius) || 350,
      },
    ];
    onUpdateCfg({ ...cfg, personal_exclusions: nextEx });
    setNewExName('');
    setNewExCoords('');
    onToast('تمت إضافة المكان المستبعد (مشفّر داخل خزنتك)');
  };

  const removeExclusion = (idx) => {
    const nextEx = (cfg.personal_exclusions || []).filter((_, i) => i !== idx);
    onUpdateCfg({ ...cfg, personal_exclusions: nextEx });
  };

  const addHoliday = (e) => {
    e.preventDefault();
    if (!newHolDate || !newHolName.trim()) {
      onToast('أدخل تاريخ واسم العطلة الرسمية', 'error');
      return;
    }
    const updated = {
      ...cfg,
      official_holidays: { ...cfg.official_holidays, [newHolDate]: newHolName.trim() },
    };
    onUpdateCfg(updated);
    setNewHolDate('');
    setNewHolName('');
    onToast('تمت إضافة العطلة الرسمية');
  };

  const removeHoliday = (dt) => {
    const copy = { ...cfg.official_holidays };
    delete copy[dt];
    onUpdateCfg({ ...cfg, official_holidays: copy });
  };

  const updateThreshold = (key, val) => {
    onUpdateCfg({
      ...cfg,
      thresholds: { ...cfg.thresholds, [key]: Number(val) },
    });
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (newPass.length < 8) {
      onToast('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل', 'error');
      return;
    }
    if (newPass !== confirmNewPass) {
      onToast('كلمتا المرور غير متطابقتين', 'error');
      return;
    }
    setSecBusy(true);
    try {
      await onChangePassword(curPass, newPass);
      setCurPass('');
      setNewPass('');
      setConfirmNewPass('');
      setShowPassForm(false);
    } catch (err) {
      onToast(err?.message || 'فشل تغيير كلمة المرور', 'error');
    } finally {
      setSecBusy(false);
    }
  };

  const handleExportVaultClick = async () => {
    if (backupPass.length < 8) {
      onToast('أدخل كلمة مرور (8 أحرف على الأقل) لتشفير النسخة الاحتياطية', 'error');
      return;
    }
    setSecBusy(true);
    try {
      await onExportEncryptedBackup(backupPass);
      setBackupPass('');
    } catch (err) {
      onToast(err?.message || 'تعذر تصدير النسخة المشفّرة', 'error');
    } finally {
      setSecBusy(false);
    }
  };

  const handleImportVaultFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (backupPass.length < 8) {
      onToast('اكتب كلمة مرور النسخة الاحتياطية أولًا ثم اختر الملف', 'error');
      e.target.value = '';
      return;
    }
    setSecBusy(true);
    try {
      const text = await file.text();
      await onImportEncryptedBackup(text, backupPass);
      setBackupPass('');
      setShowBackupBox(false);
    } catch (err) {
      onToast(err?.message || 'تعذر فك تشفير النسخة الاحتياطية', 'error');
    } finally {
      setSecBusy(false);
      e.target.value = '';
    }
  };

  const handleDeleteAccountSubmit = async (e) => {
    e.preventDefault();
    if (!deletePass) return;
    if (!window.confirm('تحذير نهائي: سيتم حذف حسابك وملف الـ Timeline المشفّر وكل تعديلاتك نهائيًا من هذا الجهاز. هل أنت متأكد؟')) {
      return;
    }
    setSecBusy(true);
    try {
      await onDeleteAccount(deletePass);
    } catch (err) {
      onToast(err?.message || 'تعذر حذف الحساب', 'error');
      setSecBusy(false);
    }
  };

  const holidaysSorted = Object.entries(cfg.official_holidays || {}).sort((a, b) => a[0].localeCompare(b[0]));

  return (
    <div className="space-y-4 pb-6">
      {/* 1. Employee Profile */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-navy flex items-center gap-2 text-sm">
            <UserCheck className="w-4 h-4" />
            بيانات الموظف والمقر الرئيسي
          </h3>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 font-mono">
            @{account?.displayUsername}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">اسم الموظف (يظهر في عنوان تقرير الـ HR)</label>
            <input
              type="text"
              value={cfg.employee?.name || ''}
              onChange={(e) => updateEmployee('name', e.target.value)}
              placeholder="مثال: أحمد محمد"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">الكود الوظيفي (اختياري)</label>
            <input
              type="text"
              value={cfg.employee?.code || ''}
              onChange={(e) => updateEmployee('code', e.target.value)}
              placeholder="مثال: 1042"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">القسم / الوظيفة (اختياري)</label>
            <input
              type="text"
              value={cfg.employee?.department || ''}
              onChange={(e) => updateEmployee('department', e.target.value)}
              placeholder="مثال: IT / صيانة / تشغيل"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 mb-1">المقر الرئيسي لهذا الموظف</label>
          <select
            value={cfg.main_office_id || ''}
            onChange={(e) => onUpdateCfg({ ...cfg, main_office_id: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
          >
            <option value="">بدون مقر رئيسي (عمل ميداني على الفروع بالكامل)</option>
            {locations
              .filter((l) => l.active !== false)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 mb-1.5">أيام العطلة الأسبوعية لهذا الموظف</label>
          <div className="flex flex-wrap gap-1.5">
            {AR_DAYS_JS.map((dayName, idx) => {
              const selected = weekendSet.has(idx);
              return (
                <button
                  key={dayName}
                  type="button"
                  onClick={() => toggleWeekendDay(idx)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                    selected
                      ? 'bg-navy text-white border-navy'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {dayName}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Security & Encryption Card */}
      <section className="bg-white rounded-2xl border-2 border-emerald-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-emerald-900 flex items-center gap-2 text-sm">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            الأمان وتشفير بيانات الـ JSON
          </h3>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
            AES-256-GCM نشط
          </span>
        </div>

        <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-2.5 text-[11px] text-emerald-900 space-y-1">
          <div>• ملف الـ Timeline والإعدادات محفوظان <strong>مشفّرين بالكامل</strong> (`AES-256-GCM`) قبل الرفع — حتى السيرفر نفسه لا يمكنه قراءتها بدون كلمة مرورك.</div>
          <div>• يمكنك الدخول بنفس الحساب من الموبايل والكمبيوتر معًا مع مزامنة تلقائية.</div>
        </div>

        {/* Cloud Sync Status & Manual Sync Button */}
        <div className="flex items-center justify-between gap-2 bg-sky-50 rounded-xl p-3 border border-sky-200">
          <div className="flex items-start gap-2 min-w-0">
            <Cloud className={`w-5 h-5 shrink-0 mt-0.5 ${syncStatus === 'synced' ? 'text-emerald-600' : syncStatus === 'syncing' ? 'text-sky-600' : 'text-amber-600'}`} />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-navy">
                المزامنة السحابية المشفّرة ({syncStatus === 'synced' ? 'مُحدّثة ✓' : syncStatus === 'syncing' ? 'جاري المزامنة...' : 'وضع محلي'})
              </div>
              <div className="text-[10px] text-slate-600">
                تزامن خزنتك المشفّرة تلقائيًا بين الموبايل والكمبيوتر
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={syncStatus === 'syncing' || secBusy}
            onClick={async () => {
              setSecBusy(true);
              try {
                await onSyncNow();
              } finally {
                setSecBusy(false);
              }
            }}
            className="px-3 py-1.5 rounded-xl bg-navy hover:bg-navy-dark text-white text-xs font-bold flex items-center gap-1 shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
            مزامنة الآن
          </button>
        </div>

        {/* Biometric Login Toggle */}
        <div className="flex items-center justify-between gap-2 bg-slate-50 rounded-xl p-3 border border-slate-200">
          <div className="flex items-start gap-2 min-w-0">
            <Fingerprint className={`w-5 h-5 shrink-0 mt-0.5 ${account?.biometricEnabled ? 'text-emerald-600' : 'text-navy'}`} />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-800">الدخول بالبصمة / الوجه</div>
              <div className="text-[11px] text-slate-500">
                {bioSupported
                  ? account?.biometricEnabled
                    ? 'مفعّلة ✓ — افتح خزنتك بالبصمة بلمسة واحدة'
                    : 'فعّل بصمة الهاتف لتسجيل الدخول السريع بدون كتابة كلمة السر'
                  : 'تعمل على الموبايلات والأجهزة الداعمة لبصمة الإصبع أو الوجه'}
              </div>
            </div>
          </div>
          {bioSupported && (
            <button
              type="button"
              disabled={secBusy}
              onClick={async () => {
                setSecBusy(true);
                try {
                  await onToggleBiometric(!account?.biometricEnabled);
                } catch (err) {
                  onToast(err?.message || 'تعذر تحديث إعداد البصمة', 'error');
                } finally {
                  setSecBusy(false);
                }
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
                account?.biometricEnabled
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-navy text-white hover:bg-navy-dark'
              }`}
            >
              {account?.biometricEnabled ? 'تعطيل' : 'تفعيل البصمة'}
            </button>
          )}
        </div>

        {/* Remember Me Toggle */}
        <label className="flex items-center justify-between bg-slate-50 rounded-xl p-3 border border-slate-200 cursor-pointer gap-2">
          <div>
            <div className="text-xs font-bold text-slate-800">تذكرني على هذا الجهاز (دخول تلقائي 30 يومًا)</div>
            <div className="text-[10px] text-slate-500">يحفظ مفتاحًا غير قابل للاستخراج فقط — يُلغى فورًا عند الضغط على «قفل»</div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(remembered)}
            onChange={(e) => onToggleRememberMe(e.target.checked)}
            className="w-4 h-4 accent-navy shrink-0"
          />
        </label>

        {/* Auto-lock selector */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-bold text-slate-600">القفل التلقائي عند عدم الاستخدام</label>
          <div className="grid grid-cols-3 gap-1.5">
            {[5, 15, 30].map((min) => {
              const active = (account?.autoLockMin ?? 15) === min;
              return (
                <button
                  key={min}
                  type="button"
                  onClick={() => onUpdateAutoLock(min)}
                  className={`py-1.5 rounded-xl text-xs font-bold border transition ${
                    active ? 'bg-navy text-white border-navy' : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {min} دقائق
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Security Buttons */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setShowPassForm((v) => !v)}
            className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5"
          >
            <KeyRound className="w-4 h-4 text-navy" />
            تغيير كلمة المرور
          </button>
          <button
            type="button"
            onClick={() => setShowBackupBox((v) => !v)}
            className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5"
          >
            <Lock className="w-4 h-4 text-emerald-700" />
            نسخة مشفّرة (.vault)
          </button>
        </div>

        {/* Change Password Form */}
        {showPassForm && (
          <form onSubmit={handlePasswordSubmit} className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="text-xs font-extrabold text-navy">إعادة تشفير الخزنة بكلمة مرور جديدة</div>
            <input
              type="password"
              required
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              placeholder="كلمة المرور الحالية"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="كلمة المرور الجديدة (8 أحرف على الأقل)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <input
              type="password"
              required
              value={confirmNewPass}
              onChange={(e) => setConfirmNewPass(e.target.value)}
              placeholder="تأكيد كلمة المرور الجديدة"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <button
              type="submit"
              disabled={secBusy}
              className="w-full py-2 rounded-xl bg-navy text-white text-xs font-bold disabled:opacity-50"
            >
              {secBusy ? 'جاري إعادة التشفير...' : 'حفظ كلمة المرور الجديدة'}
            </button>
          </form>
        )}

        {/* Encrypted Portable Backup */}
        {showBackupBox && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="text-xs font-extrabold text-navy">نسخ واستعادة خزنتك بملف مشفّر AES-256</div>
            <p className="text-[11px] text-slate-500">
              تُحمى النسخة الاحتياطية بكلمة مرور ولا يمكن قراءتها بدونها حتى لو نُقلت لجهاز آخر.
            </p>
            <input
              type="password"
              value={backupPass}
              onChange={(e) => setBackupPass(e.target.value)}
              placeholder="كلمة مرور النسخة المشفّرة (8 أحرف على الأقل)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={secBusy}
                onClick={handleExportVaultClick}
                className="py-2 px-3 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                تصدير مشفّر
              </button>
              <label className="py-2 px-3 rounded-xl bg-navy text-white font-bold text-xs flex items-center justify-center gap-1 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                استعادة مشفّرة
                <input type="file" accept=".json,.vault" onChange={handleImportVaultFile} className="hidden" disabled={secBusy} />
              </label>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={onLockNow}
            className="flex-1 py-2 px-3 rounded-xl bg-navy/10 hover:bg-navy/15 text-navy font-bold text-xs flex items-center justify-center gap-1"
          >
            <Lock className="w-3.5 h-3.5" />
            قفل الخزنة والخروج الآن
          </button>
          {compactTimeline && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm('هل تريد مسح بيانات المخطط الزمني المحفوظة من خزنتك؟')) {
                  onWipeTimeline();
                }
              }}
              className="py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-bold text-xs"
            >
              مسح الـ JSON فقط
            </button>
          )}
        </div>
      </section>

      {/* 3. Team Config Share */}
      <section className="bg-gradient-to-l from-navy/5 to-sky-50 rounded-2xl border border-sky-200 p-4 space-y-2.5">
        <div>
          <h3 className="font-bold text-navy flex items-center gap-2 text-sm">
            <Share2 className="w-4 h-4 text-sky-700" />
            مشاركة قائمة الفروع مع باقي الفريق
          </h3>
          <p className="text-[11px] text-slate-600 mt-0.5">
            يُشارك الفروع والإحداثيات والمسافات والعطلات فقط — بدون اسمك أو منزلك أو ملف الـ JSON الخاص بك.
          </p>
        </div>
        <button
          type="button"
          onClick={shareTeamLink}
          className="w-full py-2.5 px-3 rounded-xl bg-navy hover:bg-navy-dark text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs"
        >
          <Share2 className="w-4 h-4" />
          مشاركة / نسخ رابط إعدادات الفروع للفريق
        </button>
      </section>

      {/* 4. Branches & Radius Manager */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-bold text-navy flex items-center gap-2 text-sm">
            <Building2 className="w-4 h-4" />
            الفروع والمواقع ونطاق المسافة ({locations.filter((b) => b.active !== false).length} نشط)
          </h3>
          <button
            type="button"
            onClick={() => captureGps(() => onToast('تم قياس المسافة بينك وبين جميع الفروع'))}
            disabled={locating}
            className="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[11px] font-bold flex items-center gap-1"
          >
            {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
            قياس المسافة من موقعي
          </button>
        </div>

        {livePos && (
          <div className="text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl px-3 py-1.5 flex items-center justify-between">
            <span>موقعك الحالي (دقة ~{livePos.acc}م)</span>
            <span className="font-mono" dir="ltr">
              {livePos.lat.toFixed(4)}, {livePos.lon.toFixed(4)}
            </span>
          </div>
        )}

        <div className="space-y-2 max-h-96 overflow-y-auto pr-0.5">
          {locations.map((br) => {
            const active = br.active !== false;
            const isMain = br.id === cfg.main_office_id;
            const isEditing = editingId === br.id;
            const dist = livePos ? haversineMeters([livePos.lat, livePos.lon], [br.lat, br.lon]) : null;
            const inside = dist !== null && dist <= (br.radius_m || 400);

            if (isEditing) {
              return (
                <div key={br.id} className="p-3 rounded-xl border-2 border-navy/40 bg-slate-50 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-navy">تعديل الفرع ونطاق المسافة</span>
                    <button type="button" onClick={() => setEditingId(null)} className="p-1 text-slate-400 hover:text-slate-700">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={editDraft.name}
                    onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                    placeholder="اسم الفرع"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={editDraft.coords}
                      onChange={(e) => setEditDraft({ ...editDraft, coords: e.target.value })}
                      placeholder="إحداثيات أو رابط خرائط جوجل"
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        captureGps((lat, lon) => {
                          setEditDraft((d) => ({ ...d, coords: `${lat}, ${lon}` }));
                          onToast('تم التقاط إحداثيات موقعك الحالي');
                        })
                      }
                      title="التقاط موقعي الحالي GPS"
                      className="px-2.5 py-2 rounded-xl bg-sky-600 text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      موقعي
                    </button>
                  </div>

                  <div className="bg-white rounded-xl p-2.5 border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                      <span>المسافة المسموحة (نصف القطر)</span>
                      <span className="text-navy font-extrabold">{editDraft.radius_m} متر</span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="2000"
                      step="25"
                      value={Math.min(2000, Number(editDraft.radius_m) || 400)}
                      onChange={(e) => setEditDraft({ ...editDraft, radius_m: Number(e.target.value) })}
                      className="w-full accent-navy"
                    />
                    <div className="flex items-center justify-between px-1 text-[10px] text-slate-400">
                      <span>50م (دقيق)</span>
                      <span>500م</span>
                      <span>2000م (واسع)</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => saveEditBranch(br.id)}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <Check className="w-4 h-4" />
                      حفظ التعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBranch(br.id)}
                      className="px-3 py-2 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={br.id}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs ${
                  active ? 'bg-slate-50 border-slate-200' : 'bg-slate-50/50 border-dashed border-slate-200 opacity-60'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5 flex-wrap">
                    <span className="truncate">{br.name}</span>
                    {isMain && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 font-bold">
                        مقر رئيسي
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500 flex items-center gap-2 flex-wrap mt-0.5">
                    <span className="font-bold text-navy">نطاق: {br.radius_m} م</span>
                    <span className="font-mono text-slate-400" dir="ltr">
                      {br.lat.toFixed(4)}, {br.lon.toFixed(4)}
                    </span>
                    {dist !== null && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full font-bold ${
                          inside ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {inside ? `داخل النطاق ✓ (${formatDist(dist)})` : `يبعد ${formatDist(dist)}`}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditBranch(br)}
                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-navy hover:border-navy/40"
                    title="تعديل الاسم والموقع والمسافة"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleBranch(br.id)}
                    className={`px-2 py-1 rounded-lg font-bold text-[11px] ${
                      active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {active ? 'نشط' : 'مغلق'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add New Branch */}
        <form onSubmit={addBranch} className="pt-3 border-t border-slate-100 space-y-2.5">
          <div className="text-xs font-extrabold text-navy">إضافة فرع أو موقع عمل جديد</div>
          <input
            type="text"
            value={newBranchName}
            onChange={(e) => setNewBranchName(e.target.value)}
            placeholder="اسم الفرع (مثال: فرع الرحاب)"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newBranchCoords}
              onChange={(e) => setNewBranchCoords(e.target.value)}
              placeholder="إحداثيات (30.05, 31.34) أو رابط خرائط جوجل"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
              dir="ltr"
            />
            <button
              type="button"
              onClick={() =>
                captureGps((lat, lon) => {
                  setNewBranchCoords(`${lat}, ${lon}`);
                  onToast('تم التقاط موقعك الحالي كإحداثيات للفرع الجديد');
                })
              }
              className="px-2.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
              title="التقاط موقعك الآن بالـ GPS"
            >
              <Crosshair className="w-3.5 h-3.5" />
              موقعي GPS
            </button>
          </div>
          <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
              <span>المسافة المسموحة للفرع الجديد</span>
              <span className="text-navy font-extrabold">{newBranchRadius} متر</span>
            </div>
            <input
              type="range"
              min="50"
              max="2000"
              step="25"
              value={newBranchRadius}
              onChange={(e) => setNewBranchRadius(Number(e.target.value))}
              className="w-full accent-navy"
            />
          </div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-navy text-white font-bold text-xs flex items-center justify-center gap-1">
            <Plus className="w-4 h-4" />
            إضافة الفرع
          </button>
        </form>
      </section>

      {/* 5. Thresholds & Comp-off */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <h3 className="font-bold text-navy flex items-center gap-2 text-sm">
          <Sliders className="w-4 h-4" />
          قواعد الحساب وبدل الراحة
        </h3>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 mb-1 truncate" title={mainOffice?.name || 'المقر الرئيسي'}>
              حد المقر (ساعة)
            </label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={cfg.thresholds.main_office_min_hours}
              onChange={(e) => updateThreshold('main_office_min_hours', e.target.value)}
              className="w-full px-2 py-2 rounded-xl border border-slate-200 text-sm font-bold text-center"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 mb-1">حد الفرع (دقيقة)</label>
            <input
              type="number"
              step="5"
              min="15"
              value={Math.round(cfg.thresholds.branch_mission_min_hours * 60)}
              onChange={(e) => updateThreshold('branch_mission_min_hours', Number(e.target.value) / 60)}
              className="w-full px-2 py-2 rounded-xl border border-slate-200 text-sm font-bold text-center"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 mb-1">أقل نقاط GPS</label>
            <input
              type="number"
              step="1"
              min="1"
              value={cfg.thresholds.min_workday_gps_points_09_18 ?? 3}
              onChange={(e) => updateThreshold('min_workday_gps_points_09_18', e.target.value)}
              className="w-full px-2 py-2 rounded-xl border border-slate-200 text-sm font-bold text-center"
            />
          </div>
        </div>
        <label className="flex items-center justify-between bg-slate-50 rounded-xl p-3 border border-slate-200 cursor-pointer gap-2">
          <span className="text-xs font-bold text-slate-700">خصم مأموريات العطلة الأسبوعية كبدل راحة من صافي الإجازات</span>
          <input
            type="checkbox"
            checked={cfg.report_options?.deduct_weekend_missions_as_comp_off !== false}
            onChange={(e) =>
              onUpdateCfg({
                ...cfg,
                report_options: { ...cfg.report_options, deduct_weekend_missions_as_comp_off: e.target.checked },
              })
            }
            className="w-4 h-4 accent-navy shrink-0"
          />
        </label>
      </section>

      {/* 6. Personal Home & Private Exclusions (Encrypted Local Only) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-navy flex items-center gap-2 text-sm">
            <Home className="w-4 h-4" />
            المنزل والأماكن الخاصة المستبعدة
          </h3>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
            <Shield className="w-3 h-3" />
            مشفّر محليًا
          </span>
        </div>
        <p className="text-[11px] text-slate-500">
          تُحفظ هذه المواقع مشفّرة داخل خزنة حسابك فقط ولا تظهر أبدًا في ملف الـ HR ولا عند مشاركة رابط الفريق.
        </p>

        <label className="flex items-center justify-between bg-slate-50 rounded-xl p-3 border border-slate-200 cursor-pointer gap-2">
          <div>
            <div className="text-xs font-bold text-slate-700">التعرّف تلقائيًا على موقع المنزل من المخطط الزمني</div>
            {compactTimeline?.detectedHome && (
              <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                تم اكتشاف موقع المنزل تلقائيًا وتشفيره ✓
              </div>
            )}
          </div>
          <input
            type="checkbox"
            checked={cfg.home?.auto_detect_from_timeline !== false}
            onChange={(e) =>
              onUpdateCfg({
                ...cfg,
                home: { ...(cfg.home || {}), auto_detect_from_timeline: e.target.checked },
              })
            }
            className="w-4 h-4 accent-navy shrink-0"
          />
        </label>

        <div className="space-y-1.5">
          <label className="block text-[11px] font-bold text-slate-500">تحديد موقع المنزل يدويًا (اختياري)</label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={manualHomeCoords}
              onChange={(e) => setManualHomeCoords(e.target.value)}
              placeholder="إحداثيات المنزل أو رابط خرائط جوجل"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
              dir="ltr"
            />
            <button
              type="button"
              onClick={() =>
                captureGps((lat, lon) => {
                  setManualHomeCoords(`${lat}, ${lon}`);
                  onUpdateCfg({ ...cfg, home: { ...(cfg.home || {}), lat, lon } });
                  onToast('تم حفظ موقعك الحالي كموقع المنزل (مشفّر داخل خزنتك)');
                })
              }
              className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold shrink-0"
            >
              موقعي
            </button>
            <button
              type="button"
              onClick={saveManualHome}
              className="px-3 py-2 rounded-xl bg-navy text-white text-[11px] font-bold shrink-0"
            >
              حفظ
            </button>
          </div>
        </div>

        {/* Private Exclusions */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="text-xs font-bold text-slate-700">أماكن خاصة مستبعدة ({(cfg.personal_exclusions || []).length})</div>
          {(cfg.personal_exclusions || []).map((ex, idx) => (
            <div key={ex.id || idx} className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <div className="min-w-0">
                <div className="font-bold text-slate-700 truncate">{ex.name}</div>
                <div className="text-[10px] text-slate-400 font-mono" dir="ltr">
                  {ex.lat.toFixed(4)}, {ex.lon.toFixed(4)} ({ex.radius_m}m)
                </div>
              </div>
              <button type="button" onClick={() => removeExclusion(idx)} className="p-1 text-red-500 hover:bg-red-50 rounded-lg">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <form onSubmit={addExclusion} className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={newExName}
                onChange={(e) => setNewExName(e.target.value)}
                placeholder="الوصف (مثال: بيت العائلة)"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                type="text"
                value={newExCoords}
                onChange={(e) => setNewExCoords(e.target.value)}
                placeholder="إحداثيات أو رابط خرائط"
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                dir="ltr"
              />
            </div>
            <div className="flex gap-1.5">
              <input
                type="number"
                value={newExRadius}
                onChange={(e) => setNewExRadius(e.target.value)}
                className="w-24 px-2 py-1.5 rounded-xl border border-slate-200 text-xs text-center"
                title="نصف القطر بالمتر"
              />
              <button type="submit" className="flex-1 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold">
                + إضافة مكان مستبعد
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* 7. Official Holidays */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <h3 className="font-bold text-navy flex items-center gap-2 text-sm">
          <Calendar className="w-4 h-4" />
          العطلات الرسمية ({holidaysSorted.length})
        </h3>
        <div className="max-h-52 overflow-y-auto space-y-1.5">
          {holidaysSorted.map(([dt, name]) => (
            <div key={dt} className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-amber-50/70 border border-amber-200/70 text-xs">
              <div>
                <span className="font-bold text-amber-900 ml-2 font-mono">{dt}</span>
                <span className="text-slate-700">{name}</span>
              </div>
              <button type="button" onClick={() => removeHoliday(dt)} className="p-1 text-red-500 hover:bg-red-50 rounded-lg">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
        <form onSubmit={addHoliday} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
          <input
            type="date"
            value={newHolDate}
            onChange={(e) => setNewHolDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
          />
          <input
            type="text"
            value={newHolName}
            onChange={(e) => setNewHolName(e.target.value)}
            placeholder="اسم العطلة (مثل عطلات 2027)"
            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-amber-600 text-white font-bold text-xs">
            إضافة
          </button>
        </form>
      </section>

      {/* 8. Reset & Danger Zone */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-2.5">
        <button
          type="button"
          onClick={() => {
            if (window.confirm('هل تريد استعادة الفروع والإعدادات الافتراضية؟ (سيبقى حسابك وبيانات الموظف محفوظة)')) {
              onUpdateCfg({
                ...structuredClone(DEFAULT_CONFIG),
                employee: cfg.employee,
              });
              onToast('تمت استعادة الإعدادات الافتراضية للفروع');
            }
          }}
          className="w-full py-2.5 px-3 rounded-xl border border-slate-300 text-slate-700 bg-slate-50 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-100"
        >
          <RotateCcw className="w-4 h-4" />
          استعادة قائمة الفروع الافتراضية
        </button>

        <button
          type="button"
          onClick={() => setShowDeleteBox((v) => !v)}
          className="w-full py-2.5 px-3 rounded-xl border border-red-200 text-red-700 bg-red-50 font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-red-100"
        >
          <AlertTriangle className="w-4 h-4" />
          حذف حسابي ومسح جميع بياناتي نهائيًا
        </button>

        {showDeleteBox && (
          <form onSubmit={handleDeleteAccountSubmit} className="bg-red-50 border border-red-200 rounded-xl p-3 space-y-2">
            <div className="text-[11px] font-bold text-red-900">
              أدخل كلمة مرور حسابك لتأكيد حذف الخزنة وجميع بيانات الـ JSON نهائيًا من هذا الجهاز:
            </div>
            <input
              type="password"
              required
              value={deletePass}
              onChange={(e) => setDeletePass(e.target.value)}
              placeholder="كلمة مرور الحساب"
              className="w-full px-3 py-2 rounded-xl border border-red-200 bg-white text-xs"
            />
            <button
              type="submit"
              disabled={secBusy}
              className="w-full py-2 rounded-xl bg-red-600 text-white text-xs font-bold disabled:opacity-50"
            >
              تأكيد الحذف النهائي
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
