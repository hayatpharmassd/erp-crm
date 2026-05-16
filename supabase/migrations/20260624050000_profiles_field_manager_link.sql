-- Add field_manager_profile_id to profiles so field reps can be linked to their
-- manager. Referenced by fleet/contract governance RLS policies and digest RPC.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS field_manager_profile_id uuid
    REFERENCES public.profiles (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_field_manager
  ON public.profiles (field_manager_profile_id)
  WHERE field_manager_profile_id IS NOT NULL;

COMMENT ON COLUMN public.profiles.field_manager_profile_id IS
  'For field reps (SR/MR): the wholesale_manager or operations_manager who oversees them.';
