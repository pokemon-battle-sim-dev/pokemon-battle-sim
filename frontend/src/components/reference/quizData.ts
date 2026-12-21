// Sample Gen 1 questions for the local quiz prototype. Static English copy,
// like the rest of the reference catalog.

export interface QuizQuestion {
  id: string;
  entry: string;
  types: string[];
  answer: string;
  options: string[];
}

export const QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    id: "bulbasaur",
    entry:
      "A strange seed was planted on its back at birth. The plant sprouts and grows with this Pokémon.",
    types: ["Grass", "Poison"],
    answer: "Bulbasaur",
    options: ["Oddish", "Bulbasaur", "Bellsprout", "Ivysaur"],
  },
  {
    id: "charmander",
    entry: "The flame on the tip of its tail shows the strength of its life force.",
    types: ["Fire"],
    answer: "Charmander",
    options: ["Charmander", "Vulpix", "Cyndaquil", "Charmeleon"],
  },
  {
    id: "squirtle",
    entry:
      "After birth, its back swells and hardens into a shell. It sprays foam powerfully from its mouth.",
    types: ["Water"],
    answer: "Squirtle",
    options: ["Psyduck", "Poliwag", "Squirtle", "Wartortle"],
  },
  {
    id: "pikachu",
    entry:
      "When several of these Pokémon gather, their electricity can build and cause lightning storms.",
    types: ["Electric"],
    answer: "Pikachu",
    options: ["Magnemite", "Voltorb", "Electabuzz", "Pikachu"],
  },
  {
    id: "snorlax",
    entry:
      "Very lazy. Just eats and sleeps. As its rotund bulk builds, it becomes steadily more slothful.",
    types: ["Normal"],
    answer: "Snorlax",
    options: ["Snorlax", "Munchlax", "Slowbro", "Kangaskhan"],
  },
];
