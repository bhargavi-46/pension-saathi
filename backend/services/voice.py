"""Server-side voice — Speech-to-Text and Text-to-Speech for the WhatsApp
channel (where the browser's Web Speech API is not available).

Providers are configurable via env:
  TTS_PROVIDER = elevenlabs | sarvam   (default: elevenlabs)
  STT_PROVIDER = sarvam | elevenlabs   (default: sarvam — best for Indian langs)

Keys:
  ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID
  SARVAM_API_KEY

If no key is set the service is disabled (returns None / "") and the WhatsApp
channel simply falls back to text — nothing crashes.
"""

import os
import re
import time

import requests
from dotenv import load_dotenv

load_dotenv()

ELEVEN_KEY = os.getenv("ELEVENLABS_API_KEY", "").strip()
# A multilingual voice id; override with your chosen ElevenLabs voice.
ELEVEN_VOICE = os.getenv("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM").strip()
SARVAM_KEY = os.getenv("SARVAM_API_KEY", "").strip()
# Wispr Flow Voice Interface API (approval-only keys from platform.wisprflow.ai).
WISPR_KEY = os.getenv("WISPR_API_KEY", "").strip()
WISPR_URL = os.getenv("WISPR_API_URL", "https://platform-api.wisprflow.ai/api/v1/dash/api").strip()
# Sarvam is the default for BOTH sides of the voice path — its voices are
# tuned for Indian languages and accents, which is what our users speak.
# Override either with TTS_PROVIDER / STT_PROVIDER (e.g. TTS_PROVIDER=elevenlabs).
TTS_PROVIDER = os.getenv("TTS_PROVIDER", "sarvam").strip().lower()
STT_PROVIDER = os.getenv("STT_PROVIDER", "sarvam").strip().lower()

# Map our app language codes -> Sarvam language codes
SARVAM_LANG = {
    "hi": "hi-IN", "te": "te-IN", "en": "en-IN", "ta": "ta-IN", "bn": "bn-IN",
    "kn": "kn-IN", "mr": "mr-IN", "ml": "ml-IN", "gu": "gu-IN", "pa": "pa-IN", "od": "od-IN",
}
# Model names change over time — override without a code change.
SARVAM_STT_MODEL = os.getenv("SARVAM_STT_MODEL", "saarika:v2.5").strip()
SARVAM_TTS_MODEL = os.getenv("SARVAM_TTS_MODEL", "bulbul:v3").strip()
# A warm female voice available on bulbul:v3 (speaker names are model-specific).
SARVAM_SPEAKER = os.getenv("SARVAM_SPEAKER", "priya").strip()


class VoiceService:
    def __init__(self) -> None:
        self.tts_enabled = bool(ELEVEN_KEY or SARVAM_KEY)
        self.quota_out_until = 0.0  # Sarvam said "no credits": stop calling it for a while
        self.stt_out_until = 0.0
        self.wispr_out_until = 0.0
        self.stt_enabled = bool(SARVAM_KEY or ELEVEN_KEY)
        print(
            f"[voice] TTS: {'on' if self.tts_enabled else 'off'} ({TTS_PROVIDER}) | "
            f"STT: {'on' if self.stt_enabled else 'off'} ({STT_PROVIDER})"
        )

    def tts_available(self) -> bool:
        return self.tts_enabled and time.time() >= self.quota_out_until

    # ---------------------------------------------------------- Text -> Speech
    def text_to_speech(self, text: str, lang: str = "hi") -> bytes | None:
        """Return spoken audio (mp3/wav bytes) for `text`, or None if disabled."""
        if not self.tts_available():
            return None
        try:
            if TTS_PROVIDER == "sarvam" and SARVAM_KEY:
                return self._sarvam_tts(text, lang)
            if ELEVEN_KEY:
                return self._eleven_tts(text)
            if SARVAM_KEY:
                return self._sarvam_tts(text, lang)
        except requests.HTTPError as e:
            body = e.response.text[:300] if e.response is not None else ""
            print(f"[voice] TTS failed: {str(e)[:120]} | body: {body}")
            if e.response is not None and e.response.status_code in (402, 429):
                # Out of credits / rate-limited: the app falls back to the phone's own voice.
                self.quota_out_until = time.time() + (900 if e.response.status_code == 402 else 30)
        except Exception as e:
            print(f"[voice] TTS failed: {str(e)[:120]}")
        return None

    def _eleven_tts(self, text: str) -> bytes:
        r = requests.post(
            f"https://api.elevenlabs.io/v1/text-to-speech/{ELEVEN_VOICE}",
            headers={"xi-api-key": ELEVEN_KEY, "Content-Type": "application/json"},
            json={
                "text": text,
                "model_id": "eleven_multilingual_v2",
                "voice_settings": {"stability": 0.5, "similarity_boost": 0.75},
            },
            timeout=60,
        )
        r.raise_for_status()
        return r.content  # mp3

    def _sarvam_tts(self, text: str, lang: str) -> bytes:
        """Sarvam takes at most 500 characters per request: speak long text
        sentence by sentence and join the MP3 pieces (MP3 frames concatenate)."""
        if len(text) <= 480:
            return self._sarvam_tts_one(text, lang)
        parts, cur = [], ""
        for sent in re.split(r"(?<=[।.!?])\s+", text):
            while len(sent) > 480:  # a single very long sentence: cut at a comma or space
                cut = max(sent.rfind(",", 0, 480), sent.rfind(" ", 0, 480)) or 480
                parts.append(sent[:cut + 1].strip())
                sent = sent[cut + 1:].strip()
            if cur and len(cur) + len(sent) + 1 > 480:
                parts.append(cur)
                cur = sent
            else:
                cur = f"{cur} {sent}".strip()
        if cur:
            parts.append(cur)
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=4) as ex:
            audio = list(ex.map(lambda t: self._sarvam_tts_one(t, lang), parts))
        return b"".join(audio)

    def _sarvam_tts_one(self, text: str, lang: str) -> bytes:
        import base64

        r = requests.post(
            "https://api.sarvam.ai/text-to-speech",
            headers={"api-subscription-key": SARVAM_KEY, "Content-Type": "application/json"},
            json={
                "inputs": [text],
                "target_language_code": SARVAM_LANG.get(lang, "hi-IN"),
                "speaker": SARVAM_SPEAKER,
                "model": SARVAM_TTS_MODEL,
                # MP3 at 22 kHz: ~2x faster to generate and ~60% smaller than
                # the default WAV, so Saathi starts speaking sooner on 3G/4G.
                "speech_sample_rate": 22050,
                "output_audio_codec": "mp3",
            },
            timeout=60,
        )
        r.raise_for_status()
        return base64.b64decode(r.json()["audios"][0])  # mp3

    # ---------------------------------------------------------- Speech -> Text
    def speech_to_text(self, audio_bytes: bytes, lang: str = "hi",
                       filename: str = "audio.ogg", content_type: str = "audio/ogg") -> str:
        """Transcribe a voice note (WhatsApp ogg or browser webm) to text, or
        "" if disabled/failed."""
        f = (filename, audio_bytes, content_type)
        try:
            if STT_PROVIDER == "sarvam" and SARVAM_KEY:
                return self._sarvam_stt(f, lang)
            if ELEVEN_KEY:
                return self._eleven_stt(f)
            if SARVAM_KEY:
                return self._sarvam_stt(f, lang)
        except Exception as e:
            print(f"[voice] STT failed: {str(e)[:120]}")
        return ""

    def _sarvam_stt(self, f: tuple, lang: str) -> str:
        r = requests.post(
            "https://api.sarvam.ai/speech-to-text",
            headers={"api-subscription-key": SARVAM_KEY},
            files={"file": f},
            data={"language_code": SARVAM_LANG.get(lang, "hi-IN"), "model": SARVAM_STT_MODEL},
            timeout=60,
        )
        r.raise_for_status()
        return r.json().get("transcript", "")

    def _eleven_stt(self, f: tuple) -> str:
        r = requests.post(
            "https://api.elevenlabs.io/v1/speech-to-text",
            headers={"xi-api-key": ELEVEN_KEY},
            files={"file": f},
            data={"model_id": "scribe_v1"},
            timeout=60,
        )
        r.raise_for_status()
        return r.json().get("text", "")


    # ------------------------------------------------ Listening (her answers)
    def listen_provider(self) -> str | None:
        """Who turns her recorded voice into text: Wispr Flow first, then Sarvam.
        None means the browser's own speech recognition is used instead."""
        if WISPR_KEY and time.time() >= self.wispr_out_until:
            return "wispr"
        if SARVAM_KEY and time.time() >= self.stt_out_until:
            return "sarvam"
        return None

    def transcribe_wav(self, wav: bytes, lang: str, context: dict | None = None) -> dict:
        """16 kHz WAV of her answer -> {"text", "provider", "language", "ms"}.
        Tries Wispr Flow (with context about the conversation so names and
        scheme words come out right), then Sarvam. Empty text if both fail."""
        t0 = time.time()
        if WISPR_KEY and time.time() >= self.wispr_out_until:
            try:
                out = self._wispr_stt(wav, lang, context or {})
                if out.get("text", "").strip():
                    return {"text": out["text"].strip(), "provider": "wispr",
                            "language": out.get("detected_language") or lang, "ms": int((time.time() - t0) * 1000)}
            except requests.HTTPError as e:
                code = e.response.status_code if e.response is not None else 0
                print(f"[voice] Wispr STT failed: {code} {(e.response.text[:200] if e.response is not None else '')}")
                if code in (401, 402, 403, 429):
                    self.wispr_out_until = time.time() + (60 if code == 429 else 900)
            except Exception as e:
                print(f"[voice] Wispr STT failed: {str(e)[:160]}")
        if SARVAM_KEY and time.time() >= self.stt_out_until:
            try:
                text = self._sarvam_stt(("answer.wav", wav, "audio/wav"), lang)
                if text.strip():
                    return {"text": text.strip(), "provider": "sarvam", "language": lang,
                            "ms": int((time.time() - t0) * 1000)}
            except requests.HTTPError as e:
                code = e.response.status_code if e.response is not None else 0
                print(f"[voice] Sarvam STT failed: {code}")
                if code in (402, 429):
                    self.stt_out_until = time.time() + (60 if code == 429 else 900)
            except Exception as e:
                print(f"[voice] Sarvam STT failed: {str(e)[:160]}")
        return {"text": "", "provider": None, "language": lang, "ms": int((time.time() - t0) * 1000)}

    def _wispr_stt(self, wav: bytes, lang: str, context: dict) -> dict:
        import base64

        body = {"audio": base64.b64encode(wav).decode("ascii"), "context": context}
        if lang:
            body["language"] = [lang]  # forcing her chosen language is more accurate than auto-detect
        r = requests.post(WISPR_URL, headers={"Authorization": f"Bearer {WISPR_KEY}", "Content-Type": "application/json"},
                          json=body, timeout=30)
        r.raise_for_status()
        return r.json()


voice_service = VoiceService()
