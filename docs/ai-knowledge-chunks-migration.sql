-- Optional migration for long-form document/policy RAG in TRCKR AI (/ai).
-- Run this in the Supabase SQL Editor only if you want semantic pgvector storage
-- in addition to the built-in real-time structured Supabase retriever.
-- Do NOT modify docs/schema.sql directly.

create extension if not exists vector;

create table if not exists public.ai_knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source_type text not null check (source_type in ('resource', 'note', 'policy', 'content')),
  source_id uuid,
  title text not null check (length(trim(title)) between 1 and 255),
  content text not null check (length(trim(content)) > 0),
  href text,
  embedding vector(768),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_knowledge_chunks_user_idx
  on public.ai_knowledge_chunks (user_id);

-- Optional approximate vector index once you have rows with embeddings:
-- create index if not exists ai_knowledge_chunks_embedding_idx
--   on public.ai_knowledge_chunks using hnsw (embedding vector_cosine_ops);

alter table public.ai_knowledge_chunks enable row level security;

drop policy if exists own_ai_chunks on public.ai_knowledge_chunks;
create policy own_ai_chunks on public.ai_knowledge_chunks
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.ai_knowledge_chunks from anon;
grant select, insert, update, delete on public.ai_knowledge_chunks to authenticated, service_role;
