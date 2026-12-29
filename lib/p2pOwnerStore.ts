import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { walletsMatch } from '@/lib/p2pTransactionProofs'

if (typeof window !== 'undefined') {
  throw new Error('p2pOwnerStore is server-only')
}

export type OwnerJoinRequest = {
  id: string
  wallet_address: string
  status: string
  created_at: string
}

export type OwnerTransaction = {
  id: string
  buyer_wallet_address: string
  seller_wallet_address: string
  amount: number
  currency: string
  status: string
  buyer_proof: string | null
  seller_proof: string | null
  buyer_proof_image_url: string | null
  seller_proof_image_url: string | null
  buyer_verification_score: number | null
  buyer_verification_recommendation: string | null
  seller_verification_score: number | null
  seller_verification_recommendation: string | null
}

export async function consumeP2pOwnerChallengeNonce(opts: {
  nonce: string
  wallet: string
  action: string
  expiresAt: number
}): Promise<boolean> {
  const supabase = getSupabaseAdmin()
  const { error } = await supabase.from('wallet_totp_used_challenges').insert({
    nonce: opts.nonce,
    wallet_address: opts.wallet,
    action: opts.action,
    expires_at: new Date(opts.expiresAt).toISOString(),
  })
  if (!error) return true
  if (error.code === '23505') return false
  throw error
}

export async function communityOwnerWallet(communityId: string): Promise<string | null> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('p2p_communities')
    .select('owner_wallet_address')
    .eq('id', communityId)
    .maybeSingle()
  if (error) throw error
  return typeof data?.owner_wallet_address === 'string' ? data.owner_wallet_address : null
}

export async function assertCommunityOwner(communityId: string, wallet: string): Promise<boolean> {
  const owner = await communityOwnerWallet(communityId)
  return Boolean(owner && walletsMatch(owner, wallet))
}

export async function ownerGetJoinRequests(communityId: string, wallet: string): Promise<OwnerJoinRequest[]> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase.rpc('owner_get_join_requests', {
    p_community_id: communityId,
    p_owner_wallet_address: wallet,
  })
  if (error) throw error
  return (data || []) as OwnerJoinRequest[]
}

export async function ownerRespondJoinRequest(opts: {
  requestId: string
  wallet: string
  approve: boolean
}): Promise<void> {
  const supabase = getSupabaseAdmin()
  const { error } = await supabase.rpc('owner_respond_join_request', {
    p_request_id: opts.requestId,
    p_owner_wallet_address: opts.wallet,
    p_approve: opts.approve,
  })
  if (error) throw error
}

export async function ownerDecideTransaction(opts: {
  transactionId: string
  wallet: string
  approve: boolean
}): Promise<void> {
  const supabase = getSupabaseAdmin()
  const { error } = await supabase.rpc('owner_decide_p2p_transaction', {
    p_transaction_id: opts.transactionId,
    p_owner_wallet_address: opts.wallet,
    p_approve: opts.approve,
  })
  if (error) throw error
}

export async function ownerListPendingTransactions(communityId: string): Promise<OwnerTransaction[]> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('p2p_transactions')
    .select('id, buyer_wallet_address, seller_wallet_address, amount, currency, status, buyer_proof, seller_proof, buyer_proof_image_url, seller_proof_image_url, buyer_verification_score, buyer_verification_recommendation, seller_verification_score, seller_verification_recommendation')
    .eq('community_id', communityId)
    .in('status', ['awaiting_owner', 'verifying'])
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []) as OwnerTransaction[]
}

export async function requestBelongsToCommunity(requestId: string, communityId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('p2p_join_requests')
    .select('community_id')
    .eq('id', requestId)
    .maybeSingle()
  if (error) throw error
  return data?.community_id === communityId
}

export async function transactionBelongsToCommunity(transactionId: string, communityId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin()
  const { data, error } = await supabase
    .from('p2p_transactions')
    .select('community_id')
    .eq('id', transactionId)
    .maybeSingle()
  if (error) throw error
  return data?.community_id === communityId
}
