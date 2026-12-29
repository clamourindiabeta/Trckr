import { existsSync } from "node:fs";
import path from "node:path";
import { LoginCard } from "@/components/auth/login-card";
import { mapAuthQueryMessage } from "@/lib/utils/auth-errors";

interface SignInPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function readSingle(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams;
  const nextPath = readSingle(params.next);
  const errorParam = readSingle(params.error);
  const messageParam = readSingle(params.message);
  const initialNotice = mapAuthQueryMessage(errorParam ?? messageParam);
  const hasLocalVideo = existsSync(
    path.join(process.cwd(), "public", "videos", "login-ambient.mp4"),
  );

  return (
    <LoginCard
      nextPath={nextPath}
      initialNotice={initialNotice}
      hasLocalVideo={hasLocalVideo}
    />
  );
}
