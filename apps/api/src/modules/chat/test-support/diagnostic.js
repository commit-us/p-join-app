// Restrict diagnostics to SQLSTATE and known PostgreSQL messages. Never print
// Prisma's full message/meta, params, DETAIL, failing rows or arbitrary values.
const safeMessages = [
  "could not serialize access due to concurrent update",
  "could not serialize access due to read/write dependencies among transactions",
  "deadlock detected",
  "current transaction is aborted, commands ignored until end of transaction block",
];
export function safeDatabaseDiagnostic(error) {
  const result = { code: typeof error?.code === "string" ? error.code : "UNKNOWN", sqlStates: [], messages: [] };
  const seen = new Set();
  function visit(value, depth = 0) {
    if (!value || typeof value !== "object" || seen.has(value) || depth > 6) return;
    seen.add(value);
    for (const key of ["code", "originalCode", "sqlState"]) {
      const code = value[key];
      if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) && !code.startsWith("P")) result.sqlStates.push(code);
    }
    for (const key of ["message", "originalMessage"]) {
      if (typeof value[key] === "string") for (const message of safeMessages) {
        if (value[key].includes(message)) result.messages.push(message);
      }
    }
    for (const key of ["meta", "cause", "driverAdapterError"]) visit(value[key], depth + 1);
  }
  visit(error);
  const assertion = error?.code === "ERR_ASSERTION" ? {
    operator: /^[A-Za-z]+$/.test(error.operator ?? "") ? error.operator : "unknown",
    actual: ["number", "boolean"].includes(typeof error.actual) ? error.actual : "omitted",
    expected: ["number", "boolean"].includes(typeof error.expected) ? error.expected : "omitted",
  } : undefined;
  return { ...result, sqlStates: [...new Set(result.sqlStates)], messages: [...new Set(result.messages)],
    ...(assertion ? { assertion } : {}) };
}
