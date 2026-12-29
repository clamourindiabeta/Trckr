import Link from "next/link";
import { redirect } from "next/navigation";
import { readSupabasePublicEnv } from "@/config/env";
import { createClient } from "@/lib/data/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const envResult = readSupabasePublicEnv();
  if (!envResult.configured) {
    return (
      <main className="mx-auto flex min-h-[100svh] max-w-md flex-col items-start justify-center gap-4 px-6 py-12">
        <h1 className="font-heading text-2xl font-medium text-ink">TRCKR</h1>
        <p className="text-sm text-muted">
          Supabase environment variables are not configured yet.
        </p>
        <Link
          href="/status"
          className="inline-flex min-h-[44px] items-center rounded-[var(--radius-input)] border border-divider bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-raised"
        >
          View status
        </Link>
      </main>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();

  if (data.user) {
    redirect("/dashboard");
  }

  redirect("/sign-in");
}
