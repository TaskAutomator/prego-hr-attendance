const PBKDF2_ITERATIONS = 210000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

const te = new TextEncoder();
const td = new TextDecoder();

export function randomBytes(len) {
  const buf = new Uint8Array(len);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export function bytesToB64(bytes) {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    bin += String.fromCharCode(...chunk);
  }
  return btoa(bin);
}

export function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Prototype-pollution-safe JSON parser.
 */
export function safeJsonParse(text) {
  return JSON.parse(text, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    return value;
  });
}

export function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Derives a non-extractable AES-256-GCM key and a separate verification hash from a password + salt.
 */
export async function deriveKeyAndVerifier(password, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const subtle = globalThis.crypto.subtle;
  const baseKey = await subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derivedBits = await subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    baseKey,
    512
  );
  const allBytes = new Uint8Array(derivedBits);
  const encKeyBytes = allBytes.slice(0, 32);
  const authBytes = allBytes.slice(32, 64);

  const aesKey = await subtle.importKey(
    'raw',
    encKeyBytes,
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable
    ['encrypt', 'decrypt']
  );

  // Hash authBytes once more so the stored verifier cannot be inverted into authBytes
  const verifierHash = new Uint8Array(await subtle.digest('SHA-256', authBytes));
  // Wipe temporary raw key material from JS buffers
  encKeyBytes.fill(0);
  authBytes.fill(0);
  allBytes.fill(0);

  return {
    aesKey,
    verifier: bytesToB64(verifierHash),
    iterations,
  };
}

export async function encryptJson(aesKey, obj) {
  const iv = randomBytes(IV_BYTES);
  const plaintext = te.encode(JSON.stringify(obj));
  const ctBuf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext);
  return {
    v: 1,
    alg: 'AES-256-GCM',
    iv: bytesToB64(iv),
    ct: bytesToB64(new Uint8Array(ctBuf)),
  };
}

export async function decryptJson(aesKey, envelope) {
  if (!envelope || !envelope.iv || !envelope.ct) return null;
  const iv = b64ToBytes(envelope.iv);
  const ct = b64ToBytes(envelope.ct);
  const ptBuf = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
  return safeJsonParse(td.decode(ptBuf));
}

export async function encryptPortableBackup(password, payload) {
  const salt = randomBytes(SALT_BYTES);
  const { aesKey, iterations } = await deriveKeyAndVerifier(password, salt);
  const encrypted = await encryptJson(aesKey, payload);
  return {
    format: 'prego-hr-encrypted-vault-v1',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToB64(salt),
    ...encrypted,
    exportedAt: new Date().toISOString(),
  };
}

export async function decryptPortableBackup(password, backupObj) {
  if (!backupObj || backupObj.format !== 'prego-hr-encrypted-vault-v1' || !backupObj.salt) {
    throw new Error('صيغة ملف النسخة المشفّرة غير صالحة');
  }
  const salt = b64ToBytes(backupObj.salt);
  const iters = Number(backupObj.iterations) || PBKDF2_ITERATIONS;
  const { aesKey } = await deriveKeyAndVerifier(password, salt, iters);
  try {
    return await decryptJson(aesKey, backupObj);
  } catch {
    throw new Error('كلمة مرور النسخة الاحتياطية غير صحيحة أو الملف تالف');
  }
}

export function evaluatePasswordStrength(password) {
  const s = String(password || '');
  let score = 0;
  if (s.length >= 8) score++;
  if (s.length >= 12) score++;
  if (/[0-9٠-٩]/.test(s) && /[a-zA-Z\u0600-\u06FF]/.test(s)) score++;
  if (/[A-Z]/.test(s) || /[^a-zA-Z0-9\u0600-\u06FF٠-٩]/.test(s)) score++;

  const labels = ['ضعيفة جدًا', 'ضعيفة', 'متوسطة', 'جيدة', 'قوية جدًا'];
  return {
    score,
    label: labels[score] || 'ضعيفة',
    valid: s.length >= 8,
  };
}

export { PBKDF2_ITERATIONS, SALT_BYTES };
