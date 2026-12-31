
const USER_COOKIE = "moeinbon_session";
const ADMIN_COOKIE = "moeinbon_admin";

const SESSION_SECONDS = 8 * 60 * 60;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(value) {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);

  return Uint8Array.from(binary, char => char.charCodeAt(0));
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

  return base64UrlEncode(new Uint8Array(signature));
}

async function verify(value, signature, secret) {
  const expected = await sign(value, secret);

  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(signature);

  if (a.length !== b.length) return false;

  return crypto.subtle.timingSafeEqual
    ? crypto.subtle.timingSafeEqual(a, b)
    : expected === signature;
}

function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";

  for (const part of cookies.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;

    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();

    if (key === name) return value;
  }

  return null;
}

export async function createSession(
  payload,
  secret,
  type = "user"
) {
  const now = Math.floor(Date.now() / 1000);

  const session = {
    ...payload,
    type,
    iat: now,
    exp: now + SESSION_SECONDS
  };

  const encoded = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify(session))
  );

  const signature = await sign(encoded, secret);

  return `${encoded}.${signature}`;
}

export async function verifySession(token, secret, expectedType) {
  if (!token || !secret) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encoded, signature] = parts;

  try {
    if (!await verify(encoded, signature, secret)) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(encoded))
    );

    const now = Math.floor(Date.now() / 1000);

    if (payload.exp <= now) return null;
    if (payload.iat > now + 60) return null;
    if (payload.type !== expectedType) return null;

    return payload;
  } catch {
    return null;
  }
}

export async function getUserSession(request, env) {
  const token = getCookie(request, USER_COOKIE);

  return verifySession(
    token,
    env.USER_SESSION_SECRET,
    "user"
  );
}

export async function getAdminSession(request, env) {
  const token = getCookie(request, ADMIN_COOKIE);

  return verifySession(
    token,
    env.USER_SESSION_SECRET,
    "admin"
  );
}

export function clearUserSession() {
  return new Response(JSON.stringify({ success: true }), {
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `${USER_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
      "Cache-Control": "no-store"
    }
  });
}

export function clearAdminSession() {
  return new Response(JSON.stringify({ success: true }), {
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `${ADMIN_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
      "Cache-Control": "no-store"
    }
  });
}

export const SESSION_CONFIG = {
  userCookie: USER_COOKIE,
  adminCookie: ADMIN_COOKIE,
  durationSeconds: SESSION_SECONDS
};
