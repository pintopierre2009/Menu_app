-- La table « recettes » n'était pas accessible à l'API pour les comptes
-- connectés (droits absents) : import et enregistrement des recettes
-- échouaient. La RLS existante limite toujours chacun à ses recettes.
grant select, insert, update, delete on table public.recettes to authenticated;
