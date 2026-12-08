//! Single-port gateway: the only public port of this container (default 3000).
//!
//! It forwards everything the browser (or any machine-to-machine client)
//! reaches:
//!   * HTTP  everything except /socket.io/* -> web server      (127.0.0.1:3001)
//!   * WS    /socket.io/* -> event-service (127.0.0.1:3007)
//!
//! The gateway never interprets the payloads: it is a byte-for-byte relay, so
//! the web frontend and the event-service keep
//! working unchanged.
//!
//! Note: over HTTP the relay must delimite back the response so the client
//! knows when the answer is complete. This is done by forcing the backend to
//! close the connection after its answer (`Connection: close`).

use std::pin::Pin;
use std::str::from_utf8;
use std::task::{Context, Poll};

use tokio::io::{self, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, ReadBuf};
use tokio::net::TcpStream;

const WEB_URL_DEFAULT: &str = "127.0.0.1:3001";
const EVENT_URL: &str = "127.0.0.1:3007";
const HEAD_TERM: [u8; 4] = [0x0d, 0x0a, 0x0d, 0x0a];
const MAX_REQUEST: usize = 8 * 1024 * 1024;
const MAX_RESPONSE: usize = 32 * 1024 * 1024;
const BUFFER: usize = 8 * 1024;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().with_env_filter("trace").init();

    let port = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse::<u16>().ok())
        .unwrap_or(3000);
    let addr = format!("0.0.0.0:{}", port);
    let listener = match tokio::net::TcpListener::bind(&addr).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("[gateway] bind failed: {}", e);
            std::process::exit(1);
        }
    };
    tracing::info!("[gateway] listening on :{}", port);

    loop {
        let (stream, addr) = match listener.accept().await {
            Ok(res) => res,
            Err(e) => {
                tracing::error!("[gateway] accept error: {}", e);
                continue;
            }
        };
        tracing::debug!("[gateway] connection from {}", addr);
        tokio::spawn(async move {
            if let Err(e) = handle_connection(stream).await {
                // A browser that navigates away mid-request aborts the socket.
                // That is normal client behaviour, not a gateway fault, so it
                // must not be logged at ERROR where it drowns real failures.
                let message = e.to_string();
                if message.contains("client closed connection")
                    || message.contains("Broken pipe")
                    || message.contains("Connection reset")
                {
                    tracing::debug!("[gateway] client went away: {}", message);
                } else {
                    tracing::error!("[gateway] connection error: {}", message);
                }
            }
        });
    }
}

/// Relay one client request to the corresponding backend (web /
/// event-service) and drive it to completion.
async fn handle_connection(mut stream: TcpStream) -> Result<(), Box<dyn std::error::Error>> {
    // 1. Read the whole client request (status line + headers + body).
    let request = read_request(&mut stream).await?;

    // 2. Decide the target and whether we need a websocket tunnel.
    let is_socket_io = request_uri_starts_with(&request, "/socket.io");
    let is_upgrade = has_header(&request, "upgrade", "websocket");
    tracing::debug!(
        "[gateway] is_socket_io={} is_upgrade={} upgrade={:?} conn={:?} len={}",
        is_socket_io,
        is_upgrade,
        find_header(&request, "upgrade"),
        find_header(&request, "connection"),
        request.len()
    );

    let (target, ws_tunnel) = if is_socket_io {
        // All /socket.io/* (long-polling + websocket upgrade) rides the
        // event-service; only the upgrade needs a full-duplex tunnel.
        (EVENT_URL.to_string(), is_upgrade)
    } else {
        (
            std::env::var("WEB_URL").unwrap_or_else(|_| WEB_URL_DEFAULT.to_string()),
            false,
        )
    };

    tracing::debug!(
        "[gateway] {} -> {} (ws_tunnel={})",
        target,
        target,
        ws_tunnel
    );

    // 3. Connect to the target backend.
    let mut upstream = TcpStream::connect(&target).await?;

    // 4. Forward the request to the target backend. Plain HTTP gets a
    //    `Connection: close` so the backend closes the connection after its
    //    answer and the gateway knows the relay is complete.
    let mut request = request;
    if !ws_tunnel {
        strip_accept_encoding(&mut request);
        ensure_connection_close(&mut request);
    }
    upstream.write_all(&request).await?;

    // 5. Read the backend response (status + headers + body) and relay it.
    let resp = read_response(&mut upstream).await?;
    stream.write_all(&resp.bytes).await?;

    if ws_tunnel {
        // The backend answered with `101 Switching Protocols`. Tunnel the
        // websocket frames bidirectionally (the bytes already pulled from the
        // socket are served first by `StreamChain`).
        let mut chain = StreamChain::new(resp.trail, upstream);
        io::copy_bidirectional(&mut stream, &mut chain).await?;
        return Ok(());
    }

    stream.flush().await?;
    Ok(())
}

/// Remove any `Accept-Encoding` header from a raw request so the upstream
/// returns an uncompressed response. The gateway decodes chunked framing as
/// text, so compressed bodies must never reach it.
///
/// The rewrite must keep exactly one header terminator (`CRLFCRLF`). The last
/// header line has no trailing `CRLF` in `head` (it ends where the terminator
/// starts), so rebuilding by concatenating the surviving lines and then
/// re-appending the original terminator used to add a second blank line — a
/// two-byte body shift that corrupted every browser POST when `Accept-Encoding`
/// was the final header.
fn strip_accept_encoding(request: &mut Vec<u8>) {
    let Some(pos) = request.windows(4).position(|w| w == &HEAD_TERM) else {
        return;
    };
    let head = &request[..pos];
    let body = &request[pos + HEAD_TERM.len()..];

    let mut kept_lines: Vec<&[u8]> = Vec::new();
    let mut saw_accept_encoding = false;
    for line in head.split_inclusive(|b| *b == b'\n') {
        if line.to_ascii_lowercase().starts_with(b"accept-encoding:") {
            saw_accept_encoding = true;
        } else {
            kept_lines.push(line);
        }
    }
    if !saw_accept_encoding {
        return;
    }

    let mut out = Vec::with_capacity(request.len());
    for line in kept_lines.iter() {
        // Re-emit each line's content with exactly one CRLF. Normalizing the
        // ending means the last kept line no longer contributes an extra blank
        // line when the final terminator is re-added below.
        let trimmed = line
            .strip_suffix(b"\r\n")
            .or_else(|| line.strip_suffix(b"\n"))
            .unwrap_or(line);
        out.extend_from_slice(trimmed);
        out.extend_from_slice(b"\r\n");
    }
    // One blank line ends the header block: `CRLF` (last line) + `CRLF` (blank).
    out.extend_from_slice(b"\r\n");
    out.extend_from_slice(body);
    *request = out;
}

/// Given a raw request, ensure the forwarded request carries `Connection:
/// close` (overriding keep-alive if any) so the backend knows to close the
/// connection after its answer.
fn ensure_connection_close(request: &mut Vec<u8>) {
    match request.windows(4).position(|w| w == &HEAD_TERM) {
        Some(pos) => {
            let header_block = &request[..pos];
            if !has_header(header_block, "connection", "close") {
                // `pos` points at the first CRLF of the terminator, which is
                // also the last header line's line ending. Insert after it so
                // the new header occupies its own line.
                request.splice(pos + 2..pos + 2, b"Connection: close\r\n".to_vec());
            }
        }
        None => {
            // there is no terminator (weird request); append it anyway
            request.extend_from_slice(b"Connection: close\r\n\r\n");
        }
    }
}

/// A `TcpStream`-like reader that first serves `prefix` bytes (already pulled
/// from the socket) and then reads from the wrapped stream.
struct StreamChain {
    prefix: Vec<u8>,
    stream: TcpStream,
}

impl StreamChain {
    fn new(prefix: Vec<u8>, stream: TcpStream) -> Self {
        StreamChain { prefix, stream }
    }
}

impl std::fmt::Debug for StreamChain {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("StreamChain").finish()
    }
}

impl AsyncRead for StreamChain {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        let me = self.get_mut();
        if !me.prefix.is_empty() {
            let len = me.prefix.len().min(buf.remaining());
            buf.put_slice(&me.prefix[..len]);
            me.prefix.drain(..len);
            return Poll::Ready(Ok(()));
        }
        let read_stream = &mut me.stream;
        Pin::new(read_stream).poll_read(cx, buf)
    }
}

impl AsyncWrite for StreamChain {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        let me = self.get_mut();
        let write_stream = &mut me.stream;
        Pin::new(write_stream).poll_write(cx, buf)
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        let me = self.get_mut();
        let write_stream = &mut me.stream;
        Pin::new(write_stream).poll_flush(cx)
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        let me = self.get_mut();
        let write_stream = &mut me.stream;
        Pin::new(write_stream).poll_shutdown(cx)
    }
}

/// Read a full client request: status-line, headers until the header terminator
/// (CRLFCRLF), then the body (if Content-Length > 0). Returns the bytes the
/// gateway must forward.
async fn read_request(stream: &mut TcpStream) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let mut buf = Vec::new();
    let mut incoming = [0u8; BUFFER];
    loop {
        let n = stream.read(&mut incoming).await?;
        if n == 0 {
            return Err("client closed connection".into());
        }
        if buf.len() + n > MAX_REQUEST {
            return Err("client request too large".into());
        }
        buf.extend_from_slice(&incoming[..n]);
        // the header block is terminated by CRLFCRLF; the body (if any) may
        // already have arrived in the same read.
        if let Some(pos) = buf.windows(4).position(|w| w == &HEAD_TERM) {
            let end = pos + 4;
            let len = content_length(&buf[..end]) as usize;
            if len > 0 {
                // bytes already pulled out of `end` count toward the body
                let already = buf.len().saturating_sub(end);
                if already >= len {
                    return Ok(buf);
                }
                let mut pending = len - already;
                while pending > 0 {
                    let n = stream.read(&mut incoming).await?;
                    if n == 0 {
                        return Err("client closed before body complete".into());
                    }
                    if n > pending {
                        return Err("body longer than Content-Length".into());
                    }
                    buf.extend_from_slice(&incoming[..n]);
                    pending -= n;
                }
            }
            return Ok(buf);
        }
    }
}

/// Read the backend response: status-line, headers, then the body.
///
/// HTTP/1.1 keeps-alive by default, so the response body must be delimited by
/// Content-Length or chunked transfer encoding.
struct BackResp {
    /// The complete answer to send to the client.
    bytes: Vec<u8>,
    /// Bytes already received from the socket after the header terminator
    /// (used for the websocket tunnel where the body is a stream of frames).
    trail: Vec<u8>,
}

async fn read_response(upstream: &mut TcpStream) -> Result<BackResp, Box<dyn std::error::Error>> {
    let mut resp = Vec::new();
    let mut buf = [0u8; BUFFER];
    loop {
        let n = upstream.read(&mut buf).await?;
        if n == 0 {
            break; // server closed -> response is incomplete, stop
        }
        if resp.len() + n > MAX_RESPONSE {
            break;
        }
        resp.extend_from_slice(&buf[..n]);
        if let Some(pos) = resp.windows(4).position(|w| w == &HEAD_TERM) {
            let end = pos + 4;
            let (headers, partial) = resp.split_at(end);
            return read_response_after(headers, partial, upstream).await;
        }
    }
    let status = status_line(&resp);
    tracing::trace!("[gateway] response status (truncated): {}", status);
    Ok(BackResp {
        bytes: resp,
        trail: Vec::new(),
    })
}

/// Continue reading after the response header terminator.
async fn read_response_after(
    headers: &[u8],
    partial: &[u8],
    upstream: &mut TcpStream,
) -> Result<BackResp, Box<dyn std::error::Error>> {
    let chunked = has_header(headers, "transfer-encoding", "chunked");
    let content_length = content_length(headers) as usize;
    tracing::trace!(
        "[gateway] chunked={} content-length={}",
        chunked,
        content_length
    );

    if chunked {
        // The framed body follows. Decode chunked frames into raw bytes and
        // replace the `Transfer-Encoding: chunked` header so the client sees a
        // consistent response.
        let decoded = read_chunked(partial, upstream).await?;
        let mut bytes = patch_transfer_encoding(headers, decoded.len());
        bytes.extend_from_slice(&decoded);
        return Ok(BackResp {
            bytes,
            trail: Vec::new(),
        });
    }

    let mut bytes = headers.to_vec();
    if content_length > 0 {
        // read exactly `content_length` bytes (the already received bytes count)
        let mut pending = content_length.saturating_sub(partial.len());
        let mut body = Vec::new();
        body.extend_from_slice(partial);
        let mut frame = [0u8; BUFFER];
        while pending > 0 {
            let n = upstream.read(&mut frame).await?;
            if n == 0 {
                break;
            }
            if n > pending {
                break;
            }
            body.extend_from_slice(&frame[..n]);
            pending -= n;
        }
        bytes.extend_from_slice(&body);
    } else {
        // No body: anything already pulled from the socket belongs to the
        // upper protocol (websocket frames for a `101`), keep them in `trail`.
        return Ok(BackResp {
            bytes,
            trail: partial.to_vec(),
        });
    }

    tracing::trace!("[gateway] response body length: {}", bytes.len());
    Ok(BackResp {
        bytes,
        trail: Vec::new(),
    })
}

/// Return the first status line (e.g. "HTTP/1.1 101 Switching Protocols").
fn status_line(resp: &[u8]) -> String {
    if let Some(end) = resp.iter().position(|&b| b == b'\r') {
        String::from_utf8_lossy(&resp[..end]).trim().to_string()
    } else {
        String::from("unknown")
    }
}

/// Check that a raw header block has `name` with the exact `value`.
fn has_header(raw: &[u8], name: &str, value: &str) -> bool {
    match find_header(raw, name) {
        Some(line) => line.to_lowercase().contains(&value.to_lowercase()),
        None => false,
    }
}

/// Parse `GET /path HTTP/1.1` and return "/path" (or "/" on failure).
fn request_uri(request: &[u8]) -> String {
    let text = from_utf8(request).unwrap_or_default();
    let first = text.lines().next().unwrap_or_default();
    first
        .split_whitespace()
        .nth(1)
        .map(|s| s.to_string())
        .unwrap_or_default()
}

fn request_uri_starts_with(request: &[u8], prefix: &str) -> bool {
    let uri = request_uri(request);
    uri.starts_with(prefix)
}

/// Given a raw header block, return the first raw line that starts with `name`
/// (headers are split on \r\n).
fn find_header(raw: &[u8], name: &str) -> Option<String> {
    let text = from_utf8(raw).ok()?;
    for line in text.lines() {
        let lower = line.to_lowercase();
        if lower.starts_with(&format!("{}:", name)) {
            return Some(lower);
        }
    }
    None
}

/// Find Content-Length in a raw header block.
fn content_length(raw: &[u8]) -> u64 {
    let Some(line) = find_header(raw, "content-length") else {
        return 0;
    };
    let value = line.split(':').nth(1).map(|s| s.trim()).unwrap_or_default();
    if value.is_empty() {
        return 0;
    }
    value.parse::<u64>().unwrap_or(0)
}

/// Read a chunked body from the socket and decode it, returning the raw
/// (unframed) bytes.
async fn read_chunked(
    partial: &[u8],
    upstream: &mut TcpStream,
) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    // Read everything until the upstream closes (we force `Connection: close`).
    let mut raw = Vec::from(partial);
    let mut frame = [0u8; BUFFER];
    loop {
        let n = upstream.read(&mut frame).await?;
        if n == 0 {
            break;
        }
        if raw.len() + n > MAX_RESPONSE {
            return Err("chunked response too long".into());
        }
        raw.extend_from_slice(&frame[..n]);
    }

    // Decode the chunked framing byte-wise (never assumes UTF-8).
    let mut out = Vec::new();
    let mut pos = 0usize;
    loop {
        let line_end = raw[pos..]
            .windows(2)
            .position(|w| w == b"\r\n")
            .map(|i| pos + i)
            .ok_or("malformed chunk size line")?;
        let size_text = std::str::from_utf8(&raw[pos..line_end])?;
        let size_text = size_text.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(size_text, 16)?;
        pos = line_end + 2;
        if size == 0 {
            break;
        }
        if pos + size + 2 > raw.len() {
            return Err("malformed chunked body".into());
        }
        out.extend_from_slice(&raw[pos..pos + size]);
        pos += size;
        if &raw[pos..pos + 2] != b"\r\n" {
            return Err("malformed chunk trailer".into());
        }
        pos += 2;
    }
    Ok(out)
}

/// Patch the response headers: replace `Transfer-Encoding: chunked` with
/// `Content-Length: <body_length>`.
fn patch_transfer_encoding(res_raw: &[u8], body_length: usize) -> Vec<u8> {
    let text = match from_utf8(res_raw) {
        Ok(t) => t,
        Err(_) => return Vec::new(),
    };
    let lines: Vec<String> = text.split("\r\n").map(|l| l.to_string()).collect();
    let mut fixed = Vec::new();
    let mut has_chunked = false;
    for line in lines {
        let lower = line.to_lowercase();
        if lower.trim_start().starts_with("transfer-encoding:") {
            has_chunked = true;
            continue;
        }
        fixed.push(line);
    }
    if has_chunked {
        fixed.push(format!("Content-Length: {}", body_length));
    }
    let mut out = Vec::new();
    for line in fixed {
        out.extend_from_slice(line.as_bytes());
        out.extend_from_slice(b"\r\n");
    }
    out.extend_from_slice(b"\r\n");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strip(raw: &[u8]) -> Vec<u8> {
        let mut request = raw.to_vec();
        strip_accept_encoding(&mut request);
        request
    }

    #[test]
    fn keeps_a_single_header_terminator_when_accept_encoding_is_last() {
        // The browser sends Accept-Encoding last; this used to leave `\r\n\r\n\r\n`
        // and shift the body by two bytes.
        let out = strip(
            b"POST /x HTTP/1.1\r\nHost: a\r\nContent-Length: 3\r\nAccept-Encoding: gzip, zstd\r\n\r\nabc",
        );
        assert_eq!(
            out,
            b"POST /x HTTP/1.1\r\nHost: a\r\nContent-Length: 3\r\n\r\nabc".to_vec()
        );
    }

    #[test]
    fn keeps_the_body_byte_for_byte_when_accept_encoding_is_in_the_middle() {
        let out = strip(
            b"POST /x HTTP/1.1\r\nHost: a\r\nAccept-Encoding: gzip\r\nContent-Length: 3\r\n\r\nabc",
        );
        assert_eq!(
            out,
            b"POST /x HTTP/1.1\r\nHost: a\r\nContent-Length: 3\r\n\r\nabc".to_vec()
        );
    }

    #[test]
    fn request_without_accept_encoding_is_untouched() {
        let raw = b"POST /x HTTP/1.1\r\nHost: a\r\nContent-Length: 3\r\n\r\nabc";
        assert_eq!(strip(raw), raw.to_vec());
    }

    #[test]
    fn header_match_is_case_insensitive() {
        let out = strip(b"GET / HTTP/1.1\r\nACCEPT-ENCODING: br\r\nHost: a\r\n\r\n");
        assert_eq!(out, b"GET / HTTP/1.1\r\nHost: a\r\n\r\n".to_vec());
    }
}
