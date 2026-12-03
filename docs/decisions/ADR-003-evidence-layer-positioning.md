# ADR-003: Ship as an evidence layer (not KYT), licensed Apache-2.0

## Status
Accepted

## Date
2026-12-03

## Context
After the remediation of the audit findings, the project's defensible assets are:
an append-only hash-chained audit trail, an evidence export with per-row and file
hashes, four-eyes fraud confirmation, fail-closed transfer screening, and a
reproducible synthetic benchmark model. What it does NOT have: licensed on-chain
data, entity attribution, or sanctions-list ingestion (OFAC/EU/UN). The remaining
hardcoded mixer set is a demo fixture, not a sanctions feed.

The options were to position it as a KYT product (which requires building entity
and sanctions ingestion first) or as an evidence layer (which the code already
supports today).

## Decision
1. **Position as an evidence layer**: the thing that makes detections auditable —
   who decided what, when, with which hash chain, exportable as evidence.
   Claiming KYT is explicitly out of scope until entity attribution and a real
   sanctions ingestion exist; the README states this as a known limitation.
2. **License under Apache-2.0** (`LICENSE` + `NOTICE`), chosen over
   all-rights-reserved/MIT/GPL because the artifact is meant to be evaluated by
   external reviewers and possibly integrated by VASP partners, while keeping the
   patent-grant and NOTICE obligations of Apache-2.0.
3. **Keep `ai/transaction_dataset.csv` and the model `.pkl` in git**: they are the
   measured subject of `scripts/verify_model.py`; removing them would make the
   published metrics unverifiable from a fresh clone.

## Alternatives Considered

### Position as KYT
Rejected. Entity attribution and sanctions ingestion are the actual product in
that category, and neither exists. Claiming KYT with four hardcoded demo mixer
addresses would repeat the original misrepresentation this remediation removed.

### License as MIT
Rejected in favour of Apache-2.0: MIT lacks an explicit patent grant, which
matters for code intended for integration into regulated platforms.

### Move dataset and model artifacts to Git LFS
Rejected for now: `verify_model.py` must run from a plain clone in CI and in any
review. Revisit if repository size becomes a real onboarding problem.

## Consequences
- Marketing and README language must stay inside "evidence layer / synthetic
  benchmark"; `tests/test_docs_truth.py` guards the numeric claims.
- Sanctions list and entity attribution appear under Known limitations, not
  features.
- Contributors accept Apache-2.0 terms; NOTICE must be preserved in derivative
  works.
