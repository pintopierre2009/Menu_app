-- Menus sauvegardés : un menu généré, figé avec sa liste de courses.
-- Chaque utilisateur ne voit et ne modifie que ses propres menus (même modèle
-- que les tables « profils » et « recettes »).
create table public.menus (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Créateur : l'adresse e-mail du compte connecté, lue dans le jeton.
  created_by text not null default coalesce(auth.jwt() ->> 'email', ''),
  name text not null check (char_length(name) between 1 and 80),
  days int not null check (days between 1 and 7),
  -- Noms des profils à table, dans l'ordre (ex. ["Adulte", "Femme enceinte"]).
  people jsonb not null default '[]'::jsonb
    check (jsonb_typeof(people) = 'array' and jsonb_array_length(people) <= 10),
  -- Repas dans l'ordre (déjeuner puis dîner de chaque jour) : plat, catégorie,
  -- ingrédients et dessert.
  meals jsonb not null
    check (jsonb_typeof(meals) = 'array' and jsonb_array_length(meals) between 1 and 14),
  -- Liste de courses telle qu'elle était affichée (quantités corrigées,
  -- articles décochés et ajouts compris).
  shop jsonb not null default '[]'::jsonb
    check (jsonb_typeof(shop) = 'array' and jsonb_array_length(shop) <= 300),
  created_at timestamptz not null default now()
);

create index menus_user_id_created_at_idx on public.menus (user_id, created_at desc);

alter table public.menus enable row level security;

create policy menus_select_own on public.menus for select to authenticated
  using (user_id = (select auth.uid()));
create policy menus_insert_own on public.menus for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy menus_update_own on public.menus for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy menus_delete_own on public.menus for delete to authenticated
  using (user_id = (select auth.uid()));

-- Les nouvelles tables ne sont plus accessibles par défaut à l'API : droits
-- explicites pour les comptes connectés (la RLS ci-dessus filtre les lignes).
grant select, insert, update, delete on table public.menus to authenticated;
