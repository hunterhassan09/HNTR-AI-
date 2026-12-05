# HNTR AI

Decision intelligence for operations. HNTR AI turns operational data into an optimization model and solves it: what to produce on which line, how many trucks to send on each lane, what to buy and when. When conditions change (a line breaks down, demand spikes, supply drops) the plan is re-solved in milliseconds.

Live site: https://hunterhassan09.github.io/HNTR-AI-/

## What's in this repo

| Path | What it is |
|---|---|
| `index.html` | The deployed site: landing page + interactive command center (single file, built from `src/`) |
| `src/engine.js` | Optimization engine: two-phase simplex LP solver + best-first branch-and-bound for mixed-integer problems |
| `src/models.js` | Decision models and sample dataset: multi-week production planning (LP), truck-integer distribution (MIP), EOQ / safety-stock purchasing |
| `src/ui.js` | Command center UI: KPIs, decision queue, bottleneck values, scenarios, data editors |
| `src/head.html`, `src/body.html` | Page styles and markup |
| `src/assistant.js` | "Ask HNTR AI": English/Arabic question → scenario → solver → explained answer; optional open-source LLM (Qwen3.5 via WebLLM, in-browser) |
| `worker/` | Optional Cloudflare Worker serving gpt-oss-120b for the assistant (no keys in the browser) |
| `build.py` | Rebuilds `index.html` from `src/` |
| `tests/` | Solver checks against SciPy/HiGHS and model smoke tests |

## Build

```bash
python3 build.py        # writes index.html
```

## Test

```bash
cd tests
node solver-random.test.js && python3 check_with_scipy.py   # 80 random LP/MIP problems vs SciPy HiGHS
node models.smoke.js                                        # production, distribution, purchasing models
```

## Deploy

GitHub Pages serves `index.html` from the `main` branch root. To use a custom domain, add a `CNAME` file containing the domain and point the domain's DNS at GitHub Pages.

The command center uses a sample company (Sahel Foods, a fictional dairy producer).

## Accounts, cloud saving and contact (backend)

`worker/index.js` runs on Cloudflare Workers (name `hntr-ai-assistant`) with two bindings:
`AI` (Workers AI, gpt-oss-120b) and `DB` (D1 database `hntr-ai-accounts`).
Tables: `users`, `sessions`, `companies`, `attempts` (rate limits), `messages` (contact form).
Read contact messages in the Cloudflare dashboard: Storage & Databases → D1 → hntr-ai-accounts → `messages`.

## Source layout

`src/head.html`, `src/body.html`, `src/engine.js`, `src/models.js`, `src/io.js` (Excel/CSV/JSON import-export and validation),
`src/ui.js`, `src/assistant.js` (Ask HNTR), `src/account.js` (accounts, cloud save, contact), `src/i18n.js` (Arabic interface).
Run `python3 build.py` to produce `index.html`.
