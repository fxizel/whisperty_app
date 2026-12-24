"""Mode Live : avertissement quand la sortie écoutée reste muette."""
from __future__ import annotations

import ctypes
import threading
from types import SimpleNamespace

import numpy as np
import pytest

from whisperty import loopback
from whisperty.app import WhispertyApp
from whisperty.config import Config
from whisperty.live import LiveTranscriber


class _Transcriber:
    def transcribe(self, audio):
        return "texte"


# Blocs d'1 s ; ``son`` = index du bloc sonore (None = session muette).
@pytest.mark.parametrize("blocs, son, alertes", [
    (9, None, 0), (25, None, 1), (25, 2, 0), (25, 15, 1),
])
def test_alerte_une_seule_fois_si_muet(blocs, son, alertes) -> None:
    cfg = Config()
    cfg.live.block_duration = 1.0
    calls, result = [], {}
    live = LiveTranscriber(cfg, _Transcriber(), on_finished=result.update,
                           on_no_sound=lambda: calls.append(threading.get_ident()))
    n = 0

    def record(frames):
        nonlocal n
        block = np.full(frames, 0.5 if n == son else 0.0, np.float32)
        n += 1
        if n == blocs:
            live.stop()
        return block

    live._consume(record)
    live._finish("Sortie", None)
    assert len(calls) == alertes
    assert threading.get_ident() not in calls  # jamais dans le thread de capture
    assert result["heard_sound"] is (son is not None)


def test_messages_affiches(tmp_path) -> None:
    cfg = Config()
    cfg.base_dir = tmp_path
    app = WhispertyApp(cfg)
    app.live._on_no_sound()
    assert app.notice()["text"].startswith("Aucun son détecté") and app.notice()["kind"] == "warn"
    app._on_live_finished({"text": "", "heard_sound": False})
    assert "aucun son détecté" in app.notice()["text"]
    app._on_live_finished({"text": "", "heard_sound": True})
    assert "aucun texte transcrit" in app.notice()["text"]


def test_soundcard_importe_avant_l_initialisation_de_com(monkeypatch) -> None:
    """L'ordre inverse fait échouer le premier import de soundcard (S_FALSE)."""
    ordre = []
    ole32 = SimpleNamespace(CoInitializeEx=lambda *a: ordre.append("com") or 0,
                            CoUninitialize=lambda: ordre.append("fin"))
    monkeypatch.setattr(loopback.sys, "platform", "win32")
    monkeypatch.setattr(ctypes, "windll", SimpleNamespace(ole32=ole32), raising=False)
    monkeypatch.setattr(loopback, "_soundcard", lambda: ordre.append("import"))
    with loopback.com_initialized():
        pass
    assert ordre == ["import", "com", "fin"]
