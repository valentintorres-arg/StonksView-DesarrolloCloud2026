-- 08income — dividendos, staking e intereses cobrados (issue #95)
--
-- Cada fila es un cobro en la moneda base del portfolio. Suma al rendimiento
-- total del dashboard (ganancia no realizada + cobros). Mismo esquema de
-- seguridad que price_alerts: el dueño del portfolio lee, carga y borra.

create table public.income (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid(),
  portfolio_id  uuid not null references public.portfolios (id),
  symbol        text not null,
  asset_class   text not null check (asset_class in ('crypto','stock','etf','forex','other','cedear')),
  kind          text not null check (kind in ('dividend','staking','interest')),
  amount        numeric not null check (amount > 0),
  received_at   date not null,
  notes         text check (char_length(notes) <= 200),
  created_at    timestamptz(6) not null default now()
);
create index income_portfolio_id_idx on public.income (portfolio_id, received_at desc);
create index income_user_id_idx on public.income (user_id);

alter table public.income enable row level security;

create policy income_owner_all on public.income
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.portfolios p where p.id = portfolio_id and p.user_id = (select auth.uid()))
  );

grant select, insert, delete on public.income to authenticated;
grant all on public.income to service_role;

-- delete_portfolio (07) también borra los cobros.
create or replace function public.delete_portfolio(p_portfolio_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_portfolio_id is null then
    raise exception 'p_portfolio_id es obligatorio' using errcode = '22004';
  end if;

  perform 1 from public.portfolios
  where id = p_portfolio_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'Portfolio % no encontrado', p_portfolio_id using errcode = 'P0002';
  end if;

  delete from public.transactions where portfolio_id = p_portfolio_id;
  delete from public.transfers    where portfolio_id = p_portfolio_id;
  delete from public.sales        where portfolio_id = p_portfolio_id;
  delete from public.snapshots    where portfolio_id = p_portfolio_id;
  delete from public.price_alerts where portfolio_id = p_portfolio_id;
  delete from public.ai_insights  where portfolio_id = p_portfolio_id;
  delete from public.income       where portfolio_id = p_portfolio_id;
  delete from public.holdings     where portfolio_id = p_portfolio_id;
  delete from public.portfolios   where id = p_portfolio_id;
end;
$$;

revoke all on function public.delete_portfolio(uuid) from public, anon;
grant execute on function public.delete_portfolio(uuid) to authenticated;
