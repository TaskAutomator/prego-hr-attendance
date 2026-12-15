import {
  json,
  requireSession,
  timingSafeEqualStr,
  sha256B64,
  clearSessionCookie,
} from '../../_shared/security.js';

export async function onRequestPost({ request, env }) {
  try {
    const sess = await requireSession(request, env);
    if (!sess) return json({ error: 'انتهت الجلسة — سجّل الدخول مجددًا' }, 401);

    const body = await request.json().catch(() => null);
    const clientVerifier = typeof body?.clientVerifier === 'string' ? body.clientVerifier : '';
    if (!clientVerifier) return json({ error: 'أدخل كلمة المرور لتأكيد الحذف' }, 400);

    const user = await env.DB.prepare('SELECT server_salt, auth_hash FROM users WHERE username_key = ?')
      .bind(sess.usernameKey)
      .first();
    if (!user) return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });

    const expected = await sha256B64(`${user.server_salt}:${clientVerifier}`);
    if (!timingSafeEqualStr(expected, user.auth_hash)) {
      return json({ error: 'كلمة المرور غير صحيحة — لم يتم حذف الحساب' }, 401);
    }

    await env.DB.batch([
      env.DB.prepare('DELETE FROM vaults WHERE username_key = ?').bind(sess.usernameKey),
      env.DB.prepare('DELETE FROM users WHERE username_key = ?').bind(sess.usernameKey),
    ]);

    return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
  } catch {
    return json({ error: 'تعذر حذف الحساب حاليًا' }, 500);
  }
}
