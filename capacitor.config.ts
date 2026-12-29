import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.aura.life",
  appName: "Aura",
  webDir: "public",
  server: {
    url: "https://trckr-six.vercel.app",
    cleartext: false,
  },
  android: {
    backgroundColor: "#FAFAFC",
  },
};

export default config;
