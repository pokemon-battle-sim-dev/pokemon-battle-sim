import type { ReactNode } from "react";
import type { AccountProfile } from "../../data/accountStore";
import type { TrainerStats } from "../../utils/trainerProfile";
import { getBannerGradient } from "../../utils/trainerProfile";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { typeName } from "../../utils/format";
import { TypeIcon } from "../TypeIcon";
import { PencilIcon, PokeballIcon } from "../Icons";
import { getTrainerDisplayId, getTrainerLevel } from "./accountArtModel";

export function ProfileBannerCard({
  account,
  trainerStats,
  isZh,
  editing,
  onToggleEdit,
  children,
}: {
  account: AccountProfile;
  trainerStats: TrainerStats;
  isZh: boolean;
  editing: boolean;
  onToggleEdit: () => void;
  children?: ReactNode;
}) {
  const avatar = account.avatarSpecies || "pikachu";
  const level = getTrainerLevel(trainerStats.points);
  const displayId = getTrainerDisplayId(account.username);
  const activeTitle = trainerStats.activeTitle;
  const stats = [
    { label: isZh ? "胜场" : "Wins", value: trainerStats.wins },
    { label: isZh ? "胜率" : "Win rate", value: `${trainerStats.winRate}%` },
    { label: isZh ? "积分" : "Points", value: trainerStats.points },
    { label: isZh ? "已存队伍" : "Teams", value: account.savedTeams.length },
  ];

  return (
    <section
      className="acct-profile-card"
      aria-labelledby="acct-profile-name"
      data-testid="acct-profile-card"
    >
      <div
        className="acct-profile-cover"
        style={{ background: getBannerGradient(account.bannerColor) }}
        aria-hidden="true"
      >
        <PokeballIcon size={96} />
      </div>
      <div className="acct-profile-body">
        <div className="acct-profile-top">
          <div className="acct-avatar-ring">
            <img
              src={getPokemonImage(avatar, "full")}
              alt={isZh ? `${account.displayName} 的头像` : `${account.displayName}'s avatar`}
              draggable={false}
            />
          </div>
          <div className="acct-profile-identity">
            <div className="acct-profile-nameline">
              <h2 id="acct-profile-name">{account.displayName}</h2>
              <span className="acct-handle">@{account.username}</span>
            </div>
            <div className="acct-profile-meta">
              <span>
                <small>{isZh ? "等级" : "Lv"}</small>
                <b>{level}</b>
              </span>
              <span>
                <small>ID</small>
                <b>{displayId}</b>
              </span>
              <span className="acct-profile-sync">
                <i aria-hidden="true" />
                {isZh ? "已同步" : "Synced"}
              </span>
            </div>
          </div>
        </div>

        <dl className="acct-profile-stats">
          {stats.map((stat) => (
            <div key={stat.label} className="acct-profile-stat">
              <dd>{stat.value}</dd>
              <dt>{stat.label}</dt>
            </div>
          ))}
        </dl>

        <div className="acct-profile-tags">
          <span className={`title-badge tone-${activeTitle.tone}`}>
            {isZh ? activeTitle.nameZh : activeTitle.nameEn}
          </span>
          {account.favoriteType && (
            <span className="nav-chip acct-fav-chip">
              <TypeIcon type={account.favoriteType} size={13} />
              <span>{typeName(account.favoriteType)}</span>
            </span>
          )}
        </div>

        <p className="acct-bio">
          {account.bio ||
            (isZh
              ? "这位训练家还没有写下个人宣言。点击下方按钮自定义头像、横幅、简介与头衔。"
              : "No trainer motto yet. Click Edit Profile to customize your avatar, banner, bio, and title.")}
        </p>

        <div className="acct-profile-actions">
          <button
            type="button"
            className="nav-btn nav-btn-secondary acct-edit-btn"
            onClick={onToggleEdit}
            aria-expanded={editing}
            aria-controls="acct-profile-edit"
          >
            <PencilIcon size={14} />
            <span>
              {editing ? (isZh ? "取消编辑" : "Cancel") : isZh ? "编辑个人资料" : "Edit Profile"}
            </span>
          </button>
        </div>

        {editing && (
          <div id="acct-profile-edit" className="acct-profile-edit">
            {children}
          </div>
        )}
      </div>
    </section>
  );
}
