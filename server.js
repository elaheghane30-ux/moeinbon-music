
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = 8787;
const PUBLIC_DIR = path.join(__dirname, "public");

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");

  // بررسی وضعیت سرور
  if (url.pathname === "/api/health") {
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8"
    });
    return res.end(JSON.stringify({
      success: true,
      message: "سرور معین‌بن فعال است 🎵",
      version: "1.0.0"
    }));
  }

  // نمایش صفحات سایت
  let requestedFile = url.pathname === "/"
    ? "index.html"
    : decodeURIComponent(url.pathname.slice(1));

  const filePath = path.resolve(PUBLIC_DIR, requestedFile);

  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404);
      return res.end("صفحه پیدا نشد");
    }

    const ext = path.extname(filePath);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".webp": "image/webp"
    };

    res.writeHead(200, {
      "Content-Type": types[ext] || "application/octet-stream"
    });
    res.end(data);
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("سرور معین‌بن فعال شد!");
  console.log(`http://localhost:${PORT}`);
});
