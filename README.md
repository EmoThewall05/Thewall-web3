# The Wall — Web3 Wallet

**Protect your invisible valuable currencies.**

[![Web3 Wallet](https://img.shields.io/badge/Web3-Wallet-blueviolet?style=flat-square)](https://thewall-web3.emothewall.online)
[![Chains](https://img.shields.io/badge/Chains-38-cyan?style=flat-square)](#supported-chains)
[![Gasless](https://img.shields.io/badge/Gasless-25%20networks-green?style=flat-square)](#gasless-sends)
[![No Seed Phrase](https://img.shields.io/badge/No%20Seed%20Phrase-✓-orange?style=flat-square)](#wallet-access)
[![Next.js](https://img.shields.io/badge/Next.js-15-black?style=flat-square)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?style=flat-square)](https://www.typescriptlang.org)
[![License](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

The Wall is a multi-chain Web3 wallet and trading dashboard. Users can create an embedded wallet with email or a passkey, connect an external wallet, send assets, swap, bridge, follow copy-trade leaders, and trade inside KYC-gated P2P communities.

Built by **Thewin (Dwin 05)** · India → Dubai  
Built on phone with **Termux + Acode**

**Live app:** [thewall-web3.emothewall.online](https://thewall-web3.emothewall.online)

---

## Features

### Wallet access

- **Embedded wallets without a seed phrase.** Privy login supports email and passkey, then creates Ethereum and Solana embedded wallets for users who need one.
- **Smart Wallet connect.** `components/SmartWalletConnect.tsx` waits for Privy, creates a Solana wallet when needed, records signup through `/api/wallet/track-signup`, and returns the EVM address, email, and Solana address to the dashboard.
- **External wallets.** Reown AppKit (WalletConnect) connects browser and mobile wallets. AppKit is configured for email plus Google, X, Discord, GitHub, and Apple.
- **PWA / TWA.** The app ships a web manifest, service worker, and Android Trusted Web Activity build (`twa-manifest.json`).

### Portfolio and markets

- **38-network dashboard.** Home, Trade, Community, Markets, Copy, and Settings tabs cover balances, sends, swaps, bridges, and market data.
- **Native and token balances.** `/api/balance`, `/api/tokenbalances`, and `/api/portfolio` load native coins and tokens across supported chains.
- **USD prices.** `/api/prices` and `/api/alchemy-prices` supply live prices. `/api/chart` serves CoinGecko candles for ETH, BTC, SOL, ARB, BNB, MON, USDC, and USDT over 1 / 7 / 30 / 90 / 365 days.
- **Transaction history.** `/api/txhistory` returns recent activity for the connected wallet.
- **NFTs.** `/api/nfts` loads NFT holdings for display in the wallet.
- **News.** `/api/news` pulls a live crypto RSS feed and sanitizes titles and links before they reach the UI.
- **Price alerts.** Users can set above/below alerts that fire as browser notifications.
- **Stocks feed.** `/api/stocks` supplies the markets view with stock quotes alongside crypto.

### Sends, swaps, and bridges

- **Unified send API.** `POST /api/send` prepares, sponsors, simulates, and broadcasts transfers for Solana, Bitcoin, and every configured EVM chain.
- **Transaction simulation.** `POST /api/send` can simulate an EVM transfer. `POST /api/swap` with `action: "simulate"` asks 1inch for gas and route data before the user proceeds.
- **Withdraw approvals.** `/withdraw`, `/withdraw-eth`, and `/approve` create and poll records through `/api/auth/approve`. TOTP uses `/api/auth/totp`.
- **Token swap.** `POST /api/swap` quotes through 1inch when `ONEINCH_API_KEY` is set, and otherwise through LI.FI, on Ethereum, Arbitrum, BNB Chain, and Base. It returns an unsigned transaction for the connected wallet to sign. ERC-20 swaps request an exact-amount approval. The existing 1inch fee stays **1.0%** standard and **0.3%** Premium.
- **Cross-chain bridge.** `POST /api/bridge` quotes through LI.FI for ETH, ARB, OP, BASE, BNB, and POL/MATIC, including estimated time, USD fees, and route. A connected wallet receives the unsigned LI.FI `transactionRequest` and signs it. `action: "status"` polls LI.FI for the bridge result.
- **DApp shortcuts.** The dashboard links Uniswap, OpenSea, Aave, 1inch, Compound, and Raydium.

### Gasless sends

Gas sponsorship is defined in `lib/gasless.ts` and `lib/evmChains.ts`.

| Provider | Networks |
|---|---|
| Solana fee-payer relayer | Solana |
| Alchemy Gas Manager (BSO) | Ethereum, Arbitrum, OP Mainnet, Base, Polygon PoS, Monad, BNB Chain, opBNB, Celo, Cronos, Berachain, ApeChain, Soneium, Fraxtal, Ink, Unichain, Shape, Gensyn, Hyperliquid, Plasma, Edge, Stable, Elysium Mainnet |
| Alchemy on-chain paymaster | MegaETH |

That is **25 gasless networks**: Solana + 23 BSO EVM chains + MegaETH.

- Users confirm sponsorship once through `GaslessConsentBanner`. The choice is stored under `thewall.gaslessConsent.v1`.
- `prepare-gasless`, `send-gasless`, and Solana `sponsor` require a signed wallet session for the `from` wallet.
- Sponsor attempts are limited per wallet and per IP. After deploy, apply `supabase/migrations/20261229213000_gas_sponsor_rate_limits.sql`. Until that table exists, the route uses in-memory limits.
- If `ALCHEMY_GAS_POLICY_ID` is missing, or sponsorship is declined, the send falls back to user-paid gas.
- Chains outside the gasless set still send normally; the user pays gas.

### Premium, EmoCoins, and referrals

EmoCoins (EMC) are tracked per wallet in Supabase (`wallet_emo_coins`). Reads and writes go through the service-role client.

| Spec | Standard | Premium |
|---|---|---|
| Swap / send fee | 1.0% | 0.3% |
| EMC claim amount | 10 EMC | 10 EMC |
| Claim cooldown | 24 hours | 6 hours |
| Premium purchase | — | 500 EMC for 30 days, or ₹210/month checkout |
| Platform fee on quotes | 1.0% | 0.3%, with an optional free-tx allowance from `check_and_consume_free_tx` |

- `GET /api/emocoin/claim?address=` returns EMC balance, last claim, and Premium status.
- `POST /api/emocoin/claim` credits the claim when the cooldown has elapsed.
- `GET /api/emocoin/premium?address=` returns whether Premium is active.
- `POST /api/emocoin/premium` spends 500 EMC and extends Premium by 30 days.
- The dashboard can also start a ₹210/month Premium checkout.
- `POST /api/referral/apply` records a referral. After the referred wallet claims, rewards are paid: **50 / 20 EMC** when the referrer is Premium, otherwise **20 / 10 EMC**. Self-referral and duplicate referrals are rejected.

### Copy trading

- `GET /api/copytrade/leaders` lists leaders.
- `POST /api/copytrade/become-leader` registers the connected wallet as a leader.
- `POST /api/copytrade/follow` follows a leader so later trades can be mirrored.
- The Copy tab also includes a community chat log for leaders and followers.

### P2P communities

Peer-to-peer trading runs inside owner-operated communities.

1. **Create is KYC-gated.** `/p2p-community/create` sends the owner through `/p2p-community/kyc` first.
2. **KYC documents** (passport, driving licence, or national ID) upload through signed URLs: `/api/p2p-kyc/upload-url`, `/api/p2p-kyc/complete`, `/api/p2p-kyc/signed-url`. Files stay in a private bucket.
3. **Email OTP.** `/api/p2p-send-otp` and `/api/p2p-verify` verify members.
4. **Discovery.** `/p2p-community` lists communities with search and an All / Mine filter, plus member counts.
5. **Offers.** Members post buy/sell offers in EMC and the supported chain currencies. The UI loads them with the `list_p2p_offers` RPC.
6. **Owner controls.** `/p2p-community/[id]/manage` lets the owner approve or reject members and review trades. Those actions go through `/api/p2p-owner` after a signed wallet challenge.
7. **Trade proofs.** Buyers and sellers upload proof images through `/api/p2p-transaction-proofs/*` after a signed wallet challenge. Reads use short-lived signed URLs for the verified buyer, seller, or community owner.
8. **Community chat.** `/api/p2p-chat` backs in-community messaging. `PeguardChatWidget` is mounted on community pages.

### Emowall AI

- The butterfly assistant (`EmowallButterfly`, `EmowallChat`) answers wallet, swap, chain, and security questions.
- `/api/ai` relays chat to the Emowall worker after a signed wallet session.
- `/api/gemini` is the chat route. It uses `GEMINI_API_KEY` when that key is set. If it is not set, it falls back to Cloudflare Workers AI and then needs `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.
- `/api/gemini-relay` forwards raw Gemini `generateContent` requests and needs `GEMINI_API_KEY`.

### Safety controls

- **PIN freeze.** Settings can set a 6-digit PIN and freeze the wallet. Unfreeze requires the same PIN. Freeze blocks sends from the UI immediately.
- **TOTP.** `/api/auth/totp` enrolls a per-wallet authenticator secret after a signed wallet challenge, and verifies 6-digit codes. The shared `TOTP_SECRET` is never returned to the browser.
- **Account deletion.** `/delete-account` is the public deletion page.
- **Privacy policy.** `/privacy-policy`.
- **Alchemy webhooks.** `/api/webhooks/alchemy` verifies `x-alchemy-signature` with `ALCHEMY_WEBHOOK_SECRET`. `/api/webhook/base` verifies it with `BASE_WEBHOOK_SECRET`. Each route rejects the request when its secret is missing or the signature is bad.

---

## Supported chains

Canonical EVM config lives in `lib/evmChains.ts` (chain id, Alchemy network slug, symbol, colour, gasless flag). Solana and Bitcoin are handled beside that list.

**Core**

| Name | Symbol | Network | RPC |
|---|---|---|---|
| Earth | ETH | Ethereum | Alchemy |
| Soul | SOL | Solana | Alchemy / Helius |
| Moon | MON | Monad | Alchemy |
| Orbit | ARB | Arbitrum | Alchemy |
| Birth | BTC | Bitcoin | Alchemy |
| Base | BASE | Base | Alchemy |

**All EVM networks (36)**

Ethereum · Arbitrum · OP Mainnet · Base · Polygon PoS · Monad · BNB Chain · opBNB · Zora · Celo · Cronos · Berachain · ApeChain · Soneium · Fraxtal · Ink · Boba Network · X Layer · Unichain · Shape · Anime · MegaETH · Gensyn · DATA Network (Story) · Hyperliquid · Plasma · Edge · Mythos · Scroll · Sonic · Sei · Abstract · CrossFi · Metis · Stable · Elysium Mainnet

**Also supported:** Solana (SOL) and Bitcoin (BTC).  
**Total:** 38 networks.

---

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router) + React 18 |
| Language | TypeScript 5 |
| Styling | CSS modules + `app/globals.css` |
| RPC and gas | Alchemy (EVM + Solana), optional Helius for Solana |
| Embedded wallets | Privy (email, passkey, ETH + SOL embedded wallets) |
| External wallets | Reown AppKit / WalletConnect |
| Swap | 1inch |
| Bridge | LI.FI |
| Market data | CoinGecko, Alchemy Prices, CoinDesk RSS |
| AI | Emowall worker + Gemini routes |
| Database and storage | Supabase (Postgres, RLS, private KYC and proof buckets) |
| Hosting | Vercel |
| Mobile wrapper | PWA + Bubblewrap TWA |

---

## Quick start

### Prerequisites

- Node.js 18+
- npm

### Install

```bash
git clone https://github.com/EmoThewall05/Thewall-web3.git
cd Thewall-web3
npm install
```

Create `.env.local` (never commit secrets):

```bash
# Alchemy RPC + Gas Manager — server-only, never NEXT_PUBLIC
ALCHEMY_API_KEY=your_alchemy_api_key
ALCHEMY_GAS_POLICY_ID=your_gas_policy_id
# Optional Solana Gas Manager policy; falls back to ALCHEMY_GAS_POLICY_ID
ALCHEMY_SOLANA_GAS_POLICY_ID=your_solana_gas_policy_id

# Privy embedded wallets
NEXT_PUBLIC_PRIVY_APP_ID=your_privy_app_id

# WalletConnect / Reown
NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=your_project_id

# Solana
THEWALL_SOUL_KEY=your_solana_alchemy_key
HELIUS_API_KEY=your_helius_api_key
SOLANA_RELAYER_SECRET_KEY=your_solana_relayer_secret_key_base64

# Swap and bridge
ONEINCH_API_KEY=your_1inch_api_key
LIFI_API_KEY=your_lifi_api_key

# Wallet-specific RPC keys used by balances, NFTs, and history
THEWALL_EARTH_MAIN_KEY=your_ethereum_alchemy_key
# Prices are fetched server-side with ALCHEMY_API_KEY. Do not put that key in a NEXT_PUBLIC_ variable.
NEXT_PUBLIC_GAS_POLICY_ID=your_public_gas_policy_id
# Do not set NEXT_PUBLIC_SOLANA_KEY. Browser Solana RPC goes through /api/solana
# using the server-only THEWALL_SOUL_KEY.

# AI
# /api/gemini-relay needs GEMINI_API_KEY.
# /api/gemini uses GEMINI_API_KEY when set. If it is unset, /api/gemini falls back
# to Cloudflare Workers AI and needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.
# /api/ai relays to the Emowall worker and does not use these keys.
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=optional_gemini_model
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_API_TOKEN=your_cloudflare_api_token

# P2P worker guard
THEWALL_P2P_GUARD_KEY=your_p2p_guard_key

# Stocks (optional UI)
FINNHUB_API_KEY=your_finnhub_api_key
NEXT_PUBLIC_STOCKS_ENABLED=true

# Webhooks
# Required for the matching route. Copy each signing key from the Alchemy
# dashboard: Webhooks → open that webhook → Signing Key at the top right.
# These are per-webhook signing keys, not the team Auth Token.
# /api/webhooks/alchemy uses ALCHEMY_WEBHOOK_SECRET.
# /api/webhook/base uses BASE_WEBHOOK_SECRET.
ALCHEMY_WEBHOOK_SECRET=your_alchemy_webhook_signing_key
BASE_WEBHOOK_SECRET=your_base_webhook_signing_key

# Supabase
SUPABASE_URL=your_supabase_url
SUPABASE_ANON_KEY=your_supabase_anon_key
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
# Server-only. Required for wallet_emo_coins and private KYC / proof signed URLs.
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# Security
# Legacy shared verifier for users who enrolled before per-wallet TOTP.
# Rotate this value; it was previously exposed by GET /api/auth/totp.
# After rotation, old authenticator entries still generate codes from the previous
# secret, so those users cannot pass TOTP checks until they enroll a per-wallet
# authenticator from Settings → Security.
TOTP_SECRET=your_totp_secret
# Server-only key used to encrypt per-wallet TOTP secrets and sign wallet sessions.
# Generate with: openssl rand -hex 32
TOTP_ENCRYPTION_KEY=your_64_char_hex_key
# Apply supabase/migrations/20261229184500_wallet_totp_secrets.sql before enrollment.
```

```bash
npm run dev      # http://localhost:3000
npm run build
npm start
```

Database migrations live in `supabase/migrations/`. Historical one-off patch scripts live in [`scripts/patches/`](scripts/patches/).

---

## API reference

These routes exist in `app/api/`.

### Wallet and chain data

| Method | Path | Role |
|---|---|---|
| `GET` | `/api/balance` | Native balances |
| `GET` | `/api/tokenbalances` | Token balances |
| `GET` | `/api/portfolio` | Portfolio snapshot |
| `GET` | `/api/prices` | USD prices |
| `GET` | `/api/chart` | Price candles |
| `GET` | `/api/txhistory` | Transaction history |
| `GET` | `/api/nfts` | NFT holdings |
| `GET` | `/api/news` | Crypto news |
| `GET` | `/api/stocks` | Stock quotes |
| `GET` `POST` | `/api/alchemy-prices` | Alchemy price feed |
| `GET` `POST` | `/api/solana` | Solana balance/health, plus an allowlisted JSON-RPC proxy for `getLatestBlockhash` |
| `POST` | `/api/wallet/track-signup` | Record a new embedded wallet |

### Trade and send

| Method | Path | Role |
|---|---|---|
| `POST` | `/api/send` | Prepare, simulate, and broadcast. Gas sponsorship requires a signed wallet session for `from` |
| `POST` | `/api/swap` | 1inch quote and simulate |
| `POST` | `/api/bridge` | LI.FI quote and transaction request |

### Auth and approval

| Method | Path | Role |
|---|---|---|
| `GET` `POST` | `/api/auth/approve` | Create or read a withdraw approval. Approving requires a signed session from the sending wallet. Broadcast checks the signed transaction against the approved payload hash |
| `GET` `POST` | `/api/auth/totp` | GET is closed. Enrollment requires a wallet signature. Verification accepts a 6-digit code and does not require a wallet signature; a wallet address selects that wallet's confirmed secret when one exists, otherwise the legacy shared secret is used |

### EMC, Premium, copy trade

| Method | Path | Role |
|---|---|---|
| `GET` `POST` | `/api/emocoin/claim` | Read or claim EMC after a signed wallet session. Claims are rate-limited per wallet and per IP |
| `GET` `POST` | `/api/emocoin/premium` | Read Premium status or buy with EMC after a signed wallet session |
| `POST` | `/api/referral/apply` | Apply a referral after the referred wallet signs. Bonuses are credited only then |
| `GET` | `/api/copytrade/leaders` | List leaders |
| `POST` | `/api/copytrade/become-leader` | Register as leader |
| `POST` | `/api/copytrade/follow` | Follow a leader |

### P2P

| Method | Path | Role |
|---|---|---|
| `POST` | `/api/p2p-send-otp` | Send email OTP |
| `POST` | `/api/p2p-verify` | Verify OTP |
| `POST` | `/api/p2p-kyc/upload-url` | Signed KYC upload URL after a signed wallet session |
| `POST` | `/api/p2p-kyc/complete` | Mark KYC upload complete after a signed wallet session |
| `POST` | `/api/p2p-kyc/signed-url` | Signed KYC read URL after a signed wallet session |
| `POST` | `/api/p2p-kyc/status` | Owner KYC status only, after a signed wallet session |
| `POST` | `/api/p2p-kyc/submit` | Submit owner KYC after a signed wallet session |
| `POST` | `/api/p2p-wallet` | Signed wallet challenge and short-lived P2P session |
| `POST` | `/api/p2p-transaction` | Read one transaction after a signed wallet session |
| `POST` | `/api/p2p-transaction-proofs/upload-url` | Signed proof upload URL after a signed wallet session |
| `POST` | `/api/p2p-transaction-proofs/complete` | Mark proof upload complete after a signed wallet session |
| `POST` | `/api/p2p-transaction-proofs/signed-url` | Signed proof read URL after a signed wallet session |
| `POST` | `/api/p2p-chat` | Community chat |
| `POST` | `/api/p2p-owner` | Owner join-request and trade decisions after a signed wallet challenge |

### AI and webhooks

| Method | Path | Role |
|---|---|---|
| `POST` | `/api/ai` | Emowall AI chat after a signed wallet session |
| `POST` | `/api/gemini` | Chat route. Uses `GEMINI_API_KEY` when set; otherwise Cloudflare Workers AI with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` |
| `POST` | `/api/gemini-relay` | Gemini `generateContent` relay. Needs `GEMINI_API_KEY` |
| `POST` | `/api/webhooks/alchemy` | Alchemy webhook. Requires a valid `x-alchemy-signature` |
| `POST` | `/api/webhook/base` | Base webhook. Requires a valid `x-alchemy-signature` from `BASE_WEBHOOK_SECRET` |

---

## Repository layout

```
app/                 Next.js pages and API routes
components/          Wallet, AI, Premium, gasless, and P2P UI
lib/                 Chain config, gasless helpers, Supabase clients
public/              Static assets, PWA manifest, service worker
supabase/migrations/ Canonical SQL migrations
scripts/patches/     Historical one-off patch scripts, kept for reference
```

---

## Ddott.TV × The Wall

The Wall is the EMC hub for the Dwin Universe, including **Ddott.TV**, the Malayalam OTT and creator platform.

- Watch content on Ddott.TV and earn EmoCoins
- Convert Ddott coins → EMC and redeem through The Wall
- Leaderboard rewards paid in EMC
- Live wallet balance visible inside the Ddott.TV app
- Creator tips and payments routed through The Wall

Watch. Earn. Own. — Powered by EmoCoins

Ddott.TV: [ddott.live](https://ddott.live)

---

## Dwin Universe

All listed apps share EmoCoins (EMC). The Wall is the wallet and redemption hub.

| Project | Description | Link |
|---|---|---|
| Ddott.TV | Malayalam OTT and creator platform | [ddott.live](https://ddott.live) |
| Emobies | Mobile repair platform | [web.e-mobies.com](https://web.e-mobies.com) |
| Emowall AI 2.0 | Family safety AI | [emowall-ai-2.0.emothewall.online](https://emowall-ai-2.0.emothewall.online) |
| The Wall | Web3 wallet and EMC hub (this repo) | [thewall-web3.emothewall.online](https://thewall-web3.emothewall.online) |
| Emo Robos | Robotics and automation | Coming soon |
| Emo AI Pro | Emotional AI platform | Coming soon |
| Emo-Key API | Ecosystem key generator | Internal |

---

## Roadmap

- [x] Expand gas sponsorship to Alchemy-supported chains (25 networks)
- [ ] Mobile app (Flutter)
- [ ] Multi-sig wallets
- [ ] Advanced portfolio analytics
- [ ] DeFi yield farming
- [ ] NFT marketplace integration
- [ ] Hardware wallet support
- [ ] Ddott.TV deep integration — in-app wallet widget
- [ ] EmoCoins staking
- [ ] Copy trading performance analytics

---

## Creator

**Thewin (Emobies05)**  
India → Dubai  
Self-taught developer. Built on phone with Termux + Acode.  
GitHub: [@EmoThewall05](https://github.com/EmoThewall05)

## License

MIT License — see [LICENSE](LICENSE).
