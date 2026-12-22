import { createServer } from "node:http";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { errorEnvelopeSchema, type ErrorCode } from "../../src/contracts";
import { withHttp } from "../../src/server/http";

// Vitest runs the wrapper in Node without Next's React server import condition.
vi.mock("server-only", () => ({}));

function requestId(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const id = response.headers.get("x-request-id");
  expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
  return id;
}

async function expectError(response: Response, status: number, code: ErrorCode) {
  const id = requestId(response, status);
  const payload = errorEnvelopeSchema.parse(await response.json());
  expect(payload.error).toMatchObject({ code, requestId: id });
  return payload.error;
}

it("真实 Next 探针验证 JSON、请求标识和缓存策略", async () => {
  const url = new URL("/api/health", process.env.TEST_BASE_URL);
  const get = await fetch(url);
  const first = requestId(get, 200);
  expect(await get.json()).toEqual({ status: "ok", aiEnabled: true, aiProvider: "fake" });

  const post = (body: string, contentType?: string) => fetch(url, {
    method: "POST", body, headers: contentType ? { "Content-Type": contentType } : {},
  });
  const accepted = await post("{}", "application/json; charset=utf-8");
  expect(requestId(accepted, 200)).not.toBe(first);
  expect(await accepted.json()).toEqual({ status: "ok" });
  await expectError(await post("{}"), 415, "UNSUPPORTED_MEDIA_TYPE");
  await expectError(await post("{", "application/json"), 400, "INVALID_JSON");
  const error = await expectError(await post('{"unexpected":true}', "application/json"), 422, "INVALID_INPUT");
  expect(error.field).toBe("body");
});

it("未知异常通过真实 HTTP 返回掩码", async () => {
  const handler = withHttp("GET /test", () => { throw new Error("SELECT private_answer FROM private_table"); });
  const server = createServer((_, response) => {
    void handler(new Request("http://127.0.0.1/test")).then(async (result) => {
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(await result.text());
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("测试服务没有端口");
    const response = await fetch(`http://127.0.0.1:${address.port}/test`);
    expect(await expectError(response, 500, "INTERNAL_ERROR")).toEqual({
      code: "INTERNAL_ERROR", requestId: response.headers.get("x-request-id"),
      message: "服务暂时无法处理请求，请稍后重试",
    });
  } finally {
    await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done()));
  }
});
