"""Test setup: a throw-away database, a fixed encryption key and no AI keys,
so every run is offline and gives the same answers."""
import os
import sys
import tempfile

_tmp = tempfile.mkdtemp(prefix="saathi-test-")
os.environ["PENSION_DB_PATH"] = os.path.join(_tmp, "test.db")
os.environ["OCR_ENCRYPTION_KEY"] = "test-key-for-pytest-only-0123456789abcdef"
for k in ("GOOGLE_API_KEY", "GROQ_API_KEY", "SARVAM_API_KEY"):
    os.environ.pop(k, None)
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402

FIXTURES = os.path.join(os.path.dirname(__file__), "..", "..", "docs", "test-fixtures", "personas")


@pytest.fixture(scope="session")
def client():
    with TestClient(main.app) as c:
        yield c


class Case:
    """One widow's conversation through the real API."""

    def __init__(self, client, lang="hi"):
        self.c, self.lang = client, lang
        r = client.post("/voice/start", json={"lang": lang}).json()
        self.id, self.key, self.code, self.first = r["widow_id"], r["key"], r["case_code"], r

    def say(self, text):
        r = self.c.post("/voice/turn", json={"widow_id": self.id, "k": self.key, "text": text, "lang": self.lang})
        assert r.status_code == 200, r.text
        return r.json()

    def story(self, text, answer=None):
        """Consent, her story, then answer every deciding question the same way."""
        yes = {"hi": "हाँ", "te": "అవును", "en": "yes", "ta": "ஆம்", "kn": "ಹೌದು", "mr": "होय", "bn": "হ্যাঁ"}[self.lang]
        dunno = {"hi": "पता नहीं", "te": "తెలియదు", "en": "don't know", "ta": "தெரியவில்லை", "kn": "ಗೊತ್ತಿಲ್ಲ",
                 "mr": "माहित नाही", "bn": "জানি না"}[self.lang]
        assert self.say(yes)["stage"] == "story"
        r = self.say(text)
        for _ in range(8):
            if r.get("claims") is not None:
                return r
            r = self.say(answer or dunno)
        raise AssertionError(f"never reached results: {r['reply']}")

    def post(self, path, **body):
        return self.c.post(path, json={"widow_id": self.id, "k": self.key, "lang": self.lang, **body})

    def get(self, path):
        sep = "&" if "?" in path else "?"
        return self.c.get(f"{path}{sep}k={self.key}")


@pytest.fixture
def case(client):
    return lambda lang="hi": Case(client, lang)
