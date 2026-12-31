
const ACCESS_RULES = Object.freeze({
  coinCost: 2,
  durationSeconds: 15 * 60,
  maxListens: 5,
  maxDownloads: 2
});

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export async function getActiveAccess(db, userId, songId) {
  const now = Math.floor(Date.now() / 1000);

  return db.prepare(`
    SELECT *
    FROM song_access
    WHERE user_id = ?
      AND song_id = ?
      AND expires_at > ?
    ORDER BY expires_at DESC
    LIMIT 1
  `).bind(userId, songId, now).first();
}

export async function purchaseSongAccess(db, userId, songId) {
  const now = Math.floor(Date.now() / 1000);

  try {
    const result = await db.prepare(`
      UPDATE users
      SET credits = credits - ?
      WHERE id = ?
        AND credits >= ?
        AND is_active = 1
        AND NOT EXISTS (
          SELECT 1 FROM song_access
          WHERE user_id = ?
            AND song_id = ?
            AND expires_at > ?
        )
    `).bind(
      ACCESS_RULES.coinCost,
      userId,
      ACCESS_RULES.coinCost,
      userId,
      songId,
      now
    ).run();

    if (!result.meta.changes) {
      return {
        success: false,
        message: "اعتبار کافی نیست یا دسترسی فعال وجود دارد."
      };
    }

    const expiresAt = now + ACCESS_RULES.durationSeconds;

    await db.prepare(`
      INSERT INTO song_access (
        user_id,
        song_id,
        started_at,
        expires_at,
        listen_count,
        download_count
      ) VALUES (?, ?, ?, ?, 0, 0)
    `).bind(
      userId,
      songId,
      now,
      expiresAt
    ).run();

    await db.prepare(`
      INSERT INTO wallet_transactions (
        user_id,
        amount,
        transaction_type,
        description
      ) VALUES (?, ?, 'song_access', ?)
    `).bind(
      userId,
      -ACCESS_RULES.coinCost,
      `Song access: ${songId}`
    ).run();

    return {
      success: true,
      expires_at: expiresAt
    };
  } catch {
    return {
      success: false,
      message: "خطا در ثبت دسترسی."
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
    return json({ success: false, message: "عملیات نامعتبر است." }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const column = action === "listen"
    ? "listen_count"
    : "download_count";

  const maximum = action === "listen"
    ? ACCESS_RULES.maxListens
    : ACCESS_RULES.maxDownloads;

  const result = await db.prepare(`
    UPDATE song_access
    SET ${column} = ${column} + 1
    WHERE id = (
      SELECT id
      FROM song_access
      WHERE user_id = ?
        AND song_id = ?
        AND expires_at > ?
        AND ${column} < ?
      ORDER BY expires_at DESC
      LIMIT 1
    )
  `).bind(userId, songId, now, maximum).run();

  if (!result.meta.changes) {
    return json({
      success: false,
      message: "دسترسی تمام شده یا سقف استفاده پر شده است."
    }, 403);
  }

  return json({
    success: true,
    action,
    remaining: maximum - 1
  });
}

export { ACCESS_RULES };
