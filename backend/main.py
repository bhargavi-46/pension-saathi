"""Pension Saathi API — FastAPI backend.

Run locally:
    uvicorn main:app --reload
Docs at /docs.
"""

import asyncio
import json
import uuid

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel

from agents import whatsapp_handler
from services import whatsapp_client as wa
from services.voice import voice_service

from agents import discovery_agent, document_agent, filing_agent, onboarding_agent
from agents.tracking_agent import tracking_loop
from db import AgentAction, Claim, Conversation, SessionLocal, Widow, init_db
from scripts.seed_demo import seed_if_needed
from services import crypto as doc_crypto
from services.gemini import gemini_service, is_quota_error
from services.ocr import ocr_service
from services.rag import scheme_rag
from services.web_search import web_search_service

app = FastAPI(title="Pension Saathi API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://(localhost(:\d+)?|127\.0\.0\.1(:\d+)?|.*\.vercel\.app)",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup() -> None:
    init_db()
    seed_if_needed()
    from db import encrypt_legacy_documents

    if (n := encrypt_legacy_documents()):
        print(f"[crypto] encrypted {n} legacy plain-text document row(s)")
    asyncio.create_task(tracking_loop())


# ------------------------------------------------------------------- basics
@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "mock_mode": gemini_service.mock,
        "gemini_keys": len(gemini_service.api_keys),
        "groq_fallback": gemini_service.groq.enabled,
        "embeddings_degraded_to_mock": gemini_service._embed_mock and gemini_service.has_gemini,
        "chat_model": gemini_service.chat_model_name,
        "embed_model": gemini_service.embed_model_name,
        "web_search_provider": web_search_service.provider.name,
        "server_side_ocr": ocr_service.enabled,
        "ocr_langs": ocr_service.langs,
        "docs_encrypted_at_rest": doc_crypto.enabled,
    }


class PromptIn(BaseModel):
    prompt: str


@app.post("/test-gemini")
def test_gemini(body: PromptIn) -> dict:
    return {"response": gemini_service.chat(body.prompt)}


# ------------------------------------------------------------------ schemes
class SearchIn(BaseModel):
    query: str
    profile: dict | None = None


@app.post("/search-schemes")
def search_schemes(body: SearchIn) -> dict:
    results = scheme_rag.search(body.query, top_k=8)
    if body.profile:
        results = scheme_rag.filter_by_profile(body.profile, results)
    return {"results": results}


@app.get("/schemes")
def all_schemes() -> dict:
    return {"schemes": scheme_rag.schemes}


# ─────────────────────────────────────────────── dedicated web search
# Called directly, NOT via Gemini grounding. Provider auto-selected from
# whichever WEB_SEARCH key is set (Tavily / Serper / Brave); mock otherwise.
class WebSearchIn(BaseModel):
    query: str
    top_k: int = 5


@app.post("/search-web")
def search_web(body: WebSearchIn) -> dict:
    return web_search_service.search(body.query, top_k=body.top_k)


# ─────────────────────────────────────────────── Sarvam voice for the web
# The web /chat page uses the browser's Web Speech API by default (free,
# on-device). But desktop browsers don't ship Indian-language voices, so
# Telugu / Tamil / Bengali fall silent on many machines. This endpoint lets
# the frontend fall back to server-side Sarvam TTS — the same code path
# WhatsApp uses — so voice works on any device regardless of installed voices.
from fastapi.responses import Response


class TTSIn(BaseModel):
    text: str
    lang: str = "hi"  # 'hi' | 'te' | 'en' | 'ta' | 'bn'


# Same sentence, same voice: reuse the audio instead of calling Sarvam again.
_TTS_CACHE: dict[tuple[str, str], bytes] = {}


@app.post("/voice/tts")
def voice_tts(body: TTSIn) -> Response:
    lang = (body.lang or "hi").split("-")[0].lower()
    key = (lang, body.text)
    audio = _TTS_CACHE.get(key)
    if audio is None:
        audio = voice_service.text_to_speech(body.text, lang=lang)
        if audio:
            _TTS_CACHE[key] = audio
            while len(_TTS_CACHE) > 300:  # keep the most recent lines
                _TTS_CACHE.pop(next(iter(_TTS_CACHE)))
    if not audio:
        # No server voice right now (no key, out of credits, or the provider failed):
        # 204 tells the app to use the phone's own voice. Not an error.
        return Response(status_code=204, headers={"Cache-Control": "no-store", "X-TTS": "unavailable"})
    # Sarvam returns WAV, ElevenLabs returns MP3. audio/mpeg is a safe superset
    # for the <audio> element to play either — browsers sniff the container.
    return Response(content=audio, media_type="audio/mpeg",
                    headers={"Cache-Control": "no-store"})  # never let a CDN reuse one line for another


# -------------------------------------------------------------------- widow
class WidowIn(BaseModel):
    name: str | None = None
    phone: str | None = None
    state: str | None = None
    district: str | None = None
    age: int | None = None
    children_count: int | None = None
    monthly_income: int | None = None
    husband_occupation: str | None = None
    husband_death_date: str | None = None


@app.post("/widow")
def create_widow(body: WidowIn) -> dict:
    with SessionLocal() as db:
        widow = Widow(id=str(uuid.uuid4())[:8], **body.model_dump())
        db.add(widow)
        db.commit()
        return widow.to_dict()


@app.get("/widow/{widow_id}")
def get_widow(widow_id: str, k: str | None = None) -> dict:
    _case(widow_id, k)
    with SessionLocal() as db:
        widow = db.get(Widow, widow_id)
        if widow is None:
            raise HTTPException(404, "Widow not found")
        return widow.to_dict()


class MessageIn(BaseModel):
    role: str
    content: str


@app.post("/widow/{widow_id}/message")
def append_message(widow_id: str, body: MessageIn) -> dict:
    with SessionLocal() as db:
        msg = Conversation(widow_id=widow_id, role=body.role, content=body.content)
        db.add(msg)
        db.commit()
        return msg.to_dict()


@app.get("/widow/{widow_id}/messages")
def list_messages(widow_id: str, k: str | None = None) -> dict:
    _case(widow_id, k)
    with SessionLocal() as db:
        rows = (
            db.query(Conversation)
            .filter_by(widow_id=widow_id)
            .order_by(Conversation.id)
            .all()
        )
        return {"messages": [r.to_dict() for r in rows]}


@app.get("/widow/{widow_id}/claims")
def list_claims(widow_id: str, k: str | None = None) -> dict:
    _case(widow_id, k)
    with SessionLocal() as db:
        rows = db.query(Claim).filter_by(widow_id=widow_id).order_by(Claim.id).all()
        claims = [r.to_dict() for r in rows]
        return {
            "claims": claims,
            "total_annual_value": sum(c["estimated_annual_value"] for c in claims),
        }


# ------------------------------------------------------------------- agents
class OnboardingIn(BaseModel):
    widow_id: str
    message: str
    language: str | None = None  # e.g. "te-IN" from the app's language setting


@app.post("/agent/onboarding/message")
def onboarding_message(body: OnboardingIn) -> dict:
    return onboarding_agent.handle_message(body.widow_id, body.message, body.language)


@app.post("/agent/document/upload")
async def document_upload(
    widow_id: str = Form(...),
    doc_type: str = Form(...),
    file: UploadFile = File(...),
    k: str | None = Form(None),
) -> dict:
    _case(widow_id, k)
    file_bytes = await file.read()
    try:
        doc = document_agent.process_document(widow_id, doc_type, file_bytes, file.filename or "upload.jpg")
        case_agent.tag_document(doc["id"], "photo")
        return doc
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        if is_quota_error(e):
            raise HTTPException(
                429,
                "Gemini free-tier limit reached — wait about a minute and try again.",
            )
        # Surface a readable reason in the chat instead of a bare 500
        raise HTTPException(502, f"AI error while reading the document: {str(e)[:200]}")


class WidowRef(BaseModel):
    widow_id: str


@app.post("/agent/discovery/run")
def discovery_run(body: WidowRef) -> dict:
    return discovery_agent.run_discovery(body.widow_id)


@app.post("/agent/prepare/run")
async def prepare_run(body: WidowRef, background_tasks: BackgroundTasks) -> dict:
    """Assess documents on file, submit the ready schemes, and return what to
    ask her for next. Called after discovery and after every document upload."""
    result = filing_agent.prepare_and_submit(body.widow_id)
    if result["submitted"]:
        background_tasks.add_task(filing_agent.simulate_progress, body.widow_id)
    return result


# ─────────────────────────────────────────────── voice-first conversation
# The main way in: she speaks, Saathi answers out loud. See agents/voice_agent.py.
from agents import case_agent, voice_agent


def _case(widow_id: str, key: str | None) -> None:
    """Every case route needs the case's private key (from her own links)."""
    try:
        case_agent.check_key(widow_id, key)
    except case_agent.AccessDenied as e:
        raise HTTPException(403, str(e))



class VoiceStartIn(BaseModel):
    lang: str = "hi"


@app.post("/voice/start")
def voice_start(body: VoiceStartIn) -> dict:
    return voice_agent.start(body.lang)


class VoiceTurnIn(BaseModel):
    widow_id: str
    text: str
    lang: str | None = None  # omitted → the language she started in
    k: str | None = None


@app.post("/voice/turn")
def voice_turn(body: VoiceTurnIn) -> dict:
    _case(body.widow_id, body.k)
    try:
        return voice_agent.handle(body.widow_id, body.text, body.lang)
    except ValueError as e:
        raise HTTPException(404, str(e))


class LangIn(BaseModel):
    widow_id: str
    lang: str
    k: str | None = None


@app.post("/voice/lang")
def voice_lang(body: LangIn) -> dict:
    """She changed the language: Saathi repeats where we are, in that language."""
    _case(body.widow_id, body.k)
    return voice_agent.relang(body.widow_id, body.lang)


class CorrectIn(BaseModel):
    widow_id: str
    field: str  # name | age | children_count | place | husband_occupation
    value: str
    lang: str | None = None
    k: str | None = None


@app.post("/voice/correct")
def voice_correct(body: CorrectIn) -> dict:
    """She tapped one thing Saathi understood and fixed it by hand."""
    _case(body.widow_id, body.k)
    try:
        return voice_agent.correct(body.widow_id, body.field, body.value, body.lang)
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.post("/voice/more")
def voice_more(body: LangIn) -> dict:
    """Ask the follow-up questions that could confirm more schemes."""
    _case(body.widow_id, body.k)
    return voice_agent.more_questions(body.widow_id, body.lang)


@app.get("/voice/capabilities")
def voice_capabilities() -> dict:
    """Tells the browser which voice path to use. With no keys it uses the
    browser's own speech recognition and speech synthesis."""
    return {
        "server_stt": voice_service.stt_enabled,
        "server_tts": voice_service.tts_available(),
        "listen_provider": voice_service.listen_provider(),
        "ai_extraction": not gemini_service.mock,
        "languages": {
            "full": list(voice_agent.FULL_LANGS),
            "needs_ai_key": list(voice_agent.LLM_LANGS),
        },
    }


@app.post("/voice/stt")
async def voice_stt(lang: str = Form("hi"), file: UploadFile = File(...)) -> dict:
    """Sarvam speech-to-text for languages the browser recognises poorly."""
    if not voice_service.stt_enabled:
        raise HTTPException(503, "Server speech-to-text key not set (SARVAM_API_KEY). Using the browser instead.")
    audio = await file.read()
    text = voice_service.speech_to_text(
        audio, lang=lang.split("-")[0], filename=file.filename or "audio.webm",
        content_type=file.content_type or "audio/webm",
    )
    if not text:
        raise HTTPException(502, "Could not transcribe the audio.")
    return {"text": text}


# Words a widow's answers are full of that generic speech recognition mangles.
LISTEN_WORDS = ["Aadhaar", "PMJJBY", "PMSBY", "BPL", "Antyodaya", "ration card", "passbook", "death certificate",
                "pension", "Saathi", "MGNREGA", "Anganwadi", "Tally", "B.Com", "CSC", "e-Mitra", "MeeSeva", "RTPS",
                "Palanhar", "Aasara", "Rythu Bima", "EPF", "PF", "UAN", "Ayushman", "Mission Vatsalya", "Gram Panchayat"]


@app.post("/voice/listen")
async def voice_listen(lang: str = Form("hi"), widow_id: str | None = Form(None), k: str | None = Form(None),
                       file: UploadFile = File(...)) -> dict:
    """Her recorded answer (16 kHz WAV) -> text, via Wispr Flow (then Sarvam).
    Saathi tells Wispr what it just asked, her name and place, and the scheme
    words she is likely to say, so 'Sunita' doesn't come back as 'Suna'."""
    lang = lang.split("-")[0]
    wav = await file.read()
    if len(wav) < 2000:
        return {"text": "", "provider": None}
    context: dict = {"app": {"name": "Pension Saathi", "type": "ai"}, "dictionary_context": list(LISTEN_WORDS)}
    if widow_id:
        _case(widow_id, k)
        with SessionLocal() as db:
            w = db.get(Widow, widow_id)
            turns = (db.query(Conversation).filter_by(widow_id=widow_id)
                     .order_by(Conversation.id.desc()).limit(6).all())
            if w:
                if w.name:
                    context["user_first_name"] = w.name.split()[0]
                context["dictionary_context"] += [x for x in (w.name, w.district, w.state) if x]
            context["conversation"] = {
                "id": widow_id, "participants": ["Saathi"],
                "messages": [{"role": "assistant" if t.role == "agent" else "user", "content": t.content[:600]}
                             for t in reversed(turns)],
            }
    out = voice_service.transcribe_wav(wav, lang, context)
    if widow_id and out["text"]:
        from db import log_action as _log

        who = {"wispr": "Wispr Flow", "sarvam": "Sarvam"}.get(out["provider"] or "", out["provider"])
        _log(widow_id, "voice", f"Heard by {who} in {out['ms']} ms: \"{out['text'][:120]}\"",
             {"provider": out["provider"], "ms": out["ms"]})
    return out


class PapersIn(BaseModel):
    widow_id: str
    lang: str = "hi"
    k: str | None = None


def _papers_reply(widow_id: str, lang: str) -> dict:
    out = voice_agent.check_names(widow_id, lang)
    out["documents"] = case_agent.documents_view(widow_id)
    out["duplicates"] = case_agent.duplicates(widow_id)
    if out["duplicates"]:
        out["reply"] = voice_agent.say("duplicate", voice_agent._short_lang(lang)) + " " + out["reply"]
    return out


@app.post("/voice/papers/sample")
def voice_sample_papers(body: PapersIn) -> dict:
    _case(body.widow_id, body.k)
    try:
        added = voice_agent.add_sample_documents(body.widow_id)
    except ValueError as e:
        raise HTTPException(404, str(e))
    return {"added": added, **_papers_reply(body.widow_id, body.lang)}


@app.post("/voice/papers/check")
def voice_check_papers(body: PapersIn) -> dict:
    _case(body.widow_id, body.k)
    return _papers_reply(body.widow_id, body.lang)


@app.post("/voice/papers/digilocker")
def voice_digilocker(body: PapersIn) -> dict:
    """SIMULATED DigiLocker pull (consent given in the app)."""
    _case(body.widow_id, body.k)
    pulled = case_agent.digilocker_pull(body.widow_id)
    return {**pulled, **_papers_reply(body.widow_id, body.lang)}


class CertIn(BaseModel):
    number: str


@app.post("/trust/certificate-check")
def certificate_check(body: CertIn) -> dict:
    return case_agent.certificate_check(body.number)


@app.get("/widow/{widow_id}/packet")
def claim_packet(widow_id: str, lang: str | None = None, k: str | None = None) -> dict:
    """lang: 'hi', 'te', 'en'… defaults to the language she spoke in."""
    _case(widow_id, k)
    try:
        return voice_agent.build_packet(widow_id, lang)
    except ValueError as e:
        raise HTTPException(404, str(e))


# ─────────────────────────────────────────────── her case: tracking
@app.get("/case/{widow_id}/track")
def case_track(widow_id: str, k: str | None = None, lang: str = "hi") -> dict:
    _case(widow_id, k)
    return case_agent.track(widow_id, lang)


class CheckinIn(BaseModel):
    k: str | None = None
    claim_id: int
    received: bool


@app.post("/case/{widow_id}/checkin")
def case_checkin(widow_id: str, body: CheckinIn) -> dict:
    _case(widow_id, body.k)
    try:
        return case_agent.checkin(widow_id, body.claim_id, body.received)
    except ValueError as e:
        raise HTTPException(400, str(e))


# ─────────────────────────────────────────────── the CSC / office counter
def _pin(request: Request) -> str:
    pin = request.headers.get("x-counter-pin")
    try:
        case_agent.check_pin(pin)
    except case_agent.AccessDenied as e:
        raise HTTPException(401, str(e))
    return request.headers.get("x-counter-operator") or "operator"


def _counter(fn):
    try:
        return fn()
    except case_agent.AccessDenied as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/counter/case/{code}")
def counter_case(code: str, request: Request) -> dict:
    _pin(request)
    return _counter(lambda: case_agent.counter_view(code))


class OriginalsIn(BaseModel):
    doc_types: list[str]


@app.post("/counter/case/{code}/originals")
def counter_originals(code: str, body: OriginalsIn, request: Request) -> dict:
    op = _pin(request)
    return _counter(lambda: case_agent.originals_seen(code, body.doc_types, op))


class FileIn(BaseModel):
    claim_id: int
    ack_number: str
    office: str


@app.post("/counter/case/{code}/file")
def counter_file(code: str, body: FileIn, request: Request) -> dict:
    op = _pin(request)
    if not body.ack_number.strip():
        raise HTTPException(400, "Enter the acknowledgement number from the portal or office receipt.")
    return _counter(lambda: case_agent.file_claim(code, body.claim_id, body.ack_number, body.office, op))


class StatusIn(BaseModel):
    claim_id: int
    status: str
    note: str = ""


@app.post("/counter/case/{code}/status")
def counter_status(code: str, body: StatusIn, request: Request) -> dict:
    op = _pin(request)
    return _counter(lambda: case_agent.update_status(code, body.claim_id, body.status, body.note, op))


@app.get("/catalog")
def scheme_catalog(state: str | None = None) -> dict:
    """The scheme catalogue (from myScheme), optionally for one state + central."""
    from services import eligibility

    items = eligibility.catalog()
    if state:
        items = [s for s in items if s["state"] in ("Central", state)]
    return {"count": len(items), "schemes": items}


@app.get("/scheme/{scheme_id}/guide")
def scheme_guide(scheme_id: str, widow_id: str, lang: str | None = None, k: str | None = None) -> dict:
    """One scheme, step by step: what to check, papers, where to go, what to do, what happens next."""
    _case(widow_id, k)
    try:
        return voice_agent.scheme_guide(widow_id, scheme_id, lang)
    except ValueError as e:
        raise HTTPException(404, str(e))


# ─────────────────────────────────────────── Second Innings (jobs)
class CareerIn(BaseModel):
    widow_id: str
    k: str | None = None
    lang: str = "hi"
    education_level: str | None = None
    past_experience: str | None = None
    experience_years: int | None = None
    work_preference: str | list[str] | None = None
    text: str | None = None  # she said it instead of tapping


class ResumeIn(BaseModel):
    widow_id: str
    k: str | None = None
    lang: str = "hi"
    text: str = ""


@app.get("/career/options")
def career_options(lang: str = "hi") -> dict:
    from services import career

    return career.options(lang)


class CareerUnderstandIn(BaseModel):
    field: str
    text: str
    lang: str = "hi"


@app.post("/career/understand")
def career_understand(body: CareerUnderstandIn) -> dict:
    """One spoken answer to one career question → which card(s) she meant."""
    from services import career

    if body.field not in ("education_level", "past_experience", "work_preference"):
        raise HTTPException(400, "unknown field")
    return {"value": career.understand(body.field, body.text, body.lang)}


@app.post("/career/profile")
def career_profile(body: CareerIn) -> dict:
    _case(body.widow_id, body.k)
    try:
        return voice_agent.set_career(body.widow_id, body.model_dump(), body.lang)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/career/{widow_id}")
def career_get(widow_id: str, lang: str = "hi", k: str | None = None) -> dict:
    _case(widow_id, k)
    return voice_agent.career_for(widow_id, lang)


@app.post("/career/resume")
def career_resume(body: ResumeIn) -> dict:
    """Speak-to-Resume: her words about her work → a one-page resume."""
    _case(body.widow_id, body.k)
    return voice_agent.resume_for(body.widow_id, body.lang, body.text)


@app.get("/career/{widow_id}/resume")
def career_resume_get(widow_id: str, lang: str = "en", k: str | None = None) -> dict:
    _case(widow_id, k)
    return voice_agent.resume_for(widow_id, lang)


@app.get("/agent/actions/{widow_id}")
def agent_actions(widow_id: str, k: str | None = None, after: int = 0) -> dict:
    """Same rows as the SSE stream, for clients behind proxies that buffer SSE."""
    _case(widow_id, k)
    with SessionLocal() as db:
        rows = (db.query(AgentAction).filter(AgentAction.widow_id == widow_id, AgentAction.id > after)
                .order_by(AgentAction.id).limit(300).all())
        return {"events": [r.to_dict() for r in rows]}


# ---------------------------------------------------------------------- SSE
@app.get("/agent/stream/{widow_id}")
async def agent_stream(widow_id: str, k: str | None = None) -> StreamingResponse:
    """Server-Sent Events: stream agent_actions rows for this widow as they
    appear (simple 1s poll on the table — plenty for a demo)."""
    _case(widow_id, k)

    async def event_source():
        with SessionLocal() as db:
            rows = (
                db.query(AgentAction)
                .filter_by(widow_id=widow_id)
                .order_by(AgentAction.id)
                .all()
            )
            last_id = rows[-1].id if rows else 0
            for row in rows:
                yield f"data: {json.dumps(row.to_dict(), ensure_ascii=False)}\n\n"

        while True:
            await asyncio.sleep(1)
            with SessionLocal() as db:
                rows = (
                    db.query(AgentAction)
                    .filter(AgentAction.widow_id == widow_id, AgentAction.id > last_id)
                    .order_by(AgentAction.id)
                    .all()
                )
            for row in rows:
                last_id = row.id
                yield f"data: {json.dumps(row.to_dict(), ensure_ascii=False)}\n\n"
            yield ": keep-alive\n\n"

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ------------------------------------------------------------------ WhatsApp
@app.get("/whatsapp/webhook")
def whatsapp_verify(request: Request) -> PlainTextResponse:
    """Meta calls this once to verify the webhook. Echo the challenge back if
    the verify token matches."""
    params = request.query_params
    if (
        params.get("hub.mode") == "subscribe"
        and params.get("hub.verify_token") == wa.VERIFY_TOKEN
    ):
        return PlainTextResponse(params.get("hub.challenge", ""))
    raise HTTPException(403, "verification failed")


@app.post("/whatsapp/webhook")
async def whatsapp_receive(request: Request, background_tasks: BackgroundTasks) -> dict:
    """Receive incoming WhatsApp messages (text, voice notes, images) and route
    them to the conversation handler. Replies are sent asynchronously so we ack
    Meta immediately."""
    body = await request.json()
    try:
        for entry in body.get("entry", []):
            for change in entry.get("changes", []):
                for msg in change.get("value", {}).get("messages", []):
                    _dispatch_whatsapp_message(msg, background_tasks)
    except Exception as e:
        print(f"[whatsapp] webhook parse error: {str(e)[:150]}")
    return {"status": "received"}


def _dispatch_whatsapp_message(msg: dict, background_tasks: BackgroundTasks) -> None:
    phone = msg.get("from")
    mtype = msg.get("type")
    if not phone:
        return
    if mtype == "text":
        background_tasks.add_task(whatsapp_handler.handle_text, phone, msg["text"]["body"])
    elif mtype == "audio":
        media_id = msg["audio"]["id"]
        background_tasks.add_task(_wa_media_task, "voice", phone, media_id)
    elif mtype == "image":
        media_id = msg["image"]["id"]
        background_tasks.add_task(_wa_media_task, "image", phone, media_id)


def _wa_media_task(kind: str, phone: str, media_id: str) -> None:
    data = wa.download_media(media_id)
    if not data:
        return
    if kind == "voice":
        whatsapp_handler.handle_voice(phone, data)
    else:
        whatsapp_handler.handle_image(phone, data)
