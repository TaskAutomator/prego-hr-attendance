import { haversineMeters } from './timelineEngine.js';

/**
 * Built-in Offline Greater Cairo / Giza / New Cities district centers
 * for instant zero-network area labeling before any online lookup.
 */
const EGYPT_DISTRICTS = [
  { name: 'مصر الجديدة (هليوبوليس)', lat: 30.0910, lon: 31.3290, r: 3500 },
  { name: 'أرض الجولف / كلية البنات', lat: 30.0820, lon: 31.3340, r: 1600 },
  { name: 'النزهة / شيراتون', lat: 30.1050, lon: 31.3750, r: 3200 },
  { name: 'عين شمس / جسر السويس', lat: 30.1300, lon: 31.3450, r: 3500 },
  { name: 'مدينة نصر', lat: 30.0560, lon: 31.3450, r: 4000 },
  { name: 'العباسية / غمرة', lat: 30.0720, lon: 31.2840, r: 2500 },
  { name: 'وسط البلد / التحرير', lat: 30.0470, lon: 31.2400, r: 2500 },
  { name: 'الزمالك', lat: 30.0610, lon: 31.2190, r: 1600 },
  { name: 'المهندسين / العجوزة', lat: 30.0590, lon: 31.2030, r: 2600 },
  { name: 'الدقي', lat: 30.0390, lon: 31.2080, r: 2200 },
  { name: 'الجيزة', lat: 30.0130, lon: 31.2080, r: 2600 },
  { name: 'فيصل', lat: 29.9980, lon: 31.1580, r: 3800 },
  { name: 'الهرم', lat: 29.9850, lon: 31.1500, r: 4000 },
  { name: 'حدائق الأهرام', lat: 29.9680, lon: 31.1040, r: 3000 },
  { name: 'المعادي', lat: 29.9630, lon: 31.2650, r: 3800 },
  { name: 'زهراء المعادي', lat: 29.9650, lon: 31.3100, r: 2800 },
  { name: 'المقطم', lat: 30.0140, lon: 31.3050, r: 3500 },
  { name: 'حلوان', lat: 29.8450, lon: 31.3340, r: 4500 },
  { name: 'شبرا / روض الفرج', lat: 30.0950, lon: 31.2450, r: 3500 },
  { name: 'التجمع الخامس', lat: 30.0150, lon: 31.4350, r: 5000 },
  { name: 'التجمع الأول', lat: 30.0580, lon: 31.4450, r: 3800 },
  { name: 'التجمع الثالث', lat: 29.9850, lon: 31.4250, r: 3200 },
  { name: 'المنطقة الصناعية بالتجمع (الألف مصنع)', lat: 29.9730, lon: 31.4980, r: 2800 },
  { name: 'الرحاب', lat: 30.0600, lon: 31.4930, r: 2800 },
  { name: 'مدينتي', lat: 30.0930, lon: 31.6400, r: 4500 },
  { name: 'مدينة الشروق', lat: 30.1320, lon: 31.6150, r: 5500 },
  { name: 'مدينة بدر', lat: 30.1380, lon: 31.7180, r: 5000 },
  { name: 'العاصمة الإدارية الجديدة', lat: 30.0150, lon: 31.7350, r: 9000 },
  { name: 'مدينة العبور', lat: 30.2050, lon: 31.4750, r: 6000 },
  { name: 'العاشر من رمضان', lat: 30.2950, lon: 31.7450, r: 8000 },
  { name: 'الشيخ زايد', lat: 30.0360, lon: 30.9850, r: 4800 },
  { name: 'مدينة 6 أكتوبر', lat: 29.9650, lon: 30.9350, r: 7500 },
  { name: 'حدائق أكتوبر', lat: 29.9200, lon: 31.0200, r: 5500 },
  { name: 'بنها', lat: 30.4660, lon: 31.1840, r: 5000 },
  { name: 'الإسكندرية', lat: 31.2000, lon: 29.9180, r: 14000 },
  { name: 'الساحل الشمالي / العلمين', lat: 30.8400, lon: 28.9500, r: 25000 },
  { name: 'العين السخنة', lat: 29.6000, lon: 32.3170, r: 18000 },
];

/**
 * Returns the nearest built-in district name (100% offline), or null if outside covered areas.
 */
export function getOfflineDistrictName(lat, lon) {
  let best = null;
  let bestDist = Infinity;
  for (const d of EGYPT_DISTRICTS) {
    const dist = haversineMeters([lat, lon], [d.lat, d.lon]);
    if (dist <= d.r && dist < bestDist) {
      best = d.name;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Formats an OpenStreetMap Nominatim reverse-geocoding response into a crisp Arabic place label.
 */
export function formatOsmPlaceName(data) {
  if (!data || typeof data !== 'object') return null;
  const addr = data.address || {};
  const poi =
    data.name ||
    addr.amenity ||
    addr.shop ||
    addr.mall ||
    addr.hospital ||
    addr.clinic ||
    addr.building ||
    addr.leisure ||
    addr.tourism ||
    addr.office ||
    '';

  const road = addr.road || addr.pedestrian || addr.residential || '';
  const area =
    addr.neighbourhood ||
    addr.suburb ||
    addr.city_district ||
    addr.quarter ||
    addr.town ||
    addr.city ||
    addr.state ||
    '';

  const parts = [];
  if (poi && typeof poi === 'string') parts.push(poi.trim());
  if (road && typeof road === 'string' && !parts.some((p) => p.includes(road.trim()))) {
    parts.push(road.trim());
  }
  if (area && typeof area === 'string' && !parts.some((p) => p.includes(area.trim()))) {
    parts.push(area.trim());
  }

  if (parts.length > 0) return parts.slice(0, 3).join(' — ');
  if (typeof data.display_name === 'string' && data.display_name.trim()) {
    return data.display_name
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(' — ');
  }
  return null;
}

function formatPhotonFeature(props) {
  if (!props || typeof props !== 'object') return null;
  const parts = [];
  if (props.name) parts.push(String(props.name).trim());
  if (props.street && !parts.some((p) => p.includes(props.street))) parts.push(String(props.street).trim());
  const area = props.locality || props.district || props.city || props.state || '';
  if (area && !parts.some((p) => p.includes(area))) parts.push(String(area).trim());
  return parts.length ? parts.slice(0, 3).join(' — ') : null;
}

/**
 * On-demand privacy-respecting reverse geocoding via OpenStreetMap Nominatim (with Photon fallback).
 * Sends ONLY rounded (lat, lon) coordinates when explicitly requested by the user.
 */
export async function fetchPlaceNameFromOSM(lat, lon) {
  const rLat = Number(lat).toFixed(5);
  const rLon = Number(lon).toFixed(5);

  // Primary: Nominatim (rich Arabic street/POI formatting)
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      rLat
    )}&lon=${encodeURIComponent(rLon)}&zoom=18&addressdetails=1&accept-language=ar`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      referrerPolicy: 'origin',
    });
    if (res.ok) {
      const data = await res.json();
      const formatted = formatOsmPlaceName(data);
      if (formatted) return formatted;
    }
  } catch {
    // fall through to Photon
  }

  // Fallback: Photon (Komoot OpenStreetMap mirror, permissive CORS)
  const pUrl = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(rLat)}&lon=${encodeURIComponent(rLon)}`;
  const pRes = await fetch(pUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    referrerPolicy: 'no-referrer',
  });
  if (!pRes.ok) {
    throw new Error(`تعذر جلب اسم المكان (HTTP ${pRes.status})`);
  }
  const pData = await pRes.json();
  const formatted = formatPhotonFeature(pData?.features?.[0]?.properties);
  if (!formatted) {
    throw new Error('لم يتم العثور على عنوان مسجّل لهذه النقطة');
  }
  return formatted;
}

/**
 * Forward search by place name in Egypt via Nominatim + Photon fallback (e.g. "مول العرب", "مستشفى كليوباترا").
 * Sends ONLY the search query string (no user/timeline data).
 */
export async function searchPlaceByNameInEgypt(query) {
  const q = String(query || '').trim();
  if (q.length < 2) throw new Error('اكتب اسم المكان للبحث (حرفان على الأقل)');

  // Primary: Nominatim bounded to Egypt
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      q
    )}&countrycodes=eg&addressdetails=1&accept-language=ar&limit=6`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      referrerPolicy: 'origin',
    });
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0) {
        return rows
          .filter((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)))
          .map((r) => ({
            id: `osm_${r.place_id}`,
            name: formatOsmPlaceName(r) || r.display_name,
            fullAddress: r.display_name || '',
            lat: Number(r.lat),
            lon: Number(r.lon),
          }));
      }
    }
  } catch {
    // fall through to Photon
  }

  // Fallback: Photon bounded to Egypt bbox (24.7, 22.0, 36.9, 31.7)
  const pUrl = `https://photon.komoot.io/api?q=${encodeURIComponent(q)}&bbox=24.7,22.0,36.9,31.7&limit=6`;
  const pRes = await fetch(pUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    referrerPolicy: 'no-referrer',
  });
  if (!pRes.ok) {
    throw new Error(`تعذر البحث بالاسم حاليًا (HTTP ${pRes.status})`);
  }
  const pData = await pRes.json();
  const feats = Array.isArray(pData?.features) ? pData.features : [];
  return feats
    .filter((f) => Array.isArray(f?.geometry?.coordinates) && f.geometry.coordinates.length >= 2)
    .map((f, idx) => ({
      id: `ph_${f.properties?.osm_id || idx}`,
      name: formatPhotonFeature(f.properties) || q,
      fullAddress: [f.properties?.street, f.properties?.locality, f.properties?.district, f.properties?.city]
        .filter(Boolean)
        .join('، '),
      lat: Number(f.geometry.coordinates[1]),
      lon: Number(f.geometry.coordinates[0]),
    }));
}
