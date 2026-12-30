import { NextResponse } from "next/server";
import { createClient } from "@/lib/data/supabase/server";

export const runtime = "nodejs";

const MAX_CODE_BYTES = 100 * 1024; // 100 KB
const MAX_STDIN_BYTES = 64 * 1024; // 64 KB
const RUN_TIMEOUT_MS = 15_000; // ~15s upstream execution timeout

interface LanguageSpec {
  id: string;
  defaultFilename: string;
}

const LANGUAGE_MAP: Readonly<Record<string, LanguageSpec>> = {
  py: { id: "python", defaultFilename: "main.py" },
  python: { id: "python", defaultFilename: "main.py" },
  python3: { id: "python", defaultFilename: "main.py" },
  c: { id: "c", defaultFilename: "main.c" },
  cpp: { id: "cpp", defaultFilename: "main.cpp" },
  "c++": { id: "cpp", defaultFilename: "main.cpp" },
  cc: { id: "cpp", defaultFilename: "main.cpp" },
  cxx: { id: "cpp", defaultFilename: "main.cpp" },
  java: { id: "java", defaultFilename: "Main.java" },
  js: { id: "javascript", defaultFilename: "main.js" },
  javascript: { id: "javascript", defaultFilename: "main.js" },
  mjs: { id: "javascript", defaultFilename: "main.mjs" },
  ts: { id: "typescript", defaultFilename: "main.ts" },
  typescript: { id: "typescript", defaultFilename: "main.ts" },
  go: { id: "go", defaultFilename: "main.go" },
  golang: { id: "go", defaultFilename: "main.go" },
  rs: { id: "rust", defaultFilename: "main.rs" },
  rust: { id: "rust", defaultFilename: "main.rs" },
  cs: { id: "csharp", defaultFilename: "Program.cs" },
  csharp: { id: "csharp", defaultFilename: "Program.cs" },
  php: { id: "php", defaultFilename: "main.php" },
  rb: { id: "ruby", defaultFilename: "main.rb" },
  ruby: { id: "ruby", defaultFilename: "main.rb" },
  kt: { id: "kotlin", defaultFilename: "Main.kt" },
  kotlin: { id: "kotlin", defaultFilename: "Main.kt" },
  swift: { id: "swift", defaultFilename: "main.swift" },
  sql: { id: "sql", defaultFilename: "query.sql" },
  sh: { id: "bash", defaultFilename: "script.sh" },
  bash: { id: "bash", defaultFilename: "script.sh" },
  shell: { id: "bash", defaultFilename: "script.sh" },
  r: { id: "r", defaultFilename: "main.r" },
  dart: { id: "dart", defaultFilename: "main.dart" },
  scala: { id: "scala", defaultFilename: "Main.scala" },
  lua: { id: "lua", defaultFilename: "main.lua" },
  pl: { id: "perl", defaultFilename: "main.pl" },
  perl: { id: "perl", defaultFilename: "main.pl" },
};

export type CodeRunStatus =
  | "success"
  | "compile_error"
  | "runtime_error"
  | "timeout";

export interface CodeRunResponse {
  stdout: string;
  stderr: string;
  compileOutput?: string;
  exitCode: number | null;
  executionTimeMs?: number;
  status: CodeRunStatus;
}

function resolveLanguageSpec(rawLanguage: string, rawFilename?: string): LanguageSpec | null {
  const key = rawLanguage.trim().toLowerCase().replace(/^\./, "");
  if (key && LANGUAGE_MAP[key]) return LANGUAGE_MAP[key]!;
  if (rawFilename) {
    const ext = rawFilename.trim().toLowerCase().split(".").pop() ?? "";
    if (ext && LANGUAGE_MAP[ext]) return LANGUAGE_MAP[ext]!;
  }
  return null;
}

function sanitizeSafeFilename(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const base = raw
    .trim()
    .replace(/^.*[/\\]/, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);
  return base || fallback;
}

const ONLINECOMPILER_MAP: Readonly<Record<string, string>> = {
  python: "python-3.14",
  c: "gcc-15",
  cpp: "g++-15",
  java: "openjdk-25",
  javascript: "typescript-deno",
  typescript: "typescript-deno",
  go: "go-1.26",
  rust: "rust-1.93",
  csharp: "dotnet-csharp-10",
  php: "php-8.5",
  ruby: "ruby-4.0",
};

function resolveOnlineCompilerId(canonicalId: string, rawLanguage: string): string {
  const raw = rawLanguage.trim().toLowerCase();
  // Allow callers to pass an explicit OnlineCompiler.io versioned ID (e.g., "python-3.14", "g++-15-cpp20").
  if (/^[a-z0-9+]+-[a-z0-9.+-]+$/i.test(raw)) {
    return raw;
  }
  return ONLINECOMPILER_MAP[canonicalId] ?? canonicalId;
}

function normalizeRunnerPayload(raw: Record<string, unknown>, elapsedMs: number): CodeRunResponse {
  // Handle Piston-style response: { compile?: { code, output, stderr }, run?: { code, stdout, stderr, signal } }
  const runObj = raw.run && typeof raw.run === "object" ? (raw.run as Record<string, unknown>) : null;
  const compileObj =
    raw.compile && typeof raw.compile === "object"
      ? (raw.compile as Record<string, unknown>)
      : null;

  // Handle OnlineCompiler.io native response: { output, error, exit_code, time, status, signal }
  const stdout =
    typeof runObj?.stdout === "string"
      ? runObj.stdout
      : typeof raw.stdout === "string"
        ? raw.stdout
        : typeof raw.output === "string"
          ? raw.output
          : "";
  const stderr =
    typeof runObj?.stderr === "string"
      ? runObj.stderr
      : typeof raw.stderr === "string"
        ? raw.stderr
        : typeof raw.error === "string"
          ? raw.error
          : "";

  const compileOutputRaw =
    typeof raw.compileOutput === "string"
      ? raw.compileOutput
      : typeof raw.compile_output === "string"
        ? raw.compile_output
        : typeof compileObj?.output === "string"
          ? compileObj.output
          : typeof compileObj?.stderr === "string"
            ? compileObj.stderr
            : "";

  const exitCodeRaw =
    typeof runObj?.code === "number"
      ? runObj.code
      : typeof raw.exitCode === "number"
        ? raw.exitCode
        : typeof raw.exit_code === "number"
          ? raw.exit_code
          : null;

  const compileCode = typeof compileObj?.code === "number" ? compileObj.code : null;

  const reportedMs =
    typeof raw.executionTimeMs === "number" && Number.isFinite(raw.executionTimeMs)
      ? Math.round(raw.executionTimeMs)
      : typeof raw.time === "number" && Number.isFinite(raw.time)
        ? Math.round(raw.time * 1000)
        : typeof raw.time === "string" && !Number.isNaN(Number(raw.time))
          ? Math.round(Number(raw.time) * 1000)
          : elapsedMs;

  // Derive normalized status
  const rawStatusStr =
    typeof raw.status === "string"
      ? raw.status.toLowerCase()
      : raw.status && typeof raw.status === "object" && typeof (raw.status as { description?: unknown }).description === "string"
        ? String((raw.status as { description: string }).description).toLowerCase()
        : "";

  let status: CodeRunStatus;
  if (
    rawStatusStr === "timeout" ||
    rawStatusStr.includes("time limit") ||
    runObj?.signal === "SIGKILL"
  ) {
    status = "timeout";
  } else if (
    rawStatusStr === "compile_error" ||
    rawStatusStr.includes("compil") ||
    (compileCode !== null && compileCode !== 0)
  ) {
    status = "compile_error";
  } else if (
    rawStatusStr === "runtime_error" ||
    rawStatusStr.includes("runtime") ||
    rawStatusStr.includes("error") ||
    (exitCodeRaw !== null && exitCodeRaw !== 0)
  ) {
    status = "runtime_error";
  } else {
    status = "success";
  }

  return {
    stdout,
    stderr,
    ...(compileOutputRaw ? { compileOutput: compileOutputRaw } : {}),
    exitCode: exitCodeRaw,
    executionTimeMs: reportedMs,
    status,
  };
}

const PLOT_MARKER = "__AURA_PLOT__:";

/**
 * Wraps Python scripts that use matplotlib/plt.show() with a headless Agg backend
 * that encodes rendered figures as base64 PNG lines (__AURA_PLOT__:<base64>).
 */
function injectMatplotlibShim(source: string): string {
  if (!/\b(?:matplotlib|plt\.show)\b/.test(source)) return source;
  const header = [
    "import os as __aura_os, io as __aura_io, base64 as __aura_b64",
    '__aura_os.environ["MPLBACKEND"] = "Agg"',
    "try:",
    "    import matplotlib as __aura_mpl",
    '    __aura_mpl.use("Agg", force=True)',
    "    import matplotlib.pyplot as __aura_plt",
    "    def __aura_emit_plots(*_a, **_kw):",
    "        for __num in list(__aura_plt.get_fignums()):",
    "            __fig = __aura_plt.figure(__num)",
    "            __buf = __aura_io.BytesIO()",
    '            __fig.savefig(__buf, format="png", bbox_inches="tight", dpi=140)',
    "            __buf.seek(0)",
    `            print("${PLOT_MARKER}" + __aura_b64.b64encode(__buf.read()).decode("ascii"))`,
    "            __aura_plt.close(__fig)",
    "    __aura_plt.show = __aura_emit_plots",
    "except Exception:",
    "    pass",
    "",
  ].join("\n");

  const footer = [
    "",
    "try:",
    "    if '__aura_plt' in globals() and __aura_plt.get_fignums():",
    "        __aura_emit_plots()",
    "except Exception:",
    "    pass",
  ].join("\n");

  return `${header}${source}${footer}`;
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please sign in to run code." },
        { status: 401 },
      );
    }

    let body: {
      language?: unknown;
      code?: unknown;
      stdin?: unknown;
      filename?: unknown;
    };

    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const code = typeof body.code === "string" ? body.code : "";
    if (!code.trim()) {
      return NextResponse.json(
        { error: "Code must not be empty." },
        { status: 400 },
      );
    }

    const encoder = new TextEncoder();
    if (encoder.encode(code).length > MAX_CODE_BYTES) {
      return NextResponse.json(
        { error: "Code exceeds the 100 KB size limit." },
        { status: 413 },
      );
    }

    const stdin = typeof body.stdin === "string" ? body.stdin : "";
    if (encoder.encode(stdin).length > MAX_STDIN_BYTES) {
      return NextResponse.json(
        { error: "Input (stdin) exceeds the 64 KB size limit." },
        { status: 413 },
      );
    }

    const rawLanguage = typeof body.language === "string" ? body.language : "";
    const rawFilename = typeof body.filename === "string" ? body.filename : undefined;
    const spec = resolveLanguageSpec(rawLanguage, rawFilename);
    if (!spec) {
      return NextResponse.json(
        {
          error: `Unsupported language "${rawLanguage || "unknown"}".`,
        },
        { status: 400 },
      );
    }

    const apiUrl = process.env.CODE_RUNNER_API_URL?.trim() || "";
    const apiKey = process.env.CODE_RUNNER_API_KEY?.trim() || "";
    if (!apiUrl || !apiKey) {
      return NextResponse.json(
        {
          error:
            "Code runner is not configured. Add CODE_RUNNER_API_URL and CODE_RUNNER_API_KEY to .env.local.",
        },
        { status: 503 },
      );
    }

    const filename = sanitizeSafeFilename(rawFilename, spec.defaultFilename);
    const preparedCode =
      spec.id === "python" ? injectMatplotlibShim(code) : code;
    const isOnlineCompiler = /onlinecompiler\.io/i.test(apiUrl);
    const authHeader = isOnlineCompiler
      ? apiKey.replace(/^Bearer\s+/i, "")
      : /^Bearer\s+/i.test(apiKey)
        ? apiKey
        : `Bearer ${apiKey}`;
    const payload = isOnlineCompiler
      ? {
          compiler: resolveOnlineCompilerId(spec.id, rawLanguage),
          code: preparedCode,
          input: stdin,
        }
      : {
          language: spec.id,
          code: preparedCode,
          stdin,
          filename,
        };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RUN_TIMEOUT_MS);
    const startedAt = Date.now();

    try {
      const upstreamRes = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authHeader,
        },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });

      const elapsedMs = Date.now() - startedAt;

      if (!upstreamRes.ok) {
        const errBody = await upstreamRes.text().catch(() => "");
        const snippet = errBody.replace(/\s+/g, " ").trim().slice(0, 260);
        // Log exact target URL and raw upstream body (NEVER log the API key).
        console.error("[Code Runner Upstream Error]", {
          url: apiUrl,
          status: upstreamRes.status,
          statusText: upstreamRes.statusText,
          language: spec.id,
          body: errBody.slice(0, 1000),
        });
        return NextResponse.json(
          {
            error: snippet
              ? `Code runner returned HTTP ${upstreamRes.status} from ${apiUrl}: ${snippet}`
              : `Code runner returned HTTP ${upstreamRes.status} ${upstreamRes.statusText} from ${apiUrl}.`,
          },
          { status: upstreamRes.status >= 400 && upstreamRes.status < 500 ? upstreamRes.status : 502 },
        );
      }

      const rawJson = (await upstreamRes.json()) as Record<string, unknown>;
      const normalized = normalizeRunnerPayload(rawJson, elapsedMs);
      return NextResponse.json(normalized);
    } catch (fetchErr) {
      const elapsedMs = Date.now() - startedAt;
      if (fetchErr instanceof Error && fetchErr.name === "AbortError") {
        const timeoutPayload: CodeRunResponse = {
          stdout: "",
          stderr: "Execution timed out after 15 seconds.",
          exitCode: null,
          executionTimeMs: elapsedMs,
          status: "timeout",
        };
        return NextResponse.json(timeoutPayload);
      }
      console.error("[Code Runner Network Error]", fetchErr);
      return NextResponse.json(
        { error: "Could not reach the code execution service." },
        { status: 502 },
      );
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.error("[Code Runner Route Error]", err);
    return NextResponse.json(
      { error: "Unexpected error running code." },
      { status: 500 },
    );
  }
}
