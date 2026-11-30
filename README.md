# Pension Saathi · पेंशन साथी

> **A voice-first companion that helps Indian widows claim the pensions, insurance and family money they are owed — by speaking, not typing.**

Built for **India Runs on Voice** (Scaler × Wispr Flow) · Theme: **Everyday access for all** (also civic services)

## Run it (one command, no keys)

```bash
git clone https://github.com/bhargavi-46/pension-saathi-voice.git
cd pension-saathi-voice
docker compose up --build
```

Open **http://localhost:3000** in **Chrome or Edge** (their built-in speech recognition is used when no keys are set), choose a language and tap the mic.

- No API keys are needed. Everything below works without them. Keys only make it better (see `.env.example`).
- No mic? Tap **"Try a sample story"** to play a realistic spoken story through the same flow.
- Backend API docs: http://localhost:8000/docs

## What she does — the voice flow

1. **Picks her language** — हिन्दी / Hinglish, తెలుగు, English (Tamil, Kannada and Marathi when an AI key is set).
2. **Tells her story in one go**, the way she'd tell a neighbour: *"Mera naam Sunita hai. Mere pati Ramesh building mein mazdoor the, pichle mahine guzar gaye. Main Bihar ke Gaya zile mein rehti hoon, meri umar 38 saal hai, do bachche hain. Sasural walon ne death certificate rakh liya…"*
3. **Saathi pulls out every fact** (state, district, age, children, husband's work and name, which papers she has, which her in-laws kept) and **asks short spoken follow-ups only for what is missing**.
4. **Saathi answers out loud**: *"Sunita ji, aapko 7 yojanaon ka haq hai — kul lagbhag ₹4,73,400…"*, plus a plan to get missing papers re-issued.
5. **Hands-free**: after Saathi speaks, it listens again automatically. She never has to touch the screen.
6. She can say **"mera paisa kab aayega?"** (status), **"packet banao"** (claim packet) or show her **papers**.
7. **Name check**: "Sunita Devi" on Aadhaar vs "Sunita" on the passbook is caught before the office rejects it, and a *one-and-the-same* self-declaration is drafted.
8. **Claim packet** (`/packet/{id}`): which office, which scheme, which papers to carry, rejection risks, the declaration — to print, save as PDF, share on WhatsApp, or hear aloud. *She never has to read it; it is for the clerk.*

A **"Helping someone"** mode lets an ASHA worker or family member type what she says. The live **Agent Console** (`/dashboard/{id}`) shows every agent step.

## What's new in this edition (built during the hackathon)

This extends my earlier Pension Saathi prototype (ScriptedByHer 2.0), which was a text chat with a mic button. In this hackathon it was rebuilt so **voice is the product**:

| New | Where |
|---|---|
| One-breath story extraction (Hindi, Hinglish, Telugu, English rules + optional LLM), spoken follow-ups, status questions, voice commands | `backend/agents/voice_agent.py` |
| "My in-laws kept the papers" → recovery plan (registrar, bank, 181 helpline, free legal aid) | `voice_agent.py` |
| Name-mismatch check across documents + drafted self-declaration | `voice_agent.py` |
| Office-ready claim packet | `voice_agent.py`, `frontend/app/packet/` |
| Voice API: `/voice/start`, `/voice/turn`, `/voice/stt` (Sarvam), `/voice/capabilities`, `/voice/papers/*`, `/widow/{id}/packet` | `backend/main.py` |
| Voice-first home: big mic, hands-free loop, sample stories, helper mode | `frontend/app/page.tsx`, `frontend/hooks/useVoice.ts` |
| Docker Compose, same-origin `/api` proxy, starts with no keys | `docker-compose.yml`, `frontend/Dockerfile`, `frontend/next.config.ts` |

## What's real vs simulated

**Real:** voice conversation (browser speech, or Sarvam AI when `SARVAM_API_KEY` is set); fact extraction from free speech; eligibility rules for 20 real central and state schemes; name-mismatch detection; claim packet; on-server OCR (Tesseract) and AES-GCM encryption of document data; Gemini/Groq reasoning when keys are set.

**Simulated:** filing to government portals and DBT payments (status changes on a timer); the **sample papers** button loads demo documents (clearly labelled) so the name check can be shown without a camera or AI key. Tamil, Kannada and Marathi replies need an AI key (they are translated by the LLM).

---

## The problem

India has **4.3 crore widows** (Census 2011; PIB) — about 78% of the country's 5.6 crore widowed people. When a husband dies, his wife is entitled to widow pensions, insurance payouts (PMJJBY, PMSBY), PF/EDLI death benefits and the money in his bank, LIC or PF accounts. India holds **₹1.84 lakh crore in unclaimed deposits, insurance and PF money** (Department of Financial Services), and a dead husband's accounts are among the hardest for a family to recover.

Most widows never claim it: the forms are in English, a small name mismatch ("Sunita" vs "Sunita Devi") gets an application rejected, and in-laws often keep the death certificate and passbook. She can't fill a form — but she can talk.

## What Saathi does — in one paragraph

A widow opens a chat (WhatsApp or the web) and talks to Saathi in her own language. Saathi asks her five simple questions, reads the photo of her husband's death certificate, and finds every scheme she qualifies for — central, state, insurance, gas, health. For the ones that can be filed online, Saathi files them and gives her tracking IDs. For the ones that need an office visit, Saathi tells her exactly which office, which papers to carry, and in what order. Then Saathi watches every claim until the money starts landing in her bank account.

## Try it yourself (3 minutes)

Sample widow profiles with fake documents ship in `docs/test-fixtures/personas/`. Pick one, upload its papers, and watch what happens.

| Persona folder | What she is | Roughly what you should see |
|---|---|---|
| `bihar-rural-laborer/` | Bihar widow, husband was a construction laborer | ~7 schemes including BOCW (construction workers') death benefit, ~₹4.5 lakh/year |
| `telangana-farmer/` | Telangana widow, husband was a farmer | ~7 schemes including Rythu Bima (₹5 lakh farmer insurance), ~₹7.7 lakh/year |
| `ap-govt-teacher/` | Andhra Pradesh widow, husband was a government teacher | Central Family Pension + Compassionate Appointment (BPL schemes correctly excluded) |
| `karnataka-private-driver/` | Karnataka widow, husband was a private driver | EPS-95 (EPF widow pension) + Karnataka Vidhava Vetana |

Two ways to try:

**Fastest — pre-loaded demo widow.** Open `/dashboard/demo-widow`. Sunita Devi, Bihar, ~8 schemes worth ₹2.79 lakh/year, everything already discovered.

**Full flow — talk to Saathi as a widow.** Open `/chat`. Pick a language. Say *"नमस्ते"* / *"నమస్తే"* / *"hello"*. Answer the five questions. When Saathi asks for the death certificate, upload one from a persona folder above. Watch the live Agent Console at `/dashboard/{yourWidowId}` — every step is streamed there.

### What each Agent Console log line means

- `🎙️ voice agent  Onboarding step N/5 — listening` — the 5-question intake
- `📄 document agent  OCR'd death certificate on-server (N chars)` — the image was read *on our server* (not sent to Google); only the extracted text goes to the AI
- `🔍 discovery agent  Fetched fresh web context (tavily)` — a dedicated web-search API pulled fresh policy info for the AI to consider
- `🔍 discovery agent  12 schemes ruled out by eligibility rules` — the conflict engine (hand-written rules) filters ineligible schemes before any AI call
- `⏸ Pipeline HALTED — Sukanya Samriddhi Yojana matches only if a daughter is under 10` — one scheme depends on a fact we don't know; Saathi asks the widow before confirming it
- `📮 filing agent  Submitted X online — Tracking ID PSA-2026-…` — filing (simulated — see honesty section below)
- `📡 tracking agent  ₹16,667 credited via DBT — first payment received!` — a simulated DBT (Direct Benefit Transfer) landing to show the end state

### Proving the privacy claims

Documents are stored encrypted at rest. Prove it with one line:

```bash
sqlite3 backend/data/pension_saathi.db \
  "SELECT substr(extracted_data,1,30) FROM documents ORDER BY id DESC LIMIT 1;"
```

Output starts with `enc-gcm:v1:…` — that's the ciphertext prefix, not readable JSON. The plaintext only appears when the API decrypts it just-in-time.

## What's real vs what's simulated (original agent pipeline)

Being honest with the judges — here's exactly what runs live and what's staged.

**Really working:**

- **Voice** — Sarvam AI does the speech-to-text and text-to-speech for real (Indian languages/accents). Web browsers use their built-in speech engine when the language is installed; Sarvam is the fallback.
- **OCR** (reading text from images) — Tesseract runs on our server. Raw photos never leave the box.
- **Encryption** — the text extracted from photos is encrypted with AES-GCM (the same encryption banks use) before it's written to the database.
- **Web search** — Tavily is called directly for fresh policy information; the results are passed to the AI as extra context. We do *not* use Gemini's built-in search.
- **AI reasoning** — real Google Gemini calls, with automatic fallback to Groq if Gemini's free-tier limit is hit.
- **Eligibility rules** — hand-written from the actual scheme documents. `services/rag.py` filters wrong-state, wrong-age, wrong-employment-sector schemes before any AI call.
- **The 20 schemes** in `backend/data/schemes.json` are real central and state schemes.

**Simulated (for the hackathon):**

- **Actual filing to government portals.** Saathi generates a realistic tracking ID (`PSA-2026-XXXXXXXX`) and stores it, but does *not* actually POST to nsap.nic.in / pmjay.gov.in / etc. Each portal needs a partnership integration, which is not a hackathon-week task.
- **DBT (Direct Benefit Transfer) payments.** The tracking loop transitions claims from `filed → tracking → received` on a timer with realistic messages. No real money moves.
- **WhatsApp channel.** The backend code is complete — webhook verification, media download, Sarvam voice-note handling, image OCR. But the WhatsApp Business API needs Meta to verify our business account (a 5–10 day process outside code). Today the demo runs on the web `/chat` — the same agent pipeline underneath.
- **Document-vs-widow name cross-check.** If a widow says her name is "Anita" but uploads Sunita's Aadhaar, Saathi currently extracts "Sunita" and continues. The Tracking Agent simulates a portal rejection for name mismatches (which is what really happens at portals), but explicit name reconciliation is a post-hackathon addition.

This design lets judges exercise every code path end-to-end without waiting on any external partnership.

## How Saathi is built

Five agents talking to each other, orchestrated by [LangGraph](https://langchain-ai.github.io/langgraph/) (a Python framework for multi-agent state machines):

- **Voice Agent** — the 5-question onboarding conversation, in her language
- **Document Agent** — reads the death certificate (and Aadhaar, bank passbook, ration card) with local OCR
- **Discovery Agent** — finds every scheme she qualifies for by combining a stored rulebook with fresh web context
- **Filing Agent** — prepares each application, files what can be filed online, gives an action plan for the rest
- **Tracking Agent** — watches each claim's status and tells her when money arrives

Everything an agent does is written to a live event stream, so the dashboard at `/dashboard/{widowId}` shows exactly what's happening in real time.

## Tech choices

| Layer | Choice | Why |
|-------|--------|-----|
| Reasoning AI | Google Gemini (`gemini-flash-latest`) | Free tier, fluent in Indian languages |
| AI fallback | Groq (`llama-3.3-70b-versatile`) | Kicks in automatically when Gemini's rate limit is hit |
| Multi-agent flow | LangGraph | Handles the "pause and ask a question, then resume" pattern |
| Scheme search | ChromaDB (vector database) | Semantic match over the scheme rulebook |
| Voice (server) | Sarvam AI | Trained for Indian languages and accents |
| Voice (browser) | Web Speech API | Free, works on-device where the language is installed |
| Web search | Tavily API | Purpose-built search for AI agents |
| OCR (image → text) | Tesseract | Runs on our own server; no images to Google |
| Encryption at rest | AES-GCM (via `cryptography`) | Industry standard, same as banks and messengers |
| Backend | FastAPI (Python) | Simple, fast, auto-generates the API docs at `/docs` |
| Frontend | Next.js 15 + TypeScript | One-command deploy to Vercel |
| Database | SQLite | File-based, zero config, ships in the repo |
| Hosting | Render + Vercel (free tiers) | Total operating cost: ₹0 |

Without API keys the backend runs in *mock mode* — deterministic canned responses so the flow can be tested end-to-end offline.

## How privacy is handled

Three simple rules:

1. **Photos never leave our server.** When a widow uploads a document, Tesseract reads the text on our machine. Only the extracted text goes to the AI — never the image bytes.
2. **The extracted text is encrypted before it hits the database.** Even someone with SQLite access sees ciphertext (`enc-gcm:v1:…`), not names or Aadhaar numbers.
3. **Web search is a search problem, not an AI problem.** We call Tavily directly to fetch fresh public info about schemes and pass those snippets to the AI as extra context. This is cheaper, faster, and auditable.

`GET /health` shows all three privacy flags at a glance: `server_side_ocr`, `docs_encrypted_at_rest`, `web_search_provider`.

## Run locally

**Prerequisites:** Node 20+, Python 3.11+, Git, and Tesseract (see below).

```bash
git clone https://github.com/bhargavi-46/pension-saathi-voice.git
cd pension-saathi-voice

# Backend
cd backend
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app                     # http://localhost:8000

# Frontend (new terminal)
cd frontend
npm install
npm run dev                          # http://localhost:3000
```

Then open http://localhost:3000 (voice-first home) or http://localhost:3000/dashboard/demo-widow.

### API keys (optional but recommended)

Create `backend/.env` with any of these — the flow degrades gracefully if a key is missing:

```
GOOGLE_API_KEY=...          # Gemini — get free at aistudio.google.com
GROQ_API_KEY=...            # AI fallback
SARVAM_API_KEY=...          # Indian voice
TAVILY_API_KEY=...          # Web search
OCR_ENCRYPTION_KEY=...      # See below
```

Generate an encryption key:

```bash
python -c "import secrets, base64; print(base64.b64encode(secrets.token_bytes(32)).decode())"
```

### Installing Tesseract (the OCR engine)

- **Ubuntu/Debian:** `sudo apt-get install -y tesseract-ocr tesseract-ocr-hin tesseract-ocr-tel tesseract-ocr-tam`
- **macOS:** `brew install tesseract tesseract-lang`
- **Windows:** [UB-Mannheim installer](https://github.com/UB-Mannheim/tesseract/wiki). During install, tick Hindi/Telugu/Tamil under "Additional language data". Then add this line to `backend/.env`:
  ```
  TESSERACT_CMD=C:\Program Files\Tesseract-OCR\tesseract.exe
  ```

### Troubleshooting

- `/health` shows `server_side_ocr: false` — Tesseract not found. On Windows, set `TESSERACT_CMD` in `.env`.
- `/health` shows `mock_mode: true` — no `GOOGLE_API_KEY` in `.env`. Add it and restart.
- Windows backend reloads endlessly — OneDrive touches files. Run `uvicorn main:app` without `--reload`, or move the project outside OneDrive.
- Frontend can't reach the backend — the frontend calls `/api` and Next forwards it to `BACKEND_URL` (default `http://localhost:8000`). To call a backend on another domain directly, set `NEXT_PUBLIC_API_URL`.

## Project structure

```
pension-saathi/
├── backend/
│   ├── main.py                  # API routes + live event stream
│   ├── db.py                    # Database models
│   ├── agents/
│   │   ├── onboarding_agent.py  # 5-question intake
│   │   ├── document_agent.py    # OCR → encrypt → AI extract
│   │   ├── discovery_agent.py   # Scheme search + eligibility reasoning
│   │   ├── filing_agent.py      # Tracking IDs + action plans
│   │   └── tracking_agent.py    # Background status watcher
│   ├── services/
│   │   ├── gemini.py            # Gemini + Groq fallback
│   │   ├── voice.py             # Sarvam AI speech
│   │   ├── ocr.py               # Local Tesseract OCR
│   │   ├── crypto.py            # AES-GCM encryption
│   │   ├── web_search.py        # Tavily / Serper / Brave
│   │   ├── rag.py               # Scheme search + conflict engine
│   │   └── whatsapp_client.py   # WhatsApp Business API
│   ├── data/schemes.json        # 20 real central + state schemes
│   └── scripts/seed_demo.py     # Loads the demo widow at startup
├── frontend/
│   ├── app/chat/                # The chat interface
│   ├── app/dashboard/           # The live Agent Console
│   └── hooks/useVoice.ts        # Voice input + output
├── docs/test-fixtures/personas/ # Sample widows + fake documents
├── render.yaml                  # One-click backend deploy config
└── ATTRIBUTIONS.md              # Every OSS library credited
```

## Deploying

- **Backend to Render.** The included `render.yaml` installs Tesseract at build time. Push the branch, create a Blueprint service on Render, paste your API keys in the dashboard.
- **Frontend to Vercel.** Import the repo, set the root directory to `frontend/`, and add `BACKEND_URL` (or `NEXT_PUBLIC_API_URL`) pointing at your Render URL.

## Roadmap

- Connect DigiLocker so the widow can pull her official documents automatically
- Complete WhatsApp Business verification with Meta and flip the delivery channel
- Replace simulated filings with real submissions to `nsap.nic.in`, `pmuy.gov.in`, `pmjay.gov.in`
- Cross-check widow name against extracted document names; block filing on mismatch
- Auto-ingest fresh scheme announcements from Tavily into the local rulebook
- Add Bhashini (Government of India) as a third voice provider for widest coverage
- More test personas — Kerala fisherman, Rajasthan silicosis widow, Odisha migrant family
- Consent dashboard where the widow sees and revokes every piece of stored data
- Escalation agent that auto-drafts RTIs and ombudsman appeals when a claim stalls

## License

MIT — see [LICENSE](LICENSE). Every open-source library and government data source is credited in [ATTRIBUTIONS.md](ATTRIBUTIONS.md).

## Team

**Team Kairo** — Piridi Bhargavi. First built for ScriptedByHer 2.0 (Meesho); rebuilt voice-first for India Runs on Voice (Scaler × Wispr Flow).

> *"She has been waiting. Let's stop making her wait."*
