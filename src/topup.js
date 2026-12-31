
function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function validAmount(amount) {
  return Number.isSafeInteger(Number(amount)) &&
    Number(amount) > 0 &&
    Number(amount) <= 1000000;
}

// ثبت درخواست افزایش سکه
export async function createTopupRequest(db, userId) {
  try {
    const result = await db.prepare(`
      INSERT INTO topup_requests (user_id, status)
      SELECT ?, 'pending'
      WHERE EXISTS (
        SELECT 1 FROM users
        WHERE id = ? AND is_active = 1
      )
      AND NOT EXISTS (
        SELECT 1 FROM topup_requests
        WHERE user_id = ? AND status = 'pending'
      )
    `).bind(userId, userId, userId).run();

    if (result.meta.changes === 1) {
      return json({
        success: true,
        request_id: result.meta.last_row_id,
        message: "درخواست افزایش سکه ثبت شد."
      }, 201);
    }

    const user = await db.prepare(`
      SELECT id FROM users
      WHERE id = ? AND is_active = 1
    `).bind(userId).first();

    if (!user) {
      return json({
        success: false,
        message: "حساب کاربری پیدا نشد یا غیرفعال است."
      }, 404);
    }

    const pending = await db.prepare(`
      SELECT id FROM topup_requests
      WHERE user_id = ? AND status = 'pending'
      LIMIT 1
    `).bind(userId).first();

    return json({
      success: true,
      already_pending: true,
      request_id: pending?.id || null,
      message: "درخواست قبلی شما هنوز در انتظار بررسی است."
    });

  } catch {
    return json({
      success: false,
      message: "ثبت درخواست ناموفق بود."
    }, 500);
  }
}

// تاریخچه درخواست‌های کاربر
export async function getUserTopupRequests(db, userId) {
  try {
    const result = await db.prepare(`
      SELECT id, status, created_at
      FROM topup_requests
      WHERE user_id = ?
      ORDER BY id DESC
      LIMIT 50
    `).bind(userId).all();

    return json({
      success: true,
      requests: result.results || []
    });

  } catch {
    return json({
      success: false,
      message: "دریافت تاریخچه درخواست‌ها ناموفق بود."
    }, 500);
  }
}

// فهرست درخواست‌های در انتظار مدیر
export async function getPendingTopupRequests(db) {
  try {
    const result = await db.prepare(`
      SELECT
        tr.id,
        tr.user_id,
        tr.status,
        tr.created_at,
        u.username,
        u.full_name,
        u.mobile,
        u.credits
      FROM topup_requests tr
      JOIN users u ON u.id = tr.user_id
      WHERE tr.status = 'pending'
      ORDER BY tr.id DESC
    `).all();

    return json({
      success: true,
      requests: result.results || []
    });

  } catch {
    return json({
      success: false,
      message: "دریافت درخواست‌های مدیر ناموفق بود."
    }, 500);
  }
}

// شارژ درخواست و ثبت تراکنش کیف پول
export async function processTopupRequest(db, requestId, amount) {
  try {
    if (!validAmount(amount)) {
      return json({
        success: false,
        message: "مقدار سکه معتبر نیست."
      }, 400);
    }

    const value = Number(amount);

    const results = await db.batch([
      db.prepare(`
        UPDATE users
        SET credits = credits + ?
        WHERE id = (
          SELECT user_id
          FROM topup_requests
          WHERE id = ? AND status = 'pending'
        )
      `).bind(value, requestId),

      db.prepare(`
        INSERT INTO wallet_transactions
          (user_id, amount, balance_after, type, description)
        SELECT
          id,
          ?,
          credits,
          'topup_request',
          'شارژ از طریق درخواست افزایش سکه'
        FROM users
        WHERE id = (
          SELECT user_id
          FROM topup_requests
          WHERE id = ? AND status = 'pending'
        )
        AND changes() = 1
      `).bind(value, requestId),

      db.prepare(`
        UPDATE topup_requests
        SET status = 'completed'
        WHERE id = ?
          AND status = 'pending'
          AND changes() = 1
      `).bind(requestId)
    ]);

    if (
      results[0].meta.changes !== 1 ||
      results[1].meta.changes !== 1 ||
      results[2].meta.changes !== 1
    ) {
      return json({
        success: false,
        message: "درخواست پیدا نشد یا قبلاً بررسی شده است."
      }, 409);
    }

    const request = await db.prepare(`
      SELECT tr.user_id, u.credits
      FROM topup_requests tr
      JOIN users u ON u.id = tr.user_id
      WHERE tr.id = ?
    `).bind(requestId).first();

    return json({
      success: true,
      user_id: request.user_id,
      credits: Number(request.credits),
      message: "درخواست با موفقیت شارژ شد."
    });

  } catch {
    return json({
      success: false,
      message: "شارژ درخواست ناموفق بود."
    }, 500);
  }
}

// رد درخواست توسط مدیر
export async function rejectTopupRequest(db, requestId) {
  try {
    const result = await db.prepare(`
      UPDATE topup_requests
      SET status = 'rejected'
      WHERE id = ?
        AND status = 'pending'
    `).bind(requestId).run();

    if (result.meta.changes !== 1) {
      return json({
        success: false,
        message: "درخواست پیدا نشد یا قبلاً بررسی شده است."
      }, 404);
    }

    return json({
      success: true,
      message: "درخواست افزایش سکه رد شد."
    });

  } catch {
    return json({
      success: false,
      message: "رد درخواست ناموفق بود."
    }, 500);
  }
}

export { json };
