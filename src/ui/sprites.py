"""Select, load, cache, and render Pokémon images from separate backends.

Local mode checks both conventional project-root assets and the current
legacy src/assets location. Online mode calls only
src.api.get_pokemon_sprite_image(). There is no fallback between modes.
"""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Optional

import streamlit as st

from src.api import get_pokemon_sprite_image


# src/ui/sprites.py -> project root
PROJECT_ROOT = Path(__file__).resolve().parents[2]

# Preferred location is <project-root>/assets. Also check <project-root>/src/assets
# because the previous download script may have created assets there.
ASSET_ROOTS = (
    PROJECT_ROOT / "assets",
    PROJECT_ROOT / "src" / "assets",
)
SUPPORTED_EXTENSIONS = (".webp", ".png", ".jpg", ".jpeg")


def _asset_directories() -> tuple[Path, ...]:
    """Return optimized/original image directories in search order."""
    directories = []
    for root in ASSET_ROOTS:
        directories.append(root / "pokemon_optimized")
        directories.append(root / "pokemon")
    return tuple(directories)


SPRITE_DIRECTORIES = _asset_directories()


# ---------------------------------------------------------------------------
# Source selector
# ---------------------------------------------------------------------------

def render_sprite_source_selector() -> None:
    """Show two explicit buttons in the sidebar to switch image backends."""
    if "sprite_source" not in st.session_state:
        st.session_state["sprite_source"] = "local"

    current = st.session_state["sprite_source"]
    st.sidebar.markdown("### 图片来源（调试）")
    local_col, online_col = st.sidebar.columns(2)

    with local_col:
        if st.button(
            "本地资源",
            key="sprite_source_local_button",
            type="primary" if current == "local" else "secondary",
            use_container_width=True,
        ):
            if current != "local":
                st.session_state["sprite_source"] = "local"
                st.rerun()

    with online_col:
        if st.button(
            "在线 PokéAPI",
            key="sprite_source_online_button",
            type="primary" if current == "online" else "secondary",
            use_container_width=True,
        ):
            if current != "online":
                st.session_state["sprite_source"] = "online"
                st.rerun()

    label = "本地 assets 文件" if current == "local" else "在线 PokéAPI"
    st.sidebar.caption(f"当前图片来源：{label}")


# ---------------------------------------------------------------------------
# Local image backend
# ---------------------------------------------------------------------------

def get_local_sprite_path(name: str) -> Optional[Path]:
    """Find a local image; this function never contacts a remote service."""
    safe_name = name.strip().lower()
    if not safe_name:
        return None

    for directory in SPRITE_DIRECTORIES:
        for suffix in SUPPORTED_EXTENSIONS:
            path = directory / f"{safe_name}{suffix}"
            try:
                if path.is_file() and path.stat().st_size > 0:
                    return path
            except OSError:
                continue

    return None


@st.cache_data(show_spinner=False, max_entries=512)
def _read_local_image_bytes(path_string: str, modified_ns: int) -> bytes:
    """Read local image bytes and cache by path and modification timestamp."""
    return Path(path_string).read_bytes()


def get_local_sprite_bytes(name: str) -> Optional[bytes]:
    """Return cached bytes for a local image, or None if it is missing."""
    path = get_local_sprite_path(name)
    if path is None:
        return None

    try:
        stat = path.stat()
        return _read_local_image_bytes(str(path), stat.st_mtime_ns)
    except OSError as exc:
        print(f"[LOCAL SPRITE ERROR] {name}: {exc}")
        return None


def _render_local_gallery(names: tuple[str, ...]) -> None:
    columns = st.columns(len(names))

    for column, name in zip(columns, names):
        normalized_name = name.strip().lower()
        with column:
            image_bytes = get_local_sprite_bytes(normalized_name)
            if image_bytes:
                st.image(
                    image_bytes,
                    width=180,
                    caption=normalized_name.replace("-", " ").title(),
                )
            else:
                st.warning(f"{normalized_name.title()}: 本地图片未找到")
                st.caption("已检查以下目录：")
                for directory in SPRITE_DIRECTORIES:
                    st.caption(str(directory))


# ---------------------------------------------------------------------------
# Online image backend
# ---------------------------------------------------------------------------

@st.cache_resource
def get_sprite_executor() -> ThreadPoolExecutor:
    """Create one shared worker pool for online image downloads."""
    return ThreadPoolExecutor(max_workers=4)


def get_online_sprite_future(name: str):
    """Get a per-session Future for one online Pokémon image request."""
    normalized_name = name.strip().lower()
    futures = st.session_state.setdefault("online_sprite_futures", {})
    future = futures.get(normalized_name)

    if future is None:
        print(f"[ONLINE SPRITE REQUEST] {normalized_name}")
        future = get_sprite_executor().submit(
            get_pokemon_sprite_image,
            normalized_name,
        )
        futures[normalized_name] = future

    return future


@st.fragment(run_every="1s")
def _render_online_gallery() -> None:
    """Render online images asynchronously without blocking the main screen."""
    names = st.session_state.get("_sprite_gallery_names", ())
    if not names:
        return

    columns = st.columns(len(names))

    for column, name in zip(columns, names):
        normalized_name = name.strip().lower()
        with column:
            future = get_online_sprite_future(normalized_name)

            if not future.done():
                st.caption(f"{normalized_name.title()}: 在线图片加载中...")
                continue

            try:
                image_bytes = future.result()
            except Exception as exc:
                print(f"[ONLINE SPRITE ERROR] {normalized_name}: {exc}")
                image_bytes = None

            if image_bytes:
                st.image(
                    image_bytes,
                    width=180,
                    caption=normalized_name.replace("-", " ").title(),
                )
            else:
                st.warning(f"{normalized_name.title()}: 在线图片加载失败")
                if st.button(
                    "重试在线图片",
                    key=f"retry_online_sprite_{normalized_name}",
                ):
                    st.session_state["online_sprite_futures"].pop(
                        normalized_name, None
                    )
                    st.rerun()


# ---------------------------------------------------------------------------
# Public renderer
# ---------------------------------------------------------------------------

def render_sprite_gallery() -> None:
    """Render the gallery using the selected, isolated image backend."""
    names = tuple(
        name.strip().lower()
        for name in st.session_state.get("_sprite_gallery_names", ())
        if isinstance(name, str) and name.strip()
    )
    if not names:
        return

    if st.session_state.get("sprite_source", "local") == "online":
        _render_online_gallery()
    else:
        _render_local_gallery(names)


if __name__ == "__main__":
    print(f"Project root: {PROJECT_ROOT}")
    print("Checking local sprite directories:")
    for directory in SPRITE_DIRECTORIES:
        print(f"  {directory} | exists={directory.is_dir()}")
    print(f"Pikachu path: {get_local_sprite_path('pikachu')}")
