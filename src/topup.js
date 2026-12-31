
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// ثبت درخواست افزایش سکه توسط کاربر
export async function createTopupRequest(db, userId, requestedAmount = null) {
  if (
    requestedAmount !== null &&
    (!Number.isInteger(requestedAmount) || requestedAmount <= 0)
  ) {
    return json({
      success: false,
      message: "مقدار درخواست نامعتبر است."
    }, 400);
  }

  const user = await db.prepare(`
    SELECT id FROM users WHERE id = ?
  `).bind(userId).first();

  if (!user) {
    return json({
      success: false,
      message: "حساب کاربری پیدا نشد."
    }, 404);
  }

  const result = await db.prepare(`
    INSERT INTO topup_requests (
      user_id,
      requested_amount,
      status
    )
    VALUES (?, ?, 'pending')
  `).bind(userId, requestedAmount).run();

  return json({
    success: true,
    request_id: result.meta.last_row_id,
    message: "درخواست افزایش سکه ثبت شد و منتظر بررسی مدیر است."
  }, 201);
}

// مشاهده درخواست‌های افزایش سکه کاربر
export async function getUserTopupRequests(db, userId) {
  const result = await db.prepare(`
    SELECT
      id,
      requested_amount,
      status,
      created_at,
      processed_at
    FROM topup_requests
    WHERE user_id = ?
    ORDER BY id DESC
    LIMIT 50
  `).bind(userId).all();

  return json({
    success: true,
    requests: result.results || []
  });
}

// مشاهده درخواست‌های کاربران توسط مدیر
export async function getPendingTopupRequests(db) {
  const result = await db.prepare(`
    SELECT
      tr.id,
      tr.user_id,
      u.username,
      tr.requested_amount,
      tr.status,
      tr.created_at
    FROM topup_requests tr
    JOIN users u ON u.id = tr.user_id
    WHERE tr.status = 'pending'
    ORDER BY tr.id ASC
  `).all();

  return json({
    success: true,
    requests: result.results || []
  });
}

export { json };
