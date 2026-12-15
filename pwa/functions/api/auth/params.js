import {
  json,
  normalizeUsername,
  validateUsername,
  deriveFakeSalt,
} from '../../_shared/security.js';

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json().catch(() => null);
    const username = body?.username;
    const err = validateUsername(username);
    if (err) return json({ error: err }, 400);

    const usernameKey = normalizeUsername(username);
    const row = await env.DB.prepare(
      'SELECT kdf_salt, kdf_iterations FROM users WHERE username_key = ?'
    )
      .bind(usernameKey)
      .first();

    if (row) {
      return json({
        ok: true,
        kdfSalt: row.kdf_salt,
        kdfIterations: row.kdf_iterations,
      });
    }

    // Constant-shape fake salt so we do not enumerate existing accounts
    return json({
      ok: true,
      kdfSalt: await deriveFakeSalt(usernameKey, env.SESSION_SECRET),
      kdfIterations: 210000,
    });
  } catch {
    return json({ error: 'تعذر قراءة معاملات الدخول' }, 500);
  }
}
