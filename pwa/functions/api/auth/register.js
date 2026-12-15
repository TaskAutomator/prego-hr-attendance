import {
  json,
  normalizeUsername,
  validateUsername,
  timingSafeEqualStr,
  randomB64,
  sha256B64,
  makeSessionCookie,
  validateEncryptedEnvelope,
} from '../../_shared/security.js';

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json().catch(() => null);
    if (!body) return json({ error: 'بيانات الطلب غير صالحة' }, 400);

    // Verify Company Invite Code if configured
    if (env.INVITE_CODE) {
      const provided = String(body.inviteCode || '').trim().toUpperCase();
      const expected = String(env.INVITE_CODE).trim().toUpperCase();
      if (!timingSafeEqualStr(provided, expected)) {
        return json({ error: 'كود دعوة الشركة غير صحيح — اطلبه من المسؤول' }, 403);
      }
    }

    const userErr = validateUsername(body.username);
    if (userErr) return json({ error: userErr }, 400);

    const usernameKey = normalizeUsername(body.username);
    const displayUsername = String(body.username).trim().slice(0, 40);
    const employeeLabel = String(body.employeeLabel || displayUsername).trim().slice(0, 80);
    const kdfSalt = typeof body.kdfSalt === 'string' ? body.kdfSalt : '';
    const kdfIterations = Math.max(100000, Math.min(600000, Number(body.kdfIterations) || 210000));
    const clientVerifier = typeof body.clientVerifier === 'string' ? body.clientVerifier : '';

    if (kdfSalt.length < 12 || clientVerifier.length < 20) {
      return json({ error: 'بيانات التشفير غير مكتملة' }, 400);
    }

    const initialVault = body.initialVault || {};
    const cCfg = validateEncryptedEnvelope(initialVault.encryptedConfig ?? null);
    const cCi = validateEncryptedEnvelope(initialVault.encryptedCheckins ?? null);
    const cRng = validateEncryptedEnvelope(initialVault.encryptedRange ?? null);
    const cTl = validateEncryptedEnvelope(initialVault.encryptedTimeline ?? null);
    if (!cCfg.ok || !cCi.ok || !cRng.ok || !cTl.ok) {
      return json({ error: 'صيغة الخزنة المشفّرة غير صالحة' }, 400);
    }

    const existing = await env.DB.prepare('SELECT username_key FROM users WHERE username_key = ?')
      .bind(usernameKey)
      .first();
    if (existing) {
      return json({ error: 'اسم المستخدم مسجّل بالفعل — سجّل الدخول بدلًا من إنشاء حساب جديد' }, 409);
    }

    const serverSalt = randomB64(16);
    const authHash = await sha256B64(`${serverSalt}:${clientVerifier}`);
    const nowIso = new Date().toISOString();

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO users (username_key, display_username, employee_label, kdf_salt, kdf_iterations, server_salt, auth_hash, auto_lock_min, failed_attempts, lock_until, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 15, 0, 0, ?, ?)`
      ).bind(usernameKey, displayUsername, employeeLabel, kdfSalt, kdfIterations, serverSalt, authHash, nowIso, nowIso),
      env.DB.prepare(
        `INSERT INTO vaults (username_key, encrypted_config, encrypted_checkins, encrypted_range, encrypted_timeline, version, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?)`
      ).bind(usernameKey, cCfg.jsonStr, cCi.jsonStr, cRng.jsonStr, cTl.jsonStr, nowIso),
    ]);

    const cookie = await makeSessionCookie(usernameKey, env.SESSION_SECRET);
    return json(
      {
        ok: true,
        account: {
          usernameKey,
          displayUsername,
          employeeLabel,
          autoLockMin: 15,
        },
      },
      201,
      { 'Set-Cookie': cookie }
    );
  } catch {
    return json({ error: 'تعذر إنشاء الحساب على السيرفر' }, 500);
  }
}
