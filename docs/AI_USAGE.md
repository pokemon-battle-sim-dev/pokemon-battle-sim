# AI-Assisted Development Disclosure

This document describes how artificial-intelligence tooling was used during the
development of the Pokémon Battle Simulator, and the human-review responsibility
that accompanied it. It is a transparency statement, not a restriction on
contribution.

---

## 1. What AI assistance was used for

AI assistants (primarily code-generation models such as OpenAI Codex and
DeepSeek) were used across several stages of the project:

- **Design discussion** — brainstorming feature scope and validating approaches
  against Pokémon battle mechanics.
- **Boilerplate & scaffolding** — generating repetitive framework code (Pydantic
  schemas, React components, test fixtures).
- **Working through unfamiliar mechanics** — the exact Generation 5+ damage
  formula, type-chart edge cases, and specific move effects.
- **Test authoring** — drafting the extensive test suite that verifies the move
  catalogue and damage calculations.

## 2. Human review responsibility

AI output was never accepted blindly. Every AI-assisted piece of code was:

1. **Reviewed** — read and understood by the maintainer before being merged.
2. **Tested** — run against the full automated suite.
3. **Cross-checked** — verified against official references (Bulbapedia, Smogon)
   and the Smogon reference implementations (see `README.md` §References).

Bugs surfaced during this review process (draining-move heal logic, damage-formula
rounding, forced-switch flow, and a `BattleEvent` response-schema field loss)
were fixed by hand. AI is a productivity tool here; the final correctness and
quality of the project remain the responsibility of its human maintainers.

## 3. AI is not an authority on game rules

Pokémon battle rules are defined by the games themselves and documented by the
community (Bulbapedia, Smogon, Pokémon Showdown). AI suggestions about mechanics
were treated as *hypotheses* to verify, never as sources of truth. Where the AI
and an official reference disagreed, the official reference won.

## 4. Scope

This statement applies to the code and documentation in this repository. It does
not cover the bundled game data (Pokémon names, moves, stats) sourced from the
PokéAPI, nor third-party assets — those are addressed in
[`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

## 5. For contributors

Contributors may use AI tooling, subject to the same standard: review, test, and
verify anything AI-assisted before submitting it. See
[`CONTRIBUTING.md`](../CONTRIBUTING.md) for the full contribution workflow.
