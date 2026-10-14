// File: services/palCount.js
import { supabase } from '../confi/supabase';

/**
 * Fetch total number of pals for a given user.
 */
export async function getPalCount(userId) {
  if (!userId) return 0;
  try {
    const { count, error } = await supabase
      .from('pals')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId);

    if (error) throw error;
    return count || 0;
  } catch (err) {
    console.warn('Error fetching pal count:', err?.message || err);
    return 0;
  }
}

/**
 * Fetch all pal profiles for a specific user.
 */
export async function getPalsList(userId) {
  if (!userId) return [];
  try {
    const { data: palRecords, error } = await supabase
      .from('pals')
      .select('pal_id')
      .eq('user_id', userId);

    if (error) throw error;

    const palIds = (palRecords || []).map((r) => r.pal_id).filter(Boolean);
    if (palIds.length === 0) return [];

    const { data: profiles, error: profErr } = await supabase
      .from('profiles')
      .select('id, full_name, avatar_url, profession, is_verified, local_government_area, lga_normalized')
      .in('id', palIds);

    if (profErr) throw profErr;
    return profiles || [];
  } catch (err) {
    console.warn('Error fetching pals list:', err?.message || err);
    return [];
  }
}

/**
 * Toggle pal relationship on Supabase:
 * Inserts if not existing, deletes if already connected.
 */
export async function togglePalConnection(currentUserId, targetPalId) {
  if (!currentUserId || !targetPalId || currentUserId === targetPalId) {
    return { success: false, isPal: false };
  }

  try {
    const { data: existing, error: checkError } = await supabase
      .from('pals')
      .select('id')
      .eq('user_id', currentUserId)
      .eq('pal_id', targetPalId)
      .maybeSingle();

    if (checkError) throw checkError;

    if (existing) {
      const { error: delError } = await supabase
        .from('pals')
        .delete()
        .eq('user_id', currentUserId)
        .eq('pal_id', targetPalId);

      if (delError) throw delError;
      return { success: true, isPal: false };
    } else {
      const { error: insError } = await supabase
        .from('pals')
        .insert([{ user_id: currentUserId, pal_id: targetPalId }]);

      if (insError) throw insError;
      return { success: true, isPal: true };
    }
  } catch (err) {
    console.error('Error in togglePalConnection:', err?.message || err);
    return { success: false, error: err };
  }
}

/**
 * Preload all pal user IDs for the current active session.
 */
export async function getUserPalsSet(currentUserId) {
  if (!currentUserId) return new Set();
  try {
    const { data, error } = await supabase
      .from('pals')
      .select('pal_id')
      .eq('user_id', currentUserId);

    if (error) throw error;
    return new Set((data || []).map((row) => String(row.pal_id)));
  } catch (err) {
    console.warn('Error fetching user pal set:', err?.message || err);
    return new Set();
  }
}