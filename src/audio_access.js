
const ACCESS_RULES = Object.freeze({
  coinCost: 2,
  durationSeconds: 15 * 60,
  maxListens: 5,
  maxDownloads: 2
});

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export async function getActiveAccess(db, userId, songId) {
  return db.prepare(`
    SELECT
      id,
      user_id,
      song_id,
      paid_at,
      expires_at,
      listen_count,
      download_count
    FROM song_access
    WHERE user_id = ?
      AND song_id = ?
      AND datetime(expires_at) > datetime('now')
    ORDER BY datetime(expires_at) DESC
    LIMIT 1
  `).bind(userId, songId).first();
}

export async function purchaseSongAccess(db, userId, songId) {
  try {
    const results = await db.batch([
      // کسر سکه فقط در صورت داشتن موجودی و نبود دسترسی فعال
      db.prepare(`
        UPDATE users
        SET credits = credits - ?
        WHERE id = ?
          AND is_active = 1
          AND credits >= ?
          AND EXISTS (
            SELECT 1 FROM songs WHERE id = ?
          )
          AND NOT EXISTS (
            SELECT 1
            FROM song_access
            WHERE user_id = ?
              AND song_id = ?
              AND datetime(expires_at) > datetime('now')
          )
      `).bind(
        ACCESS_RULES.coinCost,
        userId,
        ACCESS_RULES.coinCost,
        songId,
        userId,
        songId
      ),

      // ایجاد دسترسی فقط اگر دستور قبلی واقعاً یک کاربر را به‌روزرسانی کرده باشد
      db.prepare(`
        INSERT INTO song_access (
          user_id,
          song_id,
          expires_at,
          listen_count,
          download_count
        )
        SELECT
          ?,
          ?,
          datetime('now', '+15 minutes'),
          0,
          0
        WHERE changes() = 1
      `).bind(userId, songId),

      // ثبت تراکنش با موجودی واقعی پس از کسر سکه
      db.prepare(`
        INSERT INTO wallet_transactions (
          user_id,
          amount,
          balance_after,
          type,
          description
        )
        SELECT
          id,
          ?,
          credits,
          'song_access',
          ?
        FROM users
        WHERE id = ?
          AND changes() = 1
      `).bind(
        -ACCESS_RULES.coinCost,
        `دسترسی ۱۵ دقیقه‌ای به آهنگ شماره ${songId}`,
        userId
      )
    ]);

    if (!results[0].meta.changes) {
      return {
        success: false,
        message: "موجودی کافی نیست، حساب غیرفعال است یا دسترسی فعال دارید."
      };
    }

    if (!results[1].meta.changes || !results[2].meta.changes) {
      return {
        success: false,
        message: "ثبت تراکنش کامل نشد."
      };
    }

    const access = await getActiveAccess(db, userId, songId);

    return {
      success: true,
      message: "دسترسی آهنگ با موفقیت فعال شد.",
      expires_at: access?.expires_at ?? null,
      rules: ACCESS_RULES
    };

  } catch (error) {
    return {
      success: false,
      message: "خطا در ثبت دسترسی آهنگ."
    };
  }
}

export async function consumeSongAccess(
  db,
  userId,
  songId,
  action
) {
  if (!["listen", "download"].includes(action)) {
    return json({
      success: false,
      message: "نوع عملیات نامعتبر است."
    }, 400);
  }

  const column = action === "listen"
    ? "listen_count"
    : "download_count";

  const maximum = action === "listen"
    ? ACCESS_RULES.maxListens
    : ACCESS_RULES.maxDownloads;

  try {
    const result = await db.prepare(`
      UPDATE song_access
      SET ${column} = ${column} + 1
      WHERE id = (
        SELECT sa.id
        FROM song_access sa
        JOIN users u ON u.id = sa.user_id
        WHERE sa.user_id = ?
          AND sa.song_id = ?
          AND u.is_active = 1
          AND datetime(sa.expires_at) > datetime('now')
          AND sa.${column} < ?
        ORDER BY datetime(sa.expires_at) DESC
        LIMIT 1
      )
    `).bind(
      userId,
      songId,
      maximum
    ).run();

    if (!result.meta.changes) {
      return json({
        success: false,
        message: "دسترسی تمام شده یا سقف استفاده پر شده است."
      }, 403);
    }

    const access = await getActiveAccess(db, userId, songId);

    if (!access) {
      return json({
        success: false,
        message: "دسترسی فعال پیدا نشد."
      }, 403);
    }

    const used = action === "listen"
      ? Number(access.listen_count)
      : Number(access.download_count);

    return json({
      success: true,
      action,
      used,
      remaining: Math.max(0, maximum - used),
      expires_at: access.expires_at
    });

  } catch (error) {
    return json({
      success: false,
      message: "خطا در بررسی دسترسی آهنگ."
    }, 500);
  }
}

export { ACCESS_RULES };
