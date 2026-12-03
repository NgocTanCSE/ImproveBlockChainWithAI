# Model card — synthetic AML benchmark

## Purpose
Random Forest benchmark for a wallet risk-scoring demo. It is not an AML
product and its output must not block transfers or support legal decisions.

## Data
- Source: synthetic generator `synthetic_logistic_v2` (see `ai/DATASET_PROVENANCE.json`).
- No mainnet transactions; labels and 13 feature columns share one latent signal.
- Rows: 16042 (1678 positive, 10.46%).
- Leakage columns (13): `Sent tnx`, `Received Tnx`, `Number of Created Contracts`, `Unique Received From Addresses`, `total Ether sent`, `total ether received`, `total ether balance`, ` Total ERC20 tnxs`, ` ERC20 total ether sent`, `avg token balance`, `total Ether contract`, `total transactions (including tnx to create contract`, `total transfer count`

## Measured metrics
- Split: test 0.125 (2006 rows), random_state=42, stratified; the artifact scaler is applied after the split.
- Threshold: 0.44 (the value shipped in `decision_threshold.pkl`, measured as-is).
- Accuracy 0.911266, precision 0.595238, recall 0.47619, F1 0.529101.
- Confusion matrix: TP 100, FP 68, FN 110, TN 1728.
- AUC all 43 features: 0.874207.
- AUC 13 leakage features: 0.874517.
- AUC 30 non-leak features: 0.479245 (95% CI [0.442905, 0.516288]).
- Permutation AUC (3 shuffles): 0.516404.

## Intended use and limits
- Intended use: synthetic benchmark / PoC only.
- Production ready: no.
- The non-leak AUC is near chance, so real-world discriminative power is unproven.
- The label is a generator function, not observed fraud.

## Reproduction
```bash
cd /home/ngoctan/Downloads/blockchain-ai-project
backend/.venv_verify/bin/python scripts/verify_model.py
```
A retrain candidate is produced separately and never replaces the served artifact
automatically:
```bash
backend/.venv_verify/bin/python ai/measure_model.py --write-candidate
```
- sklearn 1.9.1, numpy 2.5.4, pandas 3.0.6.
- Parameters: {"class_weight": "balanced_subsample", "max_depth": 15, "max_features": "sqrt", "min_samples_leaf": 4, "min_samples_split": 10, "n_estimators": 200}.
