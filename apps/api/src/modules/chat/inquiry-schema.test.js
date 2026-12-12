import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("Prisma-generated inquiry index and composite FK names match the existing migration", () => {
  // from-empty -> schema renders DDL only; no database or shadow DB is used.
  const apiRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const cli = fileURLToPath(new URL("../../../../../node_modules/prisma/build/index.js", import.meta.url));
  const generated = execFileSync(process.execPath, [cli, "migrate", "diff", "--from-empty", "--to-schema", "prisma", "--script"], {
    cwd: apiRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000,
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL || "postgresql://schema-only@127.0.0.1/schema-only" },
  });
  const migration = readFileSync(new URL("../../../prisma/migrations/20261211150000_add_project_inquiry_chats/migration.sql", import.meta.url), "utf8");
  const physicalName = (name) => Buffer.from(name).subarray(0, 63).toString("utf8");
  const signature = (table, columns) => `${table}:${columns.replace(/\s/g, "")}`;
  const expected = new Map();
  for (const match of generated.matchAll(/CREATE (UNIQUE )?INDEX "([^"]+)" ON "(project_inquiry_[^"]+)"\(([^)]+)\);/g)) {
    expected.set(signature(match[3], match[4]), { name: match[2], unique: Boolean(match[1]) });
  }
  const actual = new Map();
  for (const match of migration.matchAll(/CREATE INDEX "([^"]+)"\s+ON "(project_inquiry_[^"]+)"\s*\(([^)]+)\);/g)) {
    actual.set(signature(match[2], match[3]), { name: physicalName(match[1]), unique: false });
  }
  for (const table of migration.matchAll(/CREATE TABLE "(project_inquiry_[^"]+)" \(([\s\S]*?)\n\);/g)) {
    for (const unique of table[2].matchAll(/CONSTRAINT "([^"]+)"\s+UNIQUE \(([^)]+)\)/g)) {
      actual.set(signature(table[1], unique[2]), { name: physicalName(unique[1]), unique: true });
    }
  }
  assert.equal(expected.size, 7, "all four ordinary and three unique inquiry indexes are checked");
  assert.deepEqual(actual, expected);
  const existingFK = migration.match(/CONSTRAINT "([^"]+)"\s+FOREIGN KEY \("inquiry_chat_id", "last_read_message_id"\)/)?.[1];
  const generatedFK = generated.match(/ALTER TABLE "project_inquiry_chat_reads" ADD CONSTRAINT "([^"]+)" FOREIGN KEY \("inquiry_chat_id", "last_read_message_id"\)/)?.[1];
  assert.ok(existingFK && generatedFK);
  assert.equal(physicalName(existingFK), generatedFK);
});
