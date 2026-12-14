import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { httpRequest } from "./test-support/http.js";
import { createApplicationsRouter } from "./router.js";
import { createCsrfProtection } from "../../auth/csrf.js";
import { corsAndOrigin } from "../../auth/origin.js";
import { errorHandler } from "../../middleware/error-handler.js";

// Exercise real Express HTTP objects without a listening socket (EACCES here).
function request(app) {
  const make = (method, path) => {
    const headers = {};
    let body;
    const chain = {
      set(key, value) { headers[key] = Array.isArray(value) ? value.join("; ") : value; return chain; },
      send(value) { body = value; return chain; },
      then(resolve, reject) { return httpRequest(app, { method, path, headers, body }).then(resolve, reject); },
    };
    return chain;
  };
  return { get: (path) => make("GET", path), post: (path) => make("POST", path) };
}

test("route requires authentication, Origin and CSRF, then uses session identity and data envelope", async () => {
  const actor = "10000000-0000-4000-8000-000000000001";
  const project = "10000000-0000-4000-8000-000000000002";
  const path = `/api/projects/${project}/applications`;
  let inserted, notification;
  const tx = { project: { findUnique: async () => ({ id: project, ownerId: project, title: "테스트 프로젝트", lifecycleStatus: "active",
    recruitmentEndDate: null }) },
    user: { findUnique: async () => ({ nickname: "민지" }) },
    notification: { createMany: async ({ data }) => { notification = data; } },
    application: { create: async ({ data }) => { inserted = data; return { id: project, ...data, status: "pending" }; } } };
  const db = { $transaction: async (fn) => fn(tx), session: { updateMany: async () => ({ count: 1 }) } };
  const app = express();
  const csrf = createCsrfProtection();
  const context = [corsAndOrigin, (req, _res, next) => {
    if (req.get("x-test-session")) req.auth = { userId: actor, sessionId: actor };
    next();
  }];
  app.get("/csrf", context, (req, res) => res.json({ token: csrf.getCsrfToken(req, res) }));
  app.use("/api", createApplicationsRouter(db, csrf.requireCsrf, context, {
    readRecruitmentState: async () => ({ manuallyClosed: false, capacityReached: false }),
    consent: { text: "test-only submission consent", version: "test-only" },
  }));
  app.use(errorHandler);
  assert.equal((await request(app).post(path).set("Origin", "http://localhost:3000").send({})).status, 401);
  assert.equal((await request(app).post(path).set("x-test-session", "yes").send({})).status, 403);
  assert.equal((await request(app).post(path).set("x-test-session", "yes").set("Origin", "http://localhost:3000").send({})).status, 403);
  const token = await request(app).get("/csrf").set("x-test-session", "yes");
  const result = await request(app).post(path).set("x-test-session", "yes")
    .set("Origin", "http://localhost:3000").set("Cookie", token.headers["set-cookie"])
    .set("X-CSRF-Token", token.body.token).send({ comment: "지원", privacyConsent: true });
  assert.equal(result.status, 201);
  assert.equal(result.body.data.applicantId, actor);
  assert.equal(inserted.applicantId, actor);
  assert.equal(notification.type, "APPLICATION_RECEIVED");
  assert.equal(notification.recipientId, project);
  assert.equal(notification.targetUrl, `/admin/applicants/${project}`);
});
