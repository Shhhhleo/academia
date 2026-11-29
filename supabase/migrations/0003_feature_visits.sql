-- Which features each student opened on which day, so features nobody uses can be found.
-- One row per student, feature and day. Students can only write it; the owner reads it with the service role.

create table public.feature_visits (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  feature text not null check (char_length(feature) <= 40),
  day date not null default current_date,
  primary key (user_id, feature, day)
);

alter table public.feature_visits enable row level security;
create policy "feature_visits: insert own" on public.feature_visits for insert to authenticated with check (user_id = (select auth.uid()));

revoke all on public.feature_visits from anon;
