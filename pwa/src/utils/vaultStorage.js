import { DEFAULT_CONFIG } from '../data/defaultConfig.js';
import { todayIso } from './timelineEngine.js';
import {
  SALT_BYTES,
  randomBytes,
  bytesToB64,
  b64ToBytes,
  deriveKeyAndVerifier,
  constantTimeEqual,
  encryptJson,
  decryptJson,
} from './vaultCrypto.js';
import {
  registerBiometricCredential,
  verifyBiometricCredential,
} from './biometricAuth.js';
import {
  cloudGetAuthParams,
  cloudRegister,
  cloudLogin,
  cloudLogout,
  cloudFetchVault,
  cloudSaveSlice,
  cloudSaveFullVault,
  cloudChangePassword,
  cloudDeleteAccount,
  cloudResetPassword,
} from './cloudApi.js';

const VAULT_DB_NAME = 'PregoSecureVaultDB';
const VAULT_DB_VER = 2;
const ACCOUNTS_STORE = 'accounts';
const VAULTS_STORE = 'vaults';
const SESSIONS_STORE = 'sessions';
const BIOMETRICS_STORE = 'biometrics';

const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

// Legacy plaintext storage keys (to migrate & purge)
const LEGACY_CFG_KEY = 'prego_hr_config_v2';
const LEGACY_CFG_KEY_V1 = 'prego_hr_config_v1';
const LEGACY_CHECKINS_KEY = 'prego_hr_checkins_v1';
const LEGACY_RANGE_KEY = 'prego_hr_range_v1';
const LEGACY_DB_NAME = 'PregoHRTimelineDB';

const LOCKOUT_STEPS_SEC = [30, 120, 300, 600];

export function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function validateUsername(raw) {
  const norm = normalizeUsername(raw);
  if (norm.length < 2 || norm.length > 40) {
    return 'اسم المستخدم يجب أن يكون بين حرفين و40 حرفًا';
  }
  if (!/^[\u0600-\u06FFa-z0-9._\-\s]+$/i.test(norm)) {
    return 'اسم المستخدم يحتوي على رموز غير مسموح بها';
  }
  return null;
}

function openVaultDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ACCOUNTS_STORE)) {
        db.createObjectStore(ACCOUNTS_STORE, { keyPath: 'usernameKey' });
      }
      if (!db.objectStoreNames.contains(VAULTS_STORE)) {
        db.createObjectStore(VAULTS_STORE, { keyPath: 'usernameKey' });
      }
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(BIOMETRICS_STORE)) {
        db.createObjectStore(BIOMETRICS_STORE, { keyPath: 'usernameKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbDelete(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function mergeWithDefaultConfig(parsed) {
  if (!parsed || typeof parsed !== 'object') return structuredClone(DEFAULT_CONFIG);
  return {
    ...structuredClone(DEFAULT_CONFIG),
    ...parsed,
    employee: { ...DEFAULT_CONFIG.employee, ...(parsed.employee || {}) },
    home: { ...DEFAULT_CONFIG.home, ...(parsed.home || {}) },
    thresholds: { ...DEFAULT_CONFIG.thresholds, ...(parsed.thresholds || {}) },
    report_options: { ...DEFAULT_CONFIG.report_options, ...(parsed.report_options || {}) },
  };
}

export function hasLegacyUnencryptedData() {
  try {
    return Boolean(
      localStorage.getItem(LEGACY_CFG_KEY) ||
        localStorage.getItem(LEGACY_CFG_KEY_V1) ||
        localStorage.getItem(LEGACY_CHECKINS_KEY)
    );
  } catch {
    return false;
  }
}

async function readLegacyUnencryptedData() {
  let cfg = null;
  let checkins = [];
  let range = null;
  let compactTimeline = null;

  try {
    const rawCfg = localStorage.getItem(LEGACY_CFG_KEY);
    if (rawCfg) cfg = mergeWithDefaultConfig(JSON.parse(rawCfg));
    const rawCi = localStorage.getItem(LEGACY_CHECKINS_KEY);
    if (rawCi) checkins = JSON.parse(rawCi);
    const rawRange = localStorage.getItem(LEGACY_RANGE_KEY);
    if (rawRange) range = JSON.parse(rawRange);
  } catch {
    // ignore
  }

  try {
    compactTimeline = await new Promise((resolve) => {
      const req = indexedDB.open(LEGACY_DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('timelineStore')) {
          req.result.createObjectStore('timelineStore');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('timelineStore')) {
          db.close();
          resolve(null);
          return;
        }
        const tx = db.transaction('timelineStore', 'readonly');
        const g = tx.objectStore('timelineStore').get('latest');
        g.onsuccess = () => {
          const val = g.result || null;
          db.close();
          resolve(val);
        };
        g.onerror = () => {
          db.close();
          resolve(null);
        };
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    compactTimeline = null;
  }

  return { cfg, checkins, range, compactTimeline };
}

export async function purgeLegacyUnencryptedData() {
  try {
    localStorage.removeItem(LEGACY_CFG_KEY);
    localStorage.removeItem(LEGACY_CFG_KEY_V1);
    localStorage.removeItem(LEGACY_CHECKINS_KEY);
    localStorage.removeItem(LEGACY_RANGE_KEY);
  } catch {
    // ignore
  }
  try {
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(LEGACY_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  } catch {
    // ignore
  }
}

async function decryptVaultEnvelopes(vault, aesKey) {
  const cfg = mergeWithDefaultConfig(vault?.encryptedConfig ? await decryptJson(aesKey, vault.encryptedConfig) : null);
  const checkins = (vault?.encryptedCheckins ? await decryptJson(aesKey, vault.encryptedCheckins) : []) || [];
  const range = (vault?.encryptedRange ? await decryptJson(aesKey, vault.encryptedRange) : null) || {
    start: '2026-09-24',
    end: todayIso(),
  };
  const compactTimeline = vault?.encryptedTimeline ? await decryptJson(aesKey, vault.encryptedTimeline) : null;
  return { cfg, checkins, range, compactTimeline };
}

async function decryptFullVault(db, account, aesKey) {
  const vault = await idbGet(db, VAULTS_STORE, account.usernameKey);
  const data = await decryptVaultEnvelopes(vault, aesKey);
  return {
    account: {
      usernameKey: account.usernameKey,
      displayUsername: account.displayUsername,
      employeeLabel: data.cfg.employee?.name || account.employeeLabel || account.displayUsername,
      autoLockMin: account.autoLockMin ?? 15,
      biometricEnabled: Boolean(account.biometricEnabled),
    },
    aesKey,
    data,
  };
}

export async function listAccounts() {
  const db = await openVaultDB();
  try {
    const all = await idbGetAll(db, ACCOUNTS_STORE);
    return all
      .map((a) => ({
        usernameKey: a.usernameKey,
        displayUsername: a.displayUsername,
        employeeLabel: a.employeeLabel || a.displayUsername,
        biometricEnabled: Boolean(a.biometricEnabled),
        createdAt: a.createdAt,
      }))
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  } finally {
    db.close();
  }
}

export async function registerAccount({
  inviteCode = '',
  username,
  password,
  employeeName = '',
  employeeCode = '',
  department = '',
  importLegacy = false,
  rememberMe = true,
}) {
  const err = validateUsername(username);
  if (err) throw new Error(err);
  if (!password || password.length < 8) {
    throw new Error('كلمة المرور يجب أن تكون 8 أحرف على الأقل');
  }

  const usernameKey = normalizeUsername(username);

  let initialCfg = structuredClone(DEFAULT_CONFIG);
  let initialCheckins = [];
  let initialRange = { start: '2026-09-24', end: todayIso() };
  let initialTimeline = null;

  if (importLegacy) {
    const legacy = await readLegacyUnencryptedData();
    if (legacy.cfg) initialCfg = legacy.cfg;
    if (Array.isArray(legacy.checkins)) initialCheckins = legacy.checkins;
    if (legacy.range?.start && legacy.range?.end) initialRange = legacy.range;
    if (legacy.compactTimeline) initialTimeline = legacy.compactTimeline;
  }

  initialCfg.employee = {
    name: employeeName.trim() || initialCfg.employee?.name || '',
    code: employeeCode.trim() || initialCfg.employee?.code || '',
    department: department.trim() || initialCfg.employee?.department || '',
  };

  const salt = randomBytes(SALT_BYTES);
  const kdfSaltB64 = bytesToB64(salt);
  const { aesKey, verifier, iterations } = await deriveKeyAndVerifier(password, salt);

  const encryptedConfig = await encryptJson(aesKey, initialCfg);
  const encryptedCheckins = await encryptJson(aesKey, initialCheckins);
  const encryptedRange = await encryptJson(aesKey, initialRange);
  const encryptedTimeline = initialTimeline ? await encryptJson(aesKey, initialTimeline) : null;

  const employeeLabel = initialCfg.employee.name || username.trim();

  // Register on Cloudflare D1 first (enforces Invite Code & global uniqueness)
  await cloudRegister({
    inviteCode: String(inviteCode || '').trim(),
    username: username.trim(),
    employeeLabel,
    kdfSalt: kdfSaltB64,
    kdfIterations: iterations,
    clientVerifier: verifier,
    initialVault: {
      encryptedConfig,
      encryptedCheckins,
      encryptedRange,
      encryptedTimeline,
    },
  });

  // Persist local encrypted cache on this device too
  const db = await openVaultDB();
  try {
    const accountRecord = {
      usernameKey,
      displayUsername: username.trim(),
      employeeLabel,
      salt: kdfSaltB64,
      verifier,
      iterations,
      failedAttempts: 0,
      lockUntil: 0,
      autoLockMin: 15,
      biometricEnabled: false,
      createdAt: new Date().toISOString(),
    };

    const vaultRecord = {
      usernameKey,
      encryptedConfig,
      encryptedCheckins,
      encryptedRange,
      encryptedTimeline,
      updatedAt: new Date().toISOString(),
    };

    await idbPut(db, ACCOUNTS_STORE, accountRecord);
    await idbPut(db, VAULTS_STORE, vaultRecord);

    if (rememberMe) {
      await idbPut(db, SESSIONS_STORE, {
        id: 'active',
        usernameKey,
        aesKey,
        expiresAt: Date.now() + REMEMBER_TTL_MS,
      });
    } else {
      await idbDelete(db, SESSIONS_STORE, 'active');
    }

    if (importLegacy) {
      await purgeLegacyUnencryptedData();
    }

    return {
      account: {
        usernameKey: accountRecord.usernameKey,
        displayUsername: accountRecord.displayUsername,
        employeeLabel: accountRecord.employeeLabel,
        autoLockMin: accountRecord.autoLockMin,
        biometricEnabled: false,
      },
      aesKey,
      remembered: Boolean(rememberMe),
      cloudSynced: true,
      data: {
        cfg: initialCfg,
        checkins: initialCheckins,
        range: initialRange,
        compactTimeline: initialTimeline,
      },
    };
  } finally {
    db.close();
  }
}

async function loginAccountLocalFallback(username, password, { rememberMe = false } = {}) {
  const usernameKey = normalizeUsername(username);
  const db = await openVaultDB();
  try {
    const account = await idbGet(db, ACCOUNTS_STORE, usernameKey);
    if (!account) {
      throw new Error('لا يوجد اتصال بالإنترنت ولا توجد نسخة محلية محفوظة لهذا الحساب');
    }

    const now = Date.now();
    if (account.lockUntil && account.lockUntil > now) {
      const remSec = Math.ceil((account.lockUntil - now) / 1000);
      throw new Error(`تم قفل الحساب مؤقتًا لحمايته من التخمين — حاول بعد ${remSec} ثانية`);
    }

    const salt = b64ToBytes(account.salt);
    const { aesKey, verifier } = await deriveKeyAndVerifier(password, salt, account.iterations);

    if (!constantTimeEqual(verifier, account.verifier)) {
      const fails = (account.failedAttempts || 0) + 1;
      let lockUntil = 0;
      if (fails >= 5) {
        const stepIdx = Math.min(fails - 5, LOCKOUT_STEPS_SEC.length - 1);
        lockUntil = now + LOCKOUT_STEPS_SEC[stepIdx] * 1000;
      }
      await idbPut(db, ACCOUNTS_STORE, { ...account, failedAttempts: fails, lockUntil });
      if (lockUntil > now) {
        const secs = Math.ceil((lockUntil - now) / 1000);
        throw new Error(`محاولات خاطئة متكررة — تم قفل الحساب مؤقتًا لمدة ${secs} ثانية`);
      }
      const left = Math.max(0, 5 - fails);
      throw new Error(`اسم المستخدم أو كلمة المرور غير صحيحة (متبقي ${left} محاولات قبل القفل المؤقت)`);
    }

    if (account.failedAttempts || account.lockUntil) {
      await idbPut(db, ACCOUNTS_STORE, { ...account, failedAttempts: 0, lockUntil: 0 });
    }

    if (rememberMe) {
      await idbPut(db, SESSIONS_STORE, {
        id: 'active',
        usernameKey,
        aesKey,
        expiresAt: now + REMEMBER_TTL_MS,
      });
    } else {
      await idbDelete(db, SESSIONS_STORE, 'active');
    }

    const res = await decryptFullVault(db, account, aesKey);
    return { ...res, remembered: Boolean(rememberMe), cloudSynced: false };
  } finally {
    db.close();
  }
}

export async function loginAccount(username, password, { rememberMe = false } = {}) {
  const usernameKey = normalizeUsername(username);
  if (!usernameKey || !password) {
    throw new Error('أدخل اسم المستخدم وكلمة المرور');
  }

  // Try Zero-Knowledge Cloud login first (works from any device!)
  let params;
  try {
    params = await cloudGetAuthParams(username.trim());
  } catch (err) {
    if (err?.isNetworkError) {
      return loginAccountLocalFallback(username, password, { rememberMe });
    }
    throw err;
  }

  const saltBytes = b64ToBytes(params.kdfSalt);
  const iterations = Number(params.kdfIterations) || 210000;
  const { aesKey, verifier } = await deriveKeyAndVerifier(password, saltBytes, iterations);

  let cloudRes;
  try {
    cloudRes = await cloudLogin(username.trim(), verifier);
  } catch (err) {
    if (err?.isNetworkError) {
      return loginAccountLocalFallback(username, password, { rememberMe });
    }
    if (err?.status === 401) {
      // Check if user has a pre-v6 local account on this device that hasn't migrated to D1 yet
      const dbCheck = await openVaultDB();
      let hasLocal = false;
      try {
        hasLocal = Boolean(await idbGet(dbCheck, ACCOUNTS_STORE, usernameKey));
      } finally {
        dbCheck.close();
      }
      if (hasLocal) {
        const localRes = await loginAccountLocalFallback(username, password, { rememberMe });
        return { ...localRes, needsCloudMigration: true };
      }
    }
    throw err;
  }

  // Decrypt encrypted vault locally (server never saw password or aesKey)
  const data = await decryptVaultEnvelopes(cloudRes.vault, aesKey);

  // Cache encrypted copy in local IndexedDB (preserving local biometric setting if any)
  const db = await openVaultDB();
  try {
    const existingAcc = await idbGet(db, ACCOUNTS_STORE, cloudRes.account.usernameKey);
    const localAcc = {
      usernameKey: cloudRes.account.usernameKey,
      displayUsername: cloudRes.account.displayUsername,
      employeeLabel: data.cfg.employee?.name || cloudRes.account.employeeLabel || cloudRes.account.displayUsername,
      salt: params.kdfSalt,
      verifier,
      iterations,
      failedAttempts: 0,
      lockUntil: 0,
      autoLockMin: cloudRes.account.autoLockMin ?? 15,
      biometricEnabled: Boolean(existingAcc?.biometricEnabled),
      createdAt: existingAcc?.createdAt || new Date().toISOString(),
    };

    const localVault = {
      usernameKey: cloudRes.account.usernameKey,
      encryptedConfig: cloudRes.vault?.encryptedConfig || null,
      encryptedCheckins: cloudRes.vault?.encryptedCheckins || null,
      encryptedRange: cloudRes.vault?.encryptedRange || null,
      encryptedTimeline: cloudRes.vault?.encryptedTimeline || null,
      updatedAt: cloudRes.vault?.updatedAt || new Date().toISOString(),
    };

    await idbPut(db, ACCOUNTS_STORE, localAcc);
    await idbPut(db, VAULTS_STORE, localVault);

    if (rememberMe) {
      await idbPut(db, SESSIONS_STORE, {
        id: 'active',
        usernameKey: localAcc.usernameKey,
        aesKey,
        expiresAt: Date.now() + REMEMBER_TTL_MS,
      });
    } else {
      await idbDelete(db, SESSIONS_STORE, 'active');
    }

    return {
      account: {
        usernameKey: localAcc.usernameKey,
        displayUsername: localAcc.displayUsername,
        employeeLabel: localAcc.employeeLabel,
        autoLockMin: localAcc.autoLockMin,
        biometricEnabled: localAcc.biometricEnabled,
      },
      aesKey,
      remembered: Boolean(rememberMe),
      cloudSynced: true,
      data,
    };
  } finally {
    db.close();
  }
}

/**
 * Pulls latest encrypted vault from Cloudflare D1 and updates local IndexedDB cache.
 * Returns { account, data } or null if offline / session expired.
 */
export async function pullCloudVault(usernameKey, aesKey) {
  try {
    const res = await cloudFetchVault();
    if (!res?.ok || !res.vault) return null;
    if (res.account?.usernameKey && res.account.usernameKey !== usernameKey) return null;

    const data = await decryptVaultEnvelopes(res.vault, aesKey);
    const db = await openVaultDB();
    try {
      const existingAcc = await idbGet(db, ACCOUNTS_STORE, usernameKey);
      if (existingAcc) {
        await idbPut(db, ACCOUNTS_STORE, {
          ...existingAcc,
          employeeLabel: data.cfg.employee?.name || res.account.employeeLabel || existingAcc.employeeLabel,
          autoLockMin: res.account.autoLockMin ?? existingAcc.autoLockMin,
        });
      }
      await idbPut(db, VAULTS_STORE, {
        usernameKey,
        encryptedConfig: res.vault.encryptedConfig || null,
        encryptedCheckins: res.vault.encryptedCheckins || null,
        encryptedRange: res.vault.encryptedRange || null,
        encryptedTimeline: res.vault.encryptedTimeline || null,
        updatedAt: res.vault.updatedAt || new Date().toISOString(),
      });
    } finally {
      db.close();
    }

    return {
      account: {
        ...res.account,
        employeeLabel: data.cfg.employee?.name || res.account.employeeLabel,
      },
      data,
    };
  } catch {
    return null;
  }
}

export async function pushFullVaultToCloud(aesKey, currentData, meta = {}) {
  const fullVault = {
    encryptedConfig: await encryptJson(aesKey, currentData.cfg),
    encryptedCheckins: await encryptJson(aesKey, currentData.checkins),
    encryptedRange: await encryptJson(aesKey, currentData.range),
    encryptedTimeline: currentData.compactTimeline ? await encryptJson(aesKey, currentData.compactTimeline) : null,
  };
  await cloudSaveFullVault(fullVault, meta);
  return true;
}

export async function migrateLocalAccountToCloud({ inviteCode, usernameKey, aesKey, currentData }) {
  const db = await openVaultDB();
  let acc;
  try {
    acc = await idbGet(db, ACCOUNTS_STORE, usernameKey);
  } finally {
    db.close();
  }
  if (!acc) throw new Error('الحساب المحلي غير موجود');

  const initialVault = {
    encryptedConfig: await encryptJson(aesKey, currentData.cfg),
    encryptedCheckins: await encryptJson(aesKey, currentData.checkins),
    encryptedRange: await encryptJson(aesKey, currentData.range),
    encryptedTimeline: currentData.compactTimeline ? await encryptJson(aesKey, currentData.compactTimeline) : null,
  };

  await cloudRegister({
    inviteCode: String(inviteCode || '').trim(),
    username: acc.displayUsername,
    employeeLabel: currentData.cfg.employee?.name || acc.employeeLabel || acc.displayUsername,
    kdfSalt: acc.salt,
    kdfIterations: acc.iterations,
    clientVerifier: acc.verifier,
    initialVault,
  });

  return { ok: true };
}

export async function resetAccountPassword({ inviteCode, username, newPassword, rememberMe = true }) {
  const err = validateUsername(username);
  if (err) throw new Error(err);
  if (!inviteCode || !String(inviteCode).trim()) {
    throw new Error('أدخل كود الدعوة المطلوب لإعادة تعيين كلمة المرور');
  }
  if (!newPassword || newPassword.length < 8) {
    throw new Error('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل');
  }

  const usernameKey = normalizeUsername(username);
  const initialCfg = structuredClone(DEFAULT_CONFIG);
  const initialCheckins = [];
  const initialRange = { start: '2026-09-24', end: todayIso() };
  const initialTimeline = null;

  const salt = randomBytes(SALT_BYTES);
  const kdfSaltB64 = bytesToB64(salt);
  const { aesKey, verifier, iterations } = await deriveKeyAndVerifier(newPassword, salt);

  const encryptedConfig = await encryptJson(aesKey, initialCfg);
  const encryptedCheckins = await encryptJson(aesKey, initialCheckins);
  const encryptedRange = await encryptJson(aesKey, initialRange);

  const cloudRes = await cloudResetPassword({
    inviteCode: String(inviteCode).trim(),
    username: username.trim(),
    kdfSalt: kdfSaltB64,
    kdfIterations: iterations,
    clientVerifier: verifier,
    initialVault: {
      encryptedConfig,
      encryptedCheckins,
      encryptedRange,
      encryptedTimeline: null,
    },
  });

  const db = await openVaultDB();
  try {
    const accountRecord = {
      usernameKey,
      displayUsername: cloudRes.account?.displayUsername || username.trim(),
      employeeLabel: cloudRes.account?.employeeLabel || username.trim(),
      salt: kdfSaltB64,
      verifier,
      iterations,
      failedAttempts: 0,
      lockUntil: 0,
      autoLockMin: cloudRes.account?.autoLockMin ?? 15,
      biometricEnabled: false,
      createdAt: new Date().toISOString(),
    };

    const vaultRecord = {
      usernameKey,
      encryptedConfig,
      encryptedCheckins,
      encryptedRange,
      encryptedTimeline: null,
      updatedAt: new Date().toISOString(),
    };

    await idbPut(db, ACCOUNTS_STORE, accountRecord);
    await idbPut(db, VAULTS_STORE, vaultRecord);
    await idbDelete(db, BIOMETRICS_STORE, usernameKey);

    if (rememberMe) {
      await idbPut(db, SESSIONS_STORE, {
        id: 'active',
        usernameKey,
        aesKey,
        expiresAt: Date.now() + REMEMBER_TTL_MS,
      });
    } else {
      await idbDelete(db, SESSIONS_STORE, 'active');
    }

    return {
      account: {
        usernameKey: accountRecord.usernameKey,
        displayUsername: accountRecord.displayUsername,
        employeeLabel: accountRecord.employeeLabel,
        autoLockMin: accountRecord.autoLockMin,
        biometricEnabled: false,
      },
      aesKey,
      remembered: Boolean(rememberMe),
      cloudSynced: true,
      data: {
        cfg: initialCfg,
        checkins: initialCheckins,
        range: initialRange,
        compactTimeline: initialTimeline,
      },
    };
  } finally {
    db.close();
  }
}

export async function restoreRememberedSession() {
  const db = await openVaultDB();
  try {
    const rec = await idbGet(db, SESSIONS_STORE, 'active');
    if (!rec || !rec.usernameKey || !rec.aesKey) return null;
    if (rec.expiresAt && rec.expiresAt < Date.now()) {
      await idbDelete(db, SESSIONS_STORE, 'active');
      return null;
    }
    const account = await idbGet(db, ACCOUNTS_STORE, rec.usernameKey);
    if (!account) {
      await idbDelete(db, SESSIONS_STORE, 'active');
      return null;
    }
    const res = await decryptFullVault(db, account, rec.aesKey);
    return { ...res, remembered: true };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function setRememberSession(usernameKey, aesKey, enabled) {
  const db = await openVaultDB();
  try {
    if (enabled && usernameKey && aesKey) {
      await idbPut(db, SESSIONS_STORE, {
        id: 'active',
        usernameKey,
        aesKey,
        expiresAt: Date.now() + REMEMBER_TTL_MS,
      });
    } else {
      await idbDelete(db, SESSIONS_STORE, 'active');
    }
  } finally {
    db.close();
  }
}

export async function clearRememberedSession() {
  const db = await openVaultDB();
  try {
    await idbDelete(db, SESSIONS_STORE, 'active');
  } finally {
    db.close();
  }
  cloudLogout().catch(() => {});
}

export async function enableBiometricForAccount(usernameKey, displayName, aesKey) {
  const bio = await registerBiometricCredential({ usernameKey, displayName });
  const db = await openVaultDB();
  try {
    const acc = await idbGet(db, ACCOUNTS_STORE, usernameKey);
    if (!acc) throw new Error('الحساب غير موجود');

    await idbPut(db, BIOMETRICS_STORE, {
      usernameKey,
      credentialId: bio.credentialId,
      prfSalt: bio.prfSalt,
      usesPrf: bio.usesPrf,
      aesKey,
      registeredAt: bio.registeredAt,
    });

    await idbPut(db, ACCOUNTS_STORE, { ...acc, biometricEnabled: true });
    return { usesPrf: bio.usesPrf };
  } finally {
    db.close();
  }
}

export async function disableBiometricForAccount(usernameKey) {
  const db = await openVaultDB();
  try {
    await idbDelete(db, BIOMETRICS_STORE, usernameKey);
    const acc = await idbGet(db, ACCOUNTS_STORE, usernameKey);
    if (acc) {
      await idbPut(db, ACCOUNTS_STORE, { ...acc, biometricEnabled: false });
    }
  } finally {
    db.close();
  }
}

export async function loginWithBiometric(username, { rememberMe = false } = {}) {
  const usernameKey = normalizeUsername(username);
  if (!usernameKey) throw new Error('اختر حسابك أولًا');

  const db = await openVaultDB();
  try {
    const account = await idbGet(db, ACCOUNTS_STORE, usernameKey);
    const bioRec = await idbGet(db, BIOMETRICS_STORE, usernameKey);
    if (!account || !bioRec || !bioRec.aesKey) {
      throw new Error('البصمة غير مفعّلة لهذا الحساب — سجّل الدخول بكلمة المرور ثم فعّلها من الإعدادات');
    }

    await verifyBiometricCredential(bioRec);

    if (account.failedAttempts || account.lockUntil) {
      await idbPut(db, ACCOUNTS_STORE, { ...account, failedAttempts: 0, lockUntil: 0 });
    }

    if (rememberMe) {
      await idbPut(db, SESSIONS_STORE, {
        id: 'active',
        usernameKey,
        aesKey: bioRec.aesKey,
        expiresAt: Date.now() + REMEMBER_TTL_MS,
      });
    }

    const res = await decryptFullVault(db, account, bioRec.aesKey);
    return { ...res, remembered: Boolean(rememberMe), cloudVerifier: account.verifier };
  } finally {
    db.close();
  }
}

export async function refreshCloudCookieSilently(username, verifier) {
  if (!username || !verifier) return false;
  try {
    await cloudLogin(username, verifier);
    return true;
  } catch {
    return false;
  }
}

export async function saveEncryptedSlice(usernameKey, aesKey, sliceKey, value, metaUpdate = null) {
  const encrypted = value === null ? null : await encryptJson(aesKey, value);
  const db = await openVaultDB();
  try {
    const existing = (await idbGet(db, VAULTS_STORE, usernameKey)) || { usernameKey };
    await idbPut(db, VAULTS_STORE, {
      ...existing,
      [sliceKey]: encrypted,
      updatedAt: new Date().toISOString(),
    });
    if (metaUpdate) {
      const acc = await idbGet(db, ACCOUNTS_STORE, usernameKey);
      if (acc) {
        await idbPut(db, ACCOUNTS_STORE, { ...acc, ...metaUpdate });
      }
    }
  } finally {
    db.close();
  }

  try {
    await cloudSaveSlice({
      sliceKey,
      envelope: encrypted,
      ...(metaUpdate?.employeeLabel ? { employeeLabel: metaUpdate.employeeLabel } : {}),
    });
    return { synced: true };
  } catch {
    return { synced: false };
  }
}

export async function updateAutoLockMinutes(usernameKey, minutes) {
  const mins = Number(minutes) || 15;
  const db = await openVaultDB();
  try {
    const acc = await idbGet(db, ACCOUNTS_STORE, usernameKey);
    if (acc) {
      await idbPut(db, ACCOUNTS_STORE, { ...acc, autoLockMin: mins });
    }
  } finally {
    db.close();
  }
  await cloudSaveSlice({ autoLockMin: mins }).catch(() => {});
}

export async function changeAccountPassword(usernameKey, currentPassword, newPassword, currentData) {
  if (!newPassword || newPassword.length < 8) {
    throw new Error('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل');
  }
  const db = await openVaultDB();
  let acc;
  try {
    acc = await idbGet(db, ACCOUNTS_STORE, usernameKey);
  } finally {
    db.close();
  }
  if (!acc) throw new Error('الحساب غير موجود');

  const oldSalt = b64ToBytes(acc.salt);
  const oldDerived = await deriveKeyAndVerifier(currentPassword, oldSalt, acc.iterations);
  if (!constantTimeEqual(oldDerived.verifier, acc.verifier)) {
    throw new Error('كلمة المرور الحالية غير صحيحة');
  }

  const newSalt = randomBytes(SALT_BYTES);
  const newSaltB64 = bytesToB64(newSalt);
  const { aesKey: newAesKey, verifier: newVerifier, iterations } = await deriveKeyAndVerifier(newPassword, newSalt);

  const newVault = {
    encryptedConfig: await encryptJson(newAesKey, currentData.cfg),
    encryptedCheckins: await encryptJson(newAesKey, currentData.checkins),
    encryptedRange: await encryptJson(newAesKey, currentData.range),
    encryptedTimeline: currentData.compactTimeline ? await encryptJson(newAesKey, currentData.compactTimeline) : null,
  };

  // Update cloud first so devices stay consistent
  await cloudChangePassword({
    currentClientVerifier: oldDerived.verifier,
    newKdfSalt: newSaltB64,
    newKdfIterations: iterations,
    newClientVerifier: newVerifier,
    newVault,
  });

  const db2 = await openVaultDB();
  try {
    await idbPut(db2, VAULTS_STORE, {
      usernameKey,
      ...newVault,
      updatedAt: new Date().toISOString(),
    });
    await idbPut(db2, ACCOUNTS_STORE, {
      ...acc,
      salt: newSaltB64,
      verifier: newVerifier,
      iterations,
      failedAttempts: 0,
      lockUntil: 0,
      biometricEnabled: false,
    });
    await idbDelete(db2, SESSIONS_STORE, 'active');
    await idbDelete(db2, BIOMETRICS_STORE, usernameKey);
  } finally {
    db2.close();
  }

  return { aesKey: newAesKey };
}

export async function deleteAccountAndWipe(usernameKey, password) {
  const db = await openVaultDB();
  let acc;
  try {
    acc = await idbGet(db, ACCOUNTS_STORE, usernameKey);
  } finally {
    db.close();
  }
  if (!acc) throw new Error('الحساب غير موجود');

  const salt = b64ToBytes(acc.salt);
  const derived = await deriveKeyAndVerifier(password, salt, acc.iterations);
  if (!constantTimeEqual(derived.verifier, acc.verifier)) {
    throw new Error('كلمة المرور غير صحيحة — لم يتم حذف الحساب');
  }

  try {
    await cloudDeleteAccount(derived.verifier);
  } catch (err) {
    if (!err?.isNetworkError) throw err;
  }

  const db2 = await openVaultDB();
  try {
    await idbDelete(db2, VAULTS_STORE, usernameKey);
    await idbDelete(db2, ACCOUNTS_STORE, usernameKey);
    await idbDelete(db2, BIOMETRICS_STORE, usernameKey);
    const sess = await idbGet(db2, SESSIONS_STORE, 'active');
    if (sess?.usernameKey === usernameKey) {
      await idbDelete(db2, SESSIONS_STORE, 'active');
    }
  } finally {
    db2.close();
  }
}
