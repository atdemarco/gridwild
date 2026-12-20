-- Run with DuckDB from the repo root after changing the served taxonomy.
-- Most genus labels are already scientific. Save only the numeric IDs that
-- need translation, never a family/order rollup or a key with multiple genera.
COPY (
  SELECT json_group_object(id, genus) AS lookup FROM (
    SELECT served_taxon_key AS id, min(genus_name) AS genus
    FROM read_csv_auto('.netlify/usa-biodiversity/heat/served_taxonomy_policy.csv')
    WHERE served_rank IN ('species', 'genus')
      AND regexp_full_match(served_taxon_key, '[0-9]+')
    GROUP BY served_taxon_key
    HAVING count(DISTINCT genus_name) = 1
       AND regexp_full_match(min(genus_name), '[A-Z][a-z]+')
       AND min(genus_name) <> 'Unknown'
       AND bool_or(served_rank = 'species' OR served_display_name <> genus_name)
    ORDER BY id
  )
) TO 'assets/genuscodex/map-genera.json' (FORMAT CSV, HEADER FALSE, QUOTE '', ESCAPE '');
