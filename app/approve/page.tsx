'use client'
import { useEffect, useState } from 'react'
import { initAppKit } from '@/app/context/wallet'
import { ensureP2pWalletSession, p2pWalletFetch } from '@/lib/p2pWalletClient'

type ApprovalSummary = {
  status?: string
  walletAddress?: string
  amount?: string
  token?: string
  to?: string
  chain?: string
  error?: string
}

export default function ApprovePage() {
  const [status, setStatus] = useState('pending')
  const [summary, setSummary] = useState<ApprovalSummary | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const txId = typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('txId') || 'unknown'
    : 'unknown'

  useEffect(() => {
    if (!txId || txId === 'unknown') return
    fetch(`/api/auth/approve?txId=${txId}`)
      .then((res) => res.json())
      .then((data) => {
        setSummary(data)
        if (data.status && data.status !== 'pending') setStatus(data.status)
      })
      .catch(() => setError('Could not load this approval'))
  }, [txId])

  const handleAction = async (action: string) => {
    setBusy(true)
    setError('')
    try {
      const modal = await initAppKit()
      const address = modal?.getAccount?.()?.address || summary?.walletAddress
      if (!address) throw new Error('Connect the sending wallet to approve this transaction')
      if (summary?.walletAddress && address.toLowerCase() !== summary.walletAddress.toLowerCase()) {
        throw new Error('Connect the wallet that created this transaction')
      }
      await ensureP2pWalletSession(address)
      const res = await p2pWalletFetch(address, '/api/auth/approve', { txId, action })
      const data = await res.json()
      if (!res.ok || !data.success) throw new Error(data.error || 'Approval failed')
      setStatus(action)
    } catch (err: any) {
      setError(err?.message || 'Approval failed')
    }
    setBusy(false)
  }

  return (
    <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', background:'#030508', fontFamily:'monospace', color:'#e8f4fd' }}>
      <div style={{ background:'#070d14', border:'1px solid rgba(0,179,247,0.3)', borderRadius:16, padding:32, maxWidth:400, width:'100%', textAlign:'center' }}>
        <div style={{ fontSize:'2rem', color:'#00b3f7', marginBottom:16 }}>⬡</div>
        <h2 style={{ color:'#00b3f7', letterSpacing:'0.1em', marginBottom:8 }}>THE WALL</h2>
        <p style={{ color:'rgba(232,244,253,0.5)', fontSize:'0.8rem', marginBottom:24 }}>Transaction Approval Request</p>
        <div style={{ background:'#0c1520', borderRadius:8, padding:'10px 14px', marginBottom:24, fontSize:'0.72rem', color:'rgba(232,244,253,0.4)' }}>
          TX ID: {txId}
          {summary?.amount && <div style={{ marginTop: 8 }}>Amount: {summary.amount} {summary.token || ''}</div>}
          {summary?.to && <div style={{ marginTop: 4, wordBreak: 'break-all' }}>To: {summary.to}</div>}
        </div>
        {error && <p style={{ color:'#ff4466', fontSize:'0.75rem', marginBottom:16 }}>{error}</p>}
        {status === 'pending' ? (
          <div style={{ display:'flex', gap:12 }}>
            <button onClick={() => handleAction('approved')} disabled={busy}
              style={{ flex:1, padding:'12px', background:'#00b3f7', border:'none', borderRadius:8, color:'#000', fontFamily:'monospace', fontWeight:700, cursor:'pointer' }}>
              ✅ Approve
            </button>
            <button onClick={() => handleAction('rejected')} disabled={busy}
              style={{ flex:1, padding:'12px', background:'transparent', border:'1px solid rgba(255,68,102,0.5)', borderRadius:8, color:'#ff4466', fontFamily:'monospace', cursor:'pointer' }}>
              ❌ Reject
            </button>
          </div>
        ) : (
          <div style={{ padding:16, borderRadius:8, background: status === 'approved' ? 'rgba(0,255,136,0.1)' : 'rgba(255,68,102,0.1)', color: status === 'approved' ? '#00ff88' : '#ff4466' }}>
            {status === 'approved' ? '✅ Transaction Approved' : status === 'rejected' ? '❌ Transaction Rejected' : status}
          </div>
        )}
      </div>
    </div>
  )
}
