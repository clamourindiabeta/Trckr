import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabasePublicEnv } from "@/config/env";

const GUEST_ONLY_PATHS = new Set(["/sign-in", "/login", "/sign-up", "/forgot-password"]);

const PUBLIC_PATHS = new Set(["/status", "/auth/callback"]);

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/habits",
  "/tasks",
  "/onboarding",
  "/settings",
  "/calendar",
  "/progress",
  "/goals",
  "/monthly-reset",
  "/reviews",
  "/health",
  "/finances",
  "/year",
  "/content",
  "/vision",
  "/vision-board",
  "/resources",
];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function redirectWithCookies(
  target: URL,
  sourceResponse: NextResponse,
): NextResponse {
  const redirectResponse = NextResponse.redirect(target);
  for (const cookie of sourceResponse.cookies.getAll()) {
    redirectResponse.cookies.set(cookie);
  }
  return redirectResponse;
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({
    request,
  });

  const { pathname, search } = request.nextUrl;

  if (PUBLIC_PATHS.has(pathname)) {
    return response;
  }

  const envResult = readSupabasePublicEnv();
  if (!envResult.configured) {
    return response;
  }

  const supabase = createServerClient(envResult.env.url, envResult.env.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({
          request,
        });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Always verify user server-side so expired/tampered sessions never grant access.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && isProtectedPath(pathname)) {
    const signInUrl = request.nextUrl.clone();
    signInUrl.pathname = "/sign-in";
    signInUrl.search = "";
    signInUrl.searchParams.set("next", `${pathname}${search}`);
    return redirectWithCookies(signInUrl, response);
  }

  if (user && GUEST_ONLY_PATHS.has(pathname)) {
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/dashboard";
    dashboardUrl.search = "";
    return redirectWithCookies(dashboardUrl, response);
  }

  return response;
}
