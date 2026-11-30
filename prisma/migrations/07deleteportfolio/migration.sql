-- 07deleteportfolio — borrar un portfolio con todo lo suyo (issue #91)
--
-- Ninguna FK tiene ON DELETE CASCADE y `transfers`, `sales` y `ai_insights`
-- son append-only por RLS (el usuario no puede borrarlas). Esta función borra
-- en una sola transacción el portfolio y todo lo que cuelga de él, en orden
-- de dependencias. Es SECURITY DEFINER para poder borrar esas tablas, así que
-- verifica primero que el portfolio sea del usuario que llama.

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

  -- Bloquea el portfolio para que nadie le agregue cosas mientras se borra.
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
  -- Después de transfers: sus filas apuntan a los lotes.
  delete from public.holdings     where portfolio_id = p_portfolio_id;
  delete from public.portfolios   where id = p_portfolio_id;
end;
$$;

revoke all on function public.delete_portfolio(uuid) from public, anon;
grant execute on function public.delete_portfolio(uuid) to authenticated;

comment on function public.delete_portfolio(uuid) is
  'Borra un portfolio del usuario y todas sus filas dependientes (lotes, operaciones, ventas, transferencias, fotos, alertas e insights) en una transacción. Issue #91.';
