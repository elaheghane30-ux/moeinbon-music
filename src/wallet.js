function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// دریافت موجودی کیف پول
export async function getWalletBalance(db, userId) {
  try {
    const user = await db.prepare(`
      SELECT credits
      FROM users
      WHERE id = ?
        AND is_active = 1
    `).bind(userId).first();

    if (!user) {
      return json({
        success: false,
        message: "حساب کاربری پیدا نشد."
      }, 404);
    }

    return json({
      success: true,
      credits: Number(user.credits)
    });
  } catch {
    return json({
      success: false,
      message: "دریافت موجودی ناموفق بود."
    }, 500);
  }
}

// دریافت تاریخچه تراکنش‌ها
export async function getWalletHistory(db, userId) {
  try {
    const result = await db.prepare(`
      SELECT
        id,
        amount,
        balance_after,
        type,
        description,
        created_at
      FROM wallet_transactions
      WHERE user_id = ?
      ORDER BY id DESC
      LIMIT 100
    `).bind(userId).all();

    return json({
      success: true,
      transactions: result.results || []
    });
  } catch {
    return json({
      success: false,
      message: "دریافت تاریخچه تراکنش‌ها ناموفق بود."
    }, 500);
  }
}

// خلاصه کیف پول
export async function getWalletSummary(db, userId) {
  try {
    const user = await db.prepare(`
      SELECT credits
      FROM users
      WHERE id = ?
        AND is_active = 1
    `).bind(userId).first();

    if (!user) {
      return json({
        success: false,
        message: "حساب کاربری پیدا نشد."
      }, 404);
    }

    const stats = await db.prepare(`
      SELECT
        COUNT(*) AS total_transactions,

        COALESCE(SUM(
          CASE
            WHEN amount > 0 THEN amount
            ELSE 0
          END
        ), 0) AS total_received,

        COALESCE(SUM(
          CASE
            WHEN amount < 0 THEN ABS(amount)
            ELSE 0
          END
        ), 0) AS total_spent

      FROM wallet_transactions
      WHERE user_id = ?
    `).bind(userId).first();

    return json({
      success: true,
      balance: Number(user.credits),
      statistics: stats
    });
  } catch {
    return json({
      success: false,
      message: "دریافت خلاصه کیف پول ناموفق بود."
    }, 500);
  }
}
