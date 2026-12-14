-- ============================================================================
-- Informativo (modal exibido ao abrir o painel)
-- Conteudo cadastrado na aba "Cadastro de Informacoes" e gravado como JSON em
-- app_settings (key = 'informativo'), valendo para todas as squads. Ex:
--   {"enabled":true,"title":"Informativo","items":[{"id":"..","date":"2026-12-14","title":"..","description":".."}]}
-- Mesmo padrao de acesso das demais tabelas (leitura e gravacao publicas via anon key).
-- ============================================================================
create table if not exists app_settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table app_settings enable row level security;

drop policy if exists "public read app_settings" on app_settings;
create policy "public read app_settings" on app_settings for select using (true);

drop policy if exists "public insert app_settings" on app_settings;
create policy "public insert app_settings" on app_settings for insert with check (true);

drop policy if exists "public update app_settings" on app_settings;
create policy "public update app_settings" on app_settings for update using (true) with check (true);

-- obrigatorio apos DDL: recarrega o cache de schema do PostgREST (evita erro PGRST204/PGRST205)
notify pgrst, 'reload schema';
