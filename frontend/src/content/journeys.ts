// WP8 Journeys — the static mission ladder.
//
// Source: pokemonTeamBuilder-ref/src/utils/journeys.js (`JOURNEYS`) with its
// English copy from `src/constants/translations/en.js` (`journeys.list` and
// `journeys.missions`) and the six journey badges from
// `src/constants/badges.jsx`. The reference evaluates each mission against
// account facts; this simulator has no such record, so a mission is a row the
// trainer ticks themselves (see `utils/journeyProgress.ts`).
//
// XP figures follow the reference's `XP_RULES` (40 per mission, 120 per
// finished journey). They are shown for reference only: this app keeps no
// trainer level. `to` is where the reference's "Go" button leads, translated
// to the hash route this simulator actually serves.

export interface LocalizedText {
  en: string;
  zh: string;
}

export interface JourneyMission {
  id: string;
  title: LocalizedText;
  hint: LocalizedText;
  /** In-app hash route the mission points at, when this simulator has one. */
  to?: string;
}

export interface JourneyBadge {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
}

export interface JourneyLevel {
  id: string;
  title: LocalizedText;
  sub: LocalizedText;
  badge: JourneyBadge;
  missions: JourneyMission[];
}

export const MISSION_XP = 40;
export const JOURNEY_XP = 120;

export const JOURNEY_LEVELS: JourneyLevel[] = [
  {
    id: "first-steps",
    title: { en: "First steps", zh: "第一步" },
    sub: {
      en: "Get to know the app and pick who comes along.",
      zh: "熟悉这个应用，并选好陪你出发的伙伴。",
    },
    badge: {
      id: "badge_journey_first_steps",
      name: { en: "Pallet Trainer", zh: "真新镇训练家" },
      description: {
        en: "Every master started in Pallet Town. Earned by finishing the First steps journey.",
        zh: "每位大师都从真新镇启程。完成「第一步」旅程即可获得。",
      },
    },
    missions: [
      {
        id: "partner",
        title: { en: "Pick your partner", zh: "选择你的伙伴" },
        hint: {
          en: "It shows on your Home and your trainer card. Tap it on Home to swap whenever you like.",
          zh: "它会出现在首页和你的训练家卡片上。随时可以在首页点击更换。",
        },
        to: "#/",
      },
      {
        id: "pokedex",
        title: { en: "Open the Pokédex", zh: "打开图鉴" },
        hint: {
          en: "Search by name or filter by type, generation and game.",
          zh: "按名字搜索，或按属性、世代和游戏筛选。",
        },
        to: "#/pokedex",
      },
      {
        id: "pokemonDetail",
        title: { en: "Open a Pokémon’s entry", zh: "打开一只宝可梦的条目" },
        hint: {
          en: "Tap any Pokémon in the Pokédex to see its stats, moves, abilities and evolutions.",
          zh: "在图鉴里点任意一只宝可梦，查看它的种族值、招式、特性和进化链。",
        },
        to: "#/pokedex",
      },
      {
        id: "favorite",
        title: { en: "Favourite a Pokémon", zh: "收藏一只宝可梦" },
        hint: {
          en: "Tap the star on its entry or card. Your favourites live in My teams.",
          zh: "点条目或卡片上的星标。你的收藏会出现在「我的队伍」里。",
        },
        to: "#/pokedex",
      },
    ],
  },
  {
    id: "first-team",
    title: { en: "Your first team", zh: "你的第一支队伍" },
    sub: { en: "Build, tune and save a team of six.", zh: "组建、调整并保存一支六人队伍。" },
    badge: {
      id: "badge_journey_first_team",
      name: { en: "Squad Leader", zh: "小队队长" },
      description: {
        en: "Six slots, one plan, saved for good. Earned by finishing the Your first team journey.",
        zh: "六个位置，一个计划，保存下来。完成「你的第一支队伍」旅程即可获得。",
      },
    },
    missions: [
      {
        id: "addPokemon",
        title: { en: "Put a Pokémon on the team", zh: "把一只宝可梦放进队伍" },
        hint: {
          en: "In the builder, tap a Pokémon in the list to fill an empty slot.",
          zh: "在队伍构建器里，点列表中的宝可梦来填满空位。",
        },
        to: "#/team",
      },
      {
        id: "fullTeam",
        title: { en: "Fill all six slots", zh: "填满全部六个位置" },
        hint: {
          en: "Out of ideas? The shuffle button completes the team for you.",
          zh: "没有思路？「随机」按钮会帮你把队伍补全。",
        },
        to: "#/team",
      },
      {
        id: "customize",
        title: { en: "Tune a team member", zh: "调整一名队员" },
        hint: {
          en: "Tap a team member to pick its item, moves, nature and ability — then save.",
          zh: "点一名队员，为它选择道具、招式、性格和特性，然后保存。",
        },
        to: "#/team",
      },
      {
        id: "saveTeam",
        title: { en: "Save the team", zh: "保存队伍" },
        hint: {
          en: "Give it a name and tap Save. It is kept in My teams.",
          zh: "给队伍起个名字并点保存。它会留在「我的队伍」里。",
        },
        to: "#/team",
      },
    ],
  },
  {
    id: "strategy",
    title: { en: "Strategy", zh: "对战策略" },
    sub: {
      en: "Learn what makes a team strong before the battle.",
      zh: "在开战之前，了解一支队伍为什么强。",
    },
    badge: {
      id: "badge_journey_strategy",
      name: { en: "Tactician", zh: "战术家" },
      description: {
        en: "You read the matchup before the battle starts. Earned by finishing the Strategy journey.",
        zh: "开战之前你就读懂了克制关系。完成「对战策略」旅程即可获得。",
      },
    },
    missions: [
      {
        id: "balanced",
        title: { en: "Close the team’s gaps", zh: "补上队伍的短板" },
        hint: {
          en: "Build a team of six where no type hits three or more members super effectively. The builder’s analysis shows the weaknesses.",
          zh: "组建一支六人队伍，让没有任何属性能够克制其中三名或更多成员。构建器的分析会显示弱点。",
        },
        to: "#/team",
      },
      {
        id: "meta",
        title: { en: "See what is strong in the meta", zh: "看看环境里什么最强" },
        hint: {
          en: "Competitive usage shows who shows up most, and with which sets.",
          zh: "对战使用率会告诉你谁出场最多，以及他们带了什么配招。",
        },
        to: "#/ref/meta",
      },
      {
        id: "damageCalc",
        title: { en: "Open the damage calculator", zh: "打开伤害计算器" },
        hint: {
          en: "Pick an attacker, a defender and a move to see the damage as a percentage.",
          zh: "选择攻击方、防守方和招式，以百分比查看伤害。",
        },
        to: "#/ref/tools",
      },
      {
        id: "speedTiers",
        title: { en: "Check the speed tiers", zh: "查看速度线" },
        hint: {
          en: "Find out who moves first before the battle starts.",
          zh: "在开战之前就弄清谁先出手。",
        },
        to: "#/ref/tools",
      },
      {
        id: "showdown",
        title: { en: "Export a team to Showdown", zh: "把队伍导出到 Showdown" },
        hint: {
          en: "In the builder, tap Export: the team is copied in Showdown’s format.",
          zh: "在构建器里点导出：队伍会以 Showdown 的格式复制出来。",
        },
        to: "#/team",
      },
    ],
  },
  {
    id: "community",
    title: { en: "Community", zh: "社区" },
    sub: {
      en: "Show your team and meet other trainers.",
      zh: "展示你的队伍，结识其他训练家。",
    },
    badge: {
      id: "badge_journey_community",
      name: { en: "Familiar Face", zh: "熟悉的面孔" },
      description: {
        en: "The region knows your name now. Earned by finishing the Community journey.",
        zh: "整个地区都记住了你的名字。完成「社区」旅程即可获得。",
      },
    },
    missions: [
      {
        id: "account",
        title: { en: "Create your account", zh: "创建你的账号" },
        hint: {
          en: "With an account, your teams and badges follow you to any device.",
          zh: "有了账号，你的队伍和徽章会跟随你到任何设备。",
        },
        to: "#/account",
      },
      {
        id: "forumPost",
        title: { en: "Post a message on the forum", zh: "在论坛发一条消息" },
        hint: {
          en: "Say hi, ask for help with a team or talk about the meta.",
          zh: "打个招呼、为队伍求助，或者聊聊环境。",
        },
        to: "#/ref/forum",
      },
      {
        id: "shareTeam",
        title: { en: "Share a team", zh: "分享一支队伍" },
        hint: {
          en: "Use Share in the builder for a link, or attach the team to a forum message with the + button.",
          zh: "在构建器里用分享生成链接，或点 + 把队伍附在论坛消息里。",
        },
        to: "#/team",
      },
      {
        id: "friend",
        title: { en: "Add a friend", zh: "添加一位好友" },
        hint: {
          en: "Search by trainer name and send a friend request.",
          zh: "按训练家名字搜索并发送好友请求。",
        },
        to: "#/ref/battles-friends",
      },
    ],
  },
  {
    id: "league",
    title: { en: "Road to the League", zh: "通往联盟之路" },
    sub: {
      en: "Games and battles to test what you learned.",
      zh: "用小游戏和对战来检验你学到的东西。",
    },
    badge: {
      id: "badge_journey_league",
      name: { en: "League Challenger", zh: "联盟挑战者" },
      description: {
        en: "Puzzles, quizzes, the Champion and a friend: you have faced them all. Earned by finishing the Road to the League journey.",
        zh: "解谜、问答、冠军和好友：你全都挑战过了。完成「通往联盟之路」旅程即可获得。",
      },
    },
    missions: [
      {
        id: "puzzle",
        title: { en: "Solve a PokéPuzzle", zh: "解出一道宝可梦谜题" },
        hint: {
          en: "One mystery Pokémon a day. Each guess reveals new clues.",
          zh: "每天一只神秘宝可梦，每次猜测都会揭示新线索。",
        },
        to: "#/ref/pokepuzzle",
      },
      {
        id: "quiz",
        title: { en: "Name a Pokémon in the Quiz", zh: "在问答里说出宝可梦的名字" },
        hint: {
          en: "Pick a mode — by generation or by category — and type the name of a Pokémon on the list.",
          zh: "选一个模式——按世代或按类别——然后输入列表里宝可梦的名字。",
        },
        to: "#/ref/quiz",
      },
      {
        id: "challenge",
        title: { en: "Face the Champion", zh: "挑战冠军" },
        hint: {
          en: "One battle a day against Cynthia, with any team you like.",
          zh: "每天与竹兰一战，用你喜欢的任何队伍。",
        },
        to: "#/champion",
      },
      {
        id: "battle",
        title: { en: "Challenge a friend", zh: "向好友发起对战" },
        hint: {
          en: "In Battles, pick a friend and a team and send the invite.",
          zh: "在「对战与好友」里选一位好友和一支队伍，发出邀请。",
        },
        to: "#/pvp",
      },
      {
        id: "equipBadge",
        title: { en: "Equip a badge", zh: "佩戴一枚徽章" },
        hint: {
          en: "Tap a badge you earned and equip it. It shows next to your name on the forum.",
          zh: "点一枚已获得的徽章并佩戴。它会显示在论坛里你的名字旁边。",
        },
      },
    ],
  },
  {
    id: "champions",
    title: { en: "The two Champions", zh: "两位冠军" },
    sub: {
      en: "Cynthia and Blue wait in the same room, each with a ranking of their own. Take on both.",
      zh: "竹兰和青绿在同一个房间等你，各自拥有独立的排行榜。把两位都挑战一遍。",
    },
    badge: {
      id: "badge_journey_champions",
      name: { en: "Master of Champions", zh: "冠军大师" },
      description: {
        en: "Cynthia and Blue, the Daily team and both in one day. Earned by finishing The two Champions journey.",
        zh: "竹兰和青绿、每日队伍，还有同一天击败两位。完成「两位冠军」旅程即可获得。",
      },
    },
    missions: [
      {
        id: "beatCynthia",
        title: { en: "Beat Cynthia", zh: "击败竹兰" },
        hint: {
          en: "Your first battle of the day with the Daily team and your first with a team of your own both count — win either one.",
          zh: "当天用每日队伍的第一战，或用自己队伍的第一战都算数——赢下其中任意一场即可。",
        },
        to: "#/champion",
      },
      {
        id: "beatBlue",
        title: { en: "Beat Blue", zh: "击败青绿" },
        hint: {
          en: "In the Challenge room, walk up to Blue. He brings a different team and a ranking of his own.",
          zh: "在挑战室里走向青绿。他带着不同的队伍，也有自己的排行榜。",
        },
        to: "#/champion",
      },
      {
        id: "dailyTeamWin",
        title: { en: "Win with the Daily team", zh: "用每日队伍获胜" },
        hint: {
          en: "The Daily team is the same for everyone — the fairest ranking. Pick it when you challenge either champion.",
          zh: "每日队伍对所有人相同——最公平的排行榜。挑战任意一位冠军时选它。",
        },
        to: "#/champion",
      },
      {
        id: "bothSameDay",
        title: { en: "Challenge both on the same day", zh: "同一天挑战两位冠军" },
        hint: {
          en: "Finish an official battle against Cynthia and another against Blue before midnight.",
          zh: "在午夜之前，分别完成一场对竹兰和一场对青绿的正式对战。",
        },
        to: "#/champion",
      },
      {
        id: "dailyDouble",
        title: { en: "Beat both with the Daily team", zh: "用每日队伍击败两位冠军" },
        hint: {
          en: "On the same day, beat Cynthia and Blue with each one's Daily team. The Daily team's Double Crown.",
          zh: "在同一天，用各自的每日队伍分别击败竹兰和青绿——每日队伍的双冠。",
        },
        to: "#/champion",
      },
    ],
  },
];

/** Every mission id on the ladder, in reading order. */
export const JOURNEY_MISSION_IDS: string[] = JOURNEY_LEVELS.flatMap((level) =>
  level.missions.map((mission) => mission.id)
);

export const TOTAL_MISSIONS = JOURNEY_MISSION_IDS.length;

/** XP on offer for the whole ladder: every mission plus every finished journey. */
export const TOTAL_XP = TOTAL_MISSIONS * MISSION_XP + JOURNEY_LEVELS.length * JOURNEY_XP;

/** Picks the copy for the active language; unknown languages read English. */
export function localizedText(text: LocalizedText, language: string | undefined): string {
  return language?.toLowerCase().startsWith("zh") ? text.zh : text.en;
}
