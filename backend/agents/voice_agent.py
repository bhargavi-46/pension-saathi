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
import re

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

FULL_LANGS = ("hi", "te", "en")  # spoken templates written by hand
LLM_LANGS = {"ta": "Tamil", "kn": "Kannada", "mr": "Marathi"}  # translated when an AI key is set

# Facts discovery needs, in the order we ask for them.
REQUIRED = ["state", "husband_occupation", "age", "children_count", "daughter", "name"]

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
}
_NUM_TOKEN = r"(\d{1,2}|" + "|".join(sorted(map(re.escape, _NUM_WORDS), key=len, reverse=True)) + r")"

_CHILD_WORDS = r"(bachche|bacche|bachhe|bachchey|baccha|bachcha|children|child|kids|बच्चे|बच्चा|बच्चें|pillalu|పిల్లలు|పిల్లలున్నారు)"
_NO_CHILD = re.compile(r"(koi bachcha nahi|koi bacche nahi|no children|no child|कोई बच्चा नहीं|బిడ్డలు లేరు|పిల్లలు లేరు)", re.I)
_AGE_UNIT = r"(saal|sal|varsh|years?|yrs|साल|वर्ष|ఏళ్ళు|ఏళ్లు|సంవత్సరాలు|ఏండ్లు)"
_AGE_PRE = r"(umar|umr|age|aged|उम्र|उमर|vayasu|వయస్సు|వయసు)"
_DAUGHTER = r"(beti|bitiya|ladki|daughter|girl|बेटी|बिटिया|लड़की|kuthuru|kooturu|ammayi|కూతురు|అమ్మాయి)"
_MONEY = r"(rupaye|rupaiye|rupees|rupee|rs\.?|₹|रुपये|रुपए|రూపాయలు)"

_HUSBAND_DIED = re.compile(
    r"(guzar|gujar|nahi rahe|expired|passed away|died|dead|death|mar gaye|गुज़र|गुजर|नहीं रहे|मृत्यु|"
    r"చనిపోయారు|చనిపోయాడు|మరణించారు)", re.I)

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
    r"money come|when will|డబ్బు ఎప్పుడు|ఎప్పుడు వస్తుంది)", re.I)
_PACKET = re.compile(r"(packet|paket|पैकेट|print|प्रिंट|ప్యాకెట్|ప్రింట్|claim form|form bana)", re.I)
_PAPERS = re.compile(r"(photo|फ़ोटो|फोटो|kagaz dikha|कागज़ दिखा|कागज दिखा|documents? check|ఫోటో|కాగితాలు చూపి)", re.I)
_RESTART = re.compile(r"(shuru se|start again|restart|फिर से शुरू|మళ్ళీ మొదలు)", re.I)

_NAME_PATTERNS = [
    r"(?:mera naam|mera nam|my name is|my name's|i am|main|मेरा नाम|मैं|naa peru|నా పేరు|నేను)\s+"
    r"([A-Za-zऀ-ॿఀ-౿]+(?:\s+(?:devi|kumari|bai|bibi|देवी|कुमारी|बाई|దేవి|కుమారి))?)",
]
_NOT_A_NAME = {
    "hai", "hoon", "hu", "hun", "है", "हूँ", "हूं", "widow", "vidhwa", "विधवा", "bihar", "the", "a", "ek",
    "bahut", "pareshan", "aapki", "aapke", "yahan", "abhi", "బాధలో", "ఒక", "విధవ", "here", "from",
}
_HUSBAND_NAME = re.compile(
    r"(?:mere pati|pati ka naam|husband(?:'s name)?(?: was| is)?|mere husband|पति का नाम|मेरे पति|"
    r"na bhartha|నా భర్త|భర్త పేరు)\s+([A-Za-zऀ-ॿఀ-౿]+)", re.I)


def _to_int(tok: str) -> int | None:
    tok = tok.strip().lower()
    if tok.isdigit():
        return int(tok)
    return _NUM_WORDS.get(tok)


def _digits(text: str) -> str:
    return text.translate(str.maketrans("०१२३४५६७८९౦౧౨౩౪౫౬౭౮౯", "01234567890123456789"))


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
    m = re.search(r"([A-Za-zऀ-ॿఀ-౿]+)\s+(?:district|zila|zile|jila|जिला|ज़िला|ज़िले|జిల్లా)", text, re.I)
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
                    "beldar", "building", "construction", "कूली", "మేస్త్రి", "తాపీ"],
        "farmer": ["kheti", "khet", "kisaan", "रैतु", "raithu", "rythu", "vyavasayam", "రైతు", "వ్యవసాయం"],
        "driver": ["auto", "truck", "taxi", "ऑटो", "ट्रक", "ఆటో", "లారీ"],
        "government job": ["teacher", "master", "clerk", "peon", "police", "railway", "शिक्षक", "अध्यापक",
                           "टीचर", "టీచర్", "ఉపాధ్యాయుడు"],
        "private job": ["factory", "fecktri", "फैक्ट्री", "naukri company", "pf"],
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


def find_name(text: str) -> str | None:
    for pat in _NAME_PATTERNS:
        for m in re.finditer(pat, text, re.I):
            cand = m.group(1).strip()
            first = cand.split()[0].lower()
            if first not in _NOT_A_NAME and not first.isdigit() and len(first) > 1:
                return cand.title()
    return None


def find_husband_name(text: str) -> str | None:
    m = _HUSBAND_NAME.search(text)
    if not m:
        return None
    cand = m.group(1)
    low = cand.lower()
    blocked = {"ka", "ki", "ke", "the", "was", "is", "driver", "kisan", "farmer", "mazdoor", "ki", "ne", "का",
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
name_mismatch_mentioned (true/false). JSON only, no prose.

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
        out[k] = v
    return out


def extract_facts(text: str) -> dict:
    facts = extract_rules(text)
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
    word_num = next((_to_int(w) for w in re.findall(r"[\wऀ-ॿఀ-౿]+", t.lower()) if _to_int(w)), None)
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
        name = find_name(text)
        if not name:
            words = [w for w in re.findall(r"[A-Za-zऀ-ॿఀ-౿]+", text)
                     if w.lower() not in _NOT_A_NAME | {"mera", "naam", "nam", "मेरा", "नाम", "my", "name", "is",
                                                         "నా", "పేరు", "ji", "जी"}]
            name = " ".join(words[:2]).title() if words else None
        if name:
            return {"name": name}
    return {}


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
    vp.data = json.dumps(extra, ensure_ascii=False)
    vp.updated_at = utcnow()
    return changed


def _missing_field(widow: Widow) -> str | None:
    for f in REQUIRED:
        if f == "daughter":
            if (widow.children_count or 0) > 0 and widow.has_daughter_under_10 is None:
                return "daughter"
            continue
        if getattr(widow, f) in (None, ""):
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

        widow = Widow(id=str(uuid.uuid4())[:8], language=f"{lang}-IN", onboarding_step=0)
        db.add(widow)
        db.add(VoiceProfile(widow_id=widow.id, data=json.dumps({"lang": lang})))
        db.commit()
        widow_id = widow.id
    reply = say("greeting", lang)
    log_action(widow_id, "voice", "🎙️ Voice session started — listening for her story", {"lang": lang})
    _save_turn(widow_id, "agent", reply)
    return {"widow_id": widow_id, "reply": reply, "stage": "story", "profile": None, "action": None}


def _save_turn(widow_id: str, role: str, text: str) -> None:
    with SessionLocal() as db:
        db.add(Conversation(widow_id=widow_id, role=role, content=text))
        db.commit()


def _profile_view(widow: Widow, vp: VoiceProfile) -> dict:
    p = widow.to_dict()
    p.update({k: v for k, v in vp.facts().items() if k != "lang"})
    return p


def handle(widow_id: str, text: str, lang: str) -> dict:
    """One spoken turn. Returns {reply, stage, profile, claims?, action?}."""
    lang = _short_lang(lang)
    text = (text or "").strip()
    if not text:
        return {"widow_id": widow_id, "reply": say("greeting", lang), "stage": "story", "profile": None, "action": None}
    _save_turn(widow_id, "user", text)

    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        widow.language = f"{lang}-IN"
        results_ready = bool(vp.facts().get("results_ready"))
        db.commit()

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
        facts = extract_facts(text)
        if pending.startswith("story:"):
            for k, v in parse_focused(pending.split(":", 1)[1], text).items():
                if facts.get(k) in (None, ""):
                    facts[k] = v
        changed = _merge(widow, vp, facts)
        missing = _missing_field(widow)
        widow.pending_question = f"story:{missing}" if missing else None
        profile = _profile_view(widow, vp)
        db.commit()

    got = [k for k in ("state", "husband_occupation", "age", "children_count", "name") if facts.get(k)]
    if got:
        log_action(widow_id, "voice", f"🎙️ Understood from her words: {', '.join(got)}",
                   {k: facts.get(k) for k in got})

    if missing:
        lead = say("ack", lang) + " " if changed else ""
        return _reply(widow_id, lead + say(f"ask_{missing}", lang), "story", None, profile)

    if results_ready and not changed:
        return _reply(widow_id, say("next", lang), "results", None, profile)
    return _run_discovery(widow_id, lang, rerun=results_ready)


def _reply(widow_id: str, reply: str, stage: str, action: str | None, profile: dict | None = None,
           extra: dict | None = None) -> dict:
    _save_turn(widow_id, "agent", reply)
    if profile is None:
        with SessionLocal() as db:
            widow, vp = _load(db, widow_id)
            profile = _profile_view(widow, vp)
            db.commit()
    out = {"widow_id": widow_id, "reply": reply, "stage": stage, "profile": profile, "action": action}
    if extra:
        out.update(extra)
    return out


def _run_discovery(widow_id: str, lang: str, rerun: bool = False) -> dict:
    with SessionLocal() as db:
        widow = db.get(Widow, widow_id)
        widow.onboarding_step = 5  # intake complete — the classic /chat agrees
        if rerun:  # her facts changed: recompute from scratch
            db.query(Claim).filter_by(widow_id=widow_id, status="discovered").delete()
        db.commit()
    log_action(widow_id, "voice", "🎙️ Story complete — handing over to the discovery agent")
    result = discovery_agent.run_discovery(widow_id)

    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        extra = vp.facts()
        extra["results_ready"] = True
        vp.data = json.dumps(extra, ensure_ascii=False)
        profile = _profile_view(widow, vp)
        name = widow.name or FALLBACK_NAME.get(lang, FALLBACK_NAME["en"])
        db.commit()

    claims = result["claims"]
    if not claims:
        return _reply(widow_id, say("no_result", lang), "results", None, profile,
                      {"claims": [], "total": 0})
    top = ", ".join(
        f"{_spoken_scheme_name(c['scheme_name'], lang)} ₹{_inr(c['estimated_annual_value'])}" for c in claims[:3]
    )
    parts = [say("result", lang, name=name, n=len(claims), total=_inr(result["total_annual_value"]), top=top)]
    if extra.get("docs_missing") or extra.get("in_laws_holding_docs"):
        parts.append(say("papers_plan", lang))
    parts.append(say("next", lang))
    return _reply(widow_id, " ".join(parts), "results", None, profile,
                  {"claims": claims, "total": result["total_annual_value"]})


def status_reply(widow_id: str, lang: str) -> str:
    with SessionLocal() as db:
        claims = db.query(Claim).filter_by(widow_id=widow_id).all()
    received = sum(1 for c in claims if c.status == "received")
    filed = sum(1 for c in claims if c.status in ("filed", "tracking"))
    waiting = len(claims) - received - filed
    return say("status", lang, n=len(claims), received=received, filed=filed, waiting=waiting)


# ───────────────────────────────────────────────────────── papers & names
_TITLES = re.compile(r"\b(smt|shrimati|srimati|mrs|ms|km|kumari|late|lt|sri|shri)\.?\b", re.I)


def _norm_name(name: str) -> list[str]:
    n = _TITLES.sub(" ", (name or "").lower())
    return [t for t in re.findall(r"[a-zऀ-ॿఀ-౿]+", n) if len(t) > 1]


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
    else:
        i = issues[0]
        reply = say("mismatch", lang,
                    doc_a=DOC_LABEL[i["doc_a"]].get(lang, DOC_LABEL[i["doc_a"]]["en"]), a=i["name_a"],
                    doc_b=DOC_LABEL[i["doc_b"]].get(lang, DOC_LABEL[i["doc_b"]]["en"]), b=i["name_b"])
        declaration = self_declaration(widow_id, issues)
        if lang != "en":
            declaration = translate_many([declaration], lang)[0][0]
        log_action(widow_id, "document",
                   f"⚠ Name mismatch: '{i['name_a']}' ({i['doc_a']}) vs '{i['name_b']}' ({i['doc_b']}) — "
                   "drafted a one-and-the-same self-declaration")
    with SessionLocal() as db:
        _, vp = _load(db, widow_id)
        extra = vp.facts()
        extra["name_issues"] = issues
        vp.data = json.dumps(extra, ensure_ascii=False)
        db.commit()
    return {"names": names, "spoken_name": spoken, "issues": issues, "reply": reply, "declaration": declaration}


def self_declaration(widow_id: str, issues: list[dict]) -> str:
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        facts = vp.facts()
        db.commit()
    full = max([i["name_a"] for i in issues] + [i["name_b"] for i in issues], key=len)
    husband = facts.get("husband_name") or _husband_from_certificate(widow_id) or "______________"
    place = ", ".join(x for x in (widow.district, widow.state) if x) or "______________"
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
    with SessionLocal() as db:
        if db.get(Widow, widow_id) is None:
            raise ValueError("unknown widow")
        have = {d.doc_type for d in db.query(Document).filter_by(widow_id=widow_id).all()}
        added = []
        for dtype, data in SAMPLE_DOCS.items():
            if dtype in have:
                continue
            db.add(Document(widow_id=widow_id, doc_type=dtype, storage_path=None,
                            extracted_data=crypto.encrypt(json.dumps(data, ensure_ascii=False))))
            added.append(dtype)
        db.commit()
    if added:
        log_action(widow_id, "document", f"📄 Loaded sample papers for the demo: {', '.join(added)}")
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

LANG_NAME = {"hi": "Hindi", "te": "Telugu", "ta": "Tamil", "kn": "Kannada", "mr": "Marathi"}
_TRANSLATION_CACHE: dict[tuple[str, str], str] = {}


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
        try:
            raw = gemini_service.chat(prompt)
            m = re.search(r"\{.*\}", raw, re.S)
            out = json.loads(m.group(0)) if m else {}
        except Exception as e:
            print(f"[voice] packet translation failed: {str(e)[:120]}")
            out = {}
        for key, text in src.items():
            val = out.get(key) if isinstance(out, dict) else None
            if isinstance(val, str) and val.strip():
                _TRANSLATION_CACHE[(lang, text)] = val.strip()
    done = [_TRANSLATION_CACHE.get((lang, t), t) for t in texts]
    return done, any((lang, t) in _TRANSLATION_CACHE for t in texts if t)


def build_packet(widow_id: str, lang: str | None = None) -> dict:
    with SessionLocal() as db:
        widow, vp = _load(db, widow_id)
        facts = vp.facts()
        claims = db.query(Claim).filter_by(widow_id=widow_id).order_by(Claim.estimated_annual_value.desc()).all()
        docs_on_file = {d.doc_type for d in db.query(Document).filter_by(widow_id=widow_id).all()}
        profile = _profile_view(widow, vp)
        db.commit()

    schemes_by_id = {s["id"]: s for s in scheme_rag.schemes}
    items, offices = [], {}
    for c in claims:
        scheme = schemes_by_id.get(c.scheme_id)
        if not scheme:
            continue
        plan = assess_claim(scheme, docs_on_file, widow.state)
        office = office_for(scheme["id"], widow.state)
        offices.setdefault(office, []).append(scheme["name"].split(" / ")[-1])
        obtain = []
        for d in scheme.get("documents_required", []):
            hint = next((h for k, h in MUST_OBTAIN_HINTS.items() if k in d.lower()), None)
            obtain.append({"doc": d, "hint": hint})
        items.append({
            "scheme_id": scheme["id"],
            "name": scheme["name"],
            "authority": scheme.get("authority"),
            "benefit": scheme.get("benefit_amount"),
            "amount": c.estimated_annual_value,
            "status": c.status,
            "tracking_id": c.tracking_id,
            "where_to_apply": scheme.get("where_to_apply"),
            "office": office,
            "documents": obtain,
            "readiness": plan["status"],
            "missing_uploads": plan["missing_uploads"],
            "watch_out": scheme.get("common_rejection_reasons", [])[:2],
        })

    issues = facts.get("name_issues") or []
    lang = _short_lang(lang or widow.language)
    packet = {
        "widow_id": widow_id,
        "lang": lang,
        "profile": profile,
        "generated_at": utcnow(),
        "total": sum(i["amount"] for i in items),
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
    for it in packet["schemes"]:
        it["name_en"] = it["name"]
        it["name"] = _spoken_scheme_name(it["name"], lang)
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
        if not re.search(r"[\u0900-\u097F\u0C00-\u0C7F]", it["name"]):
            slots.append((it, "name"))
    for o in packet["offices"]:
        slots.append((o, "office"))
        for i in range(len(o["schemes"])):
            slots.append((o["schemes"], i))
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
