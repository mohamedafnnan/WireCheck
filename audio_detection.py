"""Privacy-preserving buzzer identification from browser-derived audio features.

The browser sends only short, timestamped feature frames.  No raw samples are
accepted or persisted here.  The classifier deliberately prefers inconclusive
over a confident answer when the commanded response is weak or contradictory.
"""
from math import isfinite

COMMAND_TONES = (660.0, 1250.0, 2400.0)
LABELS = {"active": "likely active", "passive": "likely passive", "inconclusive": "inconclusive"}


def _number(value, default=0.0):
    try:
        value = float(value)
    except (TypeError, ValueError):
        return default
    return value if isfinite(value) and value >= 0 else default


def _tone(frame, frequency):
    """Read a commanded-tone band from a feature frame."""
    key = f"tone_{int(frequency)}"
    if key in frame:
        return _number(frame[key])
    tones = frame.get("tones")
    if isinstance(tones, dict):
        return _number(tones.get(str(int(frequency)), tones.get(int(frequency), 0)))
    return 0.0


def classify_buzzer_audio(features):
    """Return ``status``, ``label``, sound detection, confidence and evidence.

    Each frame is expected to contain ``timestamp`` (milliseconds), ``rms``,
    ``peak_hz`` and optional ``tone_660``, ``tone_1250``, ``tone_2400`` values.
    Values are normalised locally so malformed frames cannot produce a positive
    identification.
    """
    if not isinstance(features, list) or not features:
        return _result("inconclusive", False, 0.0, "No usable microphone features were received.")
    frames = [f for f in features if isinstance(f, dict) and isinstance(f.get("timestamp"), (int, float))]
    if len(frames) < 4:
        return _result("inconclusive", False, 0.0, "Too few timestamped feature frames were received.")
    frames.sort(key=lambda f: f["timestamp"])
    rms = [_number(f.get("rms")) for f in frames]
    sound = max(rms, default=0.0) >= 0.015
    baseline_n = max(2, min(len(frames) // 5, 12))
    baseline = sum(rms[:baseline_n]) / baseline_n
    active_frames = frames[baseline_n:]
    if not active_frames or max(rms[baseline_n:], default=0.0) < max(0.02, baseline * 2.0):
        return _result("inconclusive", sound, 0.15 if sound else 0.0, "No reliable response above the room-noise baseline.")

    # A feature frame can expose either relative band energy or a peak frequency.
    tone_hits = {}
    for frequency in COMMAND_TONES:
        hits = 0
        for frame in active_frames:
            band = _tone(frame, frequency)
            peak = _number(frame.get("peak_hz"))
            if band >= 0.12 or abs(peak - frequency) <= max(45.0, frequency * 0.06):
                hits += 1
        tone_hits[frequency] = hits / len(active_frames)
    tracked = sum(value >= 0.25 for value in tone_hits.values())
    loud = max(0.025, baseline * 2.0)
    steady_candidates = [frame for frame in active_frames if _number(frame.get("rms")) >= loud]
    non_command_loud = [frame for frame in steady_candidates if _number(frame.get("peak_hz")) and
                        min(abs(_number(frame.get("peak_hz")) - tone) for tone in COMMAND_TONES) >
                        max(70.0, _number(frame.get("peak_hz")) * 0.08)]
    steady = sum(_number(f.get("rms")) for f in steady_candidates) / max(1, len(steady_candidates))
    steady_tone = bool(steady_candidates) and len(non_command_loud) / len(steady_candidates) >= 0.5
    peaks = [_number(f.get("peak_hz")) for f in active_frames if _number(f.get("peak_hz"))]
    non_command_peak = bool(peaks) and sum(
        min(abs(peak - tone) for tone in COMMAND_TONES) > max(70.0, peak * 0.08) for peak in peaks
    ) / len(peaks) >= 0.65

    if tracked >= 2 and not steady_tone:
        confidence = min(0.98, 0.55 + 0.12 * tracked + 0.25 * sum(tone_hits.values()) / 3)
        return _result("passive", True, confidence, "At least two commanded tones were tracked without a strong steady-drive tone.", tone_hits=tone_hits)
    if steady_tone and non_command_peak and tracked == 0:
        confidence = min(0.95, 0.55 + 0.35 * min(1.0, steady / max(0.025, baseline * 3.0)))
        return _result("active", True, confidence, "A stable non-command tone was present during steady HIGH drive.", tone_hits=tone_hits)
    return _result("inconclusive", sound, 0.25, "Audio evidence was weak, noisy, or contradictory.", tone_hits=tone_hits)


def _result(status, sound_detected, confidence, evidence, **extra):
    return dict(status=status, label=LABELS[status], sound_detected=bool(sound_detected),
                confidence=round(max(0.0, min(1.0, confidence)), 2), evidence=evidence, **extra)


classify_features = classify_buzzer_audio
classify_buzzer = classify_buzzer_audio
