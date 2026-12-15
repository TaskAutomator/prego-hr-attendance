import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  LayoutDashboard,
  CalendarOff,
  Briefcase,
  ListChecks,
  Settings,
  Upload,
  FileSpreadsheet,
  Share2,
  Navigation,
  AlertTriangle,
  Download,
  Edit3,
  Search,
  CheckCircle2,
  Building2,
  Users,
  UserCheck,
  Lock,
  ShieldCheck,
  MapPin,
  Loader2,
  Cloud,
} from 'lucide-react';
import {
  extractCompactTimeline,
  evaluateRecords,
  summarizeRecords,
  todayIso,
  getMainOffice,
  decodeTeamConfig,
  haversineMeters,
} from './utils/timelineEngine';
import {
  saveEncryptedSlice,
  updateAutoLockMinutes,
  changeAccountPassword,
  deleteAccountAndWipe,
  mergeWithDefaultConfig,
  restoreRememberedSession,
  setRememberSession,
  clearRememberedSession,
  enableBiometricForAccount,
  disableBiometricForAccount,
  pullCloudVault,
  pushFullVaultToCloud,
  refreshCloudCookieSilently,
  migrateLocalAccountToCloud,
} from './utils/vaultStorage';
import {
  safeJsonParse,
  encryptPortableBackup,
  decryptPortableBackup,
} from './utils/vaultCrypto';
import { DEFAULT_CONFIG } from './data/defaultConfig';
import { exportHrExcel, buildWhatsAppSummary } from './utils/excelExporter';
import AuthScreen from './components/AuthScreen';
import StatusBadge from './components/StatusBadge';
import EditDayModal from './components/EditDayModal';
import GpsCheckinModal from './components/GpsCheckinModal';
import DayRouteModal from './components/DayRouteModal';
import SettingsTab from './components/SettingsTab';

const TABS = [
  { id: 'dashboard', label: 'الرئيسية', icon: LayoutDashboard },
  { id: 'leaves', label: 'الإجازات', icon: CalendarOff },
  { id: 'missions', label: 'المأموريات', icon: Briefcase },
  { id: 'log', label: 'السجل', icon: ListChecks },
  { id: 'settings', label: 'الإعدادات', icon: Settings },
];

const MAX_TIMELINE_BYTES = 150 * 1024 * 1024; // 150 MB guard

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState(null); // { account, aesKey, remembered }
  const [syncStatus, setSyncStatus] = useState('synced'); // 'synced' | 'syncing' | 'offline'

  const [activeTab, setActiveTab] = useState('dashboard');
  const [cfg, setCfg] = useState(() => structuredClone(DEFAULT_CONFIG));
  const [checkins, setCheckins] = useState([]);
  const [compactTimeline, setCompactTimeline] = useState(null);
  const [range, setRange] = useState({ start: '2026-09-24', end: todayIso() });
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [editingRecord, setEditingRecord] = useState(null);
  const [showGpsModal, setShowGpsModal] = useState(false);
  const [routeModal, setRouteModal] = useState(null); // { dateStr, mode: 'day' | 'place' }
  const [missionView, setMissionView] = useState('branches');
  const [logFilter, setLogFilter] = useState('الكل');
  const [logSearch, setLogSearch] = useState('');

  const [pendingTeamCfg, setPendingTeamCfg] = useState(null);
  const [needsCloudMigration, setNeedsCloudMigration] = useState(false);
  const [migrationCode, setMigrationCode] = useState('');
  const [migrating, setMigrating] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [toast, setToast] = useState(null);

  const lastActivityRef = useRef(Date.now());

  const showToast = useCallback((msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3600);
  }, []);

  const lockVault = useCallback(
    (reason = 'تم قفل الخزنة ومسح الجلسة المؤقتة', { clearRemember = true } = {}) => {
      if (clearRemember) {
        clearRememberedSession().catch(() => {});
      }
      setSession(null);
      setCfg(structuredClone(DEFAULT_CONFIG));
      setCheckins([]);
      setCompactTimeline(null);
      setEditingRecord(null);
      setShowGpsModal(false);
      setRouteModal(null);
      setNeedsCloudMigration(false);
      setMigrationCode('');
      setActiveTab('dashboard');
      if (reason) showToast(reason);
    },
    [showToast]
  );

  // Boot: restore remembered session (non-extractable CryptoKey) + team hash + install prompt
  useEffect(() => {
    let active = true;
    restoreRememberedSession()
      .then(async (res) => {
        if (!active || !res) return;
        setCfg(res.data.cfg);
        setCheckins(res.data.checkins);
        setRange(res.data.range);
        setCompactTimeline(res.data.compactTimeline);
        setSession({ account: res.account, aesKey: res.aesKey, remembered: true });
        setSyncStatus('syncing');
        const pulled = await pullCloudVault(res.account.usernameKey, res.aesKey);
        if (active && pulled) {
          setCfg(pulled.data.cfg);
          setCheckins(pulled.data.checkins);
          setRange(pulled.data.range);
          setCompactTimeline(pulled.data.compactTimeline);
          setSyncStatus('synced');
        } else if (active) {
          setSyncStatus('offline');
        }
      })
      .finally(() => {
        if (active) setBooting(false);
      });

    const checkTeamHash = () => {
      const hash = window.location.hash || '';
      const match = hash.match(/^#team=(.+)$/);
      if (match) {
        try {
          const decoded = decodeTeamConfig(decodeURIComponent(match[1]));
          setPendingTeamCfg(decoded);
        } catch {
          showToast('رابط إعدادات الفريق غير صالح', 'error');
        }
      }
    };
    checkTeamHash();
    window.addEventListener('hashchange', checkTeamHash);

    const onPrompt = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => {
      active = false;
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('hashchange', checkTeamHash);
    };
  }, [showToast]);

  // Auto-lock on idle inactivity (only when NOT in "remember me" mode, or locks RAM while preserving biometric unlock)
  useEffect(() => {
    if (!session || session.remembered) return;
    lastActivityRef.current = Date.now();
    const limitMs = Math.max(1, Number(session.account.autoLockMin) || 15) * 60 * 1000;

    const touch = () => {
      lastActivityRef.current = Date.now();
    };
    const checkIdle = () => {
      if (Date.now() - lastActivityRef.current >= limitMs) {
        lockVault('تم قفل الجلسة تلقائيًا بعد فترة خمول لحماية بياناتك', { clearRemember: true });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkIdle();
    };

    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(checkIdle, 15000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, touch));
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(timer);
    };
  }, [session, lockVault]);

  const handleAuthenticated = async ({ account, aesKey, remembered, cloudSynced, needsCloudMigration: needsMig, cloudVerifier, data }) => {
    setCfg(data.cfg);
    setCheckins(data.checkins);
    setRange(data.range);
    setCompactTimeline(data.compactTimeline);
    setSession({ account, aesKey, remembered: Boolean(remembered) });
    setSyncStatus(cloudSynced ? 'synced' : 'offline');
    setNeedsCloudMigration(Boolean(needsMig));
    setActiveTab('dashboard');
    lastActivityRef.current = Date.now();
    showToast(
      cloudSynced
        ? `مرحبًا ${account.employeeLabel} — تمت المزامنة وفك التشفير`
        : `مرحبًا ${account.employeeLabel} — تم فتح خزنتك المحلية`
    );

    if (cloudVerifier) {
      const ok = await refreshCloudCookieSilently(account.displayUsername, cloudVerifier);
      if (ok) {
        const pulled = await pullCloudVault(account.usernameKey, aesKey);
        if (pulled) {
          setCfg(pulled.data.cfg);
          setCheckins(pulled.data.checkins);
          setRange(pulled.data.range);
          setCompactTimeline(pulled.data.compactTimeline);
          setSyncStatus('synced');
        }
      }
    }
  };

  const handleSyncNow = async () => {
    if (!session) return;
    setSyncStatus('syncing');
    const pulled = await pullCloudVault(session.account.usernameKey, session.aesKey);
    if (pulled) {
      setCfg(pulled.data.cfg);
      setCheckins(pulled.data.checkins);
      setRange(pulled.data.range);
      setCompactTimeline(pulled.data.compactTimeline);
      setSyncStatus('synced');
      showToast('تمت مزامنة خزنتك المشفّرة من السحابة بنجاح ✓');
      return;
    }
    try {
      await pushFullVaultToCloud(
        session.aesKey,
        { cfg, checkins, range, compactTimeline },
        { employeeLabel: cfg.employee?.name || session.account.displayUsername }
      );
      setSyncStatus('synced');
      showToast('تم رفع ومزامنة خزنتك المشفّرة بنجاح ✓');
    } catch {
      setSyncStatus('offline');
      showToast('تعذرت المزامنة — أعد تسجيل الدخول بكلمة المرور أو تحقق من الإنترنت', 'error');
    }
  };

  const handleMigrateToCloud = async (e) => {
    e.preventDefault();
    if (!session || !migrationCode.trim()) return;
    setMigrating(true);
    try {
      await migrateLocalAccountToCloud({
        inviteCode: migrationCode.trim(),
        usernameKey: session.account.usernameKey,
        aesKey: session.aesKey,
        currentData: { cfg, checkins, range, compactTimeline },
      });
      setNeedsCloudMigration(false);
      setMigrationCode('');
      setSyncStatus('synced');
      showToast('تم تفعيل المزامنة السحابية ورفع بياناتك بنجاح ✓');
    } catch (err) {
      showToast(err?.message || 'تعذر تفعيل المزامنة — تأكد من كود الدعوة', 'error');
    } finally {
      setMigrating(false);
    }
  };

  const updateCfg = (next) => {
    setCfg(next);
    if (session) {
      const nextLabel = next.employee?.name?.trim() || session.account.displayUsername;
      if (nextLabel !== session.account.employeeLabel) {
        setSession((s) => (s ? { ...s, account: { ...s.account, employeeLabel: nextLabel } } : null));
      }
      setSyncStatus('syncing');
      saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedConfig', next, {
        employeeLabel: nextLabel,
      })
        .then((r) => setSyncStatus(r.synced ? 'synced' : 'offline'))
        .catch(() => {
          setSyncStatus('offline');
          showToast('تعذر حفظ الإعدادات المشفّرة', 'error');
        });
    }
  };

  const updateRange = (next) => {
    setRange(next);
    if (session) {
      saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedRange', next)
        .then((r) => setSyncStatus(r.synced ? 'synced' : 'offline'))
        .catch(() => {});
    }
  };

  const clearTeamHash = () => {
    if (window.location.hash.startsWith('#team=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const applyPendingTeamConfig = () => {
    if (!pendingTeamCfg) return;
    const newLocs = pendingTeamCfg.locations || cfg.locations;
    const mainStillValid = newLocs.some((l) => l.id === cfg.main_office_id && l.active !== false);
    const merged = {
      ...cfg,
      company: pendingTeamCfg.company || cfg.company,
      locations: newLocs,
      main_office_id: mainStillValid ? cfg.main_office_id : newLocs.find((l) => l.active !== false)?.id || '',
      thresholds: { ...cfg.thresholds, ...(pendingTeamCfg.thresholds || {}) },
      official_holidays: pendingTeamCfg.official_holidays || cfg.official_holidays,
      report_options: { ...cfg.report_options, ...(pendingTeamCfg.report_options || {}) },
    };
    updateCfg(merged);
    setPendingTeamCfg(null);
    clearTeamHash();
    showToast(`تم تحديث فروع وإعدادات الفريق (${newLocs.length} موقعًا) داخل خزنتك المشفّرة`);
  };

  const dismissPendingTeamConfig = () => {
    setPendingTeamCfg(null);
    clearTeamHash();
  };

  const handleImportTimeline = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !session) return;
    if (file.size > MAX_TIMELINE_BYTES) {
      showToast('حجم الملف أكبر من الحد المسموح (150 ميجابايت)', 'error');
      e.target.value = '';
      return;
    }
    setImporting(true);
    try {
      const text = await file.text();
      const raw = safeJsonParse(text);
      if (!raw || (!Array.isArray(raw.semanticSegments) && !Array.isArray(raw.rawSignals))) {
        throw new Error('bad-schema');
      }
      const compact = extractCompactTimeline(raw);
      await saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedTimeline', compact);
      setCompactTimeline(compact);
      if (compact.maxDate) {
        updateRange({ start: range.start <= compact.maxDate ? range.start : compact.minDate, end: compact.maxDate });
      }
      const homeNote = compact.detectedHome ? ' + تم تشفير منزلك تلقائيًا' : '';
      showToast(`تم التحليل والتشفير بنجاح (${compact.visitCount} زيارة${homeNote})`);
    } catch {
      showToast('تعذر قراءة الملف — تأكد أنه ملف المخطط الزمني JSON من خرائط جوجل', 'error');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const records = useMemo(() => {
    if (!session || !range.start || !range.end || range.start > range.end) return [];
    return evaluateRecords(compactTimeline, cfg, range.start, range.end, checkins);
  }, [session, compactTimeline, cfg, range, checkins]);

  const summary = useMemo(() => summarizeRecords(records, cfg), [records, cfg]);
  const mainOffice = useMemo(() => getMainOffice(cfg), [cfg]);

  const handleSaveOverride = (dateStr, ov) => {
    updateCfg({
      ...cfg,
      manual_overrides: { ...(cfg.manual_overrides || {}), [dateStr]: ov },
    });
    setEditingRecord(null);
    showToast(`تم تحديث يوم ${dateStr}`);
  };

  const handleResetOverride = (dateStr) => {
    const copy = { ...(cfg.manual_overrides || {}) };
    delete copy[dateStr];
    updateCfg({ ...cfg, manual_overrides: copy });
    setEditingRecord(null);
    showToast(`تمت استعادة التصنيف التلقائي ليوم ${dateStr}`);
  };

  const handleAddCheckin = (ci) => {
    const next = [ci, ...checkins];
    setCheckins(next);
    if (session) {
      saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedCheckins', next).catch(() => {});
    }
    if (ci.dateStr > range.end) {
      updateRange({ ...range, end: ci.dateStr });
    }
    showToast(`تم تسجيل وتشفير تواجدك في: ${ci.locationName}`);
  };

  const handleQuickAddBranch = ({ name, lat, lon, radius_m }) => {
    updateCfg({
      ...cfg,
      locations: [
        ...(cfg.locations || []),
        { id: 'CUSTOM_' + Date.now(), name, lat, lon, radius_m: radius_m || 400, active: true, kind: 'branch', custom: true },
      ],
    });
    showToast(`تمت إضافة "${name}" كفرع عمل وإعادة حساب الأيام`);
  };

  const handleQuickAddExclusion = ({ name, lat, lon, radius_m }) => {
    updateCfg({
      ...cfg,
      personal_exclusions: [
        ...(cfg.personal_exclusions || []),
        { id: 'EX_' + Date.now(), name, lat, lon, radius_m: radius_m || 350 },
      ],
    });
    showToast(`تم استبعاد "${name}" كمكان شخصي (مشفّر محليًا فقط)`);
  };

  const handleSavePlaceLabel = ({ name, lat, lon, radius_m = 120, source = 'manual' }) => {
    setCfg((prev) => {
      const existing = prev.saved_places || [];
      const filtered = existing.filter((p) => haversineMeters([p.lat, p.lon], [lat, lon]) > 100);
      const next = {
        ...prev,
        saved_places: [
          {
            id: 'PL_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            name,
            lat,
            lon,
            radius_m,
            source,
          },
          ...filtered,
        ].slice(0, 500),
      };
      if (session) {
        saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedConfig', next).catch(() => {});
      }
      return next;
    });
  };

  const handleExportExcel = async (concise) => {
    if (!records.length) return;
    setExporting(true);
    try {
      const fname = await exportHrExcel(records, summary, cfg, { concise });
      showToast(`تم تحميل: ${fname}`);
    } catch {
      showToast('حدث خطأ أثناء إنشاء ملف الإكسل', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleShareWhatsApp = async () => {
    const text = buildWhatsAppSummary(records, summary, cfg);
    if (navigator.share) {
      try {
        await navigator.share({ title: 'ملخص الحضور والإجازات للـ HR', text });
        return;
      } catch {
        // fallback
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('تم نسخ الملخص — جاهز للصق في واتساب');
    } catch {
      showToast('تعذر النسخ التلقائي', 'error');
    }
  };

  // Security handlers
  const handleToggleBiometric = async (enable) => {
    if (!session) return;
    if (enable) {
      await enableBiometricForAccount(
        session.account.usernameKey,
        session.account.employeeLabel,
        session.aesKey
      );
      setSession((s) => (s ? { ...s, account: { ...s.account, biometricEnabled: true } } : null));
      showToast('تم تفعيل الدخول بالبصمة / الوجه بنجاح ✓');
    } else {
      await disableBiometricForAccount(session.account.usernameKey);
      setSession((s) => (s ? { ...s, account: { ...s.account, biometricEnabled: false } } : null));
      showToast('تم تعطيل الدخول بالبصمة');
    }
  };

  const handleToggleRememberMe = async (enabled) => {
    if (!session) return;
    await setRememberSession(session.account.usernameKey, session.aesKey, enabled);
    setSession((s) => (s ? { ...s, remembered: enabled } : null));
    showToast(enabled ? 'تم تفعيل الدخول التلقائي (تذكرني 30 يومًا)' : 'تم إلغاء الدخول التلقائي');
  };

  const handleChangePassword = async (currentPassword, newPassword) => {
    if (!session) return;
    const { aesKey: newAesKey } = await changeAccountPassword(
      session.account.usernameKey,
      currentPassword,
      newPassword,
      { cfg, checkins, range, compactTimeline }
    );
    setSession((s) =>
      s ? { ...s, aesKey: newAesKey, remembered: false, account: { ...s.account, biometricEnabled: false } } : null
    );
    showToast('تم تغيير كلمة المرور وإعادة تشفير خزنتك (يمكنك إعادة تفعيل البصمة الآن)');
  };

  const handleUpdateAutoLock = async (minutes) => {
    if (!session) return;
    await updateAutoLockMinutes(session.account.usernameKey, minutes);
    setSession((s) => (s ? { ...s, account: { ...s.account, autoLockMin: minutes } } : null));
    showToast(`تم ضبط القفل التلقائي على ${minutes} دقائق`);
  };

  const handleExportEncryptedBackup = async (backupPassword) => {
    const encryptedObj = await encryptPortableBackup(backupPassword, {
      cfg,
      checkins,
      range,
      compactTimeline,
    });
    const blob = new Blob([JSON.stringify(encryptedObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prego_vault_${session.account.usernameKey}_${todayIso()}.vault.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('تم تنزيل نسخة احتياطية مشفّرة (AES-256)');
  };

  const handleImportEncryptedBackup = async (fileText, backupPassword) => {
    if (!session) return;
    const parsed = safeJsonParse(fileText);
    const restored = await decryptPortableBackup(backupPassword, parsed);
    const nextCfg = mergeWithDefaultConfig(restored.cfg);
    const nextCheckins = Array.isArray(restored.checkins) ? restored.checkins : [];
    const nextRange = restored.range?.start && restored.range?.end ? restored.range : range;
    const nextTimeline = restored.compactTimeline || null;

    await saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedConfig', nextCfg);
    await saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedCheckins', nextCheckins);
    await saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedRange', nextRange);
    await saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedTimeline', nextTimeline);

    setCfg(nextCfg);
    setCheckins(nextCheckins);
    setRange(nextRange);
    setCompactTimeline(nextTimeline);
    showToast('تم فك تشفير واستعادة النسخة الاحتياطية بنجاح');
  };

  const handleWipeTimeline = async () => {
    if (!session) return;
    await saveEncryptedSlice(session.account.usernameKey, session.aesKey, 'encryptedTimeline', null);
    setCompactTimeline(null);
    showToast('تم مسح بيانات الـ Timeline من خزنتك');
  };

  const handleDeleteAccount = async (password) => {
    if (!session) return;
    await deleteAccountAndWipe(session.account.usernameKey, password);
    lockVault('تم حذف الحساب ومسح جميع بياناته نهائيًا من الجهاز');
  };

  const filteredLog = useMemo(() => {
    return records.filter((r) => {
      if (logFilter !== 'الكل') {
        if (logFilter === 'مأمورية' && !r.status.includes('مأمورية')) return false;
        if (logFilter !== 'مأمورية' && r.status !== logFilter) return false;
      }
      if (logSearch.trim()) {
        const q = logSearch.trim();
        return r.dateStr.includes(q) || r.day.includes(q) || r.location.includes(q) || r.status.includes(q);
      }
      return true;
    });
  }, [records, logFilter, logSearch]);

  const setPresetRange = (preset) => {
    const end = compactTimeline?.maxDate || todayIso();
    if (preset === 'sep24') updateRange({ start: '2026-09-24', end });
    else if (preset === 'dec23') updateRange({ start: '2025-12-23', end });
    else if (preset === 'y2026') updateRange({ start: '2026-01-01', end });
    else if (preset === 'month') {
      const [y, m] = end.split('-');
      updateRange({ start: `${y}-${m}-01`, end });
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-navy flex flex-col items-center justify-center gap-3 text-white">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
        <div className="text-xs font-bold text-sky-200">جاري تحميل الحساب...</div>
      </div>
    );
  }

  // --- MANDATORY AUTHENTICATION GATE ---
  if (!session) {
    return (
      <>
        {toast && (
          <div
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-lg text-xs font-bold flex items-center gap-2 max-w-[92vw] ${
              toast.type === 'error' ? 'bg-red-600 text-white' : 'bg-slate-900 text-white'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toast.msg}</span>
          </div>
        )}
        <AuthScreen onAuthenticated={handleAuthenticated} hasPendingTeam={Boolean(pendingTeamCfg)} />
      </>
    );
  }

  const maxBranchVisits = Math.max(1, ...summary.branchStats.map((b) => b.total));
  const empName = cfg.employee?.name?.trim() || session.account.displayUsername;
  const defaultExploreDate = compactTimeline?.maxDate || range.end || todayIso();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col max-w-2xl mx-auto shadow-xs border-x border-slate-200/70">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-gradient-to-l from-navy to-navy-light text-white px-4 py-3.5 shadow-md">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-extrabold text-base truncate flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{empName}</span>
            </h1>
            <p className="text-[11px] text-sky-200 truncate flex items-center gap-1">
              <Cloud className={`w-3 h-3 shrink-0 ${syncStatus === 'synced' ? 'text-emerald-300' : syncStatus === 'syncing' ? 'text-sky-300' : 'text-amber-300'}`} />
              <span className="truncate">
                {compactTimeline
                  ? `سجل الحضور والمأموريات (${compactTimeline.minDate} ← ${compactTimeline.maxDate})`
                  : syncStatus === 'synced'
                  ? 'حسابك متزامن — ارفع الـ Timeline أو سجل بالـ GPS'
                  : 'وضع محلي — ارفع الـ Timeline أو سجل بالـ GPS'}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {installPrompt && (
              <button
                onClick={async () => {
                  installPrompt.prompt();
                  await installPrompt.userChoice;
                  setInstallPrompt(null);
                }}
                className="px-2 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 shadow-xs"
              >
                <Download className="w-3.5 h-3.5" />
                تثبيت
              </button>
            )}
            <button
              onClick={() => setShowGpsModal(true)}
              className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1 border border-white/20"
            >
              <Navigation className="w-3.5 h-3.5 text-sky-300" />
              GPS
            </button>
            <button
              onClick={() => lockVault()}
              title="قفل الخزنة والخروج"
              className="px-2.5 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/35 text-red-100 text-xs font-bold flex items-center gap-1 border border-red-300/30"
            >
              <Lock className="w-3.5 h-3.5" />
              قفل
            </button>
          </div>
        </div>
      </header>

      {/* Local-to-Cloud Migration Banner for pre-v6 local accounts */}
      {needsCloudMigration && (
        <form onSubmit={handleMigrateToCloud} className="mx-4 mt-3 p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-300 shadow-xs space-y-2">
          <div className="flex items-start gap-2">
            <Cloud className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs font-bold text-amber-950 leading-relaxed">
              هذا الحساب محفوظ محليًا على هذا الجهاز فقط — أدخل كود الدعوة لرفعه ومزامنته على باقي أجهزتك بدون فقد أي بيانات.
            </div>
          </div>
          <div className="flex gap-2">
            <input
              type="password"
              required
              autoComplete="off"
              value={migrationCode}
              onChange={(e) => setMigrationCode(e.target.value)}
              placeholder="أدخل كود الدعوة"
              className="flex-1 px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-bold"
              dir="ltr"
            />
            <button
              type="submit"
              disabled={migrating}
              className="px-3.5 py-2 rounded-xl bg-navy text-white text-xs font-bold shrink-0 disabled:opacity-60"
            >
              {migrating ? 'جاري الرفع...' : 'تفعيل المزامنة'}
            </button>
          </div>
        </form>
      )}

      {/* Shared Team Config Banner */}
      {pendingTeamCfg && (
        <div className="mx-4 mt-3 p-3.5 rounded-2xl bg-sky-50 border-2 border-sky-300 shadow-xs space-y-2">
          <div className="flex items-start gap-2">
            <Users className="w-5 h-5 text-sky-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-extrabold text-navy">
                تم استلام تحديث فروع وإعدادات الفريق ({pendingTeamCfg.locations?.length || 0} موقعًا)
              </div>
              <div className="text-[11px] text-slate-600">
                سيتم تحديث قائمة الفروع والمسافات والعطلات الرسمية فقط دون المساس بحسابك أو منزلك أو تعديلاتك.
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={applyPendingTeamConfig}
              className="flex-1 py-2 rounded-xl bg-navy text-white text-xs font-bold"
            >
              تطبيق إعدادات الفريق
            </button>
            <button
              type="button"
              onClick={dismissPendingTeamConfig}
              className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold"
            >
              تجاهل
            </button>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-lg text-xs font-bold flex items-center gap-2 max-w-[92vw] ${
            toast.type === 'error' ? 'bg-red-600 text-white' : 'bg-slate-900 text-white'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 p-4 pb-24 space-y-4">
        {activeTab === 'dashboard' && (
          <>
            {!cfg.employee?.name?.trim() && (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="w-full flex items-center justify-between gap-2 bg-sky-50 border border-sky-200 text-sky-900 rounded-2xl px-3.5 py-2.5 text-right hover:bg-sky-100/70 transition"
              >
                <div className="flex items-center gap-2 text-xs font-bold">
                  <UserCheck className="w-4 h-4 text-sky-700 shrink-0" />
                  <span>أضف اسمك والمقر الرئيسي ليظهر في تقرير الـ HR</span>
                </div>
                <span className="text-[11px] font-extrabold text-sky-700 shrink-0">الإعدادات ←</span>
              </button>
            )}

            {/* Import & Date Range Card */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-sm text-navy">استيراد المخطط الزمني (Timeline.json)</h2>
                  <p className="text-[11px] text-slate-500">يُحلّل ويُشفّر بـ AES-256 داخل موبايلك فقط ولا يُرفع لأي سيرفر</p>
                </div>
                <label className="px-3.5 py-2 rounded-xl bg-navy text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-navy-dark shrink-0 shadow-xs">
                  <Upload className="w-4 h-4" />
                  {importing ? 'جاري التشفير...' : compactTimeline ? 'تحديث الملف' : 'اختر الملف'}
                  <input type="file" accept=".json,application/json" onChange={handleImportTimeline} className="hidden" disabled={importing} />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">من تاريخ</label>
                  <input
                    type="date"
                    value={range.start}
                    onChange={(e) => updateRange({ ...range, start: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">إلى تاريخ</label>
                  <input
                    type="date"
                    value={range.end}
                    onChange={(e) => updateRange({ ...range, end: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-slate-50"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {[
                  ['sep24', 'من 24 سبتمبر'],
                  ['dec23', 'من 23-12-2025'],
                  ['y2026', 'سنة 2026'],
                  ['month', 'هذا الشهر'],
                ].map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPresetRange(id)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold whitespace-nowrap"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </section>

            {/* Quick Private Movement Explorer Shortcuts */}
            <section className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRouteModal({ dateStr: defaultExploreDate, mode: 'day' })}
                className="bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 rounded-2xl p-3 text-right flex items-center gap-2.5 shadow-2xs transition"
              >
                <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-800 flex items-center justify-center shrink-0">
                  <MapPin className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-navy truncate">أين كنت يوم...؟</div>
                  <div className="text-[10px] text-slate-500 truncate">خط سير أي يوم بالتفصيل</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setRouteModal({ dateStr: defaultExploreDate, mode: 'place' })}
                className="bg-white hover:bg-violet-50 border border-slate-200 hover:border-violet-300 rounded-2xl p-3 text-right flex items-center gap-2.5 shadow-2xs transition"
              >
                <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-800 flex items-center justify-center shrink-0">
                  <Search className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-navy truncate">متى زرت مكانًا؟</div>
                  <div className="text-[10px] text-slate-500 truncate">بحث بالمكان أو اللوكيشن</div>
                </div>
              </button>
            </section>

            {/* Net Leave Settlement Hero */}
            <section className="rounded-2xl bg-gradient-to-l from-navy via-navy-light to-teal-900 text-white p-4 shadow-md space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-sky-200">تسوية صافي الإجازات (بعد بدل الراحة)</span>
                <span className="text-[11px] bg-white/15 px-2.5 py-0.5 rounded-full font-bold">{summary.grandTotal} يومًا</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-white/10 rounded-xl p-2.5">
                  <div className="text-2xl font-extrabold text-amber-300">{summary.counts['إجازة']}</div>
                  <div className="text-[11px] text-slate-200">إجازات مؤكدة</div>
                </div>
                <div className="bg-white/10 rounded-xl p-2.5">
                  <div className="text-2xl font-extrabold text-violet-300">-{summary.compOff}</div>
                  <div className="text-[11px] text-slate-200">بدل راحة</div>
                </div>
                <div className="bg-emerald-500/25 border border-emerald-300/40 rounded-xl p-2.5">
                  <div className="text-2xl font-extrabold text-white">{summary.netLeaves}</div>
                  <div className="text-[11px] text-emerald-100 font-bold">صافي الخصم</div>
                </div>
              </div>
            </section>

            {/* GPS Review Alert if any */}
            {summary.gpsReviewRecs.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('leaves')}
                className="w-full flex items-center justify-between gap-3 bg-red-50 border border-red-200 text-red-900 rounded-2xl p-3.5 text-right hover:bg-red-100/70 transition"
              >
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                  <div>
                    <div className="text-xs font-extrabold">يوجد {summary.gpsReviewRecs.length} أيام بانقطاع GPS نهارًا</div>
                    <div className="text-[11px] text-red-700">مفصولة عن الإجازات — اضغط للمراجعة قبل الإرسال للـ HR</div>
                  </div>
                </div>
                <span className="text-xs font-bold text-red-700 shrink-0">عرض ←</span>
              </button>
            )}

            {/* KPI Grid */}
            <section className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                ['أيام العمل الفعلية', summary.workTotal, 'text-emerald-700 bg-emerald-50 border-emerald-200'],
                [
                  mainOffice ? `حضور ${mainOffice.name}` : 'حضور المقر الرئيسي',
                  summary.counts['حضور'] + summary.counts['حضور (يوم جاري)'] + summary.counts['حضور + مأمورية'],
                  'text-teal-700 bg-teal-50 border-teal-200',
                ],
                ['إجمالي المأموريات', summary.missionRecs.length, 'text-blue-700 bg-blue-50 border-blue-200'],
                ['مأموريات العطلة', summary.counts['مأمورية (عطلة أسبوعية)'], 'text-violet-700 bg-violet-50 border-violet-200'],
                ['عطلات رسمية', summary.counts['عطلة رسمية'], 'text-amber-700 bg-amber-50 border-amber-200'],
                ['عطلات أسبوعية', summary.counts['عطلة أسبوعية'], 'text-slate-600 bg-white border-slate-200'],
              ].map(([lbl, num, cls]) => (
                <div key={lbl} className={`rounded-2xl border p-3.5 ${cls}`}>
                  <div className="text-2xl font-extrabold">{num}</div>
                  <div className="text-xs font-bold mt-0.5 truncate">{lbl}</div>
                </div>
              ))}
            </section>

            {/* Export Actions */}
            <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-2.5">
              <h3 className="font-bold text-sm text-navy">تصدير ومشاركة تقرير الـ HR (بدون ساعات)</h3>
              <button
                type="button"
                disabled={exporting || !records.length}
                onClick={() => handleExportExcel(true)}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-xs disabled:opacity-50"
              >
                <FileSpreadsheet className="w-5 h-5" />
                {exporting ? 'جاري التجهيز...' : 'تحميل Excel مختصر للـ HR (4 أوراق)'}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={exporting || !records.length}
                  onClick={() => handleExportExcel(false)}
                  className="py-2.5 px-3 rounded-xl bg-navy/10 hover:bg-navy/15 text-navy font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Excel كامل (5 أوراق)
                </button>
                <button
                  type="button"
                  disabled={!records.length}
                  onClick={handleShareWhatsApp}
                  className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Share2 className="w-4 h-4" />
                  نسخ / مشاركة واتساب
                </button>
              </div>
            </section>
          </>
        )}

        {activeTab === 'leaves' && (
          <div className="space-y-4">
            {summary.gpsReviewRecs.length > 0 && (
              <section className="bg-red-50/70 rounded-2xl border border-red-200 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-red-900">
                  <AlertTriangle className="w-4 h-4 text-red-600" />
                  <h2 className="font-extrabold text-sm">أيام للمراجعة — انقطاع GPS نهارًا ({summary.gpsReviewRecs.length})</h2>
                </div>
                <p className="text-[11px] text-red-700">اضغط «خط السير» لمعرفة أين كنت أو «تعديل» لتغيير الحالة.</p>
                <div className="space-y-2">
                  {summary.gpsReviewRecs.map((rec) => (
                    <div
                      key={rec.dateStr}
                      className="bg-white rounded-xl p-3 border border-red-200 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-bold text-sm text-slate-900 font-mono">
                          {rec.dateStr} <span className="font-arabic text-xs text-slate-500">({rec.day})</span>
                        </div>
                        <div className="text-[11px] text-red-700">نقاط GPS نهارًا: {rec.gpsWorkPts} فقط</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setRouteModal({ dateStr: rec.dateStr, mode: 'day' })}
                          className="px-2 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-bold flex items-center gap-1"
                        >
                          <MapPin className="w-3 h-3" /> خط السير
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRecord(rec)}
                          className="px-2 py-1 rounded-lg bg-red-100 text-red-800 text-[11px] font-bold flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> تعديل
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-extrabold text-sm text-navy">كشف الإجازات المؤكدة ({summary.leaveRecs.length})</h2>
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                  صافي بعد بدل الراحة: {summary.netLeaves}
                </span>
              </div>
              {summary.leaveRecs.length === 0 ? (
                <p className="text-center text-xs text-slate-400 py-8">لا توجد أيام إجازة مسجلة في هذه الفترة</p>
              ) : (
                <div className="space-y-2">
                  {summary.leaveRecs.map((rec, i) => (
                    <div
                      key={rec.dateStr}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/70"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-orange-100 text-orange-800 text-xs font-extrabold flex items-center justify-center shrink-0">
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-800 font-mono">
                            {rec.dateStr} <span className="font-arabic text-xs text-slate-500">({rec.day})</span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">{rec.note}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setRouteModal({ dateStr: rec.dateStr, mode: 'day' })}
                          className="p-1.5 rounded-lg bg-white border border-slate-200 text-sky-700 hover:bg-sky-50"
                          title="أين كنت في هذا اليوم؟"
                        >
                          <MapPin className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRecord(rec)}
                          className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-navy"
                          title="تعديل اليوم"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'missions' && (
          <div className="space-y-3">
            <div className="bg-white p-1.5 rounded-2xl border border-slate-200 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setMissionView('branches')}
                className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  missionView === 'branches' ? 'bg-navy text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                <Building2 className="w-4 h-4" />
                إحصاء الفروع
              </button>
              <button
                type="button"
                onClick={() => setMissionView('list')}
                className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                  missionView === 'list' ? 'bg-navy text-white shadow-xs' : 'text-slate-600'
                }`}
              >
                <Briefcase className="w-4 h-4" />
                كشف المأموريات ({summary.missionRecs.length})
              </button>
            </div>

            {missionView === 'branches' ? (
              <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-extrabold text-sm text-navy">عدد المأموريات لكل فرع</h2>
                  <span className="text-[11px] text-slate-500">أيام المأموريات: {summary.missionRecs.length}</span>
                </div>
                <div className="space-y-2.5">
                  {summary.branchStats.map((b) => (
                    <div key={b.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/70 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800 truncate">{b.name}</span>
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${b.total > 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-500'}`}>
                          {b.total}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-l from-navy to-sky-500 rounded-full transition-all"
                          style={{ width: `${b.total > 0 ? Math.max(8, (b.total / maxBranchVisits) * 100) : 0}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>عمل: {b.work} | عطلة أسبوعية: {b.wknd}</span>
                        <span>آخر زيارة: {b.lastDate}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : (
              <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-2">
                {summary.missionRecs.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-8">لا توجد مأموريات في هذه الفترة</p>
                ) : (
                  summary.missionRecs.map((rec, i) => (
                    <div
                      key={rec.dateStr}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-sm text-slate-800 font-mono">
                          <span className="text-slate-400 ml-1.5">#{i + 1}</span>
                          {rec.dateStr} <span className="font-arabic text-xs text-slate-500">({rec.day})</span>
                        </div>
                        <StatusBadge status={rec.status} />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-navy truncate">{rec.location}</div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setRouteModal({ dateStr: rec.dateStr, mode: 'day' })}
                            className="p-1.5 rounded-lg bg-white border border-slate-200 text-sky-700 hover:bg-sky-50"
                            title="خط سير اليوم"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRecord(rec)}
                            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-navy"
                            title="تعديل"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </section>
            )}
          </div>
        )}

        {activeTab === 'log' && (
          <div className="space-y-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2.5">
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="ابحث بالتاريخ أو اليوم أو اسم الفرع..."
                    className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setRouteModal({ dateStr: defaultExploreDate, mode: 'place' })}
                  className="px-2.5 py-2 rounded-xl bg-violet-50 border border-violet-200 text-violet-800 text-[11px] font-bold flex items-center gap-1 shrink-0"
                  title="متى زرت مكانًا معينًا؟"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  بالمكان
                </button>
              </div>
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {['الكل', 'حضور', 'مأمورية', 'إجازة', 'مراجعة (انقطاع GPS)', 'عطلة رسمية'].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setLogFilter(f)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap border ${
                      logFilter === f ? 'bg-navy text-white border-navy' : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {filteredLog.map((rec) => (
                <div
                  key={rec.dateStr}
                  className="bg-white rounded-xl border border-slate-200 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-sm text-slate-800 font-mono">
                      {rec.dateStr} <span className="font-arabic text-xs text-slate-500">({rec.day})</span>
                      {rec.isManual && <span className="font-arabic text-[10px] mr-1.5 text-sky-600">• معدّل</span>}
                    </div>
                    <StatusBadge status={rec.status} />
                  </div>
                  {rec.location !== '—' && <div className="text-xs font-semibold text-navy">{rec.location}</div>}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="text-[11px] text-slate-500 truncate">{rec.note}</div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setRouteModal({ dateStr: rec.dateStr, mode: 'day' })}
                        className="px-2 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-bold flex items-center gap-1"
                      >
                        <MapPin className="w-3 h-3" /> أين كنت؟
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRecord(rec)}
                        className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" /> تعديل
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            cfg={cfg}
            compactTimeline={compactTimeline}
            account={session.account}
            remembered={session.remembered}
            syncStatus={syncStatus}
            onUpdateCfg={updateCfg}
            onToast={showToast}
            onSyncNow={handleSyncNow}
            onToggleBiometric={handleToggleBiometric}
            onToggleRememberMe={handleToggleRememberMe}
            onChangePassword={handleChangePassword}
            onUpdateAutoLock={handleUpdateAutoLock}
            onExportEncryptedBackup={handleExportEncryptedBackup}
            onImportEncryptedBackup={handleImportEncryptedBackup}
            onWipeTimeline={handleWipeTimeline}
            onDeleteAccount={handleDeleteAccount}
            onLockNow={() => lockVault()}
          />
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 safe-bottom max-w-2xl mx-auto">
        <div className="grid grid-cols-5 px-1 pt-1.5 pb-1">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            const badge = id === 'leaves' && summary.gpsReviewRecs.length > 0 ? summary.gpsReviewRecs.length : null;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`relative flex flex-col items-center justify-center py-1 rounded-xl transition ${
                  active ? 'text-navy font-extrabold' : 'text-slate-400 font-semibold'
                }`}
              >
                <div className={`p-1.5 rounded-xl ${active ? 'bg-navy/10' : ''}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-[10px] mt-0.5">{label}</span>
                {badge && (
                  <span className="absolute top-0.5 left-3 min-w-4 h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {editingRecord && (
        <EditDayModal
          record={editingRecord}
          cfg={cfg}
          onSave={handleSaveOverride}
          onReset={handleResetOverride}
          onClose={() => setEditingRecord(null)}
        />
      )}
      {showGpsModal && <GpsCheckinModal cfg={cfg} onLogCheckin={handleAddCheckin} onClose={() => setShowGpsModal(false)} />}
      {routeModal && (
        <DayRouteModal
          initialDate={routeModal.dateStr}
          initialMode={routeModal.mode}
          compactTimeline={compactTimeline}
          cfg={cfg}
          checkins={checkins}
          records={records}
          onQuickAddBranch={handleQuickAddBranch}
          onQuickAddExclusion={handleQuickAddExclusion}
          onSavePlaceLabel={handleSavePlaceLabel}
          onOpenEditDay={(rec) => {
            setRouteModal(null);
            setEditingRecord(rec);
          }}
          onToast={showToast}
          onClose={() => setRouteModal(null)}
        />
      )}
    </div>
  );
}
