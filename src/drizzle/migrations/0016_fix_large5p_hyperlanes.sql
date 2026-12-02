-- Update the original fixed 5p seam only. Player picks, shared systems, and
-- custom layouts keep their current positions.
CREATE TEMP TABLE large5p_seam_upgrade (
  idx INTEGER PRIMARY KEY,
  old_id TEXT NOT NULL,
  old_rotation INTEGER NOT NULL,
  new_id TEXT NOT NULL,
  new_rotation INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO large5p_seam_upgrade VALUES
  (1, '123', 0, '88B', 120),
  (7, '124', 0, '87B', 120),
  (8, '83A', 240, '86B', 60),
  (19, '86B', 240, '89B', 240),
  (20, '87B', 120, '121', 0),
  (36, '84A', 300, '90B', 240),
  (37, '85A', 180, '85A', 180),
  (38, '91B', 120, '91B', 120),
  (59, '89B', 240, '83A', 0),
  (60, '90B', 240, '84A', 120);
--> statement-breakpoint
UPDATE drafts
SET data = json_set(
  CAST(data AS TEXT),
  '$.presetMap',
  json((
    SELECT json_group_array(json(tile))
    FROM (
      SELECT CASE
        WHEN lanes.idx IS NULL THEN entry.value
        ELSE json_set(entry.value, '$.systemId', lanes.new_id, '$.rotation', lanes.new_rotation)
      END AS tile
      FROM json_each(CAST(data AS TEXT), '$.presetMap') AS entry
      LEFT JOIN large5p_seam_upgrade AS lanes ON entry.key = lanes.idx
      ORDER BY entry.key
    )
  ))
),
imageUrl = NULL,
incompleteImageUrl = NULL
WHERE CASE WHEN json_valid(CAST(data AS TEXT)) THEN
  json_extract(CAST(data AS TEXT), '$.settings.type') IN ('milty5plarge', 'miltyeq5plarge', 'heisen5plarge')
  AND json_array_length(CAST(data AS TEXT), '$.presetMap') = 61
  AND NOT EXISTS (
    SELECT 1
    FROM large5p_seam_upgrade AS lanes
    WHERE json_extract(CAST(data AS TEXT), '$.presetMap[' || lanes.idx || '].type') IS NOT 'SYSTEM'
       OR json_extract(CAST(data AS TEXT), '$.presetMap[' || lanes.idx || '].systemId') IS NOT lanes.old_id
       OR coalesce(json_extract(CAST(data AS TEXT), '$.presetMap[' || lanes.idx || '].rotation'), 0) IS NOT lanes.old_rotation
  )
END;
--> statement-breakpoint
UPDATE draftPresets
SET data = json_set(
  CAST(data AS TEXT),
  '$.presetMap',
  json((
    SELECT json_group_array(json(tile))
    FROM (
      SELECT CASE
        WHEN lanes.idx IS NULL THEN entry.value
        ELSE json_set(entry.value, '$.systemId', lanes.new_id, '$.rotation', lanes.new_rotation)
      END AS tile
      FROM json_each(CAST(data AS TEXT), '$.presetMap') AS entry
      LEFT JOIN large5p_seam_upgrade AS lanes ON entry.key = lanes.idx
      ORDER BY entry.key
    )
  ))
)
WHERE CASE WHEN json_valid(CAST(data AS TEXT)) THEN
  json_extract(CAST(data AS TEXT), '$.settings.type') IN ('milty5plarge', 'miltyeq5plarge', 'heisen5plarge')
  AND json_array_length(CAST(data AS TEXT), '$.presetMap') = 61
  AND NOT EXISTS (
    SELECT 1
    FROM large5p_seam_upgrade AS lanes
    WHERE json_extract(CAST(data AS TEXT), '$.presetMap[' || lanes.idx || '].type') IS NOT 'SYSTEM'
       OR json_extract(CAST(data AS TEXT), '$.presetMap[' || lanes.idx || '].systemId') IS NOT lanes.old_id
       OR coalesce(json_extract(CAST(data AS TEXT), '$.presetMap[' || lanes.idx || '].rotation'), 0) IS NOT lanes.old_rotation
  )
END;
--> statement-breakpoint
DROP TABLE large5p_seam_upgrade;
