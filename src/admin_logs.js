
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// ثبت فعالیت مدیر
export async function createAdminLog(
  db,
  adminUsername,
  action,
  details = ""
) {
  if (!adminUsername || !action) {
    return json({
      success: false,
      message: "اطلاعات ثبت فعالیت ناقص است."
    }, 400);
  }

  await db.prepare(`
    INSERT INTO admin_logs (
      admin_username,
      action,
      details
    )
    VALUES (?, ?, ?)
  `).bind(
    adminUsername,
    action,
    details
  ).run();

  return json({
    success: true,
    message: "فعالیت مدیر ثبت شد."
  });
}

// دریافت تاریخچه فعالیت‌های مدیر
export async function getAdminLogs(db, limit = 100) {
  const safeLimit = Math.min(
    Math.max(Number(limit) || 100, 1),
    500
  );

  const result = await db.prepare(`
    SELECT
      id,
      admin_username,
      action,
      details,
      created_at
    FROM admin_logs
    ORDER BY id DESC
    LIMIT ?
  `).bind(safeLimit).all();

  return json({
    success: true,
    logs: result.results || []
  });
}
