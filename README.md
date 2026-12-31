# OmniAI — cleaned and patched project

## Important security step
The uploaded archive contained a credential in its `.env` file and source/config examples. Treat that key as exposed: revoke it in Google AI Studio and create a new key. Never commit `.env` or share it. This cleaned package contains no real key.

## Run on Windows
1. Install Python 3.11 or 3.12 (do not reuse the bundled Windows virtual environment from the original archive).
2. Open a terminal in `backend`.
3. Create and activate a fresh environment:
   - `py -3.12 -m venv .venv`
   - `.venv\Scripts\activate`
4. Install dependencies: `python -m pip install -r requirements.txt`
5. Copy `.env.example` to `.env` and add your **new** Google AI Studio API key.
6. Start the API: `python -m uvicorn main:app --reload --port 8000`
7. In a second terminal, open `frontend/index.html` with VS Code Live Server (port 5500).
8. Check `http://127.0.0.1:8000/health` before sending a chat.

## What was found and fixed
- The archive contained two copies of the project. The outer copy was stale and its frontend/backend contracts differed from the newer nested copy. This package keeps the newer, matching frontend + streaming FastAPI backend only.
- Removed a hard-coded credential fallback from configuration and replaced it with an explicit missing-key error.
- Removed the credential-like string from the agent's error message.
- Added a safe `.env.example` and corrected setup instructions.
- Selected a commonly available Gemini model default (`gemini-2.5-flash`); override it with `GEMINI_MODEL` if needed for your account.

## Notes
- Chat requests use `multipart/form-data` and Server-Sent Events; do not change the frontend to send JSON unless you also change the backend endpoint.
- File extraction supports PDF, DOCX, TXT and CSV.
- Do not upload `.env`, API keys, or other secrets.
