-- Additive Pack 1 pilot. Does not touch learner_progress or its RPC.
-- Run in a test database first. Production application requires a separate release.
begin;
create table if not exists public.grammar_review_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  document jsonb not null default '{"schemaVersion":1,"events":[]}'::jsonb,
  revision bigint not null default 0 check(revision>=0)
);
alter table public.grammar_review_state enable row level security;
revoke all on public.grammar_review_state from anon, authenticated;
grant select on public.grammar_review_state to authenticated;
drop policy if exists grammar_read_own on public.grammar_review_state;
create policy grammar_read_own on public.grammar_review_state for select to authenticated using(user_id=auth.uid());
create or replace function public.append_grammar_events(incoming jsonb, expected_revision bigint)
returns table(document jsonb, revision bigint)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  who uuid := auth.uid();
  stored jsonb;
  rev bigint;
  ev jsonb;
  prior jsonb;
  ans jsonb;
  all_events jsonb;
  stamp bigint := floor(extract(epoch from clock_timestamp())*1000);
  changed boolean := false;
begin
  if who is null then raise exception 'Sign in first' using errcode='42501'; end if;
  if jsonb_typeof(incoming) is distinct from 'array' or jsonb_array_length(incoming)>50000 or octet_length(incoming::text)>8000000 or expected_revision is null or expected_revision<0 then
    raise exception 'Invalid grammar event batch' using errcode='22023';
  end if;
  insert into public.grammar_review_state(user_id) values(who) on conflict(user_id) do nothing;
  select s.document,s.revision into stored,rev from public.grammar_review_state s where s.user_id=who for update;
  if rev<>expected_revision then raise exception 'CONFLICT' using errcode='PT409'; end if;
  all_events:=stored->'events';
  for ev in select value from jsonb_array_elements(incoming) loop
    ev:=ev-'receivedAt';
    if jsonb_typeof(ev) is distinct from 'object' or coalesce(ev->>'id','') !~ '^[a-zA-Z0-9:_-]{1,180}$'
      or coalesce(ev->>'patternId','') not in ('grammar:wa-desu','grammar:no-modifier','grammar:ni-ga-arimasu')
      or jsonb_typeof(ev->'at') is distinct from 'number' or coalesce(ev->>'at','') !~ '^[0-9]{1,16}$' then raise exception 'Invalid grammar event' using errcode='22023'; end if;
    if (ev->>'at')::numeric>stamp+300000 then raise exception 'Device clock is ahead; correct it before syncing' using errcode='22023'; end if;
    if ev->>'type'='exposure' then
      if coalesce(ev->>'questionId','') !~ '^[a-zA-Z0-9:_-]{1,180}$' or coalesce(ev->>'role','') not in ('primary','followup') then raise exception 'Invalid exposure' using errcode='22023'; end if;
    elsif ev->>'type'='answer' then
      if coalesce(ev->>'questionId','') !~ '^[a-zA-Z0-9:_-]{1,180}$' or coalesce(ev->>'role','') not in ('primary','followup')
        or jsonb_typeof(ev->'correct') is distinct from 'boolean' or coalesce(ev->>'mode','') not in ('enroll','review','practice')
        or jsonb_typeof(ev->'version') is distinct from 'number' or coalesce(ev->>'version','') !~ '^[0-9]{1,12}$'
        or jsonb_typeof(ev->'targetDueAt') is distinct from 'number' or coalesce(ev->>'targetDueAt','') !~ '^[0-9]{1,16}$' then raise exception 'Invalid saved answer' using errcode='22023'; end if;
    elsif ev->>'type'='attempt' then
      if coalesce(ev->>'mode','') not in ('enroll','review','practice') or jsonb_typeof(ev->'version') is distinct from 'number' or coalesce(ev->>'version','') !~ '^[0-9]{1,12}$'
        or jsonb_typeof(ev->'targetDueAt') is distinct from 'number' or coalesce(ev->>'targetDueAt','') !~ '^[0-9]{1,16}$' or jsonb_typeof(ev->'answers') is distinct from 'array' or jsonb_array_length(ev->'answers')<>2 then raise exception 'Invalid attempt' using errcode='22023'; end if;
      if ev->'answers'->0->>'questionId'=ev->'answers'->1->>'questionId' then raise exception 'Duplicate question' using errcode='22023'; end if;
      for ans in select value from jsonb_array_elements(ev->'answers') loop
        if coalesce(ans->>'questionId','') !~ '^[a-zA-Z0-9:_-]{1,180}$' or jsonb_typeof(ans->'correct') is distinct from 'boolean'
          or coalesce(jsonb_typeof(ans->'followUpCorrect'),'missing') not in ('boolean','null')
          or (ans->>'correct'='false' and jsonb_typeof(ans->'followUpCorrect')<>'boolean') then raise exception 'Incomplete answer' using errcode='22023'; end if;
      end loop;
    else raise exception 'Unknown grammar event' using errcode='22023'; end if;
    select value into prior from jsonb_array_elements(all_events) where value->>'id'=ev->>'id';
    if found then
      if prior-'receivedAt'<>ev then raise exception 'Attempt ID reused with different content' using errcode='22023'; end if;
    else
      all_events:=all_events || jsonb_build_array(ev || jsonb_build_object('receivedAt',stamp)); changed:=true;
    end if;
  end loop;
  if jsonb_array_length(all_events)>50000 or octet_length(all_events::text)>8000000 then raise exception 'Grammar storage capacity reached; export and upgrade before continuing' using errcode='22023'; end if;
  if changed then
    stored:=jsonb_build_object('schemaVersion',1,'events',all_events); rev:=rev+1;
    update public.grammar_review_state s set document=stored,revision=rev where s.user_id=who;
  end if;
  return query select stored,rev;
end $$;
revoke all on function public.append_grammar_events(jsonb,bigint) from public,anon;
grant execute on function public.append_grammar_events(jsonb,bigint) to authenticated;
commit;
