# ollama-claude

A lightweight CLI that launches a **Claude-like interactive chat session** backed by a locally-running [ollama](https://ollama.com) model (default: **gemma4**).

## Quick start

```bash
# 1. Install ollama and pull the model
ollama pull gemma4

# 2. Install this package
pip install -e .

# 3. Launch
ollama-claude launch claude --model gemma4
```

## Usage

```
usage: ollama [--version] [--help] <command> ...

Commands:
  launch    Launch an interactive session.

ollama launch claude --model gemma4
ollama launch claude --model llama3.2
ollama launch claude --model mistral --host http://remote-host:11434
```

### Session commands

| Command  | Description                       |
|----------|-----------------------------------|
| `/help`  | Show available commands           |
| `/clear` | Clear conversation history        |
| `/model` | Print the active model name       |
| `/quit`  | Exit the session                  |

## Requirements

- Python 3.11+
- [ollama](https://ollama.com) running locally (`ollama serve`)
- The target model pulled (`ollama pull gemma4`)

## How it works

1. On launch, the CLI verifies the requested model is available locally via the ollama REST API (`GET /api/tags`).
2. Each user message is sent to `/api/chat` with streaming enabled.
3. Tokens are printed as they arrive, giving a real-time feel identical to Claude's web interface.
4. The full conversation history is maintained for multi-turn context.
