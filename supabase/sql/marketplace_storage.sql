-- ============================================================================
-- Marketplace file uploads (product photos + stall certificates)
-- ----------------------------------------------------------------------------
-- Run AFTER marketplace_schema.sql. Safe to re-run. Adds nothing but a storage
-- bucket and its access rules; it does not change or delete any table data.
--
-- Bucket "marketplace" (public read, so product photos show on the website):
--   <stall_id>/products/<random>.<ext>    product photos  (jpg/png/webp)
--   <stall_id>/standards/<random>.<ext>   certificates    (jpg/png/webp/pdf)
-- Max 5 MB per file.
--
-- Who can upload/replace/delete: only the owner of the stall named in the
-- first folder of the path, or an admin. Anyone can VIEW a file by its URL
-- (same as before, when sellers pasted public links).
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'marketplace',
  'marketplace',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET public             = EXCLUDED.public,
      file_size_limit    = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- True when the current user owns the stall whose id is the first folder of
-- the object path, or is an admin.
CREATE OR REPLACE FUNCTION public.marketplace_can_write_object(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    is_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.marketplace_stalls s
      WHERE s.id::text = split_part(p_name, '/', 1)
        AND s.owner_id = auth.uid()
    )
  );
$$;

REVOKE ALL ON FUNCTION public.marketplace_can_write_object(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketplace_can_write_object(text) TO authenticated;

DROP POLICY IF EXISTS "Marketplace files: owner read"   ON storage.objects;
DROP POLICY IF EXISTS "Marketplace files: owner upload" ON storage.objects;
DROP POLICY IF EXISTS "Marketplace files: owner update" ON storage.objects;
DROP POLICY IF EXISTS "Marketplace files: owner delete" ON storage.objects;

-- Needed so owners can list/remove their own files through the API.
-- (Public viewing by URL does not need this; the bucket is public.)
CREATE POLICY "Marketplace files: owner read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'marketplace' AND public.marketplace_can_write_object(name));

CREATE POLICY "Marketplace files: owner upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'marketplace' AND public.marketplace_can_write_object(name));

CREATE POLICY "Marketplace files: owner update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'marketplace' AND public.marketplace_can_write_object(name))
  WITH CHECK (bucket_id = 'marketplace' AND public.marketplace_can_write_object(name));

CREATE POLICY "Marketplace files: owner delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'marketplace' AND public.marketplace_can_write_object(name));
