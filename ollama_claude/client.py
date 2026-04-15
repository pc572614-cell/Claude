"""Ollama API client for streaming chat completions."""

import json
import urllib.request
import urllib.error
from typing import Generator


DEFAULT_HOST = "http://localhost:11434"


class OllamaClient:
    def __init__(self, host: str = DEFAULT_HOST):
        self.host = host.rstrip("/")

    def chat_stream(
        self,
        model: str,
        messages: list[dict],
        system: str | None = None,
    ) -> Generator[str, None, None]:
        """Stream chat response tokens from ollama."""
        payload: dict = {
            "model": model,
            "messages": messages,
            "stream": True,
        }
        if system:
            payload["system"] = system

        data = json.dumps(payload).encode()
        req = urllib.request.Request(
            f"{self.host}/api/chat",
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req) as resp:
                for raw_line in resp:
                    line = raw_line.decode().strip()
                    if not line:
                        continue
                    chunk = json.loads(line)
                    content = chunk.get("message", {}).get("content", "")
                    if content:
                        yield content
                    if chunk.get("done"):
                        break
        except urllib.error.URLError as exc:
            raise ConnectionError(
                f"Cannot reach ollama at {self.host}. "
                "Make sure ollama is running (`ollama serve`)."
            ) from exc

    def list_models(self) -> list[str]:
        """Return names of locally available models."""
        req = urllib.request.Request(f"{self.host}/api/tags", method="GET")
        try:
            with urllib.request.urlopen(req) as resp:
                data = json.loads(resp.read())
            return [m["name"] for m in data.get("models", [])]
        except urllib.error.URLError as exc:
            raise ConnectionError(
                f"Cannot reach ollama at {self.host}. "
                "Make sure ollama is running (`ollama serve`)."
            ) from exc

    def model_exists(self, model: str) -> bool:
        available = self.list_models()
        # Accept both "gemma4" and "gemma4:latest" style names.
        return any(m == model or m.split(":")[0] == model for m in available)
