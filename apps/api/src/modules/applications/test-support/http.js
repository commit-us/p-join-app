import { IncomingMessage, ServerResponse } from "node:http";
import { Duplex } from "node:stream";

// Real Express/HTTP objects over an in-process stream: no listening socket or DB.
export function httpRequest(app, { method = "GET", path, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new Duplex({ read() {}, write(_chunk, _encoding, done) { done(); } });
    const req = new IncomingMessage(socket);
    const bytes = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    req.method = method; req.url = path; req.httpVersion = "1.1"; req.httpVersionMajor = 1; req.httpVersionMinor = 1;
    req.headers = { host: "localhost", ...Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])),
      ...(bytes ? { "content-length": String(bytes.length) } : {}) };
    if (bytes && !req.headers["content-type"]) req.headers["content-type"] = "application/json";
    const res = new ServerResponse(req), chunks = [];
    res.assignSocket(socket);
    const write = res.write.bind(res), end = res.end.bind(res);
    res.write = (chunk, encoding, callback) => { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === "string" ? encoding : undefined)); return write(chunk, encoding, callback); };
    res.end = (chunk, encoding, callback) => { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === "string" ? encoding : undefined)); return end(chunk, encoding, callback); };
    const timer = setTimeout(() => { socket.destroy(); reject(new Error(`HTTP handler timeout: ${method} ${path}`)); }, 5000);
    res.once("finish", () => {
      clearTimeout(timer);
      const raw = Buffer.concat(chunks), text = raw.toString("utf8");
      let json; try { json = JSON.parse(text); } catch { /* Binary or empty response. */ }
      resolve({ status: res.statusCode, headers: res.getHeaders(), raw, text, body: json });
      socket.destroy();
    });
    res.once("error", (error) => { clearTimeout(timer); reject(error); });
    app.handle(req, res);
    if (bytes) req.push(bytes);
    // The real HTTP parser marks a fully received request complete before EOF.
    // Without this, IncomingMessage auto-destroys the fake socket after parsing.
    req.complete = true;
    req.push(null);
  });
}
