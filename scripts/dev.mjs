import { spawn, spawnSync } from "node:child_process";
import console from "node:console";
import { createRequire } from "node:module";
import process from "node:process";
import { URL } from "node:url";

const root = new URL("../", import.meta.url);
const require = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { Client } = require("pg");
const windows = process.platform === "win32";
const workers = [];
let stopping = false;

async function checkDatabase(connectionString) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 2500 });
  try {
    await client.connect();
  } finally {
    await client.end();
  }
}

async function startDatabase() {
  const connectionString = process.env.DATABASE_URL;
  const url = connectionString && URL.parse(connectionString);
  if (!url || !["postgresql:", "postgres:"].includes(url.protocol)) {
    throw new Error("루트 .env에 PostgreSQL DATABASE_URL을 설정해 주세요.");
  }

  try {
    await checkDatabase(connectionString);
    return;
  } catch (error) {
    const composeDatabase = ["localhost", "127.0.0.1"].includes(url.hostname) &&
      (url.port || "5432") === "5432" && url.pathname === "/pjoin" &&
      !url.searchParams.has("host") && !url.searchParams.has("hostaddr") && !url.searchParams.has("port");
    if (!composeDatabase || error.code !== "ECONNREFUSED") {
      throw new Error("PostgreSQL에 연결할 수 없습니다. 서버와 .env의 DATABASE_URL을 확인해 주세요.");
    }
  }

  console.log("Docker Compose로 로컬 PostgreSQL을 시작합니다.");
  const compose = spawnSync("docker", ["compose", "up", "-d", "--wait", "postgres"], { cwd: root, stdio: "inherit" });
  if (compose.status !== 0) {
    throw new Error("PostgreSQL을 시작하지 못했습니다. Docker Desktop과 Compose를 확인해 주세요.");
  }
  try {
    await checkDatabase(connectionString);
  } catch {
    throw new Error("PostgreSQL이 시작됐지만 연결할 수 없습니다. .env의 DATABASE_URL을 확인해 주세요.");
  }
}

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;

  for (const worker of workers) {
    if (!worker.pid) continue;
    if (windows) {
      spawnSync("taskkill", ["/pid", String(worker.pid), "/t", "/f"], { stdio: "ignore" });
      continue;
    }
    try {
      // npm launches its workspace script in child processes of its own.
      process.kill(-worker.pid, "SIGTERM");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
}

function startWorkspace(label, args, env) {
  const worker = spawn(process.execPath, [process.env.npm_execpath, "run", ...args], {
    cwd: root, env, stdio: ["ignore", "inherit", "inherit"], detached: !windows,
  });
  workers.push(worker);
  worker.once("error", (error) => {
    console.error(`${label} 실행 실패 (${error.code ?? error.name})`);
    stop(1);
  });
  worker.once("exit", (code, signal) => {
    if (stopping) return;
    console.error(`${label}이 종료되었습니다 (${signal ?? code}).`);
    stop(code || 1);
  });
}

try {
  await startDatabase();

  const webPort = process.env.PORT || "3000";
  const apiPort = process.env.API_PORT || "4000";
  const webOrigin = `http://localhost:${webPort}`;
  const apiOrigin = `http://localhost:${apiPort}`;
  const env = {
    ...process.env, PORT: webPort, API_PORT: apiPort,
    API_INTERNAL_URL: process.env.API_INTERNAL_URL || apiOrigin,
    FRONTEND_ORIGINS: process.env.FRONTEND_ORIGINS || webOrigin,
  };

  process.on("SIGINT", () => stop(130));
  process.on("SIGTERM", () => stop(143));
  startWorkspace("API", ["dev:api"], env);
  startWorkspace("웹", ["dev:web"], env);
} catch (error) {
  console.error(error.message);
  stop(1);
}
