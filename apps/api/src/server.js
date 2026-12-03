import { createApp } from "./app.js";
import { prisma } from "./db/client.js";
import { createS3ObjectStorageFromEnv } from "./storage/s3.js";

const app = createApp({ prisma, storage: createS3ObjectStorageFromEnv() });

const port = Number(process.env.API_PORT ?? 4000);

app.listen(port, () => {
  console.log(`P Join API listening on http://localhost:${port}`);
});
