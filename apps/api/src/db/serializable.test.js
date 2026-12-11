import assert from "node:assert/strict";
import test from "node:test";
import { runSerializable } from "./serializable.js";

const conflict = Object.assign(new Error("Write conflict"), { code: "P2034" });

test("retries in a fresh serializable transaction and surfaces the new domain result", async () => {
  let attempts = 0;
  const forbidden = Object.assign(new Error("Ownership changed"), { code: "FORBIDDEN" });
  const prisma = {
    $transaction(operation, options) {
      assert.equal(options.isolationLevel, "Serializable");
      return operation({ attempt: ++attempts });
    },
  };

  await assert.rejects(runSerializable(prisma, ({ attempt }) => {
    throw attempt === 1 ? conflict : forbidden;
  }), (error) => error === forbidden);
  assert.equal(attempts, 2);
});

test("persistent conflicts return 503 after three attempts", async () => {
  let attempts = 0;
  const prisma = {
    $transaction() {
      attempts += 1;
      throw conflict;
    },
  };

  await assert.rejects(runSerializable(prisma, () => assert.fail()), {
    status: 503,
    code: "SERVICE_UNAVAILABLE",
  });
  assert.equal(attempts, 3);
});
