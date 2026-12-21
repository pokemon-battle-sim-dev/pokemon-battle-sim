// Reference-page catalog (S1).
//
// Every destination the reference rail exposes that this simulator does not
// implement yet renders from this static catalog instead of a bare "coming
// soon" placeholder. The catalog is honest about what exists: each page
// declares one of three kinds so a reader can tell a finished local feature
// from a mock.
//
//   readonly  — a static preview of the reference surface (sample cards only)
//   deferred  — an empty-state scaffold: the feature needs a backend/accounts
//   prototype — a small self-contained client feature that actually works
//
// Copy here is fixed English sample data; the UI chrome around it is
// translated through the `reference.*` keys in the i18n catalogs.

export type ReferencePageId =
  | "journeys"
  | "forum"
  | "meta"
  | "tools"
  | "guides"
  | "pokepuzzle"
  | "tierlist"
  | "quiz"
  | "battlesFriends"
  | "library"
  | "gyms";

export type ReferencePageKind = "readonly" | "deferred" | "prototype";

export interface RefCard {
  title: string;
  meta?: string;
  body?: string;
  tags?: string[];
}

export interface RefSection {
  id: string;
  title: string;
  note?: string;
  cards: RefCard[];
}

export interface RefTierRow {
  tier: string;
  entries: string[];
}

export interface RefAction {
  label: string;
  /** Hash route inside this simulator, e.g. `#/types`. */
  to: string;
  primary?: boolean;
}

export interface ReferencePageSpec {
  id: ReferencePageId;
  kind: ReferencePageKind;
  kicker: string;
  title: string;
  lead: string;
  /** One honest sentence about the limits of this preview. */
  statusNote: string;
  sections: RefSection[];
  /** Tier-list style board (only the tier list page uses it). */
  board?: { title: string; note: string; rows: RefTierRow[] };
  actions?: RefAction[];
}

/** Order follows the reference sidebar's PokéData → Games → Community flow. */
export const REFERENCE_PAGES: ReferencePageSpec[] = [
  {
    id: "journeys",
    kind: "readonly",
    kicker: "Trainer path",
    title: "Journeys",
    lead:
      "Six levels of small missions that walk a new trainer from their first saved team to a pair of official wins. Each level hands over a badge when its missions are done.",
    statusNote:
      "Read-only preview: journey progress lives in the reference build's account. This simulator shows the level cards as a sample — nothing here is tracked.",
    sections: [
      {
        id: "levels",
        title: "Sample journey levels",
        note: "Progress figures below are sample data from the reference, not your own.",
        cards: [
          {
            title: "Level 1 · First steps",
            meta: "1 of 4 missions",
            body: "Save a first team, open the Pokédex and give the builder a try.",
            tags: ["Sample", "+40 XP"],
          },
          {
            title: "Level 3 · Finding your team",
            meta: "2 of 5 missions",
            body: "Cover every gap in a team's defensive chart and export it.",
            tags: ["Sample"],
          },
          {
            title: "Level 5 · The Champion's road",
            meta: "0 of 5 missions",
            body: "Beat the daily Champion and take a team into a friend battle.",
            tags: ["Sample"],
          },
          {
            title: "Level 6 · The two Champions",
            meta: "0 of 5 missions",
            body: "The final rung: a full run of missions against the day's best.",
            tags: ["Sample"],
          },
        ],
      },
      {
        id: "rewards",
        title: "What a level gives back",
        cards: [
          {
            title: "A journey badge",
            body: "Each finished level awards one badge for the trainer's badge case.",
          },
          {
            title: "Trainer XP",
            body: "Missions feed the trainer level, which is earned and never spent.",
          },
        ],
      },
    ],
    actions: [
      { label: "Build a team", to: "#/team", primary: true },
      { label: "Open the Pokédex", to: "#/pokedex" },
    ],
  },
  {
    id: "forum",
    kind: "deferred",
    kicker: "Community",
    title: "Forum",
    lead:
      "The reference's Centro Pokémon: a daily diary topic, the usual boards, and replies between trainers.",
    statusNote:
      "Not connected: a forum needs accounts, moderation and a server-side store. This simulator runs locally, so the board stays closed for now.",
    sections: [
      {
        id: "boards",
        title: "What opens with a backend",
        cards: [
          {
            title: "Daily log",
            meta: "46 topics in the reference snapshot",
            body: "One topic per day; puzzle wins and battle stories land there.",
          },
          {
            title: "Boards",
            meta: "General · Teams · Strategy · Feedback",
            body: "Threads with replies, reactions and trainer badges.",
          },
          {
            title: "Mentions and replies",
            body: "Server-side notifications that arrive while a trainer is away.",
          },
        ],
      },
    ],
    actions: [{ label: "Back to Today", to: "#/games", primary: true }],
  },
  {
    id: "meta",
    kind: "readonly",
    kicker: "Competitive",
    title: "Meta & tournaments",
    lead:
      "A snapshot of what the reference build shows for a format: the most-picked Pokémon, their usage and their win rates.",
    statusNote:
      "Static sample snapshot — no live tournament feed is connected. For real type data in this simulator, open the Type Chart.",
    sections: [
      {
        id: "format",
        title: "Format snapshot",
        note: "Sample figures from the reference build's VGC Regulation M-C board.",
        cards: [
          {
            title: "VGC Regulation M-C",
            meta: "Doubles · rated ladder",
            body: "Rating bands: all ratings, 1500+, 1630+ and 1760+.",
          },
          {
            title: "Sneasler",
            meta: "41.4% usage · 48.1% win rate",
            body: "Top of the reference usage board at the time of capture.",
            tags: ["Fighting", "Poison"],
          },
        ],
      },
      {
        id: "views",
        title: "Views in the reference",
        cards: [
          {
            title: "Sorting",
            body: "Usage, win rate, A–Z or by type.",
          },
          {
            title: "Best teams and tournament teams",
            body: "Curated team lists and recent tournament results.",
          },
        ],
      },
    ],
    actions: [
      { label: "Open the Type Chart", to: "#/types", primary: true },
      { label: "Open the Pokédex", to: "#/pokedex" },
    ],
  },
  {
    id: "tools",
    kind: "readonly",
    kicker: "Competitive",
    title: "Tools",
    lead:
      "The calculators and quick references that sit beside a team builder: damage, speed tiers and type coverage.",
    statusNote:
      "Read-only: the Type Chart in this simulator is fully interactive. Damage and speed calculators are listed here as planned, not built.",
    sections: [
      {
        id: "available",
        title: "Ready in this simulator",
        cards: [
          {
            title: "Type chart",
            meta: "Interactive · 18 types",
            body: "Read offence and defence at a glance, with dual-type combinations.",
            tags: ["Available"],
          },
        ],
      },
      {
        id: "planned",
        title: "Shown in the reference, not built here",
        cards: [
          {
            title: "Damage calculator",
            meta: "Singles and doubles",
            body: "Weather, terrain and field effects with stat stages for both sides.",
            tags: ["Planned"],
          },
          {
            title: "Speed tiers",
            meta: "By format",
            body: "Which Pokémon outspeed yours under common spreads.",
            tags: ["Planned"],
          },
        ],
      },
    ],
    actions: [
      { label: "Open the Type Chart", to: "#/types", primary: true },
      { label: "Open Team Builder", to: "#/team" },
    ],
  },
  {
    id: "guides",
    kind: "readonly",
    kicker: "Learn",
    title: "Guides",
    lead:
      "Short, practical write-ups on building a team: from the first six picks to reading tournament data.",
    statusNote:
      "Static article previews — the full guides are not written for this simulator yet. The cards show the reference's four topics.",
    sections: [
      {
        id: "articles",
        title: "Guide topics",
        cards: [
          {
            title: "VGC, step by step",
            meta: "Reading time · 8 min",
            body: "From choosing a restricted lead to your first best-of-three.",
            tags: ["Sample article"],
          },
          {
            title: "Reading tournament data",
            meta: "Reading time · 6 min",
            body: "What usage and win rate can — and cannot — tell you.",
            tags: ["Sample article"],
          },
          {
            title: "Team builders compared",
            meta: "Reading time · 5 min",
            body: "How a builder's coverage view changes the way you pick Pokémon.",
            tags: ["Sample article"],
          },
          {
            title: "The type chart, explained",
            meta: "Reading time · 7 min",
            body: "Why dual types multiply, and how to spot a defensive gap fast.",
            tags: ["Sample article"],
          },
        ],
      },
    ],
    actions: [
      { label: "Open the Type Chart", to: "#/types", primary: true },
      { label: "Open Team Builder", to: "#/team" },
    ],
  },
  {
    id: "pokepuzzle",
    kind: "deferred",
    kicker: "Daily games",
    title: "PokéPuzzle",
    lead:
      "The day's guessing game: one Pokémon for everyone, revealed clue by clue.",
    statusNote:
      "Not connected: a daily puzzle needs a shared calendar and seed server so every trainer gets the same answer at the same moment. No round can be played here.",
    sections: [
      {
        id: "round",
        title: "How a round works in the reference",
        cards: [
          {
            title: "Three clues",
            meta: "Types · Description · Silhouette",
            body: "Each clue can be opened in turn; the silhouette hides the answer last.",
          },
          {
            title: "Eight guesses",
            body: "A guess reports a correct letter position, a misplaced letter and a miss.",
          },
          {
            title: "Three hints",
            body: "Hints reveal a letter, for a small daily cost.",
          },
        ],
      },
    ],
    actions: [
      { label: "Back to Today", to: "#/games", primary: true },
      { label: "Open the Pokédex", to: "#/pokedex" },
    ],
  },
  {
    id: "tierlist",
    kind: "readonly",
    kicker: "Daily games",
    title: "Tier list",
    lead:
      "Arrange a pool of Pokémon into S-to-D tiers, then share the board as an image.",
    statusNote:
      "Preview only: the sample below is a static, pre-ranked board drawn from the local Pokédex. Drag-and-drop editing and image export are not built.",
    sections: [
      {
        id: "pool",
        title: "In the reference",
        cards: [
          {
            title: "Tier themes",
            meta: "Starters · Favourite of each type · Box legendaries",
            body: "A daily theme, plus a free pool you pick from the Pokédex.",
          },
          {
            title: "Share the board",
            meta: "Image · Link · Post",
            body: "Export as an image or post it to the daily log.",
          },
        ],
      },
    ],
    board: {
      title: "Sample board · Static preview",
      note: "A fixed example, not a meta verdict.",
      rows: [
        { tier: "S", entries: ["Mewtwo", "Rayquaza"] },
        { tier: "A", entries: ["Garchomp", "Dragonite", "Metagross"] },
        { tier: "B", entries: ["Tyranitar", "Salamence"] },
        { tier: "C", entries: ["Snorlax", "Gyarados"] },
        { tier: "D", entries: ["Pikachu"] },
      ],
    },
    actions: [
      { label: "Back to Today", to: "#/games", primary: true },
      { label: "Open the Pokédex", to: "#/pokedex" },
    ],
  },
  {
    id: "quiz",
    kind: "prototype",
    kicker: "Daily games",
    title: "Quiz",
    lead:
      "Name the Pokémon from its Pokédex entry and type. Five questions, one sitting, no sign-in.",
    statusNote:
      "Local prototype: a short five-question run with sample Gen 1 entries below. Scores stay in this tab and are not saved.",
    sections: [],
  },
  {
    id: "battlesFriends",
    kind: "readonly",
    kicker: "Play together",
    title: "Battles & friends",
    lead:
      "Async battles, a friends list, and the activity feed that tells you who played what today.",
    statusNote:
      "Local-only preview: friend lists and async invites need accounts and a server. Battles you can play right now live under Local Battle and PvP.",
    sections: [
      {
        id: "reference",
        title: "What the reference keeps here",
        cards: [
          {
            title: "Activity",
            meta: "Today · Friends",
            body: "Puzzle solves, quiz scores and challenge results from friends.",
          },
          {
            title: "Friends and requests",
            body: "Find trainers, send a request and accept the ones that come in.",
          },
          {
            title: "Battles",
            body: "Open invites and past games, resolved a round at a time.",
          },
        ],
      },
    ],
    actions: [
      { label: "Play a local battle", to: "#/battle", primary: true },
      { label: "Open PvP", to: "#/pvp" },
      { label: "Daily Challenge", to: "#/daily-challenge" },
    ],
  },
  {
    id: "library",
    kind: "readonly",
    kicker: "PokéData",
    title: "Library",
    lead:
      "Moves, abilities and items in one browsable reference — the facts a team builder reaches for mid-draft.",
    statusNote:
      "Sample snapshot: this simulator has no moves, abilities or items browser yet. The rows below are static preview entries, not a live dataset.",
    sections: [
      {
        id: "moves",
        title: "Moves · sample",
        cards: [
          {
            title: "Thunderbolt",
            meta: "Electric · Special · 90 power · 100% acc · 15 PP",
            tags: ["Sample"],
          },
          {
            title: "Earthquake",
            meta: "Ground · Physical · 100 power · 100% acc · 10 PP",
            tags: ["Sample"],
          },
          {
            title: "Swords Dance",
            meta: "Normal · Status · 20 PP",
            body: "Raises the user's Attack by two stages.",
            tags: ["Sample"],
          },
          {
            title: "Protect",
            meta: "Normal · Status · 10 PP",
            body: "Blocks most moves for the turn.",
            tags: ["Sample"],
          },
        ],
      },
      {
        id: "abilities-items",
        title: "Abilities and items · sample",
        cards: [
          {
            title: "Levitate",
            meta: "Ability",
            body: "Gives immunity to Ground-type moves.",
            tags: ["Sample"],
          },
          {
            title: "Intimidate",
            meta: "Ability",
            body: "Lowers the opposing side's Attack on entry.",
            tags: ["Sample"],
          },
          {
            title: "Leftovers",
            meta: "Item",
            body: "Restores a little HP every turn.",
            tags: ["Sample"],
          },
        ],
      },
    ],
    actions: [
      { label: "Open the Pokédex", to: "#/pokedex", primary: true },
      { label: "Open the Type Chart", to: "#/types" },
    ],
  },
  {
    id: "gyms",
    kind: "readonly",
    kicker: "PokéData",
    title: "Gyms",
    lead:
      "Kanto's eight gym leaders and the Pokémon League in challenge order, with the badge each one hands over.",
    statusNote:
      "Read-only preview: gym progress is not tracked in this simulator. The list follows the reference's Kanto Red / Blue order and shows sample teams.",
    sections: [
      {
        id: "leaders",
        title: "Kanto gyms · sample",
        note: "Leaders in reference order. Levels are the reference's sample teams.",
        cards: [
          {
            title: "1 · Brock",
            meta: "Pewter City · Boulder Badge · Rock",
            body: "Geodude Lv 12 · Onix Lv 14",
            tags: ["Sample"],
          },
          {
            title: "2 · Misty",
            meta: "Cerulean City · Cascade Badge · Water",
            tags: ["Sample"],
          },
          {
            title: "3 · Lt. Surge",
            meta: "Vermilion City · Thunder Badge · Electric",
            tags: ["Sample"],
          },
          {
            title: "4 · Erika",
            meta: "Celadon City · Rainbow Badge · Grass",
            tags: ["Sample"],
          },
          {
            title: "5 · Koga",
            meta: "Fuchsia City · Soul Badge · Poison",
            tags: ["Sample"],
          },
          {
            title: "6 · Sabrina",
            meta: "Saffron City · Marsh Badge · Psychic",
            tags: ["Sample"],
          },
          {
            title: "7 · Blaine",
            meta: "Cinnabar Island · Volcano Badge · Fire",
            tags: ["Sample"],
          },
          {
            title: "8 · Giovanni",
            meta: "Viridian City · Earth Badge · Ground",
            tags: ["Sample"],
          },
        ],
      },
      {
        id: "league",
        title: "Pokémon League · sample",
        cards: [
          { title: "Lorelei", meta: "Elite Four · Ice", tags: ["Sample"] },
          { title: "Bruno", meta: "Elite Four · Fighting", tags: ["Sample"] },
          { title: "Agatha", meta: "Elite Four · Ghost", tags: ["Sample"] },
          { title: "Lance", meta: "Elite Four · Dragon", tags: ["Sample"] },
          { title: "Blue", meta: "Champion · Lv 65", tags: ["Sample"] },
        ],
      },
    ],
    actions: [
      { label: "Build a team", to: "#/team", primary: true },
      { label: "Open the Type Chart", to: "#/types" },
    ],
  },
];

export const REFERENCE_PAGE_IDS: ReferencePageId[] = REFERENCE_PAGES.map((page) => page.id);

export function isReferencePageId(value: string | null | undefined): value is ReferencePageId {
  return value != null && REFERENCE_PAGE_IDS.includes(value as ReferencePageId);
}

export function getReferencePage(id: string | null | undefined): ReferencePageSpec | null {
  if (!isReferencePageId(id)) return null;
  return REFERENCE_PAGES.find((page) => page.id === id) ?? null;
}

/** Maps a page kind to its translated badge label key. */
export const REFERENCE_KIND_KEYS: Record<ReferencePageKind, string> = {
  readonly: "reference.kindReadonly",
  deferred: "reference.kindDeferred",
  prototype: "reference.kindPrototype",
};
