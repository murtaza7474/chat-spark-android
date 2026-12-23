-- Chat Spark — Supabase schema (free tier)
-- Run this once in Supabase Dashboard -> SQL Editor -> New query -> Paste -> Run.
-- It is idempotent: safe to run again.
--
-- SECURITY NOTE: the policies below are PERMISSIVE (anon key can read /
-- write these tables). That is deliberate for a demo: Chat Spark accounts
-- are username + password, not Supabase Auth email accounts. Messages are
-- end-to-end encrypted on-device, so Supabase only stores ciphertext, IV
-- and ephemeral public keys — never plaintext. Metadata (who messaged
-- whom, when) IS visible. Do not use this as-is for a production app
-- handling sensitive conversations; switch to Supabase Auth + restrictive
-- RLS first. Never put the service_role key in the app.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  display_name text not null default '',
  bio text not null default '',
  public_key_jwk text not null,
  password_hash text not null,
  password_salt text not null,
  online boolean not null default false,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_a text not null,
  user_b text not null,
  disappearing_seconds integer,
  muted_by text[] not null default '{}',
  hidden_by text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (user_a, user_b)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_username text not null,
  ciphertext_to text not null,
  iv_to text not null,
  ephemeral_to text not null,
  ciphertext_self text not null,
  iv_self text not null,
  ephemeral_self text not null,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  read_at timestamptz,
  deleted boolean not null default false,
  expires_at timestamptz
);

create table if not exists public.typing (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  username text not null,
  updated_at timestamptz not null default now(),
  primary key (conversation_id, username)
);

create table if not exists public.blocks (
  blocker text not null,
  blocked text not null,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);

create index if not exists messages_conversation_idx on public.messages (conversation_id, created_at);
create index if not exists messages_expires_idx on public.messages (expires_at) where expires_at is not null;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.typing enable row level security;
alter table public.blocks enable row level security;

-- Permissive demo policies (see security note above).
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'profiles' and policyname = 'demo-all-profiles') then
    create policy "demo-all-profiles" on public.profiles for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'conversations' and policyname = 'demo-all-conversations') then
    create policy "demo-all-conversations" on public.conversations for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'messages' and policyname = 'demo-all-messages') then
    create policy "demo-all-messages" on public.messages for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'typing' and policyname = 'demo-all-typing') then
    create policy "demo-all-typing" on public.typing for all using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'blocks' and policyname = 'demo-all-blocks') then
    create policy "demo-all-blocks" on public.blocks for all using (true) with check (true);
  end if;
end $$;
