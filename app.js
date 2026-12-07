-- =============================================================
-- Stories From Beyond: VIP subscription schema
-- Run once in Supabase SQL Editor (safe to re-run)
-- =============================================================

-- ---------- Plans (perks live here, not in code) ----------
create table if not exists public.sub_plans (
  key text primary key,
  display_name text not null,
  stripe_price_id text,
  monthly_ink int not null default 0,
  pack_bonus_pct int not null default 0,
  pack_bonus_min_cents int not null default 0,
  active boolean not null default true
);

insert into public.sub_plans (key, display_name, stripe_price_id, monthly_ink, pack_bonus_pct, pack_bonus_min_cents)
values ('reader_premium', 'VIP', null, 800, 10, 1999)
on conflict (key) do update set
  display_name = excluded.display_name,
  monthly_ink = excluded.monthly_ink,
  pack_bonus_pct = excluded.pack_bonus_pct,
  pack_bonus_min_cents = excluded.pack_bonus_min_cents;

-- ---------- Stripe customer link ----------
create table if not exists public.stripe_customers (
  user_id uuid primary key references auth.users on delete cascade,
  stripe_customer_id text unique not null,
  created_at timestamptz not null default now()
);

-- ---------- Subscriptions (vip now, writer + creator later) ----------
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  type text not null default 'vip' check (type in ('vip', 'writer', 'creator')),
  plan_key text references public.sub_plans (key),
  creator_id uuid references auth.users on delete set null,
  stripe_subscription_id text unique,
  stripe_price_id text,
  status text not null default 'incomplete',
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  loyalty_months int not null default 0,
  lapsed_at timestamptz,
  updated_at timestamptz not null default now()
);

create unique index if not exists subscriptions_one_vip_per_user
  on public.subscriptions (user_id) where type = 'vip';

-- ---------- Monthly Ink grants (one per paid invoice) ----------
create table if not exists public.vip_ink_grants (
  stripe_invoice_id text primary key,
  user_id uuid not null references auth.users on delete cascade,
  amount int not null,
  created_at timestamptz not null default now()
);

-- ---------- Profile cosmetics ----------
create table if not exists public.profile_cosmetics (
  user_id uuid primary key references auth.users on delete cascade,
  name_color text,
  frame_id text,
  banner_id text,
  reading_theme text,
  updated_at timestamptz not null default now()
);

-- ---------- Site roles (official account gets VIP access, no VIP badge) ----------
create table if not exists public.site_roles (
  user_id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('official', 'moderator')),
  created_at timestamptz not null default now()
);

insert into public.site_roles (user_id, role)
select id, 'official' from auth.users where email = 'storiesfrombeyondofficial@gmail.com'
on conflict (user_id) do update set role = 'official';

-- ---------- VIP gifts flag on your gifts table ----------
-- Change "gifts" if your gift catalog table has another name.
alter table public.gifts add column if not exists vip_only boolean not null default false;

-- ---------- RLS: users can only read their own rows ----------
alter table public.sub_plans enable row level security;
alter table public.stripe_customers enable row level security;
alter table public.subscriptions enable row level security;
alter table public.vip_ink_grants enable row level security;
alter table public.profile_cosmetics enable row level security;
alter table public.site_roles enable row level security;

drop policy if exists "plans readable" on public.sub_plans;
create policy "plans readable" on public.sub_plans for select using (true);

drop policy if exists "own customer" on public.stripe_customers;
create policy "own customer" on public.stripe_customers for select using (auth.uid() = user_id);

drop policy if exists "own subscriptions" on public.subscriptions;
create policy "own subscriptions" on public.subscriptions for select using (auth.uid() = user_id);

drop policy if exists "own grants" on public.vip_ink_grants;
create policy "own grants" on public.vip_ink_grants for select using (auth.uid() = user_id);

drop policy if exists "own cosmetics" on public.profile_cosmetics;
create policy "own cosmetics" on public.profile_cosmetics for select using (auth.uid() = user_id);
drop policy if exists "own role" on public.site_roles;
create policy "own role" on public.site_roles for select using (auth.uid() = user_id);
-- No insert/update policies: only the functions below (and the webhook) write.

-- =============================================================
-- Ink hook: THE ONE PLACE TO EDIT
-- Point this at however your site stores Ink balances.
-- =============================================================
create or replace function public.sfb_add_ink(p_user uuid, p_amount int, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- EDIT ME: replace with your real Ink balance update
  update public.profiles set ink_balance = ink_balance + p_amount where id = p_user;
  if not found then
    raise exception 'INK_ACCOUNT_NOT_FOUND for %', p_user;
  end if;
end;
$$;

-- =============================================================
-- Status helpers
-- =============================================================
create or replace function public.is_official(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.site_roles where user_id = p_user and role = 'official'
  );
$$;

-- VIP access: paying members plus the official account
create or replace function public.is_vip(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_official(p_user) or exists (
    select 1 from public.subscriptions
    where user_id = p_user
      and type = 'vip'
      and status in ('active', 'trialing', 'past_due')
  );
$$;

-- VIP, or within the 2-week grace after cancelling (cosmetics + badge level kept)
create or replace function public.vip_or_grace(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_vip(p_user) or exists (
    select 1 from public.subscriptions
    where user_id = p_user
      and type = 'vip'
      and lapsed_at is not null
      and lapsed_at > now() - interval '14 days'
  );
$$;

create or replace function public.vip_level_for_months(p_months int)
returns text
language sql
immutable
as $$
  select case
    when p_months >= 12 then 'amethyst'
    when p_months >= 6 then 'gold'
    when p_months >= 3 then 'silver'
    when p_months >= 1 then 'bronze'
    else 'none'
  end;
$$;

-- Bonus Ink for an Ink pack purchase. Call this from your Ink webhook.
create or replace function public.vip_pack_bonus(p_user uuid, p_price_cents int, p_ink int)
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_plan public.sub_plans;
begin
  if not public.is_vip(p_user) then
    return 0;
  end if;
  select * into v_plan from public.sub_plans where key = 'reader_premium';
  if v_plan is null or p_price_cents < v_plan.pack_bonus_min_cents then
    return 0;
  end if;
  return floor(p_ink * v_plan.pack_bonus_pct / 100.0)::int;
end;
$$;

-- =============================================================
-- Webhook functions (service role only)
-- =============================================================
create or replace function public.vip_sync_subscription(
  p_user uuid,
  p_stripe_subscription_id text,
  p_price_id text,
  p_status text,
  p_period_end timestamptz,
  p_cancel_at_period_end boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ended boolean = p_status in ('canceled', 'unpaid', 'incomplete_expired');
begin
  insert into public.subscriptions as s (
    user_id, type, plan_key, stripe_subscription_id, stripe_price_id,
    status, current_period_end, cancel_at_period_end, lapsed_at, updated_at
  )
  values (
    p_user, 'vip', 'reader_premium', p_stripe_subscription_id, p_price_id,
    p_status, p_period_end, p_cancel_at_period_end,
    case when v_ended then now() else null end, now()
  )
  on conflict (user_id) where type = 'vip' do update set
    stripe_subscription_id = excluded.stripe_subscription_id,
    stripe_price_id = excluded.stripe_price_id,
    status = excluded.status,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    lapsed_at = case
      when v_ended then coalesce(s.lapsed_at, now())
      else s.lapsed_at
    end,
    updated_at = now()
  -- ignore late events from an old, replaced subscription
  where s.stripe_subscription_id is null
     or s.stripe_subscription_id = excluded.stripe_subscription_id
     or not v_ended;
end;
$$;

-- Called on invoice.paid. Returns false if this invoice was already handled.
create or replace function public.vip_handle_paid_invoice(
  p_user uuid,
  p_stripe_invoice_id text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan public.sub_plans;
  v_rows int;
begin
  select * into v_plan from public.sub_plans where key = 'reader_premium';

  insert into public.vip_ink_grants (stripe_invoice_id, user_id, amount)
  values (p_stripe_invoice_id, p_user, v_plan.monthly_ink)
  on conflict (stripe_invoice_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return false;
  end if;

  update public.subscriptions set
    loyalty_months = case
      when lapsed_at is not null and lapsed_at <= now() - interval '14 days' then 1
      else loyalty_months + 1
    end,
    lapsed_at = null,
    updated_at = now()
  where user_id = p_user and type = 'vip';

  perform public.sfb_add_ink(p_user, v_plan.monthly_ink, 'vip_monthly');
  return true;
end;
$$;

-- =============================================================
-- Client-callable functions
-- =============================================================

-- The signed-in user's own VIP status (only they ever see loyalty info)
create or replace function public.my_vip_status()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_sub public.subscriptions;
  v_months int;
begin
  if public.is_official(auth.uid()) then
    return json_build_object('is_vip', true, 'is_official', true, 'in_grace', false, 'level', 'none');
  end if;

  select * into v_sub from public.subscriptions
  where user_id = auth.uid() and type = 'vip';

  if v_sub is null then
    return json_build_object('is_vip', false, 'is_official', false, 'in_grace', false, 'level', 'none');
  end if;

  v_months = case
    when not public.vip_or_grace(auth.uid()) then 0
    else v_sub.loyalty_months
  end;

  return json_build_object(
    'is_vip', public.is_vip(auth.uid()),
    'is_official', false,
    'in_grace', not public.is_vip(auth.uid()) and public.vip_or_grace(auth.uid()),
    'grace_ends_at', case when v_sub.lapsed_at is not null then v_sub.lapsed_at + interval '14 days' end,
    'status', v_sub.status,
    'current_period_end', v_sub.current_period_end,
    'cancel_at_period_end', v_sub.cancel_at_period_end,
    'loyalty_months', v_months,
    'level', public.vip_level_for_months(v_months)
  );
end;
$$;

-- Public flair for a list of users: badges + their chosen look. No membership length.
-- The official account gets cosmetics but shows its Official badge, not VIP.
drop function if exists public.get_flair(uuid[]);
create or replace function public.get_flair(p_users uuid[])
returns table (
  user_id uuid,
  is_official boolean,
  show_vip_badge boolean,
  name_color text,
  frame_id text,
  banner_id text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    u.id,
    public.is_official(u.id),
    public.vip_or_grace(u.id) and not public.is_official(u.id),
    case when public.vip_or_grace(u.id) then c.name_color end,
    case when public.vip_or_grace(u.id) then c.frame_id end,
    case when public.vip_or_grace(u.id) then c.banner_id end
  from unnest(p_users) as u (id)
  left join public.profile_cosmetics c on c.user_id = u.id;
$$;

create or replace function public.set_profile_cosmetics(
  p_name_color text,
  p_frame_id text,
  p_banner_id text,
  p_reading_theme text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid = auth.uid();
  v_months int;
  v_need int;
begin
  if v_user is null then
    raise exception 'NOT_SIGNED_IN';
  end if;
  if not public.is_vip(v_user) then
    raise exception 'VIP_REQUIRED';
  end if;

  if p_name_color is not null and p_name_color not in ('gold', 'lavender', 'sky', 'mint', 'rose', 'ember') then
    raise exception 'BAD_NAME_COLOR';
  end if;
  if p_banner_id is not null and p_banner_id not in ('library', 'ember', 'forest', 'tide') then
    raise exception 'BAD_BANNER';
  end if;
  if p_reading_theme is not null and p_reading_theme not in ('dark', 'sepia', 'paper', 'contrast') then
    raise exception 'BAD_THEME';
  end if;

  select loyalty_months into v_months from public.subscriptions where user_id = v_user and type = 'vip';
  v_need = case p_frame_id
    when 'none' then 0
    when 'bronze' then 1
    when 'silver' then 3
    when 'gold' then 6
    when 'amethyst' then 12
    else null
  end;
  if p_frame_id is not null and v_need is null then
    raise exception 'BAD_FRAME';
  end if;
  if p_frame_id is not null and coalesce(v_months, 0) < v_need and not public.is_official(v_user) then
    raise exception 'FRAME_LOCKED';
  end if;

  insert into public.profile_cosmetics (user_id, name_color, frame_id, banner_id, reading_theme, updated_at)
  values (v_user, p_name_color, p_frame_id, p_banner_id, p_reading_theme, now())
  on conflict (user_id) do update set
    name_color = excluded.name_color,
    frame_id = excluded.frame_id,
    banner_id = excluded.banner_id,
    reading_theme = excluded.reading_theme,
    updated_at = now();
end;
$$;

-- ---------- Who can call what ----------
revoke all on function public.sfb_add_ink(uuid, int, text) from public, anon, authenticated;
revoke all on function public.vip_sync_subscription(uuid, text, text, text, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.vip_handle_paid_invoice(uuid, text) from public, anon, authenticated;
revoke all on function public.vip_pack_bonus(uuid, int, int) from public, anon, authenticated;
grant execute on function public.sfb_add_ink(uuid, int, text) to service_role;
grant execute on function public.vip_sync_subscription(uuid, text, text, text, timestamptz, boolean) to service_role;
grant execute on function public.vip_handle_paid_invoice(uuid, text) to service_role;
grant execute on function public.vip_pack_bonus(uuid, int, int) to service_role;

grant execute on function public.my_vip_status() to authenticated;
grant execute on function public.set_profile_cosmetics(text, text, text, text) to authenticated;
grant execute on function public.get_flair(uuid[]) to anon, authenticated;
grant execute on function public.is_vip(uuid) to authenticated;
grant execute on function public.is_official(uuid) to anon, authenticated;
