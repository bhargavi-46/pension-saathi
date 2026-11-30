FROM python:3.11-slim

# Tesseract OCR + Hindi/Telugu/Tamil language packs — server-side OCR so
# document images never leave this box. Optional: if the packages can't be
# installed, the app still starts and document reading falls back to the LLM
# (or to the sample papers in the demo).
RUN (apt-get update \
    && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-hin \
    tesseract-ocr-tel \
    tesseract-ocr-tam \
    && tesseract --version) \
    || echo "WARNING: tesseract not installed - OCR disabled, app still works"; \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .

EXPOSE 8000
# Shell form so Render's $PORT is expanded at runtime (exec form wouldn't).
CMD uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}
