-- Type de recette : « plat » (plat complet qui compose un déjeuner ou un dîner),
-- « entree » (proposée en entrée de ces repas) ou « dessert » (mélangé aux
-- desserts de l'application). Les recettes existantes restent des plats.
alter table public.recettes
  add column type text not null default 'plat'
  check (type in ('entree', 'plat', 'dessert'));
