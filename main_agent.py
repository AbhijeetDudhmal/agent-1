from agno.agent import Agent
from agno.models.google import Gemini

from backend.config import GEMINI_API_KEY, MODEL_ID  #here also added the backend.config

if not GEMINI_API_KEY:
    raise RuntimeError("GEMINI_API_KEY is missing. Configure backend/.env.")

omni_agent = Agent(
    name="OmniAI",
    model=Gemini(id=MODEL_ID, api_key=GEMINI_API_KEY),
    description=(
        "OmniAI is a versatile personal assistant for mathematics, science, "
        "computer science, programming, education, writing, analysis and problem solving."
    ),
    instructions=[
        "Give accurate, useful and well-structured answers.",
        "Explain difficult topics in clear, beginner-friendly language when appropriate.",
        "Solve mathematical problems step by step and show relevant formulas.",
        "For programming requests, provide runnable code and explain important decisions.",
        "Never claim to have browsed the web or inspected a file unless that capability was actually used.",
        "Acknowledge uncertainty instead of inventing facts.",
        "Use Markdown formatting, examples and concise headings when they improve clarity.",
        "Maintain context from the conversation supplied in the prompt.",
    ],
    markdown=True,
)

ROLE_GUIDANCE = {
    "Auto Agent": "Choose the most suitable approach for the user's request.",
    "Study Agent": (
        "Act as a patient tutor. Teach concepts progressively, use simple language, "
        "worked examples, exam-focused explanations and practice questions when useful."
    ),
    "Coding Agent": (
        "Act as a senior software engineering assistant. Diagnose the root cause, "
        "provide complete and runnable changes, explain where code belongs, and consider edge cases."
    ),
    "Research Agent": (
        "Act as a careful research analyst. Distinguish established facts from assumptions, "
        "organize findings and state when live sources have not been consulted."
    ),
}


def build_agent_prompt(message: str, agent_name: str = "Auto Agent", history: list[dict] | None = None) -> str:
    guidance = ROLE_GUIDANCE.get(agent_name, ROLE_GUIDANCE["Auto Agent"])
    history_text = ""
    if history:
        turns = []
        for item in history[-16:]:
            role = "User" if item.get("role") == "user" else "OmniAI"
            content = str(item.get("content", "")).strip()[:8000]
            if content:
                turns.append(f"{role}: {content}")
        if turns:
            history_text = "\n\nConversation so far:\n" + "\n".join(turns)

    return (
        f"Selected mode: {agent_name}.\nMode guidance: {guidance}"
        f"{history_text}\n\nCurrent user request:\n{message}"
    )


def stream_ai_response(message: str, agent_name: str = "Auto Agent", history: list[dict] | None = None):
    """Yield text deltas from Agno's streaming run events."""
    prompt = build_agent_prompt(message, agent_name, history)
    for event in omni_agent.run(prompt, stream=True, stream_events=True):
        event_name = getattr(event, "event", "")
        if event_name == "RunContent":
            chunk = getattr(event, "content", None)
            if isinstance(chunk, str) and chunk:
                yield chunk
        elif event_name == "RunError":
            detail = getattr(event, "content", None) or "The model returned an error."
            raise RuntimeError(str(detail))


def get_ai_response(message: str, agent_name: str = "Auto Agent", history: list[dict] | None = None) -> str:
    """Non-streaming helper retained for any existing callers."""
    return "".join(stream_ai_response(message, agent_name, history))
