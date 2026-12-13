# Contributing

Thanks for helping widows reach the money they are owed.

## Development setup

```bash
cd backend && python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt pytest httpx
uvicorn main:app --reload
cd frontend && npm ci && npm run dev
```

## Ground rules

1. **Money is deterministic.** Amounts and eligibility come from `backend/data/catalog.json` and `services/eligibility.py`, never from an LLM.
2. **Every scheme needs a source.** Add raw records under `backend/data/catalog_raw/`, put corrections in `catalog_overrides.json`, then run `python -m scripts.build_catalog`.
3. **Keep the no-key path working.** The full conversation must pass `pytest` with no API keys set.
4. **Write for her.** User-facing text is short, warm and in plain language. Add it in Hindi, Telugu and English at least.
5. **Add a test** for every conversation bug, using her exact words (see `tests/test_flows.py`).

## Branches and commits

- Branch from `main`: `feature/<topic>`, `fix/<topic>`, `data/<scheme>`.
- Use imperative commit subjects ("Fix name read as state").
- Open a pull request using the template; CI must be green.
