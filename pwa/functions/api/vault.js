import {
  json,
  requireSession,
  validateEncryptedEnvelope,
  serializeVaultRow,
} from '../_shared/security.js';

const SLICE_COLUMNS = {
  encryptedConfig: 'encrypted_config',
  encryptedCheckins: 'encrypted_checkins',
  encryptedRange: 'encrypted_range',
  encryptedTimeline: 'encrypted_timeline',
};

export async function onRequestGet({ request, env }) {
  try {
    const sess = await requireSession(request, env);
    if (!sess) return json({ error: 'انتهت الجلسة — سجّل الدخول مجددًا' }, 401);

    const user = await env.DB.prepare(
      'SELECT username_key, display_username, employee_label, auto_lock_min FROM users WHERE username_key = ?'
    )
      .bind(sess.usernameKey)
      .first();

    if (!user) return json({ error: 'الحساب غير موجود' }, 404);

    const vaultRow = await env.DB.prepare('SELECT * FROM vaults WHERE username_key = ?')
      .bind(sess.usernameKey)
      .first();

    return json({
      ok: true,
      account: {
        usernameKey: user.username_key,
        displayUsername: user.display_username,
        employeeLabel: user.employee_label || user.display_username,
        autoLockMin: user.auto_lock_min ?? 15,
      },
      vault: serializeVaultRow(vaultRow),
    });
  } catch {
    return json({ error: 'تعذر جلب الخزنة المشفّرة' }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  try {
    const sess = await requireSession(request, env);
    if (!sess) return json({ error: 'انتهت الجلسة — سجّل الدخول مجددًا' }, 401);

    const body = await request.json().catch(() => null);
    if (!body) return json({ error: 'بيانات غير صالحة' }, 400);

    const nowIso = new Date().toISOString();
    const stmts = [];

    if (body.fullVault && typeof body.fullVault === 'object') {
      const fv = body.fullVault;
      const cCfg = validateEncryptedEnvelope(fv.encryptedConfig ?? null);
      const cCi = validateEncryptedEnvelope(fv.encryptedCheckins ?? null);
      const cRng = validateEncryptedEnvelope(fv.encryptedRange ?? null);
      const cTl = validateEncryptedEnvelope(fv.encryptedTimeline ?? null);
      if (!cCfg.ok || !cCi.ok || !cRng.ok || !cTl.ok) {
        return json({ error: 'محتوى غير مشفّر مرفوض' }, 400);
      }
      stmts.push(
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
        ).bind(sess.usernameKey, cCfg.jsonStr, cCi.jsonStr, cRng.jsonStr, cTl.jsonStr, nowIso)
      );
    } else if (body.sliceKey) {
      const col = SLICE_COLUMNS[body.sliceKey];
      if (!col) return json({ error: 'مفتاح تخزين غير مسموح' }, 400);

      const check = validateEncryptedEnvelope(body.envelope ?? null);
      if (!check.ok) return json({ error: 'محتوى غير مشفّر مرفوض' }, 400);

      stmts.push(
        env.DB.prepare(
          `UPDATE vaults SET ${col} = ?, version = version + 1, updated_at = ? WHERE username_key = ?`
        ).bind(check.jsonStr, nowIso, sess.usernameKey)
      );
    }

    if (typeof body.employeeLabel === 'string') {
      const lbl = body.employeeLabel.trim().slice(0, 80);
      stmts.push(
        env.DB.prepare('UPDATE users SET employee_label = ?, updated_at = ? WHERE username_key = ?').bind(
          lbl,
          nowIso,
          sess.usernameKey
        )
      );
    }

    if (body.autoLockMin !== undefined) {
      const mins = Math.max(1, Math.min(120, Number(body.autoLockMin) || 15));
      stmts.push(
        env.DB.prepare('UPDATE users SET auto_lock_min = ?, updated_at = ? WHERE username_key = ?').bind(
          mins,
          nowIso,
          sess.usernameKey
        )
      );
    }

    if (stmts.length > 0) {
      await env.DB.batch(stmts);
    }

    return json({ ok: true, updatedAt: nowIso });
  } catch {
    return json({ error: 'تعذر حفظ الخزنة المشفّرة' }, 500);
  }
}
