-- Dashboard network RPCs
-- ---------------------------------------------------------------------------
-- These two read-only functions replace the dashboard's former "chatty" data
-- fetching. Before, the dashboard fired ~11 sequential queries to build the
-- downline tree (tier2 -> tier3 -> tier4) and the 7-level matrix subtree, plus
-- a separate direct-count query. Each query is a full network round-trip to
-- Supabase, which is what made the dashboard feel slow.
--
-- Now each tree is fetched in ONE call (recursive CTE, done inside Postgres).
--
-- Safe to run: read-only, no DROP TABLE / DELETE / TRUNCATE. Pure additive
-- CREATE OR REPLACE of two functions. They run as SECURITY INVOKER, so the
-- existing "Authenticated users can read all profiles" RLS policy still
-- governs every row read — no extra privileges are granted.
-- ---------------------------------------------------------------------------

-- 1) Sponsorship downline (who each member personally referred, by
--    referred_by OR sponsor_id). Used to build the tier 1-4 referral list.
create or replace function public.get_sponsorship_downline(
  p_root uuid,
  p_max_depth int default 4
)
returns table (
  id uuid,
  full_name text,
  referred_by uuid,
  sponsor_id uuid,
  member_id text,
  created_at timestamptz,
  total_referrals int,
  depth int
)
language sql
stable
security invoker
set search_path = public
as $$
  with recursive tree as (
    select
      p.id, p.full_name, p.referred_by, p.sponsor_id,
      p.member_id, p.created_at, p.total_referrals, 1 as depth
    from public.profiles p
    where p.referred_by = p_root or p.sponsor_id = p_root
    union all
    select
      c.id, c.full_name, c.referred_by, c.sponsor_id,
      c.member_id, c.created_at, c.total_referrals, t.depth + 1
    from public.profiles c
    join tree t on (c.referred_by = t.id or c.sponsor_id = t.id)
    where t.depth < p_max_depth
  )
  -- Deduplicate: a member whose referred_by and sponsor_id point at two
  -- different nodes in the tree would otherwise appear twice. Keep the
  -- shallowest occurrence.
  select distinct on (t.id)
    t.id, t.full_name, t.referred_by, t.sponsor_id,
    t.member_id, t.created_at, t.total_referrals, t.depth
  from tree t
  order by t.id, t.depth;
$$;

-- 2) Placement subtree (the actual 5x7 matrix, by placement_parent_id).
--    Only LOCKED (activated) members live in the matrix. Returns every member
--    down to p_max_depth, plus their own direct-referral count so the UI can
--    badge "X directs" per node without a second query.
create or replace function public.get_placement_subtree(
  p_root uuid,
  p_max_depth int default 7
)
returns table (
  id uuid,
  full_name text,
  member_id text,
  matrix_position int,
  placement_parent_id uuid,
  total_referrals int,
  depth int,
  direct_sponsor_count int
)
language sql
stable
security invoker
set search_path = public
as $$
  with recursive tree as (
    select
      p.id, p.full_name, p.member_id, p.matrix_position,
      p.placement_parent_id, p.total_referrals, 1 as depth
    from public.profiles p
    where p.placement_parent_id = p_root
      and p.placement_status = 'LOCKED'
    union all
    select
      c.id, c.full_name, c.member_id, c.matrix_position,
      c.placement_parent_id, c.total_referrals, t.depth + 1
    from public.profiles c
    join tree t on c.placement_parent_id = t.id
    where c.placement_status = 'LOCKED'
      and t.depth < p_max_depth
  )
  select
    t.id,
    t.full_name,
    t.member_id,
    t.matrix_position,
    t.placement_parent_id,
    t.total_referrals,
    t.depth,
    (select count(*) from public.profiles s where s.sponsor_id = t.id)::int
      as direct_sponsor_count
  from tree t
  order by t.depth, t.matrix_position;
$$;

grant execute on function public.get_sponsorship_downline(uuid, int) to authenticated;
grant execute on function public.get_placement_subtree(uuid, int) to authenticated;

-- Refresh PostgREST's schema cache so the new RPCs are callable immediately.
notify pgrst, 'reload schema';
