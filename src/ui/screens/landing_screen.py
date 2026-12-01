"""Landing page and first-load flow for the simulator.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

from concurrent.futures import ThreadPoolExecutor
import math
import time

import streamlit as st

from src.api import POKEAPI_BASE_URL
from src.ui.cache import get_pokedex_catalog
from src.ui.layout import render_layout_selector


@st.cache_resource
def _catalog_loader_executor() -> ThreadPoolExecutor:
    """Keep a worker alive so data loading never blocks page interactions."""
    return ThreadPoolExecutor(max_workers=1)


def _start_catalog_load() -> None:
    """Start one background catalog request for this browser session."""
    if st.session_state.get("_catalog_future") is not None:
        return
    st.session_state["_catalog_started_at"] = time.monotonic()
    st.session_state["_catalog_future"] = _catalog_loader_executor().submit(
        get_pokedex_catalog,
        limit=151,
        base_url=POKEAPI_BASE_URL,
    )


@st.fragment(run_every=0.5)
def _render_catalog_loading() -> None:
    """Poll the background request without blocking other page controls."""
    future = st.session_state.get("_catalog_future")
    if future is None:
        return

    if future.done():
        try:
            catalog = future.result()
            if not catalog.get("names"):
                raise RuntimeError("本地 PokéAPI 没有返回宝可梦资料。")
            st.session_state["_catalog_ready"] = True
            st.session_state["_catalog_summary"] = (
                len(catalog["names"]),
                len(catalog["moves"]),
            )
        except Exception as exc:
            st.session_state["_catalog_load_error"] = str(exc)
        finally:
            st.session_state.pop("_catalog_future", None)
            st.session_state.pop("_catalog_started_at", None)
        st.rerun()

    started_at = st.session_state.get("_catalog_started_at", time.monotonic())
    elapsed = max(0.0, time.monotonic() - started_at)
    # The local API does not report an exact percentage; keep this estimate
    # moving while the worker continues independently of UI interactions.
    ratio = min(0.94, 0.94 * (1 - math.exp(-elapsed / 8)))
    if ratio < 0.2:
        message = "第 1 步 / 3：连接本地 PokéAPI"
    elif ratio < 0.72:
        message = "第 2 步 / 3：并发读取宝可梦、特性和招式资料"
    else:
        message = "第 3 步 / 3：写入磁盘缓存并预热内存图鉴"

    st.markdown("### 首次加载并建立本地图鉴缓存")
    st.caption(message)
    st.progress(ratio, text=f"数据加载进度 · {int(ratio * 100)}%")


def render_landing_screen() -> None:
    """Show the title screen, preload data on demand, then offer game entry."""
    st.markdown(
        """
        <style>
        .block-container {padding-top: 2.4rem; max-width: 1180px;}
        .pokemon-hero {
            display: grid;
            grid-template-columns: minmax(0, 1.2fr) minmax(220px, .8fr);
            align-items: center;
            gap: 1.5rem;
            overflow: hidden;
            padding: clamp(2rem, 6vw, 5rem);
            border: 1px solid rgba(255,255,255,.14);
            border-radius: 30px;
            background:
                radial-gradient(circle at 85% 18%, rgba(255,255,255,.18), transparent 22%),
                linear-gradient(128deg, #142b52 0%, #183f74 48%, #b6334b 100%);
            color: #fff;
            box-shadow: 0 24px 70px rgba(8, 20, 44, .28);
        }
        .pokemon-kicker {
            color: #ffe8a3;
            font-size: .82rem;
            font-weight: 800;
            letter-spacing: .18em;
            text-transform: uppercase;
        }
        .pokemon-title {
            margin: .65rem 0 .8rem;
            color: #fff;
            font-size: clamp(2.5rem, 6vw, 4.6rem);
            font-weight: 900;
            letter-spacing: -.045em;
            line-height: 1.02;
        }
        .pokemon-subtitle {
            max-width: 38rem;
            color: rgba(255,255,255,.82);
            font-size: 1.08rem;
            line-height: 1.7;
        }
        .pokemon-orbit {
            display: grid;
            min-height: 230px;
            place-items: center;
        }
        @media (max-width: 760px) {
            .pokemon-hero {grid-template-columns: 1fr;}
            .pokemon-orbit {min-height: 180px;}
        }
        .pokeball {
            position: relative;
            width: clamp(145px, 20vw, 220px);
            aspect-ratio: 1;
            overflow: hidden;
            border: 10px solid rgba(255,255,255,.92);
            border-radius: 50%;
            background: linear-gradient(#ef4b57 0 47%, #192744 47% 54%, #f6f7fb 54% 100%);
            box-shadow: 0 18px 50px rgba(0,0,0,.3), inset -12px -14px 24px rgba(0,0,0,.12);
            transform: rotate(-14deg);
        }
        .pokeball-center {
            position: absolute;
            top: 50%;
            left: 50%;
            width: 31%;
            aspect-ratio: 1;
            border: 9px solid #192744;
            border-radius: 50%;
            background: #fff;
            box-shadow: inset 0 0 0 7px #e9edf4;
            transform: translate(-50%, -50%);
        }
        .pokemon-feature {
            display: inline-block;
            margin: 1.2rem .45rem 0 0;
            padding: .45rem .75rem;
            border: 1px solid rgba(255,255,255,.22);
            border-radius: 999px;
            background: rgba(255,255,255,.1);
            color: rgba(255,255,255,.92);
            font-size: .84rem;
        }
        </style>
        <section class="pokemon-hero">
          <div>
            <div class="pokemon-kicker">Single-player battle simulator</div>
            <div class="pokemon-title">Pokémon<br>Battle Simulator</div>
            <div class="pokemon-subtitle">
              组建你的宝可梦，搭配特性与招式，在本地图鉴数据的支持下开始一场对战。
            </div>
            <span class="pokemon-feature">本地资料缓存</span>
            <span class="pokemon-feature">自定义队伍</span>
            <span class="pokemon-feature">宝可梦图鉴</span>
          </div>
          <div class="pokemon-orbit"><div class="pokeball"><div class="pokeball-center"></div></div></div>
        </section>
        """,
        unsafe_allow_html=True,
    )

    st.write("")
    layout_columns = st.columns([1.15, 2.85])
    with layout_columns[0]:
        render_layout_selector()
    with layout_columns[1]:
        st.caption("布局设置会在准备队伍和战斗页面持续生效，可在页面右上角调整。")

    if not st.session_state.get("_catalog_ready"):
        load_error = st.session_state.get("_catalog_load_error")
        if load_error:
            st.error("无法加载图鉴数据，请确认本地 PokéAPI 正在运行。")
            st.caption(f"当前 API 地址：{POKEAPI_BASE_URL} · {load_error}")
            if st.button("重新加载数据", type="primary", use_container_width=True):
                st.session_state.pop("_catalog_load_error", None)
                try:
                    _start_catalog_load()
                except Exception as exc:
                    st.session_state["_catalog_load_error"] = str(exc)
                st.rerun()
        else:
            if st.session_state.get("_catalog_future") is None:
                try:
                    _start_catalog_load()
                except Exception as exc:
                    st.session_state["_catalog_load_error"] = str(exc)
                    st.rerun()
            _render_catalog_loading()

    if st.session_state.get("_catalog_ready"):
        pokemon_count, move_count = st.session_state.get(
            "_catalog_summary", (151, 0)
        )
        st.success(
            f"数据加载与缓存已完成：{pokemon_count} 只宝可梦 · "
            f"{move_count} 种招式。现在可以开始游戏。"
        )
        if st.button("开始游戏  →", type="primary", use_container_width=True):
            st.session_state.screen = "init"
            st.rerun()
        st.caption("招式实验室入口位于侧边栏，并复用刚刚建立的缓存。")

