from __future__ import annotations

import csv
import io
import json
from typing import Iterator

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="OmniAI API",
    description="An intelligent AI assistant powered by Agno and Google Gemini.",
    version="1.1.0",
)

# _______________________________________________________________

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="OmniAI 2.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# _____________________________________________________________

# Local development origins. Add your deployed frontend domain before production.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
       
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

MAX_FILE_SIZE = 15 * 1024 * 1024
MAX_TOTAL_TEXT = 80_000
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".csv"}


@app.get("/")
def home() -> dict[str, str]:
    return {
        "status": "online",
        "application": "OmniAI",
        "message": "OmniAI backend is running successfully.",
    }


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "healthy", "ai": "Gemini", "framework": "Agno"}


def extract_file_text(filename: str, content: bytes) -> str:
    from pathlib import Path

    suffix = Path(filename).suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported file type: {suffix or 'unknown'}. Supported: PDF, DOCX, TXT and CSV.",
        )

    if suffix == ".txt":
        return content.decode("utf-8", errors="replace")

    if suffix == ".csv":
        decoded = content.decode("utf-8-sig", errors="replace")
        rows = list(csv.reader(io.StringIO(decoded)))
        return "\n".join(" | ".join(row) for row in rows[:1500])

    if suffix == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError as exc:
            raise HTTPException(status_code=500, detail="PDF support is missing. Install pypdf.") from exc
        try:
            reader = PdfReader(io.BytesIO(content))
            return "\n".join(page.extract_text() or "" for page in reader.pages[:80])
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Could not read {filename}: {exc}") from exc

    if suffix == ".docx":
        try:
            from docx import Document
        except ImportError as exc:
            raise HTTPException(status_code=500, detail="DOCX support is missing. Install python-docx.") from exc
        try:
            document = Document(io.BytesIO(content))
            paragraphs = [p.text for p in document.paragraphs if p.text.strip()]
            for table in document.tables:
                for row in table.rows:
                    paragraphs.append(" | ".join(cell.text for cell in row.cells))
            return "\n".join(paragraphs)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Could not read {filename}: {exc}") from exc

    return ""


@app.post("/api/chat")
async def chat(
    message: str = Form(...),
    agent: str = Form("Auto Agent"),
    history: str = Form("[]"),
    files: list[UploadFile] = File(default=[]),
) -> StreamingResponse:
    prompt = message.strip()
    if not prompt and not files:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    try:
        try:
            previous_messages = json.loads(history)
            if not isinstance(previous_messages, list):
                previous_messages = []
        except json.JSONDecodeError:
            previous_messages = []

        safe_history = []
        for item in previous_messages[-16:]:
            if isinstance(item, dict) and item.get("role") in {"user", "assistant"}:
                content = str(item.get("content", ""))[:8000]
                if content:
                    safe_history.append({"role": item["role"], "content": content})

        extracted_parts = []
        total_size = 0
        for upload in files:
            raw = await upload.read()
            total_size += len(raw)
            if len(raw) > MAX_FILE_SIZE:
                raise HTTPException(status_code=413, detail=f"{upload.filename} exceeds the 15 MB file limit.")
            if total_size > MAX_FILE_SIZE * 3:
                raise HTTPException(status_code=413, detail="Combined attachment size exceeds 45 MB.")
            extracted = extract_file_text(upload.filename or "attachment", raw)
            if extracted.strip():
                extracted_parts.append(f"\n\n--- FILE: {upload.filename} ---\n{extracted}")

        if extracted_parts:
            prompt += "\n\nPlease use the following attached file contents when answering:\n" + "\n".join(extracted_parts)
        if len(prompt) > MAX_TOTAL_TEXT:
            prompt = prompt[:MAX_TOTAL_TEXT] + "\n[Attachment text truncated due to size.]"

        from backend.agents.main_agent import stream_ai_response  #changed here added the backend at the first

        def event_stream() -> Iterator[str]:
            try:
                for text_delta in stream_ai_response(prompt, agent, safe_history):
                    payload = json.dumps({"type": "delta", "content": text_delta}, ensure_ascii=False)
                    yield f"data: {payload}\n\n"
                yield 'data: {"type":"done"}\n\n'
            except GeneratorExit:
                raise
            except Exception as error:
                print(f"AI STREAM ERROR: {type(error).__name__}: {error}")
                payload = json.dumps({"type": "error", "message": "OmniAI could not generate a response. Check the backend terminal and Gemini API configuration."})
                yield f"data: {payload}\n\n"

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )
    except HTTPException:
        raise
    except Exception as error:
        print(f"AI ERROR: {type(error).__name__}: {error}")
        raise HTTPException(
            status_code=500,
            detail="OmniAI could not generate a response. Check the backend terminal and Gemini API configuration.",
        ) from error
