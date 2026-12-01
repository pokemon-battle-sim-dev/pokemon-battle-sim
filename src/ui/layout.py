"""Shared screen-layout presets for the Streamlit interface.

AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
"""

import streamlit as st


LAYOUT_LABELS = {
    "auto": "自动适配",
    "laptop": "小屏笔记本 · 1366×768",
    "standard": "标准屏幕 · 1600×900",
    "large": "大屏幕 · 1920×1080",
}

_LAYOUT_DIMENSIONS = {
    "auto": ("1600px", "clamp(.65rem, 1.4vh, 1.2rem)", "clamp(1rem, 2.5vw, 2rem)", "clamp(.4rem, .85vw, .8rem)", "2.55rem", "280px"),
    "laptop": ("1366px", ".55rem", "1rem", ".38rem", "2.15rem", "170px"),
    "standard": ("1600px", ".85rem", "1.55rem", ".62rem", "2.4rem", "240px"),
    "large": ("1840px", "1.2rem", "2rem", ".85rem", "2.65rem", "320px"),
}


def layout_label(value: str) -> str:
    """Return the user-facing label for a layout preset."""
    return LAYOUT_LABELS.get(value, LAYOUT_LABELS["auto"])


def render_layout_selector(compact: bool = False) -> None:
    """Render the shared layout choice on the landing and in-game screens."""
    st.selectbox(
        "界面布局",
        list(LAYOUT_LABELS),
        format_func=layout_label,
        key="layout_preset",
        label_visibility="collapsed" if compact else "visible",
        help="选择界面密度；不会更改电脑的系统显示分辨率。",
    )


def apply_layout_styles() -> None:
    """Apply spacing and size rules for the selected viewport preset."""
    preset = st.session_state.get("layout_preset", "auto")
    max_width, top_pad, side_pad, block_gap, button_height, image_height = (
        _LAYOUT_DIMENSIONS.get(preset, _LAYOUT_DIMENSIONS["auto"])
    )
    st.markdown(
        f"""
        <style>
        [data-testid="stMainBlockContainer"] {{
            box-sizing: border-box;
            width: 100%;
            max-width: {max_width} !important;
            padding-top: {top_pad} !important;
            padding-right: {side_pad} !important;
            padding-bottom: .65rem !important;
            padding-left: {side_pad} !important;
        }}
        section.main [data-testid="stVerticalBlock"] {{
            gap: {block_gap} !important;
        }}
        div[data-testid="stButton"] > button {{
            min-height: {button_height};
        }}
        div[data-testid="stMetric"] {{
            padding: .12rem .2rem;
        }}
        div[data-testid="stMetricLabel"] {{
            font-size: .74rem;
        }}
        div[data-testid="stMetricValue"] {{
            font-size: 1.3rem;
        }}
        [data-testid="stImage"] img {{
            max-height: {image_height};
            object-fit: contain;
        }}
        @media (max-width: 1100px) {{
            [data-testid="stMainBlockContainer"] {{
                padding-right: .8rem !important;
                padding-left: .8rem !important;
            }}
            section.main [data-testid="stVerticalBlock"] {{
                gap: .42rem !important;
            }}
        }}
        @media (max-height: 820px) {{
            [data-testid="stMainBlockContainer"] {{
                padding-top: .45rem !important;
                padding-bottom: .35rem !important;
            }}
            section.main [data-testid="stVerticalBlock"] {{
                gap: .38rem !important;
            }}
            section.main h1 {{
                margin-top: .15rem !important;
                margin-bottom: .25rem !important;
                font-size: 1.75rem !important;
            }}
            section.main h2, section.main h3 {{
                margin-top: .25rem !important;
                margin-bottom: .2rem !important;
            }}
            div[data-testid="stButton"] > button {{
                min-height: 2.05rem !important;
            }}
            .pokemon-hero {{
                padding: 1.35rem !important;
                border-radius: 22px !important;
            }}
            .pokemon-orbit {{
                min-height: 145px !important;
            }}
            .pokeball {{
                width: 145px !important;
                border-width: 7px !important;
            }}
        }}
        @media (max-height: 680px) {{
            section.main h1 {{ font-size: 1.45rem !important; }}
            [data-testid="stImage"] img {{ max-height: 125px; }}
            div[data-testid="stMetricValue"] {{ font-size: 1.05rem; }}
        }}
        </style>
        """,
        unsafe_allow_html=True,
    )
