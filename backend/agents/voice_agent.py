"""Voice agent — the voice-first front door to Pension Saathi.

She does not fill a form or answer five fixed questions. She taps one button
and tells her story in one go, in her own words ("Mere pati Raju driver the,
pichle mahine guzar gaye, do bachche hain, Bihar mein rehti hoon..."). This
agent:

  1. pulls every fact it can out of that one breath of speech
     (deterministic rules for Hindi / Hinglish / Telugu / English, plus an
     LLM pass when an AI key is configured),
  2. asks short spoken follow-ups ONLY for the facts discovery still needs,
  3. runs the existing discovery engine and answers with a short spoken
     summary of what she is owed,
  4. handles "my in-laws kept the papers" with a plan to get them re-issued,
  5. answers "when will my money come?" from the claim statuses,
  6. checks names across her documents and drafts a self-declaration when
     they don't match, and
  7. builds an office-ready claim packet for the clerk.

Everything here works without any API key.
"""

from __future__ import annotations

import json
import os
import re
import time

from agents import discovery_agent
from agents.onboarding_agent import (
    INDIAN_STATES,
    LOCAL_STATE_NAMES,
    OCCUPATIONS,
    parse_yes_no,
)
from db import Claim, Conversation, Document, SessionLocal, VoiceProfile, Widow, log_action, utcnow
from services import crypto
from services.documents import MUST_OBTAIN_HINTS, assess_claim, office_for
from services.gemini import gemini_service
from services.rag import scheme_rag
from services import career, eligibility
from services.eligibility import FACTS as ENGINE_FACTS

FULL_LANGS = ("hi", "te", "en")  # spoken templates written by hand
LLM_LANGS = {"ta": "Tamil", "kn": "Kannada", "mr": "Marathi", "bn": "Bengali"}  # translated when an AI key is set

# Facts discovery needs, in the order we ask for them.
REQUIRED = ["state", "husband_occupation", "age", "children_count", "name"]
MAX_QUESTIONS = 4  # deciding questions after her story, most valuable first

DOC_TYPES = ["death_certificate", "aadhaar", "bank_passbook", "ration_card"]

# ───────────────────────────────────────────────────────────── spoken lines
SAY: dict[str, dict[str, str]] = {
    "greeting": {
        "hi": "नमस्ते बहन, मैं साथी हूँ। अपनी बात अपने शब्दों में बताइए — आप कहाँ रहती हैं, पति क्या काम करते थे, आपकी उम्र, बच्चे, और कौन से कागज़ आपके पास हैं।",
        "te": "నమస్తే అక్కా, నేను సాథీని. మీ గురించి మీ మాటల్లో చెప్పండి — మీరు ఎక్కడ ఉంటారు, మీ భర్త ఏ పని చేసేవారు, మీ వయస్సు, పిల్లలు, మీ దగ్గర ఏ కాగితాలు ఉన్నాయి.",
        "en": "Hello sister, I am Saathi. Tell me about yourself in your own words — where you live, what work your husband did, your age, your children, and which papers you have.",
    },
    "ack": {"hi": "समझ गई।", "te": "అర్థమైంది.", "en": "Got it."},
    "ask_state": {
        "hi": "आप किस राज्य और ज़िले में रहती हैं?",
        "te": "మీరు ఏ రాష్ట్రం, ఏ జిల్లాలో ఉంటారు?",
        "en": "Which state and district do you live in?",
    },
    "ask_husband_occupation": {
        "hi": "आपके पति क्या काम करते थे? जैसे खेती, मज़दूरी, ड्राइवर, या सरकारी नौकरी?",
        "te": "మీ భర్త ఏ పని చేసేవారు? వ్యవసాయం, కూలి, డ్రైవర్, లేదా ప్రభుత్వ ఉద్యోగం?",
        "en": "What work did your husband do? Farming, daily wage work, driving, or a government job?",
    },
    "ask_age": {"hi": "आपकी उम्र कितनी है?", "te": "మీ వయస్సు ఎంత?", "en": "How old are you?"},
    "ask_children_count": {
        "hi": "आपके कितने बच्चे हैं?",
        "te": "మీకు ఎంత మంది పిల్లలు ఉన్నారు?",
        "en": "How many children do you have?",
    },
    "ask_daughter": {
        "hi": "क्या आपकी कोई बेटी 10 साल से छोटी है? हाँ या ना बोलिए।",
        "te": "మీకు 10 ఏళ్ల లోపు కూతురు ఉందా? అవును లేదా లేదు అని చెప్పండి.",
        "en": "Do you have a daughter under 10? Please say yes or no.",
    },
    "ask_name": {"hi": "और आपका नाम क्या है?", "te": "మీ పేరు ఏమిటి?", "en": "And what is your name?"},
    "searching": {
        "hi": "बहुत अच्छा। मैं आपकी सारी योजनाएँ ढूँढ रही हूँ।",
        "te": "చాలా బాగుంది. మీకు వర్తించే పథకాలన్నీ వెతుకుతున్నాను.",
        "en": "Thank you. I am finding every scheme you are owed.",
    },
    "result": {
        "hi": "{name} जी, आपको {n} योजनाओं का हक़ है — कुल लगभग ₹{total}। सबसे बड़ी: {top}।",
        "te": "{name} గారు, మీకు {n} పథకాలు వర్తిస్తాయి — మొత్తం సుమారు ₹{total}. ముఖ్యమైనవి: {top}.",
        "en": "{name}, you qualify for {n} schemes — about ₹{total} in total. The biggest: {top}.",
    },
    "consent": {
        "hi": "नमस्ते बहन, मैं साथी हूँ। मैं आपकी सरकारी योजनाएँ ढूँढने में मदद करूँगी। इसके लिए आपकी बातें और कागज़ सिर्फ़ आवेदन के लिए इस्तेमाल होंगे, किसी और को नहीं दिए जाएँगे। क्या आप सहमत हैं? हाँ या ना बोलिए।",
        "te": "నమస్తే అక్కా, నేను సాథీని. మీకు ప్రభుత్వ పథకాలు వెతకడంలో సహాయం చేస్తాను. మీ మాటలు, కాగితాలు దరఖాస్తుకు మాత్రమే వాడతాం, ఇంకెవరికీ ఇవ్వం. మీరు అంగీకరిస్తారా? అవును లేదా లేదు చెప్పండి.",
        "en": "Hello sister, I am Saathi. I will help you find your government schemes. What you tell me and your papers will be used only for your applications and not shared with anyone else. Do you agree? Please say yes or no.",
    },
    "no_consent": {
        "hi": "कोई बात नहीं। जब आप तैयार हों, 'हाँ' बोलिए, मैं यहीं हूँ।",
        "te": "పర్వాలేదు. మీరు సిద్ధమైనప్పుడు 'అవును' అని చెప్పండి, నేను ఇక్కడే ఉన్నాను.",
        "en": "That's alright. Whenever you are ready, say 'yes' — I am right here.",
    },
    "duplicate": {
        "hi": "ध्यान दीजिए: इनमें से एक कागज़ किसी और आवेदन में भी इस्तेमाल हुआ है। काउंटर पर इसकी जाँच होगी।",
        "te": "గమనించండి: ఈ కాగితాల్లో ఒకటి వేరే దరఖాస్తులో కూడా వాడారు. కౌంటర్‌లో దీన్ని తనిఖీ చేస్తారు.",
        "en": "Please note: one of these papers is also used in another application. It will be checked at the counter.",
    },
    "again": {"hi": "माफ़ कीजिए, मैं समझ नहीं पाई।", "te": "క్షమించండి, నాకు అర్థం కాలేదు.", "en": "Sorry, I didn't catch that."},
    "result2": {
        "hi": "{name} जी, आपको {n} योजनाओं का पक्का हक़ है — {money}। सबसे बड़ी: {top}।",
        "te": "{name} గారు, మీకు {n} పథకాలు ఖచ్చితంగా వర్తిస్తాయి — {money}. ముఖ్యమైనవి: {top}.",
        "en": "{name}, you are surely entitled to {n} schemes — {money}. The biggest: {top}.",
    },
    "per_year": {"hi": "हर साल ₹{amount}", "te": "ప్రతి సంవత్సరం ₹{amount}", "en": "₹{amount} every year"},
    "one_time": {"hi": "एक बार में ₹{amount}", "te": "ఒకేసారి ₹{amount}", "en": "₹{amount} as a one-time payment"},
    "and": {"hi": " और ", "te": " మరియు ", "en": " and "},
    "no_confirmed": {
        "hi": "{name} जी, अभी कोई योजना पक्की नहीं हुई, पर कुछ कागज़ जाँचने पर मिल सकती हैं।",
        "te": "{name} గారు, ఇప్పటికి ఏ పథకం ఖచ్చితం కాలేదు, కానీ కొన్ని కాగితాలు చూస్తే రావచ్చు.",
        "en": "{name}, no scheme is certain yet, but some may be possible once a few papers are checked.",
    },
    "possible": {
        "hi": "{m} और योजनाएँ कागज़ जाँचने के बाद मिल सकती हैं।",
        "te": "మరో {m} పథకాలు కాగితాలు చూసిన తర్వాత రావచ్చు.",
        "en": "{m} more schemes may be possible after checking some papers.",
    },
    "kids": {
        "hi": "आपके बच्चों के लिए भी योजनाएँ हैं।",
        "te": "మీ పిల్లల కోసం కూడా పథకాలు ఉన్నాయి.",
        "en": "There are schemes for your children too.",
    },
    "no_result": {
        "hi": "अभी मुझे कोई पक्की योजना नहीं मिली। अपने पति के काम या अपनी उम्र के बारे में थोड़ा और बताइए।",
        "te": "ఇప్పటికి ఖచ్చితమైన పథకం దొరకలేదు. మీ భర్త పని లేదా మీ వయస్సు గురించి ఇంకొంచెం చెప్పండి.",
        "en": "I could not confirm a scheme yet. Tell me a little more about your husband's work or your age.",
    },
    "papers_plan": {
        "hi": "कागज़ न हों तो भी चिंता मत कीजिए। मृत्यु प्रमाण पत्र की नई कॉपी पंचायत या नगर पालिका के रजिस्ट्रार से मिल जाती है, और आधार दिखाने पर बैंक नई पासबुक देता है। ज़रूरत हो तो 181 महिला हेल्पलाइन पर फ़ोन कीजिए।",
        "te": "కాగితాలు లేకపోయినా బాధపడకండి. మరణ ధృవీకరణ పత్రం కాపీ పంచాయతీ లేదా మునిసిపాలిటీ రిజిస్ట్రార్ దగ్గర దొరుకుతుంది, ఆధార్ చూపిస్తే బ్యాంక్ కొత్త పాస్‌బుక్ ఇస్తుంది. అవసరమైతే 181 మహిళా హెల్ప్‌లైన్‌కు ఫోన్ చేయండి.",
        "en": "Don't worry if you don't have the papers. A copy of the death certificate can be had from the panchayat or municipal registrar, and the bank gives a new passbook when you show your Aadhaar. If you need help, call the 181 women's helpline.",
    },
    "career": {
        "hi": "आपकी पढ़ाई और काम के हिसाब से {n} नौकरी या कमाई के रास्ते भी मिले हैं — 'मेरी दूसरी पारी' में देखिए।",
        "te": "మీ చదువు, పని అనుభవం ప్రకారం {n} ఉద్యోగ లేదా సంపాదన మార్గాలు కూడా దొరికాయి — 'నా రెండో ఇన్నింగ్స్'లో చూడండి.",
        "en": "Based on your education and work, I also found {n} job or earning paths — see 'My Second Innings'.",
    },
    "next": {
        "hi": "अब अपने कागज़ दिखाइए, या 'पैकेट बनाओ' बोलिए।",
        "te": "ఇప్పుడు మీ కాగితాలు చూపించండి, లేదా 'ప్యాకెట్ తయారు చేయి' అని చెప్పండి.",
        "en": "Now show me your papers, or say 'make my packet'.",
    },
    "open_packet": {
        "hi": "आपका पैकेट तैयार है। इसे प्रिंट करके दफ़्तर ले जाइए।",
        "te": "మీ ప్యాకెట్ సిద్ధంగా ఉంది. దీన్ని ప్రింట్ చేసి ఆఫీసుకు తీసుకెళ్ళండి.",
        "en": "Your packet is ready. Print it and take it to the office.",
    },
    "open_papers": {
        "hi": "ठीक है, अपने कागज़ की फ़ोटो दिखाइए।",
        "te": "సరే, మీ కాగితం ఫోటో చూపించండి.",
        "en": "Okay, show me a photo of your paper.",
    },
    "overdue": {
        "hi": "समय निकल गया है, शिकायत का पत्र तैयार है",
        "te": "గడువు దాటింది, ఫిర్యాదు లేఖ సిద్ధంగా ఉంది",
        "en": "it is late, a complaint letter is ready",
    },
    "expected": {
        "hi": "{date} तक आने की उम्मीद",
        "te": "{date} లోపు రావచ్చు",
        "en": "expected by {date}",
    },
    "status": {
        "hi": "{n} योजनाओं में से {received} में पैसा आ चुका है, {filed} के आवेदन जमा हैं, और {waiting} के लिए अभी कागज़ चाहिए।",
        "te": "{n} పథకాల్లో {received} లో డబ్బు వచ్చింది, {filed} దరఖాస్తులు సమర్పించబడ్డాయి, {waiting} కోసం ఇంకా కాగితాలు కావాలి.",
        "en": "Of your {n} schemes, money has arrived for {received}, {filed} applications are submitted, and {waiting} still need papers.",
    },
    "mismatch": {
        "hi": "{doc_a} पर नाम '{a}' है और {doc_b} पर '{b}'। इससे आवेदन रुक सकता है। मैंने 'एक ही व्यक्ति' का स्व-घोषणा पत्र बना दिया है — इसे पैकेट के साथ प्रिंट कर लीजिए।",
        "te": "{doc_a} లో పేరు '{a}', {doc_b} లో '{b}'. దీనివల్ల దరఖాస్తు ఆగిపోవచ్చు. 'ఇద్దరూ ఒకే వ్యక్తి' అనే స్వీయ ప్రకటన తయారు చేశాను — ప్యాకెట్‌తో ప్రింట్ చేసుకోండి.",
        "en": "Your {doc_a} says '{a}' but your {doc_b} says '{b}'. That can get the application rejected. I have drafted a 'one and the same person' self-declaration — print it with your packet.",
    },
    "names_ok": {
        "hi": "आपके सब कागज़ों पर नाम एक जैसा है। बहुत अच्छा।",
        "te": "మీ కాగితాలన్నింటిలో పేరు ఒకేలా ఉంది. చాలా బాగుంది.",
        "en": "The name matches on all your papers. Good.",
    },
    "no_papers_yet": {
        "hi": "अभी कोई कागज़ नहीं मिला। फ़ोटो दिखाइए, या नमूना कागज़ आज़माइए।",
        "te": "ఇంకా కాగితాలు రాలేదు. ఫోటో చూపించండి, లేదా నమూనా కాగితాలు ప్రయత్నించండి.",
        "en": "I don't have any papers yet. Show me a photo, or try the sample papers.",
    },
}

DOC_LABEL = {
    "death_certificate": {"hi": "मृत्यु प्रमाण पत्र", "te": "మరణ ధృవీకరణ పత్రం", "en": "death certificate"},
    "aadhaar": {"hi": "आधार", "te": "ఆధార్", "en": "Aadhaar"},
    "bank_passbook": {"hi": "पासबुक", "te": "పాస్‌బుక్", "en": "bank passbook"},
    "ration_card": {"hi": "राशन कार्ड", "te": "రేషన్ కార్డు", "en": "ration card"},
}

FALLBACK_NAME = {"hi": "बहन", "te": "అక్కా", "en": "Sister"}


def _short_lang(lang: str | None) -> str:
    return (lang or "hi").split("-")[0].lower()


def say(key: str, lang: str, **kw) -> str:
    """A spoken line in her language. Hand-written for hi/te/en; for Tamil,
    Kannada and Marathi the English line is translated by the LLM when an AI
    key is configured, otherwise it is spoken in English."""
    table = SAY[key]
    if lang in table:
        return table[lang].format(**kw)
    text = table["en"].format(**kw)
    if lang in LLM_LANGS and not gemini_service.mock:
        try:
            out = gemini_service.chat(
                f"Translate into simple spoken {LLM_LANGS[lang]} for an elderly woman. "
                f"Keep numbers and ₹ amounts. Reply with the translation only:\n{text}"
            ).strip()
            if out:
                return out
        except Exception as e:  # never let translation break the conversation
            print(f"[voice] translate failed: {str(e)[:100]}")
    return text


# ───────────────────────────────────────────────────────── fact extraction
_NUM_WORDS = {
    # Hindi / Hinglish
    "ek": 1, "do": 2, "teen": 3, "tin": 3, "char": 4, "chaar": 4, "paanch": 5, "panch": 5,
    "chhe": 6, "chah": 6, "saat": 7, "aath": 8, "nau": 9, "das": 10,
    "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "छः": 6, "सात": 7,
    # Telugu
    "okka": 1, "okati": 1, "okaru": 1, "rendu": 2, "iddaru": 2, "moodu": 3, "mugguru": 3,
    "naalugu": 4, "naluguru": 4, "ఒక": 1, "ఒకరు": 1, "ఒక్కరు": 1, "ఇద్దరు": 2, "రెండు": 2,
    "ముగ్గురు": 3, "మూడు": 3, "నలుగురు": 4, "నాలుగు": 4,
    # English
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    # Tamil, Kannada, Marathi, Bengali
    "ஒரு": 1, "ஒன்று": 1, "இரண்டு": 2, "மூன்று": 3, "நான்கு": 4, "ஐந்து": 5,
    "ಒಂದು": 1, "ಎರಡು": 2, "ಮೂರು": 3, "ನಾಲ್ಕು": 4, "ಐದು": 5,
    "दोन": 2, "चार ": 4, "पाच": 5,
    "এক": 1, "একটি": 1, "দুই": 2, "দুটি": 2, "তিন": 3, "তিনটি": 3, "চার": 4, "পাঁচ": 5,
}
_NUM_TOKEN = r"(\d{1,2}|" + "|".join(sorted(map(re.escape, _NUM_WORDS), key=len, reverse=True)) + r")"

_CHILD_WORDS = (r"(bachche|bacche|bachhe|bachchey|baccha|bachcha|children|child|kids|बच्चे|बच्चा|बच्चें|pillalu|పిల్లలు|పిల్లలున్నారు|"
                r"குழந்தைகள்|குழந்தை|பிள்ளைகள்|ಮಕ್ಕಳು|ಮಗು|मुलं|मुले|मुलांना|সন্তান|বাচ্চা|ছেলেমেয়ে)")
_NO_CHILD = re.compile(r"(koi bachcha nahi|koi bacche nahi|no children|no child|कोई बच्चा नहीं|బిడ్డలు లేరు|పిల్లలు లేరు)", re.I)
_AGE_UNIT = r"(saal|sal|varsh|years?|yrs|साल|वर्ष|वर्षे|ఏళ్ళు|ఏళ్లు|సంవత్సరాలు|ఏండ్లు|வயது|ವರ್ಷ|বছর)"
_AGE_PRE = r"(umar|umr|age|aged|उम्र|उमर|vayasu|వయస్సు|వయసు|வயது|ವಯಸ್ಸು|वय|বয়স)"
_DAUGHTER = r"(beti|bitiya|ladki|daughter|girl|बेटी|बिटिया|लड़की|kuthuru|kooturu|ammayi|కూతురు|అమ్మాయి)"
_MONEY = r"(rupaye|rupaiye|rupees|rupee|rs\.?|₹|रुपये|रुपए|రూపాయలు)"

_HUSBAND_DIED = re.compile(
    r"(guzar|gujar|nahi rahe|expired|passed away|died|dead|death|mar gaye|गुज़र|गुजर|नहीं रहे|मृत्यु|"
    r"చనిపోయారు|చనిపోయాడు|మరణించారు|இறந்துவிட்டார்|இறந்தார்|காலமானார்|ಸತ್ತರು|ತೀರಿಕೊಂಡರು|ನಿಧನ|"
    r"वारले|निधन|मृत्यू|মারা গেছেন|মারা যান|মৃত্যু)", re.I)

_DOC_WORDS = {
    "death_certificate": ["death certificate", "death certi", "mrityu praman", "मृत्यु प्रमाण", "maran praman",
                          "मरण", "మరణ ధృవీకరణ", "మరణ పత్రం", "death paper"],
    "aadhaar": ["aadhaar", "aadhar", "adhar", "आधार", "ఆధార్"],
    "bank_passbook": ["passbook", "pass book", "bank ki kitab", "पासबुक", "పాస్‌బుక్", "పాస్ బుక్", "bank book"],
    "ration_card": ["ration card", "rashan card", "राशन कार्ड", "రేషన్ కార్డు", "రేషన్ కార్డ్"],
}
_MISSING = re.compile(
    r"(nahi hai|nahin hai|nahi he|nahi|नहीं है|नहीं|kho gaya|kho gayi|खो|lost|don'?t have|do not have|missing|"
    r"ledu|లేదు|పోయింది|rakh liye|rakh liya|le liye|chheen|छीन|रख लिए|रख लिया)", re.I)
_IN_LAWS = re.compile(
    r"(sasural|saas|sasur|devar|jeth|ससुराल|सास|ससुर|देवर|in-?laws|attagaru|mamagaru|atta varu|"
    r"అత్తగారు|మామగారు|అత్తింటి|అత్తవారు)", re.I)
_NAME_DIFF = re.compile(
    r"(naam alag|naam galat|alag naam|नाम अलग|नाम गलत|name (is )?different|wrong name|spelling|"
    r"పేరు వేరు|పేరు తప్పు)", re.I)

_STATUS = re.compile(
    r"(paisa kab|paise kab|kab aayega|kab ayega|kab milega|status|पैसा कब|पैसे कब|कब आएगा|कब मिलेगा|"
    r"money come|when will|where is my|पैसा कहाँ|पैसे कहाँ|कहाँ तक|क्या हुआ|मेरा आवेदन|paisa kaha|kaha tak|"
    r"డబ్బు ఎప్పుడు|ఎప్పుడు వస్తుంది|డబ్బు ఎక్కడ|ఏమైంది)", re.I)
_PACKET = re.compile(r"(packet|paket|पैकेट|print|प्रिंट|ప్యాకెట్|ప్రింట్|claim form|form bana)", re.I)
_PAPERS = re.compile(r"(photo|फ़ोटो|फोटो|kagaz dikha|कागज़ दिखा|कागज दिखा|documents? check|ఫోటో|కాగితాలు చూపి)", re.I)
_RESTART = re.compile(r"(shuru se|start again|restart|फिर से शुरू|మళ్ళీ మొదలు)", re.I)

_NAME_WORD = r"([A-Za-zऀ-෿]+(?:\s+(?:devi|kumari|bai|bibi|देवी|कुमारी|बाई|దేవి|కుమారి))?)"
_NAME_PATTERNS = [
    # Strong: she says "my name is …".
    r"(?:mera naam|mera nam|my name is|my name's|मेरा नाम|naa peru|నా పేరు|என் பெயர்|"
    r"ನನ್ನ ಹೆಸರು|माझे नाव|माझं नाव|আমার নাম)\s*(?:hai|है|is)?\s+" + _NAME_WORD,
    # A bare correction: "naam Sunita" / "नाम: सुनीता" — but not "pati ka naam Ramesh".
    r"(?:^|[\s,.।])(?<!ka )(?<!का )(?<!की )(?<!ki )(?:naam|nam|नाम|name|పేరు)\s*(?:hai|है|is)?\s*[:\-]?\s+" + _NAME_WORD,
    # Weak: "main Sunita hoon" / "I am Sunita" — only when the name closes the
    # clause, so "मैं राजस्थान से हूँ" (I am FROM Rajasthan) is not a name.
    r"(?:\bi am|\bi'm|\bmain|\bmai|मैं|నేను)\s+" + _NAME_WORD
    + r"(?=\s*(?:$|[,.।!?]|hoon|hun|hu\b|hai\b|हूँ|हूं|है|ని|ను|and\b|aur\b|और|from\b|se\b|से|ji\b|जी))",
]
_NOT_A_NAME = {
    "hai", "hoon", "hu", "hun", "है", "हूँ", "हूं", "widow", "vidhwa", "विधवा", "bihar", "the", "a", "ek",
    "bahut", "pareshan", "aapki", "aapke", "yahan", "abhi", "బాధలో", "ఒక", "విధవ", "here", "from",
    "akeli", "अकेली", "garib", "गरीब", "परेशान", "बहुत", "भी", "तो", "अब", "fine", "ok", "okay", "theek",
    "ठीक", "yes", "no", "haan", "हाँ", "नहीं", "nahi", "sorry", "बीमार", "bimar", "mother", "maa", "माँ",
    "galat", "गलत", "sahi", "सही", "wrong", "correct",
}
_HUSBAND_NAME = re.compile(
    r"(?:mere pati|pati ka naam|husband(?:'s name)?(?: was| is)?|mere husband|पति का नाम|मेरे पति|"
    r"na bhartha|నా భర్త|భర్త పేరు)\s+([A-Za-zऀ-෿]+)", re.I)


def _to_int(tok: str) -> int | None:
    tok = tok.strip().lower()
    if tok.isdigit():
        return int(tok)
    return _NUM_WORDS.get(tok)


def _digits(text: str) -> str:
    return text.translate(str.maketrans("०१२३४५६७८९౦౧౨౩౪౫౬౭౮౯০১২৩৪৫৬৭৮৯೦೧೨೩೪೫೬೭೮೯௦௧௨௩௪௫௬௭௮௯",
                                        "0123456789" * 5))


def find_state(text: str) -> tuple[str | None, str | None]:
    state = None
    for local, english in LOCAL_STATE_NAMES.items():
        if local in text:
            state = english
            break
    if not state:
        low = text.lower()
        for s in sorted(INDIAN_STATES, key=len, reverse=True):
            if s.lower() in low:
                state = s
                break
        if not state and re.search(r"\b(ap|andhra)\b", low):
            state = "Andhra Pradesh"
        if not state and re.search(r"\b(up)\b", low):
            state = "Uttar Pradesh"
    district = None
    m = re.search(r"([A-Za-zऀ-෿]+)\s+(?:district|zila|zile|jila|जिला|ज़िला|ज़िले|జిల్లా|மாவட்ட\w*|ಜಿಲ್ಲೆ\w*|जिल्ह\w*|জেলা\w*)",
                  text, re.I)
    if m:
        district = m.group(1).title()
    else:
        m = re.search(r"(?:district|zila|jila|जिला|ज़िला)\s+([A-Za-zऀ-ॿ]+)", text, re.I)
        if m:
            district = m.group(1).title()
    return state, district


def find_occupation(text: str) -> str | None:
    low = text.lower()
    extra = {
        "laborer": ["mazdoori", "majdoor", "majduri", "mistri", "rajmistri", "राजमिस्त्री", "kooli", "coolie",
                    "beldar", "building", "construction", "कूली", "మేస్త్రి", "తాపీ", "கூலி", "கட்டிட", "ಕೂಲಿ",
                    "ಕಟ್ಟಡ", "मजूर", "मजुरी", "শ্রমিক", "মজুর", "দিনমজুর"],
        "farmer": ["kheti", "khet", "kisaan", "रैतु", "raithu", "rythu", "vyavasayam", "రైతు", "వ్యవసాయం",
                   "விவசாயி", "விவசாயம்", "ರೈತ", "ಕೃಷಿ", "शेतकरी", "शेती", "কৃষক", "চাষি", "চাষ"],
        "driver": ["auto", "truck", "taxi", "ऑटो", "ट्रक", "ఆటో", "లారీ", "ஓட்டுநர்", "டிரைவர்", "ಚಾಲಕ", "ಡ್ರೈವರ್",
                   "चालक", "ड्रायव्हर", "ড্রাইভার", "চালক"],
        "government job": ["teacher", "master", "clerk", "peon", "police", "railway", "शिक्षक", "अध्यापक",
                           "टीचर", "టీచర్", "ఉపాధ్యాయుడు", "அரசு வேலை", "அரசு ஊழியர்", "ಸರ್ಕಾರಿ", "सरकारी नोकरी",
                           "সরকারি চাকরি", "সরকারি কর্মচারী"],
        "private job": ["factory", "fecktri", "फैक्ट्री", "naukri company", "pf", "தனியார்", "ಖಾಸಗಿ", "खाजगी",
                        "বেসরকারি", "কারখানা"],
        "shopkeeper": ["dukaan", "dukan", "kirana", "किराना", "అంగడి", "షాపు"],
    }
    # Most specific first: a "government teacher" is not a "driver".
    order = ["government job", "private job", "laborer", "farmer", "driver", "shopkeeper"]
    for occ in order:
        words = OCCUPATIONS.get(occ, []) + extra.get(occ, [])
        for w in words:
            if (w.isascii() and re.search(rf"\b{re.escape(w)}\b", low)) or (not w.isascii() and w in text):
                return occ
    return None


def find_age(text: str) -> int | None:
    t = _digits(text)
    for m in re.finditer(rf"{_AGE_PRE}\D{{0,12}}(\d{{2}})", t, re.I):
        n = int(m.group(2))
        if 18 <= n <= 100:
            return n
    for m in re.finditer(rf"(\d{{2}})\s*{_AGE_UNIT}", t, re.I):
        n = int(m.group(1))
        # "beti 8 saal ki" is the child's age; a woman's age is 18+
        # Only look back within the same clause: "pati mazdoor the, Bihar, 38
        # saal" is her age; "pati 45 saal ke the" is his.
        before = re.split(r"[,.।|;]", t[max(0, m.start() - 25):m.start()])[-1].lower()
        if 18 <= n <= 100 and not re.search(_DAUGHTER, before, re.I) and not re.search(r"(pati|husband|पति|భర్త)", before):
            return n
    # "I am 45" / "main 45 ki hoon" / "मैं 45 की हूँ" (no unit word)
    m = re.search(r"\b(i am|i'm|main|mai|मैं|నేను)\s+(\d{2})(?!\s*(rupe|rs|₹|रुप|రూపా|%))\b", t, re.I)
    if m and 18 <= int(m.group(2)) <= 100:
        return int(m.group(2))
    return None


def find_children(text: str) -> int | None:
    if _NO_CHILD.search(text):
        return 0
    t = _digits(text)
    m = re.search(rf"{_NUM_TOKEN}\s*{_CHILD_WORDS}", t, re.I)
    if m:
        return _to_int(m.group(1))
    # "do beta ek beti" / "2 sons and 1 daughter"
    sons = re.search(rf"{_NUM_TOKEN}\s*(beta|bete|sons?|बेटे|बेटा|కొడుకులు|కొడుకు)", t, re.I)
    daughters = re.search(rf"{_NUM_TOKEN}\s*(beti|betiyan|daughters?|बेटी|बेटियाँ|కూతుళ్ళు|కూతురు)", t, re.I)
    if sons or daughters:
        return (_to_int(sons.group(1)) or 0 if sons else 0) + (_to_int(daughters.group(1)) or 0 if daughters else 0)
    return None


def find_daughter_under_10(text: str) -> int | None:
    t = _digits(text)
    if re.search(rf"(koi beti nahi|beti nahi|no daughter|बेटी नहीं|కూతురు లేదు)", t, re.I):
        return 0
    for m in re.finditer(_DAUGHTER, t, re.I):
        window = t[m.end():m.end() + 25]
        n = re.search(r"(\d{1,2})", window)
        if n:
            return 1 if int(n.group(1)) < 10 else 0
    return None


def find_income(text: str) -> int | None:
    t = _digits(text).replace(",", "")
    if re.search(r"(koi kamai nahi|kuch nahi kamati|no income|कोई कमाई नहीं|ఆదాయం లేదు)", t, re.I):
        return 0
    m = re.search(rf"(\d{{3,6}})\s*{_MONEY}", t, re.I)
    if m:
        return int(m.group(1))
    m = re.search(rf"{_MONEY}\s*(\d{{3,6}})", t, re.I)
    if m:
        return int(m.group(2))
    return None


def _place_or_job(word: str) -> bool:
    """'Rajasthan', 'राजस्थान', 'kisan' are places and jobs, never her name."""
    state, _ = find_state(word)
    return bool(state) or bool(find_occupation(word))


def find_name(text: str) -> str | None:
    for pat in _NAME_PATTERNS:
        for m in re.finditer(pat, text, re.I):
            cand = m.group(1).strip().strip("।॥")
            first = cand.split()[0].lower()
            if first not in _NOT_A_NAME and not first.isdigit() and len(first) > 1 and not _place_or_job(cand):
                return cand.title()
    return None


def find_husband_name(text: str) -> str | None:
    m = _HUSBAND_NAME.search(text)
    if not m:
        return None
    cand = m.group(1)
    low = cand.lower()
    blocked = {"mar", "mare", "mar gaye", "gaye", "gye", "guzre", "guzar", "gujar", "expired", "died", "dead",
               "chal", "nahi", "nahin", "bimar", "beemar", "accident", "मर", "गुज़र", "गुजर", "नहीं", "बीमार",
               "ka", "ki", "ke", "the", "was", "is", "driver", "kisan", "farmer", "mazdoor", "ki", "ne", "का",
               "की", "थे", "a", "an", "and", "died", "passed", "ड्राइवर", "किसान", "मज़दूर", "मजदूर", "पिछले", "pichle", "guzar", "nahi", "sarkari"}
    if low in blocked or len(low) < 3 or find_occupation(cand):
        return None
    return cand.title()


def find_documents(text: str) -> tuple[list[str], list[str]]:
    """Which papers she says she has, and which she says are missing/kept."""
    have, missing = [], []
    low = text.lower()
    for dtype, words in _DOC_WORDS.items():
        for w in words:
            idx = low.find(w.lower()) if w.isascii() else text.find(w)
            if idx < 0:
                continue
            after = text[idx: idx + len(w) + 40]
            before = text[max(0, idx - 30): idx]
            if _MISSING.search(after) or re.search(r"(no |bina |बिना |without )$", before.lower()):
                missing.append(dtype)
            else:
                have.append(dtype)
            break
    return have, missing


def extract_rules(text: str) -> dict:
    """Deterministic extraction — works with no API key."""
    state, district = find_state(text)
    have, missing = find_documents(text)
    facts = {
        "name": find_name(text),
        "husband_name": find_husband_name(text),
        "state": state,
        "district": district,
        "age": find_age(text),
        "children_count": find_children(text),
        "daughter_under_10": find_daughter_under_10(text),
        "monthly_income": find_income(text),
        "husband_occupation": find_occupation(text),
        "docs_have": have,
        "docs_missing": missing,
        "in_laws_holding_docs": bool(_IN_LAWS.search(text) and (missing or _MISSING.search(text))),
        "name_mismatch_mentioned": bool(_NAME_DIFF.search(text)),
    }
    if facts["in_laws_holding_docs"] and not missing:
        facts["docs_missing"] = ["death_certificate", "bank_passbook"]
    return facts


_LLM_PROMPT = """A widow in India described her situation by voice (it may be Hindi, Hinglish,
Telugu, Tamil, Kannada, Marathi or English, possibly with speech-recognition errors).
Extract ONLY what she actually said. Return a JSON object with exactly these keys:
name (her own name or null), husband_name (or null), state (Indian state in English or null),
district (in English or null), age (her age, number or null), children_count (number or null),
daughter_under_10 (true/false/null), monthly_income (rupees per month, number or null),
husband_occupation (one of: farmer, laborer, driver, government job, private job, shopkeeper, or null),
docs_have (list from: death_certificate, aadhaar, bank_passbook, ration_card),
docs_missing (list from the same), in_laws_holding_docs (true/false),
name_mismatch_mentioned (true/false), bpl (has a BPL/Antyodaya ration card: true/false/null),
husband_accident (died in an accident: true/false/null), husband_age (number or null),
husband_pf (PF was deducted from his salary: true/false/null), husband_land (farm land in his name: true/false/null),
children (list of {"age": number, "girl": true/false} or null),
education_level (HER OWN schooling, one of: none, below_10, 10th, 12th, diploma_iti, graduate, post_graduate, bed_nursing, or null),
past_experience (HER OWN past work, not her husband's; one of: none, teaching, accounting, healthcare, office_admin, it_bpo, tailoring_business, or null),
work_preference (one of: wfh, local_govt, part_time, self_employed, or null). JSON only, no prose.

She said: """


def extract_llm(text: str) -> dict:
    if gemini_service.mock:
        return {}
    try:
        raw = gemini_service.chat(_LLM_PROMPT + text)
        m = re.search(r"\{.*\}", raw, re.S)
        data = json.loads(m.group(0)) if m else {}
    except Exception as e:
        print(f"[voice] LLM extraction failed, using rules only: {str(e)[:100]}")
        return {}
    out = {}
    for k, v in data.items():
        if v in (None, "", [], "null"):
            continue
        if k == "daughter_under_10" and isinstance(v, bool):
            v = 1 if v else 0
        if k in ("age", "children_count", "monthly_income"):
            try:
                v = int(v)
            except (TypeError, ValueError):
                continue
        if k == "husband_occupation" and v not in scheme_rag.KNOWN_OCCUPATIONS:
            continue
        if k in CAREER_CHOICES and v not in CAREER_CHOICES[k]:
            continue
        if k == "children":
            if not isinstance(v, list):
                continue
            v = [{"age": int(c["age"]), "girl": c.get("girl")} for c in v
                 if isinstance(c, dict) and str(c.get("age", "")).isdigit()]
            if not v:
                continue
        out[k] = v
    return out


def extract_facts(text: str) -> dict:
    facts = extract_rules(text)
    facts.update(story_facts(text))
    facts.update(career.read_background(text))
    for k, v in extract_llm(text).items():
        if k in ("docs_have", "docs_missing"):
            facts[k] = sorted(set(facts.get(k) or []) | {d for d in v if d in DOC_TYPES})
        elif k in ("in_laws_holding_docs", "name_mismatch_mentioned"):
            facts[k] = bool(facts.get(k)) or bool(v)
        else:
            facts[k] = v  # the LLM reads context better than the rules
    return facts


def parse_focused(field: str, text: str) -> dict:
    """She is answering a specific question — accept a bare answer like
    'Bihar', '35', 'do', 'haan' that the open-story rules would miss."""
    t = _digits(text).strip()
    nums = [int(n) for n in re.findall(r"\d+", t)]
    word_num = next((_to_int(w) for w in re.findall(r"[\wऀ-෿]+", t.lower()) if _to_int(w)), None)
    if field == "age" and nums:
        return {"age": nums[0]} if 18 <= nums[0] <= 100 else {}
    if field == "children_count":
        if nums:
            return {"children_count": nums[0]}
        if word_num:
            return {"children_count": word_num}
        if _NO_CHILD.search(text) or parse_yes_no(text) is False or t in ("koi nahi", "कोई नहीं"):
            return {"children_count": 0}
    if field == "daughter":
        yn = parse_yes_no(text)
        if yn is not None:
            return {"daughter_under_10": 1 if yn else 0}
    if field == "state":
        state, district = find_state(text)
        if state:
            return {"state": state, "district": district}
    if field == "husband_occupation":
        occ = find_occupation(text)
        if occ:
            return {"husband_occupation": occ}
        if len(t) > 1:
            return {"husband_occupation": t[:60]}
    if field == "name":
        if _DONT_KNOW.search(text) or parse_yes_no(text) is not None:
            return {}  # "पता नहीं" / "हाँ" is never her name
        name = find_name(text)
        if not name:
            words = [w for w in re.findall(r"[A-Za-zऀ-෿]+", text)
                     if w.lower() not in _NOT_A_NAME | {"mera", "naam", "nam", "मेरा", "नाम", "my", "name", "is",
                                                         "నా", "పేరు", "ji", "जी"}]
            name = " ".join(words[:2]).title() if words else None
            if name and _place_or_job(name):
                name = None
        if name:
            return {"name": name}
    return {}



# ───────────────────────────────────────── facts the eligibility engine asks
CAREER_KEYS = ("education_level", "past_experience", "experience_years", "work_preference")
CAREER_CHOICES = {"education_level": career.EDUCATION_LEVELS, "past_experience": career.EXPERIENCES,
                  "work_preference": career.PREFERENCES}
ENGINE_FACT_KEYS = ("bpl", "annual_income", "husband_pmjjby", "husband_pmsby", "husband_accident",
                    "husband_bocw", "husband_pf", "husband_land", "husband_age", "children",
                    "children_in_school")

_DONT_KNOW = re.compile(r"(pata nahi|pata nahin|nahi pata|नहीं पता|पता नहीं|मालूम नहीं|don'?t know|not sure|"
                        r"maloom nahi|తెలియదు|తెలీదు|gottu ledu|தெரியாது|தெரியல|ಗೊತ್ತಿಲ್ಲ|माहीत नाही|माहिती नाही|"
                        r"জানি না|জানিনা|জানা নেই|தெரியவில்லை|ತಿಳಿಯದು|ಗೊತ್ತಿಲ್ಲ|माहित नाही)", re.I)
_NOTHING = re.compile(r"(kuch nahi|kuchh nahi|कुछ नहीं|कोई नहीं|koi nahi|nothing|no income|zero|ఏమీ లేదు|ఏం లేదు)", re.I)
_THOUSAND = r"(hazaar|hazar|हज़ार|हजार|thousand|వేలు|వేల)"
_SON = r"(beta|bete|ladka|son|boy|बेटा|बेटे|लड़का|abbayi|koduku|అబ్బాయి|కొడుకు|மகன்|ಮಗ(?!ಳ)|मुलगा|ছেলে)"
_GIRL = r"(beti|bitiya|ladki|daughter|girl|बेटी|बिटिया|लड़की|ammayi|kuthuru|అమ్మాయి|కూతురు|மகள்|ಮಗಳು|मुलगी|মেয়ে)"
_SONS_N = r"(bete|beta|ladke|ladka|sons?|boys?|बेटे|बेटा|लड़के|लड़का|abbayilu|abbayi|koduku|kodukulu|అబ్బాయిలు|అబ్బాయి|కొడుకులు|కొడుకు|மகன்கள்|மகன்|ಗಂಡುಮಕ್ಕಳು|ಮಗ(?!ಳ)|मुलगे|मुलगा|ছেলে)"
_GIRLS_N = r"(betiyan|betiyaan|beti|ladkiyan|ladki|daughters?|girls?|बेटियाँ|बेटियां|बेटी|लड़कियाँ|लड़कियां|लड़की|ammayilu|ammayi|kuthurlu|అమ్మాయిలు|అమ్మాయి|కూతుళ్ళు|కూతురు|மகள்கள்|மகள்|ಹೆಣ್ಣುಮಕ್ಕಳು|ಮಗಳು|मुली|मुलगी|মেয়ে)"


def parse_number(text: str) -> int | None:
    """'3000', 'teen hazaar', '3 हज़ार', '45' → int; 'kuch nahi' → 0."""
    t = _digits(text).replace(",", "").lower()
    if _NOTHING.search(t):
        return 0
    m = re.search(rf"(\d+(?:\.\d+)?)\s*{_THOUSAND}", t)
    if m:
        return int(float(m.group(1)) * 1000)
    for w, n in sorted(_NUM_WORDS.items(), key=lambda kv: -len(kv[0])):
        if re.search(rf"(?<!\w){re.escape(w)}\s*{_THOUSAND}", t):
            return n * 1000
    m = re.search(r"\d+", t)
    if m:
        return int(m.group(0))
    for w in re.findall(r"[\wऀ-෿]+", t):
        if _to_int(w):
            return _to_int(w)
    return None


def parse_children(text: str) -> list[dict]:
    """'बेटा 8 साल, बेटी 5 साल' / 'son 8, daughter 5' / '8 aur 5 saal' → [{age, girl}]."""
    t = _digits(text)
    kids = []
    for m in re.finditer(rf"({_SON}|{_GIRL})\D{{0,14}}?(\d{{1,2}})(?!\d)(?!\s*(?:{_SONS_N}|{_GIRLS_N}))", t, re.I):
        word, age = m.group(1), int(m.group(m.lastindex))
        if age <= 25:
            kids.append({"age": age, "girl": bool(re.fullmatch(_GIRL, word, re.I))})
    if not kids:
        # "do bete ek beti" / "2 sons 1 daughter": we know boys and girls, not ages yet
        for word, girl in ((_SONS_N, False), (_GIRLS_N, True)):
            for m in re.finditer(rf"{_NUM_TOKEN}\s*{word}", t, re.I):
                kids += [{"age": None, "girl": girl} for _ in range(min(_to_int(m.group(1)) or 0, 10))]
        if not kids:
            for m in re.finditer(rf"(?<![\w\d]){_SON}(?![\w])|(?<![\w\d]){_GIRL}(?![\w])", t, re.I):
                if not re.search(r"\d", t):
                    kids.append({"age": None, "girl": bool(re.fullmatch(_GIRL, m.group(0), re.I))})
    if not kids:
        nums = [int(n) for n in re.findall(r"\d{1,2}", t) if int(n) <= 25]
        kids = [{"age": n, "girl": None} for n in nums]
    return kids


def children_complete(count: int | None, kids: list | None) -> bool:
    """Do we know, for every child she has, whether it's a son or daughter and the age?"""
    if not count:
        return True
    kids = kids or []
    return len(kids) >= count and all(k.get("age") is not None and k.get("girl") is not None for k in kids)


def merge_children(old: list | None, new: list, count: int | None) -> list:
    """Combine a follow-up answer with what she said before."""
    old = old or []
    if not old or (count and len(new) >= count):
        return new
    # fill gaps: a child we knew only as 'daughter' now gets her age, etc.
    out = [dict(k) for k in old]
    rest = []
    for k in new:
        slot = next((o for o in out if (o.get("age") is None and k.get("age") is not None
                                        and o.get("girl") in (None, k.get("girl")))
                     or (o.get("girl") is None and k.get("girl") is not None
                         and o.get("age") in (None, k.get("age")))), None)
        if slot is not None:
            slot.update({x: v for x, v in k.items() if v is not None})
        else:
            rest.append(k)
    out += rest
    if count and len(out) > count and len(new) <= count:
        return new
    return out


KIDS_Q = {
    "hi": "आपने बताया {n} बच्चे हैं। हर बच्चे के बारे में बताइए — बेटा है या बेटी, और उम्र कितनी है। जैसे: 'बेटा 12 साल, बेटी 7 साल'। बेटियों के लिए अलग योजनाएँ हैं, इसलिए यह ज़रूरी है।",
    "te": "మీకు {n} మంది పిల్లలు అన్నారు. ప్రతి బిడ్డ గురించి చెప్పండి — అబ్బాయా అమ్మాయా, వయస్సు ఎంత. ఉదా: 'అబ్బాయి 12 ఏళ్ళు, అమ్మాయి 7 ఏళ్ళు'. అమ్మాయిలకు ప్రత్యేక పథకాలు ఉన్నాయి.",
    "en": "You said you have {n} children. For each child, tell me: son or daughter, and how old. For example: 'son 12 years, daughter 7 years'. Some schemes are only for daughters, so this matters.",
}
KIDS_Q_MORE = {
    "hi": "धन्यवाद। बाकी बच्चों के बारे में भी बताइए — बेटा या बेटी, और उम्र।",
    "te": "ధన్యవాదాలు. మిగతా పిల్లల గురించి కూడా చెప్పండి — అబ్బాయా అమ్మాయా, వయస్సు.",
    "en": "Thank you. Now tell me about the other children too: son or daughter, and their age.",
}


def _DONT_KNOW_KIDS(extra: dict) -> bool:
    return bool(extra.get("kids_unknown"))


def kids_question(lang: str, count: int, first: bool) -> str:
    q = (KIDS_Q if first else KIDS_Q_MORE)
    if lang in q:
        return q[lang].format(n=count)
    return say_text(q["en"].format(n=count), lang)


def parse_fact(fact: str, text: str) -> tuple[bool, object]:
    """Her answer to a deciding question. Returns (understood, value);
    'pata nahi' is understood as 'unknown' so Saathi moves on."""
    if _DONT_KNOW.search(text):
        return True, None
    kind = ENGINE_FACTS.get(fact, {}).get("type")
    if kind == "yes_no":
        yn = parse_yes_no(text)
        return (yn is not None), yn
    if kind == "number":
        n = parse_number(text)
        if n is None and fact == "annual_income" and parse_yes_no(text) is False:
            n = 0  # "नहीं" to "how much does the house earn?" = no income
        if n is None:
            return False, None
        return True, n * ENGINE_FACTS[fact].get("scale", 1)
    if kind == "children":
        kids = parse_children(text)
        return bool(kids), kids or None
    return False, None


def story_facts(text: str) -> dict:
    """Engine facts she often mentions on her own in the story."""
    t = _digits(text)
    out: dict = {}
    if re.search(r"(\bBPL\b|बीपीएल|antyodaya|अंत्योदय|అంత్యోదయ|గరీబీ|తెల్ల రేషన్|அந்தியோதயா|ಅಂತ್ಯೋದಯ|"
                 r"ಬಿಪಿಎಲ್|पिवळ|অন্ত্যোদয়|বিপিএল)", t, re.I):
        out["bpl"] = True
    if re.search(r"(accident|durghatna|दुर्घटना|हादसा|हादसे|ప్రమాదం|ప్రమాదంలో|விபத்து|ಅಪಘಾತ|अपघात|দুর্ঘটনা)", t, re.I):
        out["husband_accident"] = True
    if re.search(r"(labou?r card|shram card|श्रम कार्ड|लेबर कार्ड|लेबर कार्ड|లేబర్ కార్డు)", t, re.I):
        out["husband_bocw"] = True
    m = re.search(r"(\bPF\b|पीएफ|provident)", t, re.I)
    if m:
        out["husband_pf"] = not bool(_MISSING.search(t[m.end():m.end() + 25]))
    if re.search(r"(zameen|zamin|ज़मीन|जमीन|khet apna|अपना खेत|భూమి|పొలం|நிலம்|ಜಮೀನು|ಹೊಲ|शेतजमीन|জমি)", t, re.I):
        out["husband_land"] = True
    m = re.search(r"(?:pati|husband|पति|భర్త|ఆయన|கணவர|ಗಂಡ|पती|স্বামী)\D{0,25}?(\d{2})\s*" + _AGE_UNIT, t, re.I)
    if m and 18 <= int(m.group(1)) <= 100:
        out["husband_age"] = int(m.group(1))
    if re.search(rf"{_SON}|{_GIRL}", t, re.I) and re.search(rf"({_SON}|{_GIRL})\D{{0,14}}\d{{1,2}}", t, re.I):
        kids = parse_children(t)
        if kids:
            out["children"] = kids
    m = re.search(r"(school|skool|स्कूल|पढ़ते|पढ़ती|పాఠశాల|స్కూల్|చదువు|பள்ளி|ಶಾಲೆ|शाळ|স্কুল)", t, re.I)
    if m:
        out["children_in_school"] = not bool(_MISSING.search(t[m.end():m.end() + 25]))
    return out


# ───────────────────────────────────────────────────────────── persistence
def _load(db, widow_id: str) -> tuple[Widow, VoiceProfile]:
    widow = db.get(Widow, widow_id)
    if widow is None:
        raise ValueError("unknown widow")
    vp = db.get(VoiceProfile, widow_id)
    if vp is None:
        vp = VoiceProfile(widow_id=widow_id, data="{}")
        db.add(vp)
    return widow, vp


def _merge(widow: Widow, vp: VoiceProfile, facts: dict) -> list[str]:
    """Write new facts onto the profile. Returns which fields changed."""
    changed = []
    for col in ("name", "state", "district", "age", "children_count", "monthly_income", "husband_occupation"):
        v = facts.get(col)
        if v not in (None, "") and getattr(widow, col) != v:
            setattr(widow, col, v)
            changed.append(col)
    if facts.get("daughter_under_10") is not None and widow.has_daughter_under_10 != facts["daughter_under_10"]:
        widow.has_daughter_under_10 = facts["daughter_under_10"]
        changed.append("daughter")
    if widow.children_count == 0 and widow.has_daughter_under_10 is None:
        widow.has_daughter_under_10 = 0
    extra = vp.facts()
    for k in ("husband_name",):
        if facts.get(k):
            extra[k] = facts[k]
    for k in ("docs_have", "docs_missing"):
        if facts.get(k):
            extra[k] = sorted(set(extra.get(k, [])) | set(facts[k]))
    extra["docs_missing"] = [d for d in extra.get("docs_missing", []) if d not in extra.get("docs_have", [])
                             or facts.get("in_laws_holding_docs")]
    for k in ("in_laws_holding_docs", "name_mismatch_mentioned"):
        if facts.get(k):
            extra[k] = True
    ef = extra.get("facts", {})
    for k in ENGINE_FACT_KEYS:
        if facts.get(k) is not None and ef.get(k) != facts[k]:
            ef[k] = facts[k]
            changed.append(k)
    if facts.get("children"):
        widow.children_count = max(widow.children_count or 0, len(facts["children"]))
    if facts.get("monthly_income") is not None and ef.get("annual_income") is None:
        ef["annual_income"] = int(facts["monthly_income"]) * 12
    extra["facts"] = ef
    cr = extra.get("career", {})
    for k in CAREER_KEYS:
        if facts.get(k) not in (None, "") and cr.get(k) != facts[k]:
            cr[k] = facts[k]
            changed.append(k)
    if (facts.get("husband_occupation") or widow.husband_occupation) == "government job":
        cr["husband_govt"] = True
    if cr:
        extra["career"] = cr
    if len(facts) >= 3:  # a real piece of her story: keep it for her resume
        extra["story_text"] = ((extra.get("story_text") or "") + " " + facts.get("_text", "")).strip()[-2000:]
    vp.data = json.dumps(extra, ensure_ascii=False)
    vp.updated_at = utcnow()
    return changed


def _missing_field(widow: Widow, skipped: list[str] | tuple = ()) -> str | None:
    for f in REQUIRED:
        if getattr(widow, f) in (None, "") and f not in skipped:
            return f
    return None


def _spoken_scheme_name(full: str, lang: str) -> str:
    parts = [p.strip() for p in (full or "").split(" / ")]
    if len(parts) == 2:
        local, english = parts
        if lang == "hi" and re.search(r"[ऀ-ॿ]", local):
            return local
        if lang == "te" and re.search(r"[ఀ-౿]", local):
            return local
        return re.sub(r"\s*\(.*?\)", "", english)
    return full


def _inr(n: int) -> str:
    """Indian digit grouping: 473400 -> 4,73,400."""
    s = str(int(n))
    if len(s) <= 3:
        return s
    head, tail = s[:-3], s[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    if head:
        groups.insert(0, head)
    return ",".join(groups) + "," + tail


# ──────────────────────────────────────────────────────────── conversation
def start(lang: str) -> dict:
    lang = _short_lang(lang)
    with SessionLocal() as db:
        import uuid

        from agents import case_agent

        widow = Widow(id=str(uuid.uuid4())[:12], language=f"{lang}-IN", onboarding_step=0)
        case_agent.new_credentials(widow)
        widow.pending_question = "consent"
        db.add(widow)
        db.add(VoiceProfile(widow_id=widow.id, data=json.dumps({"lang": lang})))
        db.commit()
        widow_id, secret, code = widow.id, widow.secret, widow.case_code
    reply = say("consent", lang)
    log_action(widow_id, "voice", "🎙️ Voice session started — asking for her consent first", {"lang": lang})
    _save_turn(widow_id, "agent", reply)
    return {"widow_id": widow_id, "key": secret, "case_code": code, "reply": reply, "stage": "consent",
            "profile": None, "action": None, "expect": "yes_no"}


def _save_turn(widow_id: str, role: str, text: str) -> None:
    with SessionLocal() as db:
        db.add(Conversation(widow_id=widow_id, role=role, content=text))
        db.commit()


def _profile_view(widow: Widow, vp: VoiceProfile) -> dict:
    p = widow.to_dict()
    p.update({k: v for k, v in vp.facts().items() if k != "lang"})
    return p


_SCRIPT_LANG = [(r"[\u0C00-\u0C7F]", "te"), (r"[\u0B80-\u0BFF]", "ta"), (r"[\u0C80-\u0CFF]", "kn"),
                (r"[\u0980-\u09FF]", "bn"), (r"[\u0900-\u097F]", "hi")]


def spoken_lang(text: str, current: str) -> str:
    """The language she is actually speaking, from the script of her words.
    Devanagari keeps Marathi if she chose Marathi; Latin text keeps her choice
    (Hinglish is fine)."""
    letters = [c for c in text if c.isalpha()]
    if len(letters) < 4:
        return current
    for pat, lg in _SCRIPT_LANG:
        if len(re.findall(pat, text)) > len(letters) * 0.5:
            return "mr" if (lg == "hi" and current == "mr") else lg
    return current


def handle(widow_id: str, text: str, lang: str | None) -> dict:
    """One spoken turn. Returns {reply, stage, profile, claims?, action?}."""
    if not lang:
        with SessionLocal() as db:
            w = db.get(Widow, widow_id)
            lang = (w.language if w else None) or "hi"
    lang = _short_lang(lang)
    text = (text or "").strip()
    if not text:
        return {"widow_id": widow_id, "reply": say("greeting", lang), "stage": "story", "profile": None, "action": None}
    # She switched language mid-conversation: answer in the language she speaks.
    lang = spoken_lang(text, lang)
    _save_turn(widow_id, "user", text)

    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        widow.language = f"{lang}-IN"
        results_ready = bool(vp.facts().get("results_ready"))
        awaiting_consent = widow.pending_question == "consent"
        db.commit()

    if awaiting_consent:
        from agents import case_agent

        yn = parse_yes_no(text)
        if yn is True:
            case_agent.record_consent(widow_id, lang, text)
            with SessionLocal() as db:
                widow, _ = _load(db, widow_id)
                widow.pending_question = None
                db.commit()
            return _reply(widow_id, say("greeting", lang), "story", None)
        if yn is False:
            return _reply(widow_id, say("no_consent", lang), "consent", None)
        return _reply(widow_id, say("again", lang) + " " + say("consent", lang), "consent", None)

    # Commands once she has her results.
    if results_ready:
        if _RESTART.search(text):
            return start(lang)
        if _STATUS.search(text):
            return _reply(widow_id, status_reply(widow_id, lang), "results", None)
        if _PACKET.search(text):
            return _reply(widow_id, say("open_packet", lang), "results", "open_packet")
        if _PAPERS.search(text):
            return _reply(widow_id, say("open_papers", lang), "results", "open_papers")

    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        pending = (widow.pending_question or "")
        before = {k: getattr(widow, k) for k in CORRECTABLE}
        facts = extract_facts(text)
        if pending.startswith("story:"):
            for k, v in parse_focused(pending.split(":", 1)[1], text).items():
                if facts.get(k) in (None, ""):
                    facts[k] = v
        understood = True
        if pending.startswith("fact:"):
            fact = pending.split(":", 1)[1]
            # A short answer ("40", "हाँ") answers only the question asked —
            # it must not be read as her own age or number of children. But an
            # explicit correction ("नाम सुनीता", "उम्र 35 साल") is always kept.
            if len(text.split()) <= 4:
                facts = {k: facts[k] for k in ("name", "state", "district", "age") if facts.get(k) not in (None, "")}
            if fact in ("husband_age", "annual_income", "children"):
                facts.pop("age", None)
            understood, value = parse_fact(fact, text)
            if fact == "children" and understood and value is None:
                ex = vp.facts()
                ex["kids_unknown"] = True
                vp.data = json.dumps(ex, ensure_ascii=False)
            if understood and value is not None:
                if fact == "children":
                    value = merge_children(vp.facts().get("facts", {}).get("children"), value, widow.children_count)
                facts[fact] = value
        facts["_text"] = text
        changed = _merge(widow, vp, facts)
        facts.pop("_text", None)
        # She doesn't know, or we didn't catch it twice: move on rather than ask
        # the same question forever. The engine treats it as "to check".
        skipped = list(vp.facts().get("skipped") or [])
        if pending.startswith("story:"):
            asked = pending.split(":", 1)[1]
            if getattr(widow, asked, None) in (None, "") and (_DONT_KNOW.search(text) or asked in (vp.facts().get("asked_twice") or [])):
                skipped.append(asked)
            elif getattr(widow, asked, None) in (None, ""):
                ex = vp.facts()
                ex["asked_twice"] = sorted(set(ex.get("asked_twice") or []) | {asked})
                vp.data = json.dumps(ex, ensure_ascii=False)
        if skipped:
            ex = vp.facts()
            ex["skipped"] = sorted(set(skipped))
            vp.data = json.dumps(ex, ensure_ascii=False)
        missing = _missing_field(widow, skipped)
        widow.pending_question = f"story:{missing}" if missing else None
        # She corrected something Saathi already had ("नाम राजस्थान" → "सुनीता").
        fixed = [k for k in CORRECTABLE if before.get(k) not in (None, "") and k in changed]
        if fixed:  # say back everything from this message, new and corrected
            fixed += [k for k in CORRECTABLE if k in changed and k not in fixed]
        # …or said again what Saathi already has ("नाम सुनीता"): that is not "unclear".
        restated = [k for k in CORRECTABLE if k not in changed and facts.get(k) not in (None, "")
                    and facts.get(k) == getattr(widow, k)]
        shown = profile_heard(widow, vp, lang) if (restated or any(k in changed for k in CORRECTABLE + ("education_level",))) else []
        profile = _profile_view(widow, vp)
        db.commit()

    got = [k for k in ("state", "husband_occupation", "age", "children_count", "name") + ENGINE_FACT_KEYS
           if facts.get(k) is not None]
    if got:
        log_action(widow_id, "voice", f"🎙️ Understood from her words: {', '.join(got)}",
                   {k: facts.get(k) for k in got})

    # A real piece of her story (not a one-word answer): say back what was
    # understood, so she can catch "Suna" when she said "Sunita".
    heard = heard_items(facts, lang) if not pending.startswith("fact:") else []
    heard = heard if len(heard) >= 2 else []
    def _pick(keys: list[str]) -> list[dict]:
        return [i for i in shown if i["key"] in keys or (i["key"] == "place" and {"state", "district"} & set(keys))]
    fixed_items = _pick(fixed)
    kept_items = _pick(restated) if not fixed_items else []

    def with_heard(r: dict) -> dict:
        ack = say("ack", lang)
        body = r["reply"][len(ack):].lstrip() if r["reply"].startswith(ack) else r["reply"]
        if fixed_items:
            r["reply"] = fixed_line(fixed_items, lang) + " " + body
        elif kept_items:
            r["reply"] = fixed_line(kept_items, lang, "kept") + " " + body
        elif heard:
            r["reply"] = heard_line(heard, lang) + " " + body
        if shown:
            r["heard"] = shown  # the card always shows what is saved now
            r["fixed"] = [i["key"] for i in fixed_items]
        return r

    if (fixed_items or kept_items) and pending.startswith("fact:") and not understood:
        # She was correcting, not answering: confirm the fix, then ask the
        # same question again — never "sorry, I didn't understand".
        with SessionLocal() as db:
            widow, _ = _load(db, widow_id)
            widow.pending_question = pending
            db.commit()
        return with_heard(_reply(widow_id, _question(pending.split(":", 1)[1], lang), "story", None, profile))

    if missing:
        lead = say("ack", lang) + " " if changed else ""
        return with_heard(_reply(widow_id, lead + say(f"ask_{missing}", lang), "story", None, profile))

    if pending.startswith("fact:") and not understood and not _retried(widow_id, pending):
        # Didn't catch it: ask the same question once more, simply.
        fact = pending.split(":", 1)[1]
        _mark_retry(widow_id, pending)
        with SessionLocal() as db:
            widow, _ = _load(db, widow_id)
            widow.pending_question = pending
            db.commit()
        return _reply(widow_id, say("again", lang) + " " + _question(fact, lang), "story", None, profile)

    if results_ready and not changed:
        return _reply(widow_id, say("next", lang), "results", None, profile)
    return with_heard(_engine_step(widow_id, lang))


CORRECTABLE = ("name", "state", "district", "age", "children_count", "husband_occupation")


def profile_heard(widow: Widow, vp: VoiceProfile, lang: str) -> list[dict]:
    """Everything Saathi has saved about her now, as checkable chips."""
    return heard_items({
        "name": widow.name, "state": widow.state, "district": widow.district, "age": widow.age,
        "children_count": widow.children_count, "husband_occupation": widow.husband_occupation,
        "education_level": (vp.facts().get("career") or {}).get("education_level"),
    }, lang)


def fixed_line(items: list[dict], lang: str, kind: str = "fixed") -> str:
    L = HEARD_LABEL.get(lang, HEARD_LABEL["en"])
    stop = "। " if lang in ("hi", "mr") else ". "
    return f"{L[kind]} " + ", ".join(f"{i['label']}: {i['value']}" for i in items) + stop.rstrip()


def correct(widow_id: str, field: str, value: str, lang: str | None) -> dict:
    """She tapped a chip on "What Saathi understood" and fixed it by hand."""
    lang = _short_lang(lang)
    value = (value or "").strip()
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        if not lang:
            lang = _short_lang(widow.language)
        new: dict = {}
        if field == "name" and value:
            new["name"] = value[:60].title()
        elif field == "age":
            n = parse_number(value)
            if n is None or not 18 <= n <= 100:
                raise ValueError("age must be a number from 18 to 100")
            new["age"] = n
        elif field == "children_count":
            n = parse_number(value)
            if n is None or not 0 <= n <= 15:
                raise ValueError("children must be a number from 0 to 15")
            new["children_count"] = n
        elif field == "place" and value:
            state, district = find_state(value)
            new["state"] = state or value[:40].title()
            # "Gaya, Bihar": the part before the comma is the district
            first = value.split(",")[0].strip()
            new["district"] = district or (first.title() if state and "," in value else None)
            widow.district = new["district"]
        elif field == "husband_occupation" and value:
            new["husband_occupation"] = find_occupation(value) or value[:60]
        else:
            raise ValueError("cannot correct that field")
        changed = _merge(widow, vp, new)
        pq = widow.pending_question or ""
        if pq.startswith("story:") and getattr(widow, pq[6:], None) not in (None, ""):
            # That fix answered the question she was on: move to the next one.
            missing = _missing_field(widow, vp.facts().get("skipped") or [])
            widow.pending_question = pq = (f"story:{missing}" if missing else "engine")
        ready = bool(vp.facts().get("results_ready"))
        items = profile_heard(widow, vp, lang)
        widow.language = f"{lang}-IN"
        facts = engine_facts(widow, vp)
        db.commit()
    keys = {"place"} if field == "place" else set(new)
    line = fixed_line([i for i in items if i["key"] in keys], lang)
    log_action(widow_id, "voice", f"✏️ She corrected {field} by hand", {field: value})
    if ready:
        r = _publish(widow_id, lang, eligibility.evaluate(eligibility.catalog(), facts))
    elif pq.startswith("fact:"):
        r = _reply(widow_id, _question(pq[5:], lang), "story", None)
    elif pq.startswith("story:"):
        r = _reply(widow_id, say(f"ask_{pq[6:]}", lang), "story", None)
    elif pq == "engine":
        r = _engine_step(widow_id, lang)
    else:
        r = _reply(widow_id, say("greeting", lang), "story", None)
    r["reply"] = line + " " + r["reply"]
    r["heard"], r["fixed"], r["changed"] = items, sorted(keys), changed
    return r


HEARD_LABEL = {
    "hi": {"name": "नाम", "place": "जगह", "age": "उम्र", "children_count": "बच्चे", "husband_occupation": "पति का काम",
           "education_level": "आपकी पढ़ाई", "lead": "मैंने यह सुना —", "fixed": "ठीक है, मैंने बदल दिया —", "kept": "जी, सही है —", "fix": "कुछ गलत हो तो बोलकर ठीक कर दीजिए, जैसे 'मेरा नाम सुनीता है'।",
           "years": "{n} साल"},
    "te": {"name": "పేరు", "place": "ఊరు", "age": "వయస్సు", "children_count": "పిల్లలు", "husband_occupation": "భర్త పని",
           "education_level": "మీ చదువు", "lead": "నేను విన్నది —", "fixed": "సరే, మార్చాను —", "kept": "సరే, అదే ఉంది —", "fix": "ఏదైనా తప్పుంటే చెప్పి సరిచేయండి, ఉదా. 'నా పేరు లక్ష్మి'.",
           "years": "{n} ఏళ్ళు"},
    "en": {"name": "Name", "place": "Place", "age": "Age", "children_count": "Children", "husband_occupation": "Husband's work",
           "education_level": "Your studies", "lead": "Here is what I heard —", "fixed": "Done, I have corrected it —", "kept": "Yes, I have that —", "fix": "If anything is wrong, just say it again, like 'My name is Sunita'.",
           "years": "{n} years"},
}
OCC_LABEL = {
    "farmer": {"hi": "किसान", "te": "రైతు", "en": "farmer"}, "laborer": {"hi": "मज़दूर", "te": "కూలీ", "en": "labourer"},
    "driver": {"hi": "ड्राइवर", "te": "డ్రైవర్", "en": "driver"},
    "government job": {"hi": "सरकारी नौकरी", "te": "ప్రభుత్వ ఉద్యోగం", "en": "government job"},
    "private job": {"hi": "प्राइवेट नौकरी", "te": "ప్రైవేట్ ఉద్యోగం", "en": "private job"},
    "shopkeeper": {"hi": "दुकानदार", "te": "దుకాణదారు", "en": "shopkeeper"},
}


def heard_items(facts: dict, lang: str) -> list[dict]:
    """The facts Saathi took from her words, as short label/value pairs she can check."""
    L = HEARD_LABEL.get(lang, HEARD_LABEL["en"])
    out = []
    if facts.get("name"):
        out.append({"key": "name", "label": L["name"], "value": facts["name"]})
    place = ", ".join(x for x in (facts.get("district"), facts.get("state")) if x)
    if place:
        out.append({"key": "place", "label": L["place"], "value": place})
    if facts.get("age"):
        out.append({"key": "age", "label": L["age"], "value": L["years"].format(n=facts["age"])})
    if facts.get("children_count") is not None:
        out.append({"key": "children_count", "label": L["children_count"], "value": str(facts["children_count"])})
    if facts.get("husband_occupation"):
        occ = OCC_LABEL.get(facts["husband_occupation"], {})
        out.append({"key": "husband_occupation", "label": L["husband_occupation"],
                    "value": occ.get(lang, occ.get("en", facts["husband_occupation"]))})
    if facts.get("education_level"):
        out.append({"key": "education_level", "label": L["education_level"],
                    "value": career.EDU_LABEL[facts["education_level"]].get(lang, career.EDU_LABEL[facts["education_level"]]["en"])})
    return out


def heard_line(items: list[dict], lang: str) -> str:
    L = HEARD_LABEL.get(lang, HEARD_LABEL["en"])
    stop = "। " if lang in ("hi", "mr") else ". "
    return f"{L['lead']} " + ", ".join(f"{i['label']}: {i['value']}" for i in items) + stop + L["fix"]


def _reply(widow_id: str, reply: str, stage: str, action: str | None, profile: dict | None = None,
           extra: dict | None = None) -> dict:
    _save_turn(widow_id, "agent", reply)
    if profile is None:
        with SessionLocal() as db:
            widow, vp = _load(db, widow_id)
            profile = _profile_view(widow, vp)
            db.commit()
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        cur = _short_lang(w.language if w else None)
    out = {"widow_id": widow_id, "reply": reply, "stage": stage, "profile": profile, "action": action,
           "expect": _expect(widow_id), "asking": _asking(widow_id), "lang": cur}
    if extra:
        out.update(extra)
    return out


def _asking(widow_id: str) -> str | None:
    """Which fact Saathi is waiting for (e.g. 'husband_age'), for big answer buttons."""
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        pq = (w.pending_question if w else None) or ""
    return pq.split(":", 1)[1] if ":" in pq else (pq or None)


def more_questions(widow_id: str, lang: str) -> dict:
    """'Answer a few more questions': ask up to 4 more of the facts that still
    decide money (e.g. a daughter under 10, income), then update the plan."""
    lang = _short_lang(lang)
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        ex = vp.facts()
        ex["extra_questions"] = int(ex.get("extra_questions") or 0) + 4
        vp.data = json.dumps(ex, ensure_ascii=False)
        widow.language = f"{lang}-IN"
        db.commit()
    r = _engine_step(widow_id, lang)
    if r.get("stage") == "results" and r.get("claims") is not None:
        r["no_more"] = True  # nothing left that would change the money
    return r


def relang(widow_id: str, lang: str) -> dict:
    """She switched language mid-conversation: say where we are again, in the
    new language — from the templates, no AI needed."""
    lang = _short_lang(lang)
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        widow.language = f"{lang}-IN"
        pq = widow.pending_question or ""
        ready = bool(vp.facts().get("results_ready"))
        facts = engine_facts(widow, vp)
        db.commit()
    if ready:
        return _publish(widow_id, lang, eligibility.evaluate(eligibility.catalog(), facts))
    if pq == "consent":
        return _reply(widow_id, say("consent", lang), "consent", None)
    if pq.startswith("story:"):
        return _reply(widow_id, say(f"ask_{pq[6:]}", lang), "story", None)
    if pq.startswith("fact:"):
        return _reply(widow_id, _question(pq[5:], lang), "story", None)
    return _reply(widow_id, say("greeting", lang), "story", None)


def _expect(widow_id: str) -> str:
    """What kind of answer Saathi is waiting for, so the screen can offer
    big yes / no buttons instead of making her speak every time."""
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        pq = (w.pending_question if w else None) or ""
    if pq == "consent":
        return "yes_no"
    if pq.startswith("fact:"):
        return ENGINE_FACTS.get(pq[5:], {}).get("type", "free")
    if pq.startswith("story:"):
        return "number" if pq[6:] in ("age", "children_count") else "free"
    return "free"


def _retried(widow_id: str, pending: str) -> bool:
    with SessionLocal() as db:
        _, vp = _load(db, widow_id)
        return pending in (vp.facts().get("retried") or [])


def _mark_retry(widow_id: str, pending: str) -> None:
    with SessionLocal() as db:
        _, vp = _load(db, widow_id)
        d = vp.facts()
        d["retried"] = sorted(set(d.get("retried") or []) | {pending})
        vp.data = json.dumps(d, ensure_ascii=False)
        db.commit()


def _question(fact: str, lang: str) -> str:
    q = ENGINE_FACTS[fact]["q"]
    if lang in q:
        return q[lang]
    return say_text(q["en"], lang)


def say_text(text: str, lang: str) -> str:
    """Translate an English line for Tamil / Kannada / Marathi when AI is on."""
    if lang in LLM_LANGS and not gemini_service.mock:
        out, ok = translate_many([text], lang)
        return out[0]
    return text


def engine_facts(widow: Widow, vp: VoiceProfile) -> dict:
    ef = dict(vp.facts().get("facts", {}))
    ef.update({
        "state": widow.state, "age": widow.age, "children_count": widow.children_count,
        "husband_occupation": widow.husband_occupation,
    })
    if ef.get("annual_income") is None and widow.monthly_income is not None:
        ef["annual_income"] = widow.monthly_income * 12
    if widow.children_count == 0:
        ef["children"] = []
    return ef


def _engine_step(widow_id: str, lang: str) -> dict:
    """Evaluate the catalogue; ask the most valuable unknown fact, or publish."""
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        widow.onboarding_step = 5
        extra = vp.facts()
        asked = extra.get("asked", [])
        facts = engine_facts(widow, vp)
        results = eligibility.evaluate(eligibility.catalog(), facts)
        # She said she has children: always learn each child's sex and age —
        # daughters' and age-bound schemes depend on it. Not counted in the limit.
        kid_asks = int(extra.get("kid_asks") or 0)
        if widow.children_count and not children_complete(widow.children_count, facts.get("children")) \
                and kid_asks < 2 and not (kid_asks and _DONT_KNOW_KIDS(extra)):
            extra["kid_asks"] = kid_asks + 1
            if kid_asks + 1 >= 2 and "children" not in asked:
                asked.append("children")
                extra["asked"] = asked
            vp.data = json.dumps(extra, ensure_ascii=False)
            widow.pending_question = "fact:children"
            profile = _profile_view(widow, vp)
            db.commit()
            log_action(widow_id, "discovery",
                       f"👧 She has {widow.children_count} children — asking each child's sex and age (daughter and age-based schemes)")
            first = not facts.get("children")
            lead = (say("ack", lang) + " ") if first and not asked else ""
            return _reply(widow_id, lead + kids_question(lang, widow.children_count, first), "story", None, profile)
        limit = MAX_QUESTIONS + int(extra.get("extra_questions") or 0)
        q = eligibility.next_question(results, asked) if len([a for a in asked if a != "children"]) < limit else None
        if q:
            asked.append(q)
            extra["asked"] = asked
            vp.data = json.dumps(extra, ensure_ascii=False)
            widow.pending_question = f"fact:{q}"
            profile = _profile_view(widow, vp)
            db.commit()
            n_possible = sum(1 for r in results if r.status != "excluded")
            log_action(widow_id, "discovery",
                       f"🔎 {n_possible} schemes may fit from {len(eligibility.catalog())} in the catalogue — "
                       f"asking about '{q}' because it decides the most money")
            lead = (say("ack", lang) + " ") if len(asked) == 1 else ""
            return _reply(widow_id, lead + _question(q, lang), "story", None, profile)
        db.commit()
    return _publish(widow_id, lang, results)


def _publish(widow_id: str, lang: str, results: list) -> dict:
    summ = eligibility.summary(results)
    conf, poss = summ["confirmed"], summ["possible"]
    names = _scheme_names([r.scheme for r in conf + poss], lang)
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        db.query(Claim).filter(Claim.widow_id == widow_id, Claim.status.in_(["discovered", "possible"])).delete(
            synchronize_session=False)
        for r in conf + poss:
            d = r.to_dict(lang)
            db.add(Claim(
                widow_id=widow_id, scheme_id=r.scheme["id"], scheme_name=r.scheme["name"],
                status="discovered" if r.status == "confirmed" else "possible",
                estimated_annual_value=r.value,
                reasoning="; ".join(d["to_check"]) if d["to_check"] else None,
                notes=json.dumps({"tier": r.status, "children": r.children, "period": r.scheme.get("period"),
                                  "source_url": r.scheme.get("source_url")}, ensure_ascii=False),
            ))
        extra = vp.facts()
        extra["results_ready"] = True
        vp.data = json.dumps(extra, ensure_ascii=False)
        widow.pending_question = None
        profile = _profile_view(widow, vp)
        name = widow.name or FALLBACK_NAME.get(lang, FALLBACK_NAME["en"])
        db.commit()
    log_action(widow_id, "discovery",
               f"✅ {len(conf)} confirmed (₹{_inr(summ['confirmed_yearly'])}/year + ₹{_inr(summ['confirmed_one_time'])} one-time), "
               f"{len(poss)} possible after checks — from {len(eligibility.catalog())} schemes")

    parts = []
    if conf:
        top = ", ".join(names.get(r.scheme["id"], r.scheme["name"]) for r in conf[:3])
        money = []
        if summ["confirmed_yearly"]:
            money.append(say("per_year", lang, amount=_inr(summ["confirmed_yearly"])))
        if summ["confirmed_one_time"]:
            money.append(say("one_time", lang, amount=_inr(summ["confirmed_one_time"])))
        parts.append(say("result2", lang, name=name, n=len(conf), money=say("and", lang).join(money) or "", top=top))
    else:
        parts.append(say("no_confirmed", lang, name=name))
    if poss:
        parts.append(say("possible", lang, m=len(poss)))
    if any(r.scheme.get("beneficiary") == "child" for r in conf + poss):
        parts.append(say("kids", lang))
    with SessionLocal() as db:
        _, vp = _load(db, widow_id)
        ex = vp.facts()
        db.commit()
    if ex.get("docs_missing") or ex.get("in_laws_holding_docs"):
        parts.append(say("papers_plan", lang))
    car = career_for(widow_id, lang)
    log_action(widow_id, "career", f"Second Innings: {len(car['govt'])} government, {len(car['private'])} private "
                                   f"paths and {len(car['support'])} skill/loan schemes from her education and work")
    if car["count"]:
        parts.append(say("career", lang, n=car["count"]))
    parts.append(say("next", lang))
    claims = [dict(r.to_dict(lang), display_name=names.get(r.scheme["id"], r.scheme["name"])) for r in conf + poss]
    return _reply(widow_id, " ".join(parts), "results", None, profile, {
        "claims": claims, "total": summ["confirmed_yearly"] + summ["confirmed_one_time"],
        "confirmed_yearly": summ["confirmed_yearly"], "confirmed_one_time": summ["confirmed_one_time"],
        "possible_value": summ["possible_value"], "career": car,
    })


def career_for(widow_id: str, lang: str) -> dict:
    """Second Innings: job and livelihood paths for her, from what she told us."""
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        ex = vp.facts()
        prof = dict(ex.get("career") or {}, age=widow.age, state=widow.state)
        db.commit()
    out = career.match(prof, lang)
    if lang != "en":  # job details in her language (one cached AI call)
        slots = []
        for item in out["fast"] + out["govt"] + out["private"] + out["support"]:
            for f in ("what", "how", "bridge", "warn", "pay"):
                if item.get(f):
                    slots.append((item, f, None))
            for i, n in enumerate(item.get("notes") or []):
                slots.append((item, "notes", i))
        slots.append((out, "note", None))
        texts = [(o[f][i] if i is not None else o[f]) for o, f, i in slots]
        try:
            done, ok = translate_many(texts, lang)
        except Exception:
            done, ok = texts, False
        if ok:
            for (o, f, i), tx in zip(slots, done):
                if i is None:
                    o[f] = tx
                else:
                    o[f][i] = tx
    return out


def set_career(widow_id: str, fields: dict, lang: str) -> dict:
    """She tapped her education / work / preference cards (or said them)."""
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        ex = vp.facts()
        cr = ex.get("career") or {}
        if fields.get("text"):  # she said it instead of tapping: read it from her words
            for k, v in career.read_background(fields["text"]).items():
                if fields.get(k) in (None, "", []):
                    fields[k] = v
        for k in CAREER_KEYS:
            v = fields.get(k)
            if v in (None, "", []):
                continue
            vals = v if isinstance(v, list) else [v]
            if k in CAREER_CHOICES and any(x not in CAREER_CHOICES[k] for x in vals):
                raise ValueError(f"unknown {k}: {v}")
            cr[k] = vals if k == "work_preference" else v
        if widow.husband_occupation == "government job":
            cr["husband_govt"] = True
        ex["career"] = cr
        vp.data = json.dumps(ex, ensure_ascii=False)
        db.commit()
    out = career_for(widow_id, lang)
    log_action(widow_id, "career", f"💼 Second Innings: {len(out['govt'])} govt, {len(out['private'])} private paths, "
                                   f"{len(out['support'])} skill/loan schemes", out["profile"])
    return out


def resume_for(widow_id: str, lang: str, text: str = "") -> dict:
    """Speak-to-Resume: what she said about her work, as a one-page resume."""
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        ex = vp.facts()
        if text.strip():
            bg = career.read_background(text)
            cr = ex.get("career") or {}
            cr.update({k: v for k, v in bg.items() if v not in (None, "")})
            ex["career"] = cr
            ex["story_text"] = ((ex.get("story_text") or "") + " " + text.strip())[-2000:]
            vp.data = json.dumps(ex, ensure_ascii=False)
        prof = dict(ex.get("career") or {}, name=widow.name, state=widow.state, district=widow.district,
                    age=widow.age, spoken_lang=(widow.language or "hi")[:2])
        story = ex.get("story_text") or ""
        db.commit()
    res = career.build_resume(prof, story, lang)
    if lang == "en" and res["name"] and not re.search(r"[A-Za-z]", res["name"]):
        try:  # an English resume needs her name in English letters
            res["name"] = translate_many([res["name"]], "en")[0][0] or res["name"]
        except Exception:
            pass
    log_action(widow_id, "career", "📝 Built her one-page resume from her own words")
    return res


def _scheme_names(schemes: list[dict], lang: str) -> dict[str, str]:
    """Scheme names in her language: hand-written where we have them, else AI."""
    out = {}
    todo = []
    for s in schemes:
        local = (s.get("names") or {}).get(lang)
        if local:
            out[s["id"]] = local
        elif lang != "en":
            todo.append(s)
        else:
            out[s["id"]] = s["name"]
    if todo:
        translated, _ = translate_many([s["name"] for s in todo], lang)
        for s, t in zip(todo, translated):
            out[s["id"]] = t
    return out


def status_reply(widow_id: str, lang: str) -> str:
    with SessionLocal() as db:
        claims = db.query(Claim).filter_by(widow_id=widow_id).all()
    received = sum(1 for c in claims if c.status == "received")
    filed = sum(1 for c in claims if c.status in ("filed", "tracking", "pending_office", "approved"))
    waiting = len(claims) - received - filed
    out = say("status", lang, n=len(claims), received=received, filed=filed, waiting=waiting)
    # Then each filed application: its status in her words and when to expect it.
    from agents import case_agent
    cat = eligibility.by_id()
    names = _scheme_names([cat.get(c.scheme_id) or {"id": c.scheme_id, "name": c.scheme_name} for c in claims], lang)
    for row in case_agent.track(widow_id, lang)["claims"]:
        if row["ack_number"] and row["status"] != "received":
            line = f"{names.get(row['scheme_id'], row['name'])}: {row['status_label']}"
            if row["overdue"]:
                line += " — " + say("overdue", lang)
            elif row["expected_by"]:
                line += " — " + say("expected", lang, date=row["expected_by"])
            out += " " + line + "."
    return out


# ───────────────────────────────────────────────────────── papers & names
_TITLES = re.compile(r"\b(smt|shrimati|srimati|mrs|ms|km|kumari|late|lt|sri|shri)\.?\b", re.I)


def _norm_name(name: str) -> list[str]:
    n = _TITLES.sub(" ", (name or "").lower())
    return [t for t in re.findall(r"[a-zऀ-෿]+", n) if len(t) > 1]


def _doc_holder_name(doc_type: str, data: dict) -> str | None:
    key = {"aadhaar": "name", "bank_passbook": "account_holder_name", "ration_card": "card_holder_name"}.get(doc_type)
    return (data.get(key) or None) if key else None


def _documents(widow_id: str) -> list[tuple[str, dict]]:
    out = []
    with SessionLocal() as db:
        rows = db.query(Document).filter_by(widow_id=widow_id).order_by(Document.id).all()
        for r in rows:
            raw = r.extracted_data or "{}"
            try:
                raw = crypto.decrypt(raw) if crypto.is_encrypted(raw) else raw
                out.append((r.doc_type, json.loads(raw)))
            except Exception:
                continue
    return out


def check_names(widow_id: str, lang: str) -> dict:
    """Compare her name across every document on file (and what she told us).
    A different spelling or a missing surname ('Sunita' vs 'Sunita Devi') is
    the most common reason claims bounce — catch it before the office does."""
    lang = _short_lang(lang)
    docs = _documents(widow_id)
    names = [{"doc_type": t, "name": n} for t, d in docs if (n := _doc_holder_name(t, d))]
    with SessionLocal() as db:
        widow = db.get(Widow, widow_id)
        spoken = widow.name if widow else None
    if not names:
        return {"names": [], "issues": [], "reply": say("no_papers_yet", lang), "declaration": None}

    issues = []
    base = names[0]
    for other in names[1:]:
        a, b = _norm_name(base["name"]), _norm_name(other["name"])
        if a == b:
            continue
        same_person = bool(a and b and a[0] == b[0])
        issues.append({
            "doc_a": base["doc_type"], "name_a": base["name"],
            "doc_b": other["doc_type"], "name_b": other["name"],
            "kind": "spelling_or_surname" if same_person else "different_name",
        })

    if not issues:
        reply = say("names_ok", lang)
        declaration = None
        declaration_en = None
    else:
        i = issues[0]
        reply = say("mismatch", lang,
                    doc_a=DOC_LABEL[i["doc_a"]].get(lang, DOC_LABEL[i["doc_a"]]["en"]), a=i["name_a"],
                    doc_b=DOC_LABEL[i["doc_b"]].get(lang, DOC_LABEL[i["doc_b"]]["en"]), b=i["name_b"])
        declaration_en = self_declaration(widow_id, issues, "en")
        declaration = self_declaration(widow_id, issues, lang) if lang in DECL else (
            translate_many([declaration_en], lang)[0][0] if lang != "en" else declaration_en)
        log_action(widow_id, "document",
                   f"⚠ Name mismatch: '{i['name_a']}' ({i['doc_a']}) vs '{i['name_b']}' ({i['doc_b']}) — "
                   "drafted a one-and-the-same self-declaration")
    with SessionLocal() as db:
        _, vp = _load(db, widow_id)
        extra = vp.facts()
        extra["name_issues"] = issues
        vp.data = json.dumps(extra, ensure_ascii=False)
        db.commit()
    return {"names": names, "spoken_name": spoken, "issues": issues, "reply": reply, "declaration": declaration,
            "declaration_en": declaration_en if issues else None}


DECL = {
    "hi": ("स्व-घोषणा (एक ही व्यक्ति)\n\n"
           "मैं, {full}, स्वर्गीय {husband} की पत्नी, निवासी {place}, घोषणा करती हूँ कि\n{variants}\n"
           "ये दोनों नाम एक ही व्यक्ति के हैं, यानी मेरे ही हैं।\n\n"
           "मैं यह घोषणा इसलिए कर रही हूँ ताकि विधवा पेंशन, बीमा और पारिवारिक लाभों के मेरे आवेदन\n"
           "नाम लिखने में इस अंतर के कारण रुकें नहीं।\n\n"
           "स्थान: ____________        तिथि: ____________\n\n"
           "हस्ताक्षर / अंगूठे का निशान: ____________________\n\n"
           "(कुछ दफ़्तर इसे स्टाम्प पेपर पर, नोटरी या राजपत्रित अधिकारी से प्रमाणित करवाते हैं।)",
           "   • \"{a}\" जैसा मेरे {doc_a} पर लिखा है, और\n   • \"{b}\" जैसा मेरे {doc_b} पर लिखा है"),
    "te": ("స్వీయ ప్రకటన (ఒకే వ్యక్తి)\n\n"
           "నేను, {full}, దివంగత {husband} గారి భార్య, నివాసం {place}, ప్రకటిస్తున్నాను:\n{variants}\n"
           "ఈ రెండు పేర్లూ ఒకే వ్యక్తివి, అంటే నావే.\n\n"
           "వితంతు పింఛను, బీమా, కుటుంబ ప్రయోజనాల కోసం నా దరఖాస్తులు ఈ పేరు తేడా వల్ల\n"
           "ఆగిపోకుండా ఉండేందుకు ఈ ప్రకటన చేస్తున్నాను.\n\n"
           "స్థలం: ____________        తేదీ: ____________\n\n"
           "సంతకం / వేలిముద్ర: ____________________\n\n"
           "(కొన్ని కార్యాలయాలు దీన్ని స్టాంప్ పేపర్‌పై, నోటరీ లేదా గెజిటెడ్ అధికారి ధృవీకరణతో అడుగుతాయి.)",
           "   • నా {doc_a} పై \"{a}\" అని, మరియు\n   • నా {doc_b} పై \"{b}\" అని రాసి ఉంది"),
}


def self_declaration(widow_id: str, issues: list[dict], lang: str = "en") -> str:
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        facts = vp.facts()
        db.commit()
    full = max([i["name_a"] for i in issues] + [i["name_b"] for i in issues], key=len)
    husband = facts.get("husband_name") or _husband_from_certificate(widow_id) or "______________"
    place = ", ".join(x for x in (widow.district, widow.state) if x) or "______________"
    if lang in DECL:
        body, line = DECL[lang]
        variants = "\n".join(line.format(a=i["name_a"], b=i["name_b"],
                                          doc_a=DOC_LABEL[i["doc_a"]].get(lang, DOC_LABEL[i["doc_a"]]["en"]),
                                          doc_b=DOC_LABEL[i["doc_b"]].get(lang, DOC_LABEL[i["doc_b"]]["en"]))
                              for i in issues)
        return body.format(full=full, husband=husband, place=place, variants=variants)
    variants = "\n".join(
        f"   • \"{i['name_a']}\" as written on my {DOC_LABEL[i['doc_a']]['en']}, and\n"
        f"   • \"{i['name_b']}\" as written on my {DOC_LABEL[i['doc_b']]['en']}"
        for i in issues
    )
    return (
        "SELF-DECLARATION (ONE AND THE SAME PERSON)\n\n"
        f"I, {full}, wife of late {husband}, resident of {place}, do hereby declare that the names\n"
        f"{variants}\n"
        "belong to one and the same person, that is, me.\n\n"
        "I make this declaration so that my applications for widow pension, insurance and family\n"
        "benefits are not held up because of this difference in spelling.\n\n"
        "Place: ____________        Date: ____________\n\n"
        "Signature / Thumb impression: ____________________\n\n"
        "(Some offices ask for this on stamp paper, attested by a notary or Gazetted Officer.)"
    )


def _husband_from_certificate(widow_id: str) -> str | None:
    for t, d in _documents(widow_id):
        if t == "death_certificate" and d.get("deceased_name"):
            return d["deceased_name"]
    return None


SAMPLE_DOCS = {
    # Demo papers for a Bihar widow, used when no camera/OCR/AI key is
    # available. Clearly labelled as samples in the UI. The passbook spelling
    # deliberately differs from Aadhaar — the most common real-world rejection.
    "death_certificate": {
        "deceased_name": "Ramesh Kumar", "date_of_death": "2026-09-14", "place_of_death": "Gaya, Bihar",
        "cause_of_death": None, "certificate_number": "DC-BR-2026-118842",
        "issuing_authority": "Registrar of Births & Deaths, Gaya", "sample": True,
    },
    "aadhaar": {
        "name": "Sunita Devi", "dob": "1988-03-15", "gender": "Female",
        "address": "Village Rampur, District Gaya, Bihar", "aadhaar_number": "XXXX-XXXX-4321", "sample": True,
    },
    "bank_passbook": {
        "account_holder_name": "Sunita", "bank_name": "State Bank of India", "branch": "Gaya Main",
        "ifsc": "SBIN0000XXX", "account_number": "XXXXXXX7788", "sample": True,
    },
}


def add_sample_documents(widow_id: str) -> list[str]:
    """Sample papers for THIS case (her own name, place and husband), clearly
    marked as samples. The passbook leaves out the surname on purpose — the
    most common real-world rejection — so the mismatch check can be shown."""
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        if w is None:
            raise ValueError("unknown widow")
        _, vp = _load(db, widow_id)
        husband = (vp.facts().get("husband_name") or "").strip()
        name = (w.name or "Sample Name").strip()
        place = ", ".join(x for x in (w.district, w.state) if x) or "—"
        have = {d.doc_type for d in db.query(Document).filter_by(widow_id=widow_id).all()}
        added = [t for t in SAMPLE_DOCS if t not in have]
        db.commit()
    from agents import case_agent

    full = name if " " in name else f"{name} Devi" if re.search(r"[ऀ-ॿ]|^[A-Za-z]+$", name) else name
    mine = {
        "death_certificate": {"deceased_name": husband, "place_of_death": place,
                              "issuing_authority": f"Registrar of Births & Deaths, {w.district or w.state or '—'}"},
        "aadhaar": {"name": full, "address": place},
        "bank_passbook": {"account_holder_name": name.split()[0]},
    }
    for dtype in added:
        data = dict(SAMPLE_DOCS[dtype], **mine.get(dtype, {}))
        if dtype == "death_certificate":  # unique per demo case, so the duplicate check stays quiet
            data["certificate_number"] = f"{data['certificate_number']}-{widow_id[:6]}"
        case_agent.save_document(widow_id, dtype, data, source="sample")
    if added:
        log_action(widow_id, "document", f"Loaded sample papers made for this case (demo): {', '.join(added)}")
    return added


# ───────────────────────────────────────────────────────────── claim packet
RECOVERY_STEPS = [
    {
        "doc": "Death certificate (copy)",
        "where": "Registrar of Births & Deaths at your Gram Panchayat / Municipality, or the state's CRS portal",
        "bring": "Your Aadhaar, the date and place of death, and the hospital slip or cremation receipt if you have it",
    },
    {
        "doc": "Bank passbook",
        "where": "Your bank branch",
        "bring": "Your Aadhaar. Ask for a duplicate passbook or a printed statement.",
    },
    {
        "doc": "If your in-laws will not return papers",
        "where": "181 Women Helpline, or the District Legal Services Authority (free legal aid)",
        "bring": "Nothing needed to call. They can help you get your own documents back.",
    },
]


RECOVERY_STEPS_LOCAL = {
    "hi": [
        {"doc": "मृत्यु प्रमाण पत्र (कॉपी)",
         "where": "ग्राम पंचायत / नगर पालिका का जन्म-मृत्यु रजिस्ट्रार, या राज्य का CRS पोर्टल",
         "bring": "अपना आधार, मृत्यु की तारीख और जगह, और अस्पताल की पर्ची या श्मशान की रसीद अगर हो"},
        {"doc": "बैंक पासबुक",
         "where": "अपनी बैंक शाखा",
         "bring": "अपना आधार। नई (डुप्लीकेट) पासबुक या छपा हुआ स्टेटमेंट माँगिए।"},
        {"doc": "अगर ससुराल वाले कागज़ वापस न दें",
         "where": "181 महिला हेल्पलाइन, या ज़िला विधिक सेवा प्राधिकरण (मुफ़्त कानूनी मदद)",
         "bring": "फ़ोन करने के लिए कुछ नहीं चाहिए। वे आपके कागज़ वापस दिलाने में मदद करते हैं।"},
    ],
    "te": [
        {"doc": "మరణ ధృవీకరణ పత్రం (కాపీ)",
         "where": "గ్రామ పంచాయతీ / మునిసిపాలిటీ జనన-మరణ రిజిస్ట్రార్, లేదా రాష్ట్ర CRS పోర్టల్",
         "bring": "మీ ఆధార్, మరణించిన తేదీ మరియు స్థలం, ఆసుపత్రి చీటీ లేదా దహన రసీదు ఉంటే"},
        {"doc": "బ్యాంక్ పాస్‌బుక్",
         "where": "మీ బ్యాంక్ శాఖ",
         "bring": "మీ ఆధార్. కొత్త (డూప్లికేట్) పాస్‌బుక్ లేదా ముద్రించిన స్టేట్‌మెంట్ అడగండి."},
        {"doc": "అత్తింటివారు కాగితాలు ఇవ్వకపోతే",
         "where": "181 మహిళా హెల్ప్‌లైన్, లేదా జిల్లా న్యాయ సేవల ప్రాధికార సంస్థ (ఉచిత న్యాయ సహాయం)",
         "bring": "ఫోన్ చేయడానికి ఏమీ అవసరం లేదు. మీ కాగితాలు తిరిగి పొందడంలో సహాయం చేస్తారు."},
    ],
}

LANG_NAME = {"hi": "Hindi", "te": "Telugu", "ta": "Tamil", "kn": "Kannada", "mr": "Marathi", "bn": "Bengali"}
# Saved translations of catalogue text (scripts/warm_translations.py), so the
# scheme guides speak her language even when the AI is busy or rate-limited.
_TRANSLATIONS_FILE = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "translations.json")
try:
    _TRANSLATION_CACHE: dict[tuple[str, str], str] = {
        (lg, src): dst for lg, table in json.load(open(_TRANSLATIONS_FILE, encoding="utf-8")).items()
        for src, dst in table.items()}
except (OSError, ValueError):
    _TRANSLATION_CACHE = {}


def save_translations() -> None:
    table: dict[str, dict[str, str]] = {}
    for (lg, src), dst in sorted(_TRANSLATION_CACHE.items()):
        table.setdefault(lg, {})[src] = dst
    json.dump(table, open(_TRANSLATIONS_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=0)


def translate_many(texts: list[str], lang: str) -> tuple[list[str], bool]:
    """Translate short packet strings into her language in ONE AI call.
    Returns (texts, translated?). Without an AI key the English stays — the
    page labels are still in her language."""
    if lang not in LANG_NAME or gemini_service.mock:
        return texts, False
    todo = sorted({t for t in texts if t and (lang, t) not in _TRANSLATION_CACHE})
    for i in range(0, len(todo), 25):
        chunk = todo[i:i + 25]
        # Numbered keys, so each translation maps back to its source even if
        # the model adds, drops or merges items.
        src = {str(n): t for n, t in enumerate(chunk)}
        prompt = (
            f"Translate each value in this JSON object into simple {LANG_NAME[lang]} that a rural "
            "woman understands. Keep ₹ amounts, numbers, scheme abbreviations (PMJJBY, NSAP, CSC, "
            "BOCW, EPFO, RTPS), website addresses and people's names unchanged. Return ONLY a JSON "
            "object with the same keys.\n" + json.dumps(src, ensure_ascii=False)
        )
        out = {}
        for attempt in range(2):  # the free AI tier rate-limits; wait and try once more
            try:
                raw = gemini_service.chat(prompt)
                m = re.search(r"\{.*\}", raw, re.S)
                out = json.loads(m.group(0)) if m else {}
                if out:
                    break
            except Exception as e:
                print(f"[voice] packet translation failed: {str(e)[:120]}")
            time.sleep(2)
        for key, text in src.items():
            val = out.get(key) if isinstance(out, dict) else None
            if isinstance(val, str) and val.strip():
                _TRANSLATION_CACHE[(lang, text)] = val.strip()
    done = [_TRANSLATION_CACHE.get((lang, t), t) for t in texts]
    return done, any((lang, t) in _TRANSLATION_CACHE for t in texts if t)


OFFICE_BY_WHERE = {
    "bank": "the bank branch where your husband had his account",
    "epfo": "the EPFO regional office (or your husband's former employer)",
    "employer": "your husband's former department office (Head of Office)",
    "labour": "the district labour office / construction workers' welfare board",
    "agriculture": "the block / mandal agriculture office",
    "school": "the child's school or the scholarship portal",
    "child_welfare": "the District Child Protection Unit / Women & Child Development office",
}

DEFAULT_DOCS = {
    "pension": ["Husband's death certificate", "Aadhaar", "Bank passbook", "Age proof", "Ration card / income certificate"],
    "insurance": ["Husband's death certificate", "Claim form (from the bank)", "Nominee's Aadhaar", "Nominee's bank passbook"],
    "family_benefit": ["Husband's death certificate", "Aadhaar", "Bank passbook", "BPL / income proof"],
    "worker_death_benefit": ["Husband's death certificate", "Husband's labour (BOCW) card", "Aadhaar", "Bank passbook"],
    "children": ["Child's birth certificate / Aadhaar", "School / anganwadi enrolment proof", "Husband's death certificate", "Bank passbook"],
}


def office_text(scheme: dict, state: str | None) -> str:
    where = scheme.get("where") or "csc"
    if where in OFFICE_BY_WHERE:
        return OFFICE_BY_WHERE[where]
    from services.documents import DEFAULT_OFFICE, STATE_OFFICE

    return STATE_OFFICE.get(state or "", DEFAULT_OFFICE)


# ───────────────────────────────────────────── one scheme, step by step
GUIDE_LABEL = {
    "hi": {"check": "पहले यह पक्का करें", "docs": "ये कागज़ तैयार रखें", "where": "कहाँ जाएँ", "do": "वहाँ क्या करें",
           "after": "उसके बाद", "have": "आपके पास है", "need": "लाना है", "sure": "यह आपका पक्का हक़ है",
           "maybe": "यह आपको मिल सकता है, पर पहले एक जाँच होगी", "code": "काउंटर पर अपना केस कोड {code} दिखाइए — फ़ॉर्म पहले से भरे हुए हैं।",
           "receipt": "रसीद नंबर ज़रूर लीजिए और संभाल कर रखिए।", "days": "आम तौर पर लगभग {d} दिन में फ़ैसला आता है। "
           "उसके बाद साथी आपसे पूछेगी कि पैसा आया या नहीं; देर हुई तो शिकायत पत्र बना देगी।",
           "pfms": "बैंक में पैसा आया या नहीं, pfms.nic.in पर 'Know Your Payments' में भी देख सकती हैं।",
           "per_year": "हर साल", "one_time": "एक बार", "intro": "{name} के बारे में आराम से समझिए।", "step": "कदम {n}"},
    "te": {"check": "ముందు ఇది నిర్ధారించుకోండి", "docs": "ఈ కాగితాలు సిద్ధం చేసుకోండి", "where": "ఎక్కడికి వెళ్ళాలి",
           "do": "అక్కడ ఏమి చేయాలి", "after": "ఆ తర్వాత", "have": "మీ దగ్గర ఉంది", "need": "తీసుకురావాలి",
           "sure": "ఇది మీకు ఖచ్చితంగా వస్తుంది", "maybe": "ఇది రావచ్చు, కానీ ముందు ఒక తనిఖీ ఉంటుంది",
           "code": "కౌంటర్‌లో మీ కేస్ కోడ్ {code} చూపించండి — ఫారాలు ముందే నింపి ఉన్నాయి.",
           "receipt": "రసీదు నంబర్ తప్పకుండా తీసుకుని జాగ్రత్తగా ఉంచుకోండి.",
           "days": "సాధారణంగా సుమారు {d} రోజుల్లో నిర్ణయం వస్తుంది. ఆ తర్వాత డబ్బు వచ్చిందా అని సాథీ అడుగుతుంది; ఆలస్యమైతే ఫిర్యాదు లేఖ తయారు చేస్తుంది.",
           "pfms": "బ్యాంకులో డబ్బు వచ్చిందో pfms.nic.in లో 'Know Your Payments' లో కూడా చూడవచ్చు.",
           "per_year": "ప్రతి సంవత్సరం", "one_time": "ఒకసారి", "intro": "{name} గురించి నెమ్మదిగా తెలుసుకోండి.", "step": "అడుగు {n}"},
    "en": {"check": "First, confirm this", "docs": "Keep these papers ready", "where": "Where to go", "do": "What to do there",
           "after": "After that", "have": "You have it", "need": "Bring this", "sure": "This is surely yours",
           "maybe": "You may get this, but there is a check first",
           "code": "Show your case code {code} at the counter — the forms are already filled.",
           "receipt": "Always take the receipt number and keep it safe.",
           "days": "A decision usually comes in about {d} days. Then Saathi will ask whether the money came, and write a complaint letter if it is late.",
           "pfms": "You can also check bank payments on pfms.nic.in under 'Know Your Payments'.",
           "per_year": "every year", "one_time": "one time", "intro": "Let me explain {name} slowly.", "step": "Step {n}"},
}
_DOC_MATCH = [("death_certificate", r"death"), ("aadhaar", r"aadhaar|aadhar"), ("bank_passbook", r"passbook|bank account|bank details"),
              ("ration_card", r"\bration")]


def scheme_guide(widow_id: str, scheme_id: str, lang: str | None = None) -> dict:
    """Everything she needs for ONE scheme, as steps, plus a slow spoken explanation."""
    from agents.case_agent import EXPECTED_DAYS

    scheme = eligibility.by_id().get(scheme_id)
    if not scheme:
        raise ValueError("unknown scheme")
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        claim = db.query(Claim).filter_by(widow_id=widow_id, scheme_id=scheme_id).first()
        have = {d.doc_type for d in db.query(Document).filter_by(widow_id=widow_id).all()}
        have |= set(vp.facts().get("docs_have") or [])
        lang = _short_lang(lang or widow.language)
        state, code, name_she = widow.state, widow.case_code, widow.name
        status = "possible" if (claim and claim.status == "possible") else "confirmed"
        value = claim.estimated_annual_value if claim else annual_value_of(scheme)
        to_check = [t for t in (claim.reasoning or "").split("; ") if t] if claim and claim.reasoning else []
        db.commit()
    L = GUIDE_LABEL.get(lang, GUIDE_LABEL["en"])
    docs = scheme.get("documents") or DEFAULT_DOCS.get(scheme.get("category"), DEFAULT_DOCS["pension"])
    office = office_text(scheme, state)
    how = scheme.get("how_to_apply") or ""
    benefit = scheme.get("benefit") or ""
    # Her language: one cached AI call for the catalogue's English text.
    src = [benefit, office, how] + list(docs)
    tr, _ = translate_many(src, lang) if lang != "en" else (src, False)
    benefit_l, office_l, how_l, docs_l = tr[0], tr[1], tr[2], tr[3:]
    name = _scheme_names([scheme], lang).get(scheme_id, scheme["name"])

    doc_rows = []
    for en, local in zip(docs, docs_l):
        dtype = next((t for t, pat in _DOC_MATCH if re.search(pat, en, re.I)), None)
        child_doc = bool(re.search(r"child|school|birth", en, re.I))
        doc_rows.append({"doc": local, "doc_en": en, "have": bool(dtype and dtype in have and not child_doc)})

    steps = []
    if status == "possible" and to_check:
        steps.append({"kind": "check", "title": L["check"], "items": to_check})
    steps.append({"kind": "docs", "title": L["docs"], "docs": doc_rows})
    link = scheme.get("source_url")
    steps.append({"kind": "where", "title": L["where"], "items": [office_l], "link": link})
    do_items = [how_l] + ([L["code"].format(code=code)] if code else []) + [L["receipt"]]
    steps.append({"kind": "do", "title": L["do"], "items": [x for x in do_items if x]})
    days = EXPECTED_DAYS.get(scheme.get("category", "other"), 45)
    steps.append({"kind": "after", "title": L["after"], "items": [L["days"].format(d=days), L["pfms"]]})

    when = L["one_time"] if scheme.get("period") == "one_time" else L["per_year"]
    money = f"₹{_inr(value)} {when}" if value else ""
    parts = [L["intro"].format(name=name), (L["sure"] if status == "confirmed" else L["maybe"]) + ".",
             f"{money}. {benefit_l}" if money else benefit_l]
    for n, st in enumerate(steps, 1):
        body = st.get("items") or []
        if st["kind"] == "docs":
            body = [", ".join(d["doc"] for d in doc_rows)]
        parts.append(f"{L['step'].format(n=n)}: {st['title']}. " + " ".join(body))
    def spoken(t: str) -> str:
        t = t.strip()
        if code:
            t = t.replace(code, " ".join(code))
        return re.sub(r"\.(\s|$)", r"।\1", t) if lang in ("hi", "mr") else t

    # intro + money first (plays fast), then one part per step
    speech_parts = [spoken(" ".join(p for p in parts[:3] if p))] + [spoken(p) for p in parts[3:] if p]
    speech = " ".join(speech_parts)
    return {"scheme_id": scheme_id, "name": name, "status": status, "value": value, "period": scheme.get("period"),
            "benefit": benefit_l, "online": scheme.get("where") in ("csc", "epfo"), "steps": steps,
            "source_url": link, "speech": speech, "speech_parts": speech_parts}


def annual_value_of(scheme: dict) -> int:
    return eligibility.annual_value(scheme.get("amount"), scheme.get("period"))


def build_packet(widow_id: str, lang: str | None = None) -> dict:
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        facts = vp.facts()
        claims = db.query(Claim).filter_by(widow_id=widow_id).order_by(Claim.estimated_annual_value.desc()).all()
        docs_on_file = {d.doc_type for d in db.query(Document).filter_by(widow_id=widow_id).all()}
        profile = _profile_view(widow, vp)
        db.commit()

    cat = eligibility.by_id()
    items, offices = [], {}
    for c in claims:
        scheme = cat.get(c.scheme_id)
        if not scheme:
            continue
        meta = json.loads(c.notes) if (c.notes or "").startswith("{") else {}
        office = office_text(scheme, widow.state)
        if c.status != "possible":
            offices.setdefault(office, []).append(scheme["name"])
        docs = scheme.get("documents") or DEFAULT_DOCS.get(scheme.get("category"), DEFAULT_DOCS["pension"])
        items.append({
            "scheme_id": scheme["id"],
            "name": scheme["name"],
            "authority": None,
            "benefit": scheme.get("benefit"),
            "amount": c.estimated_annual_value,
            "period": scheme.get("period"),
            "tier": meta.get("tier", "confirmed"),
            "children": meta.get("children", 0),
            "to_check": c.reasoning,
            "status": c.status,
            "tracking_id": c.ack_number,
            "where_to_apply": scheme.get("how_to_apply"),
            "office": office,
            "documents": [{"doc": d, "hint": None} for d in docs],
            "readiness": "action_needed" if c.status == "possible" else "ready",
            "missing_uploads": [],
            "watch_out": [],
            "source_url": scheme.get("source_url"),
            "checked": scheme.get("checked"),
        })

    issues = facts.get("name_issues") or []
    lang = _short_lang(lang or widow.language)
    packet = {
        "widow_id": widow_id,
        "lang": lang,
        "profile": profile,
        "generated_at": utcnow(),
        "total": sum(i["amount"] for i in items if i["tier"] == "confirmed"),
        "possible_total": sum(i["amount"] for i in items if i["tier"] != "confirmed"),
        "case_code": widow.case_code,
        "schemes": items,
        "offices": [{"office": o, "schemes": s} for o, s in offices.items()],
        "documents_on_file": sorted(docs_on_file),
        "name_issues": issues,
        "declaration": self_declaration(widow_id, issues) if issues else None,
        "recovery_steps": RECOVERY_STEPS if (facts.get("docs_missing") or facts.get("in_laws_holding_docs")) else [],
        "is_sample": any(d.get("sample") for _, d in _documents(widow_id)),
        "translated": False,
    }
    if lang != "en":
        _localise_packet(packet, lang)
    return packet


def _localise_packet(packet: dict, lang: str) -> None:
    """Put the packet in her language: scheme names from the bilingual data,
    hand-written recovery steps, and everything else through one AI call."""
    names = _scheme_names([eligibility.by_id()[it["scheme_id"]] for it in packet["schemes"]
                           if it["scheme_id"] in eligibility.by_id()], lang)
    for it in packet["schemes"]:
        it["name_en"] = it["name"]
        it["name"] = names.get(it["scheme_id"], it["name"])
    if packet["recovery_steps"] and lang in RECOVERY_STEPS_LOCAL:
        packet["recovery_steps"] = RECOVERY_STEPS_LOCAL[lang]
    slots: list[tuple[dict, str]] = []
    for it in packet["schemes"]:
        for k in ("benefit", "where_to_apply", "office"):
            slots.append((it, k))
        for d in it["documents"]:
            slots.append((d, "doc"))
            slots.append((d, "hint"))
        for i in range(len(it["watch_out"])):
            slots.append((it["watch_out"], i))
    for o in packet["offices"]:
        slots.append((o, "office"))
        o["schemes"] = [names.get(sid, n) for sid, n in
                        ((next((x["scheme_id"] for x in packet["schemes"] if x["name_en"] == n), None), n)
                         for n in o["schemes"])]
    if packet["recovery_steps"] and lang not in RECOVERY_STEPS_LOCAL:
        for r in packet["recovery_steps"]:
            for k in ("doc", "where", "bring"):
                slots.append((r, k))
    if packet["declaration"]:
        packet["declaration_en"] = packet["declaration"]
        slots.append((packet, "declaration"))
    texts = [c[k] or "" for c, k in slots]
    out, ok = translate_many(texts, lang)
    for (c, k), v in zip(slots, out):
        if v:
            c[k] = v
    packet["translated"] = ok



# ─────────────────────────────────── more languages (pre-translated, checked)
def _load_extra_langs() -> list[str]:
    """Tamil, Kannada, Marathi, Bengali: lines translated ahead of time by
    scripts/translate_langs.py (every {placeholder} and ₹ amount checked), so
    these languages work even when the AI is busy. Missing lines stay English."""
    path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "i18n_extra.json")
    try:
        extra = json.load(open(path, encoding="utf-8"))
    except (OSError, ValueError):
        return []
    langs: set[str] = set()
    for key, by_lang in extra.get("say", {}).items():
        if key in SAY:
            SAY[key].update(by_lang)
            langs |= set(by_lang)
    for f, by_lang in extra.get("fact_q", {}).items():
        if f in ENGINE_FACTS:
            ENGINE_FACTS[f]["q"].update(by_lang)
    for f, by_lang in extra.get("fact_check", {}).items():
        if f in ENGINE_FACTS:
            ENGINE_FACTS[f]["check"].update(by_lang)
    for table_name in ("HEARD_LABEL", "GUIDE_LABEL"):
        table = globals()[table_name]
        for key, by_lang in extra.get(table_name, {}).items():
            for lg, v in by_lang.items():
                table.setdefault(lg, dict(table["en"]))[key] = v
    for k, by_lang in extra.get("occ", {}).items():
        if k in OCC_LABEL:
            OCC_LABEL[k].update(by_lang)
    for name in ("EDU_LABEL", "EXP_LABEL", "PREF_LABEL"):
        table = getattr(career, name)
        for k, by_lang in extra.get(name, {}).items():
            if k in table:
                table[k].update(by_lang)
    titles = extra.get("title", {})
    for item in career.GOVT + career.PRIVATE + career.SUPPORT + career.FAST:
        item["title"].update(titles.get(item["id"], {}))
    # A language counts as full only when every spoken line is there.
    return sorted(lg for lg in langs if all(lg in SAY[k] for k in SAY))


EXTRA_LANGS = _load_extra_langs()
FULL_LANGS = tuple(dict.fromkeys(FULL_LANGS + tuple(EXTRA_LANGS)))
