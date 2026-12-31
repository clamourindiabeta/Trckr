// Unified alias route so callers targeting `/api/chat` share the exact same
// handler as `/api/ai/chat` (streaming SSE, Auto Gemini→Groq fallback, Supabase CRUD tools).
import { POST as aiChatPost } from "@/app/api/ai/chat/route";

export const runtime = "nodejs";
export { aiChatPost as POST };
