# Todo — AI scan logic (round 3)

Goal: the AI layer must produce the right verdict for the right reason, and the
evaluation must measure the detector instead of echoing seeded fixture labels.

## Bugs found (with evidence)
- [x] Engine returned **0 for every scenario**: a 4-hop 10-ETH wash ring, a
      mixer gateway and a structuring funnel all scored `0 LOW` while the eval
      report said `PASS` — because eval compared the *seeded* `wallet.risk_score`
      (`0.9x` the label) and the engine scored the *fresh* run.
- [x] Scan only loaded the target's own transactions. Relational typologies
      (fan-in, pass-through, cycles) are invisible from one wallet's rows.
- [x] Deep scan ran only when score >= 40 — i.e. never for the wallet that
      needed it. It is local and cheap.
- [x] `trace_back` summed raw wei and labelled it `ETH` → `250000000000000000.0000 ETH`.
- [x] `detect_cycles` used `< 3600s` with no value tolerance, so a 1.2 → 0.25 →
      7.8 refund chain matched "wash trading".
- [x] Feature extractor treated any bare value > 1000 as wei, ≤ 1000 as ETH:
      `500` wei dust became `500 ETH`.
- [x] Feature extractor mixed naive (unix int) and aware (ISO string)
      timestamps → `sorted()` raise → all ML features zeroed.
- [x] Blacklist check ignored `wallets.is_blacklisted`, so a scenario-seeded
      sanctioned mixer scored 78 instead of the 99 override.
- [x] `_build_local_insight` switched to Vietnamese only for low scores and
      listed shadow-mode ML probability as a "signal" on a 0-score wallet.
- [x] Eval "risky" threshold was 80 while the product treats 70 as HIGH.
- [x] `agent/tools.py` read a non-existent `risk["final_risk"]` and rendered the
      whole risk dict as the assistant answer.

## Implementation
- [x] `ai/graph_patterns.py` — pure, unit-testable detectors:
      `fan_in_structuring`, `smurf_participants`, `pass_through`,
      `value_preserving_cycles`, `layering_hops`, explicit `value_wei`/`value_eth`.
- [x] Engine: 5 relational patterns, `details` per agent, always-on deep scan,
      English insight, `wallet_age_days` from own rows only.
- [x] `_load_neighbourhood` — bounded one hop, deduped, window scoped.
- [x] Explicit wei at every transaction boundary (`_tx_payload`, scanner, agent
      tools, stress service).
- [x] `deep_scan_service` reuses the shared cycle detector; `centralized_funding`
      now needs repeated funding from one source, not a single paycheck.
- [x] `_confidence` uses ML margin only when ML is decision-eligible.
- [x] `_signals_from_details` marks ML "detected" only when eligible and fraud.
- [x] Eval threshold derives from `RISK_THRESHOLD_HIGH`, and eval scores the
      fresh assessment (`assessment_score`/`model_score`), not the seed.
- [x] Regenerated `docs/reports/eval-*.{json,md}`; removed the stale report that
      claimed PASS while measuring seeds.
- [x] Docs: scoring table, relational detectors, updated known limitations.

## Verification
- [x] AI: 57 tests (19 new in `ai/tests/test_scan_logic.py`)
- [x] Backend: 78 tests
- [x] Docs truth: 24 tests
- [x] Rust: 6 suites green
- [x] `scripts/e2e_web.sh`, `scripts/check_no_nextjs.sh`
- [x] `scripts/eval_engine.py` → PASS at threshold 70, F1 1.0 on all four
- [x] Lab UI `/ops/lab/eval` → PASS
- [x] Playwright: wash ring, mixer gateway, payroll, scan console, trace-back ETH units, no overflow
- [ ] Commit
