const SESSION_SECONDS = 8 * 60 * 60;
const COOKIE_NAME = "moeinbon_session";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes) {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const base64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);

  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function getSigningKey(secret) {
  if (!secret || typeof secret !== "string") {
    throw new Error("Session secret is missing.");
  }

  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function createSession(secret, type, claims = {}) {
  if (!["admin", "user"].includes(type)) {
    throw new Error("Invalid session type.");
  }

  const now = Math.floor(Date.now() / 1000);

  const payload = {
    type,
    iat: now,
    exp: now + SESSION_SECONDS
  };

  if (type === "admin") {
    if (!claims.username || typeof claims.username !== "string") {
      throw new Error("Invalid admin username.");
    }

    payload.username = claims.username;
  }

  if (type === "user") {
    const userId = Number(claims.userId);

    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new Error("Invalid user ID.");
    }

    payload.userId = userId;
  }

  const encodedPayload = toBase64Url(
    encoder.encode(JSON.stringify(payload))
  );

  const key = await getSigningKey(secret);

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(encodedPayload)
  );

  return `${encodedPayload}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function verifySession(secret, token, expectedType) {
  try {
    if (
      !token ||
      typeof token !== "string" ||
      !["admin", "user"].includes(expectedType)
    ) {
      return null;
    }

    const parts = token.split(".");

    if (parts.length !== 2) return null;

    const [encodedPayload, encodedSignature] = parts;

    const key = await getSigningKey(secret);

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(encodedSignature),
      encoder.encode(encodedPayload)
    );

    if (!valid) return null;

    const payload = JSON.parse(
      decoder.decode(fromBase64Url(encodedPayload))
    );

    const now = Math.floor(Date.now() / 1000);

    if (
      payload.type !== expectedType ||
      !Number.isInteger(payload.iat) ||
      !Number.isInteger(payload.exp) ||
      payload.iat > now + 60 ||
      payload.exp <= now ||
      payload.exp - payload.iat > SESSION_SECONDS
    ) {
      return null;
    }

    if (expectedType === "admin" && !payload.username) {
      return null;
    }

    if (
      expectedType === "user" &&
      (!Number.isSafeInteger(payload.userId) || payload.userId <= 0)
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";

  for (const item of cookieHeader.split(";")) {
    const separator = item.indexOf("=");

    if (separator === -1) continue;

    const key = item.slice(0, separator).trim();
    const value = item.slice(separator + 1).trim();

    if (key === name) {
      return value;
    }
  }

  return null;
}

export async function getAdminSession(request, secret) {
  const token = getCookie(request, COOKIE_NAME);

  return verifySession(secret, token, "admin");
}

export async function getUserSession(request, secret) {
  const token = getCookie(request, COOKIE_NAME);

  return verifySession(secret, token, "user");
}

export function setSessionCookie(token) {
  return {
    "Set-Cookie":
      `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}`
  };
}

export function clearSessionCookie() {
  return {
    "Set-Cookie":
      `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
  };
}
