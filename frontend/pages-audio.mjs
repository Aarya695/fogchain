// Cloudflare Pages static assets return 200 even for byte ranges. Only the
// generated MP3 paths are routed here. No credentials or external fetches.
export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url);
    if (!/^\/assets\/[\w-]+\.mp3$/.test(pathname)) return env.ASSETS.fetch(request);
    const headers = new Headers({
      "Content-Type": "audio/mpeg",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "Strict-Transport-Security": "max-age=31536000",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Accept-Ranges": "bytes",
    });
    if (!["GET", "HEAD"].includes(request.method)) {
      headers.set("Allow", "GET, HEAD");
      return new Response(null, {status: 405, headers});
    }
    // Never forward Range, cookies, authorization, or query parameters to the asset binding.
    const asset = await env.ASSETS.fetch(new Request(origin + pathname));
    if (asset.status !== 200 || !/^audio\/mpeg\b/i.test(asset.headers.get("content-type") || "")) {
      return new Response(null, {status: 404, headers});
    }
    const bytes = await asset.arrayBuffer();
    const size = bytes.byteLength;
    const range = request.method === "GET" && !request.headers.has("If-Range") && request.headers.get("Range");
    let start = 0, end = size - 1, status = 200;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
      if (match) {
        start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
        if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
      }
      if (!match || start > end || start >= size) {
        headers.set("Content-Range", "bytes */" + size);
        return new Response(null, {status: 416, headers});
      }
      headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
      status = 206;
    }
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
    headers.set("Content-Length", String(end - start + 1));
    return new Response(request.method === "HEAD" ? null : bytes.slice(start, end + 1), {status, headers});
  },
};
