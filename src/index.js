
const COOKIE_NAME = "moeinbon_admin";
const SESSION_SECONDS = 8 * 60 * 60;

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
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
    "HMAC",
    key,
    new TextEncoder().encode(value)
  );

  return base64url(new Uint8Array(signature));
}

async function createSession(username, secret) {
  const payload = base64url(
    new TextEncoder().encode(
      JSON.stringify({
        username,
        exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
      })
    )
  );

  return payload + "." + await sign(payload, secret);
}

async function verifySession(token, secret) {
  try {
    if (!secret) return false;

    const [payload, signature] = token.split(".");
    if (!payload || !signature) return false;

    if (signature !== await sign(payload, secret)) return false;

    const decoded = atob(
      payload.replace(/-/g, "+").replace(/_/g, "/")
    );

    const data = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(decoded, c => c.charCodeAt(0))
      )
    );

    return data.exp > Math.floor(Date.now() / 1000)
      ? data.username
      : false;
  } catch {
    return false;
  }
}

function getCookie(request) {
  const cookies = request.headers.get("Cookie") || "";

  const item = cookies
    .split(";")
    .map(v => v.trim())
    .find(v => v.startsWith(COOKIE_NAME + "="));

  return item ? item.slice(COOKIE_NAME.length + 1) : "";
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // وضعیت سرور
    if (path === "/api/health") {
      return json({
        success: true,
        message: "سرور معین‌بن فعال است 🎵"
      });
    }

    // ورود مدیر
    if (path === "/api/admin/login" && request.method === "POST") {
      if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) {
        return json({
          success: false,
          message: "تنظیمات مدیر کامل نیست."
        }, 500);
      }

      try {
        const body = await request.json();

        if (
          body.username !== env.ADMIN_USERNAME ||
          body.password !== env.ADMIN_PASSWORD
        ) {
          return json({
            success: false,
            message: "نام کاربری یا رمز اشتباه است."
          }, 401);
        }

        const token = await createSession(
          env.ADMIN_USERNAME,
          env.ADMIN_PASSWORD
        );

        return json({ success: true }, 200, {
          "Set-Cookie":
            `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}`
        });
      } catch {
        return json({
          success: false,
          message: "درخواست نامعتبر است."
        }, 400);
      }
    }

    // خروج مدیر
    if (path === "/api/admin/logout" && request.method === "POST") {
      return json({ success: true }, 200, {
        "Set-Cookie":
          `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`
      });
    }

    // مسیرهای مدیریتی: نیازمند ورود مدیر
    if (path.startsWith("/api/admin/")) {
      const username = await verifySession(
        getCookie(request),
        env.ADMIN_PASSWORD || ""
      );

      if (!username) {
        return json({
          success: false,
          message: "دسترسی غیرمجاز است."
        }, 401);
      }

      // اطلاعات مدیر
      if (path === "/api/admin/me" && request.method === "GET") {
        return json({ success: true, username });
      }

      // دریافت دسته‌بندی‌ها
      if (
        path === "/api/admin/categories" &&
        request.method === "GET"
      ) {
        const result = await env.DB.prepare(
          "SELECT id, name FROM categories ORDER BY id DESC"
        ).all();

        return json({
          success: true,
          categories: result.results || []
        });
      }

      // افزودن دسته‌بندی
      if (
        path === "/api/admin/categories" &&
        request.method === "POST"
      ) {
        try {
          const body = await request.json();
          const name =
            typeof body.name === "string" ? body.name.trim() : "";

          if (name.length < 2 || name.length > 40) {
            return json({
              success: false,
              message: "نام دسته باید بین ۲ تا ۴۰ حرف باشد."
            }, 400);
          }

          await env.DB.prepare(
            "INSERT INTO categories (name) VALUES (?)"
          ).bind(name).run();

          return json({
            success: true,
            message: "دسته‌بندی اضافه شد."
          });
        } catch {
          return json({
            success: false,
            message: "این دسته شاید از قبل وجود داشته باشد."
          }, 400);
        }
      }

      // حذف دسته‌بندی
      const deleteCategoryMatch =
        path.match(/^\/api\/admin\/categories\/(\d+)$/);

      if (
        deleteCategoryMatch &&
        request.method === "DELETE"
      ) {
        const id = Number(deleteCategoryMatch[1]);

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
          return json({
            success: false,
            message: "دسته پیدا نشد."
          }, 404);
        }

        return json({
          success: true,
          message: "دسته حذف شد."
        });
      }

      // دریافت فهرست کاربران همراه وضعیت حساب
      if (
        path === "/api/admin/users" &&
        request.method === "GET"
      ) {
        const result = await env.DB.prepare(
          `SELECT id, username, credits, created_at, is_active
           FROM users
           ORDER BY id DESC`
        ).all();

        return json({
          success: true,
          users: result.results || []
        });
      }

      // فعال یا غیرفعال کردن حساب کاربر
      const userStatusMatch =
        path.match(/^\/api\/admin\/users\/(\d+)\/status$/);

      if (
        userStatusMatch &&
        request.method === "POST"
      ) {
        try {
          const userId = Number(userStatusMatch[1]);

          if (!Number.isSafeInteger(userId) || userId <= 0) {
            return json({
              success: false,
              message: "شناسه کاربر نامعتبر است."
            }, 400);
          }

          const body = await request.json();
          const isActive = body.is_active;

          if (isActive !== 0 && isActive !== 1) {
            return json({
              success: false,
              message: "وضعیت حساب نامعتبر است."
            }, 400);
          }

          const result = await env.DB.prepare(
            "UPDATE users SET is_active = ? WHERE id = ?"
          ).bind(isActive, userId).run();

          if (!result.meta.changes) {
            return json({
              success: false,
              message: "کاربر پیدا نشد."
            }, 404);
          }

          return json({
            success: true,
            message: isActive === 1
              ? "حساب کاربر فعال شد."
              : "حساب کاربر غیرفعال شد.",
            is_active: isActive
          });
        } catch {
          return json({
            success: false,
            message: "خطا در تغییر وضعیت حساب."
          }, 500);
        }
      }

      // شارژ سکه کاربر
      const creditMatch =
        path.match(/^\/api\/admin\/users\/(\d+)\/credits$/);

      if (creditMatch && request.method === "POST") {
        try {
          const userId = Number(creditMatch[1]);

          if (!Number.isSafeInteger(userId) || userId <= 0) {
            return json({
              success: false,
              message: "شناسه کاربر نامعتبر است."
            }, 400);
          }

          const body = await request.json();
          const amount = Number(body.amount);

          if (
            !Number.isSafeInteger(amount) ||
            amount <= 0 ||
            amount > 1000000
          ) {
            return json({
              success: false,
              message: "مقدار سکه باید عددی مثبت و حداکثر یک میلیون باشد."
            }, 400);
          }

          const user = await env.DB.prepare(
            "SELECT id, credits FROM users WHERE id = ?"
          ).bind(userId).first();

          if (!user) {
            return json({
              success: false,
              message: "کاربر پیدا نشد."
            }, 404);
          }

          const newBalance = Number(user.credits) + amount;

          if (!Number.isSafeInteger(newBalance)) {
            return json({
              success: false,
              message: "موجودی نهایی بیش از حد مجاز است."
            }, 400);
          }

          await env.DB.batch([
            env.DB.prepare(
              "UPDATE users SET credits = credits + ? WHERE id = ?"
            ).bind(amount, userId),

            env.DB.prepare(
              `INSERT INTO wallet_transactions
               (user_id, amount, balance_after, type, description)
               VALUES (?, ?, ?, ?, ?)`
            ).bind(
              userId,
              amount,
              newBalance,
              "admin_charge",
              "شارژ سکه توسط مدیر"
            )
          ]);

          return json({
            success: true,
            message: "سکه‌های کاربر با موفقیت شارژ شد.",
            credits: newBalance
          });
        } catch {
          return json({
            success: false,
            message: "خطا در شارژ سکه‌ها."
          }, 500);
        }
      }

      // کاهش سکه کاربر توسط مدیر
      const deductCreditMatch =
        path.match(/^\/api\/admin\/users\/(\d+)\/deduct-credits$/);

      if (
        deductCreditMatch &&
        request.method === "POST"
      ) {
        try {
          const userId = Number(deductCreditMatch[1]);

          if (!Number.isSafeInteger(userId) || userId <= 0) {
            return json({
              success: false,
              message: "شناسه کاربر نامعتبر است."
            }, 400);
          }

          const body = await request.json();
          const amount = Number(body.amount);

          if (
            !Number.isSafeInteger(amount) ||
            amount <= 0 ||
            amount > 1000000
          ) {
            return json({
              success: false,
              message: "مقدار کاهش سکه نامعتبر است."
            }, 400);
          }

          const result = await env.DB.prepare(
            `UPDATE users
             SET credits = credits - ?
             WHERE id = ? AND credits >= ?`
          ).bind(amount, userId, amount).run();

          if (!result.meta.changes) {
            const user = await env.DB.prepare(
              "SELECT id, credits FROM users WHERE id = ?"
            ).bind(userId).first();

            if (!user) {
              return json({
                success: false,
                message: "کاربر پیدا نشد."
              }, 404);
            }

            return json({
              success: false,
              message: "موجودی کاربر برای این کاهش کافی نیست."
            }, 400);
          }

          const user = await env.DB.prepare(
            "SELECT credits FROM users WHERE id = ?"
          ).bind(userId).first();

          await env.DB.prepare(
            `INSERT INTO wallet_transactions
             (user_id, amount, balance_after, type, description)
             VALUES (?, ?, ?, ?, ?)`
          ).bind(
            userId,
            -amount,
            Number(user.credits),
            "admin_deduction",
            "کاهش سکه توسط مدیر"
          ).run();

          return json({
            success: true,
            message: "سکه‌های کاربر با موفقیت کاهش یافت.",
            credits: Number(user.credits)
          });
        } catch {
          return json({
            success: false,
            message: "خطا در کاهش سکه‌ها."
          }, 500);
        }
      }

      // حذف حساب کاربر
      const deleteUserMatch =
        path.match(/^\/api\/admin\/users\/(\d+)$/);

      if (deleteUserMatch && request.method === "DELETE") {
        try {
          const userId = Number(deleteUserMatch[1]);

          if (!Number.isSafeInteger(userId) || userId <= 0) {
            return json({
              success: false,
              message: "شناسه کاربر نامعتبر است."
            }, 400);
          }

          const user = await env.DB.prepare(
            "SELECT id FROM users WHERE id = ?"
          ).bind(userId).first();

          if (!user) {
            return json({
              success: false,
              message: "کاربر پیدا نشد."
            }, 404);
          }

          await env.DB.batch([
            env.DB.prepare(
              "DELETE FROM song_access WHERE user_id = ?"
            ).bind(userId),

            env.DB.prepare(
              "DELETE FROM wallet_transactions WHERE user_id = ?"
            ).bind(userId),

            env.DB.prepare(
              "DELETE FROM topup_requests WHERE user_id = ?"
            ).bind(userId),

            env.DB.prepare(
              "DELETE FROM users WHERE id = ?"
            ).bind(userId)
          ]);

          return json({
            success: true,
            message: "حساب کاربر حذف شد."
          });
        } catch {
          return json({
            success: false,
            message: "خطا در حذف حساب کاربر."
          }, 500);
        }
      }

      return json({
        success: false,
        message: "مسیر پیدا نشد."
      }, 404);
    }

    // نمایش فایل‌های سایت
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("سرور معین‌بن فعال است.", {
      headers: {
        "Content-Type": "text/plain; charset=UTF-8"
      }
    });
  }
};
