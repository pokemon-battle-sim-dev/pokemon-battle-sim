"""Insert missing English docstrings into test functions across ``tests/``.

This is a one-shot maintenance utility. It parses every Python file under
``tests/``, finds functions (and async functions) that lack a docstring, and
inserts a generated one-line docstring derived from the function name. The
generated text is intentionally simple and mechanical; it exists to satisfy
the project's documentation standard rather than to add novel information.

Usage:
    python scripts/add_test_docstrings.py
"""

from __future__ import annotations

import ast
import glob
import os
import re

# Directory that holds the test suite, relative to the project root.
TESTS_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tests")

# ---------------------------------------------------------------------------
# Docstring generation
# ---------------------------------------------------------------------------

_FIXED_DOCSTRINGS = {
    "setUp": "Prepare a fresh state before each test case.",
    "setUpClass": "Load shared fixtures once for the entire test class.",
    "tearDown": "Clean up resources after each test case.",
    "tearDownClass": "Clean up class-level resources after the test class runs.",
    "make_pokemon": "Build a battle-ready Pokémon fixture for the test.",
    "make_move": "Build a move fixture with the given parameters.",
    "attack": "Resolve one attack and return the updated HP and battle log.",
    "damage": "Compute damage under deterministic random values.",
    "parsed": "Parse and return the move metadata from PokéAPI data.",
    "_load": "Fetch a single move's raw JSON from the local PokéAPI.",
    "_snapshot": "Capture a normalized snapshot of a Pokémon's observable state.",
}

# Test methods that map to a hand-written sentence instead of the generic
# name-based description. Kept explicit because their names are ambiguous.
_SPECIAL_TESTS = {
    "test_every_indexed_move_parses_and_executes": (
        "Ensure every indexed move parses and executes without error."
    ),
}


def _unittest_name_to_sentence(name: str) -> str:
    """Convert a ``test_`` method name into a readable English sentence."""
    body = name[len("test_"):]
    # Insert spaces before CamelCase boundaries and replace separators.
    body = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", body)
    words = [w for w in re.split(r"[_\s]+", body.lower()) if w]

    # Common abbreviations to keep the sentence natural.
    replacements = {
        "hp": "HP",
        "pp": "PP",
        "ko": "KO",
        "ohko": "OHKO",
        "stab": "STAB",
        "z move": "Z-Move",
        "z moves": "Z-Moves",
    }
    words = [replacements.get(w, w) for w in words]

    sentence = " ".join(words)
    sentence = sentence[0].upper() + sentence[1:] if sentence else sentence
    return f"{sentence}."


def _docstring_for(node: ast.FunctionDef) -> str:
    """Return the docstring text to attach to ``node``."""
    name = node.name
    if name in _FIXED_DOCSTRINGS:
        return _FIXED_DOCSTRINGS[name]
    if name in _SPECIAL_TESTS:
        return _SPECIAL_TESTS[name]
    if name.startswith("test_"):
        return _unittest_name_to_sentence(name)
    # Any other helper function gets a minimal, honest docstring.
    return f"Helper for {name.replace('_', ' ')} used by the tests."


# ---------------------------------------------------------------------------
# Insertion
# ---------------------------------------------------------------------------

def _quote(text: str) -> str:
    """Wrap ``text`` in a short triple-quoted docstring on a single line."""
    return f'"""{text}"""'


def _insert_docstrings(source: str) -> str:
    """Return ``source`` with docstrings inserted into bare functions."""
    tree = ast.parse(source)
    # Locate every function whose body starts without a docstring.
    missing = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if ast.get_docstring(node, clean=False) is None:
                missing.append(node)

    if not missing:
        return source

    # Process functions bottom-up so earlier line offsets stay valid.
    lines = source.splitlines()
    for node in sorted(missing, key=lambda n: n.lineno, reverse=True):
        text = _docstring_for(node)
        # Determine indentation from the first statement in the body.
        body = node.body
        indent = ""
        if body:
            first = body[0]
            col = getattr(first, "col_offset", 0)
            indent = " " * col
        else:
            indent = " " * (node.col_offset + 4)
        doc_line = f"{indent}{_quote(text)}"
        # Insert before the first statement of the function body.
        insert_at = body[0].lineno - 1 if body else node.lineno
        lines.insert(insert_at, doc_line)

    return "\n".join(lines) + ("\n" if source.endswith("\n") else "")


def main() -> None:
    """Run the docstring insertion pass over every test file under ``tests/``."""
    files = sorted(glob.glob(os.path.join(TESTS_DIR, "**", "*.py"), recursive=True))
    changed = 0
    for path in files:
        if "__pycache__" in path:
            continue
        with open(path, encoding="utf-8") as handle:
            source = handle.read()
        updated = _insert_docstrings(source)
        if updated != source:
            with open(path, "w", encoding="utf-8") as handle:
                handle.write(updated)
            changed += 1
            print(f"updated: {os.path.relpath(path, TESTS_DIR)}")
    print(f"done: {changed} file(s) modified")


if __name__ == "__main__":
    main()
