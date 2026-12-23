
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // بررسی سلامت سرور
    if (url.pathname === "/api/health") {
      return Response.json({
        success: true,
        message: "سرور معین‌بن فعال است 🎵",
        version: "1.0.0"
      });
    }

    // نمایش سایت
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("سرور معین‌بن فعال است.", {
      headers: { "Content-Type": "text/plain; charset=UTF-8" }
    });
  }
};
