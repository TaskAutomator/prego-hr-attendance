import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Lock,
  UserPlus,
  LogIn,
  Eye,
  EyeOff,
  KeyRound,
  AlertCircle,
  Loader2,
  Users,
  Cloud,
  Fingerprint,
  Ticket,
} from 'lucide-react';
import {
  listAccounts,
  loginAccount,
  loginWithBiometric,
  registerAccount,
  hasLegacyUnencryptedData,
} from '../utils/vaultStorage';
import { isBiometricAvailable, offerBrowserPasswordSave } from '../utils/biometricAuth';
import { evaluatePasswordStrength } from '../utils/vaultCrypto';

export default function AuthScreen({ onAuthenticated, hasPendingTeam }) {
  const [accounts, setAccounts] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [legacyExists, setLegacyExists] = useState(false);
  const [bioSupported, setBioSupported] = useState(false);

  // Form states
  const [inviteCode, setInviteCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [employeeName, setEmployeeName] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [department, setDepartment] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [importLegacy, setImportLegacy] = useState(true);

  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setLegacyExists(hasLegacyUnencryptedData());
    isBiometricAvailable().then(setBioSupported).catch(() => setBioSupported(false));
    listAccounts()
      .then((list) => {
        setAccounts(list);
        if (list.length > 0) {
          setUsername(list[0].displayUsername);
        }
        // Default to 'login' so users on a 2nd device (PC/phone) can sign in right away
        setMode('login');
      })
      .catch(() => setMode('login'))
      .finally(() => setLoadingList(false));
  }, []);

  const selectedAccount = accounts.find(
    (a) => a.displayUsername.toLowerCase() === username.trim().toLowerCase()
  );
  const canUseBiometric = mode === 'login' && bioSupported && Boolean(selectedAccount?.biometricEnabled);

  const strength = evaluatePasswordStrength(password);
  const strengthColors = ['bg-red-500', 'bg-orange-500', 'bg-amber-500', 'bg-sky-500', 'bg-emerald-600'];

  const handleBiometricLogin = async () => {
    if (!selectedAccount) return;
    setError('');
    setBioBusy(true);
    try {
      const session = await loginWithBiometric(selectedAccount.displayUsername, { rememberMe });
      onAuthenticated(session);
    } catch (err) {
      setError(err?.message || 'تعذر التحقق بالبصمة — يمكنك الدخول بكلمة المرور');
    } finally {
      setBioBusy(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const session = await loginAccount(username, password, { rememberMe });
        await offerBrowserPasswordSave(username.trim(), password, session.account.employeeLabel);
        setPassword('');
        onAuthenticated(session);
      } else {
        if (!inviteCode.trim()) {
          throw new Error('أدخل كود دعوة الشركة المطلوب لإنشاء الحساب');
        }
        if (!strength.valid) {
          throw new Error('كلمة المرور يجب أن تكون 8 أحرف على الأقل');
        }
        if (password !== confirmPassword) {
          throw new Error('كلمتا المرور غير متطابقتين');
        }
        const session = await registerAccount({
          inviteCode: inviteCode.trim(),
          username,
          password,
          employeeName,
          employeeCode,
          department,
          importLegacy: legacyExists && importLegacy,
          rememberMe,
        });
        await offerBrowserPasswordSave(username.trim(), password, session.account.employeeLabel);
        setPassword('');
        setConfirmPassword('');
        onAuthenticated(session);
      }
    } catch (err) {
      setError(err?.message || 'حدث خطأ أثناء التحقق');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-navy via-navy-dark to-slate-900 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        {/* Brand & Security Header */}
        <div className="text-center text-white space-y-2">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center shadow-lg">
            <ShieldCheck className="w-9 h-9 text-emerald-400" />
          </div>
          <h1 className="text-xl font-extrabold">نظام الحضور والمأموريات المشفّر</h1>
          <p className="text-xs text-sky-200/90">
            حساب موحّد ومزامنة مشفّرة (Zero-Knowledge AES-256) بين الموبايل والكمبيوتر
          </p>
        </div>

        {hasPendingTeam && (
          <div className="bg-sky-900/60 border border-sky-400/40 text-sky-100 rounded-2xl p-3 text-xs flex items-center gap-2">
            <Users className="w-4 h-4 text-sky-300 shrink-0" />
            <span>تم رصد رابط تحديث فروع الفريق — سجّل دخولك أولًا لتطبيقه بأمان على حسابك.</span>
          </div>
        )}

        {/* Auth Card */}
        <div className="bg-white rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 bg-slate-100 p-1.5 gap-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2.5 rounded-2xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                mode === 'login' ? 'bg-navy text-white shadow-xs' : 'text-slate-600 hover:text-navy'
              }`}
            >
              <LogIn className="w-4 h-4" />
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setUsername('');
                setPassword('');
                setConfirmPassword('');
                setError('');
              }}
              className={`py-2.5 rounded-2xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                mode === 'register' ? 'bg-navy text-white shadow-xs' : 'text-slate-600 hover:text-navy'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              حساب موظف جديد
            </button>
          </div>

          <form onSubmit={handleSubmit} method="post" className="p-5 space-y-3.5">
            {loadingList ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-navy" />
                جاري فحص الخزنة المشفّرة...
              </div>
            ) : (
              <>
                {/* Existing local accounts quick picker */}
                {mode === 'login' && accounts.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-500">
                      حسابات محفوظة على هذا الجهاز ({accounts.length})
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {accounts.map((acc) => {
                        const active = acc.displayUsername.toLowerCase() === username.trim().toLowerCase();
                        return (
                          <button
                            key={acc.usernameKey}
                            type="button"
                            onClick={() => {
                              setUsername(acc.displayUsername);
                              setError('');
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1 transition ${
                              active
                                ? 'bg-navy text-white border-navy'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {acc.biometricEnabled && (
                              <Fingerprint className={`w-3.5 h-3.5 ${active ? 'text-emerald-300' : 'text-emerald-600'}`} />
                            )}
                            <span>{acc.employeeLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Biometric 1-tap login button */}
                {canUseBiometric && (
                  <button
                    type="button"
                    disabled={bioBusy || busy}
                    onClick={handleBiometricLogin}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60"
                  >
                    {bioBusy ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        جاري التحقق من البصمة...
                      </>
                    ) : (
                      <>
                        <Fingerprint className="w-5 h-5" />
                        الدخول بالبصمة / الوجه ({selectedAccount.employeeLabel})
                      </>
                    )}
                  </button>
                )}

                {mode === 'login' && accounts.length === 0 && (
                  <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3 text-xs text-sky-900 leading-relaxed">
                    لو أنشأت حسابك على موبايلك أو جهاز آخر، أدخل اسم المستخدم وكلمة المرور هنا للمزامنة الفورية — أو اضغط <strong>حساب موظف جديد</strong> لأول مرة.
                  </div>
                )}

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                      <Ticket className="w-3.5 h-3.5 text-amber-600" />
                      كود دعوة الشركة (مطلوب لإنشاء الحساب فقط)
                    </label>
                    <input
                      type="text"
                      required
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      placeholder="اطلبه من المسؤول (مثال: PREGO2026)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50/40 text-sm font-bold uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-400/50"
                      dir="ltr"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">اسم المستخدم (أو الكود الوظيفي)</label>
                  <input
                    type="text"
                    name="username"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="مثال: helal أو 105"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-navy/30"
                  />
                </div>

                {mode === 'register' && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">اسم الموظف (يظهر في تقرير الـ HR)</label>
                      <input
                        type="text"
                        required
                        value={employeeName}
                        onChange={(e) => setEmployeeName(e.target.value)}
                        placeholder="مثال: أحمد محمد"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-navy/30"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">الكود الوظيفي (اختياري)</label>
                        <input
                          type="text"
                          value={employeeCode}
                          onChange={(e) => setEmployeeCode(e.target.value)}
                          placeholder="105"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">القسم (اختياري)</label>
                        <input
                          type="text"
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                          placeholder="التشغيل / الصيانة"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور</label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      name="password"
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? '8 أحرف على الأقل (أرقام وحروف)' : 'أدخل كلمة المرور'}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-navy/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label="إظهار أو إخفاء كلمة المرور"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {mode === 'register' && password.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      <div className="grid grid-cols-4 gap-1 h-1.5">
                        {[0, 1, 2, 3].map((i) => (
                          <div
                            key={i}
                            className={`rounded-full ${i < strength.score ? strengthColors[strength.score] : 'bg-slate-200'}`}
                          />
                        ))}
                      </div>
                      <div className="text-[11px] text-slate-500 flex justify-between">
                        <span>قوة كلمة المرور: <strong>{strength.label}</strong></span>
                        <span>مفتاح التشفير لا يُرسل للسيرفر</span>
                      </div>
                    </div>
                  )}
                </div>

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">تأكيد كلمة المرور</label>
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="أعد كتابة كلمة المرور"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-navy/30"
                    />
                  </div>
                )}

                {/* Remember Me checkbox */}
                <label className="flex items-start gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-navy shrink-0"
                  />
                  <div className="text-[11px] text-slate-700 leading-relaxed">
                    <span className="font-extrabold text-navy">تذكرني على هذا الجهاز</span> (دخول مباشر بدون إعادة كتابة كلمة المرور).
                  </div>
                </label>

                {mode === 'register' && legacyExists && (
                  <label className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={importLegacy}
                      onChange={(e) => setImportLegacy(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-emerald-700 shrink-0"
                    />
                    <span className="text-[11px] text-emerald-900 font-semibold leading-relaxed">
                      نقل بياناتي المحفوظة سابقًا على هذا الجهاز إلى الخزنة المشفّرة ومزامنتها تلقائيًا.
                    </span>
                  </label>
                )}

                {error && (
                  <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-xs font-bold flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || bioBusy}
                  className="w-full py-3 rounded-xl bg-navy hover:bg-navy-dark text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 transition"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      جاري التحقق وفك التشفير...
                    </>
                  ) : mode === 'login' ? (
                    <>
                      <Lock className="w-4 h-4" />
                      فتح الخزنة والدخول
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" />
                      إنشاء الحساب وتشفير البيانات
                    </>
                  )}
                </button>
              </>
            )}
          </form>
        </div>

        {/* Security Assurance Footer */}
        <div className="grid grid-cols-3 gap-2 text-center text-[10px] text-slate-300">
          <div className="bg-white/5 border border-white/10 rounded-xl p-2 space-y-1">
            <Cloud className="w-4 h-4 mx-auto text-sky-400" />
            <div className="font-bold text-white">مزامنة الأجهزة</div>
            <div>موبايل + كمبيوتر</div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-xl p-2 space-y-1">
            <ShieldCheck className="w-4 h-4 mx-auto text-emerald-400" />
            <div className="font-bold text-white">تشفير AES-256</div>
            <div>Zero-Knowledge</div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-xl p-2 space-y-1">
            <Fingerprint className="w-4 h-4 mx-auto text-violet-400" />
            <div className="font-bold text-white">بصمة + كود دعوة</div>
            <div>دخول محمي وسريع</div>
          </div>
        </div>
      </div>
    </div>
  );
}
