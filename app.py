"""WireCheck dashboard.  Run:  streamlit run app.py"""
import json
import os
import time
import base64
import io
from pathlib import Path

import pandas as pd
import plotly.graph_objects as go
import streamlit as st
import streamlit.components.v1 as components

from rules import MAX_PARTS, PINS, TYPES, problems, validate_project
from station import SIM_STATES, SIMULATOR, WIFI, Station, ports
from audio_detection import classify_buzzer_audio
from buzzer_audio import buzzer_audio
from wirecheck_import import parse_wirecheck_bytes, project_to_document
from logic_analyzer import analyze_capture, parse_capture_bytes

SAVED = Path(__file__).with_name("components.json")
DEFAULT = dict(sda=21, scl=22, vcc_sense=None, gnd_sense=None, parts=[dict(name="OLED", type="I", arg=0x3C),
                                      dict(name="Buzzer", type="Z", arg=25)])
COLOURS = {"ok": "#2e9e5b", "fault": "#d64545", "check": "#d99a00", "unknown": "#8a8f98"}
LABELS = {"ok": "OK", "fault": "FAULT", "check": "check", "unknown": "not known"}
KNOWN = {"OLED": "0x3C", "BMP280": "0x76", "MPU6050": "0x68", "Other": ""}
MODEL = Path(__file__).with_name("assets") / "esp32-devkit-board.glb"
FIRMWARE = Path(__file__).with_name("firmware") / "wirecheck_i2c" / "wirecheck_i2c.ino"

st.set_page_config(page_title="WireCheck", layout="wide")


@st.cache_resource
def get_station():
    return Station()


station = get_station()
if "project" not in st.session_state:
    load_warning = ""
    try:
        candidate = json.loads(SAVED.read_text())
        errors = validate_project(candidate)
        if errors:
            raise ValueError("; ".join(errors))
        st.session_state.project = candidate
    except (OSError, ValueError):
        st.session_state.project = json.loads(json.dumps(DEFAULT))
        load_warning = "Saved components.json was invalid, so WireCheck loaded the safe default project."
    st.session_state.load_warning = load_warning
project = st.session_state.project
parts = project["parts"]

if st.session_state.get("load_warning"):
    st.warning(st.session_state.load_warning)


def clock(ts):
    return time.strftime("%H:%M:%S", time.localtime(ts))


def save():
    errors = validate_project(project)
    if errors:
        st.error("Cannot save project: " + "; ".join(errors))
        return False
    try:
        SAVED.write_text(json.dumps(project, indent=2))
    except OSError as exc:
        st.error(f"Cannot save components.json: {exc}")
        return False
    return True


def pinout_rows():
    assigned = {project["sda"]: "I²C SDA", project["scl"]: "I²C SCL"}
    if project.get("vcc_sense") is not None:
        assigned[project["vcc_sense"]] = "VCC ADC sense"
    if project.get("gnd_sense") is not None:
        assigned[project["gnd_sense"]] = "Ground ADC sense"
    for part in parts:
        if part["type"] != "I":
            assigned[part["arg"]] = f"{part['name']} ({TYPES[part['type']][0]})"
    return [{"gpio": pin, "role": assigned.get(pin, "free supported GPIO"),
             "configured": pin in assigned} for pin in PINS]


def pinout_markdown(rows):
    lines = ["# WireCheck GPIO pinout", "", "| GPIO | Role | Configured |", "|---:|---|:---:|"]
    lines.extend(f"| {row['gpio']} | {row['role']} | {'yes' if row['configured'] else 'no'} |" for row in rows)
    lines.extend(["", f"I²C SDA: GPIO{project['sda']}", f"I²C SCL: GPIO{project['scl']}",
                  f"VCC ADC sense: {project.get('vcc_sense') or 'not configured'}",
                  f"Ground ADC sense: {project.get('gnd_sense') or 'not configured'}", ""])
    return "\n".join(lines)


def pinout_csv(rows):
    output = io.StringIO()
    output.write("gpio,role,configured\n")
    output.writelines(f"{row['gpio']},{json.dumps(row['role'])},{str(row['configured']).lower()}\n" for row in rows)
    return output.getvalue()


def where(d):
    if d["type"] == "I":
        return f"{hex(d['arg'])} on GPIO{project['sda']}/{project['scl']}"
    return f"GPIO{d['arg']}"


def overview_figure(view):
    n = max(len(view), 1)
    fig = go.Figure()
    fig.add_shape(type="rect", x0=0, x1=1.2, y0=0.4, y1=n + 0.6, line=dict(color="#4a5568", width=2),
                  fillcolor="rgba(120,130,150,0.12)")
    fig.add_annotation(x=0.6, y=(n + 1) / 2, text="<b>ESP32</b>", showarrow=False)
    for i, d in enumerate(view):
        y, colour = n - i, COLOURS[d["state"]]
        fig.add_trace(go.Scatter(x=[1.2, 4], y=[y, y], mode="lines", hoverinfo="skip",
                                 line=dict(color=colour, width=6,
                                           dash="solid" if d["state"] == "ok" else "dash")))
        fig.add_shape(type="rect", x0=4, x1=6, y0=y - 0.35, y1=y + 0.35,
                      line=dict(color=colour, width=3))
        fig.add_annotation(x=5, y=y, text=f"<b>{d['name']}</b>", showarrow=False)
        fig.add_annotation(x=2.6, y=y + 0.27, text=f"{where(d)} · {LABELS[d['state']]}",
                           showarrow=False, font=dict(color=colour))
    fig.update_layout(height=90 + 85 * n, margin=dict(l=0, r=0, t=0, b=0), showlegend=False,
                      xaxis=dict(visible=False, range=[-0.1, 6.1], fixedrange=True),
                      yaxis=dict(visible=False, range=[0.3, n + 0.7], fixedrange=True))
    return fig


def topology_3d_figure(view):
    """Schematic 3D view driven by the same live status data as the 2D view."""
    fig = go.Figure()
    positions = {"ESP32": (0, 0, 0)}
    n = max(len(view), 1)
    for i, d in enumerate(view):
        positions[d["name"]] = (4, (i - (n - 1) / 2) * 2.0, 0.6)
    rails = {"VCC": (-2, 3.0, 1.5), "GND": (-2, 1.0, 1.5),
             "SDA": (-2, -1.0, 1.5), "SCL": (-2, -3.0, 1.5)}
    used_rails = {wire for d in view for wire in d["wires"] if wire in rails}

    def add_edge(start, end, label, state):
        colour = COLOURS.get(state, COLOURS["unknown"])
        fig.add_trace(go.Scatter3d(
            x=[start[0], end[0]], y=[start[1], end[1]], z=[start[2], end[2]],
            mode="lines", line=dict(color=colour, width=8,
                                     dash="solid" if state == "ok" else "dash"),
            hovertemplate=f"{label} · {LABELS.get(state, state)}<extra></extra>",
            showlegend=False))

    for rail in used_rails:
        add_edge(positions["ESP32"], rails[rail], f"ESP32 → {rail}", "ok")
    for d in view:
        component = positions[d["name"]]
        for wire, state in d["wires"].items():
            start = rails[wire] if wire in rails else positions["ESP32"]
            add_edge(start, component, f"{d['name']} · {wire}", state)

    if used_rails:
        rail_points = [rails[name] for name in used_rails]
        fig.add_trace(go.Scatter3d(
            x=[p[0] for p in rail_points], y=[p[1] for p in rail_points], z=[p[2] for p in rail_points],
            mode="markers+text", marker=dict(size=9, color="#687386"), text=list(used_rails),
            textposition="middle left", hoverinfo="text", hovertext=[f"Shared {name} rail" for name in used_rails],
            showlegend=False))
    fig.add_trace(go.Scatter3d(
        x=[0], y=[0], z=[0], mode="markers+text", marker=dict(size=18, color="#506784", symbol="diamond"),
        text=["ESP32"], textposition="bottom center", hoverinfo="text", showlegend=False))
    fig.add_trace(go.Scatter3d(
        x=[positions[d["name"]][0] for d in view], y=[positions[d["name"]][1] for d in view],
        z=[positions[d["name"]][2] for d in view], mode="markers+text",
        marker=dict(size=13, color=[COLOURS[d["state"]] for d in view]),
        text=[d["name"] for d in view], textposition="middle right", hoverinfo="text",
        hovertext=[f"{d['name']} · {LABELS[d['state']]}" for d in view], showlegend=False))
    fig.update_layout(height=max(520, 150 + 95 * n), margin=dict(l=0, r=0, t=10, b=0), showlegend=False,
                      scene=dict(xaxis=dict(visible=False), yaxis=dict(visible=False), zaxis=dict(visible=False),
                                 bgcolor="rgba(0,0,0,0)", camera=dict(eye=dict(x=1.55, y=1.55, z=1.2))))
    return fig


with st.sidebar:
    st.header("Board")
    port = st.selectbox("Connection", ports())
    st.button("Refresh ports", width="stretch")
    if port == WIFI:
        st.caption(f"Board: {station.board_ip or 'waiting...'} · same hotspot as this laptop")
        if not os.environ.get("WIRECHECK_WIFI_TOKEN"):
            st.error("Wi-Fi commands disabled. Set WIRECHECK_WIFI_TOKEN before connecting.")

    st.header("Components")
    for i, p in enumerate(parts):
        a, b = st.columns([4, 1])
        a.write(f"**{p['name']}** · " + (hex(p["arg"]) if p["type"] == "I" else f"GPIO{p['arg']}"))
        if b.button("✕", key=f"del-{i}", help=f"Remove {p['name']}"):
            parts.pop(i)
            save()
            st.rerun()

    with st.expander("Add a component", expanded=not parts):
        kind = st.selectbox("Type", list(TYPES), format_func=lambda k: TYPES[k][0])
        if kind == "I":
            preset = st.selectbox("Device", list(KNOWN))
            name = st.text_input("Name", "My device" if preset == "Other" else preset, key=f"n-{preset}")
            text = st.text_input("Address (hex)", KNOWN[preset], key=f"a-{preset}")
            try:
                arg = int(text, 16)
            except ValueError:
                arg = None
        else:
            name = st.text_input("Name", TYPES[kind][0].split(" (")[0], key=f"n-{kind}")
            used = ({p["arg"] for p in parts if p["type"] != "I"} |
                    {project["sda"], project["scl"], project.get("vcc_sense"), project.get("gnd_sense")})
            arg = st.selectbox("Signal pin", [p for p in PINS if p not in used])
        if st.button("Add", type="primary", width="stretch", disabled=len(parts) >= MAX_PARTS):
            new = dict(name=name.strip(), type=kind, arg=arg)
            found = (["Enter a name and a valid address"] if not new["name"] or arg is None
                     else problems(parts + [new], project["sda"], project["scl"]))
            if found:
                st.error("; ".join(found))
            else:
                parts.append(new)
                save()
                st.rerun()

    with st.expander("I2C bus pins"):
        for key, label in (("sda", "SDA pin"), ("scl", "SCL pin")):
            occupied = ({p["arg"] for p in parts if p["type"] != "I"} |
                        {project.get("vcc_sense"), project.get("gnd_sense"), project["sda" if key == "scl" else "scl"]})
            choices = [pin for pin in PINS if pin == project[key] or pin not in occupied]
            value = st.selectbox(label, choices, index=choices.index(project[key]))
            if value != project[key]:
                old = project[key]
                project[key] = value
                if not save():
                    project[key] = old
                    st.rerun()
    with st.expander("Optional VCC and ground sense"):
        st.caption("For isolated, disconnected low-voltage experiments only. VCC needs the 100 kΩ/33 kΩ divider; ground is a low-current weak-pull presence check. Neither measures resistance or proves safety-ground integrity.")
        for key, label in (("vcc_sense", "VCC ADC sense"), ("gnd_sense", "Ground ADC sense")):
            occupied = ({project.get("sda"), project.get("scl"),
                         project.get("gnd_sense" if key == "vcc_sense" else "vcc_sense")} |
                        {p["arg"] for p in parts if p["type"] != "I"})
            choices = [None] + [pin for pin in (32, 33)
                                if pin == project.get(key) or pin not in occupied]
            current = project.get(key)
            value = st.selectbox(label, choices, index=choices.index(current) if current in choices else 0,
                                 format_func=lambda pin: "Not configured" if pin is None else f"GPIO{pin}", key=f"sense-{key}")
            if value != current:
                old = current
                project[key] = value
                if not save():
                    project[key] = old
                    st.rerun()
    with st.expander("Export pinout"):
        rows = pinout_rows()
        st.download_button("Download pinout (.md)", pinout_markdown(rows), "wirecheck_pinout.md", "text/markdown", on_click="ignore")
        st.download_button("Download pinout (.json)", json.dumps(dict(sda=project["sda"], scl=project["scl"],
                                                                           vcc_sense=project.get("vcc_sense"),
                                                                           gnd_sense=project.get("gnd_sense"),
                                                                           pins=rows), indent=2), "wirecheck_pinout.json", "application/json", on_click="ignore")
        st.download_button("Download pinout (.csv)", pinout_csv(rows), "wirecheck_pinout.csv", "text/csv", on_click="ignore")
    with st.expander("Import AI-generated wiring"):
        st.caption("Upload a WireCheck JSON artifact, or Markdown/text containing one fenced JSON artifact. The imported project drives the existing wiring diagrams and diagnostics.")
        import_file = st.file_uploader("WireCheck interchange file", type=["json", "wirecheck", "md", "txt"], key="wirecheck-import-file")
        if st.button("Import into dashboard", disabled=import_file is None):
            try:
                imported = parse_wirecheck_bytes(import_file.getvalue())
                st.session_state.project = imported
                st.session_state.load_warning = ""
                save()
                st.rerun()
            except (ValueError, UnicodeDecodeError) as exc:
                st.error(f"Import rejected: {exc}")
        st.download_button("Download current AI artifact (.json)", json.dumps(project_to_document(project), indent=2), "wirecheck.project.json", "application/json", on_click="ignore")
    with st.expander("Logic analyzer capture"):
        st.caption("Upload decoded I²C CSV/JSON or sampled CSV with timestamp, SDA, and SCL columns. Files are analyzed locally in this app session; capture evidence is not saved to the project or event database.")
        example = Path(__file__).with_name("tests") / "fixtures" / "logic_analyzer_ack.csv"
        if example.exists():
            st.download_button("Download example capture", example.read_bytes(), "wirecheck_i2c_example.csv", "text/csv", on_click="ignore")
        capture_file = st.file_uploader("Capture file", type=["csv", "json"], key="logic-analyzer-capture")
        if capture_file is not None:
            try:
                capture_rows = parse_capture_bytes(capture_file.getvalue())
                expected = [part["arg"] for part in parts if part["type"] == "I"]
                st.session_state.logic_capture = analyze_capture(capture_rows, expected)
            except ValueError as exc:
                st.session_state.logic_capture = None
                st.error(f"Capture rejected: {exc}")

errors = validate_project(project)
if errors:
    st.error("; ".join(errors))
    st.stop()
station.configure(port, parts, project["sda"], project["scl"], project.get("vcc_sense"), project.get("gnd_sense"))

if port == SIMULATOR:
    with st.sidebar:
        st.header("Simulate faults")
        for p in parts:
            if p["type"] in SIM_STATES:
                station.sim[p["name"]] = st.selectbox(p["name"], SIM_STATES[p["type"]],
                                                      key=f"sim-{p['name']}-{p['type']}")

st.title("WireCheck")
st.caption("Add your components and see which connection is not working.")
if port == SIMULATOR:
    st.warning("SIMULATION: these readings do not come from real hardware.")
if not parts:
    st.info("No components are configured. The safe GPIO-pair screening test remains available in the Pre-deployment test tab.")
live, topology, test, history, firmware = st.tabs(
    ["Live wiring", "3D wiring", "Pre-deployment test", "History and report", "Firmware code"])


@st.fragment(run_every=1)
def live_view():
    if station.error:
        st.error(f"Connection problem: {station.error}")
    view = station.view()
    rail = station.sample.get("rail") if station.sample else None
    if rail:
        vcc_state = rail.get("vcc_state", "unknown") if project.get("vcc_sense") is not None else "unknown"
        gnd_state = rail.get("gnd_state", "unknown") if project.get("gnd_sense") is not None else "unknown"
        vcc_text = "unstable" if vcc_state == "unstable" else vcc_state
        span = rail.get("vcc_span_mv")
        span_text = f"; recent span {span} mV" if span is not None else ""
        st.info(f"Rail evidence · VCC: {vcc_text} ({rail.get('vcc_mv', -1)} mV{span_text}) · "
                f"Ground path present/open/check evidence: {gnd_state} ({rail.get('gnd_mv', -1)} mV). "
                "VCC is voltage evidence; the weak-pull ground check does not measure resistance or prove protective-earth integrity.")
    capture = st.session_state.get("logic_capture")
    if capture:
        state_label = {"ok": "Bus evidence OK", "fault": "Bus fault evidence", "check": "Bus needs checking", "unknown": "Not enough analyzer evidence"}[capture["state"]]
        st.subheader("Logic-analyzer evidence")
        st.write(f"**{state_label}** · {capture['transactions']} decoded transaction(s) · "
                 f"{capture['acked']} ACK · {capture['nacked']} NACK · "
                 f"addresses: {', '.join(hex(a) for a in capture['addresses']) or 'none'}")
        if capture.get("frequency_hz"):
            st.caption(f"Average decoded bus frequency: {capture['frequency_hz']:.0f} Hz")
        line = capture.get("line", {})
        if line.get("sample_count"):
            st.caption(f"Sampled {line['sample_count']} points · transitions {line.get('transitions')} · "
                       f"START-like {line.get('start_like_estimate')} / STOP-like {line.get('stop_like_estimate')} events · "
                       f"estimated clock {line.get('estimated_clock_hz') or 'not available'} Hz. Derived waveform values are estimates.")
        st.caption(capture["explanation"])
    cols = st.columns(4)
    for col, state, label in zip(cols, ["ok", "fault", "check", "unknown"],
                                 ["Working", "Faulty", "Need your check", "Not known"]):
        col.metric(label, sum(d["state"] == state for d in view))
    st.plotly_chart(overview_figure(view), width="stretch", config={"displayModeBar": False})
    for i, d in enumerate(view):
        with st.container(border=True):
            st.markdown(f"**{d['name']}** · {where(d)}")
            {"ok": st.success, "fault": st.error, "check": st.warning,
             "unknown": st.info}[d["state"]](d["title"])
            if d["type"] == "I" and d["wires"]:
                st.write(" · ".join(f"{w}: {LABELS[s]}" for w, s in d["wires"].items()))
            if d["fix"]:
                st.write(d["fix"])
            if station.unstable(d["name"]):
                st.warning("Readings keep changing; check the signal and repeat under unchanged conditions.")
            if d["type"] == "Z":
                if st.button("Test buzzer", key=f"t-{i}", width="stretch"):
                    station.trigger(i)
            if d["type"] in "ZO":
                a, b = st.columns(2)
                if a.button("It worked" if d["type"] == "Z" else "I checked it; it worked", key=f"y-{i}", width="stretch"):
                    station.confirm(d["name"], True)
                    st.rerun(scope="fragment")
                if b.button("Nothing happened" if d["type"] == "Z" else "I checked it; it did not work", key=f"x-{i}", width="stretch"):
                    station.confirm(d["name"], False)
                    st.rerun(scope="fragment")
            if d["type"] == "Z":
                identify_key = f"identify-{i}"
                if st.button("Identify buzzer type with microphone", key=identify_key, width="stretch"):
                    station.identify_buzzer(i)
                    st.session_state[f"mic-active-{i}"] = True
                    st.rerun(scope="fragment")
                if st.session_state.get(f"mic-active-{i}"):
                    audio = buzzer_audio(key=f"mic-component-{i}", active=True)
                    if isinstance(audio, dict) and audio.get("finished"):
                        result = classify_buzzer_audio(audio.get("features", []))
                        st.session_state[f"mic-active-{i}"] = False
                        st.info(f"Microphone diagnostic: **{result['label']}** · sound detected: "
                                f"{'yes' if result['sound_detected'] else 'no'} · confidence: {result['confidence']:.0%}. "
                                f"{result['evidence']}")


@st.fragment(run_every=1)
def topology_view():
    st.write("This is an offline Plotly schematic, not a camera view. Solid or dashed logical overlays are inferred from project wiring and status; only the separate ADC telemetry is measured voltage/presence evidence.")
    view = station.view()
    st.plotly_chart(topology_3d_figure(view), width="stretch", config={"displayModeBar": True})
    st.caption("Green = working · red = fault · amber = check this connection · grey = no board data")


@st.fragment(run_every=1)
def test_view():
    st.write("Watches every self-checking component for 10 seconds; each reading must be good. "
             "Check buzzers, LEDs and buttons on the Live tab first, or the result is INCOMPLETE.")
    st.markdown("### GPIO-pair weak-pull screening")
    st.caption("Both pins must be unused and disconnected from external loads. This is a weak-pull screening test, not a resistance measurement, Kelvin continuity test, or general-purpose short locator.")
    occupied = ({project["sda"], project["scl"], project.get("vcc_sense"), project.get("gnd_sense")} |
                {p["arg"] for p in parts if p["type"] != "I"})
    available = [pin for pin in PINS if pin not in occupied]
    if len(available) >= 2:
        pair_a, pair_b = st.columns(2)
        a = pair_a.selectbox("First free GPIO", available, key="pair-a")
        b_options = [pin for pin in available if pin != a]
        b = pair_b.selectbox("Second free GPIO", b_options, key="pair-b")
        if st.button("Test GPIO pair", disabled=station.gpio_pair_pending is not None):
            station.probe_gpio_pair(a, b)
            st.rerun(scope="fragment")
        pair = station.gpio_pair
        if station.gpio_pair_pending:
            st.info(f"Waiting for GPIO{station.gpio_pair_pending[0]}/GPIO{station.gpio_pair_pending[1]} telemetry…")
        elif pair["result"] == "short":
            st.warning(f"Likely connected/shorted: GPIO{pair['a']} and GPIO{pair['b']} ({pair['agreement']:.0f}% agreement).")
        elif pair["result"] == "separate":
            st.success(f"No connection detected by weak-pull screening: GPIO{pair['a']} and GPIO{pair['b']} ({pair['agreement']:.0f}% agreement). This is not a resistance or continuity measurement.")
        elif pair["result"] == "inconclusive":
            st.warning("GPIO-pair screening was inconclusive; repeat with both pins unloaded.")
    else:
        st.info("No two free supported GPIO pins are available. The control is retained, but configured I²C and component pins are excluded.")

    st.markdown("### Component endurance test")
    t = station.test
    running = bool(t and not t["done"])
    if st.button("Run 10-second test", type="primary", disabled=running):
        station.start_test()
        st.rerun(scope="fragment")
    if running:
        st.progress(max(0.0, min(1.0, 1 - (t["end"] - time.time()) / 10)), "Testing...")
    elif t:
        r = t["done"]
        {"PASS": st.success, "FAIL": st.error, "INCOMPLETE": st.warning}[r["result"]](
            f"Result: {r['result']}")
        st.dataframe(pd.DataFrame(r["details"].items(), columns=["Component", "Result"]),
                     hide_index=True, width="stretch")
    rows = station.rows("tests")
    if rows:
        st.markdown("**Past tests**")
        st.dataframe(pd.DataFrame([dict(r, at=clock(r["at"])) for r in rows]),
                     hide_index=True, width="stretch")


@st.fragment(run_every=2)
def history_view():
    events, tests = station.rows("events"), station.rows("tests")
    if events:
        st.dataframe(pd.DataFrame([dict(r, at=clock(r["at"])) for r in events]),
                     hide_index=True, width="stretch")
    a, b, c = st.columns(3)
    a.download_button("JSON report", lambda: json.dumps(
        dict(project=project, events=events, tests=tests), indent=2),
        "wirecheck_report.json", "application/json", on_click="ignore")
    b.download_button("CSV of events", lambda: pd.DataFrame(events).to_csv(index=False),
                      "wirecheck_events.csv", "text/csv", on_click="ignore")
    if c.button("Clear history"):
        station.clear()
        st.rerun(scope="fragment")


def firmware_view():
    st.write("This is the ESP32 firmware stored in the project. You can copy it into Arduino IDE.")
    st.caption("The code shown here is the tracked .ino file. Wi-Fi credentials stay in your local, ignored wirecheck_secrets.h file and are not shown here.")
    try:
        source = FIRMWARE.read_text(encoding="utf-8")
    except OSError as exc:
        st.error(f"Firmware file could not be opened: {exc}")
        return
    st.download_button(
        "Download firmware (.ino)", source, "wirecheck_i2c.ino", "text/plain", on_click="ignore")
    st.code(source, language="cpp", line_numbers=True)


with live:
    live_view()
with topology:
    topology_view()
with test:
    test_view()
with history:
    history_view()
with firmware:
    firmware_view()
