import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { Duplex } from "node:stream";
import test from "node:test";
import { createApp } from "../../app.js";
import { calculateSessionExpiresAt } from "../../auth/session-policy.js";
import { MemoryObjectStorage } from "../../storage/memory.js";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const SESSION_ID = "10000000-0000-4000-8000-000000000002";

function request(app, path, cookie = "") {
  return new Promise((resolve, reject) => {
    const socket = new Duplex({ read() {}, write(_chunk, _encoding, callback) { callback(); } });
    const req = new IncomingMessage(socket);
    req.method = "GET";
    req.url = path;
    req.httpVersion = "1.1";
    req.httpVersionMajor = 1;
    req.httpVersionMinor = 1;
    req.headers = { host: "localhost", ...(cookie ? { cookie } : {}) };
    const res = new ServerResponse(req);
    const chunks = [];
    res.assignSocket(socket);
    const write = res.write.bind(res);
    const end = res.end.bind(res);
    res.write = (chunk, encoding, callback) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return write(chunk, encoding, callback);
    };
    res.end = (chunk, encoding, callback) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return end(chunk, encoding, callback);
    };
    res.once("finish", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      let body;
      try { body = JSON.parse(text); } catch { /* Keep non-JSON responses as text. */ }
      resolve({ status: res.statusCode, body, text });
      socket.destroy();
    });
    res.once("error", reject);
    app.handle(req, res);
    req.complete = true;
    req.push(null);
  });
}

test("support chat returns 503 without its parent repository and room routes stay absent", async () => {
  const now = new Date();
  const user = { id: USER_ID, status: "ACTIVE", authVersion: 0 };
  const prisma = {
    session: {
      findUnique: async () => ({ id: SESSION_ID, userId: USER_ID, user, authVersion: 0,
        lastActivityAt: now, expiresAt: calculateSessionExpiresAt(now) }),
    },
  };
  const app = createApp({ prisma, storage: new MemoryObjectStorage() });

  const unavailable = await request(app, "/api/me/chats", `pjoin_session=${SESSION_ID}`);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body.error.code, "SERVICE_UNAVAILABLE");

  const rooms = await request(app, "/api/chat/rooms");
  assert.equal(rooms.status, 404);
  assert.equal(rooms.body.error.code, "NOT_FOUND");
});
