"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export interface CodeBlockProps {
  code: string;
  language?: string;
  streaming?: boolean;
  dark?: boolean;
  showLineNumbers?: boolean;
  hideHeader?: boolean;
  fontSizePx?: number;
}

const KEYWORDS = new Set([
  "const",
  "let",
  "var",
  "function",
  "return",
  "if",
  "else",
  "for",
  "while",
  "do",
  "switch",
  "case",
  "break",
  "continue",
  "import",
  "export",
  "from",
  "default",
  "type",
  "interface",
  "extends",
  "implements",
  "async",
  "await",
  "try",
  "catch",
  "finally",
  "throw",
  "new",
  "class",
  "public",
  "private",
  "protected",
  "readonly",
  "static",
  "true",
  "false",
  "null",
  "undefined",
  "void",
  "def",
  "elif",
  "except",
  "lambda",
  "with",
  "as",
  "in",
  "not",
  "and",
  "or",
  "is",
  "None",
  "True",
  "False",
  "SELECT",
  "FROM",
  "WHERE",
  "INSERT",
  "INTO",
  "UPDATE",
  "DELETE",
  "CREATE",
  "TABLE",
  "ORDER",
  "BY",
  "GROUP",
  "JOIN",
  "LEFT",
  "RIGHT",
  "VALUES",
  "SET",
  "LIMIT",
  "AND",
  "OR",
  "AS",
]);

const TOKEN_RE =
  /(\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

function highlightLine(line: string, lineIdx: number, lang: string): ReactNode {
  const isCommentHashLang =
    lang === "python" ||
    lang === "py" ||
    lang === "bash" ||
    lang === "sh" ||
    lang === "shell" ||
    lang === "yaml" ||
    lang === "yml";

  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;

  while ((match = TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(line.slice(lastIdx, match.index));
    }

    const tok = match[0];
    const key = `${lineIdx}-${match.index}`;

    if (tok.startsWith("//") || (tok.startsWith("#") && (isCommentHashLang || !/^#[0-9a-fA-F]{3,8}$/.test(tok)))) {
      nodes.push(
        <span key={key} className="text-slate-400 italic">
          {tok}
        </span>,
      );
    } else if (
      (tok.startsWith('"') && tok.endsWith('"')) ||
      (tok.startsWith("'") && tok.endsWith("'")) ||
      (tok.startsWith("`") && tok.endsWith("`"))
    ) {
      nodes.push(
        <span key={key} className="text-emerald-300">
          {tok}
        </span>,
      );
    } else if (/^\d/.test(tok)) {
      nodes.push(
        <span key={key} className="text-amber-300">
          {tok}
        </span>,
      );
    } else if (KEYWORDS.has(tok)) {
      nodes.push(
        <span key={key} className="font-medium text-violet-300">
          {tok}
        </span>,
      );
    } else if (line[match.index + tok.length] === "(") {
      nodes.push(
        <span key={key} className="text-sky-300">
          {tok}
        </span>,
      );
    } else {
      nodes.push(tok);
    }

    lastIdx = match.index + tok.length;
  }

  if (lastIdx < line.length) {
    nodes.push(line.slice(lastIdx));
  }

  return nodes.length > 0 ? nodes : " ";
}

export function CodeBlock({
  code,
  language = "",
  streaming = false,
  dark = false,
  showLineNumbers = false,
  hideHeader = false,
  fontSizePx = 16,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const normalizedLang = language.trim().toLowerCase();
  const displayLang = normalizedLang || "code";

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = code;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures on locked WebViews.
    }
  };

  const lines = code.split("\n");

  return (
    <div
      className={cn(
        "w-full overflow-hidden",
        hideHeader
          ? dark
            ? "bg-[#0F1115] text-slate-100"
            : "bg-white text-slate-900"
          : cn(
              "my-2.5 rounded-2xl border shadow-xs",
              dark
                ? "border-neutral-700/80 bg-[#0f1115] text-slate-100"
                : "border-slate-800/15 bg-[#12161c] text-slate-100",
            ),
      )}
    >
      {/* Sleek header bar: language label + Copy button */}
      {!hideHeader ? (
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.04] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] font-medium tracking-wide text-slate-300">
            {displayLang}
          </span>
          {streaming ? (
            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-400" />
              writing
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={copied ? "Copied code" : "Copy code"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/[0.14] cursor-pointer"
        >
          {copied ? (
            <>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5 text-emerald-400"
              >
                <path d="M4.5 10.5l3.5 3.5 7.5-8" />
              </svg>
              <span className="text-emerald-300">Copied!</span>
            </>
          ) : (
            <>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5"
              >
                <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
                <path d="M13 7V5.5A2 2 0 0 0 11 3.5H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
              </svg>
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      ) : null}

      {/* Scrollable highlighted code body (both axes) */}
      <pre
        style={{ fontSize: `${fontSizePx}px` }}
        className={cn(
          "overflow-auto font-mono leading-relaxed",
          hideHeader ? "px-0 py-3" : "px-4 py-3.5 text-slate-100",
        )}
      >
        <code className="block min-w-max">
          {lines.map((line, i) =>
            showLineNumbers ? (
              <div key={i} className="flex min-w-max hover:bg-white/[0.03]">
                <span
                  aria-hidden="true"
                  className={cn(
                    "inline-block w-12 shrink-0 select-none pr-4 text-right tabular-nums",
                    hideHeader && !dark ? "text-neutral-400" : "text-slate-500",
                  )}
                >
                  {i + 1}
                </span>
                <span className="pr-4">
                  {highlightLine(line, i, normalizedLang)}
                </span>
              </div>
            ) : (
              <div key={i} className="min-w-max">
                {highlightLine(line, i, normalizedLang)}
              </div>
            ),
          )}
        </code>
      </pre>
    </div>
  );
}
