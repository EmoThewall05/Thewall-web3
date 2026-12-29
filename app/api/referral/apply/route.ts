import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  getWalletEmoCoins,
  insertWalletEmoCoins,
  updateWalletEmoCoins,
} from '@/lib/walletEmoCoins';
import { requireEmoWalletSession } from '@/lib/emocoinAuth';
import { normalizeP2pWallet } from '@/lib/p2pWalletChallenge';

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const referrerAddress = body?.referrerAddress;
    const referredAddress = body?.referredAddress ?? body?.wallet_address;
    if (!referrerAddress || !referredAddress) return NextResponse.json({ error: 'Missing addresses' }, { status: 400 });

    const referred = requireEmoWalletSession(req, referredAddress);
    if (!referred) return NextResponse.json({ error: 'Wallet signature required' }, { status: 401 });

    const referrer = normalizeP2pWallet(referrerAddress);
    if (!referrer) return NextResponse.json({ error: 'Missing addresses' }, { status: 400 });
    if (referrer === referred) return NextResponse.json({ error: 'Cannot refer yourself' }, { status: 400 });

    const supabase = getSupabaseAdmin();

    const { data: existingRows, error: existingError } = await supabase
      .from('wallet_referrals')
      .select('id')
      .eq('referred_address', referred);
    if (existingError) throw existingError;
    if (existingRows?.[0]) return NextResponse.json({ error: 'Already referred' }, { status: 409 });

    const referrerRow = await getWalletEmoCoins(referrer);
    const referrerIsPremium = !!(referrerRow?.is_premium && referrerRow?.premium_expires_at && new Date(referrerRow.premium_expires_at).getTime() > Date.now());

    const referrerBonus = referrerIsPremium ? 50 : 20;
    const referredBonus = referrerIsPremium ? 20 : 10;

    const { error: insertError } = await supabase
      .from('wallet_referrals')
      .insert({ referrer_address: referrer, referred_address: referred, rewarded: false });
    if (insertError) {
      throw new Error(insertError.message || 'Failed to insert referral');
    }

    // Credit only after the referred wallet has proved control with a signed session.
    if (referrerRow) {
      await updateWalletEmoCoins(referrer, { balance: (referrerRow.balance || 0) + referrerBonus });
    } else {
      await insertWalletEmoCoins({ wallet_address: referrer, balance: referrerBonus });
    }

    const referredRow = await getWalletEmoCoins(referred);

    if (referredRow) {
      await updateWalletEmoCoins(referred, { balance: (referredRow.balance || 0) + referredBonus });
    } else {
      await insertWalletEmoCoins({ wallet_address: referred, balance: referredBonus });
    }

    const { error: rewardError } = await supabase
      .from('wallet_referrals')
      .update({ rewarded: true })
      .eq('referred_address', referred);
    if (rewardError) throw rewardError;

    return NextResponse.json({ success: true, referrerBonus, referredBonus, referrerIsPremium });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
