
const ADMIN_COOKIE = "moeinbon_admin";
const USER_COOKIE = "moeinbon_user";
const SESSION_SECONDS = 8 * 60 * 60;

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

function cookie(name, value, maxAge) {
  return `${name}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

function getCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const item = raw.split(";").map(x => x.trim())
    .find(x => x.startsWith(name + "="));
  return item ? item.slice(name.length + 1) : "";
}

function encode(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decode(value) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  return encode(new Uint8Array(await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(value)
  )));
}

async function createSession(username, secret) {
  const payload = encode(new TextEncoder().encode(JSON.stringify({
    username,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  })));

  return payload + "." + await sign(payload, secret);
}

async function verifySession(token, secret) {
  try {
    if (!token || !secret) return null;

    const parts = token.split(".");
    if (parts.length !== 2) return null;

    const [payload, signature] = parts;
    if (signature !== await sign(payload, secret)) return null;

    const data = JSON.parse(new TextDecoder().decode(decode(payload)));
    if (!data.username || data.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }

    return data.username;
  } catch {
    return null;
  }
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const hash = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt,
    iterations: 210000,
    hash: "SHA-256"
  }, key, 256);

  return `pbkdf2$210000$${encode(salt)}$${encode(new Uint8Array(hash))}`;
}

async function verifyPassword(password, stored) {
  try {
    const [algorithm, rounds, saltText, hashText] = stored.split("$");
    const iterations = Number(rounds);

    if (algorithm !== "pbkdf2" ||
        !Number.isInteger(iterations) ||
        iterations < 100000 ||
        iterations > 1000000) return false;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );

    const hash = await crypto.subtle.deriveBits({
      name: "PBKDF2",
      salt: decode(saltText),
      iterations,
      hash: "SHA-256"
    }, key, 256);

    const actual = new Uint8Array(hash);
    const expected = decode(hashText);

    if (actual.length !== expected.length) return false;

    let diff = 0;
    for (let i = 0; i < actual.length; i++) {
      diff |= actual[i] ^ expected[i];
    }

    return diff === 0;
  } catch {
    return false;
  }
}

function validUsername(value) {
  return typeof value === "string" &&
    /^[a-zA-Z0-9_.-]{3,30}$/.test(value);
}

async function recordTransaction(DB, userId, amount, balance, type, description) {
  const info = await DB.prepare(
    "PRAGMA table_info(wallet_transactions)"
  ).all();

  const columns = new Set((info.results || []).map(x => x.name));
  const names = ["user_id", "amount"];
  const values = [userId, amount];

  if (columns.has("balance_after")) {
    names.push("balance_after");
    values.push(balance);
  }

  if (columns.has("type")) {
    names.push("type");
    values.push(type);
  } else if (columns.has("transaction_type")) {
    names.push("transaction_type");
    values.push(type);
  }

  if (columns.has("description")) {
    names.push("description");
    values.push(description);
  }

  await DB.prepare(
    `INSERT INTO wallet_transactions (${names.join(",")})
     VALUES (${names.map(() => "?").join(",")})`
  ).bind(...values).run();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    const adminSecret = env.ADMIN_PASSWORD || "";
    const userSecret = env.USER_SESSION_SECRET || "";

    if (path === "/api/health" && method === "GET") {
      return json({ success: true, message: "سرور معین‌بن فعال است 🎵" });
    }

    // ثبت‌نام
    if (path === "/api/auth/register" && method === "POST") {
      try {
        const body = await request.json();
        const fullName = String(body.full_name || "").trim();
        const username = String(body.username || "").trim();
        const mobile = String(body.mobile || "").trim();
        const password = String(body.password || "");

        if (fullName.length < 2 || fullName.length > 100) {
          return json({ success: false, message: "نام کامل معتبر نیست." }, 400);
        }

        if (!validUsername(username)) {
          return json({ success: false, message: "نام کاربری معتبر نیست." }, 400);
        }

        if (!/^[0-9+\-\s()]{8,15}$/.test(mobile)) {
          return json({ success: false, message: "شماره موبایل معتبر نیست." }, 400);
        }

        if (password.length < 8 || password.length > 128) {
          return json({ success: false, message: "رمز عبور باید حداقل ۸ نویسه باشد." }, 400);
        }

        if (!userSecret) {
          return json({ success: false, message: "تنظیم USER_SESSION_SECRET انجام نشده است." }, 500);
        }

        const existing = await env.DB.prepare(
          "SELECT id FROM users WHERE username = ?"
        ).bind(username).first();

        if (existing) {
          return json({ success: false, message: "این نام کاربری قبلاً ثبت شده است." }, 409);
        }

        const passwordHash = await hashPassword(password);

        await env.DB.prepare(
          `INSERT INTO users
           (username, password_hash, full_name, mobile)
           VALUES (?, ?, ?, ?)`
        ).bind(username, passwordHash, fullName, mobile).run();

        return json({ success: true, message: "ثبت‌نام موفق بود." }, 201);
      } catch {
        return json({ success: false, message: "ثبت‌نام انجام نشد." }, 400);
      }
    }

    // ورود کاربر
    if (path === "/api/auth/login" && method === "POST") {
      try {
        const body = await request.json();
        const username = String(body.username || "").trim();
        const password = String(body.password || "");

        if (!username || !password) {
          return json({ success: false, message: "اطلاعات ورود را کامل کنید." }, 400);
        }

        if (!userSecret) {
          return json({ success: false, message: "تنظیم USER_SESSION_SECRET انجام نشده است." }, 500);
        }

        const user = await env.DB.prepare(
          `SELECT id, username, password_hash, is_active
           FROM users WHERE username = ?`
        ).bind(username).first();

        if (!user || !(await verifyPassword(password, user.password_hash))) {
          return json({ success: false, message: "نام کاربری یا رمز اشتباه است." }, 401);
        }

        if (Number(user.is_active) !== 1) {
          return json({ success: false, message: "حساب شما غیرفعال است." }, 403);
        }

        const token = await createSession(username, userSecret);

        return json({ success: true }, 200, {
          "Set-Cookie": cookie(USER_COOKIE, token, SESSION_SECONDS)
        });
      } catch {
        return json({ success: false, message: "خطا در ورود." }, 400);
      }
    }

    // پروفایل کاربر
    if (path === "/api/auth/me" && method === "GET") {
      const username = await verifySession(
        getCookie(request, USER_COOKIE), userSecret
      );

      if (!username) {
        return json({ success: false, message: "وارد حساب نشده‌اید." }, 401);
      }

      const user = await env.DB.prepare(
        `SELECT id, username, full_name, mobile, credits, created_at, is_active
         FROM users WHERE username = ?`
      ).bind(username).first();

      if (!user || Number(user.is_active) !== 1) {
        return json({ success: false, message: "حساب فعال نیست." }, 403, {
          "Set-Cookie": cookie(USER_COOKIE, "", 0)
        });
      }

      return json({ success: true, user });
    }

    // خروج کاربر
    if (path === "/api/auth/logout" && method === "POST") {
      return json({ success: true }, 200, {
        "Set-Cookie": cookie(USER_COOKIE, "", 0)
      });
    }

    // ورود مدیر
    if (path === "/api/admin/login" && method === "POST") {
      if (!env.ADMIN_USERNAME || !adminSecret) {
        return json({ success: false, message: "تنظیمات مدیر کامل نیست." }, 500);
      }

      try {
        const body = await request.json();

        if (body.username !== env.ADMIN_USERNAME ||
            body.password !== env.ADMIN_PASSWORD) {
          return json({ success: false, message: "اطلاعات مدیر اشتباه است." }, 401);
        }

        const token = await createSession(env.ADMIN_USERNAME, adminSecret);

        return json({ success: true }, 200, {
          "Set-Cookie": cookie(ADMIN_COOKIE, token, SESSION_SECONDS)
        });
      } catch {
        return json({ success: false, message: "درخواست نامعتبر است." }, 400);
      }
    }

    // خروج مدیر
    if (path === "/api/admin/logout" && method === "POST") {
      return json({ success: true }, 200, {
        "Set-Cookie": cookie(ADMIN_COOKIE, "", 0)
      });
    }

    // مسیرهای مدیریت
    if (path.startsWith("/api/admin/")) {
      const username = await verifySession(
        getCookie(request, ADMIN_COOKIE), adminSecret
      );

      if (!username || username !== env.ADMIN_USERNAME) {
        return json({ success: false, message: "دسترسی غیرمجاز است." }, 401);
      }

      if (path === "/api/admin/me" && method === "GET") {
        return json({ success: true, username });
      }

      if (path === "/api/admin/categories" && method === "GET") {
        const result = await env.DB.prepare(
          "SELECT id, name FROM categories ORDER BY id DESC"
        ).all();

        return json({ success: true, categories: result.results || [] });
      }

      if (path === "/api/admin/categories" && method === "POST") {
        try {
          const body = await request.json();
          const name = String(body.name || "").trim();

          if (name.length < 2 || name.length > 40) {
            return json({ success: false, message: "نام دسته‌بندی معتبر نیست." }, 400);
          }

          await env.DB.prepare(
            "INSERT INTO categories (name) VALUES (?)"
          ).bind(name).run();

          return json({ success: true, message: "دسته‌بندی اضافه شد." });
        } catch {
          return json({ success: false, message: "افزودن دسته‌بندی ناموفق بود." }, 400);
        }
      }

      const categoryDelete = path.match(/^\/api\/admin\/categories\/(\d+)$/);

      if (categoryDelete && method === "DELETE") {
        const id = Number(categoryDelete[1]);

        const used = await env.DB.prepare(
          "SELECT id FROM songs WHERE category_id = ? LIMIT 1"
        ).bind(id).first();

        if (used) {
          return json({ success: false, message: "این دسته هنوز آهنگ دارد." }, 409);
        }

        await env.DB.prepare(
          "DELETE FROM categories WHERE id = ?"
        ).bind(id).run();

        return json({ success: true, message: "دسته‌بندی حذف شد." });
      }

      if (path === "/api/admin/users" && method === "GET") {
        const result = await env.DB.prepare(
          `SELECT id, username, full_name, mobile, credits, created_at, is_active
           FROM users ORDER BY id DESC`
        ).all();

        return json({ success: true, users: result.results || [] });
      }

      const statusMatch = path.match(/^\/api\/admin\/users\/(\d+)\/status$/);

      if (statusMatch && method === "POST") {
        const body = await request.json();
        const active = body.is_active;

        if (active !== 0 && active !== 1) {
          return json({ success: false, message: "وضعیت نامعتبر است." }, 400);
        }

        const result = await env.DB.prepare(
          "UPDATE users SET is_active = ? WHERE id = ?"
        ).bind(active, Number(statusMatch[1])).run();

        if (!result.meta.changes) {
          return json({ success: false, message: "کاربر پیدا نشد." }, 404);
        }

        return json({ success: true, is_active: active });
      }

      const chargeMatch = path.match(/^\/api\/admin\/users\/(\d+)\/credits$/);

      if (chargeMatch && method === "POST") {
        try {
          const userId = Number(chargeMatch[1]);
          const body = await request.json();
          const amount = Number(body.amount);

          if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1000000) {
            return json({ success: false, message: "مقدار سکه نامعتبر است." }, 400);
          }

          const user = await env.DB.prepare(
            "SELECT credits FROM users WHERE id = ?"
          ).bind(userId).first();

          if (!user) return json({ success: false, message: "کاربر پیدا نشد." }, 404);

          const balance = Number(user.credits) + amount;

          await env.DB.prepare(
            "UPDATE users SET credits = credits + ? WHERE id = ?"
          ).bind(amount, userId).run();

          await recordTransaction(
            env.DB, userId, amount, balance,
            "admin_charge", "شارژ توسط مدیر"
          );

          return json({ success: true, credits: balance });
        } catch {
          return json({ success: false, message: "خطا در شارژ سکه." }, 500);
        }
      }

      const deductMatch = path.match(/^\/api\/admin\/users\/(\d+)\/deduct-credits$/);

      if (deductMatch && method === "POST") {
        try {
          const userId = Number(deductMatch[1]);
          const body = await request.json();
          const amount = Number(body.amount);

          if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1000000) {
            return json({ success: false, message: "مقدار سکه نامعتبر است." }, 400);
          }

          const result = await env.DB.prepare(
            `UPDATE users SET credits = credits - ?
             WHERE id = ? AND credits >= ?`
          ).bind(amount, userId, amount).run();

          if (!result.meta.changes) {
            return json({ success: false, message: "کاربر پیدا نشد یا موجودی کافی نیست." }, 400);
          }

          const user = await env.DB.prepare(
            "SELECT credits FROM users WHERE id = ?"
          ).bind(userId).first();

          await recordTransaction(
            env.DB, userId, -amount, Number(user.credits),
            "admin_deduction", "کسر توسط مدیر"
          );

          return json({ success: true, credits: Number(user.credits) });
        } catch {
          return json({ success: false, message: "خطا در کسر سکه." }, 500);
        }
      }

      const userDelete = path.match(/^\/api\/admin\/users\/(\d+)$/);

      if (userDelete && method === "DELETE") {
        const userId = Number(userDelete[1]);

        const user = await env.DB.prepare(
          "SELECT id FROM users WHERE id = ?"
        ).bind(userId).first();

        if (!user) return json({ success: false, message: "کاربر پیدا نشد." }, 404);

        try {
          await env.DB.batch([
            env.DB.prepare("DELETE FROM song_access WHERE user_id = ?").bind(userId),
            env.DB.prepare("DELETE FROM wallet_transactions WHERE user_id = ?").bind(userId),
            env.DB.prepare("DELETE FROM topup_requests WHERE user_id = ?").bind(userId),
            env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId)
          ]);

          return json({ success: true, message: "حساب حذف شد." });
        } catch {
          return json({ success: false, message: "حذف حساب انجام نشد." }, 500);
        }
      }

      return json({ success: false, message: "مسیر مدیریت پیدا نشد." }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Moeinbon Music", {
      headers: { "Content-Type": "text/plain; charset=UTF-8" }
    });
  }
};
