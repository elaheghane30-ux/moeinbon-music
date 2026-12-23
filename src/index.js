
const COOKIE_NAME = "moeinbon_admin";
const SESSION_SECONDS = 8 * 60 * 60;

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(value)
  );
  return base64url(new Uint8Array(signature));
}

async function createSession(username, secret) {
  const payload = base64url(new TextEncoder().encode(JSON.stringify({
    username,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  })));
  return payload + "." + await sign(payload, secret);
}

async function verifySession(token, secret) {
  try {
    if (!secret) return false;
    const [payload, signature] = token.split(".");
    if (!payload || !signature) return false;

    if (signature !== await sign(payload, secret)) return false;

    const decoded = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const data = JSON.parse(new TextDecoder().decode(
      Uint8Array.from(decoded, c => c.charCodeAt(0))
    ));

    return data.exp > Math.floor(Date.now() / 1000)
      ? data.username : false;
  } catch {
    return false;
  }
}

function getCookie(request) {
  const cookies = request.headers.get("Cookie") || "";
  const item = cookies.split(";").map(v => v.trim())
    .find(v => v.startsWith(COOKIE_NAME + "="));
  return item ? item.slice(COOKIE_NAME.length + 1) : "";
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/health") {
      return json({ success: true, message: "سرور معین‌بن فعال است 🎵" });
    }

    if (path === "/api/admin/login" && request.method === "POST") {
      if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) {
        return json({ success: false, message: "تنظیمات مدیر کامل نیست." }, 500);
      }

      try {
        const body = await request.json();

        if (
          body.username !== env.ADMIN_USERNAME ||
          body.password !== env.ADMIN_PASSWORD
        ) {
          return json({ success: false, message: "نام کاربری یا رمز اشتباه است." }, 401);
        }

        const token = await createSession(env.ADMIN_USERNAME, env.ADMIN_PASSWORD);

        return json({ success: true }, 200, {
          "Set-Cookie": `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}`
        });
      } catch {
        return json({ success: false, message: "درخواست نامعتبر است." }, 400);
      }
    }

    if (path === "/api/admin/logout" && request.method === "POST") {
      return json({ success: true }, 200, {
        "Set-Cookie": `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`
      });
    }

    if (path.startsWith("/api/admin/")) {
      const username = await verifySession(
        getCookie(request), env.ADMIN_PASSWORD || ""
      );

      if (!username) {
        return json({ success: false, message: "دسترسی غیرمجاز است." }, 401);
      }

      if (path === "/api/admin/me" && request.method === "GET") {
        return json({ success: true, username });
      }

      // دریافت فهرست دسته‌بندی‌ها
      if (path === "/api/admin/categories" && request.method === "GET") {
        const result = await env.DB.prepare(
          "SELECT id, name FROM categories ORDER BY id DESC"
        ).all();

        return json({ success: true, categories: result.results || [] });
      }

      // افزودن دسته‌بندی جدید
      if (path === "/api/admin/categories" && request.method === "POST") {
        try {
          const body = await request.json();
          const name = typeof body.name === "string" ? body.name.trim() : "";

          if (name.length < 2 || name.length > 40) {
            return json({
              success: false,
              message: "نام دسته باید بین ۲ تا ۴۰ حرف باشد."
            }, 400);
          }

          await env.DB.prepare(
            "INSERT INTO categories (name) VALUES (?)"
          ).bind(name).run();

          return json({ success: true, message: "دسته‌بندی اضافه شد." });
        } catch {
          return json({
            success: false,
            message: "این دسته شاید از قبل وجود داشته باشد."
          }, 400);
        }
      }

      // حذف دسته‌بندی
      const deleteMatch = path.match(/^\/api\/admin\/categories\/(\d+)$/);

      if (deleteMatch && request.method === "DELETE") {
        const id = Number(deleteMatch[1]);

        const used = await env.DB.prepare(
          "SELECT id FROM songs WHERE category_id = ? LIMIT 1"
        ).bind(id).first();

        if (used) {
          return json({
            success: false,
            message: "این دسته آهنگ دارد و فعلاً قابل حذف نیست."
          }, 409);
        }

        const result = await env.DB.prepare(
          "DELETE FROM categories WHERE id = ?"
        ).bind(id).run();

        if (!result.meta.changes) {
          return json({ success: false, message: "دسته پیدا نشد." }, 404);
        }

        return json({ success: true, message: "دسته حذف شد." });
      }

      return json({ success: false, message: "مسیر پیدا نشد." }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("سرور معین‌بن فعال است.", {
      headers: { "Content-Type": "text/plain; charset=UTF-8" }
    });
  }
};
