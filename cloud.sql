create table public.store_snapshot (owner uuid primary key references auth.users(id), revision integer not null check(revision>0), payload jsonb not null);
alter table public.store_snapshot enable row level security;
revoke all on public.store_snapshot from anon, authenticated;
grant select on public.store_snapshot to authenticated;
create policy own_select on public.store_snapshot for select to authenticated using (owner=auth.uid());
create policy own_insert on public.store_snapshot for insert to authenticated with check (owner=auth.uid());
create policy own_update on public.store_snapshot for update to authenticated using (owner=auth.uid()) with check (owner=auth.uid());
create function public.save_store_snapshot(expected_revision integer,new_payload jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare r integer; begin
if auth.uid() is null then raise exception 'Authentication required'; end if;
if expected_revision=0 then insert into public.store_snapshot(owner,revision,payload) values(auth.uid(),1,new_payload) on conflict do nothing returning revision into r;
else update public.store_snapshot set revision=revision+1,payload=new_payload where owner=auth.uid() and revision=expected_revision returning revision into r; end if;
if r is null then raise exception 'Revision conflict'; end if; return r; end; $$;
revoke all on function public.save_store_snapshot(integer,jsonb) from public;
grant execute on function public.save_store_snapshot(integer,jsonb) to authenticated;

-- Additional validation for all new snapshots, without rewriting historical rows.
create or replace function public.snapshot_shape_ok(p jsonb) returns boolean language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(p)='object' and not exists (
 select 1 from unnest(array['products','employees','expenses','suppliers','dailySales']) as k
 where jsonb_typeof(p->k) is distinct from 'array'),false);
$$;
alter table public.store_snapshot add constraint snapshot_shape check(public.snapshot_shape_ok(payload)) not valid;
