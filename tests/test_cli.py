"""Tests for the CLI argument parser."""

import pytest
from ollama_claude.cli import build_parser


def test_launch_defaults():
    parser = build_parser()
    args = parser.parse_args(["launch"])
    assert args.command == "launch"
    assert args.model == "gemma4"
    assert args.persona == "claude"


def test_launch_custom_model():
    parser = build_parser()
    args = parser.parse_args(["launch", "claude", "--model", "llama3.2"])
    assert args.model == "llama3.2"


def test_launch_custom_host():
    parser = build_parser()
    args = parser.parse_args(["launch", "--host", "http://remote:11434"])
    assert args.host == "http://remote:11434"


def test_no_command_exits(capsys):
    parser = build_parser()
    args = parser.parse_args([])
    assert args.command is None
