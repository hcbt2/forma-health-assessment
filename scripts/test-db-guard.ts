type DatabaseEnvironment = Record<string, string | undefined> & {
  TEST_DATABASE_URL?: string;
  DATABASE_URL?: string;
  DIRECT_URL?: string;
};

function identity(value: string, name: keyof DatabaseEnvironment) {
  try {
    const url = new URL(value);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || url.hash) {
      throw new Error();
    }
    const database = decodeURIComponent(url.pathname.replace(/\/+$/, "").slice(1));
    const schema = url.searchParams.get("schema") ?? "public";
    if (!database || database.includes("/") || !schema || url.searchParams.getAll("schema").length > 1) {
      throw new Error();
    }
    if (name === "TEST_DATABASE_URL" && ["host", "port", "dbname", "options"].some((key) => url.searchParams.has(key))) {
      throw new Error();
    }
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const host = ["localhost", "[::1]"].includes(hostname) ? "127.0.0.1" : hostname;
    const port = Number(url.port || 5432);
    if (port < 1) throw new Error();
    return JSON.stringify([host, port, database, schema]);
  } catch {
    throw new Error(`${name} 必须是有效的 PostgreSQL 数据库连接地址`);
  }
}

export function testDatabaseUrl(env: DatabaseEnvironment): string {
  const value = env.TEST_DATABASE_URL?.trim();
  if (!value) throw new Error("缺少 TEST_DATABASE_URL，请配置专用测试数据库");
  const testIdentity = identity(value, "TEST_DATABASE_URL");
  for (const key of ["DATABASE_URL", "DIRECT_URL"] as const) {
    const other = env[key]?.trim();
    if (other && identity(other, key) === testIdentity) {
      throw new Error(`TEST_DATABASE_URL 与 ${key} 指向同一数据库和 schema，请配置隔离的测试库`);
    }
  }
  return value;
}
