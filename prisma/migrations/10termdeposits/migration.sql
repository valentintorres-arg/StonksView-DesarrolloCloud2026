-- 10termdeposits — plazos fijos y FCI (issue #171)
--
-- Un plazo fijo o un fondo común de inversión en una sede de tipo "bank".
-- El valor devengado (monto × (1 + TNA/365 × días)) lo calcula el backend; acá
-- solo se guarda lo cargado. Al vencer un plazo fijo, CheckAlertsFunction
-- registra el interés en income y marca settled_at (settle_term_deposit).

alter table public.holdings drop constraint holdings_source_type_check;
alter table public.holdings
  add constraint holdings_source_type_check check (source_type in ('exchange','wallet','broker','bank','other'));

create table public.term_deposits (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid(),
  portfolio_id   uuid not null references public.portfolios (id),
  kind           text not null check (kind in ('plazo_fijo','fci')),
  currency       text not null check (currency in ('USD','ARS')),
  amount         numeric not null check (amount > 0),
  -- Tasa nominal anual en porcentaje (35 = 35 %).
  tna            numeric not null check (tna >= 0 and tna <= 1000),
  start_date     date not null,
  -- Obligatoria en plazo fijo, nula en FCI (no vence).
  maturity_date  date,
  source_name    text not null check (char_length(btrim(source_name)) between 1 and 60),
  source_type    text not null default 'bank' check (source_type in ('exchange','wallet','broker','bank','other')),
  settled_at     timestamptz(6),
  notes          text check (char_length(notes) <= 200),
  created_at     timestamptz(6) not null default now(),
  constraint term_deposits_maturity_check check (
    (kind = 'plazo_fijo' and maturity_date is not null and maturity_date > start_date)
    or (kind = 'fci' and maturity_date is null)
  )
);
create index term_deposits_portfolio_id_idx on public.term_deposits (portfolio_id, start_date desc);
create index term_deposits_user_id_idx on public.term_deposits (user_id);
create index term_deposits_pending_idx on public.term_deposits (maturity_date) where settled_at is null and kind = 'plazo_fijo';

alter table public.term_deposits enable row level security;

create policy term_deposits_owner_all on public.term_deposits
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.portfolios p where p.id = portfolio_id and p.user_id = (select auth.uid()))
  );

grant select, insert, update, delete on public.term_deposits to authenticated;
grant all on public.term_deposits to service_role;

-- Liquida un plazo fijo vencido: marca settled_at y registra el interés en
-- income, en una sola transacción. Devuelve false si ya estaba liquidado
-- (idempotente ante ejecuciones superpuestas). Solo service_role.
create or replace function public.settle_term_deposit(
  p_id uuid,
  p_interest numeric,
  p_received_at date,
  p_symbol text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep public.term_deposits%rowtype;
begin
  update public.term_deposits
     set settled_at = now()
   where id = p_id and settled_at is null and kind = 'plazo_fijo'
  returning * into v_dep;

  if not found then
    return false;
  end if;

  if p_interest > 0 then
    insert into public.income (user_id, portfolio_id, symbol, asset_class, kind, amount, received_at, notes)
    values (v_dep.user_id, v_dep.portfolio_id, p_symbol, 'other', 'interest', p_interest, p_received_at,
            'Plazo fijo en ' || v_dep.source_name);
  end if;
  return true;
end;
$$;

revoke all on function public.settle_term_deposit(uuid, numeric, date, text) from public, anon, authenticated;
grant execute on function public.settle_term_deposit(uuid, numeric, date, text) to service_role;

-- delete_portfolio también borra los plazos fijos y FCI.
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

  delete from public.transactions  where portfolio_id = p_portfolio_id;
  delete from public.transfers     where portfolio_id = p_portfolio_id;
  delete from public.sales         where portfolio_id = p_portfolio_id;
  delete from public.snapshots     where portfolio_id = p_portfolio_id;
  delete from public.price_alerts  where portfolio_id = p_portfolio_id;
  delete from public.ai_insights   where portfolio_id = p_portfolio_id;
  delete from public.income        where portfolio_id = p_portfolio_id;
  delete from public.term_deposits where portfolio_id = p_portfolio_id;
  delete from public.holdings      where portfolio_id = p_portfolio_id;
  delete from public.portfolios    where id = p_portfolio_id;
end;
$$;

revoke all on function public.delete_portfolio(uuid) from public, anon;
grant execute on function public.delete_portfolio(uuid) to authenticated;
