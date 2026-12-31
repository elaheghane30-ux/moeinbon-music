
const DEFAULT_SETTINGS = {
  site_name: "معین‌بن",
  theme: "navy-gold",
  primary_color: "#101B35",
  secondary_color: "#D4AF37",
  welcome_enabled: "true",
  welcome_message: "به سایت موسیقی معین‌بن خوش آمدید!"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

// دریافت تنظیمات
export async function getSettings(db) {
  const result = await db.prepare(`
    SELECT key, value
    FROM settings
  `).all();

  const settings = { ...DEFAULT_SETTINGS };

  for (const item of result.results || []) {
    if (Object.hasOwn(settings, item.key)) {
      settings[item.key] = item.value;
    }
  }

  return json({
    success: true,
    settings
  });
}

// ذخیره یک تنظیم
export async function updateSetting(db, key, value) {
  if (!Object.hasOwn(DEFAULT_SETTINGS, key)) {
    return json({
      success: false,
      message: "این تنظیم قابل تغییر نیست."
    }, 400);
  }

  const cleanValue = String(value ?? "").trim();

  if (!cleanValue || cleanValue.length > 500) {
    return json({
      success: false,
      message: "مقدار تنظیم معتبر نیست."
    }, 400);
  }

  if (
    ["primary_color", "secondary_color"].includes(key) &&
    !/^#[0-9a-fA-F]{6}$/.test(cleanValue)
  ) {
    return json({
      success: false,
      message: "کد رنگ معتبر نیست."
    }, 400);
  }

  if (
    key === "welcome_enabled" &&
    !["true", "false"].includes(cleanValue)
  ) {
    return json({
      success: false,
      message: "مقدار فعال‌سازی معتبر نیست."
    }, 400);
  }

  await db.prepare(`
    INSERT INTO settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key)
    DO UPDATE SET value = excluded.value
  `).bind(key, cleanValue).run();

  return json({
    success: true,
    message: "تنظیمات ذخیره شد."
  });
}

// بازگرداندن تنظیمات پیش‌فرض
export async function resetSettings(db) {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await db.prepare(`
      INSERT INTO settings (key, value)
      VALUES (?, ?)
      ON CONFLICT(key)
      DO UPDATE SET value = excluded.value
    `).bind(key, value).run();
  }

  return json({
    success: true,
    message: "تنظیمات پیش‌فرض بازیابی شد."
  });
}

export { DEFAULT_SETTINGS };
