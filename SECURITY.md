# Security policy

Pension Saathi handles personal data about vulnerable people: names, family details and identity documents. Please treat security reports seriously and privately.

## Reporting a vulnerability

Please do **not** open a public issue. Email the maintainers (see the GitHub profile of the repository owner) with:

- a description of the issue and its impact,
- steps to reproduce,
- any proof-of-concept (with test data only; never real people's documents).

We aim to acknowledge reports within 3 working days.

## How data is protected

| Control | Implementation |
|---|---|
| Consent | Recorded by voice before anything is stored (`case_agent.record_consent`) |
| Case access | A random per-case key is required on every case route; without it the API returns 403 |
| Documents at rest | Text extracted by OCR is encrypted with AES-GCM (`services/crypto.py`); photos are processed on our server |
| Identifiers | Aadhaar and account numbers are masked to the last 4 digits |
| Counter | Operator PIN; originals must be marked as seen; every action is audit-logged with the operator's name |
| Fraud | The same certificate, Aadhaar or account in two cases is flagged and filing is blocked |

## Configuration checklist for a deployment

- Set `OCR_ENCRYPTION_KEY` (16+ characters) so that encrypted data survives a restart.
- Change `COUNTER_PIN` from the demo value.
- Never commit `.env` files. API keys belong in the hosting provider's secret store.
