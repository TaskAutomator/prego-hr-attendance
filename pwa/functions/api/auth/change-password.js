import {
  json,
  requireSession,
  timingSafeEqualStr,
  randomB64,
  sha256B64,
  makeSessionCookie,
  validateEncryptedEnvelope,
} from '../../_shared/security.js';

export async function onRequestPost({ request, env }) {
  try {
    const sess = await requireSession(request, env);
    if (!sess) return json({ error: 'انتهت الجلسة — سجّل الدخول مجددًا' }, 401);

    const body = await request.json().catch(() => null);
    const currentClientVerifier = typeof body?.currentClientVerifier === 'string' ? body.currentClientVerifier : '';
    const newKdfSalt = typeof body?.newKdfSalt === 'string' ? body.newKdfSalt : '';
    const newKdfIterations = Math.max(100000, Math.min(600000, Number(body?.newKdfIterations) || 210000));
    const newClientVerifier = typeof body?.newClientVerifier === 'string' ? body.newClientVerifier : '';
    const newVault = body?.newVault || {};

    if (!currentClientVerifier || newKdfSalt.length < 12 || newClientVerifier.length < 20) {
      return json({ error: 'بيانات تغيير كلمة المرور غير مكتملة' }, 400);
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE username_key = ?')
      .bind(sess.usernameKey)
      .first();
    if (!user) return json({ error: 'الحساب غير موجود' }, 404);

    const expectedCur = await sha256B64(`${user.server_salt}:${currentClientVerifier}`);
    if (!timingSafeEqualStr(expectedCur, user.auth_hash)) {
      return json({ error: 'كلمة المرور الحالية غير صحيحة' }, 401);
    }

    const cCfg = validateEncryptedEnvelope(newVault.encryptedConfig ?? null);
    const cCi = validateEncryptedEnvelope(newVault.encryptedCheckins ?? null);
    const cRng = validateEncryptedEnvelope(newVault.encryptedRange ?? null);
    const cTl = validateEncryptedEnvelope(newVault.encryptedTimeline ?? null);
    if (!cCfg.ok || !cCi.ok || !cRng.ok || !cTl.ok) {
      return json({ error: 'صيغة الخزنة المشفّرة غير صالحة' }, 400);
    }

    const newServerSalt = randomB64(16);
    const newAuthHash = await sha256B64(`${newServerSalt}:${newClientVerifier}`);
    const nowIso = new Date().toISOString();

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE users SET kdf_salt = ?, kdf_iterations = ?, server_salt = ?, auth_hash = ?, failed_attempts = 0, lock_until = 0, updated_at = ?
         WHERE username_key = ?`
      ).bind(newKdfSalt, newKdfIterations, newServerSalt, newAuthHash, nowIso, sess.usernameKey),
      env.DB.prepare(
        `UPDATE vaults SET encrypted_config = ?, encrypted_checkins = ?, encrypted_range = ?, encrypted_timeline = ?, version = version + 1, updated_at = ?
         WHERE username_key = ?`
      ).bind(cCfg.jsonStr, cCi.jsonStr, cRng.jsonStr, cTl.jsonStr, nowIso, sess.usernameKey),
    ]);

    const cookie = await makeSessionCookie(sess.usernameKey, env.SESSION_SECRET);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie });
  } catch {
    return json({ error: 'تعذر تغيير كلمة المرور على السيرفر' }, 500);
  }
}
