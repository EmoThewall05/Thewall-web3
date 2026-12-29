'use client'

export type TradeQuoteView = {
  kind: 'swap' | 'bridge'
  fromLabel: string
  toLabel: string
  fromAmount: string
  toAmount: string
  toAmountMin: string
  slippage: number
  fees: string
  route: string
  network: string
  quotedAt: number
}

export default function TradeConfirm(props: {
  quote: TradeQuoteView
  busy: boolean
  error: string
  onSlippage: (value: number) => void
  onCancel: () => void
  onConfirm: () => void
}) {
  const stale = Date.now() - props.quote.quotedAt > 30_000
  return (
    <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.72)',zIndex:80,display:'flex',alignItems:'flex-end',justifyContent:'center',padding:16}}>
      <div style={{width:'100%',maxWidth:420,background:'var(--bg2)',border:'1px solid var(--border)',borderRadius:16,padding:16}}>
        <div style={{fontFamily:'monospace',fontWeight:700,marginBottom:12}}>Confirm {props.quote.kind}</div>
        <Row label="From" value={`${props.quote.fromAmount} ${props.quote.fromLabel}`} />
        <Row label="To" value={`${props.quote.toAmount} ${props.quote.toLabel}`} />
        <Row label="Minimum received" value={`${props.quote.toAmountMin} ${props.quote.toLabel}`} />
        <Row label="Fees" value={props.quote.fees} />
        <Row label="Route" value={props.quote.route} />
        <Row label="Network" value={props.quote.network} />
        <label style={{display:'block',fontSize:'0.72rem',color:'var(--text-muted)',margin:'10px 0 6px'}}>Slippage % (max 3)</label>
        <input
          type="number"
          min={0.1}
          max={3}
          step={0.1}
          value={props.quote.slippage}
          onChange={(e) => props.onSlippage(Math.min(3, Math.max(0.1, Number(e.target.value) || 0.5)))}
          style={{width:'100%',padding:'10px',background:'var(--bg3)',border:'1px solid var(--border)',borderRadius:8,color:'var(--text)',fontFamily:'monospace'}}
        />
        {stale && <div style={{marginTop:8,fontSize:'0.72rem',color:'#ffd700'}}>Quote is older than 30 seconds and will be refreshed before signing.</div>}
        {props.error && <div style={{marginTop:8,fontSize:'0.72rem',color:'#ff4466'}}>{props.error}</div>}
        <div style={{display:'flex',gap:8,marginTop:14}}>
          <button onClick={props.onCancel} disabled={props.busy} style={{flex:1,padding:'12px',background:'var(--bg3)',border:'1px solid var(--border)',borderRadius:10,color:'var(--text)',fontFamily:'monospace'}}>Cancel</button>
          <button onClick={props.onConfirm} disabled={props.busy} style={{flex:1,padding:'12px',background:'linear-gradient(135deg,#00cc66,#00ff88)',border:'none',borderRadius:10,color:'#04140b',fontFamily:'monospace',fontWeight:700}}>{props.busy ? 'Waiting for wallet...' : 'Confirm and sign'}</button>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{display:'flex',justifyContent:'space-between',gap:12,fontSize:'0.74rem',fontFamily:'monospace',marginBottom:6}}>
      <span style={{color:'var(--text-muted)'}}>{label}</span>
      <span style={{textAlign:'right',wordBreak:'break-word'}}>{value}</span>
    </div>
  )
}
