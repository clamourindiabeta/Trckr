trckr schema vo.01.1



-- All-Year Personal Planner: FULL Supabase schema (v2 + Resources), PostgreSQL 15+.
-- Run ONCE, as a whole, on a NEW project. It is one transaction: any error rolls back everything.
-- Storage objects are never deleted from SQL. Deleted resource rows queue their object path,
-- and the resources-cleanup Edge Function removes the bytes through the Storage API.
-- Queued bytes count against the quota until that function confirms the deletion.
-- REQUIRED: a resource upload stays 'pending' until a server-side validation Edge Function checks
-- the bytes and calls finish_resource_upload() with the service role.
begin;
create extension if not exists pgcrypto;
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

create type priority_level as enum ('critical','high','normal','low');
create type todo_status as enum ('not_started','in_progress','done','cancelled');

-- ============================================================
-- PART 1: PLANNER
-- ============================================================

-- ---------- Profile ----------
create table profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text, avatar_path text, word_of_year text, annual_theme text,
  theme text not null default 'light' check (theme in ('light','dark','system')),
  custom_colours jsonb not null default '{}',
  timezone text not null default 'UTC', locale text not null default 'en-IN',
  currency char(3) not null default 'INR',
  week_start smallint not null default 1 check (week_start between 1 and 7),
  date_format text not null default 'DD/MM/YYYY',
  water_target int not null default 8 check (water_target > 0),
  steps_target int not null default 8000 check (steps_target > 0),
  sleep_target numeric(4,2) check (sleep_target between 0 and 24),
  sound_enabled boolean not null default false,
  reduced_motion boolean not null default false,
  default_priority priority_level not null default 'normal',
  default_calendar_view text not null default 'month',
  scene text not null default 'auto' check (scene in ('auto','morning','afternoon','evening','night')),
  dashboard_layout jsonb not null default '[]',
  notification_preferences jsonb not null default '{"push":false,"detailed_preview":false}',
  quiet_start time, quiet_end time,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  version int not null default 1
);

-- ---------- Goals, habits, tasks ----------
create table goals (
  title text not null check (length(trim(title)) > 0), description text, category text,
  start_date date, target_date date,
  target_value numeric not null check (target_value > 0),
  current_value numeric not null default 0 check (current_value >= 0),
  unit text, priority priority_level not null default 'normal',
  status text not null default 'active' check (status in ('active','completed','archived')),
  completion_date date,
  check (target_date is null or start_date is null or target_date >= start_date)
);
create table goal_milestones (
  goal_id uuid not null, title text not null, target_date date, done boolean not null default false
);
create table goal_progress_logs (
  goal_id uuid not null, value numeric not null, logged_at timestamptz not null default now()
);
create table habits (
  name text not null check (length(trim(name)) > 0), description text, category text,
  start_date date not null default current_date, end_date date,
  schedule_type text not null default 'daily' check (schedule_type in ('daily','weekdays','interval')),
  weekdays smallint[] not null default '{}', interval_days int check (interval_days > 0),
  priority priority_level not null default 'normal',
  status text not null default 'active' check (status in ('active','paused','archived')),
  target_count numeric check (target_count > 0), duration_minutes int check (duration_minutes > 0),
  goal_id uuid,
  check (end_date is null or end_date >= start_date),
  check (schedule_type <> 'weekdays' or (cardinality(weekdays) > 0 and weekdays <@ '{1,2,3,4,5,6,7}')),
  check (schedule_type <> 'interval' or interval_days is not null)
);
-- Schedule history, written by a trigger. Editing a habit must not rewrite past scores.
create table habit_schedules (
  habit_id uuid not null, effective_from date not null, anchor_date date not null,
  schedule_type text not null, weekdays smallint[] not null, interval_days int,
  unique (habit_id, effective_from)
);
create table habit_pauses (
  habit_id uuid not null, start_date date not null, end_date date,
  check (end_date is null or end_date >= start_date)
);
create table habit_logs (
  habit_id uuid not null, local_date date not null, done boolean not null default true,
  completed_at timestamptz, note text,
  unique (habit_id, local_date)
);
create table todos (
  title text not null check (length(trim(title)) > 0), notes text, category text,
  due_date date not null default current_date, original_due_date date,
  start_time time, duration_minutes int check (duration_minutes > 0),
  priority priority_level not null default 'normal',
  status todo_status not null default 'not_started',
  completed_at timestamptz, goal_id uuid, recurrence_rule text
);
create table todo_moves (
  todo_id uuid not null, from_date date not null, to_date date not null
);

-- ---------- Calendar ----------
create table calendar_events (
  title text not null check (length(trim(title)) > 0), description text, location text,
  kind text not null default 'event' check (kind in ('event','reminder','review','milestone')),
  starts_at timestamptz not null, ends_at timestamptz, timezone text not null,
  all_day boolean not null default false,
  recurrence_rule text, recurrence_until timestamptz,
  priority priority_level not null default 'normal',
  status text not null default 'planned' check (status in ('planned','done','cancelled','archived')),
  external_calendar_id text,
  -- A timed event needs an end; reminders, reviews and milestones may be a single moment.
  check (all_day or kind <> 'event' or ends_at is not null),
  check (ends_at is null or ends_at > starts_at or (all_day and ends_at = starts_at))
);
create table event_exceptions (
  event_id uuid not null, occurrence_at timestamptz not null,
  cancelled boolean not null default false,
  new_starts_at timestamptz, new_ends_at timestamptz, new_title text,
  unique (event_id, occurrence_at),
  check (new_ends_at is null or new_starts_at is null or new_ends_at > new_starts_at)
);
create table external_calendars (
  provider text not null, label text, read_only boolean not null default true,
  last_synced_at timestamptz, sync_status text
);

-- ---------- Journal, reviews, health ----------
create table days (
  local_date date not null, mood text, mood_intensity smallint check (mood_intensity between 1 and 5),
  journal_note text check (length(journal_note) <= 100000), tags text[] not null default '{}'
);
create table reviews (
  period_type text not null check (period_type in ('month','year')), period_start date not null,
  went_well text, difficult text, next_changes text, notes text, completed_at timestamptz
);
create table health_logs (
  local_date date not null, water_value numeric check (water_value >= 0),
  water_unit text not null default 'glass' check (water_unit in ('glass','ml')),
  sleep_hours numeric(4,2) check (sleep_hours between 0 and 24),
  steps int check (steps >= 0), meal_notes text, weight numeric check (weight > 0)
);
create table workouts (
  local_date date not null, workout_type text not null,
  duration_minutes int not null check (duration_minutes > 0)
);

-- ---------- Money ----------
create table money_transactions (
  local_date date not null default current_date, amount numeric(14,2) not null check (amount > 0),
  currency char(3) not null default 'INR', type text not null check (type in ('income','expense')),
  category text, note text, source text
);
create table savings (
  title text not null default 'Savings', target_amount numeric(14,2) not null check (target_amount > 0),
  currency char(3) not null default 'INR', target_date date, note text
);
create table savings_transactions (
  savings_id uuid not null, local_date date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  type text not null check (type in ('deposit','withdrawal')), note text
);

-- ---------- Life areas ----------
create table grocery_items (
  item text not null, quantity text, category text, done boolean not null default false, shopping_date date
);
create table content_posts (
  title text not null, platform text, publish_date date,
  status text not null default 'idea' check (status in ('idea','draft','ready','published','cancelled')),
  notes text, link text, asset_path text
);
create table vision_board_items (
  image_path text not null, caption text, alt_text text,
  pos_x real not null default 0, pos_y real not null default 0,
  width real not null default 240 check (width > 0), height real not null default 240 check (height > 0),
  goal_id uuid
);
create table ai_summaries (
  period_type text not null, period_start date not null, body text not null
);

-- ---------- Reminders and notifications ----------
create table reminders (
  item_type text not null check (item_type in ('todo','habit','event','review','custom')),
  item_id uuid, offset_minutes int not null default 0,
  local_time time,              -- habit reminders: time of day in the user's zone
  next_fire_at timestamptz, enabled boolean not null default true
);
create table notifications (
  item_type text not null, item_id uuid, title text not null, body text,
  scheduled_at timestamptz not null default now(), sent_at timestamptz, read_at timestamptz,
  channel text not null default 'in_app' check (channel in ('in_app','push','email')),
  status text not null default 'pending' check (status in ('pending','sent','failed','cancelled')),
  dedup_key text not null
);
create table device_subscriptions (
  device_label text, endpoint text not null unique, p256dh text not null, auth_key text not null,
  enabled boolean not null default true, last_seen_at timestamptz not null default now()
);

-- ---------- Common columns, RLS, grants, triggers ----------
create function touch_row() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); new.version := old.version + 1; return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['goals','goal_milestones','goal_progress_logs','habits','habit_schedules','habit_pauses',
    'habit_logs','todos','todo_moves','calendar_events','event_exceptions','external_calendars','days','reviews',
    'health_logs','workouts','money_transactions','savings','savings_transactions','grocery_items',
    'content_posts','vision_board_items','ai_summaries','reminders','notifications','device_subscriptions']
  loop
    execute format('alter table %I
      add column id uuid primary key default gen_random_uuid(),
      add column user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
      add column created_at timestamptz not null default now(),
      add column updated_at timestamptz not null default now(),
      add column deleted_at timestamptz,
      add column version int not null default 1,
      add unique (id, user_id)', t);
    execute format('create index on %I (user_id, updated_at)', t);
    execute format('create trigger touch before update on %I for each row execute function touch_row()', t);
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    -- Revoke first: default privileges may include TRUNCATE, which ignores RLS.
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on %I to authenticated, service_role', t);
  end loop;
end $$;

-- Added here because user_id only exists after the loop above.
alter table days add unique (user_id, local_date);
alter table health_logs add unique (user_id, local_date);
alter table reviews add unique (user_id, period_type, period_start);
alter table notifications add unique (user_id, dedup_key);

-- History tables are read-only to users.
revoke insert, update, delete on habit_schedules, todo_moves from authenticated;

-- Composite keys stop one user linking to another user's rows.
alter table goal_milestones add foreign key (goal_id,user_id) references goals(id,user_id) on delete cascade;
alter table goal_progress_logs add foreign key (goal_id,user_id) references goals(id,user_id) on delete cascade;
alter table habits add foreign key (goal_id,user_id) references goals(id,user_id) on delete set null (goal_id);
alter table todos add foreign key (goal_id,user_id) references goals(id,user_id) on delete set null (goal_id);
alter table vision_board_items add foreign key (goal_id,user_id) references goals(id,user_id) on delete set null (goal_id);
alter table habit_schedules add foreign key (habit_id,user_id) references habits(id,user_id) on delete cascade;
alter table habit_pauses add foreign key (habit_id,user_id) references habits(id,user_id) on delete cascade;
alter table habit_logs add foreign key (habit_id,user_id) references habits(id,user_id) on delete cascade;
alter table todo_moves add foreign key (todo_id,user_id) references todos(id,user_id) on delete cascade;
alter table event_exceptions add foreign key (event_id,user_id) references calendar_events(id,user_id) on delete cascade;
alter table savings_transactions add foreign key (savings_id,user_id) references savings(id,user_id) on delete cascade;

create index on goal_milestones (goal_id);
create index on goal_progress_logs (goal_id, logged_at);
create index on habit_pauses (habit_id);
create index on todo_moves (todo_id);
create index on savings_transactions (savings_id);
create index on todos (user_id, due_date) where deleted_at is null;
create index on habit_logs (user_id, local_date);
create index on calendar_events (user_id, starts_at) where deleted_at is null;
create unique index on calendar_events (user_id, external_calendar_id) where external_calendar_id is not null;
create index on money_transactions (user_id, local_date);
create index on workouts (user_id, local_date);
create index on reminders (next_fire_at) where enabled and deleted_at is null;
create index on todos using gin (to_tsvector('simple', title || ' ' || coalesce(notes,'')));
create index on calendar_events using gin (to_tsvector('simple', title || ' ' || coalesce(description,'')));
create index on days using gin (to_tsvector('simple', coalesce(journal_note,'')));

alter table profiles enable row level security;
create policy own_profile on profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on profiles from anon, authenticated;
grant select, insert, update on profiles to authenticated, service_role;
create trigger touch before update on profiles for each row execute function touch_row();

create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into profiles(user_id) values (new.id) on conflict do nothing; return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();
-- Profiles for accounts created before this script ran.
insert into profiles(user_id) select id from auth.users on conflict do nothing;

-- One invalid time zone would otherwise break the reminder job for every user.
create function check_timezone() returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone;
  end if;
  return new;
end $$;
create trigger valid_tz before insert or update of timezone on profiles for each row execute function check_timezone();
create trigger valid_tz before insert or update of timezone on calendar_events for each row execute function check_timezone();

-- ---------- Business rules ----------
create function user_today(uid uuid) returns date language sql stable set search_path = public as $$
  select (now() at time zone coalesce((select timezone from profiles where user_id = uid),'UTC'))::date $$;
create function my_today() returns date language sql stable set search_path = public as $$
  select user_today(auth.uid()) $$;

create function habit_due(h habits, d date) returns boolean language sql stable set search_path = public as $$
  select d >= h.start_date and (h.end_date is null or d <= h.end_date)
    and (h.deleted_at is null or d < (h.deleted_at at time zone
          coalesce((select timezone from profiles where user_id = h.user_id),'UTC'))::date)
    and coalesce((
      select case s.schedule_type
               when 'daily' then true
               when 'weekdays' then extract(isodow from d)::smallint = any(s.weekdays)
               else (d - s.anchor_date) % s.interval_days = 0 end
      from habit_schedules s where s.habit_id = h.id
      order by (s.effective_from <= d) desc,
               case when s.effective_from <= d then s.effective_from end desc, s.effective_from
      limit 1), false)
    and not exists (select 1 from habit_pauses p where p.habit_id = h.id and p.deleted_at is null
                    and d >= p.start_date and (p.end_date is null or d <= p.end_date)) $$;

create function record_schedule() returns trigger language plpgsql security definer set search_path = public as $$
declare eff date;
begin
  if tg_op = 'UPDATE' and new.start_date is distinct from old.start_date then
    update habit_schedules set effective_from = new.start_date, anchor_date = new.start_date
    where id = (select id from habit_schedules where habit_id = new.id order by effective_from limit 1)
      and not exists (select 1 from habit_schedules where habit_id = new.id
                      and effective_from = new.start_date);
  end if;
  if tg_op = 'INSERT' or (new.schedule_type, new.weekdays, new.interval_days)
       is distinct from (old.schedule_type, old.weekdays, old.interval_days) then
    eff := case when tg_op = 'INSERT' then new.start_date
                else greatest(user_today(new.user_id), new.start_date) end;
    insert into habit_schedules(habit_id, user_id, effective_from, anchor_date, schedule_type, weekdays, interval_days)
    values (new.id, new.user_id, eff, eff, new.schedule_type, new.weekdays, new.interval_days)
    on conflict (habit_id, effective_from) do update set schedule_type = excluded.schedule_type,
      weekdays = excluded.weekdays, interval_days = excluded.interval_days;
  end if;
  return new;
end $$;
create trigger schedule_history after insert or update of start_date, schedule_type, weekdays, interval_days
  on habits for each row execute function record_schedule();

create function check_habit_log() returns trigger language plpgsql set search_path = public as $$
declare h habits;
begin
  if not new.done then new.completed_at := null; return new; end if;
  new.completed_at := coalesce(new.completed_at, now());
  -- Already completed: allow note edits, delete, restore and repeat requests
  -- even if the habit's schedule has changed since.
  if tg_op = 'UPDATE' then
    if old.done and old.local_date = new.local_date and old.habit_id = new.habit_id then return new; end if;
  elsif exists (select 1 from habit_logs where habit_id = new.habit_id and local_date = new.local_date and done) then
    return new;
  end if;
  select * into h from habits where id = new.habit_id;
  if new.local_date > user_today(new.user_id) then raise exception 'Future habits cannot be completed'; end if;
  if not habit_due(h, new.local_date) then raise exception 'Habit is not scheduled on this date'; end if;
  return new;
end $$;
create trigger rules before insert or update on habit_logs for each row execute function check_habit_log();

create function archive_habit() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'archived' and old.status <> 'archived' and new.end_date is null then
    new.end_date := greatest(new.start_date, user_today(new.user_id) - 1);
  end if;
  return new;
end $$;
create trigger archive before update on habits for each row execute function archive_habit();

create function todo_rules() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.original_due_date := new.due_date;
  else new.original_due_date := old.original_due_date; end if;
  new.completed_at := case when new.status = 'done' then coalesce(new.completed_at, now()) end;
  return new;
end $$;
create trigger rules before insert or update on todos for each row execute function todo_rules();

create function record_todo_move() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into todo_moves(todo_id, user_id, from_date, to_date) values (new.id, new.user_id, old.due_date, new.due_date);
  return new;
end $$;
create trigger moved after update of due_date on todos for each row
  when (old.due_date is distinct from new.due_date) execute function record_todo_move();

create function goal_rules() returns trigger language plpgsql set search_path = public as $$
begin
  new.completion_date := case when new.current_value >= new.target_value or new.status = 'completed'
    then coalesce(new.completion_date, user_today(new.user_id)) end;
  return new;
end $$;
create trigger rules before insert or update on goals for each row execute function goal_rules();

create function log_goal_value() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.current_value is not distinct from old.current_value then return new; end if;
  end if;
  insert into goal_progress_logs(goal_id, user_id, value) values (new.id, new.user_id, new.current_value);
  return new;
end $$;
create trigger history after insert or update on goals for each row execute function log_goal_value();

create function stop_reminders() returns trigger language plpgsql set search_path = public as $$
declare j jsonb := to_jsonb(new); kind text := tg_argv[0];
begin
  if new.deleted_at is not null or j->>'status' in ('done','cancelled','archived') then
    update reminders set enabled = false where item_type = kind and item_id = new.id and enabled;
  end if;
  return new;
end $$;
create trigger stop_r after update on todos for each row execute function stop_reminders('todo');
create trigger stop_r after update on calendar_events for each row execute function stop_reminders('event');
create trigger stop_r after update on habits for each row execute function stop_reminders('habit');

-- ---------- Habit reminder scheduling ----------
create function next_habit_fire(p_habit uuid, p_time time) returns timestamptz
language sql stable set search_path = public as $$
  select x.at from habits h
  join profiles p on p.user_id = h.user_id
  cross join lateral generate_series(0, 400) n
  cross join lateral (select ((user_today(h.user_id) + n) + p_time) at time zone p.timezone as at) x
  where h.id = p_habit and h.status = 'active' and x.at > now() and habit_due(h, user_today(h.user_id) + n)
  order by n limit 1 $$;

create function schedule_habit_reminder() returns trigger language plpgsql set search_path = public as $$
begin
  if new.item_type = 'habit' and new.enabled and new.local_time is not null then
    new.next_fire_at := next_habit_fire(new.item_id, new.local_time);
  end if;
  return new;
end $$;
create trigger schedule before insert or update of item_type, item_id, local_time, enabled
  on reminders for each row execute function schedule_habit_reminder();

-- Recalculate when a schedule, pause or time zone changes.
create function refresh_habit_reminders() returns trigger language plpgsql set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  update reminders set enabled = enabled
  where item_type = 'habit' and user_id = new.user_id
    and (tg_table_name = 'profiles' or item_id = coalesce(j->>'habit_id', j->>'id')::uuid);
  return new;
end $$;
create trigger z_refresh after update of start_date, end_date, schedule_type, weekdays, interval_days, status
  on habits for each row execute function refresh_habit_reminders();
create trigger z_refresh after insert or update on habit_pauses for each row execute function refresh_habit_reminders();
create trigger z_refresh after update of timezone on profiles for each row execute function refresh_habit_reminders();

-- ---------- Calculations (always derived from records) ----------
create function daily_scores(p_from date, p_to date)
returns table(local_date date, planned int, done int, percentage numeric)
language sql stable set search_path = public as $$
  with d as (select g::date as day from generate_series(p_from, p_to, interval '1 day') g),
  items as (
    select d.day, coalesce(l.done,false) as ok from d
      join habits h on h.user_id = auth.uid() and habit_due(h, d.day)
      left join habit_logs l on l.habit_id = h.id and l.local_date = d.day and l.deleted_at is null
    union all
    select t.due_date, t.status = 'done' from todos t
      where t.user_id = auth.uid() and t.deleted_at is null and t.status <> 'cancelled'
        and t.due_date between p_from and p_to)
  select d.day, count(i.ok)::int, (count(*) filter (where i.ok))::int,
         round(100.0 * count(*) filter (where i.ok) / nullif(count(i.ok),0), 2)
  from d left join items i on i.day = d.day group by d.day order by d.day $$;

create function my_points()
returns table(points bigint, level bigint, to_next bigint) language sql stable set search_path = public as $$
  with p as (select
    10 * (select count(*) from habit_logs where user_id = auth.uid() and done and deleted_at is null)
  + 5 * (select count(*) from todos where user_id = auth.uid() and status = 'done' and deleted_at is null) as pts)
  select pts, 1 + pts / 500, 500 - pts % 500 from p $$;

create function my_streaks()
returns table(current_streak int, best_streak int) language sql stable set search_path = public as $$
  with bounds as (select least(
      coalesce((select min(start_date) from habits where user_id = auth.uid()), my_today()),
      coalesce((select min(due_date) from todos where user_id = auth.uid()), my_today())) as first_day),
  s as (select x.local_date, x.done * 5 >= x.planned * 4 as ok from bounds,
        daily_scores(bounds.first_day, my_today()) x
        where x.planned > 0 and not (x.local_date = my_today() and x.done * 5 < x.planned * 4)),
  g as (select ok, count(*) filter (where not ok) over (order by local_date) as grp from s),
  runs as (select grp, (count(*) filter (where ok))::int as len from g group by grp)
  select coalesce((select len from runs order by grp desc limit 1),0),
         coalesce((select max(len) from runs),0) $$;

create function success_rate(p_from date, p_to date) returns numeric
language sql stable set search_path = public as $$
  select round(avg(percentage),2) from daily_scores(p_from, least(p_to, my_today() - 1)) where planned > 0 $$;

-- Without a start date, a goal runs from 1 January of its target year.
create view goal_progress with (security_invoker = true) as
with g as (
  select goals.*, least(current_value / target_value * 100, 100) as pct,
    coalesce(start_date, date_trunc('year', coalesce(target_date, my_today()))::date) as s,
    coalesce(target_date, (date_trunc('year', coalesce(start_date, my_today()))
                           + interval '1 year - 1 day')::date) as e
  from goals where deleted_at is null)
select id, user_id, title, status, round(pct,2) as percentage, x.expected,
  case when pct >= 100 or status = 'completed' then 'done'
       when pct >= x.expected then 'on_track' else 'behind' end as health
from g cross join lateral (select round(100.0 *
  greatest(0, least(my_today() - s + 1, e - s + 1)) / greatest(e - s + 1, 1), 2) as expected) x;

create view money_balance with (security_invoker = true) as
select user_id, currency,
  coalesce(sum(amount) filter (where type='income'),0) as income,
  coalesce(sum(amount) filter (where type='expense'),0) as expense,
  sum(case type when 'income' then amount else -amount end) as balance
from money_transactions where deleted_at is null group by user_id, currency;

create view savings_progress with (security_invoker = true) as
select s.id, s.user_id, s.title, s.currency, s.target_amount, x.saved,
  greatest(0, least(100, round(x.saved / s.target_amount * 100, 2))) as percentage
from savings s cross join lateral (
  select coalesce(sum(case type when 'deposit' then amount else -amount end),0) as saved
  from savings_transactions t where t.savings_id = s.id and t.deleted_at is null) x
where s.deleted_at is null;

-- Dates are in the user's zone (all-day events keep their own). Recurrences are expanded by the app.
create view calendar_items with (security_invoker = true) as
select e.id, e.user_id, 'event' as item_type, e.title,
  (e.starts_at at time zone case when e.all_day then e.timezone else coalesce(p.timezone,'UTC') end)::date as local_date,
  e.starts_at, e.ends_at, e.priority::text as priority, e.status, e.recurrence_rule
  from calendar_events e left join profiles p on p.user_id = e.user_id where e.deleted_at is null
union all
select id, user_id, 'todo', title, due_date, null, null, priority::text, status::text, recurrence_rule
  from todos where deleted_at is null
union all
select m.id, m.user_id, 'milestone', m.title, m.target_date, null, null, null,
  case when m.done then 'done' else 'planned' end, null
  from goal_milestones m join goals g on g.id = m.goal_id and g.deleted_at is null
  where m.deleted_at is null and m.target_date is not null;

revoke all on goal_progress, money_balance, savings_progress, calendar_items from anon, authenticated;
grant select on goal_progress, money_balance, savings_progress, calendar_items to authenticated, service_role;

-- A browser shared by two accounts keeps one endpoint: move it to whoever signed in last.
create function register_device(p_endpoint text, p_p256dh text, p_auth_key text, p_label text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into device_subscriptions(user_id, endpoint, p256dh, auth_key, device_label)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth_key, p_label)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh,
    auth_key = excluded.auth_key, device_label = excluded.device_label,
    enabled = true, deleted_at = null, last_seen_at = now()
  returning id into v;
  return v;
end $$;
revoke execute on function register_device(text,text,text,text) from public, anon;
grant execute on function register_device(text,text,text,text) to authenticated;

-- Server only: a scheduled job calls this, then sends the returned rows.
-- Habit reminders reschedule themselves. For recurring events the server sets the next next_fire_at.
create function claim_due_reminders(p_limit int default 100) returns setof notifications
language sql security definer set search_path = public as $$
  with due as (
    select r.* from reminders r join profiles p using (user_id)
    where r.enabled and r.deleted_at is null and r.next_fire_at <= now()
      and not coalesce(case
            when p.quiet_start < p.quiet_end
              then (now() at time zone p.timezone)::time >= p.quiet_start and (now() at time zone p.timezone)::time < p.quiet_end
            when p.quiet_start > p.quiet_end
              then (now() at time zone p.timezone)::time >= p.quiet_start or (now() at time zone p.timezone)::time < p.quiet_end
          end, false)
    order by r.next_fire_at limit p_limit for update of r skip locked),
  advanced as (
    update reminders set enabled = (item_type = 'habit' and local_time is not null)
    where id in (select id from due))
  insert into notifications(user_id, item_type, item_id, title, channel, dedup_key)
  select d.user_id, d.item_type, d.item_id, 'You have a planner reminder', 'push', d.id || ':' || d.next_fire_at
  from due d
  where d.item_type <> 'habit' or exists (
    select 1 from habits h where h.id = d.item_id and h.user_id = d.user_id
      and habit_due(h, user_today(h.user_id))
      and not exists (select 1 from habit_logs l where l.habit_id = h.id and l.done and l.deleted_at is null
                      and l.local_date = user_today(h.user_id)))
  on conflict (user_id, dedup_key) do nothing
  returning * $$;
revoke execute on function claim_due_reminders(int) from public, anon, authenticated;
grant execute on function claim_due_reminders(int) to service_role;

-- ---------- Public website content (the only indexable data) ----------
create table public_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null, meta_description text check (length(meta_description) <= 160),
  body text not null, og_image_url text, canonical_url text,
  published_at timestamptz, updated_at timestamptz not null default now()
);
create function touch_updated() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
create trigger touch before update on public_pages for each row execute function touch_updated();
alter table public_pages enable row level security;
create policy read_published on public_pages for select to anon, authenticated using (published_at <= now());
revoke all on public_pages from anon, authenticated;
grant select on public_pages to anon, authenticated;
grant all on public_pages to service_role;

-- ---------- Private image storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('planner','planner', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy planner_files on storage.objects for all to authenticated
  using (bucket_id = 'planner' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'planner' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ============================================================
-- PART 2: RESOURCES (personal file manager)
-- ============================================================

-- ---------- Allowed formats ----------
-- SVG can carry scripts: the frontend must offer it as a download, never render it inline.
create table public.resource_file_types (
  extension text primary key check (extension ~ '^[a-z0-9]{1,10}$'),
  mime_type text not null,
  kind text not null check (kind in ('document','image','video','audio','spreadsheet','presentation','archive','other')),
  unique (extension, mime_type)
);
insert into public.resource_file_types (extension, mime_type, kind) values
  ('pdf','application/pdf','document'),
  ('docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document','document'),
  ('txt','text/plain','document'),
  ('jpg','image/jpeg','image'), ('jpeg','image/jpeg','image'), ('png','image/png','image'),
  ('webp','image/webp','image'), ('svg','image/svg+xml','image'),
  ('mp4','video/mp4','video'), ('mov','video/quicktime','video'), ('webm','video/webm','video'),
  ('mp3','audio/mpeg','audio'), ('wav','audio/wav','audio'), ('m4a','audio/mp4','audio'),
  ('xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','spreadsheet'),
  ('csv','text/csv','spreadsheet'),
  ('pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation','presentation'),
  ('zip','application/zip','archive');

-- ---------- Tables ----------
create table public.resource_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  parent_id uuid,
  name text not null check (length(name) between 1 and 255 and name = btrim(name)
                            and name !~ '[/\\[:cntrl:]]' and name not in ('.','..')),
  icon text check (length(icon) <= 50),
  color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order double precision not null default 0,
  deleted_at timestamptz,
  trash_batch uuid,           -- items trashed by one action share a batch
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  version int not null default 1,
  unique (id, user_id),
  foreign key (parent_id, user_id) references public.resource_folders(id, user_id) on delete cascade,
  check (parent_id is distinct from id),
  check ((deleted_at is null) = (trash_batch is null))
);

create table public.resource_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  folder_id uuid,
  name text not null check (length(name) between 1 and 255 and name = btrim(name)
                            and name !~ '[/\\[:cntrl:]]'),
  extension text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null unique,   -- <user_id>/<random uuid>; never changes on rename or move
  upload_request text not null,        -- fingerprint of the original upload, to check retries
  status text not null default 'pending' check (status in ('pending','ready')),
  description text check (length(description) <= 5000),
  tags text[] not null default '{}' check (cardinality(tags) <= 30),
  is_favorite boolean not null default false,
  uploaded_at timestamptz,
  last_opened_at timestamptz,
  deleted_at timestamptz,
  trash_batch uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  version int not null default 1,
  unique (id, user_id),
  foreign key (extension, mime_type) references public.resource_file_types(extension, mime_type),
  foreign key (folder_id, user_id) references public.resource_folders(id, user_id) on delete cascade,
  check (right(lower(name), length(extension) + 1) = '.' || extension),
  check ((deleted_at is null) = (trash_batch is null))
);

create table public.resource_quotas (
  user_id uuid primary key references auth.users(id) on delete cascade,
  quota_bytes bigint not null check (quota_bytes >= 0)
);

-- Lets offline devices learn about permanent deletions.
create table public.resource_tombstones (
  item_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null check (item_type in ('folder','file')),
  purged_at timestamptz not null default now(),
  primary key (user_id, item_type, item_id)
);

-- No foreign key on purpose: entries must outlive a deleted account.
create table public.storage_deletion_queue (
  id bigint generated always as identity primary key,
  bucket text not null default 'resources',
  path text not null,
  user_id uuid,
  size_bytes bigint not null default 0,
  queued_at timestamptz not null default now(),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  unique (bucket, path)
);

-- ---------- Indexes ----------
create unique index resource_folders_name on public.resource_folders (user_id, parent_id, lower(name))
  nulls not distinct where deleted_at is null;
create unique index resource_files_name on public.resource_files (user_id, folder_id, lower(name))
  nulls not distinct where deleted_at is null;
create index on public.resource_folders (parent_id);
create index on public.resource_files (folder_id);
create index on public.resource_folders (user_id, updated_at);
create index on public.resource_files (user_id, updated_at);
create index on public.resource_files (user_id, created_at desc) where deleted_at is null and status = 'ready';
create index on public.resource_files (user_id, last_opened_at desc) where deleted_at is null and last_opened_at is not null;
create index on public.resource_files (user_id) where deleted_at is null and is_favorite;
create index on public.resource_files (user_id, extension) where deleted_at is null;
create index on public.resource_files (created_at) where status = 'pending';
-- pg_trgm may already be installed in another schema.
do $$
begin
  execute format('create index on public.resource_files using gin (lower(name) %I.gin_trgm_ops)',
    (select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm'));
end $$;
create index on public.resource_files using gin (tags);
create index on public.resource_tombstones (user_id, purged_at);
create index on public.storage_deletion_queue (user_id);
create index on public.storage_deletion_queue (next_attempt_at);

-- ---------- Integrity triggers ----------
-- One lock per user serialises tree changes, so two devices cannot create a cycle
-- or add to a folder while it is being trashed.
create function public.lock_resources(uid uuid) returns void language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('resources:' || uid::text, 0)) $$;

-- Taken before any row lock, to avoid deadlocks with the functions below.
create function public.resource_statement_lock() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then perform public.lock_resources(auth.uid()); end if;
  return null;
end $$;
create trigger a_lock before insert or update of parent_id, name on public.resource_folders
  for each statement execute function public.resource_statement_lock();
create trigger a_lock before insert or update of folder_id, name on public.resource_files
  for each statement execute function public.resource_statement_lock();

-- Also limits folder nesting to 32 levels.
create function public.check_resource_parent() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new);
  parent uuid := (j ->> (case tg_table_name when 'resource_folders' then 'parent_id' else 'folder_id' end))::uuid;
  above int; below int := 1;
begin
  if parent is null or new.deleted_at is not null then return new; end if;
  perform public.lock_resources(new.user_id);
  if not exists (select 1 from public.resource_folders
                 where id = parent and user_id = new.user_id and deleted_at is null) then
    raise exception 'Destination folder does not exist or is in Recently Deleted' using errcode = 'check_violation';
  end if;
  if tg_table_name = 'resource_folders' then
    with recursive up as (
      select id, parent_id from public.resource_folders where id = parent
      union
      select f.id, f.parent_id from public.resource_folders f join up on f.id = up.parent_id)
    select count(*) into above from up;
    if new.id = parent or exists (
      with recursive up as (
        select id, parent_id from public.resource_folders where id = parent
        union
        select f.id, f.parent_id from public.resource_folders f join up on f.id = up.parent_id)
      select 1 from up where id = new.id) then
      raise exception 'A folder cannot be moved inside itself' using errcode = 'check_violation';
    end if;
    with recursive down as (
      select new.id as id, 1 as depth
      union all
      select f.id, down.depth + 1 from public.resource_folders f join down on f.parent_id = down.id
       where f.deleted_at is null and down.depth < 33)
    select max(depth) into below from down;
    if above + below > 32 then
      raise exception 'Folders can be nested at most 32 levels deep' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger parent_ok before insert or update of parent_id, deleted_at on public.resource_folders
  for each row execute function public.check_resource_parent();
create trigger parent_ok before insert or update of folder_id, deleted_at on public.resource_files
  for each row execute function public.check_resource_parent();

-- Trims tags, drops empty ones and case-insensitive duplicates.
create function public.clean_resource_tags() returns trigger language plpgsql set search_path = '' as $$
begin
  select coalesce(array_agg(t order by n), '{}') into new.tags from (
    select distinct on (lower(btrim(tag))) btrim(tag) as t, n
      from unnest(new.tags) with ordinality as u(tag, n)
     where btrim(tag) <> ''
     order by lower(btrim(tag)), n) x;
  if exists (select 1 from unnest(new.tags) u(tag) where length(tag) > 50) then
    raise exception 'A tag can be at most 50 characters' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger clean_tags before insert or update of tags on public.resource_files
  for each row execute function public.clean_resource_tags();

-- Opening a file syncs to other devices but does not cause an edit conflict.
create function public.touch_resource_file() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.version := old.version + case
    when (to_jsonb(new) - 'last_opened_at' - 'updated_at') = (to_jsonb(old) - 'last_opened_at' - 'updated_at')
    then 0 else 1 end;
  return new;
end $$;
create trigger touch before update on public.resource_files for each row execute function public.touch_resource_file();
create trigger touch before update on public.resource_folders for each row execute function public.touch_row();

create function public.after_resource_delete() returns trigger language plpgsql security definer set search_path = '' as $$
declare actual bigint;
begin
  if tg_table_name = 'resource_files' then
    select (metadata ->> 'size')::bigint into actual from storage.objects
     where bucket_id = 'resources' and name = old.storage_path;
    insert into public.storage_deletion_queue (path, user_id, size_bytes)
    values (old.storage_path, old.user_id,
            coalesce(actual, case when old.status = 'ready' then old.size_bytes else 0 end))
    on conflict (bucket, path) do nothing;
  end if;
  -- Skipped when the whole account is being deleted.
  if exists (select 1 from auth.users where id = old.user_id) then
    insert into public.resource_tombstones (item_id, user_id, item_type)
    values (old.id, old.user_id, case tg_table_name when 'resource_files' then 'file' else 'folder' end)
    on conflict (user_id, item_type, item_id) do update set purged_at = now();
  end if;
  return old;
end $$;
create trigger purged after delete on public.resource_files for each row execute function public.after_resource_delete();
create trigger purged after delete on public.resource_folders for each row execute function public.after_resource_delete();

-- A restore from backup can bring back a purged id, so its tombstone must go.
create function public.clear_resource_tombstone() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.resource_tombstones where user_id = new.user_id and item_id = new.id
     and item_type = case tg_table_name when 'resource_files' then 'file' else 'folder' end;
  return new;
end $$;
create trigger revived after insert on public.resource_files for each row execute function public.clear_resource_tombstone();
create trigger revived after insert on public.resource_folders for each row execute function public.clear_resource_tombstone();

-- ---------- Helpers (not callable by users) ----------
-- "report.pdf" becomes "report (2).pdf" when the name is taken.
create function public.free_resource_name(p_user uuid, p_parent uuid, p_name text, p_is_folder boolean, p_self uuid)
returns text language plpgsql set search_path = '' as $$
declare
  ext text := case when p_is_folder then '' else coalesce(substring(p_name from '\.[^.]*$'), '') end;
  stem text := left(p_name, length(p_name) - length(ext));
  candidate text := p_name;
  suffix text;
  n int := 1;
begin
  loop
    if p_is_folder then
      exit when not exists (select 1 from public.resource_folders where user_id = p_user and deleted_at is null
        and parent_id is not distinct from p_parent and lower(name) = lower(candidate) and id <> p_self);
    else
      exit when not exists (select 1 from public.resource_files where user_id = p_user and deleted_at is null
        and folder_id is not distinct from p_parent and lower(name) = lower(candidate) and id <> p_self);
    end if;
    n := n + 1;
    suffix := ' (' || n || ')' || ext;
    candidate := rtrim(left(stem, 255 - length(suffix))) || suffix;
  end loop;
  return candidate;
end $$;

create function public.resource_quota_of(uid uuid) returns bigint language sql stable set search_path = '' as $$
  select coalesce((select quota_bytes from public.resource_quotas where user_id = uid), 1073741824) $$;  -- 1 GB

-- Rows (at the larger of declared and stored size) plus bytes still waiting for cleanup.
create function public.resource_used_bytes(uid uuid) returns bigint language sql stable set search_path = '' as $$
  select (
    coalesce((select sum(greatest(f.size_bytes, coalesce((o.metadata ->> 'size')::bigint, 0)))
                from public.resource_files f
                left join storage.objects o on o.bucket_id = 'resources' and o.name = f.storage_path
               where f.user_id = uid), 0)
    + coalesce((select sum(q.size_bytes) from public.storage_deletion_queue q where q.user_id = uid), 0))::bigint $$;

create function public.require_user() returns uuid language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = 'insufficient_privilege'; end if;
  return auth.uid();
end $$;

-- ---------- Upload ----------
-- 1. Client: start_resource_upload  2. Client: upload to the returned storage_path
-- 3. Edge Function: verify the bytes, then finish_resource_upload
-- p_id is generated by the client, so a retry returns the same row. Check its status:
-- 'pending' = upload to storage_path (upsert: false), then ask for validation. If the object
-- is already there, only ask for validation. 'ready' = done, do not upload.
-- p_sha256 is the SHA-256 of the file, as 64 hex characters.
-- A cancelled or purged id cannot be used again. Set contentType to the returned mime_type.
create function public.start_resource_upload(p_id uuid, p_folder uuid, p_name text, p_size bigint, p_sha256 text)
returns public.resource_files language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.require_user(); f public.resource_files; t public.resource_file_types;
  nm text := btrim(p_name); hash text := lower(p_sha256); max_size bigint; request text;
begin
  perform public.lock_resources(uid);
  if hash is null or hash !~ '^[0-9a-f]{64}$' then
    raise exception 'A SHA-256 checksum is required' using errcode = 'check_violation';
  end if;
  request := md5(jsonb_build_array(p_folder, nm, p_size, hash)::text);
  select * into f from public.resource_files where id = p_id and user_id = uid;
  if found then
    if f.upload_request <> request or f.deleted_at is not null then
      raise exception 'This upload id is already in use' using errcode = 'unique_violation';
    end if;
    return f;
  end if;
  if exists (select 1 from public.resource_tombstones
             where user_id = uid and item_type = 'file' and item_id = p_id) then
    raise exception 'This upload was cancelled or deleted. Use a new id' using errcode = 'unique_violation';
  end if;
  if nm is null or btrim(left(nm, greatest(length(nm) - length(coalesce(substring(nm from '\.[^.]*$'), '')), 0))) = '' then
    raise exception 'A file name is required' using errcode = 'check_violation';
  end if;
  select * into t from public.resource_file_types where extension = lower(substring(nm from '\.([^.]*)$'));
  if not found then raise exception 'This file type is not supported' using errcode = 'check_violation'; end if;
  -- The bucket holds the size limit, so there is one place to change it.
  select file_size_limit into max_size from storage.buckets where id = 'resources';
  if max_size is null then
    raise exception 'The resources bucket is missing or has no size limit';
  end if;
  if p_size is null or p_size < 0 or p_size > max_size then
    raise exception 'File is too large or its size is invalid' using errcode = 'check_violation';
  end if;
  -- Declared sizes cannot be enforced while bytes are in flight. Capping unfinished uploads
  -- bounds the possible overshoot to 20 x the bucket file size limit.
  if (select count(*) from public.resource_files x where x.user_id = uid and x.status = 'pending') >= 20 then
    raise exception 'Too many unfinished uploads. Finish or cancel some, then try again'
      using errcode = 'check_violation';
  end if;
  if public.resource_used_bytes(uid) + p_size > public.resource_quota_of(uid) then
    raise exception 'Not enough storage space' using errcode = 'disk_full';
  end if;
  insert into public.resource_files
    (id, user_id, folder_id, name, extension, mime_type, size_bytes, content_sha256, storage_path, upload_request)
  values (p_id, uid, p_folder, public.free_resource_name(uid, p_folder, nm, false, p_id), t.extension, t.mime_type,
          p_size, hash, uid::text || '/' || gen_random_uuid()::text, request)
  returning * into f;
  return f;
end $$;

-- Service role only. The Edge Function must take p_user from the verified JWT, download the
-- object, check its signature against the extension, and pass the SHA-256 it computed itself.
-- If validation fails, call cancel_resource_upload() with the person's JWT.
create function public.finish_resource_upload(p_user uuid, p_id uuid, p_sha256 text)
returns public.resource_files language plpgsql security definer set search_path = '' as $$
declare f public.resource_files; actual bigint; actual_type text;
begin
  perform public.lock_resources(p_user);
  select * into f from public.resource_files where id = p_id and user_id = p_user for update;
  if not found then raise exception 'File not found' using errcode = 'no_data_found'; end if;
  if f.status = 'ready' then return f; end if;
  select (metadata ->> 'size')::bigint, metadata ->> 'mimetype' into actual, actual_type from storage.objects
   where bucket_id = 'resources' and name = f.storage_path;
  if actual is null then raise exception 'Upload is not complete' using errcode = 'no_data_found'; end if;
  if actual <> f.size_bytes then
    raise exception 'Uploaded size does not match the file. Cancel and upload again'
      using errcode = 'check_violation';
  end if;
  -- This is the type the uploader declared. The Edge Function checks the real one.
  if actual_type is distinct from f.mime_type then
    raise exception 'Uploaded content type does not match the file. Cancel and upload again'
      using errcode = 'check_violation';
  end if;
  if lower(p_sha256) is distinct from f.content_sha256 then
    raise exception 'Checksum does not match the file. Cancel and upload again'
      using errcode = 'check_violation';
  end if;
  if public.resource_used_bytes(p_user) > public.resource_quota_of(p_user) then
    raise exception 'Not enough storage space' using errcode = 'disk_full';
  end if;
  update public.resource_files set status = 'ready', uploaded_at = now()
   where id = f.id returning * into f;
  return f;
end $$;

-- For a cancelled or failed upload the person does not want to retry.
create function public.cancel_resource_upload(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.require_user();
begin
  perform public.lock_resources(uid);
  delete from public.resource_files where id = p_id and user_id = uid and status = 'pending';
end $$;

-- ---------- Recently Deleted ----------
create function public.trash_resource_file(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.require_user();
begin
  perform public.lock_resources(uid);
  update public.resource_files set deleted_at = now(), trash_batch = gen_random_uuid()
   where id = p_id and user_id = uid and deleted_at is null and status = 'ready';
end $$;

-- p_mode 'trash': the folder and everything in it go to Recently Deleted.
--                 Unfinished uploads inside it are cancelled.
-- p_mode 'move':  the contents go to p_destination (null = top level), then the folder is trashed.
create function public.trash_resource_folder(p_id uuid, p_mode text, p_destination uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.require_user(); batch uuid := gen_random_uuid(); r record;
begin
  perform public.lock_resources(uid);
  if p_mode is null or p_mode not in ('trash','move') then raise exception 'p_mode must be trash or move'; end if;
  if not exists (select 1 from public.resource_folders
                 where id = p_id and user_id = uid and deleted_at is null) then return; end if;

  if p_mode = 'move' then
    if p_destination is not null and not exists (select 1 from public.resource_folders
        where id = p_destination and user_id = uid and deleted_at is null) then
      raise exception 'Destination folder does not exist or is in Recently Deleted' using errcode = 'check_violation';
    end if;
    if exists (
      with recursive up as (
        select id, parent_id from public.resource_folders where id = p_destination and user_id = uid
        union
        select f.id, f.parent_id from public.resource_folders f join up on f.id = up.parent_id)
      select 1 from up where id = p_id) then
      raise exception 'Destination is inside the folder being deleted' using errcode = 'check_violation';
    end if;
    for r in select id, name from public.resource_folders where parent_id = p_id and deleted_at is null loop
      update public.resource_folders set parent_id = p_destination,
             name = public.free_resource_name(uid, p_destination, r.name, true, r.id) where id = r.id;
    end loop;
    for r in select id, name from public.resource_files where folder_id = p_id and deleted_at is null loop
      update public.resource_files set folder_id = p_destination,
             name = public.free_resource_name(uid, p_destination, r.name, false, r.id) where id = r.id;
    end loop;
  end if;

  with recursive tree as (
    select id from public.resource_folders where id = p_id
    union
    select f.id from public.resource_folders f join tree on f.parent_id = tree.id where f.deleted_at is null)
  delete from public.resource_files
   where folder_id in (select id from tree) and deleted_at is null and status = 'pending';

  with recursive tree as (
    select id from public.resource_folders where id = p_id
    union
    select f.id from public.resource_folders f join tree on f.parent_id = tree.id where f.deleted_at is null),
  files as (
    update public.resource_files set deleted_at = now(), trash_batch = batch
     where folder_id in (select id from tree) and deleted_at is null)
  update public.resource_folders set deleted_at = now(), trash_batch = batch where id in (select id from tree);
end $$;

-- Restores ONLY the chain of trashed folders above an item, so it returns to its old place.
create function public.revive_resource_path(p_user uuid, p_folder uuid) returns void
language plpgsql set search_path = '' as $$
declare d public.resource_folders;
begin
  if p_folder is null then return; end if;
  select * into d from public.resource_folders where id = p_folder and user_id = p_user;
  if not found or d.deleted_at is null then return; end if;
  perform public.revive_resource_path(p_user, d.parent_id);   -- top first
  update public.resource_folders set deleted_at = null, trash_batch = null,
         name = public.free_resource_name(p_user, d.parent_id, d.name, true, d.id) where id = d.id;
end $$;

create function public.restore_resource_file(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.require_user(); f public.resource_files;
begin
  perform public.lock_resources(uid);
  select * into f from public.resource_files where id = p_id and user_id = uid and deleted_at is not null;
  if not found then return; end if;
  perform public.revive_resource_path(uid, f.folder_id);
  update public.resource_files set deleted_at = null, trash_batch = null,
         name = public.free_resource_name(uid, f.folder_id, f.name, false, f.id) where id = f.id;
end $$;

-- Restores the folder and what was deleted with it. Items deleted earlier stay deleted.
create function public.restore_resource_folder(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.require_user(); d public.resource_folders; r record;
begin
  perform public.lock_resources(uid);
  select * into d from public.resource_folders where id = p_id and user_id = uid and deleted_at is not null;
  if not found then return; end if;
  perform public.revive_resource_path(uid, d.id);
  for r in
    with recursive tree as (
      select id, parent_id, name, 1 as depth from public.resource_folders
       where parent_id = d.id and trash_batch = d.trash_batch
      union all
      select f.id, f.parent_id, f.name, tree.depth + 1 from public.resource_folders f
        join tree on f.parent_id = tree.id where f.trash_batch = d.trash_batch)
    select * from tree order by depth
  loop
    update public.resource_folders set deleted_at = null, trash_batch = null,
           name = public.free_resource_name(uid, r.parent_id, r.name, true, r.id) where id = r.id;
  end loop;
  for r in select id, folder_id, name from public.resource_files
            where user_id = uid and trash_batch = d.trash_batch loop
    update public.resource_files set deleted_at = null, trash_batch = null,
           name = public.free_resource_name(uid, r.folder_id, r.name, false, r.id) where id = r.id;
  end loop;
end $$;

-- Permanent deletion works only on items already in Recently Deleted (step two of two).
create function public.purge_resource(p_type text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.require_user(); batch uuid;
begin
  perform public.lock_resources(uid);
  if p_type = 'file' then
    delete from public.resource_files where id = p_id and user_id = uid and deleted_at is not null;
  elsif p_type = 'folder' then
    select trash_batch into batch from public.resource_folders
     where id = p_id and user_id = uid and deleted_at is not null;
    if not found then return; end if;
    -- Items deleted separately are listed separately, so they must survive this purge.
    -- Move them to the top level before the cascade.
    with recursive tree as (
      select id from public.resource_folders where id = p_id
      union all
      select f.id from public.resource_folders f join tree on f.parent_id = tree.id where f.trash_batch = batch),
    files as (
      update public.resource_files set folder_id = null
       where folder_id in (select id from tree) and trash_batch is distinct from batch)
    update public.resource_folders set parent_id = null
     where parent_id in (select id from tree) and trash_batch is distinct from batch;
    delete from public.resource_folders where id = p_id and user_id = uid;
  else raise exception 'p_type must be file or folder';
  end if;
end $$;

create function public.empty_resource_trash(p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.require_user();
begin
  if p_confirm is distinct from 'DELETE' then raise exception 'Confirmation required'; end if;
  perform public.lock_resources(uid);
  delete from public.resource_files where user_id = uid and deleted_at is not null;
  delete from public.resource_folders where user_id = uid and deleted_at is not null;
end $$;

create function public.mark_resource_opened(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.resource_files set last_opened_at = now()
   where id = p_id and user_id = auth.uid() and deleted_at is null $$;

-- ---------- Views and queries ----------
-- Top item of each deleted subtree: what the Recently Deleted screen lists.
create view public.resource_trash with (security_invoker = true) as
select 'folder'::text as item_type, d.id, d.user_id, d.name, d.parent_id as folder_id, null::bigint as size_bytes, d.deleted_at
  from public.resource_folders d left join public.resource_folders p on p.id = d.parent_id
  where d.deleted_at is not null and p.trash_batch is distinct from d.trash_batch
union all
select 'file', f.id, f.user_id, f.name, f.folder_id, f.size_bytes, f.deleted_at
  from public.resource_files f left join public.resource_folders p on p.id = f.folder_id
  where f.deleted_at is not null and f.status = 'ready' and p.trash_batch is distinct from f.trash_batch;

create function public.resource_breadcrumbs(p_folder uuid)
returns table(id uuid, name text) language sql stable set search_path = '' as $$
  with recursive up as (
    select f.id, f.name, f.parent_id, 0 as depth from public.resource_folders f
     where f.id = p_folder and f.user_id = auth.uid()
    union all
    select f.id, f.name, f.parent_id, up.depth + 1 from public.resource_folders f join up on f.id = up.parent_id)
  select up.id, up.name from up order by depth desc $$;

-- used_bytes includes trash and files still waiting for cleanup.
create function public.resource_usage()
returns table(used_bytes bigint, trash_bytes bigint, quota_bytes bigint, available_bytes bigint)
language sql stable security definer set search_path = '' as $$
  select u.used, u.trash, public.resource_quota_of(auth.uid()),
         greatest(0, public.resource_quota_of(auth.uid()) - u.used)
  from (select public.resource_used_bytes(auth.uid()) as used,
               coalesce((select sum(greatest(f.size_bytes, coalesce((o.metadata ->> 'size')::bigint, 0)))
                           from public.resource_files f
                           left join storage.objects o on o.bucket_id = 'resources' and o.name = f.storage_path
                          where f.user_id = auth.uid() and f.deleted_at is not null), 0)::bigint as trash) u $$;

-- Paginated search over names, descriptions and tags.
create function public.search_resources(q text, p_limit int default 50, p_offset int default 0)
returns setof public.resource_files language sql stable set search_path = '' as $$
  select f.* from public.resource_files f
   where f.user_id = auth.uid() and f.deleted_at is null and f.status = 'ready' and btrim(q) <> ''
     and (strpos(lower(f.name), lower(btrim(q))) > 0
          or strpos(lower(coalesce(f.description, '')), lower(btrim(q))) > 0
          or exists (select 1 from unnest(f.tags) t(tag) where strpos(lower(t.tag), lower(btrim(q))) > 0))
   order by lower(f.name), f.id
   limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0) $$;

-- ---------- Restore from backup ----------
-- Restores METADATA only. Returns one row per file that still needs its bytes uploaded to
-- storage_path (then validated like any upload), and one row with "error" set
-- for each file that could not be restored. Safe to run again.
create function public.import_resources(p_data jsonb)
returns table(old_id uuid, new_id uuid, storage_path text, error text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare uid uuid := public.require_user(); r record; ids jsonb := '{}'; nid uuid; parent uuid;
  f public.resource_files; visited int := 0;
begin
  if p_data ->> 'schema_version' is distinct from '3' then
    raise exception 'Unsupported backup version';
  end if;
  if jsonb_typeof(coalesce(p_data -> 'resource_folders', '[]')) <> 'array'
     or jsonb_typeof(coalesce(p_data -> 'resource_files', '[]')) <> 'array' then
    raise exception 'Backup is damaged: folders and files must be lists';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_data -> 'resource_folders', '[]')) e
             group by e ->> 'id' having count(*) > 1 or e ->> 'id' is null)
     or exists (select 1 from jsonb_array_elements(coalesce(p_data -> 'resource_files', '[]')) e
             group by e ->> 'id' having count(*) > 1 or e ->> 'id' is null) then
    raise exception 'Backup is damaged: missing or duplicate ids';
  end if;
  perform public.lock_resources(uid);
  for r in
    with recursive src as (
      select * from jsonb_to_recordset(coalesce(p_data -> 'resource_folders', '[]'))
        as x(id uuid, parent_id uuid, name text, icon text, color text, sort_order double precision,
             deleted_at timestamptz, trash_batch uuid)),
    tree as (
      select src.*, 0 as depth from src where src.parent_id is null
      union all
      select s.*, t.depth + 1 from src s join tree t on s.parent_id = t.id)
    select * from tree order by depth
  loop
    visited := visited + 1;
    -- Keep the old id unless another account already holds it.
    nid := case when exists (select 1 from public.resource_folders d where d.id = r.id and d.user_id <> uid)
                then md5(uid::text || r.id::text)::uuid else r.id end;
    parent := (ids ->> r.parent_id::text)::uuid;
    ids := ids || jsonb_build_object(r.id::text, nid);
    -- An existing folder wins: the backup never overwrites its current name or place.
    if exists (select 1 from public.resource_folders d where d.id = nid) then
      if r.deleted_at is null then perform public.revive_resource_path(uid, nid); end if;
    else
      insert into public.resource_folders
        (id, user_id, parent_id, name, icon, color, sort_order, deleted_at, trash_batch)
      values (nid, uid, parent,
              case when r.deleted_at is null
                   then public.free_resource_name(uid, parent, r.name, true, nid) else r.name end,
              r.icon, r.color, coalesce(r.sort_order, 0), r.deleted_at, r.trash_batch);
    end if;
  end loop;
  if visited <> jsonb_array_length(coalesce(p_data -> 'resource_folders', '[]')) then
    raise exception 'Backup is damaged: some folders have no valid parent';
  end if;

  for r in
    select * from jsonb_to_recordset(coalesce(p_data -> 'resource_files', '[]'))
      as x(id uuid, folder_id uuid, name text, size_bytes bigint, content_sha256 text, description text,
           tags text[], is_favorite boolean, deleted_at timestamptz, trash_batch uuid, status text)
    where x.status = 'ready'   -- unfinished uploads have no bytes to restore
  loop
    old_id := r.id; new_id := null; storage_path := null; error := null;
    begin
      if r.folder_id is not null and not ids ? r.folder_id::text then
        raise exception 'Its folder is missing from the backup' using errcode = 'check_violation';
      end if;
      nid := case when exists (select 1 from public.resource_files x where x.id = r.id and x.user_id <> uid)
                  then md5(uid::text || r.id::text)::uuid else r.id end;
      select * into f from public.resource_files x where x.id = nid;
      if found and (f.size_bytes is distinct from r.size_bytes
                    or f.content_sha256 is distinct from lower(r.content_sha256)
                    or f.extension is distinct from lower(substring(r.name from '\.([^.]*)$'))) then
        raise exception 'A different file already has this id' using errcode = 'check_violation';
      end if;
      if not found then
        -- A restore may bring back a purged id.
        delete from public.resource_tombstones where user_id = uid and item_type = 'file' and item_id = nid;
        -- A trashed file starts at the top level, then moves into its (possibly trashed) folder.
        f := public.start_resource_upload(nid,
               case when r.deleted_at is null then (ids ->> r.folder_id::text)::uuid end,
               r.name, r.size_bytes, r.content_sha256);
        update public.resource_files x set description = r.description, tags = coalesce(r.tags, '{}'),
               is_favorite = coalesce(r.is_favorite, false), deleted_at = r.deleted_at, trash_batch = r.trash_batch,
               folder_id = (ids ->> r.folder_id::text)::uuid,
               name = case when r.deleted_at is null then x.name else r.name end
         where x.id = nid;
      elsif f.deleted_at is not null and r.deleted_at is null then
        perform public.restore_resource_file(nid);
      end if;
      if f.status = 'pending' then
        new_id := f.id; storage_path := f.storage_path; return next;
      end if;
    exception when check_violation or unique_violation or disk_full or not_null_violation then
      new_id := null; storage_path := null; error := sqlerrm; return next;
    end;
  end loop;
end $$;

-- ---------- Server-only maintenance ----------
create function public.claim_storage_deletions(p_limit int default 100) returns setof public.storage_deletion_queue
language sql security definer set search_path = '' as $$
  update public.storage_deletion_queue set attempts = attempts + 1,
         next_attempt_at = now() + make_interval(mins => least(power(2, least(attempts, 11))::int * 5, 1440))
  where id in (select id from public.storage_deletion_queue where next_attempt_at <= now()
               order by next_attempt_at limit least(greatest(coalesce(p_limit, 100), 1), 500)
               for update skip locked)
  returning * $$;

create function public.complete_storage_deletions(p_ids bigint[], p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_error is null then delete from public.storage_deletion_queue where id = any(p_ids);
  else update public.storage_deletion_queue set last_error = left(p_error, 1000) where id = any(p_ids);
  end if;
end $$;

-- Abandoned uploads, and objects with no database row. Recently Deleted is never auto-purged.
create function public.sweep_resources() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.resource_files where status = 'pending' and created_at < now() - interval '48 hours';
  -- Unfinished uploads whose stored size differs from the declared size.
  delete from public.resource_files f using storage.objects o
   where f.status = 'pending' and o.bucket_id = 'resources' and o.name = f.storage_path
     and (o.metadata ->> 'size')::bigint <> f.size_bytes;
  -- Bytes that landed after their path was queued must count against the quota.
  update public.storage_deletion_queue q set size_bytes = (o.metadata ->> 'size')::bigint
    from storage.objects o
   where q.bucket = 'resources' and o.bucket_id = q.bucket and o.name = q.path
     and (o.metadata ->> 'size')::bigint > q.size_bytes;
  insert into public.storage_deletion_queue (path, user_id, size_bytes)
  select o.name,
         case when split_part(o.name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(o.name, '/', 1)::uuid end,
         coalesce((o.metadata ->> 'size')::bigint, 0)
    from storage.objects o
   where o.bucket_id = 'resources' and o.created_at < now() - interval '48 hours'
     and not exists (select 1 from public.resource_files f where f.storage_path = o.name)
  on conflict (bucket, path) do update
    set size_bytes = greatest(public.storage_deletion_queue.size_bytes, excluded.size_bytes);
end $$;

-- Deletions that keep failing. Have the cleanup function alert you when this has rows.
create view public.storage_deletion_failures with (security_invoker = true) as
select * from public.storage_deletion_queue where attempts >= 5 and last_error is not null;

-- ---------- RLS and grants ----------
alter table public.resource_file_types enable row level security;
alter table public.resource_folders enable row level security;
alter table public.resource_files enable row level security;
alter table public.resource_quotas enable row level security;
alter table public.resource_tombstones enable row level security;
alter table public.storage_deletion_queue enable row level security;

create policy read_types on public.resource_file_types for select to authenticated using (true);
create policy own_select on public.resource_folders for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_insert on public.resource_folders for insert to authenticated
  with check (user_id = (select auth.uid()) and deleted_at is null);
-- Items in Recently Deleted cannot be edited directly.
create policy own_update on public.resource_folders for update to authenticated
  using (user_id = (select auth.uid()) and deleted_at is null) with check (user_id = (select auth.uid()));
create policy own_select on public.resource_files for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_update on public.resource_files for update to authenticated
  using (user_id = (select auth.uid()) and deleted_at is null) with check (user_id = (select auth.uid()));
create policy own_quota on public.resource_quotas for select to authenticated using (user_id = (select auth.uid()));
create policy own_tombstones on public.resource_tombstones for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.resource_file_types, public.resource_folders, public.resource_files, public.resource_quotas,
  public.resource_tombstones, public.storage_deletion_queue, public.resource_trash,
  public.storage_deletion_failures from anon, authenticated;
grant select on public.resource_file_types, public.resource_folders, public.resource_files, public.resource_quotas,
  public.resource_tombstones, public.resource_trash to authenticated;
-- Users change only these columns. Upload, trash, restore and purge go through functions.
grant insert (id, parent_id, name, icon, color, sort_order) on public.resource_folders to authenticated;
grant update (parent_id, name, icon, color, sort_order) on public.resource_folders to authenticated;
grant update (folder_id, name, description, tags, is_favorite) on public.resource_files to authenticated;
grant all on public.resource_file_types, public.resource_folders, public.resource_files, public.resource_quotas,
  public.resource_tombstones, public.storage_deletion_queue, public.resource_trash,
  public.storage_deletion_failures to service_role;

-- Functions are executable by everyone unless revoked.
revoke execute on function
  public.lock_resources(uuid), public.resource_statement_lock(), public.check_resource_parent(),
  public.clean_resource_tags(), public.touch_resource_file(), public.after_resource_delete(),
  public.clear_resource_tombstone(), public.free_resource_name(uuid,uuid,text,boolean,uuid),
  public.resource_quota_of(uuid), public.resource_used_bytes(uuid), public.require_user(),
  public.revive_resource_path(uuid,uuid),
  public.start_resource_upload(uuid,uuid,text,bigint,text), public.finish_resource_upload(uuid,uuid,text),
  public.cancel_resource_upload(uuid), public.trash_resource_file(uuid),
  public.trash_resource_folder(uuid,text,uuid), public.restore_resource_file(uuid),
  public.restore_resource_folder(uuid), public.purge_resource(text,uuid), public.empty_resource_trash(text),
  public.mark_resource_opened(uuid), public.resource_usage(), public.search_resources(text,int,int),
  public.import_resources(jsonb), public.resource_breadcrumbs(uuid),
  public.claim_storage_deletions(int), public.complete_storage_deletions(bigint[],text), public.sweep_resources()
  from public, anon, authenticated;
grant execute on function
  public.start_resource_upload(uuid,uuid,text,bigint,text),
  public.cancel_resource_upload(uuid), public.trash_resource_file(uuid),
  public.trash_resource_folder(uuid,text,uuid), public.restore_resource_file(uuid),
  public.restore_resource_folder(uuid), public.purge_resource(text,uuid), public.empty_resource_trash(text),
  public.mark_resource_opened(uuid), public.resource_usage(), public.search_resources(text,int,int),
  public.import_resources(jsonb), public.resource_breadcrumbs(uuid)
  to authenticated;
grant execute on function
  public.finish_resource_upload(uuid,uuid,text),
  public.claim_storage_deletions(int), public.complete_storage_deletions(bigint[],text),
  public.sweep_resources() to service_role;

-- ---------- Private bucket ----------
-- 50 MB is the Free plan ceiling. Raise it here AND in Storage settings on a paid plan.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select 'resources', 'resources', false, 52428800, array_agg(distinct mime_type) from public.resource_file_types
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Upload only to a path reserved by start_resource_upload. No overwrite, no client delete.
create policy resources_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'resources' and exists (
    select 1 from public.resource_files f
    where f.storage_path = objects.name and f.user_id = (select auth.uid()) and f.status = 'pending'));
create policy resources_read on storage.objects for select to authenticated
  using (bucket_id = 'resources' and exists (
    select 1 from public.resource_files f
    where f.storage_path = objects.name and f.user_id = (select auth.uid()) and f.status = 'ready'));

-- ---------- Cross-device sync ----------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    foreach t in array array['resource_folders','resource_files','resource_tombstones'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  elsif not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise warning 'supabase_realtime publication not found: cross-device sync is NOT enabled';
  end if;
end $$;

-- ---------- Scheduled sweep ----------
-- Needs pg_cron (Supabase: enable the Cron integration first). Otherwise schedule it yourself.
do $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('resources-sweep', '*/15 * * * *', 'select public.sweep_resources()');
  else
    raise warning 'pg_cron is not enabled: sweep_resources() is NOT scheduled';
  end if;
end $$;

-- ============================================================
-- PART 3: SEARCH AND EXPORT (planner + resources)
-- ============================================================
create function public.search_planner(q text, p_limit int default 50, p_offset int default 0)
returns table(item_type text, id uuid, title text, location text)
language sql stable set search_path = '' as $$
  select x.item_type, x.id, x.title, x.location from (
    select 'todo'::text as item_type, t.id, t.title::text as title, null::text as location
      from public.todos t where t.user_id = auth.uid() and t.deleted_at is null
      and to_tsvector('simple', t.title || ' ' || coalesce(t.notes,'')) @@ websearch_to_tsquery('simple', q)
    union all
    select 'event', e.id, e.title::text, null from public.calendar_events e where e.user_id = auth.uid() and e.deleted_at is null
      and to_tsvector('simple', e.title || ' ' || coalesce(e.description,'')) @@ websearch_to_tsquery('simple', q)
    union all
    select 'journal', d.id, d.local_date::text, null from public.days d where d.user_id = auth.uid() and d.deleted_at is null
      and to_tsvector('simple', coalesce(d.journal_note,'')) @@ websearch_to_tsquery('simple', q)
    union all
    select 'habit', h.id, h.name::text, null from public.habits h where h.user_id = auth.uid() and h.deleted_at is null
      and to_tsvector('simple', h.name || ' ' || coalesce(h.description,'')) @@ websearch_to_tsquery('simple', q)
    union all
    select 'goal', g.id, g.title::text, null from public.goals g where g.user_id = auth.uid() and g.deleted_at is null
      and to_tsvector('simple', g.title || ' ' || coalesce(g.description,'')) @@ websearch_to_tsquery('simple', q)
    union all
    select 'folder', r.id, r.name, p.name from public.resource_folders r
      left join public.resource_folders p on p.id = r.parent_id
      where r.user_id = auth.uid() and r.deleted_at is null and strpos(lower(r.name), lower(btrim(q))) > 0
    union all
    select 'file', f.id, f.name, p.name from public.resource_files f
      left join public.resource_folders p on p.id = f.folder_id
      where f.user_id = auth.uid() and f.deleted_at is null and f.status = 'ready'
        and (strpos(lower(f.name), lower(btrim(q))) > 0
             or strpos(lower(coalesce(f.description,'')), lower(btrim(q))) > 0
             or exists (select 1 from unnest(f.tags) u(tag) where strpos(lower(u.tag), lower(btrim(q))) > 0))
  ) x
  where btrim(q) <> ''
  -- Titles starting with the query first, then titles containing it, then other matches.
  order by case strpos(lower(x.title), lower(btrim(q))) when 1 then 0 when 0 then 2 else 1 end,
           lower(x.title), x.item_type, x.id
  limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0) $$;

-- Exports records and file metadata. It does NOT contain the file bytes.
create function public.export_my_data() returns jsonb language plpgsql stable set search_path = '' as $$
declare t text; part jsonb; result jsonb := jsonb_build_object('schema_version',3,'exported_at',now());
begin
  foreach t in array array['profiles','goals','goal_milestones','goal_progress_logs','habits','habit_schedules',
    'habit_pauses','habit_logs','todos','todo_moves','calendar_events','event_exceptions','external_calendars',
    'days','reviews','health_logs','workouts','money_transactions','savings','savings_transactions',
    'grocery_items','content_posts','vision_board_items','ai_summaries','reminders','notifications',
    'resource_folders','resource_files']
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where user_id = auth.uid()', t)
      into part;
    result := result || jsonb_build_object(t, part);
  end loop;
  return result;
end $$;
revoke execute on function public.search_planner(text,int,int), public.export_my_data() from public, anon;
grant execute on function public.search_planner(text,int,int), public.export_my_data() to authenticated;
commit;
