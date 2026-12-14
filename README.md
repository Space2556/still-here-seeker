# STILL HERE. — Proof-of-Life Crypto Inheritance & Family Liquidity Audit

**Your crypto shouldn't die with you.**

Between 2.3 and 4 million BTC (11–20% of total supply) is permanently lost — much of it because holders passed away without a safe, practical way for family to inherit self-custody wallets. **STILL HERE.** turns the device that is already with you 24/7 — your **Solana Seeker / Android phone** — into a passive proof-of-life heartbeat backed by an on-chain Solana inheritance vault and a CoinGecko-powered family sellability audit.

## Download & Live Endpoints
- **Installable Android APK (v1.0.0):** [Download still-here-v1.0.0.apk](https://github.com/Space2556/still-here-seeker/releases/download/v1.0.0/still-here-v1.0.0.apk)
- **Solana Devnet Program (`still_here_vault`, `sBPFv3`):** [`HsbzAUrbZuhrsYtrmRYttZG8nRCkgLs5asc3xsmzFogz`](https://explorer.solana.com/address/HsbzAUrbZuhrsYtrmRYttZG8nRCkgLs5asc3xsmzFogz?cluster=devnet)
- **Program Deployment Tx:** [`2DBL4eDd...r9drEjzc`](https://explorer.solana.com/tx/2DBL4eDdjwskAVX4rK7HygnPbqTfZk4arpesR6dt9k8qdU7KmdCdCkMNDz8DEgAMeLSvMUJXy7XXZJVRr9drEjzc?cluster=devnet)
- **Zero-Key CoinGecko Backend Proxy:** https://still-here-api.vercel.app
  - Health Check: https://still-here-api.vercel.app/api/health
  - Sample Long-Tail Legacy Audit: https://still-here-api.vercel.app/api/legacy-report?preset=longtail-demo&currency=usd

---

## Mobile Screenshots

| Proof-of-Life Heartbeat | Vault & Heirs Setup (90s Demo Mode) |
| :---: | :---: |
| ![Pulse](docs/screenshots/01-pulse.png) | ![Vault](docs/screenshots/02-vault.png) |

| CoinGecko Family Sellability Audit | Heir Claim Mode |
| :---: | :---: |
| ![Legacy Audit](docs/screenshots/03-legacy-audit.png) | ![Heir Claim](docs/screenshots/04-heir-claim.png) |

---

## How Coingecko API is used
The Android APK contains **zero CoinGecko API keys**. All CoinGecko requests run server-side inside `api/api/legacy-report.mjs` and `api/api/health.mjs` (hosted on Vercel with `COINGECKO_API_KEY` stored encrypted):

1. **Heir Local Currency Valuation (`/simple/price`):** Fetches live prices for `solana`, `usd-coin`, and `pax-gold` across 10 everyday currencies (`usd`, `ngn`, `eur`, `gbp`, `jpy`, `inr`, `php`, `cad`, `brl`, `kes`) so heirs see their inheritance value in their own home currency.
2. **Solana Long-Tail Token & Pool Reserves (`/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools`):** Reads every SPL & Token-2022 holding in a Solana wallet (plus a curated sample long-tail portfolio when testing empty devnet wallets) and pulls live on-chain USD price, DEX pool reserve depth, and 24-hour trading volume.
3. **Safety & Holder Concentration Signals (`/onchain/networks/solana/tokens/{address}/info`):** Retrieves GeckoTerminal `gt_score`, `holders.count`, and `is_honeypot` checks to flag illiquid or risky long-tail tokens.
4. **Heir-Safe RWA Consolidation Targets (`/coins/markets?category=tokenized-stock`):** Fetches top tokenized stocks alongside `USDC` and `PAXG`, and provides one-tap Jupiter consolidation links for flagged illiquid tokens.
5. **Disclosure & Attribution:** The app explicitly discloses in the UI that `SAFE_FOR_HEIRS`, `SLIPPAGE_RISK`, and `ILLIQUID_TRAP` classifications are computed by *Still Here* from CoinGecko pool/volume/GT data (not CoinGecko ratings) and displays `Data powered by CoinGecko API`.

---

## How Solana Mobile is used
- **Official Solana Mobile Scaffolding:** Scaffolded via `npx solana-mobile@latest create -t expo-web3js-wallet` (`app/`), native Android built into a standalone installable `.apk` via Expo EAS (`com.space2556.stillhere`).
- **Mobile Wallet Adapter (MWA) & Seed Vault:** Connects and signs transactions via `@wallet-ui/react-native-web3js` (`connect` / `signAndSendTransactions`) on Solana Devnet — compatible with Solana Seeker Seed Vault, Phantom, Solflare, and Fake Wallet.
- **Custom `sBPFv3` On-Chain Vault Program (`program/src/lib.rs`):** A 250-byte PDA vault per owner (`seeds = ["vault", owner]`) supporting `initialize_vault`, `update_vault`, `check_in`, `deposit`, `withdraw`, `claim_inheritance`, and `close_vault`. Includes a **90-second Judge Demo Mode** (`60s` check-in + `30s` grace) so judges can test the entire lifecycle live in under 2 minutes.
- **Phone-Native Proof-of-Life UX:** Animated SVG heartbeat countdown ring, tactile `expo-haptics` double-thump check-in feedback, local Android push reminders via `expo-notifications` (including a 5-second test alert button), and read-only Token-2022 check for Seeker Genesis attestation assets.

---

## Repository Layout & Setup

```text
still-here/
  program/   # Native Rust sBPFv3 Solana program (deployed on Devnet)
  api/       # Zero-dependency Vercel proxy keeping COINGECKO_API_KEY off the APK
  app/       # Native Android Expo / React Native app (MWA + Vault + Legacy Audit)
```

### 1. Backend Proxy (`api/`)
```bash
cd api
cp .env.example .env.local
# Set COINGECKO_API_KEY and COINGECKO_API_TYPE (pro or demo)
```

### 2. Mobile App (`app/`)
```bash
cd app
cp .env.example .env
npm install
npx tsc --noEmit
npm run dev
```

### 3. On-Chain Program (`program/`)
Compiled for Devnet `sBPFv3` (`cargo-build-sbf --arch v3` via `.github/workflows/build-program.yml`) and deployed to `HsbzAUrbZuhrsYtrmRYttZG8nRCkgLs5asc3xsmzFogz`.

*Built from scratch Dec 2026 for the Long Tail Solana Hackathon (Seeker Mobile Apps track).*
