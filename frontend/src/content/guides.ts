// Static guide articles (WP7).
//
// Four long-form, bilingual articles that replace the reference-catalog
// placeholder under `#/guides`. The text is plain data so the page stays a
// thin renderer: `pages/GuidesPage.tsx` draws the index and one article.
//
// Rules for editing:
//   - Only claim what this simulator does today. The simulator has no
//     tournament feed, no usage statistics and no damage calculator, and its
//     battles are its own (not the official VGC ruleset); the articles say so.
//   - Every link points at a hash route this app serves.
//   - Both languages carry the same sections, steps, links and FAQ in the same
//     order (guides.test.ts checks). Titles and card blurbs live per language.

export type GuideSlug =
  | "first-vgc-team"
  | "team-from-tournament-data"
  | "pokemon-team-builders-compared"
  | "pokemon-type-chart-guide";

export interface GuideLink {
  /** Hash route served by the app, e.g. `#/team`. */
  href: string;
  label: string;
}

export interface GuideSection {
  heading: string;
  paragraphs?: string[];
  steps?: string[];
  links?: GuideLink[];
}

export interface GuideFaqItem {
  q: string;
  a: string;
}

export interface GuideArticle {
  title: string;
  /** One- or two-sentence blurb for the guide cards. */
  description: string;
  lede: string;
  readingMinutes: number;
  sections: GuideSection[];
  faq: GuideFaqItem[];
}

export interface GuideEntry {
  slug: GuideSlug;
  /** Last content revision, shown in the article header. */
  updated: string;
  en: GuideArticle;
  zh: GuideArticle;
}

export const GUIDES: GuideEntry[] = [
  {
    slug: "first-vgc-team",
    updated: "2026-12-22",
    en: {
      title: "How to build a competitive Pokémon VGC team, step by step",
      description:
        "From an empty squad to a team you can test: pick a core, cover your weaknesses, give every member a job, plan for speed and check the matchups that worry you.",
      lede: "VGC is the format of the official Pokémon tournaments: double battles at level 50 where you bring six Pokémon and choose four for each game. This guide walks you from an empty team to a plan you can test in this simulator, one step at a time.",
      readingMinutes: 6,
      sections: [
        {
          heading: "What is VGC, and what does a team need?",
          paragraphs: [
            "VGC (Video Game Championships) is the official Pokémon tournament format: double battles at level 50. Each player registers six Pokémon and brings four into every game, and each season is played under a regulation — the ruleset that says which Pokémon, items and moves are legal.",
            "A VGC team is more than six strong Pokémon. It needs a plan for speed, a way to answer the most common threats, and defensive overlap that does not fold to one type. The steps below build those pieces in order.",
            "A note on this simulator: its battles are here for practice and testing, and they do not reproduce the official VGC ruleset or its doubles format. Use the builder to design the team and the battle modes to see how its pieces behave.",
          ],
        },
        {
          heading: "Step 1 — Pick a core, not six favourites",
          paragraphs: [
            "Start with two or three Pokémon that cover each other and share a clear game plan. A common shape is one attacker that deals spread damage, one fast or priority cleaner, and one support that controls the pace or protects its partner.",
            "Popularity is not a plan: the six most-used Pokémon are not automatically a team. Choose the core first, then use the remaining slots to solve the problems the core cannot solve by itself.",
          ],
          links: [{ href: "#/pokedex", label: "Browse the Pokédex" }],
        },
        {
          heading: "Step 2 — Fill the slots and read the defensive matrix",
          paragraphs: [
            "Add your core in the team builder and fill the open slots. The defensive matrix updates with every change: it counts how many members are weak to or resist each of the 18 types and points out shared weaknesses and possible counter-picks.",
            "A useful rule: when three or more members share a weakness, change one of them or add a Pokémon that resists that type. Two members sharing a weakness is normal and can be covered by one good resistance; four is a hole an opponent will find.",
          ],
          links: [
            { href: "#/team", label: "Open the team builder" },
            { href: "#/types", label: "Open the type chart" },
          ],
        },
        {
          heading: "Step 3 — Give every member a job",
          paragraphs: [
            "Open a Pokémon's editor in the builder to choose its ability, item, moves, nature and EV spread. Every slot should have a purpose: damage, speed control, healing, supporting its partner, or simply covering a threat the rest of the team cannot.",
            "VGC rules have long required each Pokémon to hold a different item (the Item Clause), so plan items across the whole team rather than one at a time. A Pokémon that exists only to beat one opposing species is a slot you can usually improve.",
          ],
        },
        {
          heading: "Step 4 — Plan for speed",
          paragraphs: [
            "In doubles, moving first often decides the game. Most VGC teams carry a speed plan: Tailwind doubles their side's Speed for four turns, Trick Room makes the slowest Pokémon move first for five turns, and moves such as Icy Wind lower the opponents' Speed.",
            "Once you know your plan, decide which opposing Pokémon your key attackers must outspeed — and whether a slower, bulkier spread serves the team better. A team that is half fast and half slow, with no control move, tends to lose the speed war in both directions.",
          ],
        },
        {
          heading: "Step 5 — Test the matchups that worry you",
          paragraphs: [
            "Reading about a team only gets you so far. Start a local battle with the squad and watch where it breaks: which opposing Pokémon force awkward switches, which of your moves fail to finish a knockout, and which members never get to act.",
            "Then change one thing at a time. A new item, one different move or a single replacement is a change you can evaluate; three simultaneous edits teach you nothing. The daily boss and the Battle Tower are good next tests once you want a different opponent.",
          ],
          links: [
            { href: "#/daily-challenge", label: "Today's boss challenge" },
            { href: "#/tower", label: "Enter the Battle Tower" },
          ],
        },
        {
          heading: "Step 6 — Keep the team and come back to it",
          paragraphs: [
            "Save the squad so you can return to it; a team is a draft that improves across sessions. Teams saved to your account can also be copied in Pokémon Showdown's text format from the Account hub, so you can keep testing on Showdown's ladder or share the sets with a friend.",
            "This simulator does not connect to a console and does not play a game on your behalf. What it does is let you design, analyse and test a team in one browser tab before you enter the sets in the game by hand.",
          ],
          links: [{ href: "#/account", label: "Open your account hub" }],
        },
      ],
      faq: [
        {
          q: "Is this simulator free?",
          a: "Yes. Every page — the team builder, Pokédex, type chart and the battle modes — is free in the browser. You can build a team without creating an account.",
        },
        {
          q: "Does the simulator follow the official VGC rules?",
          a: "It is a practice tool, not a replacement for the official game. Use the builder and the advice here to design and test a team, and check the official rules for your regulation before an event.",
        },
        {
          q: "Can I export my team to Pokémon Showdown?",
          a: "Teams saved to your account can be copied as Showdown-format text from the Account hub. Pasting Showdown text back into the builder is not supported yet.",
        },
        {
          q: "How many Pokémon should I put on a VGC team?",
          a: "Register six. In each game you bring four of them, so every member should be able to play a part on the days your main plan does not fit the matchup.",
        },
      ],
    },
    zh: {
      title: "如何一步步组建一支有竞争力的宝可梦 VGC 队伍",
      description:
        "从空队伍到能上场检验的计划：先选核心，补上弱点，让每只宝可梦都有分工，规划速度，最后检查那些让你担心的对位。",
      lede: "VGC 是宝可梦官方赛事的赛制：50 级双打，每名选手登记六只宝可梦，每场对局从中选出四只上场。这篇指南从空队伍出发，一步步带你做出可以放进模拟器检验的战术计划。",
      readingMinutes: 6,
      sections: [
        {
          heading: "什么是 VGC？一支队伍需要什么？",
          paragraphs: [
            "VGC（Video Game Championships）是宝可梦官方赛事的赛制：50 级双打。每名选手登记六只宝可梦，每场对局从中选出四只上场；每个赛季都在某个规则（regulation）下进行，规则决定了哪些宝可梦、道具和招式可以使用。",
            "一支 VGC 队伍不只是六只强力宝可梦。它需要速度上的计划、应对常见威胁的办法，以及不会因为一个属性就崩盘的防守重叠。下面的步骤会按顺序把这些部分搭起来。",
            "关于本模拟器：这里的对战用于练习和检验，并不会复现官方 VGC 规则或双打赛制。你可以用组队器设计队伍，再用各种对战模式看每个成员实际表现如何。",
          ],
        },
        {
          heading: "第 1 步 — 先选核心，而不是六只最喜欢的",
          paragraphs: [
            "从两到三只彼此互补、并且共享清晰战术的宝可梦开始。常见的搭配是：一只打范围伤害的攻击手、一只靠速度或先制收尾的宝可梦，以及一只控制节奏或保护队友的辅助。",
            "热门不等于有战术：使用率最高的六只凑在一起不会自动成为一支队伍。先定下核心，再用剩下的位置解决核心自己解决不了的问题。",
          ],
          links: [{ href: "#/pokedex", label: "浏览图鉴" }],
        },
        {
          heading: "第 2 步 — 补满位置，读懂防守矩阵",
          paragraphs: [
            "在组队器里加入你的核心，再填上空位。防守矩阵会随着每次调整实时更新：它统计队伍中有几只弱于或抵抗这 18 种属性，并指出共同的弱点和可以考虑的反制选择。",
            "一条实用的规则：如果三只或更多成员共享同一个弱点，就换掉其中一只，或者加入一只抵抗该属性的宝可梦。两只共享弱点很正常，一个好的抗性就能覆盖；四只共享的弱点，对手一定会抓住。",
          ],
          links: [
            { href: "#/team", label: "打开组队器" },
            { href: "#/types", label: "打开属性相克表" },
          ],
        },
        {
          heading: "第 3 步 — 让每个成员都有明确分工",
          paragraphs: [
            "在组队器里打开每只宝可梦的编辑面板，选择它的特性、道具、招式、性格和努力值分配。每个位置都应该有存在的理由：输出、控速、回复、辅助队友，或者单纯补上队伍打不了的那个威胁。",
            "VGC 规则长期以来要求每只宝可梦携带不同的道具（道具条款），所以道具要放到整支队伍里一起规划，而不是一只一只地想。如果一只宝可梦只为了打赢某一个对手而存在，这个位置通常还有改进空间。",
          ],
        },
        {
          heading: "第 4 步 — 为速度做计划",
          paragraphs: [
            "在双打里，先出手往往就决定了比赛。大多数 VGC 队伍都有自己的速度计划：顺风让我方全队速度翻倍、持续四回合；戏法空间让最慢的宝可梦先出手、持续五回合；冰冻之风这类招式则会降低对手的速度。",
            "确定计划之后，再决定你的主力攻击手必须快过哪些对手，以及更慢、更耐打的分配方式是否更适合这支队伍。一支一半快一半慢、又没有控速招式的队伍，往往在两个方向的速度战里都会吃亏。",
          ],
        },
        {
          heading: "第 5 步 — 检验那些让你担心的对位",
          paragraphs: [
            "光看攻略是不够的。带着队伍开始一场本地对战，观察它在哪里出问题：哪些对手会逼你做出别扭的换人，哪些招式差一点才能击倒，哪些成员根本没机会出手。",
            "然后一次只改一处。换一个道具、改一个招式、或者只替换一只宝可梦，都是你能判断好坏的改动；同时改三处，你什么都学不到。想要不同的对手时，每日首领挑战和对战塔都是很好的下一步。",
          ],
          links: [
            { href: "#/daily-challenge", label: "今日首领挑战" },
            { href: "#/tower", label: "进入对战塔" },
          ],
        },
        {
          heading: "第 6 步 — 保存队伍，下次再来",
          paragraphs: [
            "把队伍保存下来，方便之后继续调整；一支队伍是会在一次次对局里变好的草稿。保存在账号里的队伍还可以在账号中心复制成 Pokémon Showdown 的文本格式，方便你继续在 Showdown 的天梯上测试，或把配置分享给朋友。",
            "本模拟器不会连接游戏机，也不会替你打游戏。它能做的是：在同一个浏览器标签页里设计、分析并测试一支队伍，然后你再手动把配置输入游戏。",
          ],
          links: [{ href: "#/account", label: "打开账号中心" }],
        },
      ],
      faq: [
        {
          q: "这个模拟器免费吗？",
          a: "免费。组队器、图鉴、属性相克表和所有对战模式都可以在浏览器里直接使用，不注册账号也能组建队伍。",
        },
        {
          q: "模拟器遵循官方 VGC 规则吗？",
          a: "它是练习工具，不能替代官方游戏。你可以用组队器和本文的建议来设计和检验队伍，参赛前请以当季规则官方说明为准。",
        },
        {
          q: "可以把队伍导出到 Pokémon Showdown 吗？",
          a: "保存在账号里的队伍可以在账号中心复制为 Showdown 文本。目前还不支持把 Showdown 文本粘贴回组队器。",
        },
        {
          q: "一支 VGC 队伍要放几只宝可梦？",
          a: "登记六只。每场对局从中选四只上场，所以当你的主要计划不适合当前对位时，每个成员都应该能顶上一个位置。",
        },
      ],
    },
  },
  {
    slug: "team-from-tournament-data",
    updated: "2026-12-22",
    en: {
      title: "How to choose a Pokémon team using tournament data",
      description:
        "How to read tournament results without over-reacting to one winner: find the patterns, understand what they do and do not tell you, and rebuild a list in the builder.",
      lede: "Tournament results show which teams win when the best players meet. This guide explains how to read them, how they differ from ladder popularity, and how to turn a winning list into a team of your own in the builder.",
      readingMinutes: 6,
      sections: [
        {
          heading: "How is tournament data different from ladder data?",
          paragraphs: [
            "Ladder data comes from a very large number of games played by people of every skill level; filtering by rating keeps only the stronger players. Tournament data covers far fewer teams, but those are the teams top players registered and brought to an event, usually under a fixed ruleset.",
            "The two complement each other: the ladder shows what is popular and how it tends to be built, and tournaments show what wins when it matters. A Pokémon can top the ladder by being easy to use and still be rare in tournaments — or the other way round.",
            "This simulator does not ship a tournament or usage dataset, and no page here claims to count games. The method below still applies: read the results wherever you follow the format, then rebuild what you learn in the team builder.",
          ],
        },
        {
          heading: "What should you look for in the results?",
          paragraphs: [
            "Read the patterns before the winner. A Pokémon on a large share of the top teams, or a pair that keeps coming back, is a solid building block; a single winning team can depend on its player and on the matchups of one event.",
            "Ask three questions of any list: how often does it appear, what does it do when it falls behind, and what would I change if my opponent had prepared for it? The answers tell you which parts are the engine of the team and which are personal choices.",
            "Look especially at how the top teams answer the most used Pokémon. That is what your team will face most often.",
          ],
        },
        {
          heading: "Where can you read tournament results?",
          paragraphs: [
            "Official event pages publish standings and, at larger events, team lists; community-run repositories collect the teams players used at events, usually with their full sets. Both are worth reading together: standings tell you what placed, the team lists tell you how.",
            "Check the date and the ruleset on any list before you study it. A result from an earlier regulation can look current and still be illegal or outclassed today.",
          ],
        },
        {
          heading: "How do you turn a winning team into yours?",
          steps: [
            "Open the team builder and add the six Pokémon from the list you are studying.",
            "Give each member the job it had in the original: its item, ability, nature, moves and EV spread.",
            "Read the defensive matrix: which types the team is weak to, which it resists, and where it stacks a shared weakness.",
            "Change one slot at a time, and keep the core that made the list work.",
            "Test the result in a local battle before you change anything else.",
          ],
          links: [{ href: "#/team", label: "Open the team builder" }],
        },
        {
          heading: "How do you check that your version still works?",
          paragraphs: [
            "After each change, play a battle and watch the matchups that matter: does the new Pokémon cover the threat you brought it in for, and does it still fit the speed plan? Compare what you expected with what happened.",
            "If the new member breaks your plan or misses a knockout you counted on, try another option for that slot. The type chart is the quick way to check a single matchup you are unsure about.",
          ],
          links: [
            { href: "#/daily-challenge", label: "Today's boss challenge" },
            { href: "#/types", label: "Open the type chart" },
          ],
        },
        {
          heading: "How current is the data?",
          paragraphs: [
            "Tournaments are played under a regulation, and a new regulation can change which Pokémon, items and moves are legal overnight. Before you copy a team, check when it was played and which ruleset it was built for.",
            "A team from last season may be a fine starting point; it is rarely a complete answer to this season's rules. Treat every list as evidence about a format at a moment in time.",
          ],
        },
      ],
      faq: [
        {
          q: "Can I use a team that someone else won with?",
          a: "For practice, yes — many players start from a published list and adapt it. Check the rules of your event for anything specific about team registration or originality.",
        },
        {
          q: "Does the simulator import tournament teams?",
          a: "Not directly. There is no tournament feed or import button here; enter the six Pokémon and their sets in the builder yourself.",
        },
        {
          q: "Can I take a team I built here to Pokémon Showdown?",
          a: "Teams saved to your account can be copied in Showdown's text format from the Account hub. Battles here run in this simulator, not on Showdown's ladder.",
        },
        {
          q: "Is it cheating to copy a team?",
          a: "In competitive play, starting from a public list and adapting it is normal practice. The rules that matter are the ones your event publishes; check them.",
        },
      ],
    },
    zh: {
      title: "如何利用赛事数据选择一支宝可梦队伍",
      description:
        "如何读懂赛事成绩、又不被某一个冠军带偏：找到反复出现的规律，弄清数据能说明什么、不能说明什么，再在组队器里还原一份队伍。",
      lede: "赛事成绩告诉我们：当最强的选手同场竞技时，什么样的队伍能赢。这篇指南讲怎么读这些成绩，它和天梯热度有什么区别，以及怎样把一份冠军队伍变成你自己的队伍。",
      readingMinutes: 6,
      sections: [
        {
          heading: "赛事数据和天梯数据有什么不同？",
          paragraphs: [
            "天梯数据来自数量极其庞大的对局，参与者水平参差不齐；按评分筛选后，才只看较强的玩家。赛事数据覆盖的队伍少得多，但那些是顶尖选手在固定规则下登记并带到赛场上的队伍。",
            "两者互相补充：天梯展示什么热门、一般的配置长什么样；赛事展示在关键时刻什么能赢。一只宝可梦可能因为好用而称霸天梯，却在赛场上很少出现，反过来也一样。",
            "本模拟器不提供赛事或使用率数据集，也没有任何页面声称在统计对局。但下面的方法依然适用：在你关注赛事的渠道读成绩，然后在组队器里还原你学到的东西。",
          ],
        },
        {
          heading: "看成绩时应该关注什么？",
          paragraphs: [
            "先看规律，再看冠军。一只宝可梦出现在大量上位队伍里，或者一对组合反复出现，就是可靠的基石；而单单一支冠军队，可能依赖的是它的选手和那一场比赛的对位。",
            "拿到一份队伍时可以问三个问题：它出现得有多频繁？陷入劣势时它能做什么？如果对手专门针对它，我会怎么改？答案能告诉你哪些是队伍的发动机，哪些只是个人偏好。",
            "特别留意上位队伍如何应对最常用的宝可梦。那才是你的队伍最常遇到的局面。",
          ],
        },
        {
          heading: "去哪里看赛事成绩？",
          paragraphs: [
            "官方赛事页面会公布名次，大型赛事还会公布队伍列表；社区维护的资料库则收集选手在比赛中使用的队伍，通常附带完整配置。两者配合着看最好：名次告诉你什么拿到了好成绩，队伍列表告诉你它是怎么做到的。",
            "研究任何一份队伍之前，先核对日期和规则。前一个规则下的成绩看起来可能仍然很新，但今天也许已经不能用，或者已经过时了。",
          ],
        },
        {
          heading: "怎样把一支冠军队变成自己的？",
          steps: [
            "打开组队器，把你正在研究的那份队伍里的六只宝可梦加进去。",
            "还原每个成员在原来的职责：道具、特性、性格、招式和努力值。",
            "查看防守矩阵：队伍弱于哪些属性、抵抗哪些属性，以及哪里叠加了共同的弱点。",
            "一次只改一个位置，并保留让这份队伍成立的核心。",
            "在改动其他任何东西之前，先用一场本地对战检验结果。",
          ],
          links: [{ href: "#/team", label: "打开组队器" }],
        },
        {
          heading: "怎样确认改过之后还管用？",
          paragraphs: [
            "每次改动之后打一场对战，观察真正重要的对位：新加入的宝可梦有没有补上你带它来的那个威胁，它是否仍然符合队伍的速度计划？把你预期的情况和实际发生的对照一下。",
            "如果新成员破坏了计划，或者差一点才能拿到你以为稳的击倒，就为那个位置再换个选择。遇到拿不准的单个对位，属性相克表是最快的确认方式。",
          ],
          links: [
            { href: "#/daily-challenge", label: "今日首领挑战" },
            { href: "#/types", label: "打开属性相克表" },
          ],
        },
        {
          heading: "这些数据有多新？",
          paragraphs: [
            "赛事是在某个规则下进行的，而新规则可能一夜之间改变哪些宝可梦、道具和招式可用。照搬一支队伍之前，先确认它是什么时候打的、是针对哪套规则组建的。",
            "上赛季的队伍也许是个不错的起点，但很少能完整回答本赛季的规则。把每一份队伍都当成某个时间点上关于某个赛制的证据。",
          ],
        },
      ],
      faq: [
        {
          q: "可以用别人夺冠时用的队伍吗？",
          a: "用于练习可以——很多选手都是从公开的队伍出发再加以修改。如果赛事对队伍登记或原创性有特别规定，请以赛事规则为准。",
        },
        {
          q: "模拟器可以直接导入赛事队伍吗？",
          a: "不能直接导入。这里没有赛事数据源或导入按钮，需要你自己把六只宝可梦和配置录入组队器。",
        },
        {
          q: "可以把在这里组建的队伍带去 Pokémon Showdown 吗？",
          a: "保存在账号里的队伍可以在账号中心复制为 Showdown 文本。这里的对战运行在本模拟器里，而不是 Showdown 的天梯上。",
        },
        {
          q: "照搬别人的队伍算作弊吗？",
          a: "在竞技环境里，从公开队伍出发再调整是常见做法。真正需要遵守的是赛事公布的规则，请以它为准。",
        },
      ],
    },
  },
  {
    slug: "pokemon-team-builders-compared",
    updated: "2026-12-22",
    en: {
      title: "Pokémon team builders compared: Showdown, Pikalytics and this simulator",
      description:
        "Which team builder to use, and for what: Showdown for ladder battles, Pikalytics for usage data, and this simulator for designing and testing a team in one browser tab.",
      lede: "Most competitive players use more than one tool. This guide explains what each popular option is for, so you can pick the right one for the job at hand.",
      readingMinutes: 5,
      sections: [
        {
          heading: "Which Pokémon team builder should you use?",
          paragraphs: [
            "It depends on what you want to do. To battle on the ladder, use Pokémon Showdown. To study usage statistics, Pikalytics and Smogon's monthly statistics are the standard references. To design a team and test it in the same place — coverage, moves, and battles in the browser — use this simulator.",
            "None of them is the single right answer. Strong players move between tools: study somewhere, build somewhere, test somewhere, and keep the version that wins.",
          ],
        },
        {
          heading: "What is Pokémon Showdown's teambuilder for?",
          paragraphs: [
            "Pokémon Showdown is the online battle simulator most competitive players use, and its teambuilder is part of it. You create teams for many formats, the simulator checks and enforces each format's clauses, and teams travel as text that can be imported and exported.",
            "It is where many players test a team in real battles against the ladder. The price of being the biggest is that the formats are Showdown's own reading of the rules, which is close to but not identical to the official game.",
          ],
        },
        {
          heading: "What is Pikalytics for?",
          paragraphs: [
            "Pikalytics is a usage-statistics site for VGC and Smogon formats, drawing on Pokémon Showdown ladder data filtered by rating together with tournament results. For each Pokémon it lists usage, common teammates, items, abilities and spreads.",
            "Usage data tells you what is popular and how it tends to be built. That is useful input, not a verdict: it does not know your team's weaknesses and it cannot tell you what your six should be.",
          ],
        },
        {
          heading: "What is this simulator for?",
          paragraphs: [
            "This simulator is a free, browser-based place to build a team and immediately test it: a six-slot team builder with a live defensive matrix, a searchable Pokédex, a Gen 6+ type chart, a local battle engine you can play in the browser, a daily boss challenge, the Battle Tower and online PvP rooms.",
            "It is honest about its limits. There is no tournament feed, no usage-statistics page and no damage calculator; the battles are this simulator's own and do not replay the official VGC ruleset. Saved teams can be copied out in Showdown's text format, but pasting Showdown text in is not supported yet.",
          ],
          links: [
            { href: "#/team", label: "Open the team builder" },
            { href: "#/games", label: "See every game mode" },
          ],
        },
        {
          heading: "Can you move a team between them?",
          paragraphs: [
            "One way, yes: through Showdown's text format. A team saved to your account here can be copied as Showdown text from the Account hub and pasted into Pokémon Showdown, or into any tool that accepts Showdown exports.",
            "Going the other way is manual for now: enter the sets in the builder by hand. That is five minutes of typing, and a reasonable price for a builder that checks the team as you go.",
          ],
          links: [{ href: "#/account", label: "Open your account hub" }],
        },
      ],
      faq: [
        {
          q: "Is this simulator free?",
          a: "Yes — every page works in the browser, with no subscription. No account is required to build a team or start a local battle.",
        },
        {
          q: "Does it work on a phone?",
          a: "Yes. The layout adapts to phone widths, and the type chart, Pokédex and team builder all work in a mobile browser.",
        },
        {
          q: "Do I need an account?",
          a: "Not to build or test a local team. An account lets you keep saved teams and use account features such as the saved-team text export.",
        },
        {
          q: "Which is better, this simulator or Showdown?",
          a: "They answer different questions. Showdown is the place for ladder battles across many formats; this simulator is a place to design a team and test it end to end in one tab. Many players use both.",
        },
      ],
    },
    zh: {
      title: "宝可梦组队工具对比：Showdown、Pikalytics 与本模拟器",
      description:
        "该用哪个组队工具、用来做什么：Showdown 打天梯，Pikalytics 查使用率，本模拟器则在同一个浏览器标签页里完成组队与检验。",
      lede: "大多数竞技玩家都不止用一个工具。这篇指南说明每个常见选项各自擅长什么，方便你为手上的任务挑对工具。",
      readingMinutes: 5,
      sections: [
        {
          heading: "应该用哪个宝可梦组队工具？",
          paragraphs: [
            "取决于你想做什么。想在天梯上对战，用 Pokémon Showdown；想研究使用率数据，Pikalytics 和 Smogon 的月度统计是常规参考；想在一个地方完成设计和检验——看覆盖、配招式、直接开打——就用本模拟器。",
            "没有哪个是唯一正确的答案。高水平的玩家会在工具之间切换：在一个地方研究，在一个地方组队，在另一个地方检验，最后留下能赢的那一版。",
          ],
        },
        {
          heading: "Pokémon Showdown 的组队器是做什么的？",
          paragraphs: [
            "Pokémon Showdown 是大多数竞技玩家使用的在线对战模拟器，组队器就是它的一部分。你可以为许多赛制创建队伍，模拟器会检查并执行各赛制的条款，队伍以文本形式导入导出。",
            "很多玩家在这里用真正的天梯对局检验队伍。作为最大的平台，它的赛制是 Showdown 自己对规则的理解——和官方游戏很接近，但并不完全相同。",
          ],
        },
        {
          heading: "Pikalytics 是做什么的？",
          paragraphs: [
            "Pikalytics 是一个提供 VGC 与 Smogon 赛制使用率统计的网站，数据来自按评分筛选的 Pokémon Showdown 天梯对局以及赛事结果。每只宝可梦都会列出使用率、常见队友、道具、特性和努力值分配。",
            "使用率数据告诉你什么热门、通常怎么配。它是有用的输入，而不是结论：它不知道你这支队伍的弱点，也不能告诉你六只应该选谁。",
          ],
        },
        {
          heading: "本模拟器是做什么的？",
          paragraphs: [
            "本模拟器是一个免费、在浏览器里组队并立刻检验的地方：带实时防守矩阵的六位置组队器、可搜索的图鉴、第六世代及以后的属性相克表、可以直接在浏览器里开打的本地对战引擎、每日首领挑战、对战塔，以及在线 PvP 房间。",
            "它对自己的局限也很坦诚：这里没有赛事数据源、没有使用率统计页面，也没有伤害计算器；对战由本模拟器自己的引擎运行，不复现官方 VGC 规则。保存的队伍可以复制成 Showdown 文本导出，但目前还不支持把 Showdown 文本粘贴进来。",
          ],
          links: [
            { href: "#/team", label: "打开组队器" },
            { href: "#/games", label: "查看全部游戏模式" },
          ],
        },
        {
          heading: "可以在这些工具之间搬队伍吗？",
          paragraphs: [
            "一个方向可以：通过 Showdown 的文本格式。保存在账号里的队伍可以在账号中心复制成 Showdown 文本，再粘贴到 Pokémon Showdown 或任何接受 Showdown 导出的工具里。",
            "反方向目前只能手动：把配置逐项录入组队器。这不过是几分钟的输入，对于一个边组边检查的队伍工具来说，这个代价是合理的。",
          ],
          links: [{ href: "#/account", label: "打开账号中心" }],
        },
      ],
      faq: [
        {
          q: "这个模拟器免费吗？",
          a: "免费——所有页面都可以在浏览器里直接使用，没有订阅。组队和开始本地对战都不需要账号。",
        },
        {
          q: "在手机上能用吗？",
          a: "可以。页面布局会适配手机宽度，属性相克表、图鉴和组队器都能在手机浏览器里正常使用。",
        },
        {
          q: "需要注册账号吗？",
          a: "组建或测试本地队伍不需要。账号可以帮你保存队伍，并使用账号里的队伍文本导出等功能。",
        },
        {
          q: "本模拟器和 Showdown 哪个更好？",
          a: "它们回答的是不同的问题。Showdown 适合在多种赛制里打天梯；本模拟器适合在一个标签页里完整地设计和检验一支队伍。很多玩家两个都用。",
        },
      ],
    },
  },
  {
    slug: "pokemon-type-chart-guide",
    updated: "2026-12-22",
    en: {
      title: "Pokémon type chart guide: weaknesses, resistances and dual types",
      description:
        "How the type chart works: 2× and 4× weaknesses, resistances, immunities, STAB and Tera, how to read the 18×18 chart and how to check any dual-type Pokémon.",
      lede: "Every Pokémon battle starts with type matchups: which attacks deal double or quadruple damage, which barely scratch, and which do nothing at all. This guide explains how the 18 types interact and how to check single- and dual-type Pokémon with the type chart and the team builder.",
      readingMinutes: 6,
      sections: [
        {
          heading: "How do weaknesses, resistances and immunities work?",
          paragraphs: [
            "When a move hits a single-type Pokémon, the type chart applies one multiplier: 2× when the move is super effective, ½× when the defender resists it, 0× when the defender is immune, and 1× for everything else.",
            "An immunity completely blocks damaging moves of that type: Ground moves do 0× to Flying-type Pokémon, Ghost and Normal cannot hit each other with damaging moves of their own types, Fairy is immune to Dragon, Dark is immune to Psychic, Steel is immune to Poison, and Ground is immune to Electric.",
          ],
          links: [{ href: "#/types", label: "Open the type chart" }],
        },
        {
          heading: "How do dual-type Pokémon get 4× weaknesses or ¼× resistances?",
          paragraphs: [
            "A Pokémon with two types multiplies the two values together. Charizard is Fire and Flying: Rock is 2× against Fire and 2× against Flying, so Rock deals 4× damage to Charizard. Grass is ½× against Fire and ½× against Flying, so Charizard takes only ¼× from Grass.",
            "If one type is weak (2×) and the other resists (½×), the two cancel out to neutral 1× damage. And if either type has a 0× immunity, the final multiplier is 0× regardless of the other type: Ground/Flying takes 0× from Electric even though Flying alone is weak to it.",
          ],
          links: [
            { href: "#/types", label: "Open the type chart" },
            { href: "#/pokedex", label: "Search the Pokédex" },
          ],
        },
        {
          heading: "What is STAB, and how does Terastallization change it?",
          paragraphs: [
            "STAB stands for Same-Type Attack Bonus: when a Pokémon uses a damaging move that matches one of its own types, the move gets a 1.5× power bonus before type effectiveness is applied.",
            "In the official games, a Pokémon that Terastallizes in Generation 9 takes on the defensive type of its Tera type, while keeping the 1.5× STAB on its original types and gaining STAB on its Tera type (2× if the Tera type is one of its original types). Terastallization is a battle mechanic layered on top of the chart: the chart itself is the same 18-type matrix.",
          ],
        },
        {
          heading: "How do you read the type chart page?",
          paragraphs: [
            "Open the type chart for the full Generation 6+ 18×18 matrix. Rows are the attacking types and columns are the defending types; each cell shows whether that attack is super effective (2×), not very effective (½×), has no effect (0×) or is neutral.",
            "Click a type to highlight its row and its column at once: the row shows what that type hits hard, and the column shows what hits it. It is the fastest way to settle a single matchup you are unsure about.",
          ],
          links: [{ href: "#/types", label: "Open the type chart" }],
        },
        {
          heading: "How do you balance types across a six-Pokémon team?",
          paragraphs: [
            "A balanced team avoids stacking the same weakness on three or more Pokémon and carries resistances or immunities to the types its main attackers are weak to. Classic defensive cores — such as Fire, Water and Grass, or Fairy, Dragon and Steel — cover each other because each member resists what threatens the others.",
            "As you add Pokémon in the team builder, the defensive matrix counts how many members are weak to or resist each of the 18 types, so shared holes stand out right away. Use it alongside the chart: the chart explains one matchup, the matrix shows the shape of the whole team.",
          ],
          links: [
            { href: "#/team", label: "Check your team coverage" },
            { href: "#/guides/first-vgc-team", label: "First VGC team guide" },
          ],
        },
      ],
      faq: [
        {
          q: "How many Pokémon types are there?",
          a: "There are 18 official Pokémon types: Normal, Fire, Water, Electric, Grass, Ice, Fighting, Poison, Ground, Flying, Psychic, Bug, Rock, Ghost, Dragon, Dark, Steel and Fairy.",
        },
        {
          q: "Which type has the most resistances?",
          a: "Steel resists 10 of the 18 types and is immune to Poison, making it the strongest defensive type in the game.",
        },
        {
          q: "How do I check a dual-type Pokémon?",
          a: "Look up both of its types in the type chart and multiply the two multipliers for each attacking type: 2× × 2× = 4×, 2× × ½× = 1×, and any 0× stays 0×. Add the Pokémon to your squad in the team builder and the defensive matrix does that multiplication for you across the whole team.",
        },
        {
          q: "Does the type chart change between generations?",
          a: "Yes. This simulator uses the Generation 6+ chart, which introduced Fairy; it is the chart current formats share.",
        },
      ],
    },
    zh: {
      title: "宝可梦属性相克指南：弱点、抗性与双属性",
      description:
        "属性相克表是怎么运作的：2× 与 4× 弱点、抗性、免疫、本系加成与太晶化，如何读懂 18×18 相克表，以及怎样检查任意双属性宝可梦。",
      lede: "每一场宝可梦对战都从属性对位开始：哪些招式造成两倍或四倍伤害，哪些几乎打不动，哪些完全无效。这篇指南解释 18 种属性如何相互作用，以及怎样用属性相克表和组队器检查单属性与双属性的宝可梦。",
      readingMinutes: 6,
      sections: [
        {
          heading: "弱点、抗性与免疫是怎么算的？",
          paragraphs: [
            "当招式命中单属性的宝可梦时，属性相克表只套用一个倍率：效果绝佳时为 2×，被抵抗时为 ½×，免疫时为 0×，其余情况都是 1×。",
            "免疫会完全挡下该属性的伤害招式：地面招式对飞行属性为 0×；幽灵与一般不能用自己的同属性伤害招式互相命中；妖精免疫龙，恶免疫超能力，钢免疫毒，地面免疫电。",
          ],
          links: [{ href: "#/types", label: "打开属性相克表" }],
        },
        {
          heading: "双属性宝可梦为什么会有 4× 弱点和 ¼× 抗性？",
          paragraphs: [
            "拥有两个属性的宝可梦会把两个倍率相乘。喷火龙是火与飞行：岩石打火是 2×，打飞行也是 2×，所以岩石对喷火龙造成 4× 伤害；草打火是 ½×，打飞行也是 ½×，所以喷火龙只承受 ¼× 的草属性伤害。",
            "如果一个属性弱（2×）而另一个抵抗（½×），两者抵消为普通的 1× 伤害。而只要其中一个属性是 0× 免疫，最终倍率就是 0×，与另一个属性无关：地面与飞行的组合对电是 0×，尽管飞行单独怕电。",
          ],
          links: [
            { href: "#/types", label: "打开属性相克表" },
            { href: "#/pokedex", label: "搜索图鉴" },
          ],
        },
        {
          heading: "什么是本系加成？太晶化会怎样改变它？",
          paragraphs: [
            "STAB 指同属性攻击加成：当宝可梦使用与自身属性相同的伤害招式时，该招式在计算属性相克之前先获得 1.5× 的威力加成。",
            "在官方游戏的第九世代中，太晶化后的宝可梦在防守端改为太晶属性的属性，同时保留原有属性的 1.5× 本系加成，并获得太晶属性的本系加成（若太晶属性原本就是它的属性之一，则为 2×）。太晶化是叠加在相克表之上的对战机制，相克表本身仍然是同一张 18 种属性的表。",
          ],
        },
        {
          heading: "怎样读属性相克表页面？",
          paragraphs: [
            "打开属性相克表可以看到第六世代及以后的完整 18×18 矩阵。行是攻击属性，列是防守属性；每个格子表示这个攻击是效果绝佳（2×）、效果不理想（½×）、没有效果（0×）还是普通。",
            "点击某个属性，就会同时高亮它所在的行和列：行显示这个属性擅长打什么，列显示什么招式能打它。遇到拿不准的单个对位，这是最快的确认方式。",
          ],
          links: [{ href: "#/types", label: "打开属性相克表" }],
        },
        {
          heading: "怎样在六只宝可梦的队伍里平衡属性？",
          paragraphs: [
            "平衡的队伍不会让三只或更多宝可梦叠在同一个弱点上，并且会带上抵抗或免疫主要攻击手所惧属性的成员。经典的防守核心——比如火、水、草，或妖精、龙、钢——之所以彼此保护，是因为每个成员都抵抗威胁其他成员的东西。",
            "在组队器里每加入一只宝可梦，防守矩阵就会统计有多少成员弱于或抵抗这 18 种属性，共同的漏洞立刻就能看出来。把相克表和矩阵配合着用：相克表解释单个对位，矩阵则展示整支队伍的形状。",
          ],
          links: [
            { href: "#/team", label: "检查队伍属性覆盖" },
            { href: "#/guides/first-vgc-team", label: "第一支 VGC 队伍指南" },
          ],
        },
      ],
      faq: [
        {
          q: "宝可梦一共有多少种属性？",
          a: "一共有 18 种官方属性：一般、火、水、电、草、冰、格斗、毒、地面、飞行、超能力、虫、岩石、幽灵、龙、恶、钢和妖精。",
        },
        {
          q: "哪种属性拥有的抗性最多？",
          a: "钢属性抵抗 18 种属性中的 10 种，并且免疫毒，是游戏中防守能力最强的属性。",
        },
        {
          q: "怎么检查一只双属性宝可梦？",
          a: "在属性相克表里分别查出它的两个属性，然后对每种攻击属性把两个倍率相乘：2× × 2× = 4×，2× × ½× = 1×，任何 0× 保持 0×。把这只宝可梦加入组队器的队伍后，防守矩阵会替你把整支队伍的乘法算好。",
        },
        {
          q: "属性相克表在不同世代之间有变化吗？",
          a: "有。本模拟器使用的是第六世代及以后的相克表，也就是引入了妖精属性的版本；当前赛制使用的正是这张表。",
        },
      ],
    },
  },
];

// A Map, not a plain object: a slug like "toString" or "__proto__" must miss
// instead of resolving to something on Object.prototype.
const GUIDE_BY_SLUG = new Map<string, GuideEntry>(GUIDES.map((entry) => [entry.slug, entry]));

export const GUIDE_SLUGS: GuideSlug[] = GUIDES.map((entry) => entry.slug);

/** Returns the guide for a slug, or null for anything unknown (typos, stale links). */
export function getGuide(slug: string | null | undefined): GuideEntry | null {
  if (!slug) return null;
  return GUIDE_BY_SLUG.get(slug) ?? null;
}

/** Picks the article text for an i18n language; anything non-Chinese falls back to English. */
export function guideForLanguage(entry: GuideEntry, language: string): GuideArticle {
  return language.toLowerCase().startsWith("zh") ? entry.zh : entry.en;
}

/** Stable DOM id for a section, used by the "In this guide" list. */
export function guideSectionId(slug: GuideSlug, index: number): string {
  return `guide-${slug}-section-${index + 1}`;
}
