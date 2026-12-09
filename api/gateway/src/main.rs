// Copyright 2026 Blockchain AI Sentinel contributors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

use std::str::from_utf8;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

const WEB_URL_DEFAULT: &str = "127.0.0.1:3001";
const HEAD_TERM: [u8; 4] = [0x0d, 0x0a, 0x0d, 0x0a];
const MAX_REQUEST: usize = 8 * 1024 * 1024;
const MAX_RESPONSE: usize = 32 * 1024 * 1024;
const BUFFER: usize = 8 * 1024;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().with_env_filter("info").init();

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
        let (stream, peer) = match listener.accept().await {
            Ok(res) => res,
            Err(e) => {
                tracing::error!("[gateway] accept error: {}", e);
                continue;
            }
        };
        tracing::debug!("[gateway] connection from {}", peer);
        tokio::spawn(async move {
            if let Err(e) = handle_connection(stream).await {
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

async fn handle_connection(mut stream: TcpStream) -> Result<(), Box<dyn std::error::Error>> {
    let mut request = read_request(&mut stream).await?;
    let target = std::env::var("WEB_URL").unwrap_or_else(|_| WEB_URL_DEFAULT.to_string());
    let is_head = request_method(&request).eq_ignore_ascii_case("HEAD");

    let mut upstream = TcpStream::connect(&target).await?;
    strip_accept_encoding(&mut request);
    ensure_connection_close(&mut request);
    upstream.write_all(&request).await?;

    let response = if is_head {
        read_response_headers_only(&mut upstream).await?
    } else {
        read_response(&mut upstream).await?
    };
    stream.write_all(&response).await?;
    stream.flush().await?;
    Ok(())
}

fn request_method(request: &[u8]) -> String {
    let text = from_utf8(request).unwrap_or_default();
    text.lines()
        .next()
        .unwrap_or_default()
        .split_whitespace()
        .next()
        .unwrap_or_default()
        .to_string()
}

fn strip_accept_encoding(request: &mut Vec<u8>) {
    let Some(pos) = request.windows(4).position(|w| w == &HEAD_TERM) else {
        return;
    };
    let head = &request[..pos];
    let body = &request[pos + HEAD_TERM.len()..];

    let mut kept_lines: Vec<&[u8]> = Vec::new();
    let mut stripped = false;
    for line in head.split_inclusive(|b| *b == b'\n') {
        let lower = line.to_ascii_lowercase();
        if lower.starts_with(b"accept-encoding:")
            || lower.starts_with(b"expect:")
            || lower.starts_with(b"connection:")
        {
            stripped = true;
        } else {
            kept_lines.push(line);
        }
    }
    if !stripped {
        return;
    }

    let mut out = Vec::with_capacity(request.len());
    for line in kept_lines.iter() {
        let trimmed = line
            .strip_suffix(b"\r\n")
            .or_else(|| line.strip_suffix(b"\n"))
            .unwrap_or(line);
        out.extend_from_slice(trimmed);
        out.extend_from_slice(b"\r\n");
    }
    out.extend_from_slice(b"\r\n");
    out.extend_from_slice(body);
    *request = out;
}

fn ensure_connection_close(request: &mut Vec<u8>) {
    match request.windows(4).position(|w| w == &HEAD_TERM) {
        Some(pos) => {
            let header_block = &request[..pos];
            if !has_header(header_block, "connection", "close") {
                request.splice(pos + 2..pos + 2, b"Connection: close\r\n".to_vec());
            }
        }
        None => {
            request.extend_from_slice(b"Connection: close\r\n\r\n");
        }
    }
}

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
        if let Some(pos) = buf.windows(4).position(|w| w == &HEAD_TERM) {
            let end = pos + 4;
            let len = content_length(&buf[..end]) as usize;
            if len > 0 {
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
                    if buf.len() + n > MAX_REQUEST {
                        return Err("client request too large".into());
                    }
                    buf.extend_from_slice(&incoming[..n]);
                    pending -= n;
                }
            }
            return Ok(buf);
        }
    }
}

async fn read_response_headers_only(
    upstream: &mut TcpStream,
) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let mut resp = Vec::new();
    let mut buf = [0u8; BUFFER];
    loop {
        let n = upstream.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        if resp.len() + n > MAX_RESPONSE {
            break;
        }
        resp.extend_from_slice(&buf[..n]);
        if let Some(pos) = resp.windows(4).position(|w| w == &HEAD_TERM) {
            let end = pos + 4;
            return Ok(rebuild_response(&resp[..end], None));
        }
    }
    Ok(resp)
}

async fn read_response(upstream: &mut TcpStream) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let mut resp = Vec::new();
    let mut buf = [0u8; BUFFER];
    loop {
        let n = upstream.read(&mut buf).await?;
        if n == 0 {
            break;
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
    Ok(resp)
}

async fn read_response_after(
    headers: &[u8],
    partial: &[u8],
    upstream: &mut TcpStream,
) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let code = status_code(headers);
    let bodyless = (code >= 100 && code < 200) || code == 204 || code == 304;
    if bodyless {
        return Ok(rebuild_response(headers, None));
    }

    let chunked = has_header(headers, "transfer-encoding", "chunked");
    let content_length = content_length(headers) as usize;

    let body = if chunked {
        read_chunked(partial, upstream).await?
    } else if content_length > 0 {
        let mut pending = content_length.saturating_sub(partial.len());
        let mut body = Vec::new();
        body.extend_from_slice(partial);
        let mut frame = [0u8; BUFFER];
        while pending > 0 {
            let n = upstream.read(&mut frame).await?;
            if n == 0 || n > pending {
                break;
            }
            body.extend_from_slice(&frame[..n]);
            pending -= n;
        }
        body.truncate(content_length);
        body
    } else {
        let mut body = Vec::from(partial);
        let mut frame = [0u8; BUFFER];
        loop {
            let n = upstream.read(&mut frame).await?;
            if n == 0 || body.len() + n > MAX_RESPONSE {
                break;
            }
            body.extend_from_slice(&frame[..n]);
        }
        body
    };

    Ok(rebuild_response(headers, Some(&body)))
}

fn status_code(headers: &[u8]) -> u16 {
    let text = from_utf8(headers).unwrap_or_default();
    text.lines()
        .next()
        .unwrap_or_default()
        .split_whitespace()
        .nth(1)
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(200)
}

fn rebuild_response(headers: &[u8], body: Option<&[u8]>) -> Vec<u8> {
    let Some(pos) = headers.windows(4).position(|w| w == &HEAD_TERM) else {
        let mut out = headers.to_vec();
        if let Some(body) = body {
            out.extend_from_slice(body);
        }
        return out;
    };
    let head = &headers[..pos];
    let mut out = Vec::with_capacity(head.len() + body.map(|b| b.len()).unwrap_or(0) + 128);
    for (index, line) in head.split_inclusive(|b| *b == b'\n').enumerate() {
        let lower = line.to_ascii_lowercase();
        let mut skip = index > 0
            && (lower.starts_with(b"transfer-encoding:") || lower.starts_with(b"connection:"));
        if index > 0 && lower.starts_with(b"content-length:") {
            skip = body.is_some();
        }
        if skip {
            continue;
        }
        let trimmed = line
            .strip_suffix(b"\r\n")
            .or_else(|| line.strip_suffix(b"\n"))
            .unwrap_or(line);
        out.extend_from_slice(trimmed);
        out.extend_from_slice(b"\r\n");
    }
    if let Some(body) = body {
        out.extend_from_slice(format!("Content-Length: {}\r\n", body.len()).as_bytes());
    }
    out.extend_from_slice(b"Connection: close\r\n\r\n");
    if let Some(body) = body {
        out.extend_from_slice(body);
    }
    out
}

fn has_header(raw: &[u8], name: &str, value: &str) -> bool {
    match find_header(raw, name) {
        Some(line) => line.to_lowercase().contains(&value.to_lowercase()),
        None => false,
    }
}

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

async fn read_chunked(
    partial: &[u8],
    upstream: &mut TcpStream,
) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let mut raw = Vec::from(partial);
    let mut frame = [0u8; BUFFER];
    loop {
        if let Some(end) = chunked_end(&raw)? {
            raw.truncate(end);
            break;
        }
        let n = upstream.read(&mut frame).await?;
        if n == 0 {
            break;
        }
        if raw.len() + n > MAX_RESPONSE {
            return Err("chunked response too long".into());
        }
        raw.extend_from_slice(&frame[..n]);
    }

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

fn chunked_end(raw: &[u8]) -> Result<Option<usize>, Box<dyn std::error::Error>> {
    let mut pos = 0usize;
    loop {
        if pos >= raw.len() {
            return Ok(None);
        }
        let Some(offset) = raw[pos..].windows(2).position(|w| w == b"\r\n") else {
            return Ok(None);
        };
        let line_end = pos + offset;
        let size_text = std::str::from_utf8(&raw[pos..line_end])?;
        let size_text = size_text.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(size_text, 16)?;
        pos = line_end + 2;
        if size == 0 {
            if raw.len() < pos + 2 || &raw[pos..pos + 2] != b"\r\n" {
                return Ok(None);
            }
            return Ok(Some(pos + 2));
        }
        if pos + size + 2 > raw.len() {
            return Ok(None);
        }
        pos += size + 2;
    }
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

    #[test]
    fn chunked_end_waits_for_the_full_final_chunk() {
        assert_eq!(chunked_end(b"3\r\nabc\r\n0\r\n\r\n").unwrap(), Some(13));
        assert_eq!(chunked_end(b"3\r\nab").unwrap(), None);
        assert_eq!(chunked_end(b"3\r\nabc\r\n0\r\n").unwrap(), None);
    }

    #[test]
    fn response_is_rebuilt_with_a_content_length_and_close() {
        let headers = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nServer: x\r\n\r\n";
        let out = rebuild_response(headers, Some(b"hello"));
        let text = String::from_utf8(out).unwrap();
        assert!(text.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(text.contains("Content-Length: 5\r\n"));
        assert!(text.contains("Connection: close\r\n"));
        assert!(!text.to_lowercase().contains("transfer-encoding"));
        assert!(text.ends_with("hello"));
    }

    #[test]
    fn bodyless_response_has_no_content_length() {
        let headers = b"HTTP/1.1 204 No Content\r\nServer: x\r\n\r\n";
        let out = rebuild_response(headers, None);
        let text = String::from_utf8(out).unwrap();
        assert!(!text.to_lowercase().contains("content-length"));
        assert!(text.contains("Connection: close\r\n"));
    }
}
