import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();

vi.mock("@/lib/data/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: mockGetUser,
    },
  }),
}));

describe("POST /api/code/run", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "u-1" } } });
    process.env.CODE_RUNNER_API_URL = "https://runner.example.com/execute";
    process.env.CODE_RUNNER_API_KEY = "test-secret-key";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  });

  it("returns 503 with clear message when runner env vars are missing", async () => {
    delete process.env.CODE_RUNNER_API_URL;
    delete process.env.CODE_RUNNER_API_KEY;
    const { POST } = await import("@/app/api/code/run/route");

    const res = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "py", code: "print(1)" }),
      }),
    );

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error:
        "Code runner is not configured. Add CODE_RUNNER_API_URL and CODE_RUNNER_API_KEY to .env.local.",
    });
  });

  it("validates empty code, oversized code, and unsupported language", async () => {
    const { POST } = await import("@/app/api/code/run/route");

    const emptyRes = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "py", code: "   " }),
      }),
    );
    expect(emptyRes.status).toBe(400);

    const bigRes = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "py", code: "a".repeat(101 * 1024) }),
      }),
    );
    expect(bigRes.status).toBe(413);

    const badLangRes = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "brainfuck", code: "+++" }),
      }),
    );
    expect(badLangRes.status).toBe(400);
  });

  it("maps aliases and normalizes generic runner output", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          stdout: "42\n",
          stderr: "",
          exitCode: 0,
          executionTimeMs: 38,
          status: "success",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const { POST } = await import("@/app/api/code/run/route");
    const res = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: "cc",
          code: "#include <iostream>\nint main(){std::cout<<42;}",
          stdin: "",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const sentBody = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body));
    expect(sentBody.language).toBe("cpp");
    expect(sentBody.filename).toBe("main.cpp");

    expect(await res.json()).toEqual({
      stdout: "42\n",
      stderr: "",
      exitCode: 0,
      executionTimeMs: 38,
      status: "success",
    });
  });

  it("normalizes compile_error and timeout cleanly", async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          compile: { code: 1, output: "error: expected ';'" },
          run: { stdout: "", stderr: "", code: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    const { POST } = await import("@/app/api/code/run/route");
    const compileRes = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "c", code: "int main() { return 0 }" }),
      }),
    );
    const compileJson = await compileRes.json();
    expect(compileJson.status).toBe("compile_error");
    expect(compileJson.compileOutput).toContain("expected ';'");

    const abortErr = new Error("aborted");
    abortErr.name = "AbortError";
    globalThis.fetch = vi.fn().mockRejectedValueOnce(abortErr) as unknown as typeof fetch;

    const timeoutRes = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "py", code: "while True: pass" }),
      }),
    );
    const timeoutJson = await timeoutRes.json();
    expect(timeoutJson.status).toBe("timeout");
    expect(timeoutJson.exitCode).toBeNull();
  });

  it("includes exact URL and upstream body snippet on 404 without leaking API key", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Route not found" }), { status: 404 }),
    ) as unknown as typeof fetch;

    const { POST } = await import("@/app/api/code/run/route");
    const res = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "py", code: "print(1)" }),
      }),
    );

    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.error).toContain("404");
    expect(json.error).toContain("https://runner.example.com/execute");
    expect(json.error).toContain("Route not found");
    expect(json.error).not.toContain("test-secret-key");
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("test-secret-key");
    errSpy.mockRestore();
  });

  it("injects headless matplotlib Agg shim for Python plots", async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ stdout: "__AURA_PLOT__:AAAA", stderr: "", exitCode: 0, status: "success" }), {
        status: 200,
      }),
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const { POST } = await import("@/app/api/code/run/route");
    await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: "py",
          code: "import matplotlib.pyplot as plt\nplt.plot([1,2],[3,4])\nplt.show()",
        }),
      }),
    );

    const sentBody = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body));
    expect(sentBody.code).toContain('MPLBACKEND');
    expect(sentBody.code).toContain("__AURA_PLOT__:");
  });

  it("sends native OnlineCompiler.io compiler payload and normalizes output/error fields", async () => {
    process.env.CODE_RUNNER_API_URL = "https://api.onlinecompiler.io/api/run-code-sync/";
    process.env.CODE_RUNNER_API_KEY = "oc-secret-key";

    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          output: "Hello world\n",
          error: "",
          exit_code: 0,
          time: "0.042",
          status: "success",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const { POST } = await import("@/app/api/code/run/route");
    const res = await POST(
      new Request("http://localhost/api/code/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: "py",
          code: 'print("Hello world")',
          stdin: "line1\n",
        }),
      }),
    );

    expect(res.status).toBe(200);
    const callHeaders = mockFetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(callHeaders.Authorization).toBe("oc-secret-key");
    const sentBody = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body));
    expect(sentBody).toEqual({
      compiler: "python-3.14",
      code: 'print("Hello world")',
      input: "line1\n",
    });

    expect(await res.json()).toEqual({
      stdout: "Hello world\n",
      stderr: "",
      exitCode: 0,
      executionTimeMs: 42,
      status: "success",
    });
  });
});
