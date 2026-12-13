import assert from "node:assert/strict";
import test from "node:test";
import { createApplication } from "./service.js";
import { applicationConsentConfiguration } from "./config.js";

const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const actor = id(1), projectId = id(2), owner = id(3), nextOwner = id(4);
const input = { comment: "지원합니다", privacyConsent: true };
// Explicit test policy, not a production consent/version/date decision.
const policy = { consent: { text: "test-only submission consent", version: "test-only" }, readRecruitmentState: async () => ({ manuallyClosed: false, capacityReached: false }) };
function fixture() {
  const state = { project: { id: projectId, ownerId: owner, lifecycleStatus: "active", recruitmentStartDate: new Date("2020-01-01Z"), recruitmentEndDate: new Date("2099-12-31Z") }, attempts: 0, writes: [] };
  const tx = { project: { findUnique: async () => ({ ...state.project }) },
    application: { create: async ({ data }) => { state.writes.push(data); return { id: id(5), status: "pending", ...data }; } } };
  const db = { $transaction: async (fn, options) => {
    assert.equal(options.isolationLevel, "Serializable"); state.attempts++; return fn(tx);
  } };
  return { state, db, tx };
}
test("submission consent requires true; client timestamp, text and version cannot be submitted", async () => {
  const { db, state } = fixture();
  for (const value of [false, undefined, "true", 1, null]) {
    await assert.rejects(createApplication(db, actor, projectId, { ...input, privacyConsent: value }, policy), { code: "INVALID_INPUT" });
  }
  for (const field of ["privacyConsentAt", "privacyConsentVersion", "privacyConsentText"]) {
    await assert.rejects(createApplication(db, actor, projectId, { ...input, [field]: "spoofed" }, policy), { code: "INVALID_INPUT" });
  }
  const serverTime = new Date("2026-12-10T10:11:12.123Z");
  const result = await createApplication(db, actor, projectId, input, policy, { now: () => serverTime });
  assert.equal(result.privacyConsentAt, serverTime);
  assert.equal(result.privacyConsentVersion, policy.consent.version);
  assert.equal(state.writes.length, 1);
});
test("server consent settings have no defaults and missing text/version rejects creation", async () => {
  assert.equal(applicationConsentConfiguration({}), undefined);
  assert.equal(applicationConsentConfiguration({ APPLICATION_PRIVACY_CONSENT_VERSION: "test" }), undefined);
  assert.deepEqual(applicationConsentConfiguration({ APPLICATION_PRIVACY_CONSENT_TEXT: " text ", APPLICATION_PRIVACY_CONSENT_VERSION: " test " }), { text: "text", version: "test" });
  const { db, state } = fixture();
  for (const consent of [{ text: "", version: "test" }, { text: "test" }]) {
    await assert.rejects(createApplication(db, actor, projectId, input, { ...policy, consent }), { code: "SERVICE_UNAVAILABLE" });
  }
  assert.equal(state.writes.length, 0);
});
test("DATE deadline includes the whole Korean end date and closes at next midnight", async () => {
  for (const [time, closed] of [["2026-12-10T14:59:59.999Z", false], ["2026-12-10T15:00:00.000Z", true]]) {
    const { db, state } = fixture();
    state.project.recruitmentEndDate = new Date("2026-12-10T00:00:00Z");
    const result = createApplication(db, actor, projectId, input, policy, { now: () => new Date(time) });
    if (closed) await assert.rejects(result, { code: "APPLICATION_CLOSED" });
    else assert.equal((await result).ownerParticipantId, owner);
    assert.equal(state.writes.length, closed ? 0 : 1);
  }
});
test("manual closure or confirmed capacity blocks writes; incomplete contracts fail closed", async () => {
  for (const recruitment of [{ manuallyClosed: true, capacityReached: false },
    { manuallyClosed: false, capacityReached: true }, { manuallyClosed: true, capacityReached: true }, {}]) {
    const { db, tx, state } = fixture();
    await assert.rejects(createApplication(db, actor, projectId, input, { ...policy,
      readRecruitmentState: async (transaction, project) => {
        assert.equal(transaction, tx);
        assert.equal(project.id, projectId);
        return recruitment;
      } }), { code: Object.keys(recruitment).length ? "APPLICATION_CLOSED" : "SERVICE_UNAVAILABLE" });
    assert.equal(state.writes.length, 0);
  }
});
test("uses authenticated identity and owner snapshot, rejects caller identity/status", async () => {
  const { db, state } = fixture();
  const result = await createApplication(db, actor, projectId, input, policy);
  state.project.ownerId = nextOwner;
  assert.equal(result.ownerParticipantId, owner);
  assert.equal(result.applicantId, actor);
  assert.equal(result.status, "pending");
  assert.equal(Object.hasOwn(state.writes[0], "status"), false);
  for (const field of ["applicantId", "ownerParticipantId", "status"]) {
    await assert.rejects(createApplication(db, actor, projectId, { ...input, [field]: actor }, policy), { code: "INVALID_INPUT" });
  }
});
test("missing policy and missing Prisma delegate fail closed", async () => {
  const { db, tx, state } = fixture();
  await assert.rejects(createApplication(db, actor, projectId, input), { code: "SERVICE_UNAVAILABLE" });
  assert.equal(state.attempts, 0);
  delete tx.application;
  await assert.rejects(createApplication(db, actor, projectId, input, policy), /Application Prisma delegate/);
});
test("closed, inactive and missing projects cannot create applications", async () => {
  const { db, state, tx } = fixture();
  await assert.rejects(createApplication(db, actor, projectId, input, { ...policy,
    readRecruitmentState: async () => ({ manuallyClosed: true, capacityReached: false }) }), { code: "APPLICATION_CLOSED" });
  state.project.lifecycleStatus = "completed";
  await assert.rejects(createApplication(db, actor, projectId, input, policy), { code: "APPLICATION_CLOSED" });
  tx.project.findUnique = async () => null;
  await assert.rejects(createApplication(db, actor, projectId, input, policy), { code: "PROJECT_NOT_FOUND" });
  assert.equal(state.writes.length, 0);
});
test("only application composite unique violations become duplicate errors", async () => {
  const { db, tx } = fixture();
  tx.application.create = async () => { throw { code: "P2002", meta: { target: ["project_id", "applicant_id"] } }; };
  await assert.rejects(createApplication(db, actor, projectId, input, policy), { code: "DUPLICATE_APPLICATION", status: 409 });
  tx.application.create = async () => { throw { code: "P2002", meta: { target: ["id"] } }; };
  await assert.rejects(createApplication(db, actor, projectId, input, policy), { code: "P2002" });
});
test("existing P2034 retry rereads owner; exhausted retries return existing 503", async () => {
  const { db, state, tx } = fixture();
  tx.application.create = async ({ data }) => {
    if (state.attempts === 1) { state.project.ownerId = nextOwner; throw { code: "P2034" }; }
    return data;
  };
  assert.equal((await createApplication(db, actor, projectId, input, policy)).ownerParticipantId, nextOwner);
  assert.equal(state.attempts, 2);
  tx.application.create = async () => { throw { code: "P2034" }; };
  state.attempts = 0;
  await assert.rejects(createApplication(db, actor, projectId, input, policy), { code: "SERVICE_UNAVAILABLE" });
  assert.equal(state.attempts, 3);
});
test("missing recruitment period rejects; a missing start-date schema is explicit", async () => {
  const { db, state } = fixture();
  state.project.recruitmentStartDate = null;
  await assert.rejects(createApplication(db, actor, projectId, input, policy), { code: "APPLICATION_CLOSED" });
  delete state.project.recruitmentStartDate;
  await assert.rejects(createApplication(db, actor, projectId, input, policy), { code: "SERVICE_UNAVAILABLE" });
  state.project.recruitmentStartDate = new Date("2099-01-01Z");
  await assert.rejects(createApplication(db, actor, projectId, input, policy), { code: "APPLICATION_CLOSED" });
  assert.equal(state.writes.length, 0);
});
