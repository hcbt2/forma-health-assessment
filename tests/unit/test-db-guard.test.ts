import { expect, it } from "vitest";
import { testDatabaseUrl } from "../../scripts/test-db-guard";

const testUrl = "postgresql://test:password@localhost/forma_test/?schema=public";

it("要求专用测试库并校验地址格式", () => {
  expect(() => testDatabaseUrl({})).toThrow("缺少 TEST_DATABASE_URL");
  for (const url of ["https://localhost/test", "postgresql://localhost/", "postgresql://localhost:0/test"]) {
    expect(() => testDatabaseUrl({ TEST_DATABASE_URL: url })).toThrow("有效的 PostgreSQL");
  }
});

it("忽略凭据及非身份参数，规范化本地主机、端口与尾斜杠", () => {
  const alias = "postgres://other@127.0.0.1:5432/forma_test?connection_limit=1";
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    expect(() => testDatabaseUrl({ TEST_DATABASE_URL: testUrl, [key]: alias })).toThrow("同一数据库");
  }
  expect(testDatabaseUrl({
    TEST_DATABASE_URL: testUrl, DATABASE_URL: "postgresql://localhost/forma_dev",
    DIRECT_URL: "postgresql://localhost/forma_test?schema=dev",
  })).toBe(testUrl);
});
