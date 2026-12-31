
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// دریافت فهرست آهنگ‌ها
export async function getSongs(db, search = "") {
  const result = await db.prepare(`
    SELECT
      s.id,
      s.title,
      s.artist,
      s.category_id,
      c.name AS category_name,
      s.file_key,
      s.created_at
    FROM songs s
    LEFT JOIN categories c ON c.id = s.category_id
    WHERE s.title LIKE ?
       OR COALESCE(s.artist, '') LIKE ?
    ORDER BY s.id DESC
  `).bind(`%${search}%`, `%${search}%`).all();

  return json({
    success: true,
    songs: result.results || []
  });
}

// افزودن آهنگ
export async function addSong(db, data) {
  const title = String(data.title || "").trim();
  const artist = String(data.artist || "").trim();
  const fileKey = String(data.file_key || "").trim();
  const categoryId = data.category_id || null;

  if (!title || !fileKey) {
    return json({
      success: false,
      message: "عنوان و شناسه فایل آهنگ الزامی است."
    }, 400);
  }

  if (!/^[a-zA-Z0-9._/-]+\.mp3$/i.test(fileKey)) {
    return json({
      success: false,
      message: "شناسه فایل معتبر نیست."
    }, 400);
  }

  const result = await db.prepare(`
    INSERT INTO songs (
      title,
      artist,
      category_id,
      file_key
    )
    VALUES (?, ?, ?, ?)
  `).bind(
    title,
    artist || null,
    categoryId,
    fileKey
  ).run();

  return json({
    success: true,
    song_id: result.meta.last_row_id,
    message: "آهنگ ثبت شد."
  }, 201);
}

// ویرایش آهنگ
export async function updateSong(db, songId, data) {
  const title = String(data.title || "").trim();
  const artist = String(data.artist || "").trim();
  const categoryId = data.category_id || null;

  if (!title) {
    return json({
      success: false,
      message: "عنوان آهنگ الزامی است."
    }, 400);
  }

  const result = await db.prepare(`
    UPDATE songs
    SET title = ?,
        artist = ?,
        category_id = ?
    WHERE id = ?
  `).bind(
    title,
    artist || null,
    categoryId,
    songId
  ).run();

  if (!result.meta.changes) {
    return json({
      success: false,
      message: "آهنگ پیدا نشد."
    }, 404);
  }

  return json({
    success: true,
    message: "آهنگ ویرایش شد."
  });
}

// حذف آهنگ
export async function deleteSong(db, songId) {
  const result = await db.prepare(`
    DELETE FROM songs
    WHERE id = ?
  `).bind(songId).run();

  if (!result.meta.changes) {
    return json({
      success: false,
      message: "آهنگ پیدا نشد."
    }, 404);
  }

  return json({
    success: true,
    message: "آهنگ حذف شد."
  });
}
