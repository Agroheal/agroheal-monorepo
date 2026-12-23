-- ============================================================================
-- Customer Support / Complaints
-- ----------------------------------------------------------------------------
-- Safe to re-run (idempotent). Creates:
--   - public.support_tickets table (complaints filed by registered members)
--   - RLS: members insert/read their own; admins & support read/update all
--   - private storage bucket "support-evidence" for proof uploads
--
-- Bucket layout: <user_id>/<random>.<ext>   (jpg/png/webp/pdf, max 5 MB)
-- The bucket is private; evidence is viewed through short-lived signed URLs.
-- ============================================================================

-- 1. Complaints table ---------------------------------------------------------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'Other',
  subject text not null,
  message text not null,
  evidence_paths text[] not null default '{}',
  status text not null default 'open',          -- open | in_progress | resolved | closed
  admin_response text,
  responded_by uuid references auth.users(id),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_support_tickets_user    on public.support_tickets(user_id);
create index if not exists idx_support_tickets_status  on public.support_tickets(status);
create index if not exists idx_support_tickets_created on public.support_tickets(created_at desc);

alter table public.support_tickets enable row level security;

-- Members can file their own complaints
drop policy if exists "Members can create own support tickets" on public.support_tickets;
create policy "Members can create own support tickets"
  on public.support_tickets for insert to authenticated
  with check (auth.uid() = user_id);

-- Members can read their own complaints
drop policy if exists "Members can view own support tickets" on public.support_tickets;
create policy "Members can view own support tickets"
  on public.support_tickets for select to authenticated
  using (auth.uid() = user_id);

-- Admins / support can read every complaint
drop policy if exists "Admins can view all support tickets" on public.support_tickets;
create policy "Admins can view all support tickets"
  on public.support_tickets for select to authenticated
  using (public.is_admin(auth.uid()));

-- Admins / support can respond and change status
drop policy if exists "Admins can manage support tickets" on public.support_tickets;
create policy "Admins can manage support tickets"
  on public.support_tickets for update to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- Keep updated_at fresh
create or replace function public.touch_support_ticket()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_touch_support_ticket on public.support_tickets;
create trigger trg_touch_support_ticket
  before update on public.support_tickets
  for each row execute function public.touch_support_ticket();

-- 2. Private evidence bucket --------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'support-evidence',
  'support-evidence',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- True when the caller is an admin/support, or the object lives in their own folder.
create or replace function public.support_can_access_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    public.is_admin(auth.uid())
    or split_part(p_name, '/', 1) = auth.uid()::text
  );
$$;

revoke all on function public.support_can_access_object(text) from public, anon;
grant execute on function public.support_can_access_object(text) to authenticated;

drop policy if exists "Support evidence: access" on storage.objects;
create policy "Support evidence: access" on storage.objects
  for select to authenticated
  using (bucket_id = 'support-evidence' and public.support_can_access_object(name));

drop policy if exists "Support evidence: upload" on storage.objects;
create policy "Support evidence: upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'support-evidence' and public.support_can_access_object(name));

drop policy if exists "Support evidence: delete" on storage.objects;
create policy "Support evidence: delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'support-evidence' and public.support_can_access_object(name));

grant execute on function public.touch_support_ticket() to authenticated, service_role;
