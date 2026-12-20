-- Run from the repo root with DuckDB. Each canonical UUID occurs once.
-- Rank before map taxonomy rollups, which may replace a genus with a group name.
-- Retain 25 originals, 75 first-round selections, then add the next 120
-- eligible by count and 30 comparisons / underrepresented genera.
SET threads=3;
SET memory_limit='1250MB';
WITH totals AS (
  SELECT genus, count(*) AS observations
  FROM read_parquet('.netlify/usa-biodiversity/canonical/observations*.parquet')
  WHERE genus IS NOT NULL AND trim(genus) <> '' AND lower(genus) <> 'unknown'
  GROUP BY genus
), ranked AS (
  SELECT row_number() OVER (ORDER BY observations DESC, genus) AS national_rank,
         genus, observations, genus IN ('Quercus', 'Bombus', 'Acer', 'Asclepias', 'Danaus', 'Amanita', 'Trifolium', 'Papilio', 'Apis', 'Buteo', 'Turdus', 'Cardinalis', 'Trametes', 'Harmonia', 'Sialia', 'Cyanocitta', 'Dryobates', 'Platanus', 'Cercis', 'Ganoderma', 'Pleurotus', 'Liriodendron', 'Echinacea', 'Anax', 'Morchella') AS original
  FROM totals
)
SELECT national_rank, genus, observations, original
FROM (
  SELECT *, genus IN ('Fragaria', 'Coragyps', 'Colias', 'Chrysemys', 'Pseudotsuga', 'Ailanthus', 'Tamias', 'Vulpes', 'Urocyon', 'Laetiporus', 'Coprinellus', 'Cantharellus', 'Lycoperdon', 'Plethodon', 'Bubo', 'Strix', 'Anhinga', 'Haliaeetus', 'Archilochus', 'Hemaris', 'Colaptes', 'Hesperis', 'Pyrus', 'Marmota', 'Aix', 'Baeolophus', 'Eristalis', 'Tsuga', 'Sitta', 'Vespula') AS teaching
  FROM ranked
  -- Pieris is ambiguous in our map data. The other three lack a supported ID key group.
  WHERE genus NOT IN ('Pieris','Lepomis','Cladonia','Armadillidium')
)
QUALIFY original OR teaching OR row_number() OVER (PARTITION BY original, teaching ORDER BY national_rank) <= 195
ORDER BY national_rank;
