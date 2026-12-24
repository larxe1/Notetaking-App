-- ═══════════════════════════════════════════════════════════════════════════
-- SUPABASE EGRESS OPTIMIZATIONS (run once in Supabase -> SQL Editor)
--
-- Adds lookup indexes for hot library/PDF queries and three SECURITY INVOKER
-- RPCs to avoid full-table client scans on startup, notepad sync verification,
-- and scheduled Google Drive backups.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1) Indexes (5) ──
CREATE INDEX IF NOT EXISTS idx_folders_subject_sort
  ON public.folders (subject_id, sort_order, created_at);

CREATE INDEX IF NOT EXISTS idx_pdf_files_folder_id
  ON public.pdf_files (folder_id);

CREATE INDEX IF NOT EXISTS idx_annotations_pdf_file_id
  ON public.annotations (pdf_file_id);

CREATE INDEX IF NOT EXISTS idx_annotation_notes_annotation_id
  ON public.annotation_notes (annotation_id, order_index);

CREATE INDEX IF NOT EXISTS idx_drawings_pdf_file_id
  ON public.drawings (pdf_file_id);

-- ── 2) RPC: Library Badges (annotation counts + digest IDs + folder note IDs) ──
CREATE OR REPLACE FUNCTION public.get_library_badges()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'ann_counts', COALESCE((
      SELECT jsonb_object_agg(pdf_file_id, cnt)
      FROM (
        SELECT pdf_file_id, COUNT(*)::int AS cnt
        FROM public.annotations
        WHERE pdf_file_id IS NOT NULL
        GROUP BY pdf_file_id
      ) a
    ), '{}'::jsonb),
    'digest_ids', COALESCE((
      SELECT jsonb_agg(pdf_id ORDER BY pdf_id)
      FROM public.pdf_notes
      WHERE pdf_id IS NOT NULL
        AND digest IS NOT NULL
        AND digest <> ''
        AND (
          regexp_replace(replace(digest, '&nbsp;', ' '), '<[^>]*>', '', 'g') ~ '\S'
          OR digest ~* '<(img|table)\b'
        )
    ), '[]'::jsonb),
    'folder_note_ids', COALESCE((
      SELECT jsonb_agg(id ORDER BY id)
      FROM public.folders
      WHERE id IS NOT NULL
        AND notes IS NOT NULL
        AND notes <> ''
        AND (
          regexp_replace(replace(notes, '&nbsp;', ' '), '<[^>]*>', '', 'g') ~ '\S'
          OR notes ~* '<(img|table)\b'
        )
    ), '[]'::jsonb)
  );
$$;

-- ── 3) RPC: Notepad SHA-256 + Length Hashes (avoids transferring HTML bodies) ──
CREATE OR REPLACE FUNCTION public.get_pdf_note_hashes(p_pdf_ids text[])
RETURNS TABLE (
  pdf_id text,
  content_len integer,
  content_sha256 text,
  digest_len integer,
  digest_sha256 text,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_catalog, pg_temp
AS $$
  SELECT
    n.pdf_id::text AS pdf_id,
    char_length(COALESCE(n.content, ''))::integer AS content_len,
    encode(sha256(convert_to(COALESCE(n.content, ''), 'UTF8')), 'hex') AS content_sha256,
    char_length(COALESCE(n.digest, ''))::integer AS digest_len,
    encode(sha256(convert_to(COALESCE(n.digest, ''), 'UTF8')), 'hex') AS digest_sha256,
    n.updated_at
  FROM public.pdf_notes n
  WHERE p_pdf_ids IS NOT NULL
    AND n.pdf_id = ANY(p_pdf_ids);
$$;

-- ── 4) RPC: Backup Fingerprint (skip redundant silent Drive backups) ──
CREATE OR REPLACE FUNCTION public.get_backup_fingerprint()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'subjects', (SELECT jsonb_build_array(COUNT(*), MAX(created_at)) FROM public.subjects),
    'folders', (SELECT jsonb_build_array(COUNT(*), MAX(created_at), COALESCE(SUM(length(notes)), 0)) FROM public.folders),
    'pdf_files', (SELECT jsonb_build_array(COUNT(*), MAX(created_at)) FROM public.pdf_files),
    'color_categories', (SELECT jsonb_build_array(COUNT(*), MAX(created_at)) FROM public.color_categories),
    'annotations', (SELECT jsonb_build_array(COUNT(*), MAX(created_at)) FROM public.annotations),
    'annotation_notes', (SELECT jsonb_build_array(COUNT(*), MAX(id)) FROM public.annotation_notes),
    'drawings', (SELECT jsonb_build_array(COUNT(*), MAX(id)) FROM public.drawings),
    'pdf_bookmarks', (SELECT jsonb_build_array(COUNT(*), MAX(id)) FROM public.pdf_bookmarks),
    'pdf_notes', (SELECT jsonb_build_array(COUNT(*), MAX(updated_at), COALESCE(SUM(length(content)), 0), COALESCE(SUM(length(digest)), 0)) FROM public.pdf_notes),
    'dictionary', (SELECT jsonb_build_array(COUNT(*), COALESCE(SUM(length(definition)), 0)) FROM public.dictionary),
    'codal_amendments', (SELECT jsonb_build_array(COUNT(*), MAX(updated_at)) FROM public.codal_amendments),
    'app_settings', (SELECT jsonb_build_array(COUNT(*), COALESCE(SUM(length(value)), 0)) FROM public.app_settings WHERE key NOT LIKE 'ocr_cache_%' AND key NOT LIKE 'read_pos_%' AND key NOT LIKE 'folder_read_pos_%' AND key <> 'backup_last_meta_v1')
  );
$$;

-- ── 5) Grants ──
GRANT EXECUTE ON FUNCTION public.get_library_badges() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_pdf_note_hashes(text[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_backup_fingerprint() TO anon, authenticated;
