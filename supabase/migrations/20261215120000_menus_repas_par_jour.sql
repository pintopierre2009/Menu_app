-- Choix des repas par jour (petit-déjeuner, déjeuner, collation, dîner) :
-- un menu de 7 jours peut maintenant compter jusqu'à 4 repas par jour, soit
-- 28 repas. Le créneau de chaque repas est enregistré dans « meals » (clé « s »).
alter table public.menus drop constraint if exists menus_meals_check;
alter table public.menus add constraint menus_meals_check
  check (jsonb_typeof(meals) = 'array' and jsonb_array_length(meals) between 1 and 28);
