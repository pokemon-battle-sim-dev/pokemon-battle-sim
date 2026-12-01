# AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek).
# See README.md "AI Acknowledgement" and AI_USAGE.md for details.
#
# Backend image: serves both the FastAPI API and (as an optional override) the
# legacy Streamlit UI. The two services share this image; only the CMD differs.
#
# IMPORTANT: BattleSessionManager keeps every battle in process memory, so the
# backend MUST run as a single uvicorn worker. Do NOT add --workers > 1.

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Install dependencies first so the layer is cached across code changes.
COPY requirements.txt ./
RUN pip install -r requirements.txt

# Application code + local Pokémon artwork (src/assets is ~22 MB and required
# for both the Streamlit UI and the frontend build).
COPY app.py ./
COPY src/ ./src/
COPY move_categories/ ./move_categories/

EXPOSE 8001

CMD ["uvicorn", "src.server.app:app", "--host", "0.0.0.0", "--port", "8001"]
