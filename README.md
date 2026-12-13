<div align="center">

# Pension Saathi · पेंशन साथी

**A voice-first assistant that helps widows in India claim the pensions, insurance and child support they are owed, by speaking in their own language instead of filling in forms.**

[![CI](https://github.com/bhargavi-46/pension-saathi-voice/actions/workflows/ci.yml/badge.svg)](https://github.com/bhargavi-46/pension-saathi-voice/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/python-3.11%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)
![Languages](https://img.shields.io/badge/languages-7-7a3b62)
![Schemes](https://img.shields.io/badge/schemes-69-d99a2b)
![License](https://img.shields.io/badge/license-MIT-blue)

[**Live app**](https://pension-saathi-voice.vercel.app) · [Architecture](docs/ARCHITECTURE.md) · [API reference](docs/API.md) · [Pitch deck (PPTX)](docs/pitch/PensionSaathi_Final_Deck.pptx) · [Test report](docs/end-to-end-report.html)

*India Runs on Voice · Scaler × Wispr Flow · Theme: Everyday access for all*

</div>

---

## Table of contents

1. [The problem](#the-problem)
2. [What Pension Saathi does](#what-pension-saathi-does)
3. [Product walkthrough](#product-walkthrough)
4. [System architecture](#system-architecture)
5. [How a conversation works](#how-a-conversation-works)
6. [Reliability: what happens when a service fails](#reliability-what-happens-when-a-service-fails)
7. [Quick start](#quick-start)
8. [Configuration](#configuration)
9. [Testing](#testing)
10. [Repository layout](#repository-layout)
11. [Security and privacy](#security-and-privacy)
12. [What is real and what is simulated](#what-is-real-and-what-is-simulated)
13. [Roadmap](#roadmap)
14. [Team](#team)

---

## The problem

India has **5.6 crore widowed people; 4.3 crore of them are women** (Census 2011, via PIB). When a husband dies, his wife is usually entitled to a state widow pension, the National Family Benefit Scheme, insurance her husband paid for (PMJJBY, PMSBY), PF or EDLI death benefits, and support for her children. India holds **₹1.84 lakh crore** in unclaimed deposits, insurance and PF money (Department of Financial Services).

Most widows never claim it, for four reasons:

| Barrier | What happens |
|---|---|
| **No single list** | Central, state, insurance and PF schemes each have their own office, form and papers. |
| **Forms assume literacy** | Forms and portals are in English or formal Hindi, written for clerks. |
| **Papers go missing** | In-laws often keep the death certificate and passbook. |
| **Tiny errors cause rejection** | "Sunita" on the passbook and "Sunita Devi" on Aadhaar is enough for a claim to be sent back. |

She can't fill in a form, but she can talk.

## What Pension Saathi does

| | Capability | How |
|---|---|---|
| 🎙️ | **Speak once, in her language** | Hindi, Hinglish, Telugu, Tamil, Kannada, Marathi, Bengali and English. Listening goes through Wispr Flow, then Sarvam, then the browser. |
| ✅ | **Says back what it heard, and lets her correct it** | "नाम: सुनीता, जगह: गया, बिहार…": she corrects it by voice ("मेरा नाम सुनीता है") or by tapping the chip. |
| 🧮 | **Asks only the questions that decide money** | The eligibility engine picks the unknown fact worth the most rupees. That's 2 to 4 questions, not 40 fields. |
| 📚 | **69 schemes, honestly sorted** | Taken from myScheme.gov.in and state portals. Each result is **confirmed** or **possible (here is what to check)**, with its source link. |
| 📄 | **Checks papers before the office does** | Photos are read on our server (OCR). Name mismatches are caught and a bilingual self-declaration is drafted. |
| 🏛️ | **Hands her case to the counter** | A 6-letter case code opens her filled forms at a CSC or e-Mitra counter. The operator ticks the originals they've seen and files the claim. |
| 💼 | **Second Innings** | Jobs with widow age relaxation, MGNREGA, work from home and training, plus a resume she builds by speaking. |
| 📡 | **Tracks the money** | Acknowledgement numbers, expected dates, check-ins asking whether the money came, and a grievance letter when it's late. |

## Product walkthrough

```mermaid
journey
    title Sunita's journey (about 2 minutes, voice only)
    section Talk
      Taps the mic, picks Hindi: 5: Sunita
      Gives consent by voice: 4: Sunita
      Tells her story in one go: 5: Sunita
      Checks what Saathi heard, corrects her name: 5: Sunita
      Answers 2-4 yes/no questions: 4: Sunita
    section Plan
      Hears ₹ per year + one-time, read aloud: 5: Sunita
      Opens a scheme and hears the step-by-step guide: 4: Sunita
      Sees her children's schemes and job paths: 4: Sunita
    section Apply
      Papers checked, mismatch found, affidavit drafted: 4: Sunita, Saathi
      Shows her case code at the CSC counter: 5: Sunita, CSC operator
      Asks "मेरा पैसा कहाँ तक पहुँचा?": 4: Sunita
```

| Landing | Conversation | Plan |
|---|---|---|
| ![Landing](docs/screenshots/landing.png) | ![Chat](docs/screenshots/chat.png) | ![Dashboard](docs/screenshots/dashboard.png) |

## System architecture

```mermaid
flowchart LR
    subgraph Client["Client · Next.js 15 (Vercel)"]
        UI["Voice UI<br/>mic orb · answer buttons · heard-chips"]
        REC["useRecorder<br/>16 kHz WAV + live level"]
        SPK["useVoice<br/>speech queue, one voice at a time"]
        CTR["/counter<br/>CSC operator screen"]
    end

    subgraph API["Backend · FastAPI (Render / Docker)"]
        direction TB
        VA["Voice agent<br/>rules-first extraction · read-back · corrections"]
        EE["Eligibility engine<br/>pass / fail / unknown → confirmed / possible"]
        DA["Document agent<br/>OCR → AES-GCM → name check"]
        CA["Case agent<br/>consent · case key · audit · duplicates"]
        CR["Career service<br/>job matching · resume"]
        TR["Tracking agent<br/>ack numbers · check-ins · grievance"]
    end

    subgraph Data["Data"]
        DB[("SQLite<br/>cases · turns · claims · audit")]
        CAT[["catalog.json<br/>69 schemes · source URLs"]]
    end

    subgraph Providers["External providers (all optional)"]
        WF["Wispr Flow<br/>speech-to-text with context"]
        SV["Sarvam AI<br/>saarika STT · bulbul TTS"]
        GM["Gemini → Groq<br/>LLM extraction & translation"]
    end

    UI -->|/api/voice/*| VA
    REC -->|/voice/listen| WF
    REC -.fallback.-> SV
    SPK -->|/voice/tts| SV
    CTR -->|PIN + case code| CA
    VA --> EE --> CAT
    VA -.optional.-> GM
    VA --> CR
    DA --> CA
    VA --> DB
    CA --> DB
    TR --> DB
```

Design principles:

- **Rules first, AI second.** Extraction, eligibility and the money amounts come from deterministic code and curated data. The LLM only improves understanding of messy speech. It never decides an amount.
- **Every paid service has a free fallback.** With no API keys at all, the full conversation still works in all 7 languages.
- **Honest output.** Results are *confirmed* or *possible*, and each carries the official source URL and the date it was checked.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model, the eligibility algorithm and the sequence diagrams.

## How a conversation works

```mermaid
stateDiagram-v2
    [*] --> Consent: POST /voice/start
    Consent --> Story: "हाँ"
    Consent --> Consent: "नहीं" (waits, nothing stored)
    Story --> Story: missing name / state / age / children / husband's work
    Story --> Deciding: profile complete
    Deciding --> Deciding: next question = highest ₹ at stake
    Deciding --> Results: nothing left that changes the money
    Results --> Deciding: "answer a few more questions"
    Results --> Papers: upload / DigiLocker / sample papers
    Papers --> Counter: case code at CSC
    Counter --> Tracking: ack number entered
    Tracking --> [*]: money received

    state "Correction (any state)" as Fix
    Story --> Fix: "मेरा नाम सुनीता है" / tap chip
    Deciding --> Fix
    Fix --> Story: confirm fix, re-ask same question
    Fix --> Deciding
```

Two rules keep the conversation from getting stuck:

1. **"Don't know" never traps her.** "पता नहीं" counts as an answer. The engine marks that fact "to check" and moves on.
2. **A correction is never "not understood".** If she corrects her name or age while Saathi is asking something else, Saathi applies the fix, says what it changed, and asks the same question again.

## Reliability: what happens when a service fails

```mermaid
flowchart TD
    A[She speaks] --> B{Wispr Flow key<br/>and service up?}
    B -- yes --> W[Wispr Flow STT<br/>+ question, name, scheme words as context]
    B -- no / error --> C{Sarvam up?}
    C -- yes --> S[Sarvam saarika STT]
    C -- no --> BR[Browser speech recognition]
    BR -- unsupported --> T[Type box / big answer buttons / helper mode]
    W & S & BR & T --> X[Rules extraction · 7 languages]
    X --> L{LLM available?}
    L -- Gemini --> G[Gemini adds context]
    L -- rate-limited --> Q[Groq]
    L -- none --> R[Rules only. The flow still completes]
    G & Q & R --> E[Eligibility engine · deterministic]
    E --> V{Sarvam TTS?}
    V -- yes --> VV[Natural Indian voice]
    V -- no --> PV[Device voice]
```

| Risk | Fallback |
|---|---|
| Voice API down or out of credit | Wispr → Sarvam → browser → typing and buttons |
| LLM rate-limited or down | Gemini → Groq → rules-only extraction (covered by tests with no keys) |
| Wrong name heard | Spoken read-back, then voice or tap correction |
| Blurry or invalid photo | "Please retake". Data is never made up |
| Rules change | Each scheme carries `source_url` and a `checked` date |

## Quick start

### Option A: Docker (one command, no keys)

```bash
git clone https://github.com/bhargavi-46/pension-saathi-voice.git
cd pension-saathi-voice
docker compose up --build
```

Open **http://localhost:3000** in Chrome or Edge, pick a language and tap the mic. API docs are at http://localhost:8000/docs.

### Option B: Local development

```bash
# Backend (Python 3.11+)
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload            # http://localhost:8000

# Frontend (Node 20+), new terminal
cd frontend
npm ci
npm run dev                          # http://localhost:3000 (proxies /api → :8000)
```

No microphone? Tap one of the demo widows (**Sunita**, **Lakshmi**, **Kavita**). They run the same engine end to end.

## Configuration

Every key is optional. Copy `.env.example` to `backend/.env`.

| Variable | Purpose | Without it |
|---|---|---|
| `WISPR_API_KEY` | Wispr Flow speech-to-text with conversation context | Sarvam or the browser listens |
| `SARVAM_API_KEY` | Indian-language STT (saarika) and TTS (bulbul) | Browser speech |
| `GOOGLE_API_KEY` | Gemini extraction and translation | Groq, then rules |
| `GROQ_API_KEY` | LLM fallback | Rules |
| `OCR_ENCRYPTION_KEY` | AES-GCM key for document text (any passphrase of 16+ characters) | A dev key is generated (not persistent) |
| `TAVILY_API_KEY` | Fresh policy context for discovery | Curated catalogue only |
| `BACKEND_URL` (frontend) | Where Next.js forwards `/api/*` | `http://localhost:8000` |

## Testing

```bash
cd backend && pytest -q                       # 32 API tests, offline, no keys
cd frontend && npx tsc --noEmit && npm run lint
cd frontend && node e2e/run-e2e.js            # 14 browser checks (needs app running on :3000)
```

The backend suite runs the three demo widows **in all 7 languages**. It also covers consent, "don't know" everywhere, the voice correction flow, tap-to-correct, a place mistaken for a name, document mismatches, duplicate detection, the counter workflow and access control. CI runs on every push ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

## Repository layout

```
pension-saathi-voice/
├── backend/                      FastAPI service
│   ├── main.py                   HTTP routes (45 endpoints), SSE agent stream
│   ├── db.py                     SQLAlchemy models: Widow, Conversation, Claim, Document, AgentAction…
│   ├── agents/
│   │   ├── voice_agent.py        Conversation: extraction, read-back, corrections, deciding questions
│   │   ├── case_agent.py         Consent, case key and code, audit, duplicate detection, counter
│   │   ├── document_agent.py     OCR → encrypt → structured fields
│   │   ├── tracking_agent.py     Claim status, check-ins, grievance letters
│   │   └── …                     discovery / filing / onboarding / WhatsApp (first-generation pipeline)
│   ├── services/
│   │   ├── eligibility.py        Catalogue evaluation + "next most valuable question"
│   │   ├── voice.py              Wispr Flow / Sarvam STT, Sarvam TTS, provider failover
│   │   ├── career.py             Second Innings job matching and resume
│   │   ├── gemini.py, groq_provider.py   LLM chain with timeouts
│   │   ├── ocr.py, crypto.py     Server-side OCR, AES-GCM at rest
│   │   └── admin_routing.py      Which office handles which scheme, per state
│   ├── data/catalog.json         69 schemes built from catalog_raw/ + overrides
│   └── tests/                    pytest suite (offline)
├── frontend/                     Next.js 15 + TypeScript + Tailwind
│   ├── app/page.tsx              Voice app: talk → papers → apply → money
│   ├── app/counter/              CSC operator screen
│   ├── app/packet|forms|resume/  Printable outputs
│   ├── hooks/useRecorder.ts      Mic capture, silence detection, level meter
│   ├── hooks/useVoice.ts         Speech queue, TTS with device fallback
│   └── e2e/run-e2e.js            Playwright end-to-end checks
├── docs/
│   ├── ARCHITECTURE.md           Deep dive with diagrams
│   ├── API.md                    Endpoint reference
│   ├── pitch/                    Final deck (PPTX + PDF), earlier deck, demo script
│   └── test-fixtures/personas/   Sample widows with specimen documents
├── .github/                      CI, issue and PR templates
├── docker-compose.yml · Dockerfile · render.yaml
└── SECURITY.md · CONTRIBUTING.md · ATTRIBUTIONS.md · LICENSE
```

## Security and privacy

- **Consent first.** Nothing is stored until she says yes. Her consent is recorded with a timestamp and the words she used.
- **A private case key** (`?k=…`) is required on every case route; without it the API returns 403.
- **Photos are read on our server.** Only extracted text is kept, encrypted with **AES-GCM** (`enc-gcm:v1:…`).
- **Counter access** needs an operator PIN (`COUNTER_PIN`; the demo uses 4321), and every operator action is written to the audit log with the operator's name.
- **Duplicate detection:** the same certificate, Aadhaar or account in two cases is flagged and filing is blocked.
- **Masked identifiers:** Aadhaar and bank account numbers are masked to the last 4 digits in extracted data.

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## What is real and what is simulated

**Real and working:** the voice conversation and provider failover; rules and LLM extraction in 7 languages; corrections; the 69-scheme eligibility engine; consent, case key, audit and duplicate checks; OCR and encryption; name-mismatch detection and the affidavit; the counter workflow; tracking, check-ins and grievance letters; job matching and the spoken resume.

**Simulated or not yet connected:** DigiLocker (needs requester registration; pulled papers are labelled *simulated*). Filing on government portals is done by the counter operator, not by Saathi. Payment status comes from the operator or her check-in, not from PFMS/DBT. WhatsApp code is complete but waits for Meta business verification.

## Roadmap

| Horizon | Milestone |
|---|---|
| 0–3 months | Pilot in one district (Bihar or Telangana) with ASHA workers, CSCs and a widows' SHG. Measure voice completion, first-visit acceptance and money received. |
| 3–6 months | WhatsApp voice notes; a missed-call voice line for feature phones; panchayat claim camps |
| 6–12 months | More states and languages (Bhashini as a third voice provider); DigiLocker; partnerships with state governments and CSR programmes |
| 12+ months | Elderly and disability pensions on the same engine; PFMS status integration |

## Team

**Team Kairo**: **Devraj** and **Bhargavi**.
Built for *India Runs on Voice* (Scaler × Wispr Flow), 2026.

## License

MIT. See [LICENSE](LICENSE). Every open-source library and government data source is credited in [ATTRIBUTIONS.md](ATTRIBUTIONS.md).

> *"She has been waiting. Now she can just speak."*
