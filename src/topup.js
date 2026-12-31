
function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// ثبت درخواست افزایش سکه
export async function createTopupRequest(db, userId) {
  try {
    const user = await db.prepare(`
      SELECT id
      FROM users
      WHERE id = ?
        AND is_active = 1
    `).bind(userId).first();

    if (!user) {
      return json({
        success: false,
        message: "حساب کاربری پیدا نشد یا غیرفعال است."
      }, 404);
    }

    const pending = await db.prepare(`
      SELECT id
      FROM topup_requests
      WHERE user_id = ?
        AND status = 'pending'
      LIMIT 1
    `).bind(userId).first();

    if (pending) {
      return json({
        success: true,
        already_pending: true,
        request_id: pending.id,
        message: "درخواست قبلی شما هنوز در انتظار بررسی مدیر است."
      });
    }

    const result = await db.prepare(`
      INSERT INTO topup_requests (
        user_id,
        status
      )
      VALUES (?, 'pending')
    `).bind(userId).run();

    return json({
      success: true,
      request_id: result.meta.last_row_id,
      message: "درخواست افزایش سکه ثبت شد."
    }, 201);

  } catch (error) {
    return json({
      success: false,
      message: "ثبت درخواست افزایش سکه ناموفق بود."
    }, 500);
  }
}

// مشاهده درخواست‌های کاربر
export async function getUserTopupRequests(db, userId) {
  try {
    const result = await db.prepare(`
      SELECT
        id,
        status,
        created_at
      FROM topup_requests
      WHERE user_id = ?
      ORDER BY id DESC
      LIMIT 50
    `).bind(userId).all();

    return json({
      success: true,
      requests: result.results || []
    });

  } catch (error) {
    return json({
      success: false,
      message: "دریافت درخواست‌ها ناموفق بود."
    }, 500);
  }
}

// مشاهده درخواست‌های در انتظار توسط مدیر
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

  } catch (error) {
    return json({
      success: false,
      message: "دریافت درخواست‌های افزایش سکه ناموفق بود."
    }, 500);
  }
}

export { json };
