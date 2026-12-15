import {
  json,
  normalizeUsername,
  timingSafeEqualStr,
  sha256B64,
  makeSessionCookie,
  serializeVaultRow,
  LOCKOUT_STEPS_SEC,
} from '../../_shared/security.js';

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json().catch(() => null);
    const usernameKey = normalizeUsername(body?.username);
    const clientVerifier = typeof body?.clientVerifier === 'string' ? body.clientVerifier : '';

    if (!usernameKey || !clientVerifier) {
      return json({ error: 'أدخل اسم المستخدم وكلمة المرور' }, 400);
    }

    const user = await env.DB.prepare(
      'SELECT * FROM users WHERE username_key = ?'
    )
      .bind(usernameKey)
      .first();

    if (!user) {
      return json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' }, 401);
    }

    const now = Date.now();
    if (user.lock_until && user.lock_until > now) {
      const remSec = Math.ceil((user.lock_until - now) / 1000);
      return json({ error: `تم قفل الحساب مؤقتًا لحمايته من التخمين — حاول بعد ${remSec} ثانية` }, 429);
    }

    const expected = await sha256B64(`${user.server_salt}:${clientVerifier}`);
    if (!timingSafeEqualStr(expected, user.auth_hash)) {
      const fails = (user.failed_attempts || 0) + 1;
      let lockUntil = 0;
      if (fails >= 5) {
        const idx = Math.min(fails - 5, LOCKOUT_STEPS_SEC.length - 1);
        lockUntil = now + LOCKOUT_STEPS_SEC[idx] * 1000;
      }
      await env.DB.prepare(
        'UPDATE users SET failed_attempts = ?, lock_until = ?, updated_at = ? WHERE username_key = ?'
      )
        .bind(fails, lockUntil, new Date().toISOString(), usernameKey)
        .run();

      if (lockUntil > now) {
        const secs = Math.ceil((lockUntil - now) / 1000);
        return json({ error: `محاولات خاطئة متكررة — تم قفل الحساب مؤقتًا لمدة ${secs} ثانية` }, 429);
      }
      const left = Math.max(0, 5 - fails);
      return json(
        { error: `اسم المستخدم أو كلمة المرور غير صحيحة (متبقي ${left} محاولات قبل القفل المؤقت)` },
        401
      );
    }

    if (user.failed_attempts || user.lock_until) {
      await env.DB.prepare(
        'UPDATE users SET failed_attempts = 0, lock_until = 0, updated_at = ? WHERE username_key = ?'
      )
        .bind(new Date().toISOString(), usernameKey)
        .run();
    }

    const vaultRow = await env.DB.prepare('SELECT * FROM vaults WHERE username_key = ?')
      .bind(usernameKey)
      .first();

    const cookie = await makeSessionCookie(usernameKey, env.SESSION_SECRET);
    return json(
      {
        ok: true,
        account: {
          usernameKey: user.username_key,
          displayUsername: user.display_username,
          employeeLabel: user.employee_label || user.display_username,
          autoLockMin: user.auto_lock_min ?? 15,
        },
        vault: serializeVaultRow(vaultRow),
      },
      200,
      { 'Set-Cookie': cookie }
    );
  } catch {
    return json({ error: 'تعذر تسجيل الدخول حاليًا' }, 500);
  }
}
