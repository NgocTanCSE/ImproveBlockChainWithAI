# Todo — C + B: ML as advisory, behaviour benchmark

Chosen direction after measuring why `non_leak_auc` is 0.4792: the dataset is the
problem, not the code. C = decisions come from rules + graph with ML advisory.
B = an honest behaviour benchmark that proves the feature set can learn and
shows where each layer earns its keep.

## B — behaviour benchmark (`ai/behaviour_benchmark.py`)
- [x] Archetypes: normal, normal_flow, structuring, smurf_repeat, tumbling,
      wash_cycle, blacklisted, round_number
- [x] Disjoint address pools per kind+seed (the live injector reuses one pool,
      which makes a wallet-level label from its log contradictory — measured
      8/8 addresses appeared in both clean and threat cases)
- [x] Seed-level split: train seeds and eval seeds do not overlap
- [x] Case-level and wallet-level metrics, with bootstrap CI at case level
- [x] Explicit archetype categories: behaviour / table / weak / clean
- [x] Flag rate reported so clean (false positive) and threat (recall) compare
- [x] `--with-db` to resolve blacklist from the database
- [x] Report written to `ai/reports/behaviour-<stamp>.{json,md}`

### Results (120 train / 60 eval seeds, 1508 eval wallets)
| Layer | AUC | CI |
|---|---:|---|
| ML on transaction features (case) | 0.986 | 0.977–0.994 |
| Rules + graph (case) | 0.949 | 0.934–0.963 |
| ML on transaction features (wallet) | 0.955 | — |
| Rules + graph (wallet) | 0.969 | — |

Per archetype: behaviour archetpyes 1.0 for rules+graph; clean 0.0; ML false
positive 0.47–0.53 on clean wallets. That ML calibration gap is the reason for C.

## C — ML is advisory, and the product says so
- [x] `_decision_basis()` in `backend/app/wallet_intelligence.py`
- [x] Payload field `decision_basis` on every scan path (fresh, cached,
      never_scanned, legacy `/analyze`)
- [x] `DecisionBasis` struct in `web/ui/src/api.rs`
- [x] Scan console shows a `DECIDED BY` badge: rules + graph / rules + graph + ML
      / no signal, plus "ML advisory" vs "ML active"
- [x] Docs: README + `docs/wallet-intelligence.md` explain the two layers and why
      ML stays advisory until a real labelled dataset exists

## Detector fixes found while building B
- [x] `layering_chain` — peeling chain (tumbling) was undetected; now catches
      40/40 and does not fire on normal_flow, structuring, or mixer gateway
- [x] `value_preserving_cycles` window 6h → 24h (a wash ring is topology, not a
      burst; a 6h window missed most multi-hop rings)
- [x] Wash cycle is excluded from `layering_chain` (terminal wallet paying back)
- [x] Benchmark timestamps follow transaction order (unordered offsets made a
      cycle's last leg earlier than its first)

## Verification
- [x] AI: 67 tests
- [x] Backend: 79 tests (new: eval fails a broken detector)
- [x] Docs truth: 24
- [x] Rust: 6 suites
- [x] Scenario eval PASS at threshold 70
- [x] Playwright: `DECIDED BY` badge, wash ring, mixer, payroll, no overflow
- [ ] Commit

## Round 4 — run live with a bounded error rate
- [x] `ai/train_behaviour_model.py` trains on behaviour labels with a
      recall-maximising **false-positive budget**, not argmax F1
- [x] Served artifact `ai/v_behaviour_20261208` (39 features, threshold 0.9925)
- [x] `MODEL_DIRECTORY`/`RISK_MODEL_DIRECTORY` env override; compose defaults to
      the behaviour artifact and `ML_SCORING_MODE=live`
- [x] `validation_status()` reads `benchmark_validation` and gates on AUC + FP
- [x] Evidence floor: ML may not act on a wallet with < 3 observed transactions
      (1-2 tx clean vectors reached p=0.998 → 17 false positives)
- [x] `_decision_basis` distinguishes rules_graph / ml_only / rules_graph_ml;
      ML below its threshold is not counted as having decided
- [x] `_confidence` reports the deciding layer's confidence (rules verdict no
      longer borrowed the ML margin: 6% → 67%)
- [x] Legacy artifact and its numbers kept on disk and in the README as history

### Live numbers
- Benchmark operating point: threshold 0.9925, FP budget 2%, recall 71.4%,
  precision 99.3%
- Demo data (600 wallets with activity): 71 rule/graph hits, 4 effective ML
  hits, 3 ML-only — down from 17 before the evidence floor
- Scenario eval: F1 1.0, PASS at threshold 70

### Verification
- [x] AI 71 tests, backend 79, docs-truth 25, Rust 6 suites, e2e, no-React
- [ ] Commit
