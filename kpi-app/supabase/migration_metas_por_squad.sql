-- ============================================================================
-- Metas por squad (usadas no status verde/amarelo/vermelho do dashboard)
-- Guarda as metas como JSON na propria tabela areas, ex:
--   {"automationPct":80,"health":90,"delivery":90,"bugRate":5,"backlog":5,"resolution":90}
-- A policy "public update areas" ja existente cobre a gravacao desta coluna.
-- ============================================================================
alter table areas add column if not exists targets jsonb;

-- garante que as policies de leitura/atualizacao existem (licao do incidente da tabela areas)
drop policy if exists "public read areas" on areas;
create policy "public read areas" on areas for select using (true);

drop policy if exists "public update areas" on areas;
create policy "public update areas" on areas for update using (true) with check (true);

-- obrigatorio apos DDL: recarrega o cache de schema do PostgREST (evita erro PGRST204)
notify pgrst, 'reload schema';
