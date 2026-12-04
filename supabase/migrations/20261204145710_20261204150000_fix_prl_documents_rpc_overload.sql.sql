/*
# Fix ambiguous PRL documents RPC overload

1. Purpose
- Keep one callable version of `public.get_my_prl_documents` so Supabase can resolve calls made with or without the optional employee identifier.
- Preserve the existing behavior for the signed-in employee and for authorized employee impersonation.

2. Modified database objects
- Remove only the obsolete zero-argument function signature `public.get_my_prl_documents()`.
- Keep the current `public.get_my_prl_documents(uuid)` implementation, whose `p_user_id` parameter defaults to NULL and therefore supports both call styles.

3. Security
- The retained function remains `SECURITY DEFINER` with its existing server-side filtering.
- Revoke the default public EXECUTE privilege.
- Grant EXECUTE only to authenticated users, matching the signed-in employee portal.

4. Important notes
- No tables, columns, or user data are removed.
- This resolves PostgREST error PGRST203 without changing document visibility rules.
*/

DROP FUNCTION IF EXISTS public.get_my_prl_documents();

REVOKE ALL ON FUNCTION public.get_my_prl_documents(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_prl_documents(uuid) TO authenticated;
