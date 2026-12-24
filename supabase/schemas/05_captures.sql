-- Position captures, time captures and Operator notes.

-- Capture and result tables.
--
-- A heat's identity is still the pair (league_id, run_heat), same as entry.
-- league_race (below) holds a heat's timer state, not a surrogate
-- id; position_capture/time_capture/run_result key on the pair directly
-- rather than a league_race FK.
--
-- position_capture/time_capture are immutable raw captures: rows are
-- never UPDATE'd or DELETE'd after insert. Corrections are soft-voids
-- (voided/void_reason) or overlay rows in run_result, never edits to the
-- capture tables themselves.

-- Every capture and operator note records its author (#36): the Member
-- whose session wrote it, whatever the phone sent. Voiding a capture
-- doesn't change who made it. Rows written before #36, and rows written
-- without a session (seeding), have no author; RLS only lets a signed-in
-- Member write, so everything written through the API has one. author_id
-- has no foreign key to auth.users, so a capture outlives its author's
-- account.
create function private.set_author()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.author_id := (select auth.uid());
  else
    new.author_id := old.author_id;
  end if;
  return new;
end;
$$;

create table position_capture (
  id text primary key,              -- ULID, client-generated (ADR 0011)
  league_id integer not null references league (id),
  run_heat integer not null,
  position integer not null,
  association_id integer not null default 0,
  athlete_no integer, -- null = skip, no scan attempted
  athlete_id integer, -- null = skip as well
  device_id text not null,
  scanned_at timestamptz not null,
  voided boolean not null default false,
  void_reason text,
  author_id uuid,
  constraint position_capture_athlete_check check ((athlete_no is null) = (athlete_id is null)),
  constraint position_capture_athlete_fkey foreign key (athlete_id, association_id, athlete_no)
    references athlete (id, association_id, athlete_no)
);

alter table position_capture enable row level security;
grant select, insert, update on position_capture to authenticated;

create trigger position_capture_set_association
  before insert or update on position_capture
  for each row execute function private.set_association_from_league();

create trigger position_capture_set_athlete_id
  before insert or update on position_capture
  for each row execute function private.set_athlete_id();

create index position_capture_athlete_idx on position_capture (athlete_id);

create trigger position_capture_set_author
  before insert or update on position_capture
  for each row execute function private.set_author();

create index position_capture_run_heat_idx
  on position_capture (league_id, run_heat);

create table time_capture (
  id text primary key,              -- ULID, client-generated (ADR 0011)
  league_id integer not null references league (id),
  run_heat integer not null,
  seq integer not null,
  elapsed_time text not null,       -- mm:SS.ss, see run_time format below
  is_placeholder boolean not null default false,
  device_id text not null,
  captured_at timestamptz not null,
  voided boolean not null default false,
  void_reason text,
  author_id uuid
);

alter table time_capture enable row level security;
grant select, insert, update on time_capture to authenticated;

create trigger time_capture_set_author
  before insert or update on time_capture
  for each row execute function private.set_author();

create index time_capture_run_heat_idx
  on time_capture (league_id, run_heat);

-- Captures are added and voided (the phones sync by upsert, so both insert
-- and update), never deleted. A capture is added if its author held the
-- Role when they made it (private.had_league_role), so one that syncs late
-- from a phone that was offline isn't lost when its Member has since left
-- the team. Voiding takes the Role now, or for the capture's own author
-- the Role they held when they made it: a void made offline, or a push
-- resent after its reply was lost, reaches the server as an update and
-- mustn't be refused once they've left. Authors can read their own
-- captures because the phones' upserts need the new row to be readable,
-- and a removed Member can read nothing else of the League.
create policy "Team members can read their leagues' position captures"
  on position_capture for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Authors can read their own position captures"
  on position_capture for select
  to authenticated
  using (author_id = (select auth.uid()));

create policy "Placers can add position captures"
  on position_capture for insert
  to authenticated
  with check (private.had_league_role(league_id, 'placer', scanned_at));

create policy "Placers can void position captures"
  on position_capture for update
  to authenticated
  using (
    private.has_league_role(league_id, 'placer')
    or (
      author_id = (select auth.uid())
      and private.had_league_role(league_id, 'placer', scanned_at)
    )
  )
  with check (
    private.has_league_role(league_id, 'placer')
    or (
      author_id = (select auth.uid())
      and private.had_league_role(league_id, 'placer', scanned_at)
    )
  );

create policy "Team members can read their leagues' time captures"
  on time_capture for select
  to authenticated
  using (private.has_league_role(league_id));

create policy "Authors can read their own time captures"
  on time_capture for select
  to authenticated
  using (author_id = (select auth.uid()));

create policy "Timekeepers can add time captures"
  on time_capture for insert
  to authenticated
  with check (private.had_league_role(league_id, 'timekeeper', captured_at));

create policy "Timekeepers can void time captures"
  on time_capture for update
  to authenticated
  using (
    private.has_league_role(league_id, 'timekeeper')
    or (
      author_id = (select auth.uid())
      and private.had_league_role(league_id, 'timekeeper', captured_at)
    )
  )
  with check (
    private.has_league_role(league_id, 'timekeeper')
    or (
      author_id = (select auth.uid())
      and private.had_league_role(league_id, 'timekeeper', captured_at)
    )
  );

-- Operator notes (#19). Free text an operator writes on a capture screen to
-- help reconciliation correct an error they saw happen.
--
-- Append-only, and more strictly so than the capture tables: there is no
-- voided/void_reason pair here, because a note is never wrong — it is what
-- the operator said at the time. A correction is another note.
--
-- `anchor` is the latest active capture on the note's screen when it was
-- written: time_capture.seq for the Timer screen, position_capture.position
-- for the Position screen, and 0 before the first finisher. Anchoring on a
-- capture rather than a row number keeps the note with that capture while
-- the official inserts gaps or removes rows on reconciliation.
-- One column serves both screens; `screen` says which counter it is.

create table operator_note (
  id text primary key,              -- ULID, client-generated (ADR 0011)
  league_id integer not null references league (id),
  run_heat integer not null,
  anchor integer not null check (anchor >= 0),
  screen text not null check (screen in ('timer', 'position')),
  body text not null check (body <> ''),
  device_id text not null,
  created_at timestamptz not null,
  author_id uuid
);

alter table operator_note enable row level security;
grant select, insert on operator_note to authenticated;

create index operator_note_run_heat_idx
  on operator_note (league_id, run_heat);

create trigger operator_note_set_author
  before insert on operator_note
  for each row execute function private.set_author();

-- Insert and select only, so the never-edit rule holds at the database and
-- not just in the client. RLS covers update and delete; it does not cover
-- truncate, so that privilege is revoked outright — this is the one table
-- whose whole point is that nothing already written can change.
create policy "Team members can read their leagues' operator notes"
  on operator_note for select
  to authenticated
  using (private.has_league_role(league_id));

-- For the phones' upserts, as with captures.
create policy "Authors can read their own operator notes"
  on operator_note for select
  to authenticated
  using (author_id = (select auth.uid()));

-- A note is written on a capture screen, so it takes that screen's Role,
-- held when the note was written, like a capture.
create policy "Capture operators can add operator notes"
  on operator_note for insert
  to authenticated
  with check (
    case screen
      when 'timer' then private.had_league_role(league_id, 'timekeeper', created_at)
      when 'position' then private.had_league_role(league_id, 'placer', created_at)
    end
  );

revoke update, delete, truncate on operator_note from anon, authenticated;

-- Reconciliation subscribes to these tables so the screen
-- updates live as captures and notes sync in from field phones.
alter publication supabase_realtime add table position_capture;
alter publication supabase_realtime add table time_capture;
alter publication supabase_realtime add table operator_note;
