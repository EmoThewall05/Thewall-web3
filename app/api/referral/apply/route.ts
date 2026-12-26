import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  getWalletEmoCoins,
  insertWalletEmoCoins,
  updateWalletEmoCoins,
} from '@/lib/walletEmoCoins';

export async function POST(req: NextRequest) {
  try {
    const { referrerAddress, referredAddress } = await req.json();
    if (!referrerAddress || !referredAddress) return NextResponse.json({ error: 'Missing addresses' }, { status: 400 });
    if (referrerAddress.toLowerCase() === referredAddress.toLowerCase()) return NextResponse.json({ error: 'Cannot refer yourself' }, { status: 400 });

    const referrer = referrerAddress.toLowerCase();
    const referred = referredAddress.toLowerCase();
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
