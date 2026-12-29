'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import { useAppKitAccount } from '@reown/appkit/react';
import { getSupabaseBrowser } from '@/lib/supabase';
import { p2pWalletFetch } from '@/lib/p2pWalletClient';
import {
  P2P_TRANSACTION_PROOF_MAX_BYTES,
  P2P_TRANSACTION_PROOFS_BUCKET,
  resolveProofMimeType,
  walletsMatch,
} from '@/lib/p2pTransactionProofs';

type SignedProofUrl = {
  stored: string;
  path: string;
  side: 'buyer' | 'seller';
  signedUrl: string;
  expiresIn: number;
};

export default function TransactionPage() {
  const { txId } = useParams<{ txId: string }>();
  const { address } = useAppKitAccount();
  const supabase = getSupabaseBrowser();

  const [tx, setTx] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [proofText, setProofText] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [proofPreviews, setProofPreviews] = useState<{ buyer?: string; seller?: string }>({});
  const [proofPreviewRefresh, setProofPreviewRefresh] = useState(0);
  const verifyTriggered = useRef(false);

  const loadTx = useCallback(async () => {
    if (!address) {
      setTx(null);
      setLoading(false);
      return;
    }
    try {
      const res = await p2pWalletFetch(address, '/api/p2p-transaction', {
        transaction_id: txId,
      });
      const payload = await res.json();
      if (!res.ok) {
        setTx(null);
        setError(payload.error || 'Failed to load transaction');
      } else {
        setTx(payload.transaction);
        setError('');
      }
    } catch (err: any) {
      setTx(null);
      setError(err.message || 'Failed to load transaction');
    }
    setLoading(false);
  }, [txId, address]);

  useEffect(() => {
    loadTx();
  }, [loadTx]);

  useEffect(() => {
    if (!tx?.id) return;
    const interval = setInterval(loadTx, 5000);
    return () => clearInterval(interval);
  }, [loadTx, tx?.id]);

  // Auto-trigger worker verification once both proofs are in (status flips to 'verifying')
  useEffect(() => {
    if (tx?.status === 'verifying' && !verifyTriggered.current) {
      verifyTriggered.current = true;
      const wallet = address
      if (!wallet) {
        verifyTriggered.current = false
        return
      }
      import('@/lib/p2pWalletClient').then(({ ensureP2pWalletSession }) => ensureP2pWalletSession(wallet)).then(() => fetch('/api/p2p-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ transaction_id: tx.id }),
      })).catch(() => {
        // Silent fail — next poll will still show status; could retry later
        verifyTriggered.current = false;
      });
    }
  }, [tx?.status, tx?.id]);

  const isBuyer = tx && walletsMatch(address, tx.buyer_wallet_address);
  const isSeller = tx && walletsMatch(address, tx.seller_wallet_address);
  const myProof = isBuyer ? tx?.buyer_proof : isSeller ? tx?.seller_proof : null;

  useEffect(() => {
    const interval = setInterval(() => setProofPreviewRefresh((value) => value + 1), 90_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const loadProofPreviews = async () => {
      if (!address || !tx?.id) {
        setProofPreviews({});
        return;
      }
      if (!tx.buyer_proof_image_url && !tx.seller_proof_image_url) {
        setProofPreviews({});
        return;
      }

      try {
        const res = await p2pWalletFetch(address, '/api/p2p-transaction-proofs/signed-url', {
          transaction_id: tx.id,
        });
        const payload = await res.json();
        if (!res.ok) {
          setProofPreviews({});
          return;
        }
        const next: { buyer?: string; seller?: string } = {};
        for (const item of (payload.urls || []) as SignedProofUrl[]) {
          if (item.side === 'buyer') next.buyer = item.signedUrl;
          if (item.side === 'seller') next.seller = item.signedUrl;
        }
        setProofPreviews(next);
      } catch {
        setProofPreviews({});
      }
    };

    loadProofPreviews();
  }, [address, tx?.id, tx?.buyer_proof_image_url, tx?.seller_proof_image_url, proofPreviewRefresh]);

  const handleSubmitProof = async () => {
    if (!address || !tx) return;
    if (!proofText) return setError('Add a note describing your payment/transfer');

    setSubmitting(true);
    setError('');

    let imagePath: string | null = null;
    if (proofFile) {
      try {
        const mimeType = resolveProofMimeType(proofFile);
        if (!mimeType) {
          throw new Error('Only JPEG, PNG, WebP, HEIC, and HEIF images are allowed');
        }
        if (proofFile.size <= 0 || proofFile.size > P2P_TRANSACTION_PROOF_MAX_BYTES) {
          throw new Error('Each proof image must be 5 MB or smaller');
        }

        const signedRes = await p2pWalletFetch(address, '/api/p2p-transaction-proofs/upload-url', {
          transaction_id: tx.id,
          content_type: mimeType,
          file_size: proofFile.size,
          file_name: proofFile.name,
        });
        const signed = await signedRes.json();
        if (!signedRes.ok) throw new Error(signed.error || 'Failed to start proof upload');

        const { error: uploadError } = await supabase.storage
          .from(P2P_TRANSACTION_PROOFS_BUCKET)
          .uploadToSignedUrl(signed.path, signed.token, proofFile, { contentType: mimeType });
        if (uploadError) throw uploadError;

        const completeRes = await p2pWalletFetch(address, '/api/p2p-transaction-proofs/complete', {
          transaction_id: tx.id,
          path: signed.path,
        });
        const complete = await completeRes.json();
        if (!completeRes.ok) throw new Error(complete.error || 'Proof upload verification failed');
        imagePath = complete.path as string;
      } catch (err: any) {
        setError(err.message || 'Failed to upload proof image');
        setSubmitting(false);
        return;
      }
    }

    const { error } = await (supabase.rpc as any)('submit_p2p_transaction_proof', {
      p_transaction_id: tx.id,
      p_wallet_address: address,
      p_proof: proofText,
      p_proof_image_url: imagePath,
    });
    setSubmitting(false);

    if (error) {
      setError(error.message);
      return;
    }
    loadTx();
  };

  if (!address) return <div style={{ padding: '24px', color: '#e8f4fd' }}>Connect your wallet to view this transaction.</div>;
  if (loading) return <div style={{ padding: '24px', color: '#e8f4fd' }}>Loading transaction...</div>;
  if (!tx) return <div style={{ padding: '24px', color: '#e8f4fd' }}>{error || 'Transaction not found.'}</div>;

  const statusColor: Record<string, string> = {
    pending: '#ffd700',
    verifying: '#00b3f7',
    awaiting_owner: '#a855f7',
    approved: '#00ff88',
    rejected: '#ff4466',
  };

  return (
    <div style={{ padding: '16px', maxWidth: '480px', margin: '0 auto', color: '#e8f4fd', fontFamily: 'var(--font-mono, monospace)' }}>
      <h2 style={{ fontSize: '20px', marginBottom: '4px' }}>🦋 Transaction</h2>
      <p style={{ fontSize: '11px', color: 'rgba(232,244,253,0.4)', marginBottom: '16px' }}>{tx.id}</p>

      <div style={{ padding: '16px', borderRadius: '8px', background: '#070d14', border: '1px solid rgba(0,179,247,0.12)', marginBottom: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '6px' }}>
          <span style={{ color: 'rgba(232,244,253,0.5)' }}>Status</span>
          <span style={{ fontWeight: 700, color: statusColor[tx.status] || '#e8f4fd' }}>
            {tx.status.replace('_', ' ').toUpperCase()}
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '6px' }}>
          <span style={{ color: 'rgba(232,244,253,0.5)' }}>Amount</span>
          <span>{tx.amount} {tx.currency}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
          <span style={{ color: 'rgba(232,244,253,0.5)' }}>Your role</span>
          <span>{isBuyer ? 'Buyer' : isSeller ? 'Seller' : 'Observer'}</span>
        </div>
      </div>

      {error && (
        <div style={{ marginBottom: '16px', padding: '12px', borderRadius: '8px', background: 'rgba(255,68,102,0.1)', border: '1px solid #ff4466', color: '#ff4466', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {(isBuyer || isSeller) && tx.status === 'pending' && !myProof && (
        <div style={{ padding: '16px', borderRadius: '8px', background: '#070d14', border: '1px solid rgba(0,179,247,0.12)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '14px', fontWeight: 700 }}>Submit your proof</h3>
          <textarea
            placeholder="Describe your payment (UTR / txn ref / notes)"
            value={proofText}
            onChange={(e) => setProofText(e.target.value)}
            rows={3}
            style={{ width: '100%', padding: '12px', borderRadius: '8px', background: '#0c1520', border: '1px solid rgba(0,179,247,0.12)', color: '#e8f4fd', fontFamily: 'inherit', fontSize: '14px' }}
          />
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
            onChange={(e) => setProofFile(e.target.files?.[0] || null)}
            style={{ fontSize: '13px', color: 'rgba(232,244,253,0.5)' }}
          />
          <button
            onClick={handleSubmitProof}
            disabled={submitting}
            style={{ width: '100%', padding: '13px', borderRadius: '8px', background: '#00b3f7', color: '#00131c', fontWeight: 700, border: 'none', fontFamily: 'inherit', fontSize: '14px', cursor: 'pointer', opacity: submitting ? 0.5 : 1 }}
          >
            {submitting ? 'Submitting...' : 'Submit Proof'}
          </button>
        </div>
      )}

      {(proofPreviews.buyer || proofPreviews.seller) && (
        <div style={{ padding: '16px', borderRadius: '8px', background: '#070d14', border: '1px solid rgba(0,179,247,0.12)', marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '14px', fontWeight: 700 }}>Proof images</h3>
          {proofPreviews.buyer && (
            <div>
              <p style={{ fontSize: '12px', color: 'rgba(232,244,253,0.5)', marginBottom: '6px' }}>Buyer proof</p>
              <a href={proofPreviews.buyer} target="_blank" rel="noreferrer">
                <img src={proofPreviews.buyer} alt="Buyer proof" style={{ width: '100%', borderRadius: '8px', border: '1px solid rgba(0,179,247,0.12)' }} />
              </a>
            </div>
          )}
          {proofPreviews.seller && (
            <div>
              <p style={{ fontSize: '12px', color: 'rgba(232,244,253,0.5)', marginBottom: '6px' }}>Seller proof</p>
              <a href={proofPreviews.seller} target="_blank" rel="noreferrer">
                <img src={proofPreviews.seller} alt="Seller proof" style={{ width: '100%', borderRadius: '8px', border: '1px solid rgba(0,179,247,0.12)' }} />
              </a>
            </div>
          )}
        </div>
      )}

      {(isBuyer || isSeller) && myProof && tx.status === 'pending' && (
        <p style={{ fontSize: '14px', color: 'rgba(232,244,253,0.5)' }}>
          ✅ Your proof submitted. Waiting for the other party to submit theirs.
        </p>
      )}

      {tx.status === 'verifying' && (
        <p style={{ fontSize: '14px', color: '#00b3f7' }}>🔍 Verification in progress — please wait.</p>
      )}

      {tx.status === 'awaiting_owner' && (
        <p style={{ fontSize: '14px', color: '#a855f7' }}>⏳ Waiting for community owner's final decision.</p>
      )}

      {tx.status === 'approved' && (
        <p style={{ fontSize: '14px', color: '#00ff88' }}>✅ Transaction approved and completed.</p>
      )}

      {tx.status === 'rejected' && (
        <p style={{ fontSize: '14px', color: '#ff4466' }}>❌ Transaction was rejected.</p>
      )}
    </div>
  );
}
