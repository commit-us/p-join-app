import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

function isUniqueConstraint(error) {
  return error?.code === "P2002" || error?.code === "23505";
}

function isCheckConstraint(error) {
  return error?.code === "P2039"
    && error?.meta?.driverAdapterError?.cause?.originalCode === "23514";
}

test("Google account identifiers remain unique until withdrawal cleanup releases them", {
  skip: !process.env.PJOIN_TEST_DATABASE_URL && "Set PJOIN_TEST_DATABASE_URL to a migrated test database",
}, async (context) => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.PJOIN_TEST_DATABASE_URL }),
  });
  const tag = randomBytes(6).toString("hex");
  const users = [];

  context.after(async () => {
    try {
      await prisma.userExternalAccount.deleteMany({
        where: { userId: { in: users.map(({ id }) => id) } },
      });
      await prisma.user.deleteMany({ where: { id: { in: users.map(({ id }) => id) } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  users.push(await prisma.user.create({ data: { nickname: `ExternalOne${tag}` } }));
  users.push(await prisma.user.create({ data: { nickname: `ExternalTwo${tag}` } }));

  const providerUserId = `google-subject-${tag}`;
  const original = await prisma.userExternalAccount.create({
    data: { userId: users[0].id, provider: "GOOGLE", providerUserId },
  });
  assert.equal(original.status, "CONNECTED");
  assert.ok(original.connectedAt instanceof Date);

  await assert.rejects(
    prisma.userExternalAccount.create({
      data: {
        userId: users[1].id,
        provider: "GOOGLE",
        providerUserId: `disconnected-without-timestamp-${tag}`,
        status: "DISCONNECTED",
      },
    }),
    isCheckConstraint,
  );

  await assert.rejects(
    prisma.userExternalAccount.create({
      data: { userId: users[1].id, provider: "GOOGLE", providerUserId },
    }),
    isUniqueConstraint,
  );
  await assert.rejects(
    prisma.userExternalAccount.create({
      data: {
        userId: users[0].id,
        provider: "GOOGLE",
        providerUserId: `another-google-subject-${tag}`,
      },
    }),
    isUniqueConstraint,
  );

  await prisma.user.update({
    where: { id: users[0].id },
    data: { status: "WITHDRAWN", withdrawnAt: new Date() },
  });
  await assert.rejects(
    prisma.userExternalAccount.create({
      data: { userId: users[1].id, provider: "GOOGLE", providerUserId },
    }),
    isUniqueConstraint,
  );

  await prisma.userExternalAccount.delete({ where: { id: original.id } });
  const reused = await prisma.userExternalAccount.create({
    data: { userId: users[1].id, provider: "GOOGLE", providerUserId },
  });
  assert.equal(reused.userId, users[1].id);
});
