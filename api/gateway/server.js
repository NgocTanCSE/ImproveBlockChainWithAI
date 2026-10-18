/**
 * Hugging Face Spaces single-port gateway.
 *
 * HF Spaces chỉ expose $PORT (default 7860) ra ngoài. Gateway lắng nghe trên
 * $PORT và chuyển tiếp đơn giản:
 *   HTTP  everything except /socket.io/*   -> Next.js frontend  (127.0.0.1:3001)
 *   WS    /socket.io/* (HTTP polling + upgrade) -> event-service (127.0.0.1:3007)
 *
 * Nhờ vậy trình duyệt chỉ cần nói với 1 cổng ($PORT) và nhận đủ cả trang +
 * real-time WS alert.
 */
const http = require("http");
const httpProxy = require("http-proxy");

const NEXT_URL = process.env.NEXT_URL || "http://127.0.0.1:3001";
const EVENT_URL = process.env.EVENT_SERVICE_URL || "http://127.0.0.1:3007";
const PORT = process.env.PORT || 3000;

const proxy = httpProxy.createProxyServer({
  xfwd: true,
  changeOrigin: true,
  ws: true,
  proxyTimeout: 45000,  // 45s — allow backend 30s Cloudflare LLM call + buffer
  timeout: 45000,       // 45s — match proxyTimeout for consistent behavior
});

proxy.on("error", (err, req, res) => {
  console.error("[gateway] proxy error:", err.message);
  if (res && typeof res.writeHead === "function" && !res.headersSent) {
    res.writeHead(502, { "Content-Type": "text/plain" });
    res.end("Bad Gateway");
  }
});

function isSocketIo(u) {
  return Boolean(u) && (u.indexOf("/socket.io") === 0);
}

const server = http.createServer((req, res) => {
  const target = isSocketIo(req.url) ? EVENT_URL : NEXT_URL;
  proxy.web(req, res, { target });
});

server.on("upgrade", (req, socket) => {
  const target = isSocketIo(req.url) ? EVENT_URL : NEXT_URL;
  proxy.ws(req, socket, { target });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[gateway] listening on :${PORT}  -> Next ${NEXT_URL} | WS ${EVENT_URL}`);
});

module.exports = server;
