import { checkSystemStatus } from "@/lib/data/health";

export const dynamic = "force-dynamic";

export default async function StatusPage() {
  const status = await checkSystemStatus();

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-6 py-12">
      <h1 className="text-xl font-semibold tracking-tight">Status</h1>
      <dl className="divide-y rounded-lg border">
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <dt className="text-sm opacity-80">Supabase</dt>
          <dd className="text-sm font-medium">{status.supabase}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <dt className="text-sm opacity-80">Authentication</dt>
          <dd className="text-sm font-medium">{status.auth}</dd>
        </div>
      </dl>
    </main>
  );
}
