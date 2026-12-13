# Pension Saathi: Architecture

This document covers how the system is put together, how data moves through it, and which design decisions were made and why. For setup, see the [README](../README.md). For endpoints, see [API.md](API.md).

---

## 1. Context

```mermaid
flowchart TB
    W(("Widow<br/>(or helper: ASHA, family)"))
    O(("CSC / e-Mitra<br/>operator"))
    PS["Pension Saathi"]
    GOV["Government portals<br/>NSAP · state pension · PMJJBY bank"]
    MY["myScheme.gov.in<br/>state portals"]
    VP["Voice providers<br/>Wispr Flow · Sarvam · browser"]
    LLM["LLM providers<br/>Gemini · Groq"]

    W -- speaks, taps, uploads photos --> PS
    PS -- plan, guides, voice replies --> W
    O -- PIN + case code, originals seen, ack no. --> PS
    O -- files the claim --> GOV
    MY -. catalogue built from .-> PS
    PS <--> VP
    PS <-. optional .-> LLM
```

The widow never deals with a government portal herself. Saathi takes her from her own spoken words to a filled packet, and a trusted human at the counter files it.

## 2. Containers

| Container | Tech | Responsibility |
|---|---|---|
| **Web app** | Next.js 15, React 19, Tailwind, TypeScript | Voice UI, mic capture (16 kHz WAV), speech queue, printable packet, forms and resume, counter screen |
| **API** | FastAPI (Python 3.11+) | Conversation state machine, extraction, eligibility, documents, case management, SSE agent stream |
| **Database** | SQLite through SQLAlchemy | Cases, turns, claims, documents (encrypted), audit log, voice profile |
| **Catalogue** | `backend/data/catalog.json` | 69 schemes: conditions, amounts, documents, office, source URL, checked date |

The web app calls `/api/*` only. Next.js rewrites those calls to the backend, so the browser never needs CORS or a second origin.

## 3. Backend components

```mermaid
flowchart LR
    subgraph routes["main.py: HTTP layer"]
        R1["/voice/*"]
        R2["/case/*, /widow/*"]
        R3["/counter/*"]
        R4["/career/*"]
        R5["/agent/stream (SSE)"]
    end
    subgraph agents
        VA[voice_agent]
        CA[case_agent]
        DA[document_agent]
        TA[tracking_agent]
    end
    subgraph services
        EL[eligibility]
        VO[voice]
        CR[career]
        OC[ocr + crypto]
        AR[admin_routing]
        LL[gemini → groq]
    end
    R1 --> VA --> EL
    VA --> CR
    VA -.-> LL
    R1 --> VO
    R2 --> CA
    R2 --> DA --> OC
    R3 --> CA
    R2 --> TA
    R4 --> CR
    VA --> AR
    CA & VA & DA & TA --> LOG[(AgentAction log)] --> R5
```

### 3.1 Voice agent (`agents/voice_agent.py`)

This is the conversation state machine. The state lives in `Widow.pending_question`:

| `pending_question` | Meaning | Expected answer |
|---|---|---|
| `consent` | Waiting for consent | yes / no |
| `story:<field>` | A profile field is missing (`state`, `husband_occupation`, `age`, `children_count`, `name`) | free text or a number |
| `fact:<fact>` | A deciding question from the eligibility engine | `yes_no`, `number` or `children` |
| *(empty)* | Results are ready | commands such as status, packet, papers |

Each turn goes through this pipeline:

```mermaid
sequenceDiagram
    autonumber
    participant UI as Web app
    participant VA as voice_agent.handle
    participant EX as extract_facts
    participant EE as eligibility
    participant DB as SQLite

    UI->>VA: POST /voice/turn {text, lang, k}
    VA->>VA: spoken_lang(): follow the script she uses
    VA->>EX: rules (7 langs) + story facts + career + LLM (if available)
    EX-->>VA: facts
    alt pending = fact:X
        VA->>VA: parse_fact(X): yes/no, number, children, "don't know"
        VA->>VA: keep explicit corrections (name, age, place)
    else pending = story:F
        VA->>VA: parse_focused(F): bare answers like "Bihar", "35"
    end
    VA->>DB: _merge(): write changes, record which fields changed
    alt she corrected a known value
        VA-->>UI: "ठीक है, मैंने बदल दिया — नाम: सुनीता" + same question
    else profile incomplete
        VA-->>UI: read back what was heard + next missing field
    else profile complete
        VA->>EE: evaluate(catalog, facts)
        EE-->>VA: confirmed / possible / excluded
        VA->>EE: next_question(): unknown fact with most ₹ at stake
        VA-->>UI: deciding question, or the published plan
    end
```

Rules that keep it working on real speech:

- **Rules first.** Regex and lexicon extraction understands names, states, districts, age, children, husband's work, BPL, accident, PF, land and school in Hindi, Hinglish, Telugu, Tamil, Kannada, Marathi, Bengali and English, with no AI. The LLM adds to this. It never replaces the money logic.
- **Short answers stay short.** "40" while being asked the husband's age is his age, not hers. A ≤4-word answer only answers the question asked, unless it is an explicit correction ("नाम सुनीता", "उम्र 35 साल").
- **Places are not names.** "मैं राजस्थान से हूँ" ("I am from Rajasthan") is never read as a name. A weak "main X" pattern only counts if X closes the clause and is not a state or an occupation.
- **Read-back.** When a turn holds a real piece of her story, Saathi says back what it understood, and the screen shows it as chips she can tap to edit (`POST /voice/correct`).
- **No dead ends.** "Don't know" is a valid answer. Each question is retried at most once and then skipped as "to check". Corrections are confirmed, never answered with "I didn't understand".

### 3.2 Eligibility engine (`services/eligibility.py`)

Every scheme in the catalogue has a list of conditions: `{fact, op, value}` with ops `eq`, `in`, `lte`, `gte` and `bool`.

```
for each scheme:
    state ≠ hers (or hers unknown and scheme is state-level)  → excluded
    any condition FAIL                                          → excluded
    child scheme: count qualifying children (age band, girls-only, in school)
    any condition UNKNOWN or scheme.always_check                → possible
    otherwise                                                   → confirmed
    value = annual_value(amount, period) × qualifying children
one_per_group():   only one social widow pension counts (the best one)
next_question():   argmax over unknown facts of Σ value of "possible" schemes they block
```

This is why Saathi asks two to four questions instead of forty. Each question is the one that unlocks the most money, and the conversation stops when no unknown fact can change the total.

**Confirmed vs possible.** Schemes decided by a committee or a list Saathi cannot see (`always_check`) are never shown as confirmed. The UI shows exactly what to check for each one.

### 3.3 Voice I/O (`services/voice.py`, `hooks/useRecorder.ts`, `hooks/useVoice.ts`)

| Direction | Primary | Fallback 1 | Fallback 2 |
|---|---|---|---|
| Listening | **Wispr Flow** (16 kHz WAV, plus context: the current question, her name and district, and a dictionary of scheme words) | Sarvam `saarika` | Browser `SpeechRecognition` → typing and buttons |
| Speaking | Sarvam `bulbul` | Device `speechSynthesis` | Text on screen |

A provider that fails or runs out of quota is skipped for a cool-down period (`wispr_out_until`, `quota_out_until`), so one outage doesn't add latency to every turn. The mic reopens automatically after Saathi speaks, which makes the flow hands-free.

### 3.4 Documents and trust (`agents/document_agent.py`, `agents/case_agent.py`)

```mermaid
flowchart LR
    P[Photo] --> V{Valid image?}
    V -- no --> RT["'Please retake'<br/>(never invent data)"]
    V -- yes --> O[Tesseract OCR on server]
    O --> X[Field extraction<br/>Aadhaar / account masked]
    X --> E[AES-GCM encrypt<br/>enc-gcm:v1:…]
    E --> DB[(documents)]
    X --> N{Names match<br/>across papers?}
    N -- no --> AF[Bilingual self-declaration drafted]
    X --> D{Same certificate /<br/>Aadhaar in another case?}
    D -- yes --> BL[Flag + block filing]
```

- **Case key:** every case has a random secret. All case routes require `k` and return 403 without it.
- **Case code:** a 6-letter code she can say aloud at the counter.
- **Counter:** needs a PIN. Aadhaar and the death certificate must be ticked as *originals seen* before filing. Every action is audited with the operator's name.

## 4. Data model

```mermaid
erDiagram
    WIDOW ||--o{ CONVERSATION : "turns"
    WIDOW ||--o{ CLAIM : "applications"
    WIDOW ||--o{ DOCUMENT : "papers"
    WIDOW ||--o{ AGENT_ACTION : "audit / brain log"
    WIDOW ||--|| VOICE_PROFILE : "extra facts"
    CLAIM ||--o{ CLAIM_EVENT : "status history"

    WIDOW {
        string id PK
        string secret "case key"
        string case_code "6 letters"
        string name
        string state
        string district
        int age
        int children_count
        string husband_occupation
        string language
        string pending_question "conversation state"
        datetime consent_at
    }
    VOICE_PROFILE {
        string widow_id PK
        json data "engine facts, career, docs, asked, skipped, results_ready"
    }
    CLAIM {
        int id PK
        string scheme_id
        string status
        string ack_number
        date expected_by
    }
    DOCUMENT {
        int id PK
        string doc_type
        text extracted_data "AES-GCM ciphertext"
    }
```

## 5. Deployment

```mermaid
flowchart LR
    U[Phone / laptop browser] -->|HTTPS| V[Vercel<br/>Next.js]
    V -->|/api/* rewrite| R[Render<br/>FastAPI + Tesseract]
    R --> S[(SQLite volume)]
    R -.-> P[Wispr · Sarvam · Gemini · Groq]
```

- The backend `Dockerfile` installs Tesseract (with Indian language packs) and `render.yaml` deploys it on Render.
- `docker compose up` runs the whole stack anywhere, including a state data centre, with no keys.

## 6. Key decisions

| Decision | Why | Trade-off |
|---|---|---|
| Rules-first extraction | Works offline, gives the same answer every time, costs ₹0 per user, and is testable in 7 languages | More code to maintain per language |
| Deterministic money | A wrong amount told to a widow does real harm, so the LLM never sets one | New schemes need curated data |
| Confirmed vs possible | Honesty about what isn't known | A smaller "confirmed" headline |
| Human at the counter files the claim | Originals must be seen, and portals need operator logins | Not fully automated |
| SQLite | Zero-ops for a pilot | Move to Postgres at scale |
| A key in the link instead of a login | She has no password and may have no email | Whoever has the link can open the case. Links are not shared publicly |

## 7. Known limits

- Real accuracy of Wispr Flow and Sarvam on rural, noisy speech has not been measured in the field. The pilot will measure it.
- Scheme rules change. Every scheme carries a `checked` date, and a monthly review is planned.
- DigiLocker, PFMS and WhatsApp are not connected yet (see the README).
