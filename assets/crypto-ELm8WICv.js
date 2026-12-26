const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/pglite-CJbKTx0i.js","assets/pglite-CRSiOpUt.js","assets/rolldown-runtime-BLXQ4ufn.js","assets/chunk-7UUTIDJI-DuTnjxNx.js","assets/preload-helper-D8fRkZ-Y.js","assets/seed-DOkiBUqh.js","assets/seed-gMbXASci.js","assets/calc-Czaci1qA.js","assets/candles-D0iRhGw_.js","assets/instruments-CGmDTL1g.js","assets/sessions-C2kT7krC.js","assets/format-CWpV7w-q.js","assets/remote-DqYpcyAk.js","assets/remote-YeZylmZI.js"])))=>i.map(i=>d[i]);
import{i as e,n as u,r as d,t as f}from"./files-BCYAY4xJ.js";import{t as i}from"./preload-helper-D8fRkZ-Y.js";var a=Object.assign({"../../supabase/local/bootstrap.sql":`-- LOCAL ONLY (PGlite). On Supabase these objects already exist: never run this there.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  encrypted_password text,
  raw_user_meta_data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table auth.local_sessions (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  user_agent text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create table auth.local_resets (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
`,"../../supabase/migrations/0001_init.sql":`-- NEXORA schema. Runs unchanged on Supabase and on the embedded local Postgres.
-- Every user-facing query executes as role \`authenticated\` with RLS on.

-- ───────────────────────── Platform ─────────────────────────
create table public.app_settings (
  id boolean primary key default true check (id),
  enforce_plans boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.app_settings default values;

create table public.feature_flags (
  key text primary key,
  name text not null,
  description text not null,
  enabled boolean not null default true,
  min_plan text not null default 'free' check (min_plan in ('free','pro','community')),
  free_limit int,
  position int not null default 0
);
insert into public.feature_flags (key, name, description, min_plan, free_limit, position) values
 ('advanced_analytics', 'Analisi avanzate', 'Rendimento per giorno, sessione e strategia nella dashboard', 'pro', null, 1),
 ('backtest_projects', 'Progetti di backtesting', 'Numero di progetti attivi inclusi nel piano Free', 'pro', 3, 2),
 ('strategy_compare', 'Confronto strategie', 'Confronto affiancato di più progetti di backtesting', 'pro', null, 3),
 ('exclusive_wallpapers', 'Wallpaper esclusivi', 'Scene riservate della galleria Vision', 'pro', null, 4),
 ('psychology_reports', 'Report psicologici', 'Schemi ricorrenti e impatto dei comportamenti sul risultato', 'pro', null, 5),
 ('community_premium', 'Aree community premium', 'Categorie della community riservate ai membri', 'community', null, 6),
 ('community_posting', 'Pubblicazione in community', 'Permette ai membri di pubblicare nuovi contenuti', 'free', null, 7),
 ('replay', 'Replay di mercato', 'Riproduzione candela per candela nel Backtesting Lab', 'free', null, 8);

-- ───────────────────────── Profiles ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  handle text not null unique check (handle ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null,
  bio text not null default '',
  avatar_key text,
  role text not null default 'user' check (role in ('user','moderator','admin')),
  plan text not null default 'free' check (plan in ('free','pro','community')),
  verified boolean not null default false,
  suspended boolean not null default false,
  is_demo boolean not null default false,
  experience text,
  main_market text,
  trading_style text,
  currency text not null default 'EUR',
  timezone text not null default 'Europe/Rome',
  theme text not null default 'dark' check (theme in ('dark','light','system')),
  goal_category text,
  motivation text not null default '',
  vision jsonb not null default '{}',
  notif_prefs jsonb not null default '{}',
  profile_visible boolean not null default true,
  show_stats boolean not null default false,
  followers_count int not null default 0,
  following_count int not null default 0,
  onboarded_at timestamptz,
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare
  base text := left(regexp_replace(lower(coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1))), '[^a-z0-9]', '', 'g'), 16);
  h text;
begin
  if length(base) < 3 then base := 'trader'; end if;
  h := base;
  while exists (select 1 from profiles where handle = h) loop
    h := base || substr(replace(gen_random_uuid()::text,'-',''), 1, 5);
  end loop;
  insert into profiles (id, email, handle, display_name)
  values (new.id, new.email, h, left(coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1)), 40));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create function public.is_staff() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('admin','moderator') and not suspended)
$$;
create function public.is_active_member() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and not suspended)
$$;
create function public.plan_rank(p text) returns int language sql immutable as $$
  select case p when 'community' then 2 when 'pro' then 1 else 0 end
$$;
-- Server-side entitlement check: a feature must be enabled and, once plans are enforced, included in the plan.
create function public.entitled(feature text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select f.enabled and (not s.enforce_plans or plan_rank(p.plan) >= plan_rank(f.min_plan) or p.role = 'admin')
    from feature_flags f, app_settings s, profiles p where f.key = feature and p.id = auth.uid()
  ), false)
$$;

-- ───────────────────────── Journal ─────────────────────────
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  broker text not null default '',
  kind text not null default 'live' check (kind in ('live','demo','prop','paper')),
  currency text not null default 'EUR',
  initial_balance double precision not null check (initial_balance >= 0),
  archived boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.accounts (user_id);

create table public.strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text not null default '',
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.strategies (user_id);

create table public.trading_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  text text not null,
  active boolean not null default true,
  position int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.trading_rules (user_id);

create table public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  strategy_id uuid references public.strategies(id) on delete set null,
  asset text not null,
  market text not null check (market in ('forex','crypto','stocks','indices','commodities')),
  side text not null check (side in ('long','short')),
  status text not null check (status in ('planned','open','closed','breakeven','cancelled')),
  entry_price double precision not null check (entry_price > 0),
  stop_loss double precision check (stop_loss > 0),          -- initial stop: the basis of R
  current_stop double precision check (current_stop > 0),    -- stop after break-even adjustments
  targets jsonb not null default '[]',                       -- [{price, percent}]
  exits jsonb not null default '[]',                         -- [{price, size, at, kind}]
  position_size double precision not null check (position_size > 0),
  contract_size double precision not null default 1 check (contract_size > 0),
  fx_rate double precision not null default 1 check (fx_rate > 0), -- quote currency -> account currency
  commission double precision not null default 0,
  fees double precision not null default 0,
  risk_percent double precision,
  entry_at timestamptz not null,
  exit_at timestamptz,
  session text not null check (session in ('asia','london','overlap','newyork','off')),
  tags jsonb not null default '[]',
  pre_analysis text not null default '',
  post_analysis text not null default '',
  notes text not null default '',
  lessons text not null default '',
  emotion_before text,
  emotion_after text,
  confidence int check (confidence between 1 and 5),
  followed_rules boolean,
  broken_rules jsonb not null default '[]',
  behaviors jsonb not null default '[]',
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.trades (user_id, entry_at desc);
create index on public.trades (account_id);

-- ───────────────────────── Backtesting ─────────────────────────
create table public.backtest_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text not null default '',
  asset text not null,
  market text not null,
  timeframe text not null,
  initial_balance double precision not null check (initial_balance > 0),
  risk_percent double precision not null check (risk_percent > 0 and risk_percent <= 100),
  compounding boolean not null default false,
  currency text not null default 'EUR',
  rules jsonb not null default '[]',
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.backtest_projects (user_id);

create table public.backtest_trades (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.backtest_projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  asset text not null,
  side text not null check (side in ('long','short')),
  entry_price double precision not null check (entry_price > 0),
  stop_loss double precision not null check (stop_loss > 0),
  take_profit double precision check (take_profit > 0),
  exit_price double precision not null check (exit_price > 0),
  risk_percent double precision,
  cost_r double precision not null default 0,                -- spread/commission in R
  opened_at timestamptz not null,
  closed_at timestamptz,
  session text not null default 'off',
  setup text not null default '',
  tags jsonb not null default '[]',
  notes text not null default '',
  source text not null default 'manual' check (source in ('manual','replay')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.backtest_trades (project_id, opened_at);

create table public.replay_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.backtest_projects(id) on delete cascade,
  asset text not null,
  timeframe text not null,
  provider text not null default 'demo',
  cursor_at timestamptz not null,
  drawings jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  unique (user_id, project_id, asset)
);

create table public.media (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  trade_id uuid references public.trades(id) on delete cascade,
  backtest_trade_id uuid references public.backtest_trades(id) on delete cascade,
  kind text not null check (kind in ('entry','exit','analysis','wallpaper')),
  file_key text not null,
  caption text not null default '',
  created_at timestamptz not null default now()
);
create index on public.media (user_id);
create index on public.media (trade_id);
create index on public.media (backtest_trade_id);

-- ───────────────────────── Goals & Vision ─────────────────────────
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null,
  title text not null,
  target_amount double precision not null check (target_amount > 0),
  currency text not null default 'EUR',
  deadline date,
  motivation text not null default '',
  completed_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.goals (user_id);
create table public.goal_entries (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount double precision not null check (amount <> 0),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index on public.goal_entries (goal_id);

create table public.wallpapers (
  id text primary key,
  category text not null,
  collection text not null default '',
  title text not null,
  subtitle text not null default '',
  file_url text not null,
  accent text not null default '#8a8f98',
  exclusive boolean not null default false,
  active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now()
);

-- ───────────────────────── Psychology ─────────────────────────
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  text text not null,
  position int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.checklist_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  checked int not null,
  total int not null check (total > 0),
  missed jsonb not null default '[]',
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.checklist_runs (user_id, created_at desc);
create table public.reflections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('daily','weekly')),
  day date not null,
  mood text,
  discipline int check (discipline between 1 and 5),
  went_well text not null default '',
  to_improve text not null default '',
  focus text not null default '',
  is_demo boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (user_id, kind, day)
);

-- ───────────────────────── Community ─────────────────────────
create table public.community_categories (
  slug text primary key check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  description text not null default '',
  staff_only boolean not null default false,
  premium boolean not null default false,
  active boolean not null default true,
  position int not null default 0
);
insert into public.community_categories (slug, name, description, staff_only, premium, position) values
 ('annunci', 'Annunci', 'Comunicazioni ufficiali del team NEXORA', true, false, 0),
 ('idee', 'Idee di mercato', 'Scenari operativi con livelli e condizioni di invalidazione', false, false, 1),
 ('analisi', 'Analisi tecnica', 'Struttura, livelli e letture di grafico', false, false, 2),
 ('formazione', 'Formazione', 'Contenuti educativi, metodo e gestione del rischio', false, false, 3),
 ('osservazioni', 'Osservazioni', 'Note di mercato, contesto macro e correlazioni', false, false, 4),
 ('psicologia', 'Mentalità', 'Disciplina, routine e revisione', false, false, 5),
 ('circle', 'Circle', 'Sala riservata ai membri Community Premium', false, true, 6);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  category text not null references public.community_categories(slug) on update cascade,
  title text not null default '',
  body text not null,
  asset text,
  market text,
  timeframe text,
  bias text check (bias in ('bullish','bearish','neutral')),
  entry double precision,
  stop_loss double precision,
  take_profit double precision,
  invalidation text not null default '',
  educational text not null default '',
  images jsonb not null default '[]',
  tags jsonb not null default '[]',
  pinned boolean not null default false,
  hidden boolean not null default false,
  likes_count int not null default 0,
  comments_count int not null default 0,
  is_demo boolean not null default false,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.posts (created_at desc);
create index on public.posts (author_id);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  parent_id uuid references public.comments(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  hidden boolean not null default false,
  is_demo boolean not null default false,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.comments (post_id, created_at);
create table public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table public.bookmarks (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followee_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  comment_id uuid references public.comments(id) on delete cascade,
  reason text not null,
  details text not null default '',
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (comment_id is null))
);
create unique index on public.reports (reporter_id, post_id) where post_id is not null;
create unique index on public.reports (reporter_id, comment_id) where comment_id is not null;

create function public.bump_counts() returns trigger language plpgsql security definer set search_path = public as $$
declare d int := case tg_op when 'INSERT' then 1 else -1 end; r record;
begin
  if tg_op = 'INSERT' then r := new; else r := old; end if;
  if tg_table_name = 'post_likes' then update posts set likes_count = likes_count + d where id = r.post_id;
  elsif tg_table_name = 'comments' then update posts set comments_count = comments_count + d where id = r.post_id;
  elsif tg_table_name = 'follows' then
    update profiles set followers_count = followers_count + d where id = r.followee_id;
    update profiles set following_count = following_count + d where id = r.follower_id;
  end if;
  return null;
end $$;
create trigger likes_count after insert or delete on public.post_likes for each row execute function public.bump_counts();
create trigger comments_count after insert or delete on public.comments for each row execute function public.bump_counts();
create trigger follows_count after insert or delete on public.follows for each row execute function public.bump_counts();

-- ───────────────────────── Notifications, admin ─────────────────────────
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete cascade,
  type text not null check (type in ('like','comment','reply','follow','goal','journal','backtest','announcement','moderation')),
  title text not null,
  body text not null default '',
  href text not null default '',
  dedupe text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);
create unique index on public.notifications (user_id, dedupe) where dedupe is not null;

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles(id) on delete set null,
  title text not null,
  body text not null,
  post_id uuid references public.posts(id) on delete set null,
  recipients int not null default 0,
  created_at timestamptz not null default now()
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.audit_logs (created_at desc);
create table public.plan_interest (
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan text not null check (plan in ('pro','community')),
  created_at timestamptz not null default now(),
  primary key (user_id, plan)
);

-- Public card of a member: the only way other users can read profile data.
create view public.member_cards as
  select id, handle, display_name, avatar_key, role, verified, is_demo, suspended, profile_visible, created_at,
    followers_count, following_count,
    case when profile_visible then bio else '' end as bio,
    case when profile_visible then main_market end as main_market,
    case when profile_visible then trading_style end as trading_style,
    case when profile_visible then experience end as experience
  from public.profiles;

-- ───────────────────────── Row Level Security ─────────────────────────
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on public.member_cards from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.member_cards to authenticated;

-- Private tables: the owner does everything, nobody else sees anything.
do $$ declare t text; begin
  foreach t in array array['accounts','strategies','trading_rules','trades','backtest_projects','backtest_trades','replay_sessions',
    'media','goals','goal_entries','checklist_items','checklist_runs','reflections'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;
-- Child rows must point to a parent owned by the same user.
create policy own_account on public.trades as restrictive for all to authenticated using (true)
  with check (exists (select 1 from public.accounts a where a.id = account_id and a.user_id = (select auth.uid()))
    and (strategy_id is null or exists (select 1 from public.strategies s where s.id = strategy_id and s.user_id = (select auth.uid()))));
create policy own_project on public.backtest_trades as restrictive for all to authenticated using (true)
  with check (exists (select 1 from public.backtest_projects p where p.id = project_id and p.user_id = (select auth.uid())));
create policy own_replay on public.replay_sessions as restrictive for all to authenticated using (true)
  with check (project_id is null or exists (select 1 from public.backtest_projects p where p.id = project_id and p.user_id = (select auth.uid())));
create policy own_goal on public.goal_entries as restrictive for all to authenticated using (true)
  with check (exists (select 1 from public.goals g where g.id = goal_id and g.user_id = (select auth.uid())));
create policy own_media on public.media as restrictive for all to authenticated using (true)
  with check ((trade_id is null or exists (select 1 from public.trades t where t.id = trade_id and t.user_id = (select auth.uid())))
    and (backtest_trade_id is null or exists (select 1 from public.backtest_trades t where t.id = backtest_trade_id and t.user_id = (select auth.uid()))));

-- Profiles: read and edit your own, never role, plan, verification or suspension.
grant select on public.profiles to authenticated;
grant update (handle, display_name, bio, avatar_key, experience, main_market, trading_style, currency, timezone, theme, goal_category,
  motivation, vision, notif_prefs, profile_visible, show_stats, onboarded_at) on public.profiles to authenticated;
create policy self_read on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy self_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Shared configuration: read only.
grant select on public.app_settings, public.feature_flags, public.wallpapers, public.community_categories to authenticated;
create policy read_all on public.app_settings for select to authenticated using (true);
create policy read_all on public.feature_flags for select to authenticated using (true);
create policy read_all on public.wallpapers for select to authenticated using (true);
create policy read_all on public.community_categories for select to authenticated using (true);

-- Community.
create function public.can_see_category(c text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from community_categories k where k.slug = c and (not k.premium or entitled('community_premium')))
$$;
create function public.can_post_in(c text) returns boolean language sql stable security definer set search_path = public as $$
  select is_active_member() and exists (
    select 1 from community_categories k where k.slug = c and k.active
      and (is_staff() or (not k.staff_only and entitled('community_posting') and (not k.premium or entitled('community_premium')))))
$$;
grant select, delete on public.posts to authenticated;
grant insert (author_id, category, title, body, asset, market, timeframe, bias, entry, stop_loss, take_profit, invalidation, educational, images, tags) on public.posts to authenticated;
grant update (category, title, body, asset, market, timeframe, bias, entry, stop_loss, take_profit, invalidation, educational, images, tags, edited_at) on public.posts to authenticated;
create policy read_posts on public.posts for select to authenticated using ((not hidden or author_id = (select auth.uid()) or is_staff()) and can_see_category(category));
create policy create_posts on public.posts for insert to authenticated with check (author_id = (select auth.uid()) and can_post_in(category));
create policy edit_posts on public.posts for update to authenticated using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()) and can_post_in(category));
create policy delete_posts on public.posts for delete to authenticated using (author_id = (select auth.uid()));

grant select, delete on public.comments to authenticated;
grant insert (post_id, parent_id, author_id, body) on public.comments to authenticated;
grant update (body, edited_at) on public.comments to authenticated;
create policy read_comments on public.comments for select to authenticated using (exists (select 1 from public.posts p where p.id = post_id));
create policy create_comments on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()) and is_active_member() and exists (select 1 from public.posts p where p.id = post_id));
create policy edit_comments on public.comments for update to authenticated using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy delete_comments on public.comments for delete to authenticated using (author_id = (select auth.uid()));

grant select, insert, delete on public.post_likes, public.bookmarks to authenticated;
create policy own_likes on public.post_likes for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.posts p where p.id = post_id));
create policy own_bookmarks on public.bookmarks for all to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.posts p where p.id = post_id));

grant select, insert, delete on public.follows to authenticated;
create policy read_follows on public.follows for select to authenticated using (true);
create policy create_follows on public.follows for insert to authenticated with check (follower_id = (select auth.uid()));
create policy delete_follows on public.follows for delete to authenticated using (follower_id = (select auth.uid()));

grant select on public.reports to authenticated;
grant insert (reporter_id, post_id, comment_id, reason, details) on public.reports to authenticated;
create policy own_reports on public.reports for select to authenticated using (reporter_id = (select auth.uid()));
create policy create_reports on public.reports for insert to authenticated with check (reporter_id = (select auth.uid()) and is_active_member());

grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy own_notifications on public.notifications for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, delete on public.plan_interest to authenticated;
create policy own_interest on public.plan_interest for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- announcements and audit_logs have no policy: only the server, after an admin check, can touch them.
`,"../../supabase/migrations/0002_wallpapers.sql":`-- Original renders made for NEXORA (scripts/wallpapers). Brand names only describe the inspiration.
insert into public.wallpapers (id, category, collection, title, subtitle, file_url, accent, exclusive, position) values
 ('coupe-posteriore', 'supercar', 'Porsche', 'Coupé a motore posteriore', 'Tre quarti posteriore, luce radente', '/nexora-app/wallpapers/coupe-posteriore.webp', '#c9ced6', false, 1),
 ('coupe-posteriore-b', 'supercar', 'Porsche', 'Profilo della coupé', 'La linea del tetto, senza interruzioni', '/nexora-app/wallpapers/coupe-posteriore-b.webp', '#c9ced6', false, 2),
 ('cuneo', 'supercar', 'Lamborghini', 'Berlinetta a cuneo', 'Tre quarti anteriore', '/nexora-app/wallpapers/cuneo.webp', '#b8a46a', false, 3),
 ('cuneo-b', 'supercar', 'Lamborghini', 'Profilo a cuneo', 'Spigoli e volumi bassi', '/nexora-app/wallpapers/cuneo-b.webp', '#b8a46a', true, 4),
 ('berlinetta', 'supercar', 'Ferrari', 'Berlinetta rossa', 'Profilo in studio', '/nexora-app/wallpapers/berlinetta.webp', '#b4483f', false, 5),
 ('berlinetta-b', 'supercar', 'Ferrari', 'Berlinetta, coda', 'Quattro luci tonde nel buio', '/nexora-app/wallpapers/berlinetta-b.webp', '#b4483f', true, 6),
 ('carbonio', 'supercar', 'McLaren', 'Monoscocca in carbonio', 'Tre quarti posteriore', '/nexora-app/wallpapers/carbonio.webp', '#c0713a', false, 7),
 ('carbonio-b', 'supercar', 'McLaren', 'Monoscocca, frontale', 'Firma luminosa a gancio', '/nexora-app/wallpapers/carbonio-b.webp', '#c0713a', true, 8),
 ('gran-turismo', 'supercar', 'Mercedes-AMG', 'Gran turismo a cofano lungo', 'Tre quarti anteriore', '/nexora-app/wallpapers/gran-turismo.webp', '#9fb0c4', false, 9),
 ('gran-turismo-b', 'supercar', 'Mercedes-AMG', 'Gran turismo, coda', 'Lama rossa sul cofano corto', '/nexora-app/wallpapers/gran-turismo-b.webp', '#9fb0c4', false, 10),
 ('sportiva-m', 'supercar', 'BMW M', 'Coupé sportiva blu notte', 'Profilo in studio', '/nexora-app/wallpapers/sportiva-m.webp', '#6b8fc0', false, 11),
 ('sportiva-m-b', 'supercar', 'BMW M', 'Coupé sportiva, frontale', 'Doppia luce, assetto basso', '/nexora-app/wallpapers/sportiva-m-b.webp', '#6b8fc0', false, 12),
 ('avant', 'supercar', 'Audi RS', 'Wagon ad alte prestazioni', 'Tre quarti posteriore', '/nexora-app/wallpapers/avant.webp', '#a9b0b6', false, 13),
 ('avant-b', 'supercar', 'Audi RS', 'Wagon, profilo', 'Passaruota larghi, tetto teso', '/nexora-app/wallpapers/avant-b.webp', '#a9b0b6', false, 14),
 ('classica', 'supercar', 'Sportive classiche', 'Granturismo d''epoca', 'Profilo anni Sessanta', '/nexora-app/wallpapers/classica.webp', '#b9bcc0', false, 15),
 ('classica-b', 'supercar', 'Sportive classiche', 'Granturismo d''epoca, coda', 'Fanali tondi, fianchi morbidi', '/nexora-app/wallpapers/classica-b.webp', '#b9bcc0', true, 16),
 ('oceano', 'lusso', '', 'Yacht all''imbrunire', 'Un ponte illuminato sull''orizzonte', '/nexora-app/wallpapers/oceano.webp', '#d59a68', false, 20),
 ('quota', 'viaggi', '', 'Sopra le nuvole', 'L''ultima luce dal finestrino', '/nexora-app/wallpapers/quota.webp', '#d59a78', false, 21),
 ('vetta', 'viaggi', '', 'Lago in quota', 'Pareti di roccia al crepuscolo', '/nexora-app/wallpapers/vetta.webp', '#8ba3bd', false, 22),
 ('villa', 'immobili', '', 'Villa sull''acqua', 'Vetrate accese di sera', '/nexora-app/wallpapers/villa.webp', '#dda35f', false, 23),
 ('citta', 'immobili', '', 'Skyline sulla baia', 'La città dopo la chiusura dei mercati', '/nexora-app/wallpapers/citta.webp', '#d0b48c', false, 24),
 ('strada', 'liberta', '', 'Strada aperta', 'Rettilineo verso le montagne', '/nexora-app/wallpapers/strada.webp', '#c39074', false, 25),
 ('casa', 'famiglia', '', 'Casa nella neve', 'Le finestre accese che aspettano', '/nexora-app/wallpapers/casa.webp', '#e0a462', false, 26),
 ('alba', 'crescita', '', 'Prima dell''alba', 'Creste in controluce, il giorno davanti', '/nexora-app/wallpapers/alba.webp', '#d49a80', false, 27);
`,"../../supabase/migrations/0003_cars.sql":`-- Real cars photographed by Wikimedia Commons contributors, cut out and set on a black or a white studio.
-- file_url is the dark-theme image, file_url_light the light-theme one. Credits are required by the licences: keep them visible.
alter table public.wallpapers add column file_url_light text, add column credit text, add column license text, add column license_url text, add column source_url text;
-- Members who had chosen one of the previous scenes keep an equivalent car.
create temp table remap (a text, b text) on commit drop;
insert into remap values ('coupe-posteriore','porsche-gt3'), ('coupe-posteriore-b','porsche-carrera'), ('cuneo','revuelto'), ('cuneo-b','revuelto-b'), ('berlinetta','ferrari-sf90'), ('berlinetta-b','ferrari-sf90'), ('carbonio','mclaren-720s'), ('carbonio-b','mclaren-720s'), ('gran-turismo','amg-gt'), ('gran-turismo-b','amg-gt-b'), ('sportiva-m','bmw-m4'), ('sportiva-m-b','bmw-m4'), ('avant','audi-rs6'), ('avant-b','audi-rs6'), ('classica','urus'), ('classica-b','urus');
update public.profiles p set vision = jsonb_set(vision, '{vision}', to_jsonb(r.b)) from remap r where p.vision ->> 'vision' = r.a;
update public.profiles p set vision = jsonb_set(vision, '{dashboard}', to_jsonb(r.b)) from remap r where p.vision ->> 'dashboard' = r.a;
update public.profiles p set vision = jsonb_set(vision, '{favorites}', (select coalesce(jsonb_agg(distinct coalesce(r.b, f)), '[]') from jsonb_array_elements_text(p.vision -> 'favorites') f left join remap r on r.a = f)) where jsonb_typeof(vision -> 'favorites') = 'array';
delete from public.wallpapers where id in (select a from remap);
insert into public.wallpapers (id, category, collection, title, subtitle, file_url, file_url_light, accent, exclusive, position, credit, license, license_url, source_url) values
 ('urus', 'supercar', 'Lamborghini', 'Lamborghini Urus', 'Tre quarti anteriore, grigio', '/nexora-app/wallpapers/urus.webp', '/nexora-app/wallpapers/urus-light.webp', '#8f98a3', false, 1, 'Norbert Aepli, Switzerland (User:Noebu)', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0', 'https://commons.wikimedia.org/wiki/File:2018-03-06_Geneva_Motor_Show_2226.JPG'),
 ('urus-b', 'supercar', 'Lamborghini', 'Lamborghini Urus gialla', 'Tre quarti posteriore', '/nexora-app/wallpapers/urus-b.webp', '/nexora-app/wallpapers/urus-b-light.webp', '#f2b81c', false, 2, 'Norbert Aepli, Switzerland (User:Noebu)', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0', 'https://commons.wikimedia.org/wiki/File:2018-03-06_Geneva_Motor_Show_2251.JPG'),
 ('revuelto', 'supercar', 'Lamborghini', 'Lamborghini Revuelto', 'Arancio, tre quarti anteriore', '/nexora-app/wallpapers/revuelto.webp', '/nexora-app/wallpapers/revuelto-light.webp', '#ff5a1c', false, 3, 'MrWalkr', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:2023_Lamborghini_Revuelto.jpg'),
 ('revuelto-b', 'supercar', 'Lamborghini', 'Lamborghini Revuelto gialla', 'Profilo completo', '/nexora-app/wallpapers/revuelto-b.webp', '/nexora-app/wallpapers/revuelto-b-light.webp', '#f4d000', true, 4, 'Charles from Port Chester, New York', 'CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0', 'https://commons.wikimedia.org/wiki/File:Lamborghini_Revuelto_(2024)_(53621749676).jpg'),
 ('huracan', 'supercar', 'Lamborghini', 'Lamborghini Huracán', 'Versione elaborata, profilo', '/nexora-app/wallpapers/huracan.webp', '/nexora-app/wallpapers/huracan-light.webp', '#c9d2da', false, 5, 'Norbert Aepli, Switzerland (User:Noebu)', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0', 'https://commons.wikimedia.org/wiki/File:2015-03-03_Geneva_Motor_Show_3636.JPG'),
 ('porsche-gt3', 'supercar', 'Porsche', 'Porsche 911 GT3', 'Bianca, tre quarti anteriore', '/nexora-app/wallpapers/porsche-gt3.webp', '/nexora-app/wallpapers/porsche-gt3-light.webp', '#e6e9ee', false, 6, 'Alexander Migl', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:Porsche_992_GT3_1X7A0323.jpg'),
 ('porsche-carrera', 'supercar', 'Porsche', 'Porsche 911 Carrera S Cabriolet', 'Rossa, tre quarti anteriore', '/nexora-app/wallpapers/porsche-carrera.webp', '/nexora-app/wallpapers/porsche-carrera-light.webp', '#e01e43', false, 7, 'Vauxford', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:2020_Porsche_911_Carrera_S_Automatic_Convertible_3.0_Front.jpg'),
 ('amg-gt', 'supercar', 'Mercedes-AMG', 'Mercedes-AMG GT R', 'Verde, tre quarti anteriore', '/nexora-app/wallpapers/amg-gt.webp', '/nexora-app/wallpapers/amg-gt-light.webp', '#4d9c4e', false, 8, 'Alexander-93', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:Mercedes-AMG_C190_GT_R_IMG_7304.jpg'),
 ('amg-gt-b', 'supercar', 'Mercedes-AMG', 'Mercedes-AMG GT R Roadster', 'Blu opaco', '/nexora-app/wallpapers/amg-gt-b.webp', '/nexora-app/wallpapers/amg-gt-b-light.webp', '#2b3f9e', true, 9, 'Matti Blume', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:AMG_GT_R_Roadster,_GIMS_2019,_Le_Grand-Saconnex_(GIMS0598).jpg'),
 ('classe-g', 'supercar', 'Mercedes-AMG', 'Mercedes-AMG G 63', 'Classe G nera, tre quarti anteriore', '/nexora-app/wallpapers/classe-g.webp', '/nexora-app/wallpapers/classe-g-light.webp', '#3b3f45', false, 10, 'Mircea Ioan', 'CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0', 'https://commons.wikimedia.org/wiki/File:2020-01-19_Black_Mercedes_G63_AMG_(49774824142).jpg'),
 ('classe-g-b', 'supercar', 'Mercedes-AMG', 'Mercedes-AMG G 63, profilo', 'Classe G con ruota posteriore a vista', '/nexora-app/wallpapers/classe-g-b.webp', '/nexora-app/wallpapers/classe-g-b-light.webp', '#3b4a55', false, 11, 'Matti Blume', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:Daimler_press_conference,_GIMS_2018,_Le_Grand-Saconnex_(1X7A0540).jpg'),
 ('ferrari-sf90', 'supercar', 'Ferrari', 'Ferrari SF90 Stradale', 'Gialla, tre quarti anteriore', '/nexora-app/wallpapers/ferrari-sf90.webp', '/nexora-app/wallpapers/ferrari-sf90-light.webp', '#f2c200', false, 12, 'Calreyn88', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0', 'https://commons.wikimedia.org/wiki/File:2021_Ferrari_SF90_Stradale_1.jpg'),
 ('mclaren-720s', 'supercar', 'McLaren', 'McLaren 720S', 'Grigia, tre quarti anteriore', '/nexora-app/wallpapers/mclaren-720s.webp', '/nexora-app/wallpapers/mclaren-720s-light.webp', '#7d8791', false, 13, 'Ermell', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:Maclaren_720S_PA280972-PSD.jpg'),
 ('audi-rs6', 'supercar', 'Audi RS', 'Audi RS 6 Avant', 'Blu scuro', '/nexora-app/wallpapers/audi-rs6.webp', '/nexora-app/wallpapers/audi-rs6-light.webp', '#2c3a6b', false, 14, 'Sestmedia', 'CC BY-SA 3.0 de', 'https://creativecommons.org/licenses/by-sa/3.0/de/deed.en', 'https://commons.wikimedia.org/wiki/File:Audi_rs6_c8_2020-1.jpg'),
 ('bmw-m4', 'supercar', 'BMW M', 'BMW M4 Competition', 'Verde, tre quarti anteriore', '/nexora-app/wallpapers/bmw-m4.webp', '/nexora-app/wallpapers/bmw-m4-light.webp', '#1f8a70', false, 15, 'Alexander Migl', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0', 'https://commons.wikimedia.org/wiki/File:BMW_M4_(G82)_IMG_5391.jpg');
-- The old default veil (45, then 15) hid the pictures: members who never moved the slider get the new default.
update public.profiles set vision = jsonb_set(vision, '{overlay}', '0') where vision ->> 'overlay' in ('45', '15');
`}),o=e=>e.replace(/^\/app\//,`../../`),s=e=>e.replace(/^\/data\/uploads\//,``),c={mkdirSync:()=>void 0,readdirSync:e=>Object.keys(a).filter(t=>t.startsWith(o(e)+`/`)).map(t=>t.slice(o(e).length+1)),readFileSync:e=>{let t=a[o(e)];if(t===void 0)throw Error(`Missing file ${e}`);return t},mkdir:async()=>void 0,writeFile:(e,t)=>d(s(e),t instanceof Blob?t:new Blob([new Uint8Array(t)])),readFile:async e=>{let t=await u(s(e));if(!t)throw Error(`ENOENT`);return new Uint8Array(await t.arrayBuffer())},rm:e=>f(s(e))},l={join:(...e)=>e.join(`/`).replace(/\/+/g,`/`),dirname:e=>e.slice(0,e.lastIndexOf(`/`))||`/`},t=e=>e,n=class{getStore(){}run(e,t){return t()}},r=class{#e=new Map;setMaxListeners(){return this}on(e,t){return(this.#e.get(e)??this.#e.set(e,new Set).get(e)).add(t),this}off(e,t){return this.#e.get(e)?.delete(t),this}emit(e,...t){return this.#e.get(e)?.forEach(e=>e(...t)),!0}},p={},m={supabase:!!(p.DATABASE_URL&&p.NEXT_PUBLIC_SUPABASE_URL&&p.NEXT_PUBLIC_SUPABASE_ANON_KEY&&p.SUPABASE_SERVICE_ROLE_KEY),demo:p.DEMO_MODE!==`off`,adminEmails:(p.ADMIN_EMAILS??``).toLowerCase().split(`,`).map(e=>e.trim()).filter(Boolean),appUrl:(p.APP_URL??`http://localhost:3100`).replace(/\/$/,``)},h=`/data`,g=globalThis,_=e=>e.map(e=>{let t={};for(let n in e)t[n]=e[n]instanceof Date?e[n].toISOString():typeof e[n]==`bigint`?Number(e[n]):e[n];return t}),v=e=>e?.map(e=>e===void 0?null:typeof e==`object`&&e&&!(e instanceof Date)?JSON.stringify(e):e);async function y(){let{PGlite:e}=await i(async()=>{let{PGlite:e}=await import(`./pglite-CJbKTx0i.js`);return{PGlite:e}},__vite__mapDeps([0,1,2,3,4]));c.mkdirSync(h,{recursive:!0});let t=await e.create(l.join(h,`pg`));await t.exec(`create schema if not exists nexora_meta; create table if not exists nexora_meta.migrations (name text primary key)`);let n=new Set((await t.query(`select name from nexora_meta.migrations`)).rows.map(e=>e.name)),r=l.join(process.cwd(),`supabase/migrations`),a=[[`bootstrap`,l.join(process.cwd(),`supabase/local/bootstrap.sql`)],...c.readdirSync(r).sort().map(e=>[e,l.join(r,e)])];for(let[e,r]of a)n.has(e)||await t.transaction(async t=>{await t.exec(c.readFileSync(r,`utf8`)),await t.query(`insert into nexora_meta.migrations values ($1)`,[e])});let o={tx:e=>t.transaction(t=>e(async(e,n)=>_((await t.query(e,v(n))).rows)))};if(m.demo&&!n.has(`demo-seed`)){let{seedDemo:e}=await i(async()=>{let{seedDemo:e}=await import(`./seed-DOkiBUqh.js`);return{seedDemo:e}},__vite__mapDeps([5,6,7,8,9,10,11,4]));await o.tx(async t=>{await e(t),await t(`insert into nexora_meta.migrations values ('demo-seed')`)})}return o}async function b(e){let{default:t}=await i(async()=>{let{default:e}=await import(`./remote-DqYpcyAk.js`);return{default:e}},__vite__mapDeps([12,13])),n=t(e,{prepare:!1,max:10});return{tx:e=>n.begin(t=>e(async(e,n)=>_(await t.unsafe(e,v(n)))))}}var x=new n;async function S(e){if(x.getStore())throw Error("Nested database transaction: pass the open `q` instead of calling asUser/asService again.");let t=(g.__nexoraDb??=(m.supabase?b({}.DATABASE_URL):y()).catch(e=>{throw g.__nexoraDb=void 0,e}),await g.__nexoraDb);return x.run(!0,()=>t.tx(e))}async function C(e,t){return S(async n=>(await n(`select set_config('request.jwt.claims', $1, true)`,[JSON.stringify({sub:e,role:`authenticated`})]),await n(`set local role authenticated`),t(n)))}async function w(e){return S(e)}var T=e=>{if(!/^[a-z_]+$/.test(e))throw Error(`bad identifier`);return e},E=e=>typeof e==`object`&&!!e&&!(e instanceof Date);async function D(e,t,n,r=`id`){let i=Object.keys(n).filter(e=>n[e]!==void 0);return(await e(`insert into ${T(t)} (${i.map(T).join(`,`)}) values (${i.map((e,t)=>`$${t+1}${E(n[e])?`::text::jsonb`:``}`).join(`,`)})${r?` returning ${r}`:``}`,i.map(e=>n[e])))[0]}async function O(e,t,n,r){let i=Object.keys(r).filter(e=>r[e]!==void 0);return i.length?(await e(`update ${T(t)} set ${i.map((e,t)=>`${T(e)} = $${t+2}${E(r[e])?`::text::jsonb`:``}`).join(`, `)} where id = $1 returning 1 as ok`,[n,...i.map(e=>r[e])])).length:1}var k=e();function A(e){return e instanceof Uint8Array||ArrayBuffer.isView(e)&&e.constructor.name===`Uint8Array`&&`BYTES_PER_ELEMENT`in e&&e.BYTES_PER_ELEMENT===1}var j=e=>e?`"${e}" `:``,M=(e,t)=>Object.prototype.hasOwnProperty.call(e,t);function N(e,t=``){if(typeof e!=`number`)throw TypeError(j(t)+`expected number, got `+typeof e);if(!Number.isSafeInteger(e)||e<0)throw RangeError(j(t)+`expected integer >= 0, got `+e);return e}function P(e,t=`outputLen`){if(N(e,t),e>=2**29)throw RangeError(j(t)+`expected fewer than 2^29 bytes`);return e}function F(e,t=``){if(typeof e!=`boolean`)throw TypeError(j(t)+`expected boolean, got type=`+typeof e);return e}function I(e,t,n=``){if(A(e)&&(t===void 0||e.length===t))return e;t!==void 0&&N(t,`length`);let r=A(e),i=t===void 0?``:` of length ${t}`,a=r?`length=${e.length}`:`type=${typeof e}`,o=j(n)+`expected Uint8Array`+i+`, got `+a;throw r?RangeError(o):TypeError(o)}var L=(e,t)=>{if(typeof e!=`object`||!e||Array.isArray(e)||Object.prototype.toString.call(e)!==`[object Object]`)throw TypeError(j(t===`object`?``:t)+`expected object, got type=`+typeof e)},R=(e,t)=>{if(L(e,t),ArrayBuffer.isView(e))throw TypeError(`"${t}" expected object, got ArrayBuffer view`);if(M(e,`__proto__`))throw TypeError(`"${t}.__proto__" is not allowed`)};function z(e,t=!0){if(t!==!0&&t!==!1)throw TypeError(`"checkFinished" expected boolean, got type=`+typeof t);if(e.destroyed)throw Error(`hash was destroyed`);if(t&&e.finished)throw Error(`digest() was already called`)}function ee(e,t){I(e,void 0,`output`);let n=t.outputLen;if(!(e.length>=n))throw RangeError(`"output" expected length >= `+n)}function B(...e){for(let t=0;t<e.length;t++)e[t].fill(0)}function V(e){return new DataView(e.buffer,e.byteOffset,e.byteLength)}function te(e){return e<<24&0xff000000|e<<8&0xff0000|e>>>8&65280|e>>>24&255}var ne=new Uint8Array(new Uint32Array([287454020]).buffer)[0]===68?e=>e:function(e){for(let t=0;t<e.length;t++)e[t]=te(e[t]);return e};function re(e){let t=globalThis;if(typeof t.scheduler?.yield==`function`){let n=t.scheduler.yield();return e&&n.catch(e),n}return new Promise(e=>t.setTimeout(e,0))}async function H(e,t,n,r){if(N(e,`iters`),N(t,`tick`),typeof n!=`function`)throw TypeError(`callback must be a function`);let i=Date.now();for(let a=0;a<e;a++){n(a);let e=Date.now()-i;e>=0&&e<t||(await re(r),i=Date.now())}}function U(e){if(typeof e!=`string`)throw TypeError(`string expected`);let t=new TextEncoder().encode(e);try{return new Uint8Array(t)}finally{B(t)}}function W(e,t=``){return typeof e==`string`?U(e):I(e,void 0,t)}function ie(e,t,n=`opts`,r=[]){R(e,`defaults`),t!==void 0&&R(t,n);let i=Object.assign(Object.create(null),e,t);if(t===void 0)return i;let a=Object.getPrototypeOf(t);if((a===Object.prototype||a===null)&&Object.getOwnPropertyNames(t).length===Object.keys(t).length)return i;for(let n of r.concat(Object.keys(e)))if(M(t,n))Object.prototype.propertyIsEnumerable.call(t,n)||(i[n]=t[n]);else if(n in t){for(let e=a;e!==null;e=Object.getPrototypeOf(e))if(M(e,n)){if(e===Object.prototype)break;throw TypeError(`"${n}" option must be an own property`)}}return i}function ae(e,t,n,r=!1){let i=Uint8Array.prototype,a=Object.getPrototypeOf,o=ArrayBuffer.isView,s=Object.prototype.hasOwnProperty,c=Object.getOwnPropertyDescriptor(a(i),Symbol.toStringTag).get;return Object.freeze(Object.assign((l,u)=>r&&u!==void 0||!o(l)||a(l)!==i||c.call(l)!==`Uint8Array`||s.call(l,`length`)||s.call(l,`buffer`)||s.call(l,`byteOffset`)||s.call(l,`byteLength`)||l.length>t?e(l,u):n(l,l.length),e))}function G(e,t){return function(e,t,n){let r=t(void 0);return e.outputLen=r.outputLen,e.blockLen=r.blockLen,e.canXOF=r.canXOF,e.create=e=>t(e),n&&Object.assign(e,n),Object.freeze(e)}((t,n)=>{let r=e(n);try{return r.update(t).digest()}catch(e){throw r.destroy(),e}},e,t)}var oe=class{blockLen;outputLen;canXOF=!1;padOffset;isLE;buffer;view;finished=!1;length=0;pos=0;destroyed=!1;constructor(e,t,n,r){N(e,`blockLen`),N(t,`outputLen`),N(n,`padOffset`),F(r,`isLE`),this.blockLen=e,this.outputLen=t,this.padOffset=n,this.isLE=r,this.buffer=new Uint8Array(e),this.view=V(this.buffer)}update(e){z(this),I(e);let{view:t,buffer:n,blockLen:r}=this,i=e.length,a=!1;for(let o=0;o<i;){let s=Math.min(r-this.pos,i-o);if(s===r){if(i-o<2*r&&e.byteLength-o>=r){n.set(i===r?e:e.subarray(o,o+r)),this.process(t,0),n.fill(0),o+=r,a=!0;continue}let s=V(e);for(;r<=i-o;o+=r)this.process(s,o);a=!0}else n.set(o===0&&s===i?e:e.subarray(o,o+s),this.pos),this.pos+=s,o+=s,this.pos===r&&(this.process(t,0),this.pos=0,a=!0)}return this.length+=e.length,a&&this.roundClean(),this}digestInto(e){z(this),ee(e,this),this.finished=!0;let{buffer:t,view:n,blockLen:r,isLE:i}=this,{pos:a}=this;t[a++]=128,t.fill(0,a),this.padOffset>r-a&&(this.process(n,0),t.fill(0)),function(e,t,n,r){let i=n/2**32|0,a=n>>>0;e.setUint32(t,r?a:i,r),e.setUint32(t+4,r?i:a,r)}(n,r-8,this.length*8,i),this.process(n,0),this.roundClean();let o=this.outputLen,s=o/4,c=this.get();if(o%4||s>c.length)throw Error(`invalid outputLen`);for(let t=0,n=0;t<s;t++,n+=4){let r=c[t];i?(e[n]=r,e[n+1]=r>>>8,e[n+2]=r>>>16,e[n+3]=r>>>24):(e[n]=r>>>24,e[n+1]=r>>>16,e[n+2]=r>>>8,e[n+3]=r)}}digest(){let{buffer:e,outputLen:t}=this;this.digestInto(e);let n=e.slice(0,t);return this.destroy(),n}_cloneIntoMeta(e){let{buffer:t,length:n,finished:r,destroyed:i,pos:a}=this;return e.destroyed=i,e.finished=r,e.length=n,e.pos=a,a&&e.buffer.set(t),e}clone(){return this._cloneInto()}};function K(e,t,n){let r=0;for(let n=2,i=0;i<e.length;n++){let a=2;for(;n%a;)a++;if(a===n){let a=t(n)%1*2**32|0;e[i++]=a,r=(r<<5)-r+a|0}}if(r!==n)throw Error(`invalid SHA2 constants`);return e}var q=K(new Uint32Array(8),Math.sqrt,-0x5a65adff),J=K(new Int32Array(64),Math.cbrt,-366505483),Y=new Int32Array(new ArrayBuffer(64)),X=!1;function se(e,t,n){e[t]=n>>>24,e[t+1]=n>>>16,e[t+2]=n>>>8,e[t+3]=n}var ce=new Int32Array(8);function Z(e,t){let n=e[0],r=e[1],i=e[2],a=e[3],o=e[4],s=e[5],c=e[6],l=e[7],u=0,d=0;for(let e=0;e<64;e+=2){let f=e&15,p=t[f];if(e>=16){let e=t[f+1&15],n=t[f+14&15];p=(p+((e>>>7|e<<25)^(e>>>18|e<<14)^e>>>3)|0)+(t[f+9&15]+((n>>>17|n<<15)^(n>>>19|n<<13)^n>>>10)|0)|0,t[f]=p}u=((l+J[e]|0)+p|0)+(c^o&(s^c))|0,u=u+((o>>>6|o<<26)^(o>>>11|o<<21)^(o>>>25|o<<7))|0,d=((n>>>2|n<<30)^(n>>>13|n<<19)^(n>>>22|n<<10))+(n&r^i&(n^r))|0,l=c,c=s,s=o,o=a+u|0,a=i,i=r,r=n,n=u+d|0;let m=e+1&15,h=t[m];if(e>=16){let e=t[m+1&15],n=t[m+14&15];h=(h+((e>>>7|e<<25)^(e>>>18|e<<14)^e>>>3)|0)+(t[m+9&15]+((n>>>17|n<<15)^(n>>>19|n<<13)^n>>>10)|0)|0,t[m]=h}u=((l+J[e+1]|0)+h|0)+(c^o&(s^c))|0,u=u+((o>>>6|o<<26)^(o>>>11|o<<21)^(o>>>25|o<<7))|0,d=((n>>>2|n<<30)^(n>>>13|n<<19)^(n>>>22|n<<10))+(n&r^i&(n^r))|0,l=c,c=s,s=o,o=a+u|0,a=i,i=r,r=n,n=u+d|0}e[0]=n+e[0]|0,e[1]=r+e[1]|0,e[2]=i+e[2]|0,e[3]=a+e[3]|0,e[4]=o+e[4]|0,e[5]=s+e[5]|0,e[6]=c+e[6]|0,e[7]=l+e[7]|0}function le(e,t,n,r,i,a){a.set(n);for(let n=0;;n+=64){let r=Math.min(64,Math.max(0,t-n)),o=0;for(;o+4<=r;o+=4){let t=n+o;i[o>>>2]=e[t]<<24|e[t+1]<<16|e[t+2]<<8|e[t+3]}for(let e=o>>>2;e<16;e++)i[e]=0;let s=0,c=24;for(;o<r;o++,c-=8)s|=e[n+o]<<c;t>=n&&r<64&&(i[o>>>2]=s|128<<c);let l=t-n<56;if(l&&(i[15]=t*8),Z(a,i),l)break}let o=new Uint8Array(r);for(let e=0;e<r;e+=4)se(o,e,a[e>>>2]);return o}var ue=class extends oe{S;constructor(e,t){super(64,e,8,!1);let n=new Int32Array(8);n.set(t),this.S=n}get(){return this.S}_cloneInto(e){return(e||=new this.constructor).S.set(this.S),this._cloneIntoMeta(e)}process(e,t){for(let n=0;n<16;n++,t+=4)Y[n]=e.getInt32(t,!1);Z(this.S,Y)}roundClean(){for(let e=0;e<16;e++)Y[e]=0}destroy(){this.destroyed=!0,this.buffer.fill(0);for(let e=0;e<8;e++)this.S[e]=0}},Q=class extends ue{constructor(){super(32,q)}},de=function(e,t){let n=e.outputLen;return ae(e,119,(e,r)=>function(e,t,n,r){let i=!X,a=i?Y:new Int32Array(16),o=i?ce:new Int32Array(8);i&&(X=!0);try{return le(e,t,n,r,a,o)}finally{for(let e=0;e<16;e++)a[e]=0;for(let e=0;e<8;e++)o[e]=0;i&&(X=!1)}}(e,r,t,n))}(G(()=>new Q,{oid:Uint8Array.from([6,9,96,134,72,1,101,3,4,2,1])}),q),et=class{oHash;iHash;blockLen;outputLen;canXOF=!1;finished=!1;destroyed=!1;constructor(e,t){if(function(e){if(typeof e!=`function`||typeof e.create!=`function`)throw TypeError(`expected hash wrapped by utils.createHasher`);if(Object.prototype.hasOwnProperty.call(e,`tupleMode`)&&e.tupleMode)throw TypeError(`expected a byte-stream hash`);if(N(e.outputLen),N(e.blockLen),e.outputLen<1||e.blockLen<1)throw Error(`hash blockLen / outputLen must be >= 1`)}(e),I(t,void 0,`key`),this.iHash=e.create(),typeof this.iHash.update!=`function`)throw Error(`expected Hash instance`);this.blockLen=this.iHash.blockLen,this.outputLen=this.iHash.outputLen;let n=this.blockLen,r=new Uint8Array(n),i,a;try{if(t.length>n){let n=e.create();try{i=new Uint8Array(P(n.outputLen)),n.update(t).digestInto(i)}finally{n.destroy()}}r.set(i??t);for(let e=0;e<r.length;e++)r[e]^=54;this.iHash.update(r),this.oHash=a=e.create();for(let e=0;e<r.length;e++)r[e]^=106;a.update(r)}catch(e){throw this.iHash.destroy(),a?.destroy(),e}finally{B(r),i&&B(i)}}update(e){return z(this),this.iHash.update(e),this}digestInto(e){z(this),ee(e,this),this.finished=!0;let t=e.subarray(0,this.outputLen);this.iHash.digestInto(t),this.oHash.update(t),this.oHash.digestInto(t),this.destroy()}digest(){return z(this),function(e){let t;try{return t=new Uint8Array(P(e.outputLen)),e.digestInto(t),t}catch(n){throw t&&B(t),e.destroy(),n}}(this)}_cloneInto(e){let t=e;e||=Object.create(Object.getPrototypeOf(this),{});let{oHash:n,iHash:r,finished:i,destroyed:a,blockLen:o,outputLen:s,canXOF:c}=this;return e=e,e.finished=i,e.destroyed=a,e.blockLen=o,e.outputLen=s,e.canXOF=c,e.oHash=n._cloneInto(t?.oHash),e.iHash=r._cloneInto(t?.iHash),e}clone(){return this._cloneInto()}destroy(){this.destroyed=!0,this.oHash.destroy(),this.iHash.destroy()}},tt=(()=>{let e=((e,t,n)=>function(e,t){try{return P(e.outputLen),e.update(t).digest()}catch(t){throw e.destroy(),t}}(new et(e,t),n));return e.create=(e,t)=>new et(e,t),e})(),nt=ne,rt=G(()=>new Q);function it(e,t,n,r){let i=W(e,`password`);try{let e=W(t,`salt`);try{let t=r??new Uint8Array(n),{iHash:a,oHash:o,outputLen:s}=tt.create(rt,i),c=new Uint8Array(s),l=new Uint8Array(4),u=V(l),d=a._cloneInto().update(e),f=o._cloneInto();a._cloneInto,o._cloneInto;for(let e=1,r=0;r<n;e++,r+=s){let n=t.subarray(r,r+s);u.setInt32(0,e,!1),d._cloneInto(f).update(l).digestInto(c),o._cloneInto(f).update(c).digestInto(c),n.set(c.subarray(0,n.length))}return a.destroy(),o.destroy(),d.destroy(),f.destroy(),B(c),t}finally{typeof t==`string`&&B(e)}}finally{typeof e==`string`&&B(i)}}var at=0x40000800;function $(e,t,n,r,i){let a=r,o=r+16*i,s=t+(2*i-1)*16,c=e[s],l=e[s+1],u=e[s+2],d=e[s+3],f=e[s+4],p=e[s+5],m=e[s+6],h=e[s+7],g=e[s+8],_=e[s+9],v=e[s+10],y=e[s+11],b=e[s+12],x=e[s+13],S=e[s+14],C=e[s+15];for(let r=0;r<2*i;r++){c^=e[t],l^=e[t+1],u^=e[t+2],d^=e[t+3],f^=e[t+4],p^=e[t+5],m^=e[t+6],h^=e[t+7],g^=e[t+8],_^=e[t+9],v^=e[t+10],y^=e[t+11],b^=e[t+12],x^=e[t+13],S^=e[t+14],C^=e[t+15],t+=16;let i=c,s=l,w=u,T=d,E=f,D=p,O=m,k=h,A=g,j=_,M=v,N=y,P=b,F=x,I=S,L=C;for(let e=0;e<4;e++){{let e=i+P|0;E^=e<<7|e>>>25}{let e=E+i|0;A^=e<<9|e>>>23}{let e=A+E|0;P^=e<<13|e>>>19}{let e=P+A|0;i^=e<<18|e>>>14}{let e=D+s|0;j^=e<<7|e>>>25}{let e=j+D|0;F^=e<<9|e>>>23}{let e=F+j|0;s^=e<<13|e>>>19}{let e=s+F|0;D^=e<<18|e>>>14}{let e=M+O|0;I^=e<<7|e>>>25}{let e=I+M|0;w^=e<<9|e>>>23}{let e=w+I|0;O^=e<<13|e>>>19}{let e=O+w|0;M^=e<<18|e>>>14}{let e=L+N|0;T^=e<<7|e>>>25}{let e=T+L|0;k^=e<<9|e>>>23}{let e=k+T|0;N^=e<<13|e>>>19}{let e=N+k|0;L^=e<<18|e>>>14}{let e=i+T|0;s^=e<<7|e>>>25}{let e=s+i|0;w^=e<<9|e>>>23}{let e=w+s|0;T^=e<<13|e>>>19}{let e=T+w|0;i^=e<<18|e>>>14}{let e=D+E|0;O^=e<<7|e>>>25}{let e=O+D|0;k^=e<<9|e>>>23}{let e=k+O|0;E^=e<<13|e>>>19}{let e=E+k|0;D^=e<<18|e>>>14}{let e=M+j|0;N^=e<<7|e>>>25}{let e=N+M|0;A^=e<<9|e>>>23}{let e=A+N|0;j^=e<<13|e>>>19}{let e=j+A|0;M^=e<<18|e>>>14}{let e=L+I|0;P^=e<<7|e>>>25}{let e=P+L|0;F^=e<<9|e>>>23}{let e=F+P|0;I^=e<<13|e>>>19}{let e=I+F|0;L^=e<<18|e>>>14}}let R=r&1?o:a;c=c+i|0,n[R]=c,l=l+s|0,n[R+1]=l,u=u+w|0,n[R+2]=u,d=d+T|0,n[R+3]=d,f=f+E|0,n[R+4]=f,p=p+D|0,n[R+5]=p,m=m+O|0,n[R+6]=m,h=h+k|0,n[R+7]=h,g=g+A|0,n[R+8]=g,_=_+j|0,n[R+9]=_,v=v+M|0,n[R+10]=v,y=y+N|0,n[R+11]=y,b=b+P|0,n[R+12]=b,x=x+F|0,n[R+13]=x,S=S+I|0,n[R+14]=S,C=C+L|0,n[R+15]=C,r&1?o+=16:a+=16}}async function ot(e,t,n){let{N:r,r:i,p:a,dkLen:o,blockSize32:s,V:c,B32:l,B:u,tmp:d,pwd:f,blockMixCb:p,asyncTick:m}=function(e,t,n){var r;let{N:i,r:a,p:o,dkLen:s,asyncTick:c,maxmem:l,onProgress:u}=ie({dkLen:32,asyncTick:10,maxmem:at},n,`opts`,[`N`,`r`,`p`,`onProgress`]);if(N(i,`N`),N(a,`r`),N(o,`p`),N(s,`dkLen`),N(c,`asyncTick`),N(l,`maxmem`),u!==void 0&&typeof u!=`function`)throw TypeError(`"onProgress" must be a function`);if(a<1)throw Error(`"r" expected integer >= 1`);let d=128*a,f=d/4,p=2**32;if(i<=1||i&i-1||i>p)throw Error(`"N" expected a power of 2, and 2^1 <= N <= 2^32`);if(o<1||o>(p-1)*32/d)throw Error(`"p" expected integer 1..((2^32 - 1) * 32) / (128 * r)`);if(s<1||s>(p-1)*32)throw RangeError(`"dkLen" expected integer 1..(2^32 - 1) * 32`);P(s,`dkLen`);let m=d*(i+o+1);if(m>l)throw RangeError(`"maxmem" limit was hit: memUsed(128*r*(N+p+1))=`+m+`, maxmem=`+l);if(s>l)throw RangeError(`"maxmem" limit was hit: dkLen=`+s+`, maxmem=`+l);let h=W(e,`password`);typeof t!=`string`&&I(t,void 0,`salt`);let g=typeof e==`string`?h:function(e){return Uint8Array.from(I(e))}(h),_,v,y;try{let e=new Uint8Array(d*o);_=e,it(g,t,e.length,e),v=new Int32Array(f*i),y=new Int32Array(f)}catch(e){throw B(g),_&&B(_),e}let b=(r=_,new Int32Array(r.buffer,r.byteOffset,Math.floor(r.byteLength/4))),x;if(u){let e=2*i*o,t=Math.max(Math.floor(e/1e4),1),n=0;x=()=>{if(n++,u&&(!(n%t)||n===e))try{u(n/e)}catch(e){throw B(_,v,y,g),e}}}return{N:i,r:a,p:o,dkLen:s,blockSize32:f,V:v,B32:b,B:_,tmp:y,pwd:g,blockMixCb:x,asyncTick:c}}(e,t,n),h=()=>B(u,c,d,f);nt(l);let g=r-1;for(let e=0;e<a;e++){let t=s*e;for(let e=0;e<s;e++)c[e]=l[t+e];let n=0;await H(r-1,m,()=>{$(c,n,c,n+=s,i),p&&p()},h),$(c,(r-1)*s,l,t,i),p&&p();let a=l,o=t,u=d,f=0;await H(r,m,()=>{let e=((a[o+s-16]&g)>>>0)*s;for(let t=0;t<s;t+=8){let n=o+t,r=e+t;a[n]^=c[r],a[n+1]^=c[r+1],a[n+2]^=c[r+2],a[n+3]^=c[r+3],a[n+4]^=c[r+4],a[n+5]^=c[r+5],a[n+6]^=c[r+6],a[n+7]^=c[r+7]}$(a,o,u,f,i);let t=a;a=u,u=t;let n=o;o=f,f=n,p&&p()},h)}return nt(l),function(e,t,n,r,i){try{return it(e,n,t)}finally{B(n,r,i,e)}}(f,o,u,c,d)}var st=e=>e.replace(/\+/g,`-`).replace(/\//g,`_`).replace(/=+$/,``),ct=()=>crypto.randomUUID();function lt(e){let t=k.Buffer.from(crypto.getRandomValues(new Uint8Array(e))),n=t.toString.bind(t);return t.toString=(e=>e===`base64url`?st(n(`base64`)):n(e)),t}var ut=e=>{let t=``,n={update:e=>(t+=e,n),digest:e=>k.Buffer.from(de(U(t))).toString(e)};return n},dt=async(e,t,n)=>k.Buffer.from(await ot(U(e),new Uint8Array(t),{N:16384,r:8,p:1,dkLen:n})),en=(e,t)=>{let n=e.length^t.length;for(let r=0;r<e.length;r++)n|=e[r]^t[r];return n===0};export{en as a,C as c,m as d,r as f,c as h,dt as i,D as l,t as m,lt as n,h as o,l as p,ct as r,w as s,ut as t,O as u};