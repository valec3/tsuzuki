-- Cada usuario puede importar una obra de AniList una sola vez.
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_user_anilist
ON media_items(user_id, external_id)
WHERE external_source = 'anilist' AND external_id IS NOT NULL;
