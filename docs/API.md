# API reference

The backend is a FastAPI service. Interactive docs (Swagger UI) are served at **`/docs`** and the OpenAPI schema at **`/openapi.json`**. This page is generated from that schema.

## Conventions

- **Base URL:** `http://localhost:8000` locally. The web app calls it as `/api/*` through the Next.js rewrite.
- **Case key:** every route that reads or changes a case needs `k`, her private case key returned by `POST /voice/start`, either in the JSON body or as a query parameter. A missing or wrong key returns **403**.
- **Counter routes** need the operator PIN in the `X-Counter-Pin` header.
- **Language:** `lang` is a short code: `hi`, `te`, `en`, `ta`, `kn`, `mr` or `bn`.

## Core flow in four calls

```bash
# 1. Start: returns widow_id, key, case_code and the consent question
curl -s localhost:8000/voice/start -H 'content-type: application/json' -d '{"lang":"hi"}'

# 2. Consent, then her story
curl -s localhost:8000/voice/turn -H 'content-type: application/json' \
  -d '{"widow_id":"<id>","k":"<key>","lang":"hi","text":"हाँ"}'
curl -s localhost:8000/voice/turn -H 'content-type: application/json' \
  -d '{"widow_id":"<id>","k":"<key>","lang":"hi","text":"मेरा नाम सुनीता है, मैं बिहार के गया ज़िले से हूँ, उम्र 38 साल, पति मज़दूर थे, दो बच्चे हैं"}'

# 3. Correct something Saathi understood (or just say it again in /voice/turn)
curl -s localhost:8000/voice/correct -H 'content-type: application/json' \
  -d '{"widow_id":"<id>","k":"<key>","lang":"hi","field":"name","value":"सुनीता देवी"}'

# 4. Answer the deciding questions until the response contains "claims"
```

### Turn response

```jsonc
{
  "reply": "ठीक है, मैंने बदल दिया — नाम: सुनीता देवी। क्या पति की मौत किसी दुर्घटना में हुई थी?",
  "stage": "story",            // consent | story | results
  "expect": "yes_no",          // yes_no | number | children | free (which answer buttons to show)
  "asking": "husband_accident",
  "heard": [{"key": "name", "label": "नाम", "value": "सुनीता देवी"}],   // the chips she can tap to edit
  "fixed": ["name"],           // which chips just changed
  "profile": { },
  "claims": [ ]                // present once the plan is ready
}
```


## Conversation and voice

| Method | Path | Description |
|---|---|---|
| `POST` | `/voice/tts` | Voice Tts |
| `POST` | `/voice/start` | Voice Start |
| `POST` | `/voice/turn` | Voice Turn |
| `POST` | `/voice/lang` | She changed the language: Saathi repeats where we are, in that language. |
| `POST` | `/voice/correct` | She tapped one thing Saathi understood and fixed it by hand. |
| `POST` | `/voice/more` | Ask the follow-up questions that could confirm more schemes. |
| `GET` | `/voice/capabilities` | Tells the browser which voice path to use. With no keys it uses the |
| `POST` | `/voice/stt` | Sarvam speech-to-text for languages the browser recognises poorly. |
| `POST` | `/voice/listen` | Her recorded answer (16 kHz WAV) -> text, via Wispr Flow (then Sarvam). |
| `POST` | `/voice/papers/sample` | Voice Sample Papers |
| `POST` | `/voice/papers/check` | Voice Check Papers |
| `POST` | `/voice/papers/digilocker` | SIMULATED DigiLocker pull (consent given in the app). |

## Case tracking

| Method | Path | Description |
|---|---|---|
| `GET` | `/case/{widow_id}/track` | Case Track |
| `POST` | `/case/{widow_id}/checkin` | Case Checkin |

## Case records

| Method | Path | Description |
|---|---|---|
| `POST` | `/widow` | Create Widow |
| `GET` | `/widow/{widow_id}` | Get Widow |
| `POST` | `/widow/{widow_id}/message` | Append Message |
| `GET` | `/widow/{widow_id}/messages` | List Messages |
| `GET` | `/widow/{widow_id}/claims` | List Claims |
| `GET` | `/widow/{widow_id}/packet` | lang: 'hi', 'te', 'en'… defaults to the language she spoke in. |

## CSC counter (operator PIN)

| Method | Path | Description |
|---|---|---|
| `GET` | `/counter/case/{code}` | Counter Case |
| `POST` | `/counter/case/{code}/originals` | Counter Originals |
| `POST` | `/counter/case/{code}/file` | Counter File |
| `POST` | `/counter/case/{code}/status` | Counter Status |

## Scheme guides

| Method | Path | Description |
|---|---|---|
| `GET` | `/scheme/{scheme_id}/guide` | One scheme, step by step: what to check, papers, where to go, what to do, what happens next. |

## Catalogue

| Method | Path | Description |
|---|---|---|
| `GET` | `/catalog` | The scheme catalogue (from myScheme), optionally for one state + central. |

## Second Innings (jobs and resume)

| Method | Path | Description |
|---|---|---|
| `GET` | `/career/options` | Career Options |
| `POST` | `/career/profile` | Career Profile |
| `GET` | `/career/{widow_id}` | Career Get |
| `POST` | `/career/resume` | Speak-to-Resume: her words about her work → a one-page resume. |
| `GET` | `/career/{widow_id}/resume` | Career Resume Get |

## Trust checks

| Method | Path | Description |
|---|---|---|
| `POST` | `/trust/certificate-check` | Certificate Check |

## Agent pipeline and live log

| Method | Path | Description |
|---|---|---|
| `POST` | `/agent/onboarding/message` | Onboarding Message |
| `POST` | `/agent/document/upload` | Document Upload |
| `POST` | `/agent/discovery/run` | Discovery Run |
| `POST` | `/agent/prepare/run` | Assess documents on file, submit the ready schemes, and return what to |
| `GET` | `/agent/actions/{widow_id}` | Same rows as the SSE stream, for clients behind proxies that buffer SSE. |
| `GET` | `/agent/stream/{widow_id}` | Server-Sent Events: stream agent_actions rows for this widow as they |

## /health

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Health |

## /schemes

| Method | Path | Description |
|---|---|---|
| `GET` | `/schemes` | All Schemes |

## /search-schemes

| Method | Path | Description |
|---|---|---|
| `POST` | `/search-schemes` | Search Schemes |

## /search-web

| Method | Path | Description |
|---|---|---|
| `POST` | `/search-web` | Search Web |

## /test-gemini

| Method | Path | Description |
|---|---|---|
| `POST` | `/test-gemini` | Test Gemini |

## WhatsApp channel

| Method | Path | Description |
|---|---|---|
| `GET` | `/whatsapp/webhook` | Meta calls this once to verify the webhook. Echo the challenge back if |
| `POST` | `/whatsapp/webhook` | Receive incoming WhatsApp messages (text, voice notes, images) and route |
