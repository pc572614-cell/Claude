"""Tests for OllamaClient (mocked HTTP)."""

import json
from unittest.mock import MagicMock, patch

import pytest

from ollama_claude.client import OllamaClient


TAGS_RESPONSE = json.dumps(
    {"models": [{"name": "gemma4:latest"}, {"name": "llama3.2:latest"}]}
).encode()


def _make_mock_resp(lines: list[bytes]):
    """Build a mock response that iterates over `lines`."""
    mock = MagicMock()
    mock.__enter__ = lambda s: s
    mock.__exit__ = MagicMock(return_value=False)
    mock.__iter__ = lambda s: iter(lines)
    mock.read = lambda: TAGS_RESPONSE
    return mock


class TestModelExists:
    def test_exact_match(self):
        client = OllamaClient()
        with patch("urllib.request.urlopen") as mock_open:
            mock_open.return_value = _make_mock_resp([])
            mock_open.return_value.read = lambda: TAGS_RESPONSE
            mock_open.return_value.__enter__ = lambda s: s
            mock_open.return_value.__exit__ = MagicMock(return_value=False)
            assert client.model_exists("gemma4")

    def test_missing_model(self):
        client = OllamaClient()
        with patch("urllib.request.urlopen") as mock_open:
            mock_open.return_value = _make_mock_resp([])
            mock_open.return_value.read = lambda: TAGS_RESPONSE
            mock_open.return_value.__enter__ = lambda s: s
            mock_open.return_value.__exit__ = MagicMock(return_value=False)
            assert not client.model_exists("mistral")


class TestChatStream:
    def test_yields_tokens(self):
        chunks = [
            json.dumps({"message": {"content": "Hello"}, "done": False}).encode(),
            json.dumps({"message": {"content": " world"}, "done": True}).encode(),
        ]
        client = OllamaClient()
        with patch("urllib.request.urlopen") as mock_open:
            mock_resp = _make_mock_resp(chunks)
            mock_open.return_value = mock_resp
            tokens = list(client.chat_stream("gemma4", [{"role": "user", "content": "hi"}]))
        assert tokens == ["Hello", " world"]
