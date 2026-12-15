import { DEFAULT_CONFIG } from '../data/defaultConfig';

const CFG_KEY = 'prego_hr_config_v2';
const CHECKINS_KEY = 'prego_hr_checkins_v1';
const RANGE_KEY = 'prego_hr_range_v1';
const DB_NAME = 'PregoHRTimelineDB';
const STORE_NAME = 'timelineStore';

export function loadConfig() {
  try {
    const raw = localStorage.getItem(CFG_KEY);
    if (!raw) return structuredClone(DEFAULT_CONFIG);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_CONFIG),
      ...parsed,
      employee: { ...DEFAULT_CONFIG.employee, ...(parsed.employee || {}) },
      home: { ...DEFAULT_CONFIG.home, ...(parsed.home || {}) },
      thresholds: { ...DEFAULT_CONFIG.thresholds, ...(parsed.thresholds || {}) },
      report_options: { ...DEFAULT_CONFIG.report_options, ...(parsed.report_options || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
}

export function loadCheckins() {
  try {
    return JSON.parse(localStorage.getItem(CHECKINS_KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveCheckins(list) {
  localStorage.setItem(CHECKINS_KEY, JSON.stringify(list));
}

export function loadRange(fallbackStart, fallbackEnd) {
  try {
    const raw = JSON.parse(localStorage.getItem(RANGE_KEY) || 'null');
    if (raw?.start && raw?.end) return raw;
  } catch {
    // ignore
  }
  return { start: fallbackStart, end: fallbackEnd };
}

export function saveRange(range) {
  localStorage.setItem(RANGE_KEY, JSON.stringify(range));
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCompactTimeline(compact) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(compact, 'latest');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadCompactTimeline() {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get('latest');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}
