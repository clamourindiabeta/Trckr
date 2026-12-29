"use client";

import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { createClient } from "@/lib/data/supabase/client";
import { sanitizeRedirectPath } from "@/lib/validations/auth";

const AUTH_CALLBACK_PREFIX = "app.aura.life://auth/callback";

/**
 * Listens for native deep-link OAuth callbacks (`app.aura.life://auth/callback`)
 * inside the Capacitor shell, closes the Chrome Custom Tab, exchanges the PKCE
 * code (or hash tokens) with Supabase, and navigates straight to `/dashboard`.
 */
export function CapacitorAuthListener() {
  const router = useRouter();
  const lastHandledUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;

    const handleCallbackUrl = async (rawUrl: string) => {
      if (!rawUrl || !rawUrl.startsWith(AUTH_CALLBACK_PREFIX)) return;
      if (lastHandledUrlRef.current === rawUrl) return;
      lastHandledUrlRef.current = rawUrl;

      await Browser.close().catch(() => {});

      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        router.replace("/login?error=Could%20not%20complete%20Google%20sign-in.");
        return;
      }

      const hashParams = new URLSearchParams(
        parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash,
      );
      const code = parsed.searchParams.get("code");
      const accessToken =
        hashParams.get("access_token") ?? parsed.searchParams.get("access_token");
      const refreshToken =
        hashParams.get("refresh_token") ?? parsed.searchParams.get("refresh_token");
      const oauthError =
        parsed.searchParams.get("error_description") ??
        hashParams.get("error_description") ??
        parsed.searchParams.get("error") ??
        hashParams.get("error");
      const nextTarget = sanitizeRedirectPath(
        parsed.searchParams.get("next") ?? undefined,
        "/dashboard",
      );

      if (oauthError) {
        router.replace(`/login?error=${encodeURIComponent(oauthError)}`);
        return;
      }

      try {
        const supabase = createClient();

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            router.replace(`/login?error=${encodeURIComponent(error.message)}`);
            return;
          }
          router.replace(nextTarget);
          router.refresh();
          return;
        }

        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) {
            router.replace(`/login?error=${encodeURIComponent(error.message)}`);
            return;
          }
          router.replace(nextTarget);
          router.refresh();
          return;
        }

        router.replace("/login?error=Missing%20authentication%20response.%20Please%20try%20again.");
      } catch {
        router.replace("/login?error=Could%20not%20complete%20Google%20sign-in.");
      }
    };

    const listenerPromise = App.addListener("appUrlOpen", ({ url }) => {
      if (!cancelled) {
        void handleCallbackUrl(url);
      }
    });

    // Also handle cold-start launches triggered directly by the deep link.
    void App.getLaunchUrl()
      .then((res) => {
        if (!cancelled && res?.url) {
          void handleCallbackUrl(res.url);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      void listenerPromise.then((handle) => handle.remove()).catch(() => {});
    };
  }, [router]);

  return null;
}
