"""Interactive Claude-like chat session using an ollama model."""

import sys
import readline  # noqa: F401 – enables line editing / history in input()

from .client import OllamaClient

SYSTEM_PROMPT = (
    "You are Claude, a helpful, harmless, and honest AI assistant made by Anthropic. "
    "Answer clearly and concisely. When writing code, use fenced code blocks."
)

BANNER = """
╔══════════════════════════════════════════════════╗
║          ollama-claude  (model: {model:<18}║
║  Type  /help  for commands,  /quit  to exit.     ║
╚══════════════════════════════════════════════════╝
""".rstrip()

HELP_TEXT = """
Available commands:
  /help      Show this help message
  /clear     Clear conversation history
  /model     Show the current model
  /quit      Exit the session
"""


def run_session(model: str, host: str) -> None:
    client = OllamaClient(host=host)

    # Verify the model is available locally.
    try:
        if not client.model_exists(model):
            available = client.list_models()
            print(f"Error: model '{model}' not found locally.", file=sys.stderr)
            if available:
                print("Available models:", ", ".join(available), file=sys.stderr)
            else:
                print(
                    f"No models found. Pull one with:  ollama pull {model}",
                    file=sys.stderr,
                )
            sys.exit(1)
    except ConnectionError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)

    print(BANNER.format(model=model + "}"))
    print()

    history: list[dict] = []

    while True:
        try:
            user_input = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nGoodbye.")
            break

        if not user_input:
            continue

        # Handle slash commands.
        if user_input.startswith("/"):
            cmd = user_input.lower()
            if cmd in ("/quit", "/exit", "/q"):
                print("Goodbye.")
                break
            elif cmd == "/clear":
                history.clear()
                print("[Conversation cleared]")
                continue
            elif cmd == "/model":
                print(f"Current model: {model}")
                continue
            elif cmd == "/help":
                print(HELP_TEXT)
                continue
            else:
                print(f"Unknown command: {user_input}  (try /help)")
                continue

        history.append({"role": "user", "content": user_input})

        print("Claude: ", end="", flush=True)
        assistant_reply: list[str] = []
        try:
            for token in client.chat_stream(model, history, system=SYSTEM_PROMPT):
                print(token, end="", flush=True)
                assistant_reply.append(token)
        except ConnectionError as exc:
            print(f"\nError: {exc}", file=sys.stderr)
            sys.exit(1)
        print()  # newline after streamed response

        history.append({"role": "assistant", "content": "".join(assistant_reply)})
