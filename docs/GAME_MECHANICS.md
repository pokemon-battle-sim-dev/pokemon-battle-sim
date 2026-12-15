# Game Mechanics

This document describes the battle rules the Pokémon Battle Simulator implements
and, equally important, **how complete that implementation is**. It distinguishes
four concepts that are easy to conflate:

| Concept | Meaning |
|---|---|
| **Move catalog coverage** | how many moves the engine *knows about* |
| **Implementation coverage** | how many of those moves have *real behaviour* (no silent no-ops) |
| **Test coverage** | how much of that behaviour is *verified by automated tests* |
| **Known limitations** | condition-dependent branches that are *not yet specially tested* |

---

## 1. Rules baseline

The simulator targets **Generations 1–5** battle mechanics, with the **Generation
5+** damage formula and an 18-type chart that includes Fairy. It is a
single-player, party-based **Singles** format:

- The player builds a party of **1–6** Pokémon.
- The opponent fields a randomly generated party of the same size.
- Both sides battle one Pokémon at a time and auto-switch to the next member when
  one faints.
- The player chooses a move each turn; the opponent picks randomly.

> Moves that only make sense in double battles (for example `Ally Switch`) fail
> gracefully in the single-battle format.

---

## 2. Turn structure

Each turn resolves in the engine as a single ordered sequence:

1. **Priority** — higher-priority moves (and Trick Room's reversed order) are
   applied first; otherwise order is by **effective Speed**.
2. **Accuracy check** — a move can miss.
3. **Effect resolution** — damage, status, or stat changes are applied.
4. **End-of-turn effects** — residual damage, weather/terrain/screens, and
   delayed effects are applied.
5. **Knockout / forced switch** — a fainted Pokémon triggers a switch-in.

The engine returns the **entire turn as an ordered event list**, so the
frontend's "normal" speed is a pure *playback* of those events — it never
re-simulates, and the two cannot disagree on the outcome.

---

## 3. Damage formula

Damage follows the official **Generation 5+** formula with **per-step floor
rounding**:

```
Damage = floor(floor(floor(floor(2 × Level / 5 + 2) × Power × A / D) / 50) × Modifier)
```

where `A` / `D` are the attacking / defending stat after stat stages, and the
`Modifier` composes:

- **STAB** (Same-Type Attack Bonus, ×1.5)
- **Type effectiveness** (×0, ×0.25, ×0.5, ×1, ×2, ×4 from the 18-type chart)
- **Critical hit** (×1.5)
- **Random factor** (uniform 85–100%)
- **Weather** and **terrain** modifiers where relevant

---

## 4. Type effectiveness

The full **18-type** chart (Normal, Fire, Water, Electric, Grass, Ice, Fighting,
Poison, Ground, Flying, Psychic, Bug, Rock, Ghost, Dragon, Dark, Steel, Fairy)
is implemented and verified to match the official chart exactly, including
Fairy.

---

## 5. Status conditions

| Status | Effect |
|---|---|
| Burn | 1/16 residual damage each turn; halves physical attack |
| Poison | 1/8 residual damage each turn |
| Paralysis | speed halved; chance to skip the turn |
| Sleep | cannot act for a duration |
| Freeze | cannot act until thawed |
| Confusion | chance to hit itself; 2–5 turns |
| Flinch | skips the turn when triggered |

Volatile statuses (e.g. confusion above, plus traps, Leech Seed, Perish Song,
Yawn, and similar) are tracked as **volatile status snapshots** on the battle
event stream.

---

## 6. Stat stages

Stat stages range from **−6 to +6** and apply the official multipliers to the
relevant stat (e.g. ×2 at +2, ×0.5 at −2) for both damage and accuracy.

---

## 7. Abilities

A subset of abilities is implemented, including:

- **Levitate** — ground immunity
- **Blaze / Torrent / Overgrow / Swarm** — same-type move boost at low HP
- **Transform** (Ditto) — copies the target's form for the rest of the battle

Ability *interactions* with specific moves (e.g. `Skill Swap`, `Worry Seed`,
`Role Play`) are among the condition-dependent branches noted in §10.

---

## 8. Move mechanics

- **PP tracking** — moves consume PP; at 0 PP the Pokémon uses **Struggle**.
- **Field effects** — entry hazards (`Spikes`, `Stealth Rock`, `Sticky Web`,
  `Toxic Spikes`) and their removal (`Rapid Spin`, `Defog`), `Court Change`,
  `Magnet Rise`.
- **Weather** — `Rain`, `Sun`, `Sandstorm`, `Hail`, `Snow` (and
  `Chilly Reception` → snow) with their damage/accuracy/type modifiers.
- **Terrain** — `Electric`, `Grassy`, `Misty`, and `Psychic` terrain with their
  setup, boost/reduction, sleep-prevention and recovery effects.
- **Transform** — Ditto's `Transform` copies the target's form (name stays
  "Ditto", sprite renders the copied species via a `species` vs `name` split).

---

## 9. Move catalog & implementation coverage

The local PokéAPI exposes **937** moves, and the engine has a manifest for every
one of them (`move_categories/*.json`). The engine implements real behaviour for
each move so that it produces an **observable effect** (an HP change, a status
condition, a stat-stage change, or a volatile state) rather than silently doing
nothing.

> **"937 moves" is a catalog/implementation figure, not a claim of full
> competitive-grade fidelity for every move.** It means the moves are indexed
> and each resolves to a real effect; see §10 for what is *not yet specially
> verified*.

---

## 10. Test coverage & known limitations

The automated suite verifies, for every implemented move:

- that it produces an observable change (HP, status, stat stages, or volatile state);
- that its damage follows the Gen 5+ formula (flooring, STAB, effectiveness,
  crits, stat-stage multipliers);
- that status durations and residual damage are correct (burn 1/16, poison 1/8,
  confusion 2–5 turns, trap 4–5 turns, Perish Song 3 turns, Yawn 1 turn, and the
  sleep/freeze/paralysis probabilities);
- that the 18-type effectiveness chart matches the official chart exactly.

**Known limitations (not a "list of unsupported features"):** 64 moves implement
logic that depends on abilities, held items, or field conditions
(weather/terrain/entry hazards/screens), but their behaviour *under those
specific conditions* has **not yet been verified by dedicated tests**:

- **Held-item interactions (20)** — acrobatics, belch, bestow, bug-bite,
  corrosive-gas, covet, embargo, fling, incinerate, knock-off, magic-room,
  natural-gift, pluck, poltergeist, recycle, stuff-cheeks, switcheroo, teatime,
  thief, trick
- **Ability interactions (8)** — core-enforcer, doodle, entrainment, gastro-acid,
  role-play, simple-beam, skill-swap, worry-seed
- **Field / weather / terrain (36)** — aurora-veil, blizzard, court-change,
  defog, electric-terrain, grassy-terrain, gravity, hail, hurricane, light-screen,
  magnet-rise, mist, misty-terrain, moonlight, morning-sun, nature-power,
  psychic-terrain, rain-dance, rapid-spin, reflect, safeguard, sandstorm,
  shadow-sky, shore-up, solar-beam, spikes, stealth-rock, sticky-web, sunny-day,
  synthesis, tailwind, thunder, toxic-spikes, trick-room, weather-ball,
  wonder-room

These 64 moves still resolve correctly in their base form (and are covered by the
general move sweep); only their condition-dependent branches are outside the
current test scope.
