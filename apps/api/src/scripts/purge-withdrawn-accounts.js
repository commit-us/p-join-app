import { fileURLToPath } from "node:url";
import { purgeWithdrawnAccounts } from "../auth/withdrawal.js";
import { prisma } from "../db/client.js";
import { localAvatarConfiguration, LocalAvatarStorage } from "../storage/local.js";

const apiDirectory = fileURLToPath(new URL("../../", import.meta.url));
const port = Number(process.env.API_PORT ?? 4000);
const storage = new LocalAvatarStorage(localAvatarConfiguration(process.env, apiDirectory, port));

try {
  await purgeWithdrawnAccounts(prisma, storage);
} finally {
  await prisma.$disconnect();
}
