import type { Metadata, Viewport } from "next";
import { Fraunces, Manrope } from "next/font/google";
import type { ReactNode } from "react";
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
  title: "TRCKR",
  description: "One calm place to plan any day of any year.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "trckr",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F3EC" },
    { media: "(prefers-color-scheme: dark)", color: "#17201C" },
  ],
};

// Blocking pre-paint script applies strict 2-mode theme & 8-palette accent instantly.
const themeBootstrapScript = `
(function() {
  try {
    var stored = window.localStorage.getItem('trckr-theme');
    var theme = stored === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.style.backgroundColor = '#17201C';
    } else {
      document.documentElement.classList.remove('dark');
    }
    var palette = window.localStorage.getItem('trckr-palette');
    var valid = { sage:1, bloom:1, terracotta:1, ocean:1, matcha:1, amber:1, slate:1, berry:1 };
    var legacy = { peach:'terracotta', mist:'ocean', lavender:'bloom', mint:'matcha', sand:'amber', night:'sage' };
    var resolved = valid[palette] ? palette : (legacy[palette] || 'sage');
    document.documentElement.setAttribute('data-palette', resolved);
    var rm = window.localStorage.getItem('trckr-reduced-motion');
    if (rm === 'true') {
      document.documentElement.setAttribute('data-reduced-motion', 'true');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="light"
      data-palette="sage"
      className={`${fraunces.variable} ${manrope.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
      <body className="antialiased bg-bg text-ink font-sans">{children}</body>
    </html>
  );
}
