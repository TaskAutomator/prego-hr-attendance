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

    // Verify Company Invite Code before allowing any account reset
    if (env.INVITE_CODE) {
      const provided = String(body.inviteCode || '').trim().toUpperCase();
      const expected = String(env.INVITE_CODE).trim().toUpperCase();
      if (!timingSafeEqualStr(provided, expected)) {
        return json({ error: 'كود الدعوة غير صحيح' }, 403);
      }
    }

    const userErr = validateUsername(body.username);
    if (userErr) return json({ error: userErr }, 400);

    const usernameKey = normalizeUsername(body.username);
    const displayUsername = String(body.username).trim().slice(0, 40);
    const employeeLabelInput = typeof body.employeeLabel === 'string' ? body.employeeLabel.trim().slice(0, 80) : '';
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
      return json({ error: 'صيغة البيانات غير صالحة' }, 400);
    }

    const existing = await env.DB.prepare(
      'SELECT employee_label, auto_lock_min FROM users WHERE username_key = ?'
    )
      .bind(usernameKey)
      .first();

    const employeeLabel = employeeLabelInput || existing?.employee_label || displayUsername;
    const autoLockMin = existing?.auto_lock_min ?? 15;
    const serverSalt = randomB64(16);
    const authHash = await sha256B64(`${serverSalt}:${clientVerifier}`);
    const nowIso = new Date().toISOString();

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO users (username_key, display_username, employee_label, kdf_salt, kdf_iterations, server_salt, auth_hash, auto_lock_min, failed_attempts, lock_until, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
         ON CONFLICT(username_key) DO UPDATE SET
           kdf_salt = excluded.kdf_salt,
           kdf_iterations = excluded.kdf_iterations,
           server_salt = excluded.server_salt,
           auth_hash = excluded.auth_hash,
           employee_label = excluded.employee_label,
           failed_attempts = 0,
           lock_until = 0,
           updated_at = excluded.updated_at`
      ).bind(
        usernameKey,
        displayUsername,
        employeeLabel,
        kdfSalt,
        kdfIterations,
        serverSalt,
        authHash,
        autoLockMin,
        nowIso,
        nowIso
      ),
      env.DB.prepare(
        `INSERT INTO vaults (username_key, encrypted_config, encrypted_checkins, encrypted_range, encrypted_timeline, version, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT(username_key) DO UPDATE SET
           encrypted_config = excluded.encrypted_config,
           encrypted_checkins = excluded.encrypted_checkins,
           encrypted_range = excluded.encrypted_range,
           encrypted_timeline = excluded.encrypted_timeline,
           version = vaults.version + 1,
           updated_at = excluded.updated_at`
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
          autoLockMin,
        },
      },
      200,
      { 'Set-Cookie': cookie }
    );
  } catch {
    return json({ error: 'تعذر إعادة تعيين كلمة المرور حاليًا' }, 500);
  }
}
