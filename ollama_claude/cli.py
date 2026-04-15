"""CLI entry point: ollama launch claude --model <model>"""

import argparse
import sys

from . import __version__
from .client import DEFAULT_HOST
from .session import run_session


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="ollama",
        description="ollama-claude: Claude-like chat backed by a local ollama model.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")

    subparsers = parser.add_subparsers(dest="command", metavar="<command>")

    # `ollama launch claude --model gemma4`
    launch = subparsers.add_parser("launch", help="Launch an interactive session.")
    launch.add_argument(
        "persona",
        nargs="?",
        default="claude",
        metavar="persona",
        help='Session persona label (default: "claude")',
    )
    launch.add_argument(
        "--model",
        "-m",
        default="gemma4",
        metavar="MODEL",
        help="ollama model to use (default: gemma4)",
    )
    launch.add_argument(
        "--host",
        default=DEFAULT_HOST,
        metavar="URL",
        help=f"ollama server URL (default: {DEFAULT_HOST})",
    )

    return parser


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()

    if args.command is None:
        parser.print_help()
        sys.exit(0)

    if args.command == "launch":
        run_session(model=args.model, host=args.host)
    else:
        parser.print_help()
        sys.exit(1)


if __name__ == "__main__":
    main()
