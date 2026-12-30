import type { Metadata, Viewport } from "next";
import { Fraunces, Manrope } from "next/font/google";
import type { ReactNode } from "react";
import { CapacitorAuthListener } from "@/components/auth/capacitor-auth-listener";
import { CapacitorBackButton } from "@/components/layout/capacitor-back-button";
import { PwaInstallPrompt } from "@/components/pwa/install-prompt";
import { AppLoader } from "@/components/ui/app-loader";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-fraunces",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Aura", template: "%s · Aura" },
  description: "One calm place to plan any day of any year.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Aura",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F7F3EC",
};

// Blocking pre-paint script applies saved app theme (light/dark) and 3-color accent palette with zero flash.
const themeBootstrapScript = `
(function() {
  try {
    var savedTheme = window.localStorage.getItem('aura-chat-theme');
    var isDark = savedTheme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    if (isDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.style.backgroundColor = '#0F1115';
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.style.backgroundColor = '';
    }
    var palette = window.localStorage.getItem('trckr-palette');
    var valid = { aura:1, sage:1, matcha:1, bloom:1, ocean:1, berry:1, amber:1, terracotta:1, slate:1, amethyst:1, aegean:1, rosewood:1, olive:1 };
    var legacy = { peach:'terracotta', mist:'ocean', lavender:'bloom', mint:'matcha', sand:'amber', night:'sage' };
    var resolved = valid[palette] ? palette : (legacy[palette] || 'aura');
    document.documentElement.setAttribute('data-palette', resolved);
    var rm = window.localStorage.getItem('trckr-reduced-motion');
    if (rm === 'true') {
      document.documentElement.setAttribute('data-reduced-motion', 'true');
    }
    if (window.sessionStorage.getItem('aura-splash-seen-v1') === '1') {
      document.documentElement.setAttribute('data-splash-seen', 'true');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="light"
      data-palette="aura"
      className={`${fraunces.variable} ${manrope.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
      <body className="antialiased bg-bg text-ink font-sans">
        <AppLoader />
        {children}
        <CapacitorAuthListener />
        <CapacitorBackButton />
        <PwaInstallPrompt />
      </body>
    </html>
  );
}
