import { getOfflineDistrictName } from './placeResolver.js';

const ARABIC_DIGIT_MAP = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

export const AR_DAYS_JS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function normalizeDigits(str) {
  if (typeof str !== 'string') return str;
  return str.replace(/[٠-٩]/g, (ch) => ARABIC_DIGIT_MAP[ch] || ch);
}

export function parseIsoWithOffset(raw) {
  const s = normalizeDigits(raw);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?([+-])(\d{2}):(\d{2})$/);
  if (!m) {
    const dt = new Date(s);
    const utcMs = dt.getTime();
    const offMin = -dt.getTimezoneOffset();
    const shifted = new Date(utcMs + offMin * 60000);
    const dateStr = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
    return { utcMs, offsetMin: offMin, dateStr, hour: shifted.getUTCHours() };
  }
  const [, datePart, hh, mm, ss, sign, oh, om] = m;
  const offsetMin = (sign === '+' ? 1 : -1) * (parseInt(oh, 10) * 60 + parseInt(om, 10));
  const [y, mo, d] = datePart.split('-').map(Number);
  const utcMs = Date.UTC(y, mo - 1, d, parseInt(hh, 10), parseInt(mm, 10), parseInt(ss, 10)) - offsetMin * 60000;
  return { utcMs, offsetMin, dateStr: datePart, hour: parseInt(hh, 10) };
}

export function parseLatLng(raw) {
  const cleaned = normalizeDigits(String(raw)).replace(/°/g, '');
  const parts = cleaned.split(',');
  if (parts.length !== 2) return null;
  const lat = parseFloat(parts[0].trim());
  const lon = parseFloat(parts[1].trim());
  if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
  return [lat, lon];
}

export function parseCoordsOrUrl(input) {
  const s = normalizeDigits(String(input || '')).trim();
  const m3d = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (m3d) return [parseFloat(m3d[1]), parseFloat(m3d[2])];
  const mAt = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (mAt) return [parseFloat(mAt[1]), parseFloat(mAt[2])];
  const mPlain = s.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (mPlain) return [parseFloat(mPlain[1]), parseFloat(mPlain[2])];
  return null;
}

export function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const p1 = toRad(a[0]);
  const p2 = toRad(b[0]);
  const dp = toRad(b[0] - a[0]);
  const dl = toRad(b[1] - a[1]);
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function mergeHours(intervals) {
  if (!intervals.length) return 0;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const [s, e] = sorted[i];
    if (s <= merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    } else {
      merged.push([s, e]);
    }
  }
  return merged.reduce((acc, [s, e]) => acc + (e - s) / 3600000, 0);
}

export function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function extractCompactTimeline(rawData) {
  const segs = Array.isArray(rawData?.semanticSegments) ? rawData.semanticSegments : [];
  const raws = Array.isArray(rawData?.rawSignals) ? rawData.rawSignals : [];

  // Auto-detect employee HOME from userLocationProfile if available
  let detectedHome = null;
  const freq = rawData?.userLocationProfile?.frequentPlaces;
  if (Array.isArray(freq)) {
    const homePlace = freq.find((p) => p.label === 'HOME' && p.placeLocation);
    if (homePlace) {
      const pt = parseLatLng(homePlace.placeLocation);
      if (pt) detectedHome = { lat: pt[0], lon: pt[1] };
    }
  }

  const visits = [];
  const workGpsCounts = {};
  let minDate = null;
  let maxDate = null;

  const trackDate = (ds) => {
    if (!ds) return;
    if (!minDate || ds < minDate) minDate = ds;
    if (!maxDate || ds > maxDate) maxDate = ds;
  };

  for (const s of segs) {
    if (s.visit && s.startTime && s.endTime) {
      const ll = s.visit?.topCandidate?.placeLocation?.latLng;
      const pt = ll ? parseLatLng(ll) : null;
      if (pt) {
        const st = parseIsoWithOffset(s.startTime);
        const et = parseIsoWithOffset(s.endTime);
        trackDate(st.dateStr);
        trackDate(et.dateStr);
        visits.push({
          sMs: st.utcMs,
          eMs: et.utcMs,
          off: st.offsetMin,
          sDate: st.dateStr,
          eDate: et.dateStr,
          lat: pt[0],
          lon: pt[1],
        });
      }
    } else if (Array.isArray(s.timelinePath)) {
      for (const pt of s.timelinePath) {
        if (pt.time) {
          const t = parseIsoWithOffset(pt.time);
          trackDate(t.dateStr);
          if (t.hour >= 9 && t.hour < 18) {
            workGpsCounts[t.dateStr] = (workGpsCounts[t.dateStr] || 0) + 1;
          }
        }
      }
    }
  }

  for (const rs of raws) {
    const ts = rs?.position?.timestamp;
    if (ts) {
      const t = parseIsoWithOffset(ts);
      trackDate(t.dateStr);
      if (t.hour >= 9 && t.hour < 18) {
        workGpsCounts[t.dateStr] = (workGpsCounts[t.dateStr] || 0) + 1;
      }
    }
  }

  return {
    visits,
    workGpsCounts,
    detectedHome,
    minDate: minDate || todayIso(),
    maxDate: maxDate || todayIso(),
    visitCount: visits.length,
    importedAt: new Date().toISOString(),
  };
}

export function listDatesBetween(startStr, endStr) {
  const out = [];
  const [sy, sm, sd] = startStr.split('-').map(Number);
  const [ey, em, ed] = endStr.split('-').map(Number);
  let cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  while (cur <= end) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    out.push({ dateStr: `${y}-${m}-${d}`, weekdayJs: cur.getUTCDay(), y, m: cur.getUTCMonth() + 1, d: cur.getUTCDate() });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

export function getMainOffice(cfg) {
  const locs = cfg.locations || [];
  if (!cfg.main_office_id) return null;
  return locs.find((l) => l.id === cfg.main_office_id && l.active !== false) || null;
}

export function getMissionBranches(cfg) {
  const locs = cfg.locations || [];
  return locs.filter((l) => l.active !== false && l.id !== cfg.main_office_id);
}

export function evaluateRecords(compactTimeline, cfg, startStr, endStr, liveCheckins = []) {
  const days = listDatesBetween(startStr, endStr);
  const visits = compactTimeline?.visits || [];
  const workGpsCounts = compactTimeline?.workGpsCounts || {};
  const hasTimeline = Boolean(compactTimeline && visits.length > 0);

  const effectiveHome =
    cfg.home?.lat != null && cfg.home?.lon != null
      ? [cfg.home.lat, cfg.home.lon]
      : cfg.home?.auto_detect_from_timeline !== false && compactTimeline?.detectedHome
      ? [compactTimeline.detectedHome.lat, compactTimeline.detectedHome.lon]
      : null;
  const homeRad = cfg.home?.radius_m ?? 350;
  const exclusions = (cfg.personal_exclusions || []).map((e) => ({ pt: [e.lat, e.lon], rad: e.radius_m }));

  const mainOffice = getMainOffice(cfg);
  const activeBranches = getMissionBranches(cfg);

  const minMainH = Number(cfg.thresholds?.main_office_min_hours ?? 3.0);
  const minBranchH = Number(cfg.thresholds?.branch_mission_min_hours ?? 0.75);
  const minPassH = Number(cfg.thresholds?.pass_by_min_hours ?? 0.2);
  const minGpsPts = Number(cfg.thresholds?.min_workday_gps_points_09_18 ?? 3);
  const weekendSet = new Set(cfg.weekend_weekdays_js ?? [5, 6]);
  const officialHolidays = cfg.official_holidays || {};
  const manualOverrides = cfg.manual_overrides || {};

  const checkinsByDate = {};
  for (const ci of liveCheckins) {
    if (!checkinsByDate[ci.dateStr]) checkinsByDate[ci.dateStr] = [];
    checkinsByDate[ci.dateStr].push(ci);
  }

  const records = [];
  for (let i = 0; i < days.length; i++) {
    const { dateStr, weekdayJs, y, m, d } = days[i];
    const arDay = AR_DAYS_JS[weekdayJs];
    const isWknd = weekendSet.has(weekdayJs);

    const byLoc = {};
    if (mainOffice) byLoc[mainOffice.id] = [];
    for (const br of activeBranches) byLoc[br.id] = [];

    for (const v of visits) {
      if (v.eDate < dateStr || v.sDate > dateStr) continue;
      const dayStartUtc = Date.UTC(y, m - 1, d, 0, 0, 0) - v.off * 60000;
      const dayEndUtc = dayStartUtc + 86400000;
      const os = Math.max(v.sMs, dayStartUtc);
      const oe = Math.min(v.eMs, dayEndUtc);
      if (oe <= os) continue;

      const p = [v.lat, v.lon];
      if (effectiveHome && haversineMeters(p, effectiveHome) <= homeRad) continue;
      if (exclusions.some((ex) => haversineMeters(p, ex.pt) <= ex.rad)) continue;
      if (mainOffice && haversineMeters(p, [mainOffice.lat, mainOffice.lon]) <= mainOffice.radius_m) {
        byLoc[mainOffice.id].push([os, oe]);
        continue;
      }
      for (const br of activeBranches) {
        if (haversineMeters(p, [br.lat, br.lon]) <= br.radius_m) {
          byLoc[br.id].push([os, oe]);
          break;
        }
      }
    }

    const hours = {};
    for (const k of Object.keys(byLoc)) hours[k] = mergeHours(byLoc[k]);

    const dayCheckins = checkinsByDate[dateStr] || [];
    for (const ci of dayCheckins) {
      if (mainOffice && ci.locationId === mainOffice.id) {
        hours[mainOffice.id] = Math.max(hours[mainOffice.id] || 0, minMainH);
      } else if (hours[ci.locationId] !== undefined) {
        hours[ci.locationId] = Math.max(hours[ci.locationId] || 0, minBranchH);
      }
    }

    const locsClean = [];
    if (mainOffice && (hours[mainOffice.id] || 0) >= minPassH) locsClean.push(mainOffice.name);
    for (const br of activeBranches) {
      if ((hours[br.id] || 0) >= minPassH) locsClean.push(br.name);
    }

    const mainH = mainOffice ? hours[mainOffice.id] || 0 : 0;
    const hasMain = Boolean(mainOffice && mainH >= minMainH);
    const hasMission = activeBranches.some((br) => (hours[br.id] || 0) >= minBranchH);
    const gpsCnt = workGpsCounts[dateStr] || 0;

    let status;
    let location;
    let note;

    if (manualOverrides[dateStr]) {
      const ov = manualOverrides[dateStr];
      status = ov.status;
      location = ov.location;
      note = ov.note;
    } else if (officialHolidays[dateStr]) {
      status = 'عطلة رسمية';
      location = '—';
      note = officialHolidays[dateStr];
    } else if (dateStr === endStr && mainOffice && mainH > 0 && !hasMain && dayCheckins.length === 0) {
      status = 'حضور (يوم جاري)';
      location = mainOffice.name;
      note = 'يوم عمل جاري حتى تاريخ إعداد التقرير';
    } else if (isWknd) {
      if (hasMain || hasMission || mainH >= minBranchH) {
        status = 'مأمورية (عطلة أسبوعية)';
        location = locsClean.join(' + ');
        note = 'تكليف عمل / مأمورية خلال العطلة الأسبوعية (يستحق بدل راحة)';
      } else {
        status = 'عطلة أسبوعية';
        location = '—';
        note = 'عطلة نهاية الأسبوع';
      }
    } else if (hasMain && hasMission) {
      status = 'حضور + مأمورية';
      location = locsClean.join(' + ');
      note = 'تواجد بالمقر الرئيسي مع مأمورية خارجية';
    } else if (hasMain) {
      status = 'حضور';
      location = locsClean.join(' + ');
      note = locsClean.length > 1 ? 'يوم عمل بالمقر الرئيسي مع مرور بفرع آخر' : 'يوم عمل بالمقر الرئيسي';
    } else if (hasMission) {
      status = 'مأمورية';
      location = locsClean.join(' + ');
      note = 'مأمورية عمل خارج المقر الرئيسي';
    } else if (hasTimeline && gpsCnt < minGpsPts && dayCheckins.length === 0) {
      status = 'مراجعة (انقطاع GPS)';
      location = '—';
      note = 'لم يسجّل الهاتف إشارات موقع كافية نهارًا — يُرجى المراجعة قبل الخصم';
    } else {
      status = 'إجازة';
      location = '—';
      note = 'يوم إجازة (بدون حضور بمقرات العمل)';
    }

    records.push({
      idx: i + 1,
      dateStr,
      day: arDay,
      weekdayJs,
      status,
      location,
      note,
      gpsWorkPts: gpsCnt,
      isManual: Boolean(manualOverrides[dateStr]),
      hasCheckin: dayCheckins.length > 0,
    });
  }

  return records;
}

export function summarizeRecords(records, cfg) {
  const counts = {
    'حضور': 0,
    'حضور + مأمورية': 0,
    'حضور (يوم جاري)': 0,
    'مأمورية': 0,
    'مأمورية (عطلة أسبوعية)': 0,
    'إجازة': 0,
    'مراجعة (انقطاع GPS)': 0,
    'عطلة رسمية': 0,
    'عطلة أسبوعية': 0,
  };
  for (const r of records) {
    counts[r.status] = (counts[r.status] || 0) + 1;
  }

  const workTotal =
    counts['حضور'] +
    counts['حضور + مأمورية'] +
    counts['حضور (يوم جاري)'] +
    counts['مأمورية'] +
    counts['مأمورية (عطلة أسبوعية)'];
  const nonWorkTotal =
    counts['إجازة'] +
    counts['مراجعة (انقطاع GPS)'] +
    counts['عطلة رسمية'] +
    counts['عطلة أسبوعية'];
  const grandTotal = workTotal + nonWorkTotal;

  const leaveRecs = records.filter((r) => r.status === 'إجازة');
  const gpsReviewRecs = records.filter((r) => r.status === 'مراجعة (انقطاع GPS)');
  const missionRecs = records.filter((r) => r.status.includes('مأمورية'));
  const fridayMissions = missionRecs.filter((r) => r.status === 'مأمورية (عطلة أسبوعية)' && r.weekdayJs === 5);

  const compOff = cfg.report_options?.deduct_weekend_missions_as_comp_off !== false ? counts['مأمورية (عطلة أسبوعية)'] : 0;
  const netLeaves = counts['إجازة'] - compOff;

  const activeLocs = (cfg.locations || []).filter((l) => l.active !== false);
  const branchStats = activeLocs
    .map((b) => {
      const matched = missionRecs.filter((r) => r.location.includes(b.name));
      const wknd = matched.filter((r) => r.status === 'مأمورية (عطلة أسبوعية)').length;
      return {
        id: b.id,
        name: b.name,
        total: matched.length,
        work: matched.length - wknd,
        wknd,
        lastDate: matched.length ? matched[matched.length - 1].dateStr : '—',
      };
    })
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ar'));

  return {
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
  };
}

export function findNearestWorkLocation(lat, lon, cfg) {
  const candidates = (cfg.locations || [])
    .filter((l) => l.active !== false)
    .map((l) => ({
      ...l,
      isMain: l.id === cfg.main_office_id,
      dist: Math.round(haversineMeters([lat, lon], [l.lat, l.lon])),
    }))
    .sort((a, b) => a.dist - b.dist);
  return { nearest: candidates[0] || null, all: candidates };
}

function formatUtcWithOffsetHHMM(utcMs, offsetMin) {
  const shifted = new Date(utcMs + offsetMin * 60000);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatDurationAr(minutes) {
  const total = Math.max(1, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} دقيقة`;
  if (m === 0) return h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : `${h} ساعات`;
  return `${h} س ${m} د`;
}

/**
 * Returns chronological private stops for a single dateStr (local-only inspector; never exported to HR Excel).
 */
export function getDayStops(compactTimeline, cfg, dateStr, liveCheckins = []) {
  const visits = compactTimeline?.visits || [];
  const workGpsPts = compactTimeline?.workGpsCounts?.[dateStr] || 0;
  const [y, m, d] = dateStr.split('-').map(Number);

  const effectiveHome =
    cfg.home?.lat != null && cfg.home?.lon != null
      ? [cfg.home.lat, cfg.home.lon]
      : cfg.home?.auto_detect_from_timeline !== false && compactTimeline?.detectedHome
      ? [compactTimeline.detectedHome.lat, compactTimeline.detectedHome.lon]
      : null;
  const homeRad = cfg.home?.radius_m ?? 350;
  const exclusions = cfg.personal_exclusions || [];
  const savedPlaces = cfg.saved_places || [];
  const mainOffice = getMainOffice(cfg);
  const allActiveLocs = (cfg.locations || []).filter((l) => l.active !== false);

  const stops = [];

  for (const v of visits) {
    if (v.eDate < dateStr || v.sDate > dateStr) continue;
    const off = typeof v.off === 'number' ? v.off : 120;
    const dayStartUtc = Date.UTC(y, m - 1, d, 0, 0, 0) - off * 60000;
    const dayEndUtc = dayStartUtc + 86400000;
    const os = Math.max(v.sMs, dayStartUtc);
    const oe = Math.min(v.eMs, dayEndUtc);
    if (oe <= os) continue;

    const durationMin = Math.max(1, Math.round((oe - os) / 60000));
    const pt = [v.lat, v.lon];

    let category = 'unknown';
    let label = 'موقع آخر';
    let savedPlaceHit = null;
    let offlineDistrict = null;
    let matchedRadius = null;
    let matchedDist = null;

    if (effectiveHome && haversineMeters(pt, effectiveHome) <= homeRad) {
      category = 'home';
      label = 'المنزل';
      matchedDist = Math.round(haversineMeters(pt, effectiveHome));
      matchedRadius = homeRad;
    } else {
      const exHit = exclusions.find((ex) => haversineMeters(pt, [ex.lat, ex.lon]) <= (ex.radius_m || 350));
      if (exHit) {
        category = 'excluded';
        label = `${exHit.name} (مستبعد شخصيًا)`;
        matchedDist = Math.round(haversineMeters(pt, [exHit.lat, exHit.lon]));
        matchedRadius = exHit.radius_m || 350;
      } else if (mainOffice && haversineMeters(pt, [mainOffice.lat, mainOffice.lon]) <= mainOffice.radius_m) {
        category = 'main';
        label = `${mainOffice.name} (المقر الرئيسي)`;
        matchedDist = Math.round(haversineMeters(pt, [mainOffice.lat, mainOffice.lon]));
        matchedRadius = mainOffice.radius_m;
      } else {
        const brHit = allActiveLocs.find(
          (l) => l.id !== cfg.main_office_id && haversineMeters(pt, [l.lat, l.lon]) <= l.radius_m
        );
        if (brHit) {
          category = 'branch';
          label = brHit.name;
          matchedDist = Math.round(haversineMeters(pt, [brHit.lat, brHit.lon]));
          matchedRadius = brHit.radius_m;
        } else {
          // Check employee's private encrypted place dictionary (manual labels take priority over OSM cache)
          const manualHit = savedPlaces.find(
            (sp) => sp.source === 'manual' && haversineMeters(pt, [sp.lat, sp.lon]) <= (sp.radius_m || 150)
          );
          const osmHit = !manualHit
            ? savedPlaces.find((sp) => haversineMeters(pt, [sp.lat, sp.lon]) <= (sp.radius_m || 120))
            : null;
          savedPlaceHit = manualHit || osmHit || null;
          offlineDistrict = getOfflineDistrictName(v.lat, v.lon);
          if (savedPlaceHit) {
            category = 'saved';
            label = savedPlaceHit.name;
          } else if (offlineDistrict) {
            label = `نطاق ${offlineDistrict}`;
          }
        }
      }
    }

    const { nearest } = findNearestWorkLocation(v.lat, v.lon, cfg);

    stops.push({
      id: `${os}-${v.lat.toFixed(4)}-${v.lon.toFixed(4)}`,
      source: 'timeline',
      startMs: os,
      endMs: oe,
      startTime: formatUtcWithOffsetHHMM(os, off),
      endTime: formatUtcWithOffsetHHMM(oe, off),
      durationMin,
      durationLabel: formatDurationAr(durationMin),
      lat: v.lat,
      lon: v.lon,
      category,
      label,
      savedPlaceSource: savedPlaceHit?.source || null,
      offlineDistrict,
      matchedDist,
      matchedRadius,
      nearestBranch: nearest ? { name: nearest.name, dist: nearest.dist, radius_m: nearest.radius_m } : null,
      mapsUrl: `https://www.google.com/maps?q=${v.lat.toFixed(6)},${v.lon.toFixed(6)}`,
    });
  }

  // Also include live GPS check-ins logged on this date
  for (const ci of liveCheckins) {
    if (ci.dateStr !== dateStr) continue;
    const ts = ci.timestamp ? new Date(ci.timestamp) : null;
    const hhmm = ts && !Number.isNaN(ts.getTime())
      ? `${String(ts.getHours()).padStart(2, '0')}:${String(ts.getMinutes()).padStart(2, '0')}`
      : '—';
    stops.push({
      id: ci.id || `ci-${dateStr}-${ci.locationId}`,
      source: 'checkin',
      startMs: ts ? ts.getTime() : 0,
      endMs: ts ? ts.getTime() : 0,
      startTime: hhmm,
      endTime: '',
      durationMin: 0,
      durationLabel: 'تسجيل GPS مباشر',
      lat: ci.lat ?? null,
      lon: ci.lon ?? null,
      category: ci.locationId === cfg.main_office_id ? 'main' : 'branch',
      label: `${ci.locationName} (تسجيل GPS)`,
      matchedDist: null,
      matchedRadius: null,
      nearestBranch: null,
      mapsUrl: ci.lat != null && ci.lon != null
        ? `https://www.google.com/maps?q=${ci.lat.toFixed(6)},${ci.lon.toFixed(6)}`
        : null,
    });
  }

  stops.sort((a, b) => a.startMs - b.startMs);

  return {
    dateStr,
    stops,
    workGpsPts,
    hasTimeline: visits.length > 0,
  };
}

/**
 * Reverse place search: finds every date & time the employee visited within radiusMeters of (targetLat, targetLon).
 */
export function searchVisitsByPlace(compactTimeline, targetLat, targetLon, radiusMeters = 500, liveCheckins = [], cfg = null) {
  const visits = compactTimeline?.visits || [];
  const target = [targetLat, targetLon];
  const matches = [];

  for (const v of visits) {
    const dist = Math.round(haversineMeters([v.lat, v.lon], target));
    if (dist > radiusMeters) continue;
    const off = typeof v.off === 'number' ? v.off : 120;
    const durationMin = Math.max(1, Math.round((v.eMs - v.sMs) / 60000));
    const [y, m, d] = v.sDate.split('-').map(Number);
    const weekdayJs = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    matches.push({
      id: `${v.sMs}-${v.lat.toFixed(4)}`,
      source: 'timeline',
      dateStr: v.sDate,
      endDateStr: v.eDate,
      day: AR_DAYS_JS[weekdayJs] || '',
      startMs: v.sMs,
      startTime: formatUtcWithOffsetHHMM(v.sMs, off),
      endTime: formatUtcWithOffsetHHMM(v.eMs, off),
      durationMin,
      durationLabel: formatDurationAr(durationMin),
      dist,
      lat: v.lat,
      lon: v.lon,
      mapsUrl: `https://www.google.com/maps?q=${v.lat.toFixed(6)},${v.lon.toFixed(6)}`,
    });
  }

  for (const ci of liveCheckins) {
    let pt = ci.lat != null && ci.lon != null ? [ci.lat, ci.lon] : null;
    if (!pt && cfg) {
      const loc = (cfg.locations || []).find((l) => l.id === ci.locationId);
      if (loc) pt = [loc.lat, loc.lon];
    }
    if (!pt) continue;
    const dist = Math.round(haversineMeters(pt, target));
    if (dist > radiusMeters) continue;
    const [y, m, d] = ci.dateStr.split('-').map(Number);
    const weekdayJs = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const ts = ci.timestamp ? new Date(ci.timestamp) : null;
    matches.push({
      id: ci.id || `ci-${ci.dateStr}`,
      source: 'checkin',
      dateStr: ci.dateStr,
      endDateStr: ci.dateStr,
      day: AR_DAYS_JS[weekdayJs] || '',
      startMs: ts ? ts.getTime() : Date.UTC(y, m - 1, d),
      startTime: ts && !Number.isNaN(ts.getTime())
        ? `${String(ts.getHours()).padStart(2, '0')}:${String(ts.getMinutes()).padStart(2, '0')}`
        : '—',
      endTime: '',
      durationMin: 0,
      durationLabel: 'تسجيل GPS مباشر',
      dist,
      lat: pt[0],
      lon: pt[1],
      mapsUrl: `https://www.google.com/maps?q=${pt[0].toFixed(6)},${pt[1].toFixed(6)}`,
    });
  }

  // Newest visit first
  matches.sort((a, b) => b.startMs - a.startMs);

  const uniqueDays = new Set(matches.map((m) => m.dateStr)).size;
  return { matches, uniqueDays, hasTimeline: visits.length > 0 };
}

/**
 * Encode ONLY shared team settings (company, locations, radii, holidays, thresholds)
 * excluding private employee data (name, home, personal exclusions, overrides) into a URL-safe base64 string.
 */
export function encodeTeamConfig(cfg) {
  const payload = {
    v: 1,
    company: cfg.company,
    thresholds: cfg.thresholds,
    locations: cfg.locations,
    official_holidays: cfg.official_holidays,
    report_options: cfg.report_options,
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeTeamConfig(encoded) {
  if (typeof encoded !== 'string' || encoded.length > 40000) {
    throw new Error('Invalid team config size');
  }
  const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const json = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(json, (key, value) =>
    key === '__proto__' || key === 'constructor' || key === 'prototype' ? undefined : value
  );
  if (!parsed || !Array.isArray(parsed.locations) || parsed.locations.length > 200) {
    throw new Error('Invalid team config');
  }

  // Strictly whitelist & sanitize every field
  const cleanLocations = parsed.locations
    .filter((l) => l && typeof l.name === 'string' && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lon)))
    .map((l, idx) => ({
      id: String(l.id || `LOC_${idx}`).slice(0, 64),
      name: String(l.name).trim().slice(0, 120),
      lat: Math.max(-90, Math.min(90, Number(l.lat))),
      lon: Math.max(-180, Math.min(180, Number(l.lon))),
      radius_m: Math.max(50, Math.min(3000, Number(l.radius_m) || 400)),
      active: l.active !== false,
      kind: ['office', 'factory', 'branch'].includes(l.kind) ? l.kind : 'branch',
    }));

  if (!cleanLocations.length) throw new Error('No valid locations in team config');

  const cleanHolidays = {};
  if (parsed.official_holidays && typeof parsed.official_holidays === 'object') {
    for (const [k, v] of Object.entries(parsed.official_holidays)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'string') {
        cleanHolidays[k] = v.trim().slice(0, 120);
      }
    }
  }

  return {
    v: 1,
    company: typeof parsed.company === 'string' ? parsed.company.trim().slice(0, 120) : undefined,
    thresholds: parsed.thresholds && typeof parsed.thresholds === 'object'
      ? {
          main_office_min_hours: Math.max(0.5, Math.min(12, Number(parsed.thresholds.main_office_min_hours) || 3)),
          branch_mission_min_hours: Math.max(0.15, Math.min(8, Number(parsed.thresholds.branch_mission_min_hours) || 0.75)),
          pass_by_min_hours: Math.max(0.05, Math.min(2, Number(parsed.thresholds.pass_by_min_hours) || 0.2)),
          min_workday_gps_points_09_18: Math.max(1, Math.min(50, Number(parsed.thresholds.min_workday_gps_points_09_18) || 3)),
        }
      : undefined,
    locations: cleanLocations,
    official_holidays: cleanHolidays,
    report_options: parsed.report_options && typeof parsed.report_options === 'object'
      ? { deduct_weekend_missions_as_comp_off: parsed.report_options.deduct_weekend_missions_as_comp_off !== false }
      : undefined,
  };
}
