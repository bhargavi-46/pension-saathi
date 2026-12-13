"""End-to-end API tests for Pension Saathi (backend)."""
import io
import json
import os
import sqlite3

from PIL import Image, ImageFilter

from conftest import FIXTURES
from db import DB_PATH
from services import career

SUNITA = ("मेरा नाम सुनीता है। मेरे पति रमेश बिल्डिंग में मज़दूर थे, पिछले महीने गुज़र गए। मैं बिहार के गया ज़िले में "
          "रहती हूँ, मेरी उम्र 38 साल है। बेटा 12 साल, बेटी 7 साल। मैं आठवीं तक पढ़ी हूँ, सिलाई आती है।")
KAVITA = ("मेरा नाम कविता है, मैं उत्तर प्रदेश के लखनऊ से हूँ, 33 साल की हूँ। मेरे पति एक प्राइवेट कंपनी में अकाउंटेंट थे, "
          "उनका PF कटता था, सड़क दुर्घटना में उनकी मौत हो गई। मेरी 6 साल की एक बेटी है। मैंने B.Com किया है और शादी से "
          "पहले 4 साल Tally पर अकाउंट्स का काम किया। मैं घर से काम करना चाहती हूँ।")
PERSONAS = {
    # folder: (lang, story, scheme ids we must find, state)
    "bihar-rural-laborer": ("hi", "मेरा नाम रानी देवी है। मैं बिहार के गया ज़िले में रहती हूँ, उम्र 38 साल। मेरे पति मज़दूर थे, "
                            "बिल्डिंग में काम करते थे, गुज़र गए। तीन बच्चे हैं। महीने की कमाई 3000 रुपये है।",
                            {"nfbs"}, "Bihar"),
    "telangana-farmer": ("te", "నా పేరు అనిత. నా భర్త రైతు, గత నెల చనిపోయారు. మాది తెలంగాణ, వరంగల్ జిల్లా. నా వయస్సు 42 ఏళ్ళు. "
                         "ఇద్దరు పిల్లలు ఉన్నారు.", {"tg-aasara-widow", "rythu-bima"}, "Telangana"),
    "ap-govt-teacher": ("en", "My name is Padma. I live in Guntur district, Andhra Pradesh. I am 40 years old. My husband was a "
                        "government school teacher and he died last month. I have two children.",
                        {"central-family-pension"}, "Andhra Pradesh"),
    "karnataka-private-driver": ("en", "My name is Lakshmi Bai. I live in Mysuru district, Karnataka, I am 45. My husband was "
                                 "a driver in a private company, PF was deducted from his salary. He died in an accident. "
                                 "I have two children.", {"eps"}, "Karnataka"),
}


# ── 1. health, catalogue and key protection ───────────────────────────────
def test_health_and_catalogue(client):
    assert client.get("/health").json()["status"] == "ok"
    cat = client.get("/catalog").json()
    assert cat["count"] >= 60
    assert client.get("/widow/demo-widow").status_code in (200, 404)


def test_case_routes_need_the_private_key(client, case):
    c = case()
    assert client.get(f"/widow/{c.id}/claims").status_code == 403
    assert client.get(f"/career/{c.id}").status_code == 403
    assert client.get(f"/agent/actions/{c.id}").status_code == 403
    assert c.get(f"/widow/{c.id}/claims").status_code == 200


# ── 2. hi / te / en voice intake, one-breath extraction ────────────────────
def test_hindi_one_breath_story(case):
    c = case("hi")
    assert c.first["stage"] == "consent"
    r = c.story(SUNITA)
    p = r["profile"]
    assert p["state"] == "Bihar" and p["age"] == 38 and p["husband_occupation"] == "laborer"
    assert {x["scheme_id"] for x in r["claims"]} >= {"nfbs"}
    assert r["career"]["profile"]["education_level"] == "below_10"
    assert r["career"]["profile"]["past_experience"] == "tailoring_business"


def test_telugu_and_english_intake(case):
    for lang, folder in (("te", "telangana-farmer"), ("en", "karnataka-private-driver")):
        _, story, _, state = PERSONAS[folder]
        r = case(lang).story(story)
        assert r["profile"]["state"] == state
        assert r["reply"].strip()


def test_empty_turn_is_safe(client, case):
    c = case()
    r = client.post("/voice/turn", json={"widow_id": c.id, "k": c.key, "text": "", "lang": "hi"})
    assert r.status_code == 200


# ── 3. the four persona fixtures ───────────────────────────────────────────
def test_four_personas(case):
    for folder, (lang, story, must, state) in PERSONAS.items():
        r = case(lang).story(story)
        found = {x["scheme_id"] for x in r["claims"]}
        assert must <= found, f"{folder}: missing {must - found} in {found}"
        assert all(x["value"] >= 0 for x in r["claims"])


# ── 4. graduate, ex-private sector persona (Second Innings) ────────────────
def test_graduate_private_sector_persona(case):
    c = case("hi")
    r = c.story(KAVITA)
    ids = {x["scheme_id"] for x in r["claims"]}
    assert "eps" in ids and "pmjjby" in ids  # EPF family pension + insurance check
    car = c.get(f"/career/{c.id}?lang=en").json()
    assert car["profile"]["education_level"] == "graduate" and car["profile"]["past_experience"] == "accounting"
    assert car["profile"]["work_preference"] == ["wfh"]
    govt = {g["id"] for g in car["govt"]}
    assert {"ssc_cgl", "bank_clerk"} <= govt
    assert any("widow" in n for g in car["govt"] for n in g["notes"])  # age relaxation explained
    assert "accountant" in {p["id"] for p in car["private"]}
    res = c.post("/career/resume", text="").json()
    assert res["education"][0]["level"] == "B.Com"
    assert res["experience"][0]["duration"] == "4 years"
    assert "Tally Prime" in res["skills"]


def test_career_cards_and_matching_rules(case):
    c = case("en")
    c.story("My name is Meena, I live in Jaipur district, Rajasthan, I am 36. My husband was a farmer. I have one son.")
    opts = c.c.get("/career/options?lang=te").json()
    assert len(opts["education_level"]) == 8 and len(opts["past_experience"]) == 8 and len(opts["work_preference"]) == 4
    r = c.post("/career/profile", education_level="bed_nursing", past_experience="teaching", work_preference="local_govt")
    assert r.status_code == 200 and "teacher" in {g["id"] for g in r.json()["govt"]}
    assert c.post("/career/profile", education_level="phd").status_code == 400
    # her husband's job is never read as her own experience
    assert career.read_background("मेरे पति अकाउंटेंट थे। मैं दसवीं पास हूँ।") == {"education_level": "10th"}
    # compassionate appointment only when the husband had a government job
    assert "compassionate" not in {g["id"] for g in career.match({"age": 30, "education_level": "12th"})["govt"]}
    assert "compassionate" in {g["id"] for g in career.match({"age": 30, "education_level": "12th", "husband_govt": True})["govt"]}
    # over every widow age limit: no age-relaxed exams offered
    assert "ssc_mts" not in {g["id"] for g in career.match({"age": 52, "education_level": "graduate"})["govt"]}


# ── 5. missing fact: pause and resume ──────────────────────────────────────
def test_missing_fact_pauses_then_resumes(case):
    c = case("hi")
    c.say("हाँ")
    r = c.say("मेरे पति किसान थे, पिछले साल गुज़र गए।")  # no state, no age
    assert r["stage"] == "story" and r.get("claims") is None
    asked = r["reply"]
    r = c.say("राजस्थान")
    assert r["reply"] != asked  # moved on to the next missing fact
    for answer in ("35", "दो", "बेटा 10 साल, बेटी 6 साल", "हाँ", "पता नहीं", "पता नहीं", "पता नहीं", "पता नहीं", "पता नहीं"):
        if r.get("claims") is not None:
            break
        r = c.say(answer)
    assert r.get("claims") is not None and r["profile"]["state"] == "Rajasthan"


def test_langgraph_discovery_asks_before_guessing(client):
    """The older LangGraph discovery pipeline halts with a follow-up question
    when a deciding fact (daughter under 10) is unknown."""
    from agents import discovery_agent
    from db import SessionLocal, Widow
    with SessionLocal() as db:
        w = Widow(id="lg-test-1", name="Geeta", state="Bihar", district="Gaya", age=34, children_count=2,
                  husband_occupation="laborer", language="hi-IN", monthly_income=3000)
        db.add(w)
        db.commit()
    out = discovery_agent.run_discovery("lg-test-1")
    assert out["followup_question"] and "10" in out["followup_question"]  # paused and asked
    assert out["claims"] == []  # nothing saved on a guess
    with SessionLocal() as db:
        w = db.get(Widow, "lg-test-1")
        assert w.pending_question == "daughter_under_10"
        w.has_daughter_under_10, w.pending_question = 1, None  # her answer: yes
        db.commit()
    out = discovery_agent.run_discovery("lg-test-1")  # resume
    assert not out["followup_question"]
    assert "ssy" in {c["scheme_id"] for c in out["claims"]}


# ── 6. blurry / invalid uploads and name mismatch ──────────────────────────
def _upload(c, doc_type, data, name="x.jpg"):
    return c.c.post("/agent/document/upload", data={"widow_id": c.id, "doc_type": doc_type, "k": c.key},
                    files={"file": (name, data, "image/jpeg")})


def test_bad_uploads_never_500(case):
    c = case("hi")
    c.story(SUNITA)
    assert _upload(c, "aadhaar", b"this is not an image").status_code == 400
    img = Image.open(os.path.join(FIXTURES, "bihar-rural-laborer", "aadhaar_widow.jpg")).convert("RGB")
    blur = io.BytesIO()
    img.resize((60, 40)).filter(ImageFilter.GaussianBlur(4)).save(blur, "JPEG")
    r = _upload(c, "aadhaar", blur.getvalue())
    assert r.status_code == 400
    assert "फ़ोटो" in r.json()["detail"] or "photo" in r.json()["detail"].lower()
    blank = io.BytesIO()
    Image.new("RGB", (800, 500), "white").save(blank, "JPEG")
    assert _upload(c, "death_certificate", blank.getvalue()).status_code == 400


def test_name_mismatch_gives_affidavit(case):
    from agents import case_agent
    c = case("hi")
    c.story(SUNITA)
    case_agent.save_document(c.id, "aadhaar", {"name": "Anita Devi", "aadhaar_last4": "1234"}, source="photo")
    case_agent.save_document(c.id, "bank_passbook", {"account_holder_name": "Sunita Devi", "account_number": "XX99"},
                             source="photo")
    r = c.post("/voice/papers/check").json()
    assert r["issues"] and {r["issues"][0]["name_a"], r["issues"][0]["name_b"]} == {"Anita Devi", "Sunita Devi"}
    assert r["declaration"] and "Anita" in r["declaration"] and "Sunita" in r["declaration"]
    packet = c.get(f"/widow/{c.id}/packet?lang=en").json()
    assert packet["declaration"]


# ── 7. privacy: no plaintext Aadhaar / PII in the database ─────────────────
def test_documents_are_encrypted_at_rest(case):
    from agents import case_agent
    c = case("hi")
    c.story(SUNITA)
    case_agent.save_document(c.id, "aadhaar", {"name": "Sunita Devi", "aadhaar_number": "9876 5432 1098"}, source="photo")
    con = sqlite3.connect(DB_PATH)
    rows = [r[0] for r in con.execute("select extracted_data from documents where widow_id=?", (c.id,))]
    dump = "\n".join(con.iterdump())
    con.close()
    assert rows and all("Sunita" not in r and "9876" not in r for r in rows)
    assert "9876 5432 1098" not in dump and "98765432" not in dump
    con = sqlite3.connect(DB_PATH)  # every stored paper, demo seed included
    plain = [r[0] for r in con.execute("select extracted_data from documents") if r[0] and not r[0].startswith("enc-gcm:")]
    con.close()
    assert plain == []


# ── 8. counter and tracking ────────────────────────────────────────────────
def test_counter_flow(case, client):
    c = case("hi")
    c.story(SUNITA)
    assert client.get(f"/counter/case/{c.code}").status_code in (401, 403)
    view = client.get(f"/counter/case/{c.code}", headers={"X-Counter-Pin": "4321"})
    if view.status_code != 200:
        view = client.get(f"/counter/case/{c.code}?pin=4321")
    assert view.status_code == 200
    track = c.get(f"/case/{c.id}/track?lang=hi").json()
    assert track["claims"]


def test_brain_actions_log(case):
    c = case("hi")
    c.story(KAVITA)
    ev = c.get(f"/agent/actions/{c.id}").json()["events"]
    agents = {e["agent_name"] for e in ev}
    assert {"voice", "discovery", "career"} <= agents
    assert json.dumps(ev)  # serialisable


# ── 9. Dev's feedback (12 Dec): guides, heard-back, children, quick work ───
def test_saathi_says_back_what_it_heard(case):
    """Speech recognition heard 'Suna' for 'Sunita': Saathi must say it back so she can fix it."""
    c = case("hi")
    c.say("हाँ")
    r = c.say("मेरा नाम सुना है और मेरे पति काम रमेश है और वह किसान थे और बच्चे दो है")
    assert {h["key"] for h in r["heard"]} >= {"name", "husband_occupation"}
    assert ("Suna" in r["reply"] or "सुना," in r["reply"]) and "मैंने यह सुना" in r["reply"]
    r = c.say("मेरा नाम सुनीता है, मैं राजस्थान के जयपुर से हूँ")
    assert r["profile"]["name"] == "सुनीता" and r["profile"]["state"] == "Rajasthan"
    r = c.say("35")  # a one-word answer is not read back as a story
    assert "मैंने यह सुना" not in r["reply"]


def test_place_is_never_her_name(case):
    """'मैं राजस्थान से हूँ' means 'I am from Rajasthan', not 'my name is Rajasthan'."""
    c = case("hi")
    c.say("हाँ")
    r = c.say("मैं राजस्थान से हूँ, मेरी उम्र 32 साल है, मेरे 2 बच्चे हैं, पति किसान थे")
    assert r["profile"]["name"] is None and r["profile"]["state"] == "Rajasthan"
    assert r["asking"] == "name"
    e = case("en")
    e.say("yes")
    assert e.say("I am Lakshmi from Telangana, 40 years, husband was a driver, 2 children")["profile"]["name"] == "Lakshmi"


def test_correction_during_a_question_is_applied_not_misunderstood(case):
    """Mid yes/no question she says 'my name is Sunita, age 35': Saathi fixes it,
    says so, and asks the same question again — never 'sorry, I didn't understand'."""
    c = case("hi")
    c.say("हाँ")
    r = c.say("मेरा नाम सीता है, मैं बिहार से हूँ, उम्र 32 साल, 2 बच्चे, पति मज़दूर थे")
    assert r["asking"] == "children"  # two children: son or daughter, and ages
    r = c.say("बेटा 10 साल, बेटी 6 साल")
    asking = r["asking"]
    assert asking and r["expect"] == "yes_no"
    r = c.say("मेरा नाम सुनीता है और उम्र 35 है")
    assert "समझ नहीं पाई" not in r["reply"] and "बदल दिया" in r["reply"]
    assert r["asking"] == asking and r["profile"]["name"] == "सुनीता" and r["profile"]["age"] == 35
    assert {h["key"]: h["value"] for h in r["heard"]}["name"] == "सुनीता"
    r = c.say("नाम सुनीता")  # saying it again is understood too
    assert "समझ नहीं पाई" not in r["reply"] and r["asking"] == asking
    r = c.say("उम्र 36 साल")  # a short correction is kept
    assert r["profile"]["age"] == 36 and r["asking"] == asking


def test_tap_to_correct_a_chip(case):
    c = case("en")
    c.say("yes")
    c.say("I am from Telangana, 40 years, husband was a driver, 2 children")
    r = c.post("/voice/correct", field="name", value="Laxmi Devi").json()
    assert r["profile"]["name"] == "Laxmi Devi" and "corrected" in r["reply"] and r["asking"] != "name"
    r = c.post("/voice/correct", field="place", value="Warangal, Telangana").json()
    assert r["profile"]["district"] == "Warangal" and r["profile"]["state"] == "Telangana"
    assert c.post("/voice/correct", field="age", value="abc").status_code == 422
    assert c.post("/voice/correct", field="secret", value="x").status_code == 422


def test_scheme_guide_step_by_step(case):
    c = case("hi")
    c.story(SUNITA)
    g = c.get(f"/scheme/nfbs/guide?widow_id={c.id}&lang=hi").json()
    kinds = [s["kind"] for s in g["steps"]]
    assert kinds[-4:] == ["docs", "where", "do", "after"]
    docs = next(s for s in g["steps"] if s["kind"] == "docs")["docs"]
    assert docs and all("have" in d for d in docs)
    assert g["speech_parts"] and all(p.strip() for p in g["speech_parts"])
    assert c.code in " ".join(next(s for s in g["steps"] if s["kind"] == "do")["items"])
    # "Anganwadi registration" is not a ration card
    g2 = c.get(f"/scheme/pyr-young/guide?widow_id={c.id}&lang=en")
    assert g2.status_code == 200
    assert not any(d["have"] for d in next(s for s in g2.json()["steps"] if s["kind"] == "docs")["docs"]
                   if "Anganwadi" in d["doc_en"])
    assert c.c.get(f"/scheme/nfbs/guide?widow_id={c.id}").status_code == 403  # needs her key
    assert c.get(f"/scheme/nope/guide?widow_id={c.id}").status_code == 404


def test_children_and_quick_work(case):
    from services import eligibility
    r = case("hi").story(SUNITA)
    ids = {x["scheme_id"]: x for x in r["claims"]}
    mv = ids.get("mission-vatsalya-sponsorship")
    assert mv and mv["status"] == "possible" and mv["value"] == 4000 * 12 * 2  # two children, never "confirmed"
    assert {f["id"] for f in r["career"]["fast"]} == {"mgnrega", "nrlm"}
    assert eligibility.by_id()["bihar-lsspy"]["amount"] == 1100  # raised from ₹400 in July 2025


def test_long_text_is_spoken_in_pieces(monkeypatch):
    from services import voice
    got = []
    monkeypatch.setattr(voice.voice_service, "_sarvam_tts_one", lambda t, lang: got.append(t) or b"x")
    out = voice.voice_service._sarvam_tts("यह एक वाक्य है। " * 80, "hi")
    assert len(got) > 1 and all(len(t) <= 480 for t in got) and out == b"x" * len(got)


def test_real_cases_are_never_moved_by_the_demo_simulation(case, client):
    """Only the labelled demo case is advanced by the simulated tracker."""
    from agents import tracking_agent
    from db import Claim, SessionLocal
    c = case("hi")
    c.story(SUNITA)
    r = client.post(f"/counter/case/{c.code}/file", headers={"X-Counter-Pin": "4321"},
                    json={"pin": "4321", "claim_id": None, "ack_number": "RTPS/123", "office": "Block office"})
    with SessionLocal() as db:
        row = db.query(Claim).filter_by(widow_id=c.id).first()
        row.status, row.filed_at, row.tracking_id = "filed", "2020-01-01T00:00:00+00:00", "T-1"
        db.commit()
        cid = row.id
    tracking_agent._check_claims_once()
    with SessionLocal() as db:
        assert db.get(Claim, cid).status == "filed"


def _wav(seconds=1.0):
    import struct
    import wave
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        w.writeframes(b"".join(struct.pack("<h", 0) for _ in range(int(16000 * seconds))))
    return buf.getvalue()


def test_wispr_listen_sends_conversation_context(case, monkeypatch):
    """Her answer goes to Wispr Flow with what Saathi asked, her name and scheme words."""
    from services import voice
    sent = {}

    class Resp:
        status_code = 200
        def raise_for_status(self): pass
        def json(self): return {"text": "मेरा नाम सुनीता है", "detected_language": "hi"}

    def fake_post(url, headers=None, json=None, timeout=None, **kw):
        sent.update(url=url, headers=headers, body=json)
        return Resp()

    monkeypatch.setattr(voice, "WISPR_KEY", "test-key")
    monkeypatch.setattr(voice.requests, "post", fake_post)
    c = case("hi")
    c.story(SUNITA)
    r = c.c.post("/voice/listen", data={"lang": "hi", "widow_id": c.id, "k": c.key},
                 files={"file": ("a.wav", _wav(), "audio/wav")}).json()
    assert r["text"] == "मेरा नाम सुनीता है" and r["provider"] == "wispr"
    body = sent["body"]
    assert sent["headers"]["Authorization"] == "Bearer test-key"
    assert body["language"] == ["hi"] and body["audio"]
    ctx = body["context"]
    assert ctx["app"]["type"] == "ai" and "PMJJBY" in ctx["dictionary_context"]
    assert ctx["user_first_name"] == "सुनीता" and "Bihar" in ctx["dictionary_context"]
    assert any(m["role"] == "assistant" for m in ctx["conversation"]["messages"])
    assert c.c.get("/voice/capabilities").json()["listen_provider"] == "wispr"
    # her case needs its key
    assert c.c.post("/voice/listen", data={"lang": "hi", "widow_id": c.id},
                    files={"file": ("a.wav", _wav(), "audio/wav")}).status_code == 403


def test_listen_without_any_provider_says_so(client):
    r = client.post("/voice/listen", data={"lang": "hi"}, files={"file": ("a.wav", _wav(), "audio/wav")}).json()
    assert r["text"] == "" and r["provider"] is None  # the app then uses the browser's own recognition


# ── 10. More languages (offline, no AI) and the "don't know" escape ────────
STORIES = {
    "ta": ("ஆம்", "என் பெயர் செல்வி. நான் தமிழ்நாடு மதுரை மாவட்டத்தில் வசிக்கிறேன். என் வயது 40. என் கணவர் விவசாயி, "
                  "கடந்த மாதம் இறந்துவிட்டார். எனக்கு இரண்டு குழந்தைகள்.", "Tamil Nadu", "தெரியவில்லை"),
    "kn": ("ಹೌದು", "ನನ್ನ ಹೆಸರು ಲಕ್ಷ್ಮಿ. ನಾನು ಕರ್ನಾಟಕದ ಮೈಸೂರು ಜಿಲ್ಲೆಯಲ್ಲಿ ಇದ್ದೇನೆ. ನನ್ನ ವಯಸ್ಸು 45. ನನ್ನ ಗಂಡ ಡ್ರೈವರ್, "
                   "ಕಳೆದ ವರ್ಷ ತೀರಿಕೊಂಡರು. ಎರಡು ಮಕ್ಕಳು.", "Karnataka", "ಗೊತ್ತಿಲ್ಲ"),
    "mr": ("होय", "माझे नाव सुनंदा. मी पुणे जिल्ह्यात राहते. माझे वय 38 वर्षे. माझे पती शेतकरी होते, गेल्या महिन्यात वारले. "
                  "मला दोन मुलं आहेत.", "Maharashtra", "माहित नाही"),
    "bn": ("হ্যাঁ", "আমার নাম রীতা। আমি পশ্চিমবঙ্গের মুর্শিদাবাদ জেলায় থাকি। আমার বয়স ৩৫ বছর। আমার স্বামী দিনমজুর ছিলেন, "
                   "গত মাসে মারা গেছেন। আমার দুই সন্তান।", "West Bengal", "জানি না"),
}


def test_four_more_languages_work_without_ai(case):
    from agents import voice_agent
    for lang, (yes, story, state, dunno) in STORIES.items():
        assert lang in voice_agent.FULL_LANGS
        c = case(lang)
        assert c.first["stage"] == "consent" and not c.first["reply"].isascii()  # spoken in her language
        r = c.story(story, answer=dunno)
        assert r["profile"]["state"] == state, lang
        assert r["profile"]["age"] and r["profile"]["children_count"] == 2, lang
        assert r["claims"], lang
        g = c.get(f"/scheme/{r['claims'][0]['scheme_id']}/guide?widow_id={c.id}&lang={lang}").json()
        assert not g["steps"][0]["title"].isascii(), lang  # guide headings in her language


def test_dont_know_never_traps_her(case):
    c = case("hi")
    c.say("हाँ")
    c.say("मेरे पति किसान थे।")
    r = None
    for _ in range(12):
        r = c.say("पता नहीं")
        if r.get("claims") is not None:
            break
    assert r.get("claims") is not None, "stuck asking the same question"
    assert all(x["state"] == "Central" for x in r["claims"])  # no other state's schemes


# ── 11. The one-click demo widows, in all 7 languages, played like the app ──
PERSONAS_FILE = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "lib", "personas.json")
ANSWERS = {"hi": ("हाँ", "नहीं", "पता नहीं"), "te": ("అవును", "లేదు", "తెలియదు"), "en": ("yes", "no", "don't know"),
           "ta": ("ஆம்", "இல்லை", "தெரியவில்லை"), "kn": ("ಹೌದು", "ಇಲ್ಲ", "ಗೊತ್ತಿಲ್ಲ"), "mr": ("होय", "नाही", "माहित नाही"),
           "bn": ("হ্যাঁ", "না", "জানি না")}


def play_persona(case, persona: dict, lang: str) -> dict:
    yes, no, dunno = ANSWERS[lang]
    c = case(lang)
    c.say(yes)
    r = c.say(persona["story"][lang])
    for _ in range(12):
        if r.get("claims") is not None:
            return r
        a = persona["answers"].get(r.get("asking") or "", "dunno")
        r = c.say({"yes": yes, "no": no, "dunno": dunno}.get(a, a))
    raise AssertionError(f"{lang}: never reached the plan ({r['reply'][:80]})")


def test_demo_widows_in_every_language_reach_real_money(case):
    personas = json.load(open(PERSONAS_FILE, encoding="utf-8"))
    expect_state = {"sunita": "Bihar", "kavita": "Uttar Pradesh", "lakshmi": "Telangana"}
    for pid, p in personas.items():
        totals = {}
        for lang in ANSWERS:
            r = play_persona(case, p, lang)
            assert r["profile"]["state"] == expect_state[pid], (pid, lang)
            totals[lang] = (r["confirmed_yearly"], r["confirmed_one_time"])
            assert sum(totals[lang]) > 0, (pid, lang, [(x["scheme_id"], x["status"]) for x in r["claims"]])
        assert len(set(totals.values())) == 1, (pid, totals)  # same money whatever language she speaks



def test_factory_or_domestic_worker_gets_matching_work():
    from services import career
    bg = career.read_background("मैं फ़ैक्ट्री में पैकिंग का काम करती थी। मैं आठवीं पास हूँ।")
    assert bg["past_experience"] == "factory_labour"
    m = career.match(dict(bg, age=35), "hi")
    assert "factory_job" in {p["id"] for p in m["private"]} and "eshram" in {s["id"] for s in m["support"]}
    assert career.read_background("मेरे पति फ़ैक्ट्री में थे।").get("past_experience") is None  # his job, not hers


def test_answer_chip_values_parse(case):
    """The quick-answer buttons send values the engine understands."""
    c = case("hi")
    c.say("हाँ")
    r = c.say("मेरे पति किसान थे। मैं बिहार से हूँ, मेरी उम्र 38 साल है, नाम गीता। दो बच्चे हैं।")
    for _ in range(8):
        if r.get("claims") is not None:
            break
        a = r.get("asking")
        r = c.say({"annual_income": "2000", "husband_age": "50", "children": "son 12 years, daughter 7 years"}.get(a, "नहीं"))
    assert r.get("claims") is not None



def test_more_questions_after_the_plan(case):
    c = case("hi")
    r = c.story("मेरा नाम गीता है। मैं बिहार के गया ज़िले में रहती हूँ, उम्र 34 साल। मेरे पति मज़दूर थे, गुज़र गए। दो बच्चे हैं।")
    possible_before = sum(1 for x in r["claims"] if x["status"] == "possible")
    m = c.post("/voice/more").json()
    if possible_before:
        assert m["stage"] == "story" and m.get("asking")  # a real follow-up question
        for _ in range(6):
            if m.get("claims") is not None:
                break
            m = c.say({"children": "beti 8 saal, beta 12 saal", "annual_income": "2000", "husband_age": "40"}.get(m.get("asking"), "हाँ"))
        assert m.get("claims") is not None



def test_career_by_voice_and_multiple_preferences(case):
    c = case("hi")
    c.story(SUNITA)
    r = c.post("/career/profile", text="मैं पढ़ी नहीं हूँ, सिलाई आती है, घर से काम चाहिए").json()
    assert r["profile"]["education_level"] == "none" and r["profile"]["past_experience"] == "tailoring_business"
    r = c.post("/career/profile", work_preference=["wfh", "part_time", "local_govt"]).json()
    assert set(r["profile"]["work_preference"]) == {"wfh", "part_time", "local_govt"} and r["count"] > 0
    assert any(p["id"] in ("tailoring", "home_food") for p in r["private"])  # work that needs no reading


# ── children: each child's sex and age is always asked ────────────────────
def test_children_count_leads_to_sex_and_age_followup(case):
    c = case("en")
    c.say("yes")
    r = c.say("My name is Meena. I live in Gaya, Bihar, I am 34. My husband was a labourer and he died. "
              "I have two children.")
    assert r["stage"] == "story" and r.get("claims") is None
    assert "son or daughter" in r["reply"] and r.get("asking") == "children"
    r = c.say("one son and one daughter")  # sex only: Saathi still needs the ages
    assert "son or daughter" in r["reply"] or "age" in r["reply"]
    r = c.say("son 12 years, daughter 7 years")
    for _ in range(6):
        if r.get("claims") is not None:
            break
        r = c.say("don't know")
    assert r.get("claims") is not None
    import json as _j
    from db import SessionLocal
    from db import VoiceProfile
    with SessionLocal() as db:
        kids = _j.loads(db.get(VoiceProfile, c.id).data)["facts"]["children"]
    assert sorted((k["age"], k["girl"]) for k in kids) == [(7, True), (12, False)]


def test_children_in_story_are_not_asked_again(case):
    c = case("hi")
    c.say("हाँ")
    r = c.say(SUNITA)  # "बेटा 12 साल, बेटी 7 साल" already in her story
    assert "बेटा है या बेटी" not in r["reply"]


def test_career_spoken_answer_maps_to_a_card(client):
    u = lambda f, t: client.post("/career/understand", json={"field": f, "text": t, "lang": "hi"}).json()["value"]
    assert u("education_level", "दसवीं पास") == "10th"
    assert u("education_level", "मैं पढ़ी नहीं हूँ") == "none"
    assert u("past_experience", "सिलाई का काम") == "tailoring_business"
    assert u("past_experience", "नहीं, कभी नौकरी नहीं की") == "none"
    assert u("work_preference", "घर से काम और अपना धंधा") == ["wfh", "self_employed"]
    assert u("education_level", "hmm") is None
