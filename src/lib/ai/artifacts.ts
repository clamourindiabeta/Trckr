// Pure artifact extraction, classification, and sandbox srcDoc builder for Aura's Preview Panel.
// Never pass secrets or API keys into generated previews; all executable previews run inside
// opaque-origin iframes using sandbox="allow-scripts" ONLY (never allow-same-origin).

import {
  buildProtocolFilename,
  serializeProtocolDocToText,
  type ProtocolPdfDocOk,
} from "@/lib/ai/pdf-protocol";
import {
  buildPptFilename,
  serializePptDeckToText,
  type ProtocolPptDeckOk,
} from "@/lib/ai/ppt-protocol";
import { parseGeneratedFiles } from "@/lib/file-exporter";

export type ArtifactKind = "html" | "svg" | "markdown" | "react" | "pdf" | "code";

export interface ChatArtifact {
  id: string;
  messageId: string;
  title: string;
  language: string;
  kind: ArtifactKind;
  content: string;
  filename: string;
  streaming?: boolean;
  protocolDoc?: ProtocolPdfDocOk;
  localDate?: string;
  pptDeck?: ProtocolPptDeckOk;
}

/**
 * Builds a structured PDF artifact backed by validated PDF Generation Protocol JSON.
 */
export function buildProtocolPdfArtifact(
  messageId: string,
  protocolDoc: ProtocolPdfDocOk,
  localDate: string,
  explicitFilename?: string,
): ChatArtifact {
  const filename =
    explicitFilename && explicitFilename.trim()
      ? explicitFilename.trim()
      : buildProtocolFilename(protocolDoc.title, localDate);
  return {
    id: `${messageId}-protocol-pdf`,
    messageId,
    title: protocolDoc.title,
    language: "pdf",
    kind: "pdf",
    content: serializeProtocolDocToText(protocolDoc, localDate),
    filename,
    protocolDoc,
    localDate,
  };
}

/**
 * Builds a structured PPTX artifact backed by validated PPT Generation Protocol JSON.
 */
export function buildProtocolPptArtifact(
  messageId: string,
  pptDeck: ProtocolPptDeckOk,
  localDate?: string,
  explicitFilename?: string,
): ChatArtifact {
  const filename =
    explicitFilename && explicitFilename.trim()
      ? explicitFilename.trim()
      : buildPptFilename(pptDeck.deck_title, localDate);
  return {
    id: `${messageId}-protocol-ppt`,
    messageId,
    title: pptDeck.deck_title,
    language: "pptx",
    kind: "code",
    content: serializePptDeckToText(pptDeck),
    filename,
    pptDeck,
    ...(localDate ? { localDate } : {}),
  };
}

const LANG_EXT_MAP: Record<string, string> = {
  html: "html",
  htm: "html",
  css: "css",
  js: "js",
  javascript: "js",
  mjs: "js",
  cjs: "js",
  ts: "ts",
  typescript: "ts",
  jsx: "jsx",
  tsx: "tsx",
  react: "jsx",
  svg: "svg",
  xml: "xml",
  md: "md",
  markdown: "md",
  py: "py",
  python: "py",
  java: "java",
  sql: "sql",
  json: "json",
  sh: "sh",
  bash: "sh",
  shell: "sh",
  yaml: "yml",
  yml: "yml",
  c: "c",
  cpp: "cpp",
  cs: "cs",
  go: "go",
  rs: "rs",
  rust: "rs",
  php: "php",
  rb: "rb",
  ruby: "rb",
  pdf: "pdf",
};

const LANG_DISPLAY_MAP: Record<string, string> = {
  html: "HTML",
  htm: "HTML",
  css: "CSS",
  js: "JavaScript",
  javascript: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
  jsx: "React JSX",
  tsx: "React TSX",
  react: "React",
  svg: "SVG",
  md: "Markdown",
  markdown: "Markdown",
  py: "Python",
  python: "Python",
  java: "Java",
  sql: "SQL",
  json: "JSON",
  sh: "Shell",
  bash: "Bash",
  yaml: "YAML",
  yml: "YAML",
  pdf: "PDF",
};

export function formatArtifactLanguage(rawLang: string): string {
  const key = rawLang.trim().toLowerCase();
  if (!key) return "Code";
  return LANG_DISPLAY_MAP[key] ?? key.toUpperCase();
}

export function classifyArtifactLanguage(rawLang: string, content: string): ArtifactKind {
  const lang = rawLang.trim().toLowerCase();
  const head = content.trim().slice(0, 400).toLowerCase();

  if (lang === "pdf") return "pdf";
  if (lang === "docx" || lang === "doc" || lang === "md" || lang === "markdown") {
    return "markdown";
  }
  if (lang === "svg" || (lang === "xml" && head.includes("<svg")) || (!lang && head.startsWith("<svg"))) {
    return "svg";
  }
  if (lang === "html" || lang === "htm" || lang === "css" || lang === "js" || lang === "javascript" || lang === "mjs") {
    return "html";
  }
  if (!lang && (head.startsWith("<!doctype html") || head.startsWith("<html"))) {
    return "html";
  }
  if (lang === "jsx" || lang === "tsx" || lang === "react") {
    return "react";
  }
  return "code";
}

function slugifyTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "aura-artifact"
  );
}

export function deriveArtifactTitle(
  rawLang: string,
  content: string,
  kind: ArtifactKind,
  fallbackIndex: number,
): string {
  const lang = rawLang.trim().toLowerCase();

  if (kind === "html") {
    const htmlTitle = content.match(/<title[^>]*>([^<]{1,64})<\/title>/i)?.[1]?.trim();
    if (htmlTitle) return htmlTitle;
    const h1 = content.match(/<h1[^>]*>([^<]{1,64})<\/h1>/i)?.[1]?.trim();
    if (h1) return h1;
    if (lang === "css") return `Stylesheet ${fallbackIndex + 1}`;
    if (lang === "js" || lang === "javascript") return `JavaScript Demo ${fallbackIndex + 1}`;
    return `HTML Preview ${fallbackIndex + 1}`;
  }

  if (kind === "svg") {
    const titleTag = content.match(/<title[^>]*>([^<]{1,64})<\/title>/i)?.[1]?.trim();
    if (titleTag) return titleTag;
    const aria = content.match(/aria-label=["']([^"']{1,64})["']/i)?.[1]?.trim();
    if (aria) return aria;
    return `SVG Graphic ${fallbackIndex + 1}`;
  }

  if (kind === "markdown") {
    const heading = content.match(/^#{1,3}\s+(.{1,64})$/m)?.[1]?.trim();
    if (heading) return heading.replace(/[*_`]/g, "");
    return `Markdown Doc ${fallbackIndex + 1}`;
  }

  if (kind === "react") {
    const comp =
      content.match(/export\s+default\s+(?:function|class)\s+([A-Z][A-Za-z0-9_]*)/)?.[1] ??
      content.match(/(?:function|const|class)\s+([A-Z][A-Za-z0-9_]*)/)?.[1];
    if (comp) return comp;
    return `React Component ${fallbackIndex + 1}`;
  }

  const pyOrJs =
    content.match(/(?:def|class|function)\s+([A-Za-z_][A-Za-z0-9_]*)/)?.[1] ??
    content.match(/public\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/)?.[1];
  if (pyOrJs) return `${formatArtifactLanguage(lang)} · ${pyOrJs}`;

  return `${formatArtifactLanguage(lang)} Snippet ${fallbackIndex + 1}`;
}

export function isPreviewableArtifact(kind: ArtifactKind): boolean {
  return kind !== "code";
}

/**
 * Extracts all fenced code blocks (including streaming unclosed blocks) AND generated PDF
 * `:::file{... format="pdf"}` blocks from an assistant message in order.
 */
export function extractArtifactsFromMessage(
  messageId: string,
  rawText: string,
  streaming = false,
): ChatArtifact[] {
  if (!rawText) return [];
  const artifacts: ChatArtifact[] = [];

  // 1. Parse downloadable PDF file blocks first so their markdown stays out of code-block scan.
  const { cleanText, files } = parseGeneratedFiles(rawText, streaming);

  // 2. Scan fenced code blocks (handles both closed and trailing unclosed blocks while streaming).
  const lines = cleanText.replace(/\r\n/g, "\n").split("\n");
  let inFence = false;
  let fenceLang = "";
  let fenceLines: string[] = [];
  let fenceIndex = 0;

  const pushFence = (isUnclosed: boolean) => {
    const code = fenceLines.join("\n");
    // Skip empty trailing fence headers while still receiving the very first characters.
    if (!code.trim() && isUnclosed) return;
    const lang = fenceLang.trim().toLowerCase();
    const kind = classifyArtifactLanguage(lang, code);
    const title = deriveArtifactTitle(lang, code, kind, fenceIndex);
    const ext = LANG_EXT_MAP[lang] ?? (kind === "svg" ? "svg" : kind === "html" ? "html" : kind === "markdown" ? "md" : kind === "react" ? "jsx" : "txt");
    artifacts.push({
      id: `${messageId}-code-${fenceIndex}`,
      messageId,
      title,
      language: lang || (kind === "html" ? "html" : kind === "svg" ? "svg" : "text"),
      kind,
      content: code,
      filename: `${slugifyTitle(title)}.${ext}`,
      ...(isUnclosed && streaming ? { streaming: true } : {}),
    });
    fenceIndex += 1;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```")) {
      if (inFence) {
        pushFence(false);
        inFence = false;
        fenceLang = "";
        fenceLines = [];
      } else {
        inFence = true;
        fenceLang = trimmed.slice(3).trim().split(/\s+/)[0] ?? "";
        fenceLines = [];
      }
      continue;
    }
    if (inFence) {
      fenceLines.push(rawLine);
    }
  }

  if (inFence) {
    pushFence(true);
  }

  // 3. Append ALL generated :::file{...} blocks as previewable/code artifacts.
  files.forEach((file, idx) => {
    const ext = file.format.toLowerCase();
    const kind = classifyArtifactLanguage(ext, file.content);
    artifacts.push({
      id: `${messageId}-file-${idx}`,
      messageId,
      title: file.name,
      language: ext,
      kind,
      content: file.content,
      filename: file.name,
    });
  });

  return artifacts;
}

/**
 * Strips fenced code blocks from prose rendered inline inside the chat thread so
 * long generated files appear only as compact clickable cards opening in the Preview Drawer.
 */
export function stripFencedCodeBlocks(rawText: string): string {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inFence = false;

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) out.push(line);
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function escapeForHtmlScript(raw: string): string {
  return raw.replace(/<\/script/gi, "<\\/script");
}

function escapeHtmlText(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const ERROR_TRAP_SCRIPT = `
<script>
  window.addEventListener("error", function(e) {
    var box = document.getElementById("__aura_err");
    if (!box) {
      box = document.createElement("div");
      box.id = "__aura_err";
      box.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;background:#fef2f2;color:#991b1b;border:1px solid #fecaca;border-radius:10px;padding:10px 12px;font:12px/1.45 system-ui,sans-serif;z-index:99999;white-space:pre-wrap;";
      (document.body || document.documentElement).appendChild(box);
    }
    box.textContent = "Runtime error: " + (e.message || String(e.error || e));
  });
</script>`;

/**
 * Builds an isolated `srcDoc` document for HTML, CSS, JS, SVG, or React/JSX previews.
 * ALWAYS rendered inside `<iframe sandbox="allow-scripts">` (never `allow-same-origin`).
 */
export function buildSandboxedSrcDoc(artifact: ChatArtifact, dark = false): string {
  const lang = artifact.language.toLowerCase();
  const bg = dark ? "#0F1115" : "#FFFFFF";
  const fg = dark ? "#E5E7EB" : "#18181B";

  if (artifact.kind === "svg") {
    const svg = artifact.content.trim();
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:;" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 16px; min-height: 100vh;
    display: flex; align-items: center; justify-content: center;
    background: ${bg};
    background-image: ${
      dark
        ? "radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)"
        : "radial-gradient(rgba(0,0,0,0.07) 1px, transparent 1px)"
    };
    background-size: 16px 16px;
  }
  svg { max-width: 100%; max-height: calc(100vh - 32px); height: auto; width: auto; display: block; }
</style>
</head>
<body>${svg}</body>
</html>`;
  }

  if (artifact.kind === "react") {
    const escapedCode = escapeForHtmlScript(artifact.content);
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 16px; font-family: system-ui, -apple-system, sans-serif; background: ${bg}; color: ${fg}; }
  #__aura_status { font-size: 12px; color: ${dark ? "#94a3b8" : "#64748b"}; padding: 8px 0; }
  #__aura_err { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; border-radius: 10px; padding: 12px; font: 12px/1.5 ui-monospace, monospace; white-space: pre-wrap; margin-top: 8px; }
</style>
</head>
<body>
<div id="root"><div id="__aura_status">Loading React sandbox…</div></div>
<script src="https://unpkg.com/react@18/umd/react.development.js" crossorigin="anonymous"></script>
<script src="https://unpkg.com/react-dom@18/umd/react-dom.development.js" crossorigin="anonymous"></script>
<script src="https://unpkg.com/@babel/standalone@7/babel.min.js" crossorigin="anonymous"></script>
<script id="__aura_source" type="text/plain">${escapedCode}</script>
<script>
  (function() {
    function showErr(err) {
      var root = document.getElementById("root");
      root.innerHTML = "";
      var box = document.createElement("div");
      box.id = "__aura_err";
      box.textContent = (err && err.message) ? err.message : String(err);
      root.appendChild(box);
    }
    try {
      if (!window.React || !window.ReactDOM || !window.Babel) {
        throw new Error("React sandbox CDN libraries could not be loaded (check internet connection). You can still inspect the Code tab.");
      }
      var raw = document.getElementById("__aura_source").textContent || "";
      // Adapt common ES module imports/exports so pasted components run cleanly inside the sandbox.
      var transformed = raw
        .replace(/^\\s*import\\s+React(?:\\s*,\\s*\\{([^}]*)\\})?\\s+from\\s+["']react["'];?\\s*$/gm, function(_, named) {
          return named ? "const { " + named + " } = React;" : "";
        })
        .replace(/^\\s*import\\s+\\{([^}]*)\\}\\s+from\\s+["']react["'];?\\s*$/gm, "const { $1 } = React;")
        .replace(/^\\s*import\\s+[^\\n;]+;?\\s*$/gm, "")
        .replace(/export\\s+default\\s+function\\s+([A-Za-z0-9_]+)/, "window.__AuraDefault = function $1")
        .replace(/export\\s+default\\s+class\\s+([A-Za-z0-9_]+)/, "window.__AuraDefault = class $1")
        .replace(/export\\s+default\\s+/, "window.__AuraDefault = ")
        .replace(/export\\s+(const|let|var|function|class)\\s+/g, "$1 ");

      var compiled = window.Babel.transform(transformed, {
        presets: ["react", "typescript"],
        filename: "component.tsx"
      }).code;

      var renderFn = new Function("React", "ReactDOM", compiled + "\\nreturn window.__AuraDefault || (typeof App !== 'undefined' ? App : null);");
      var Comp = renderFn(window.React, window.ReactDOM);
      if (!Comp) {
        throw new Error("No default export or App component found to render.");
      }
      var root = window.ReactDOM.createRoot(document.getElementById("root"));
      root.render(window.React.isValidElement(Comp) ? Comp : window.React.createElement(Comp));
    } catch (err) {
      showErr(err);
    }
  })();
</script>
</body>
</html>`;
  }

  // Standalone CSS preview card
  if (lang === "css") {
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  body { margin: 0; padding: 20px; font-family: system-ui, -apple-system, sans-serif; background: ${bg}; color: ${fg}; }
  .aura-sample { max-width: 560px; margin: 0 auto; display: grid; gap: 14px; }
  .card { padding: 16px; border-radius: 14px; border: 1px solid ${dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.08)"}; }
  button { padding: 8px 14px; border-radius: 8px; cursor: pointer; }
</style>
<style>${artifact.content}</style>
</head>
<body>
  <div class="aura-sample">
    <div class="card">
      <h1>Heading Preview</h1>
      <p>Sample paragraph styled with your CSS rules.</p>
      <button type="button" class="btn primary">Primary Action</button>
    </div>
  </div>
</body>
</html>`;
  }

  // Standalone JS sandbox with captured console output
  if (lang === "js" || lang === "javascript" || lang === "mjs") {
    const escapedJs = escapeForHtmlScript(artifact.content);
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; background: ${bg}; color: ${fg}; }
  .hdr { font: 600 11px/1 system-ui, sans-serif; text-transform: uppercase; letter-spacing: .08em; color: ${dark ? "#94a3b8" : "#64748b"}; margin-bottom: 10px; }
  .line { padding: 6px 10px; border-bottom: 1px solid ${dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)"}; white-space: pre-wrap; word-break: break-word; }
  .err { color: #dc2626; background: ${dark ? "rgba(220,38,38,0.12)" : "#fef2f2"}; }
  .warn { color: #d97706; }
</style>
</head>
<body>
  <div class="hdr">Console Output</div>
  <div id="out"></div>
  <div id="app" style="margin-top:12px"></div>
  <script>
    (function() {
      var out = document.getElementById("out");
      function add(cls, args) {
        var el = document.createElement("div");
        el.className = "line " + cls;
        el.textContent = Array.prototype.map.call(args, function(a) {
          if (typeof a === "object") { try { return JSON.stringify(a, null, 2); } catch (_) { return String(a); } }
          return String(a);
        }).join(" ");
        out.appendChild(el);
      }
      console.log = function() { add("", arguments); };
      console.info = function() { add("", arguments); };
      console.warn = function() { add("warn", arguments); };
      console.error = function() { add("err", arguments); };
      window.addEventListener("error", function(e) { add("err", [e.message || String(e)]); });
    })();
  </script>
  <script>${escapedJs}</script>
  <script>
    if (!document.getElementById("out").children.length && !document.getElementById("app").children.length) {
      document.getElementById("out").innerHTML = '<div class="line" style="opacity:.6">Executed with no console output.</div>';
    }
  </script>
</body>
</html>`;
  }

  // Full HTML document or fragment
  const raw = artifact.content;
  if (/<!doctype\s+html|<html[\s>]/i.test(raw)) {
    if (/<\/head>/i.test(raw)) {
      return raw.replace(/<\/head>/i, `${ERROR_TRAP_SCRIPT}</head>`);
    }
    return `${ERROR_TRAP_SCRIPT}${raw}`;
  }

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  body { margin: 0; padding: 16px; font-family: system-ui, -apple-system, sans-serif; background: ${bg}; color: ${fg}; }
</style>
${ERROR_TRAP_SCRIPT}
</head>
<body>${raw || `<p style="opacity:.6">${escapeHtmlText("Empty HTML preview")}</p>`}</body>
</html>`;
}
