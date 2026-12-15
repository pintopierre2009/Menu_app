-- Plats favoris : chaque compte connecté marque d'une étoile les plats qu'il
-- préfère (onglet Plats), et les retrouve sur tous ses appareils.
-- « plat » repère le plat : son nom pour un plat de l'application,
-- « r:<id> » pour une recette personnelle, « dessert:<nom> » pour un dessert.
create table public.favoris (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plat text not null check (char_length(plat) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (user_id, plat)
);

alter table public.favoris enable row level security;

create policy favoris_select_own on public.favoris for select to authenticated
  using (user_id = (select auth.uid()));
create policy favoris_insert_own on public.favoris for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy favoris_delete_own on public.favoris for delete to authenticated
  using (user_id = (select auth.uid()));

-- Les nouvelles tables ne sont plus accessibles par défaut à l'API : droits
-- explicites pour les comptes connectés (la RLS ci-dessus filtre les lignes).
grant select, insert, delete on table public.favoris to authenticated;
