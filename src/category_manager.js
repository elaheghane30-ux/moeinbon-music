
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// نمایش دسته‌بندی‌ها
export async function getCategories(db) {
  const result = await db.prepare(`
    SELECT
      c.id,
      c.name,
      COUNT(s.id) AS song_count
    FROM categories c
    LEFT JOIN songs s ON s.category_id = c.id
    GROUP BY c.id, c.name
    ORDER BY c.name ASC
  `).all();

  return json({
    success: true,
    categories: result.results || []
  });
}

// افزودن دسته‌بندی
export async function addCategory(db, name) {
  const cleanName = String(name || "").trim();

  if (!cleanName || cleanName.length > 60) {
    return json({
      success: false,
      message: "نام دسته‌بندی باید بین ۱ تا ۶۰ حرف باشد."
    }, 400);
  }

  try {
    const result = await db.prepare(`
      INSERT INTO categories (name)
      VALUES (?)
    `).bind(cleanName).run();

    return json({
      success: true,
      category_id: result.meta.last_row_id,
      message: "دسته‌بندی ایجاد شد."
    }, 201);
  } catch {
    return json({
      success: false,
      message: "این دسته‌بندی قبلاً ثبت شده است."
    }, 409);
  }
}

// ویرایش دسته‌بندی
export async function updateCategory(db, categoryId, name) {
  const cleanName = String(name || "").trim();

  if (!cleanName || cleanName.length > 60) {
    return json({
      success: false,
      message: "نام دسته‌بندی معتبر نیست."
    }, 400);
  }

  try {
    const result = await db.prepare(`
      UPDATE categories
      SET name = ?
      WHERE id = ?
    `).bind(cleanName, categoryId).run();

    if (!result.meta.changes) {
      return json({
        success: false,
        message: "دسته‌بندی پیدا نشد."
      }, 404);
    }

    return json({
      success: true,
      message: "دسته‌بندی ویرایش شد."
    });
  } catch {
    return json({
      success: false,
      message: "نام دسته‌بندی تکراری است."
    }, 409);
  }
}

// حذف دسته‌بندی
export async function deleteCategory(db, categoryId) {
  const usage = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM songs
    WHERE category_id = ?
  `).bind(categoryId).first();

  if (usage && usage.total > 0) {
    return json({
      success: false,
      message: "ابتدا آهنگ‌های این دسته‌بندی را منتقل کنید."
    }, 409);
  }

  const result = await db.prepare(`
    DELETE FROM categories
    WHERE id = ?
  `).bind(categoryId).run();

  if (!result.meta.changes) {
    return json({
      success: false,
      message: "دسته‌بندی پیدا نشد."
    }, 404);
  }

  return json({
    success: true,
    message: "دسته‌بندی حذف شد."
  });
}
