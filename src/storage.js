
const encoder = new TextEncoder();

function base64Url(data) {
  const bytes = new Uint8Array(data);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(data) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", data)
  );
}

async function hmac(key, data) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  return new Uint8Array(
    await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data))
  );
}

function hex(bytes) {
  return [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
}

function uriEncode(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, c =>
    "%" + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

function getConfig(env) {
  const endpoint = env.B2_ENDPOINT;
  const bucket = env.B2_BUCKET;
  const region = env.B2_REGION;
  const accessKey = env.B2_ACCESS_KEY_ID;
  const secretKey = env.B2_SECRET_ACCESS_KEY;

  if (!endpoint || !bucket || !region || !accessKey || !secretKey) {
    throw new Error("B2 storage configuration is incomplete");
  }

  const parsed = new URL(endpoint);

  if (parsed.protocol !== "https:") {
    throw new Error("B2 endpoint must use HTTPS");
  }

  return {
    host: parsed.host,
    bucket,
    region,
    accessKey,
    secretKey
  };
}

async function signRequest(env, method, objectKey, body = null) {
  const cfg = getConfig(env);
  const now = new Date();
  const timestamp = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = timestamp.slice(0, 8);

  const path = "/" + uriEncode(cfg.bucket) + "/" +
    objectKey.split("/").map(uriEncode).join("/");

  const payloadHash = hex(
    await sha256(body || new Uint8Array())
  );

  const canonicalHeaders =
    "host:" + cfg.host + "\n" +
    "x-amz-content-sha256:" + payloadHash + "\n" +
    "x-amz-date:" + timestamp + "\n";

  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";

  const canonicalRequest = [
    method,
    path,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join("\n");

  const scope = `${date}/${cfg.region}/s3/aws4_request`;

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    timestamp,
    scope,
    hex(await sha256(encoder.encode(canonicalRequest)))
  ].join("\n");

  const kDate = await hmac(
    encoder.encode("AWS4" + cfg.secretKey),
    date
  );
  const kRegion = await hmac(kDate, cfg.region);
  const kService = await hmac(kRegion, "s3");
  const kSigning = await hmac(kService, "aws4_request");
  const signature = hex(await hmac(kSigning, stringToSign));

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: `https://${cfg.host}${path}`,
    headers: {
      "Authorization": authorization,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": timestamp
    }
  };
}

export async function uploadPrivateObject(env, objectKey, file, contentType = "audio/mpeg") {
  if (!objectKey || objectKey.startsWith("/") || objectKey.includes("..")) {
    throw new Error("Invalid object key");
  }

  const body = file instanceof Uint8Array ? file : new Uint8Array(file);
  const signed = await signRequest(env, "PUT", objectKey, body);

  const response = await fetch(signed.url, {
    method: "PUT",
    headers: {
      ...signed.headers,
      "Content-Type": contentType
    },
    body
  });

  if (!response.ok) {
    throw new Error(`B2 upload failed: ${response.status}`);
  }

  return {
    key: objectKey,
    size: body.byteLength
  };
}

export async function getPrivateObject(env, objectKey) {
  if (!objectKey || objectKey.startsWith("/") || objectKey.includes("..")) {
    throw new Error("Invalid object key");
  }

  const signed = await signRequest(env, "GET", objectKey);

  const response = await fetch(signed.url, {
    method: "GET",
    headers: signed.headers
  });

  if (!response.ok) {
    throw new Error(`B2 download failed: ${response.status}`);
  }

  return response;
}

export async function deletePrivateObject(env, objectKey) {
  if (!objectKey || objectKey.startsWith("/") || objectKey.includes("..")) {
    throw new Error("Invalid object key");
  }

  const signed = await signRequest(env, "DELETE", objectKey);

  const response = await fetch(signed.url, {
    method: "DELETE",
    headers: signed.headers
  });

  if (!response.ok) {
    throw new Error(`B2 delete failed: ${response.status}`);
  }

  return true;
}
