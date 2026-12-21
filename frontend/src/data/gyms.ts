// Kanto gym ladder — the eight Red / Blue gym leaders plus the Pokémon League
// (Elite Four and Champion), in challenge order.
//
// Static data transcribed from the reference's public gym dataset
// (pokemonTeamBuilder-ref/public/data/gym-leaders.json, game "red-blue",
// source pokemondb.net/red-blue/gymleaders-elitefour). Names, levels and
// teams are the original Red / Blue values; nothing here is generated.
// `species` is the slug used to resolve types and sprites in the local catalog.

export type GymTier = "gym" | "elite" | "champion";

export interface GymTeamMember {
  name: string;
  level: number;
  species: string;
}

export interface GymLeader {
  id: string;
  /** 1-8 are gyms, 9-12 the Elite Four, 13 the Champion. */
  order: number;
  name: string;
  /** The leader's speciality type, as a lowercase catalog type name. */
  type: string;
  gym: string;
  city: string;
  badge: string | null;
  aceLevel: number;
  team: GymTeamMember[];
}

export const KANTO_GAME = {
  key: "red-blue",
  label: "Red / Blue",
  region: "Kanto",
  source: "pokemondb.net/red-blue/gymleaders-elitefour"
} as const;

export const KANTO_LEADERS: GymLeader[] = [
  {
    id: "brock",
    order: 1,
    name: "Brock",
    type: "rock",
    gym: "Pewter Gym",
    city: "Pewter City",
    badge: "Boulder Badge",
    aceLevel: 14,
    team: [
      { name: "Geodude", level: 12, species: "geodude" },
      { name: "Onix", level: 14, species: "onix" },
    ]
  },
  {
    id: "misty",
    order: 2,
    name: "Misty",
    type: "water",
    gym: "Cerulean Gym",
    city: "Cerulean City",
    badge: "Cascade Badge",
    aceLevel: 21,
    team: [
      { name: "Staryu", level: 18, species: "staryu" },
      { name: "Starmie", level: 21, species: "starmie" },
    ]
  },
  {
    id: "lt-surge",
    order: 3,
    name: "Lt. Surge",
    type: "electric",
    gym: "Vermilion Gym",
    city: "Vermilion City",
    badge: "Thunder Badge",
    aceLevel: 24,
    team: [
      { name: "Voltorb", level: 21, species: "voltorb" },
      { name: "Pikachu", level: 18, species: "pikachu" },
      { name: "Raichu", level: 24, species: "raichu" },
    ]
  },
  {
    id: "erika",
    order: 4,
    name: "Erika",
    type: "grass",
    gym: "Celadon Gym",
    city: "Celadon City",
    badge: "Rainbow Badge",
    aceLevel: 29,
    team: [
      { name: "Tangela", level: 24, species: "tangela" },
      { name: "Victreebel", level: 29, species: "victreebel" },
      { name: "Vileplume", level: 29, species: "vileplume" },
    ]
  },
  {
    id: "koga",
    order: 5,
    name: "Koga",
    type: "poison",
    gym: "Fuchsia Gym",
    city: "Fuchsia City",
    badge: "Soul Badge",
    aceLevel: 43,
    team: [
      { name: "Koffing", level: 37, species: "koffing" },
      { name: "Koffing", level: 37, species: "koffing" },
      { name: "Muk", level: 39, species: "muk" },
      { name: "Weezing", level: 43, species: "weezing" },
    ]
  },
  {
    id: "sabrina",
    order: 6,
    name: "Sabrina",
    type: "psychic",
    gym: "Saffron Gym",
    city: "Saffron City",
    badge: "Marsh Badge",
    aceLevel: 43,
    team: [
      { name: "Mr. Mime", level: 37, species: "mr-mime" },
      { name: "Kadabra", level: 38, species: "kadabra" },
      { name: "Venomoth", level: 38, species: "venomoth" },
      { name: "Alakazam", level: 43, species: "alakazam" },
    ]
  },
  {
    id: "blaine",
    order: 7,
    name: "Blaine",
    type: "fire",
    gym: "Cinnabar Gym",
    city: "Cinnabar Island",
    badge: "Volcano Badge",
    aceLevel: 47,
    team: [
      { name: "Ponyta", level: 40, species: "ponyta" },
      { name: "Growlithe", level: 42, species: "growlithe" },
      { name: "Rapidash", level: 42, species: "rapidash" },
      { name: "Arcanine", level: 47, species: "arcanine" },
    ]
  },
  {
    id: "giovanni",
    order: 8,
    name: "Giovanni",
    type: "ground",
    gym: "Viridian Gym",
    city: "Viridian City",
    badge: "Earth Badge",
    aceLevel: 50,
    team: [
      { name: "Dugtrio", level: 42, species: "dugtrio" },
      { name: "Nidoqueen", level: 44, species: "nidoqueen" },
      { name: "Nidoking", level: 45, species: "nidoking" },
      { name: "Rhyhorn", level: 45, species: "rhyhorn" },
      { name: "Rhydon", level: 50, species: "rhydon" },
    ]
  },
  {
    id: "lorelei",
    order: 9,
    name: "Lorelei",
    type: "ice",
    gym: "Elite Four",
    city: "Indigo Plateau",
    badge: null,
    aceLevel: 56,
    team: [
      { name: "Dewgong", level: 54, species: "dewgong" },
      { name: "Cloyster", level: 53, species: "cloyster" },
      { name: "Slowbro", level: 54, species: "slowbro" },
      { name: "Jynx", level: 56, species: "jynx" },
      { name: "Lapras", level: 56, species: "lapras" },
    ]
  },
  {
    id: "bruno",
    order: 10,
    name: "Bruno",
    type: "fighting",
    gym: "Elite Four",
    city: "Indigo Plateau",
    badge: null,
    aceLevel: 58,
    team: [
      { name: "Onix", level: 53, species: "onix" },
      { name: "Hitmonchan", level: 55, species: "hitmonchan" },
      { name: "Hitmonlee", level: 55, species: "hitmonlee" },
      { name: "Onix", level: 56, species: "onix" },
      { name: "Machamp", level: 58, species: "machamp" },
    ]
  },
  {
    id: "agatha",
    order: 11,
    name: "Agatha",
    type: "ghost",
    gym: "Elite Four",
    city: "Indigo Plateau",
    badge: null,
    aceLevel: 60,
    team: [
      { name: "Gengar", level: 56, species: "gengar" },
      { name: "Golbat", level: 56, species: "golbat" },
      { name: "Haunter", level: 55, species: "haunter" },
      { name: "Arbok", level: 58, species: "arbok" },
      { name: "Gengar", level: 60, species: "gengar" },
    ]
  },
  {
    id: "lance",
    order: 12,
    name: "Lance",
    type: "dragon",
    gym: "Elite Four",
    city: "Indigo Plateau",
    badge: null,
    aceLevel: 62,
    team: [
      { name: "Gyarados", level: 58, species: "gyarados" },
      { name: "Dragonair", level: 56, species: "dragonair" },
      { name: "Dragonair", level: 56, species: "dragonair" },
      { name: "Aerodactyl", level: 60, species: "aerodactyl" },
      { name: "Dragonite", level: 62, species: "dragonite" },
    ]
  },
  {
    id: "blue",
    order: 13,
    name: "Blue",
    type: "normal",
    gym: "Champion",
    city: "Indigo Plateau",
    badge: null,
    aceLevel: 65,
    team: [
      { name: "Pidgeot", level: 61, species: "pidgeot" },
      { name: "Alakazam", level: 59, species: "alakazam" },
      { name: "Rhydon", level: 61, species: "rhydon" },
      { name: "Exeggutor", level: 61, species: "exeggutor" },
      { name: "Arcanine", level: 61, species: "arcanine" },
      { name: "Charizard", level: 65, species: "charizard" },
    ]
  },
];

/** The eight Kanto gym leaders, in badge order. */
export const KANTO_GYMS: GymLeader[] = KANTO_LEADERS.filter((leader) => leader.order <= 8);

/** The Elite Four and the Champion. */
export const KANTO_LEAGUE: GymLeader[] = KANTO_LEADERS.filter((leader) => leader.order > 8);

export function gymTier(leader: GymLeader): GymTier {
  if (leader.order > 12) return "champion";
  return leader.order > 8 ? "elite" : "gym";
}
