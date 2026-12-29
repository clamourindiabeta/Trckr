import { redirect } from "next/navigation";
import { readSupabasePublicEnv } from "@/config/env";
import { createClient } from "@/lib/data/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const envResult = readSupabasePublicEnv();
  if (!envResult.configured) {
    redirect("/login");
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();

  if (data.user) {
    redirect("/dashboard");
  }

  redirect("/login");
}
