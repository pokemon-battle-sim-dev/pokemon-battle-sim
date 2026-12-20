#!/usr/bin/env python3
"""Zero-dependency repository code metrics & effective SLOC reporter.

Measures files, total lines, blank lines, comment lines, and effective code
lines (SLOC) across source, tests, scripts, workflows, and documentation,
excluding generated assets, lockfiles, and build outputs.

Usage:
  python scripts/code_metrics.py --tag v1.0.1 --md-out code-metrics.md --json-out code-metrics.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

EXCLUDE_DIRS = {
    ".git",
    "node_modules",
    "dist",
    "build",
    "__pycache__",
    ".pytest_cache",
    ".venv",
    "venv",
    "coverage",
    "screenshots",
    "audit_shots",
    "logs",
}

EXCLUDE_PREFIXES = (
    "frontend/public/pokemon_",
    "frontend/public/data/",
    "docs/assets/",
)

EXCLUDE_FILES = {
    "frontend/package-lock.json",
    "deploy/monolith/pokemon_data.sql.gz",
    "deploy/monolith/pokemon_data.sha256",
}

LANG_BY_EXT = {
    ".py": ("Python", "#", ("'''", '"""')),
    ".ts": ("TypeScript", "//", ("/*", "*/")),
    ".tsx": ("TSX / React", "//", ("/*", "*/")),
    ".js": ("JavaScript", "//", ("/*", "*/")),
    ".mjs": ("JavaScript", "//", ("/*", "*/")),
    ".css": ("CSS", None, ("/*", "*/")),
    ".html": ("HTML", None, ("<!--", "-->")),
    ".yml": ("YAML", "#", None),
    ".yaml": ("YAML", "#", None),
    ".sh": ("Shell", "#", None),
    ".ps1": ("PowerShell", "#", ("<#", "#>")),
    ".md": ("Markdown", None, None),
    ".json": ("JSON", None, None),
}

CODE_LANGS = {
    "Python",
    "TypeScript",
    "TSX / React",
    "JavaScript",
    "CSS",
    "HTML",
    "Shell",
    "PowerShell",
}


def is_test_path(rel_posix: str) -> bool:
    parts = rel_posix.split("/")
    name = parts[-1]
    return (
        "tests" in parts
        or name.endswith(".test.ts")
        or name.endswith(".test.tsx")
        or name.startswith("test_")
    )


def count_file(path: Path, single_comment: str | None, block_comment: tuple[str, str] | None):
    total = blank = comment = code = 0
    in_block = False
    block_end = ""

    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return 0, 0, 0, 0

    for raw in text.splitlines():
        total += 1
        line = raw.strip()
        if not line:
            blank += 1
            continue

        if in_block:
            comment += 1
            if block_end in line:
                in_block = False
            continue

        if single_comment and line.startswith(single_comment):
            comment += 1
            continue

        if block_comment:
            start, end = block_comment
            if start == end:
                if line.startswith(start):
                    comment += 1
                    if line.count(start) == 1:
                        in_block = True
                        block_end = end
                    continue
            elif line.startswith(start):
                comment += 1
                if end not in line[len(start):]:
                    in_block = True
                    block_end = end
                continue

        code += 1

    return total, blank, comment, code


def scan_repo(root: Path) -> dict:
    by_lang: dict[str, dict[str, int]] = defaultdict(
        lambda: {"files": 0, "total": 0, "blank": 0, "comment": 0, "code": 0}
    )
    buckets = {
        "app_code": {"files": 0, "total": 0, "code": 0},
        "test_code": {"files": 0, "total": 0, "code": 0},
        "docs_config": {"files": 0, "total": 0, "code": 0},
    }

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in EXCLUDE_DIRS)
        for fname in sorted(filenames):
            fpath = Path(dirpath) / fname
            rel_posix = fpath.relative_to(root).as_posix()
            if rel_posix in EXCLUDE_FILES or any(rel_posix.startswith(p) for p in EXCLUDE_PREFIXES):
                continue
            spec = LANG_BY_EXT.get(fpath.suffix.lower())
            if not spec:
                continue
            lang, single, block = spec
            total, blank, comment, code = count_file(fpath, single, block)
            row = by_lang[lang]
            row["files"] += 1
            row["total"] += total
            row["blank"] += blank
            row["comment"] += comment
            row["code"] += code

            if lang in CODE_LANGS:
                bucket_key = "test_code" if is_test_path(rel_posix) else "app_code"
            else:
                bucket_key = "docs_config"
            buckets[bucket_key]["files"] += 1
            buckets[bucket_key]["total"] += total
            buckets[bucket_key]["code"] += code

    ordered_langs = sorted(by_lang.items(), key=lambda kv: (-kv[1]["code"], kv[0]))
    grand = {
        k: sum(v[k] for v in by_lang.values())
        for k in ("files", "total", "blank", "comment", "code")
    }
    return {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "grand_total": grand,
        "buckets": buckets,
        "languages": [{"language": name, **vals} for name, vals in ordered_langs],
    }


def render_markdown(report: dict, tag: str | None) -> str:
    title = f"Code Metrics Report ({tag})" if tag else "Code Metrics Report"
    gt = report["grand_total"]
    b = report["buckets"]
    eff_pct = (gt["code"] / max(1, gt["total"])) * 100
    lines = [
        f"## {title}",
        "",
        f"- **Generated (UTC)**: `{report['generated_at']}`",
        f"- **Total Files**: **{gt['files']}** | **Total Lines**: **{gt['total']:,}** | **Effective Code Lines (SLOC)**: **{gt['code']:,}** ({eff_pct:.1f}%)",
        f"- **Application Code SLOC**: **{b['app_code']['code']:,}** ({b['app_code']['files']} files) | **Test Code SLOC**: **{b['test_code']['code']:,}** ({b['test_code']['files']} files) | **Docs & Config**: **{b['docs_config']['code']:,}** ({b['docs_config']['files']} files)",
        "",
        "| Language | Files | Total Lines | Effective SLOC | Comments | Blank |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for row in report["languages"]:
        lines.append(
            f"| {row['language']} | {row['files']} | {row['total']:,} | {row['code']:,} | {row['comment']:,} | {row['blank']:,} |"
        )
    lines.append(
        f"| **Total** | **{gt['files']}** | **{gt['total']:,}** | **{gt['code']:,}** | **{gt['comment']:,}** | **{gt['blank']:,}** |"
    )
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Measure repository total lines & effective SLOC.")
    parser.add_argument("--root", default=".", help="Repository root path")
    parser.add_argument("--tag", default=None, help="Release tag label (e.g. v1.0.1)")
    parser.add_argument("--json-out", default=None, help="Write JSON report to path")
    parser.add_argument("--md-out", default=None, help="Write Markdown report to path")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    report = scan_repo(root)
    if args.tag:
        report["tag"] = args.tag
    md = render_markdown(report, args.tag)

    if args.json_out:
        out_p = Path(args.json_out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(report, indent=2), encoding="utf-8")
    if args.md_out:
        out_p = Path(args.md_out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(md, encoding="utf-8")

    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as sf:
            sf.write(md + "\n")

    print(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
