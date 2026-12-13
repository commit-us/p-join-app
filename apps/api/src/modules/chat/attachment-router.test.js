import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { createChatRouter } from "./router.js";
import { createChatService } from "./service.js";
import { createMemoryRepository } from "./test-support/memory-repository.js";
import { createAttachmentStorage } from "./attachment-storage.js";
import { createCsrfProtection } from "../../auth/csrf.js";
import { corsAndOrigin } from "../../auth/origin.js";
import { errorHandler } from "../../middleware/error-handler.js";
import { httpRequest } from "../applications/test-support/http.js";

const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const applicant = id(1), owner = id(2), outsider = id(3), applicationId = id(4), projectId = id(5);

test("real multipart routes preserve CSRF and participant permissions, private downloads, and cancellation", async () => {
  const prefix = resolve(tmpdir(), "pjoin-chat-upload-");
  const root = await mkdtemp(prefix);
  try {
    const service = createChatService(createMemoryRepository({
      users: [applicant, owner, outsider].map((userId) => ({ id: userId, nickname: "Test", status: "ACTIVE" })),
      projects: [{ id: projectId, ownerId: owner, title: "Synthetic", lifecycleStatus: "active" }],
      conversations: [{ id: applicationId, applicantId: applicant, ownerParticipantId: owner, projectId,
        projectTitle: "Synthetic", applicationStatus: "pending", projectStatus: "active", createdAt: new Date().toISOString() }],
    }));
    const app = express(), csrf = createCsrfProtection({});
    const context = [corsAndOrigin, (req, _res, next) => {
      const userId = req.get("x-test-user");
      if (userId) req.auth = { userId, sessionId: `test-session-${userId}` };
      next();
    }];
    app.get("/csrf", context, (req, res) => res.json({ csrfToken: csrf.getCsrfToken(req, res) }));
    app.use("/api", createChatRouter({ service, context, requireCsrf: csrf.requireCsrf,
      afterMutation: async () => {}, attachmentStorage: createAttachmentStorage({ CHAT_UPLOAD_DIR: root }) }));
    app.use(errorHandler);
    const base = `/api/applications/${applicationId}/attachments`;
    const token = (await httpRequest(app, { path: "/csrf", headers: { "x-test-user": applicant } })).body.csrfToken;
    const headers = { "x-test-user": applicant, origin: "http://localhost:3000", cookie: `pjoin_csrf=${token}`, "x-csrf-token": token };
    const multipart = (name = "example.js", content = "const value = 1;") => ({
      headers: { ...headers, "content-type": "multipart/form-data; boundary=pjoin-boundary" },
      body: Buffer.from(`--pjoin-boundary\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--pjoin-boundary--\r\n`),
    });
    assert.equal((await httpRequest(app, { method: "POST", path: base, headers: { origin: "http://localhost:3000" }, body: {} })).status, 401);
    assert.equal((await httpRequest(app, { method: "POST", path: base, headers: { "x-test-user": applicant }, body: {} })).status, 403);
    const unauthorized = await httpRequest(app, { method: "GET", path: base, headers: { "x-test-user": outsider } });
    assert.equal(unauthorized.status, 403);
    const upload = await httpRequest(app, { method: "POST", path: base, ...multipart() });
    assert.equal(upload.status, 201, upload.text);
    const attachment = upload.body.data;
    assert.equal(attachment.name, "example.js");
    assert.equal(Object.hasOwn(attachment, "storageKey"), false);
    const filePath = `${base}/${attachment.id}`;
    assert.equal((await httpRequest(app, { path: filePath, headers: { "x-test-user": owner } })).status, 404);
    const sent = await httpRequest(app, { method: "POST", path: `/api/applications/${applicationId}/messages`, headers,
      body: { clientMessageId: id(10), body: "", attachmentIds: [attachment.id] } });
    assert.equal(sent.status, 201, sent.text);
    const history = await httpRequest(app, { path: `/api/applications/${applicationId}/messages`, headers: { "x-test-user": owner } });
    assert.equal(history.body.data.items[0].attachments[0].id, attachment.id);
    const download = await httpRequest(app, { path: filePath, headers: { "x-test-user": owner } });
    assert.equal(download.status, 200);
    assert.equal(download.text, "const value = 1;");
    assert.match(download.headers["content-disposition"], /^attachment;/);
    assert.equal(download.headers["x-content-type-options"], "nosniff");
    assert.equal((await httpRequest(app, { path: filePath, headers: { "x-test-user": outsider } })).status, 403);
    assert.equal((await httpRequest(app, { method: "DELETE", path: filePath, headers })).status, 409);
    const pending = await httpRequest(app, { method: "POST", path: base, ...multipart("next.txt", "pending") });
    assert.equal(pending.status, 201, pending.text);
    assert.equal((await httpRequest(app, { method: "DELETE", path: `${base}/${pending.body.data.id}`, headers })).status, 204);
    const rejected = await httpRequest(app, { method: "POST", path: base, ...multipart("bad.svg", "<svg/>") });
    assert.equal(rejected.status, 400);
    assert.equal((await readdir(root)).length, 1, "cancelled and invalid uploads leave no temporary file");
  } finally {
    assert.ok(resolve(root).startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  }
});
