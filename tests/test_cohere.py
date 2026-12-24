"""Cohere Transcribe 2 : choix GPU/CPU, repli, silence, horodatage, téléchargement."""
from __future__ import annotations

import sys
import types
from types import SimpleNamespace

import numpy as np
import pytest

from whisperty import cohere, modeldl
from whisperty.config import TranscriptionConfig
from whisperty.transcriber import ModelNotAvailableError, Transcriber


@pytest.fixture
def engine(monkeypatch, tmp_path):
    """Faux ``transcribe_cpp`` + faux VAD ; les deux fichiers de modèle sont présents."""
    st = SimpleNamespace(opened=[], runs=[], kinds=["vulkan", "cpu"], broken=set(),
                         speech=[{"start": 16000, "end": 32000}], base=tmp_path)

    class Model:
        def __init__(self, path, backend):
            if backend in st.broken:
                raise RuntimeError("mémoire GPU insuffisante")
            st.opened.append((path.name, backend))

        def session(self):
            return self

        def run(self, pcm, language=None, timestamps="auto"):
            st.runs.append((len(pcm), language))
            return SimpleNamespace(segments=[SimpleNamespace(text="bonjour", t0_ms=0, t1_ms=500)])

    tc = types.ModuleType("transcribe_cpp")
    tc.Model = Model
    tc.set_log_callback = lambda handler: None
    tc.backends = lambda: [SimpleNamespace(kind=k) for k in st.kinds]
    monkeypatch.setitem(sys.modules, "transcribe_cpp", tc)
    vad = types.ModuleType("faster_whisper.vad")
    vad.get_speech_timestamps = lambda audio: st.speech
    monkeypatch.setitem(sys.modules, "faster_whisper", types.ModuleType("faster_whisper"))
    monkeypatch.setitem(sys.modules, "faster_whisper.vad", vad)

    folder = tmp_path / "models" / cohere.DIR_NAME
    folder.mkdir(parents=True)
    for name in ("GPU", "CPU"):
        variant = getattr(cohere, name)._replace(size=3)
        monkeypatch.setattr(cohere, name, variant)
        (folder / variant.file).write_bytes(b"abc")
    st.folder = folder
    return st


def _load(engine, device: str) -> Transcriber:
    tr = Transcriber(TranscriptionConfig(model="cohere", device=device), base_dir=engine.base)
    tr.load()
    return tr


@pytest.mark.parametrize("device, variant, backend, effective", [
    ("cuda", "GPU", "vulkan", "gpu"), ("cpu", "CPU", "cpu", "cpu"),
])
def test_une_version_par_peripherique(engine, device, variant, backend, effective) -> None:
    tr = _load(engine, device)
    assert engine.opened == [(getattr(cohere, variant).file, backend)]
    assert tr.effective_device == effective


@pytest.mark.parametrize("panne", ["sans_gpu", "gpu_en_echec"])
def test_repli_sur_la_version_cpu(engine, panne) -> None:
    if panne == "sans_gpu":
        engine.kinds = ["cpu"]
    else:
        engine.broken = {"vulkan"}
    tr = _load(engine, "cuda")
    assert engine.opened == [(cohere.CPU.file, "cpu")] and tr.effective_device == "cpu"


def test_fichier_absent_ou_tronque_signale(engine) -> None:
    """Version GPU manquante : erreur (donc bannière), pas de repli silencieux."""
    (engine.folder / cohere.GPU.file).write_bytes(b"a")
    with pytest.raises(ModelNotAvailableError):
        _load(engine, "cuda")


@pytest.mark.parametrize("model", ["cohere", "medium"])
def test_telemetrie_onnxruntime_coupee_au_chargement(engine, monkeypatch, model) -> None:
    calls = []
    ort = types.ModuleType("onnxruntime")
    ort.disable_telemetry_events = lambda: calls.append(1)
    monkeypatch.setitem(sys.modules, "onnxruntime", ort)
    sys.modules["faster_whisper"].WhisperModel = lambda *a, **k: object()
    Transcriber(TranscriptionConfig(model=model), base_dir=engine.base).load()
    assert calls == [1]


def test_silence_jamais_transcrit(engine) -> None:
    tr = _load(engine, "cpu")
    engine.speech, engine.runs = [], []
    assert tr.transcribe(np.zeros(16000, np.float32)) == ""
    assert engine.runs == []


def test_horodatage_recale_et_corrections(engine) -> None:
    tr = _load(engine, "cpu")
    tr.set_dictionary(["ignoré"], {"bonjour": "Bonsoir"})
    engine.runs = []
    assert tr.transcribe_segments(np.zeros(48000, np.float32)) == [(1.0, 1.5, "Bonsoir")]
    assert engine.runs == [(16000, "fr")]  # silences de bord retirés


def test_telechargement_seulement_des_manquants(engine, monkeypatch) -> None:
    (engine.folder / cohere.GPU.file).unlink()
    calls = []

    def fake(repo_id, filename, revision, local_dir, token):
        calls.append((filename, token))
        (engine.folder / filename).write_bytes(b"abc")

    hub = types.ModuleType("huggingface_hub")
    hub.hf_hub_download = fake
    monkeypatch.setitem(sys.modules, "huggingface_hub", hub)
    cohere.download(engine.folder, "cpu")
    assert calls == []
    cohere.download(engine.folder, "cuda")
    assert calls == [(cohere.GPU.file, False)]


def test_poids_affiche_selon_le_peripherique() -> None:
    assert modeldl.is_downloadable("cohere")
    assert modeldl.approx_size_label("cohere", "cpu") == "~528 Mo"
    assert modeldl.approx_size_label("cohere", "cuda") == "~1,9 Go"
