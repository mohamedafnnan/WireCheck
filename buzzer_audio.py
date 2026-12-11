"""Streamlit bridge for the opt-in, browser-local buzzer microphone probe."""
from pathlib import Path

import streamlit.components.v1 as components

_component = components.declare_component(
    "wirecheck_buzzer_audio", path=str(Path(__file__).with_name("buzzer_audio_component"))
)


def buzzer_audio(*, key=None, active=False, height=120):
    """Render the component; it requests microphone permission only when active."""
    return _component(active=bool(active), key=key, default=None, height=height)
