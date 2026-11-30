-- 09userllmsettings — clave de IA de cada usuario
--
-- Cada usuario elige su proveedor (Groq o Gemini), su modelo y carga su propia
-- API key desde "Mi cuenta". El insight y el chat usan esa clave: el servidor
-- ya no tiene una clave de IA propia.
--
-- La clave se guarda cifrada (AES-256-GCM) por el backend con
-- LLM_KEY_ENCRYPTION_KEY, que solo tienen las Lambdas. La base nunca ve la
-- clave en claro y la API nunca la devuelve: solo los últimos 4 caracteres
-- para que el usuario reconozca cuál cargó.
--
-- Una fila por usuario. Se borra sola al borrar el usuario de Auth.

create table public.user_llm_settings (
  user_id            uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  provider           text not null check (provider in ('groq', 'gemini')),
  model              text check (model ~ '^[A-Za-z0-9_.:/-]{1,100}$'),
  api_key_ciphertext text not null check (char_length(api_key_ciphertext) <= 1000),
  key_last4          text not null check (char_length(key_last4) = 4),
  updated_at         timestamptz(6) not null default now()
);

alter table public.user_llm_settings enable row level security;

create policy user_llm_settings_owner_all on public.user_llm_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.user_llm_settings to authenticated;
grant all on public.user_llm_settings to service_role;
