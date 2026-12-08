# Illustrated ML-KEM: every byte of a real post-quantum key exchange

A static single-page site that runs a complete ML-KEM-768 (FIPS 203) key exchange — KeyGen → Encaps → Decaps — in your browser, seeded with official NIST test vectors. Every byte and every polynomial coefficient can be clicked to trace where it came from, all the way back to the seeds. A final section shows how the 1216-byte X25519MLKEM768 `key_share` in a TLS ClientHello is assembled.

The ML-KEM implementation is our own instrumented code. It is checked against the NIST ACVP vectors in the test suite, and the page re-runs every exchange through [@noble/post-quantum](https://github.com/paulmillr/noble-post-quantum), showing a badge that says whether both implementations agree byte for byte.

The page UI is in Chinese.

## Requirements

- Node.js 22
- npm 10

No API keys, accounts or environment variables are needed.

## Install

```powershell
$repoUrl = 'https://github.com/OWNER/illustrated-mlkem.git'
git clone $repoUrl illustrated-mlkem
cd illustrated-mlkem
npm ci
```

Set `$repoUrl` to this repository's clone URL before running the block: replace `OWNER` with the account that hosts it, or paste the HTTPS URL from the repository's **Code** button.

## Usage

Development server:

```powershell
npm run dev
```

Open http://localhost:5173/illustrated-mlkem/.

Production build and local preview:

```powershell
npm run build
npm run preview
```

Open http://localhost:4173/illustrated-mlkem/.

On the page:

- **Click any cell** (a byte or a coefficient). Its direct sources get a solid fill, its indirect sources get a light fill, and the side panel lists the provenance chain level by level: each step with the steps it was computed from (for example σ ← d, then s ← σ), plus "跳到" (jump to) links. Press Esc to clear. Keyboard works too: Tab to a grid, move with the arrow keys, select with Enter.
- **Change the seeds**: edit d, z or m (64 hex characters each) and click 「重算」 (recompute), click 「换个随机种子」 for random seeds, or 「恢复 NIST 向量」 to go back to the NIST vector. Invalid input shows an inline error and keeps the current result.
- **Tamper toggle**: tick 「篡改密文（翻转 c[0] 最低位）」 to flip the lowest bit of c[0] before Decaps and watch implicit rejection return the pseudorandom key K̄ = J(z‖c) instead of an error.
- Each byte card has a 「复制」 (copy) button that copies its value as lowercase hex.

## Tests

Unit tests (offline, run against the vector files committed in `test/vectors/`):

```powershell
npm test
```

End-to-end page tests (Playwright, Chromium only; builds the site and starts its own preview server on port 4173, so stop any server already using that port):

```powershell
npx playwright install chromium
npm run test:e2e
```

## How correctness is checked

- **NIST ACVP vectors**: `test/vectors/` holds the ML-KEM-768 cases from [usnistgov/ACVP-Server](https://github.com/usnistgov/ACVP-Server/tree/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files) at commit `c719d09ba78c58c8a2083f0967c23fafb2e088bc` (`ML-KEM-keyGen-FIPS203`, `ML-KEM-encapDecap-FIPS203`). The tests run all of them: 25 keyGen, 25 encapsulation and 10 decapsulation cases, five of which use a modified ciphertext and exercise implicit rejection.
- **Cross-check with @noble/post-quantum**: 100 deterministic seed sets (derived from SHAKE256) must give the same ek, dk, c and K as noble, including Decaps of a tampered ciphertext.
- **Trace consistency**: the final value of every instrumented step equals what the plain functions return, and the provenance mappings are unit-tested (for example ek[1] ← t̂[0] coefficients 0 and 1).
- **In the browser**: the default example uses the d and z of ACVP keyGen tcId 26, so its ek and dk match the official answer. Its Encaps/Decaps pair is chained onto that ek and has no ACVP answer, so the badge checks it live against noble.

## Disclaimer

This is an educational implementation. It is not constant-time and has no side-channel protection. Do not use it in production.

## Deployment

`npm run build` writes only static files to `dist/`, built with base path `/illustrated-mlkem/`.

`.github/workflows/pages.yml` deploys the site on every push to `main`: it runs `npm ci`, the unit tests and `npm run build`, uploads `dist/` and publishes it to GitHub Pages at `https://<owner>.github.io/illustrated-mlkem/`. Enable it once under **Settings → Pages → Source: GitHub Actions**.

Built with Claude Code & Codex
