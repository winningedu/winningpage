import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { outboundFetch } from "#api/_lib/outbound.js";

const proxyAgentOptions = vi.hoisted(() => vi.fn());

vi.mock("undici", async (importOriginal) => {
  const actual = await importOriginal<typeof import("undici")>();
  class RecordingProxyAgent extends actual.ProxyAgent {
    constructor(
      options: ConstructorParameters<typeof actual.ProxyAgent>[0],
    ) {
      proxyAgentOptions(options);
      super(options);
    }
  }
  return { ...actual, ProxyAgent: RecordingProxyAgent };
});

// 로컬 서버를 직접 띄워 실제 소켓으로 검증한다. direct 는 프록시를 거치지 않는
// 호출(토스, Vercel API)용 옵션이다.
let server: Server;
let url: string;

beforeEach(async () => {
  server = createServer((req, res) => {
    if (req.url === "/slow") return; // 응답하지 않는다.
    res.end("ok");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("outboundFetch direct", () => {
  test("배포 환경에서 프록시가 없어도 direct 면 던지지 않고 호출한다", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("FIXIE_URL", "");
    vi.stubEnv("OUTBOUND_PROXY_URL", "");

    const res = await outboundFetch(url, { direct: true });

    expect(await res.text()).toBe("ok");
  });

  test("프록시가 설정돼 있어도 direct 면 프록시를 거치지 않는다", async () => {
    // 닫힌 포트를 가리키는 프록시: 경유하면 연결 실패로 던진다.
    vi.stubEnv("FIXIE_URL", "http://127.0.0.1:1");

    const res = await outboundFetch(url, { direct: true });

    expect(await res.text()).toBe("ok");
  });

  test("direct 여도 timeoutMs 가 지나면 TimeoutError 로 끊는다", async () => {
    await expect(
      outboundFetch(`${url}/slow`, { direct: true, timeoutMs: 50 }),
    ).rejects.toMatchObject({ name: "TimeoutError" });
  });

  test("direct 가 아니면 배포 환경에서 프록시 없을 때 여전히 던진다", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("FIXIE_URL", "");
    vi.stubEnv("OUTBOUND_PROXY_URL", "");

    await expect(outboundFetch(url)).rejects.toThrow("FIXIE_URL");
  });
});

describe("outboundFetch 프록시", () => {
  test("알리고와 NICE 로 나가는 프록시는 HTTP/2 를 쓰지 않는다", async () => {
    const proxyUrl = "http://127.0.0.1:1";
    vi.stubEnv("OUTBOUND_PROXY_URL", proxyUrl);

    // 닫힌 포트라 호출은 실패한다. 프록시를 어떤 옵션으로 만들었는지만 본다.
    await expect(outboundFetch(url)).rejects.toThrow();

    expect(proxyAgentOptions).toHaveBeenCalledWith({
      uri: proxyUrl,
      allowH2: false,
    });
  });
});
