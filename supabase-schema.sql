create table public.bills (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  amount numeric not null check (amount >= 0),
  due_day int not null check (due_day between 1 and 31),
  category text not null,
  repeat text not null check (repeat in ('monthly', 'once')),
  start_month text not null,
  end_month text not null default '',
  note text not null default '',
  primary key (user_id, id)
);

create table public.payments (
  user_id uuid not null default auth.uid(),
  bill_id text not null,
  month text not null,
  amount numeric not null check (amount >= 0),
  paid_at timestamptz not null,
  primary key (user_id, bill_id, month),
  foreign key (user_id, bill_id) references public.bills (user_id, id) on delete cascade
);

create table public.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  currency text not null default 'RM'
);

create table public.contacts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  number text not null,
  name text not null,
  primary key (user_id, number)
);

alter table public.bills enable row level security;
alter table public.payments enable row level security;
alter table public.settings enable row level security;

alter table public.contacts enable row level security;

create policy "own bills" on public.bills for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own payments" on public.payments for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own settings" on public.settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "own contacts" on public.contacts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.contacts, public.bills, public.payments, public.settings from anon;
grant select, insert, update, delete on public.contacts, public.bills, public.payments, public.settings to authenticated;
