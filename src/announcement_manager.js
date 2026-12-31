
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// دریافت اطلاعیه‌ها برای کاربران
export async function getAnnouncements(db) {
  const result = await db.prepare(`
    SELECT
      id,
      title,
      message,
      image_key,
      target_url,
      created_at
    FROM announcements
    ORDER BY id DESC
    LIMIT 50
  `).all();

  return json({
    success: true,
    announcements: result.results || []
  });
}

// انتشار اطلاعیه
export async function addAnnouncement(db, data) {
  const title = String(data.title || "").trim();
  const message = String(data.message || "").trim();
  const imageKey = String(data.image_key || "").trim();
  const targetUrl = String(data.target_url || "").trim();

  if (!title || !message) {
    return json({
      success: false,
      message: "عنوان و متن اطلاعیه الزامی است."
    }, 400);
  }

  if (title.length > 150 || message.length > 5000) {
    return json({
      success: false,
      message: "طول عنوان یا پیام بیش از حد مجاز است."
    }, 400);
  }

  if (targetUrl) {
    try {
      const url = new URL(targetUrl);

      if (url.protocol !== "https:") {
        throw new Error("HTTPS required");
      }
    } catch {
      return json({
        success: false,
        message: "لینک اطلاعیه معتبر نیست."
      }, 400);
    }
  }

  const result = await db.prepare(`
    INSERT INTO announcements (
      title,
      message,
      image_key,
      target_url
    )
    VALUES (?, ?, ?, ?)
  `).bind(
    title,
    message,
    imageKey || null,
    targetUrl || null
  ).run();

  return json({
    success: true,
    announcement_id: result.meta.last_row_id,
    message: "اطلاعیه منتشر شد."
  }, 201);
}

// ویرایش اطلاعیه
export async function updateAnnouncement(db, id, data) {
  const title = String(data.title || "").trim();
  const message = String(data.message || "").trim();
  const imageKey = String(data.image_key || "").trim();
  const targetUrl = String(data.target_url || "").trim();

  if (!title || !message || title.length > 150 || message.length > 5000) {
    return json({
      success: false,
      message: "اطلاعات اطلاعیه معتبر نیست."
    }, 400);
  }

  if (targetUrl) {
    try {
      const url = new URL(targetUrl);
      if (url.protocol !== "https:") throw new Error();
    } catch {
      return json({
        success: false,
        message: "لینک اطلاعیه معتبر نیست."
      }, 400);
    }
  }

  const result = await db.prepare(`
    UPDATE announcements
    SET title = ?,
        message = ?,
        image_key = ?,
        target_url = ?
    WHERE id = ?
  `).bind(
    title,
    message,
    imageKey || null,
    targetUrl || null,
    id
  ).run();

  if (!result.meta.changes) {
    return json({
      success: false,
      message: "اطلاعیه پیدا نشد."
    }, 404);
  }

  return json({
    success: true,
    message: "اطلاعیه ویرایش شد."
  });
}

// حذف اطلاعیه
export async function deleteAnnouncement(db, id) {
  const result = await db.prepare(`
    DELETE FROM announcements
    WHERE id = ?
  `).bind(id).run();

  if (!result.meta.changes) {
    return json({
      success: false,
      message: "اطلاعیه پیدا نشد."
    }, 404);
  }

  return json({
    success: true,
    message: "اطلاعیه حذف شد."
  });
}
