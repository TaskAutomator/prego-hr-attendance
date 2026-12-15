const te = new TextEncoder();
const td = new TextDecoder();

export const LOCKOUT_STEPS_SEC = [30, 120, 300, 600];

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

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

export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function toB64Url(bytes) {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64UrlToStr(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return td.decode(bytes);
}

export function randomB64(len = 16) {
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  return bytesToB64(buf);
}

export async function sha256B64(text) {
  const digest = await crypto.subtle.digest('SHA-256', te.encode(String(text)));
  return bytesToB64(new Uint8Array(digest));
}

export async function hmacSignB64Url(message, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    te.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, te.encode(String(message)));
  return toB64Url(new Uint8Array(sig));
}

export async function deriveFakeSalt(usernameKey, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    te.encode(String(secret || 'fallback-secret')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, te.encode(`salt:${usernameKey}`));
  return bytesToB64(new Uint8Array(sig).slice(0, 16));
}

export async function makeSessionCookie(usernameKey, secret) {
  const exp = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const payload = toB64Url(te.encode(JSON.stringify({ u: usernameKey, exp })));
  const sig = await hmacSignB64Url(payload, secret);
  return `prego_sid=${payload}.${sig}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=2592000`;
}

export function clearSessionCookie() {
  return 'prego_sid=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0';
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

export async function requireSession(request, env) {
  if (!env?.SESSION_SECRET) return null;
  const cookies = parseCookies(request.headers.get('Cookie') || '');
  const token = cookies.prego_sid;
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = await hmacSignB64Url(payload, env.SESSION_SECRET);
  if (!timingSafeEqualStr(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(fromB64UrlToStr(payload));
    if (!parsed?.u || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    return { usernameKey: String(parsed.u) };
  } catch {
    return null;
  }
}

export function validateEncryptedEnvelope(val, maxBytes = 8 * 1024 * 1024) {
  if (val === null || val === undefined) return { ok: true, jsonStr: null };
  if (
    typeof val !== 'object' ||
    Array.isArray(val) ||
    val.v !== 1 ||
    val.alg !== 'AES-256-GCM' ||
    typeof val.iv !== 'string' ||
    typeof val.ct !== 'string' ||
    val.iv.length < 8 ||
    val.ct.length < 8
  ) {
    return { ok: false, jsonStr: null };
  }
  const serialized = JSON.stringify({ v: 1, alg: 'AES-256-GCM', iv: val.iv, ct: val.ct });
  if (serialized.length > maxBytes) {
    return { ok: false, jsonStr: null };
  }
  return { ok: true, jsonStr: serialized };
}

export function serializeVaultRow(row) {
  if (!row) {
    return {
      encryptedConfig: null,
      encryptedCheckins: null,
      encryptedRange: null,
      encryptedTimeline: null,
      version: 1,
      updatedAt: null,
    };
  }
  const safeParse = (s) => {
    if (!s) return null;
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };
  return {
    encryptedConfig: safeParse(row.encrypted_config),
    encryptedCheckins: safeParse(row.encrypted_checkins),
    encryptedRange: safeParse(row.encrypted_range),
    encryptedTimeline: safeParse(row.encrypted_timeline),
    version: row.version || 1,
    updatedAt: row.updated_at || null,
  };
}
