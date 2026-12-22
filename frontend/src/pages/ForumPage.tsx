// Interactive Trainer Strategy Forum (Desktop & Mobile responsive, persisted in localStorage).

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAccount } from "../store/account";
import { PlusIcon, SearchIcon, SparklesIcon } from "../components/Icons";

type ForumTag = "Team Rate" | "MCTS" | "Tower" | "PvP";

interface ForumReply {
  id: string;
  author: string;
  body: string;
  createdAt: number;
}

interface ForumPost {
  id: string;
  title: string;
  body: string;
  tag: ForumTag;
  author: string;
  likes: number;
  liked?: boolean;
  createdAt: number;
  replies: ForumReply[];
}

const STORAGE_KEY = "pokemon-battle:forum-posts:v1";

const SEED_POSTS: ForumPost[] = [
  {
    id: "post-mcts-pivot",
    title: "MCTS Coach discovered a clean-sack pivot on Turn 3!",
    body: "Using MCTS Coach against Expert AI, sacrificing a low-HP lead instead of hard-switching gave my sweeper a free 100% entry and flipped the win-rate from 38% to 74%.",
    tag: "MCTS",
    author: "Red",
    likes: 18,
    createdAt: Date.now() - 86_400_000 * 2,
    replies: [
      {
        id: "rep-1",
        author: "Cynthia",
        body: "Clean sacks are huge in 6v6 singles — glad the depth-4 rollout catches that!",
        createdAt: Date.now() - 86_400_000,
      },
    ],
  },
  {
    id: "post-tower-band",
    title: "Battle Tower Floor 20+ Rain Core breakdown",
    body: "Pelipper + Swift Swim sweepers + Ferrothorn wall handles Band 3 hazards really smoothly. Remember to check the Floor Settlement screen before advancing!",
    tag: "Tower",
    author: "Lance",
    likes: 12,
    createdAt: Date.now() - 86_400_000,
    replies: [],
  },
  {
    id: "post-pvp-lobby",
    title: "Looking for BO3 PvP sparring partners (Lv.50 Singles)",
    body: "Drop your invite code or test your custom Pokémon Pool cores in PvP!",
    tag: "PvP",
    author: "Blue",
    likes: 9,
    createdAt: Date.now() - 3_600_000 * 5,
    replies: [],
  },
];

function loadPosts(): ForumPost[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return SEED_POSTS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : SEED_POSTS;
  } catch {
    return SEED_POSTS;
  }
}

export function ForumPage() {
  const { i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;
  const { account } = useAccount();

  const [posts, setPosts] = useState<ForumPost[]>(loadPosts);
  const [tagFilter, setTagFilter] = useState<"All" | ForumTag>("All");
  const [query, setQuery] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tag, setTag] = useState<ForumTag>("Team Rate");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(posts));
    } catch {
      // ignore storage quota
    }
  }, [posts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => {
      if (tagFilter !== "All" && p.tag !== tagFilter) return false;
      if (q && !`${p.title} ${p.body} ${p.author}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [posts, tagFilter, query]);

  const createPost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    const next: ForumPost = {
      id: `post-${Date.now()}`,
      title: title.trim(),
      body: body.trim(),
      tag,
      author: account?.displayName || account?.username || (isZh ? "训练家" : "Trainer"),
      likes: 1,
      liked: true,
      createdAt: Date.now(),
      replies: [],
    };
    setPosts((prev) => [next, ...prev]);
    setTitle("");
    setBody("");
    setComposerOpen(false);
  };

  const toggleLike = (id: string) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) }
          : p
      )
    );
  };

  const addReply = (postId: string) => {
    const text = (replyDrafts[postId] ?? "").trim();
    if (!text) return;
    const reply: ForumReply = {
      id: `rep-${Date.now()}`,
      author: account?.displayName || account?.username || (isZh ? "训练家" : "Trainer"),
      body: text,
      createdAt: Date.now(),
    };
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, replies: [...p.replies, reply] } : p))
    );
    setReplyDrafts((prev) => ({ ...prev, [postId]: "" }));
  };

  return (
    <div className="app flex flex-col gap-5 pb-24 lg:pb-8">
      <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-primary-text">
              <SparklesIcon size={13} />
              <span>{isZh ? "训练家讨论区" : "Trainer Forum"}</span>
            </div>
            <h2 className="m-0 mt-2.5 font-heading text-2xl font-semibold text-fg sm:text-3xl">
              {isZh ? "战术交流 · 配队讨论 · 战报分享" : "Strategy Board & Team Discussion"}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setComposerOpen((v) => !v)}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-on-primary sm:w-auto"
          >
            <PlusIcon size={14} />
            <span>{composerOpen ? (isZh ? "收起发帖" : "Cancel") : isZh ? "发布新帖" : "New Thread"}</span>
          </button>
        </div>
      </section>

      {composerOpen && (
        <form
          onSubmit={createPost}
          className="flex flex-col gap-3 rounded-3xl border border-primary/30 bg-surface-raised p-5 shadow-md"
        >
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              required
              placeholder={isZh ? "帖子标题…" : "Thread title…"}
              className="rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg"
            />
            <select
              value={tag}
              onChange={(e) => setTag(e.target.value as ForumTag)}
              className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-fg"
            >
              {(["Team Rate", "MCTS", "Tower", "PvP"] as ForumTag[]).map((tg) => (
                <option key={tg} value={tg}>
                  {tg}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={600}
            required
            placeholder={isZh ? "分享你的配队思路、对局复盘或问题…" : "Share your core, replay notes, or question…"}
            className="rounded-xl border border-border bg-surface p-3 text-sm text-fg"
          />
          <button
            type="submit"
            className="self-end rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-on-primary"
          >
            {isZh ? "发布帖子" : "Publish Post"}
          </button>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(["All", "Team Rate", "MCTS", "Tower", "PvP"] as const).map((tg) => (
            <button
              key={tg}
              type="button"
              onClick={() => setTagFilter(tg)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                tagFilter === tg
                  ? "border-primary bg-primary text-on-primary"
                  : "border-border bg-surface text-fg-secondary hover:bg-surface-hover"
              }`}
            >
              {tg}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <SearchIcon
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-secondary"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isZh ? "搜索讨论…" : "Search threads…"}
            className="w-full rounded-xl border border-border bg-surface py-1.5 pl-8 pr-3 text-xs text-fg"
          />
        </div>
      </div>

      {/* Threads */}
      <div className="flex flex-col gap-4">
        {filtered.map((post) => (
          <article
            key={post.id}
            className="flex flex-col gap-3 rounded-3xl border border-border bg-surface-raised p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-2xs font-bold text-primary-text">
                    {post.tag}
                  </span>
                  <small className="text-xs text-fg-secondary">
                    @{post.author} · {new Date(post.createdAt).toLocaleDateString()}
                  </small>
                </div>
                <h3 className="m-0 mt-1.5 font-heading text-base font-semibold text-fg sm:text-lg">
                  {post.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => toggleLike(post.id)}
                className={`rounded-full border px-3 py-1 text-xs font-bold ${
                  post.liked
                    ? "border-primary bg-primary/15 text-primary-text"
                    : "border-border bg-surface text-fg-secondary"
                }`}
              >
                ▲ {post.likes}
              </button>
            </div>

            <p className="m-0 text-sm leading-relaxed text-fg-secondary">{post.body}</p>

            {post.replies.length > 0 && (
              <div className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
                {post.replies.map((r) => (
                  <div key={r.id} className="text-xs">
                    <strong className="text-fg">@{r.author}:</strong>{" "}
                    <span className="text-fg-secondary">{r.body}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <input
                value={replyDrafts[post.id] ?? ""}
                onChange={(e) =>
                  setReplyDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") addReply(post.id);
                }}
                placeholder={isZh ? "写一条回复…" : "Write a reply…"}
                className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-fg"
              />
              <button
                type="button"
                onClick={() => addReply(post.id)}
                className="rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-fg hover:bg-surface-hover"
              >
                {isZh ? "回复" : "Reply"}
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
