# Historical patch scripts

This folder holds one-off, hotfix, and ad-hoc helper files that were previously scattered in the repository root. They are kept for history and local debugging. The Next.js app, production build, and CI leave these files unused.

Review the target file before re-running any script. Most scripts rewrite source in place and assume they are started from the **repository root**, because they open paths such as `app/page.tsx` or `next.config.js`.

```bash
# From the repository root, if you ever need to inspect or re-run one:
python3 scripts/patches/fix_layout.py
```

## What lives here

| Kind | Count | Notes |
|---|---|---|
| Python hotfix / codegen scripts | 75 | `add_*.py`, `fix_*.py`, `patch_*.py`, `shrink_*.py`, plus a few named helpers |
| Diagnostic script | 1 | `check_chains.js` |
| Ad-hoc SQL helper | 1 | `p2p_offers_migration.sql` |

Production app code stays in `app/`, `components/`, `lib/`, `public/`, and `supabase/`. Canonical database migrations stay in `supabase/migrations/`.

## Catalog

### Feature-add scripts (`add_*.py`)

| File | Purpose |
|---|---|
| `add_alchemy_key.py` | Append `NEXT_PUBLIC_ALCHEMY_API_KEY` to `.env.local` from stdin |
| `add_auto_solana_create.py` | Auto-create a Solana wallet in `components/SmartWalletConnect.tsx` |
| `add_bridge_api.py` | Create `app/api/bridge/route.ts` under `~/Thewall-web3` |
| `add_chain_logos.py` | Insert chain logos into `app/page.tsx` |
| `add_copytrade_state.py` | Add copy-trade React state on the home page |
| `add_copytrade_tab.py` | Add the Copy Trade tab UI on the home page |
| `add_debug_alert.py` | Temporary debug alert in `SmartWalletConnect.tsx` |
| `add_follow_function.py` | Add the copy-trade follow handler |
| `add_follow_state.py` | Add follow-related state on the home page |
| `add_follow_ui.py` | Add follow buttons and related UI |
| `add_gas_policy.py` | Append a gas-policy env var to `.env.local` from stdin |
| `add_leader_buttons_modals.py` | Add leader buttons and modals for copy trading |
| `add_leader_functions.py` | Add become-leader helper functions |
| `add_leader_state.py` | Add leader-related React state |
| `add_send_function.py` | Add the send-transaction helper on the home page |
| `add_solana_wallet.py` | Wire Solana wallet creation in `app/providers.tsx` |
| `add_swap_api.py` | Create `app/api/swap/route.ts` under `~/Thewall-web3` |

### Hotfix scripts (`fix_*.py`)

| File | Purpose |
|---|---|
| `fix_accountkit_config.py` | Patch `lib/accountKitConfig.ts` |
| `fix_add_css_import.py` | Restore CSS imports in `app/layout.tsx` |
| `fix_add_import.py` | Restore a missing import in `app/page.tsx` |
| `fix_base_price.py` | Fix Base price handling in `app/api/prices/route.ts` |
| `fix_bottom_block.py` | Repair the bottom action block on the home page |
| `fix_bottom_v2.py` | Second pass on the bottom action block |
| `fix_bottom_v3.py` | Third pass on the bottom action block |
| `fix_butterfly_logo.py` | Fix butterfly logo markup and CSS |
| `fix_close2.py` | Close an unclosed JSX/HTML block (pass 2) |
| `fix_close3.py` | Close an unclosed JSX/HTML block (pass 3) |
| `fix_close4.py` | Close an unclosed JSX/HTML block (pass 4) |
| `fix_compact_spacing.py` | Tighten spacing in page CSS and TSX |
| `fix_compact_ui.py` | Compact home-page layout |
| `fix_compact_ui2.py` | Second compact-layout pass |
| `fix_css_path.py` | Correct the Account Kit CSS import path |
| `fix_extra_div.py` | Remove a stray extra `<div>` |
| `fix_farcaster_fallback.py` | Add a Farcaster webpack fallback in `next.config.js` |
| `fix_follow_order.py` | Reorder follow UI on the home page |
| `fix_hide_smartwallet.py` | Hide the smart-wallet block in a given UI state |
| `fix_hook_name.py` | Rename a hook in `SmartWalletConnect.tsx` |
| `fix_layout.py` | Patch `app/layout.tsx` |
| `fix_login_redesign.py` | Apply the redesigned login screen |
| `fix_logo_center.py` | Center the logo in `app/page.module.css` |
| `fix_mon_price.py` | Fix Monad price handling in the prices API |
| `fix_next_config.py` | Add x402 webpack fallbacks to `next.config.js` |
| `fix_next_config2.py` | Follow-up `next.config.js` patch |
| `fix_orphan_div.py` | Remove an orphaned `<div>` |
| `fix_orphan_div2.py` | Second orphaned-`<div>` cleanup |
| `fix_page_smartwallet.py` | Fix smart-wallet rendering on the home page |
| `fix_page_solana.py` | Fix Solana handling on the home page |
| `fix_privy_dynamic.py` | Load Privy through `next/dynamic` in providers |
| `fix_privy_providers.py` | Rewrite `app/providers.tsx` for Privy |
| `fix_privy_smartwallet.py` | Rewrite `SmartWalletConnect.tsx` for Privy |
| `fix_privy_type_error.py` | Fix a Privy TypeScript error in providers |
| `fix_receive_sol.py` | Fix Solana receive flow on the home page |
| `fix_restore_smartwallet.py` | Restore smart-wallet UI after a regression |
| `fix_smart_wallet_balance.py` | Fix smart-wallet balance display |
| `fix_smart_wallet_text.py` | Fix smart-wallet copy in `SmartWalletConnect.tsx` |
| `fix_sol_display.py` | Fix SOL balance display |
| `fix_sol_holdings.py` | Fix SOL holdings rendering |
| `fix_solana.py` | Patch `app/api/solana/route.ts` |
| `fix_solana_address.py` | Fix Solana address handling in smart-wallet connect |
| `fix_solana_connect.py` | Fix Solana connect flow |
| `fix_solana_type.py` | Fix a Solana TypeScript issue in smart-wallet connect |
| `fix_supabase_debug.py` | Debug-oriented rewrite of `lib/supabase.ts` helpers |
| `fix_supabase_url.py` | Fall back from `NEXT_PUBLIC_SUPABASE_URL` to `SUPABASE_URL` |
| `fix_testnet.py` | Filter testnets in `app/context/wallet.tsx` |
| `fix_track_signup.py` | Track wallet signup from smart-wallet connect |
| `fix_wagmi_version.py` | Pin wagmi-related versions in `package.json` |
| `fix_wallet_case.py` | Normalize wallet address case in the become-leader API |

### Other helpers

| File | Purpose |
|---|---|
| `patch_login.py` | Patch login/connect behavior in `components/EmowallButterfly.tsx` |
| `patch_wallet_socials.py` | Restore email and social login in AppKit config |
| `merge_alchemy_env.py` | Merge Alchemy keys from `.env.vercel.production` into `.env.local` |
| `move_premium_emc.py` | Move the Premium / EMC block on the home page |
| `readme_fix.py` | Historical README rewrite helper |
| `shrink_premium_security.py` | Compact Premium and security sections on the home page |
| `shrink_smart_wallet.py` | Compact the smart-wallet card |
| `shrink_wallet_and_boxes.py` | Compact wallet cards and related boxes |
| `check_chains.js` | Print Reown AppKit network counts, excluding testnets |
| `p2p_offers_migration.sql` | Ad-hoc SQL for `p2p_offers`, proof-image columns, and related RPCs. The live app still calls `list_p2p_offers`. Canonical migrations live in `supabase/migrations/`; this helper sits with the other historical scripts. |

## Build notes

TypeScript is configured to ignore this folder (`tsconfig.json` `exclude`). Next.js compiles application routes only. `package.json` scripts leave these helpers unreferenced.
