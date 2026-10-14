// utils/referralCode.js
//
// One place for "does this user have a referral code yet, and if not,
// make them one" — so Settings, and later the signup/login flow, and
// the create-account screen's "enter a referral code" field can all
// share the same logic instead of three copies drifting apart.
//
// Assumes a `referral_code` column on `profiles` (nullable text). For
// the generated codes to be safely unique even if two requests race,
// that column should have a UNIQUE constraint at the database level —
// this code relies on Postgres raising a unique-violation (error code
// 23505) to know when to just try a different candidate.
//
// Also assumes: a `referred_by` (uuid, nullable) and `wallet_balance`
// (numeric, default 0) column on `profiles`, plus the `referral_rewards`
// and `withdrawals` tables and the `award_referral_bonus` /
// `request_withdrawal` Postgres functions defined in
// migrations/referral_wallet.sql. Run that migration before wiring up
// the functions below.

import { supabase } from '../confi/supabase';

const CODE_LENGTH = 8;
// Excludes visually-confusable characters (0/O, 1/I/L) since people will
// be reading these off a screen and typing them back in by hand.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_GENERATE_ATTEMPTS = 5;

function generateCandidateCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

// Returns the user's existing referral code, or generates, persists, and
// returns a brand new one if they don't have one yet. Safe to call from
// more than one screen / more than once for the same user — if they
// already have a code it's just returned as-is, and the update below is
// written so two near-simultaneous first-time calls for the same user
// can't each hand out a different code.
export async function getOrCreateReferralCode(userId) {
  if (!userId) return null;

  const { data: existing, error: fetchError } = await supabase
    .from('profiles')
    .select('referral_code')
    .eq('id', userId)
    .single();

  if (fetchError) throw fetchError;
  if (existing?.referral_code) return existing.referral_code;

  for (let attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt++) {
    const candidate = generateCandidateCode();

    // The .is('referral_code', null) guard means this only writes if the
    // column is still empty — so if another call already claimed a code
    // for this user in between our fetch above and this update, we won't
    // clobber it with a second, different code.
    const { data: updated, error: updateError } = await supabase
      .from('profiles')
      .update({ referral_code: candidate })
      .eq('id', userId)
      .is('referral_code', null)
      .select('referral_code')
      .single();

    if (!updateError && updated?.referral_code) {
      return updated.referral_code;
    }

    // 23505 = unique_violation — someone else already has this exact
    // code, generate a different candidate and try again.
    if (updateError?.code === '23505') {
      continue;
    }

    // Zero rows matched (the .is() guard no longer held because a
    // concurrent call already set a code) or some other error — re-check
    // what's actually on the row now before giving up.
    const { data: recheck } = await supabase
      .from('profiles')
      .select('referral_code')
      .eq('id', userId)
      .single();

    if (recheck?.referral_code) return recheck.referral_code;
    if (updateError) throw updateError;
  }

  throw new Error('Could not generate a unique referral code — please try again.');
}

// For the create-account screen: looks up which user (if any) owns a
// referral code someone typed in. Returns that user's id, or null if the
// code doesn't match anyone. Matching is case-insensitive since people
// often retype codes in lowercase.
export async function findUserIdByReferralCode(code) {
  const trimmed = (code || '').trim();
  if (!trimmed) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('id')
    .ilike('referral_code', trimmed)
    .maybeSingle();

  if (error) throw error;
  return data?.id || null;
}

// Permanently attaches a new user to the referrer whose code they signed
// up with. Written the same way as the referral-code generation above —
// guarded with .is('referred_by', null) — so it only ever gets set once
// per user, and a second call (e.g. a retried signup) can't reassign who
// gets credit for them.
export async function attachReferrer(userId, referrerId) {
  if (!userId || !referrerId || userId === referrerId) return false;

  const { data, error } = await supabase
    .from('profiles')
    .update({ referred_by: referrerId })
    .eq('id', userId)
    .is('referred_by', null)
    .select('id')
    .maybeSingle();

  if (error) throw error;
  return !!data;
}

const REFERRAL_BONUS_AMOUNT = 100;

// Pays BOTH sides of a referral — the referrer and the newly signed-up
// user they referred each get `amount` credited to their wallet_balance.
// Backed by the `award_referral_bonus` Postgres function (see
// referral_wallet.sql), which inserts a row into referral_rewards keyed
// on a UNIQUE referred_id and only credits either wallet on the first
// insert — so this is safe to call more than once for the same
// referredUserId (e.g. a retried signup): only the first call ever
// actually pays out, and it always pays both people in one atomic
// transaction (never just one of the two). Returns true if this call was
// the one that paid the bonus, false if it had already been paid (or the
// ids were invalid).
export async function awardReferralBonus(referrerId, referredUserId, amount = REFERRAL_BONUS_AMOUNT) {
  if (!referrerId || !referredUserId || referrerId === referredUserId) return false;

  try {
    const { data, error } = await supabase.rpc('award_referral_bonus', {
      p_referrer_id: referrerId,
      p_referred_id: referredUserId,
      p_amount: amount,
    });

    if (error) {
      console.warn('Referral bonus error:', error);
      throw error;
    }
    
    return !!data;
  } catch (err) {
    console.warn('Failed to award referral bonus:', err);
    return false;
  }
}

// Reads a user's current withdrawable referral-earnings balance.
export async function getWalletBalance(userId) {
  if (!userId) return 0;

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('wallet_balance')
      .eq('id', userId)
      .single();

    if (error) {
      console.warn('Failed to fetch wallet balance:', error);
      return 0;
    }
    
    return Number(data?.wallet_balance || 0);
  } catch (err) {
    console.warn('Error getting wallet balance:', err);
    return 0;
  }
}

// Requests a withdrawal of the given amount from the user's earnings
// balance. Backed by the `request_withdrawal` Postgres function (see
// referral_wallet.sql), which locks the profile row, checks the balance,
// deducts the amount, and logs a pending withdrawal in one atomic step —
// so two fast taps of a withdraw button (or a flaky connection retry)
// can't both succeed and pay out more than the user actually had.
// Returns the new balance after the withdrawal, or throws an error.
export async function requestWithdrawal(userId, amount) {
  if (!userId) throw new Error('Missing user id');
  if (!amount || amount <= 0) throw new Error('Enter an amount greater than zero');
  if (amount > 999999999) throw new Error('Amount is too large');

  try {
    const { data, error } = await supabase.rpc('request_withdrawal', {
      p_user_id: userId,
      p_amount: amount,
    });

    if (error) {
      // Parse Postgres error messages
      const msg = error.message?.toLowerCase?.() || '';
      
      if (msg.includes('insufficient balance')) {
        throw new Error('Insufficient balance for this withdrawal');
      }
      if (msg.includes('invalid amount')) {
        throw new Error('Invalid withdrawal amount');
      }
      
      throw error;
    }
    
    const newBalance = Number(data || 0);
    return newBalance;
  } catch (err) {
    console.warn('Withdrawal error:', err);
    throw err;
  }
}

// NEW: Directly updates wallet balance (for manual top-ups or adjustments)
// This is a fallback if the RPC function is not available
export async function updateWalletBalance(userId, amount) {
  if (!userId) throw new Error('Missing user id');

  try {
    const { data, error } = await supabase
      .from('profiles')
      .update({ wallet_balance: Number(amount) })
      .eq('id', userId)
      .select('wallet_balance')
      .single();

    if (error) throw error;
    
    return Number(data?.wallet_balance || 0);
  } catch (err) {
    console.warn('Failed to update wallet balance:', err);
    throw err;
  }
}
