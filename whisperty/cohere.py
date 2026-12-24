"""Whisperty — modèle Cohere Transcribe 2, en deux versions : GPU et CPU.

``transcription.model: cohere`` désigne la PAIRE ; ``transcription.device`` choisit :

* GPU (``cuda``) → Cohere Transcribe 2 (2 milliards de paramètres), via **Vulkan** : le
  pilote graphique suffit, sans les composants CUDA (~1,3 Go) qu'exige Whisper ;
* CPU → Cohere Transcribe 2 Nano (450 millions de paramètres).

GPU absent ou en échec → repli sur la version CPU. Moteur : ``transcribe.cpp`` (local,
aucun appel réseau). ``CohereModel.transcribe`` imite ``WhisperModel.transcribe`` : le
reste de ``transcriber`` ne distingue pas les deux moteurs.

Limite du modèle : ni vocabulaire favorisé (hotwords) ni ``initial_prompt``. Les
corrections « mauvais => bon » du dictionnaire, elles, s'appliquent normalement.
"""
from __future__ import annotations

import logging
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import NamedTuple

import numpy as np

logger = logging.getLogger(__name__)

NAME = "cohere"
DIR_NAME = "cohere-transcribe-2.0"  # sous-dossier de models/
_SAMPLE_RATE = 16_000


class Variant(NamedTuple):
    """Fichier de modèle : révision ÉPINGLÉE et taille attendue (transfert tronqué)."""

    repo: str
    file: str
    revision: str
    size: int


GPU = Variant(
    "handy-computer/cohere-transcribe-2.0-gguf", "cohere-transcribe-2.0-Q4_K_M.gguf",
    "c5ee570b152bafdede71a08da15a10526d889209", 1_404_711_296,
)
CPU = Variant(
    "handy-computer/cohere-transcribe-2.0-nano-gguf", "cohere-transcribe-2.0-nano-Q8_0.gguf",
    "e964315c3683c5c767418452ccce0819f455ac11", 527_797_280,
)


def wants_gpu(device: object) -> bool:
    return str(device or "").strip().lower().startswith("cuda")


def variants_for(device: object) -> tuple[Variant, ...]:
    """Fichiers requis : en GPU, les deux (la version CPU sert de repli)."""
    return (GPU, CPU) if wants_gpu(device) else (CPU,)


def _installed(path: Path, variant: Variant) -> bool:
    return path.is_file() and path.stat().st_size == variant.size


def download(target: Path, device: object) -> None:
    """Télécharge dans ``target`` les fichiers manquants (opt-in, cf. ``modeldl``)."""
    for v in variants_for(device):
        path = target / v.file
        if _installed(path, v):
            continue
        from huggingface_hub import hf_hub_download

        # token=False : dépôts publics, ne jamais joindre un jeton présent sur le poste.
        hf_hub_download(
            repo_id=v.repo, filename=v.file, revision=v.revision,
            local_dir=str(target), token=False,
        )
        if not _installed(path, v):
            raise RuntimeError(f"{v.file} incomplet après le téléchargement")


class CohereModel:
    """Charge la version adaptée au périphérique, avec repli GPU → CPU."""

    def __init__(self, models_dir: Path, device: object) -> None:
        import transcribe_cpp as tc

        # Journal natif coupé : verbeux, et écrit sur stderr (absent en exe fenêtré).
        tc.set_log_callback(None)
        self._lock = threading.Lock()  # feuille : une session native n'est pas réentrante
        folder = Path(models_dir) / DIR_NAME

        if wants_gpu(device):
            if any(b.kind == "vulkan" for b in tc.backends()):
                path = self._require(folder, GPU)
                try:
                    self._open(tc, path, "vulkan")
                    self.device = "gpu"
                    return
                except Exception:  # noqa: BLE001 — mémoire GPU insuffisante, pilote…
                    logger.warning("Version GPU de Cohere inutilisable ; repli sur le CPU.",
                                   exc_info=True)
            else:
                logger.warning("Aucun GPU compatible Vulkan ; repli sur la version CPU.")
        self._open(tc, self._require(folder, CPU), "cpu")
        self.device = "cpu"

    @staticmethod
    def _require(folder: Path, variant: Variant) -> Path:
        path = folder / variant.file
        if not _installed(path, variant):
            raise FileNotFoundError(f"modèle absent ou incomplet : {path}")
        return path

    def _open(self, tc, path: Path, backend: str) -> None:
        self._model = tc.Model(path, backend=backend)
        self._session = self._model.session()
        # À blanc : le tout premier calcul GPU compile les shaders (jusqu'à ~15 s
        # constatées), à payer au chargement plutôt qu'à la première dictée.
        self._session.run(np.zeros(4 * _SAMPLE_RATE, dtype=np.float32), language="fr")

    def transcribe(self, audio, language=None, vad_filter=True, **_whisper_only):
        """Même contrat que ``WhisperModel.transcribe`` : ``(segments, info)``."""
        if isinstance(audio, str):
            from faster_whisper.audio import decode_audio

            audio = decode_audio(audio, sampling_rate=_SAMPLE_RATE)
        info = SimpleNamespace(language=language)
        offset = 0
        if vad_filter:
            # Indispensable : Nano invente une phrase sur du silence pur.
            from faster_whisper.vad import get_speech_timestamps

            speech = get_speech_timestamps(audio)
            if not speech:
                return [], info
            offset = speech[0]["start"]
            audio = audio[offset:speech[-1]["end"]]
        with self._lock:
            result = self._session.run(
                np.ascontiguousarray(audio, dtype=np.float32),
                language=language, timestamps="segment",
            )
        base = offset / _SAMPLE_RATE
        return [
            # Espace initiale : convention Whisper, les segments sont joints sans séparateur.
            SimpleNamespace(
                text=" " + s.text.strip(), start=base + s.t0_ms / 1000, end=base + s.t1_ms / 1000,
            )
            for s in result.segments
        ], info
