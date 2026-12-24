# 🎙️ Whisperty

> **Dictée vocale 100 % locale pour Windows 10/11** — une alternative autohébergée à Superwhisper,
> propulsée par Cohere Transcribe 2 (par défaut) ou OpenAI Whisper (`faster-whisper`).

[![CI](https://github.com/fxizel/whisperty_app/actions/workflows/ci.yml/badge.svg)](https://github.com/fxizel/whisperty_app/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-1.1.0-blue)](CHANGELOG.md)
![Plateforme](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![Confidentialité](https://img.shields.io/badge/100%25-local%20%C2%B7%20z%C3%A9ro%20r%C3%A9seau-2ea44f)
![Moteur](https://img.shields.io/badge/moteur-Cohere%20Transcribe%202%20%C2%B7%20Whisper-ff7139)

Appuyez sur un raccourci, parlez, relâchez : votre voix est transcrite **sur votre machine**
puis insérée directement dans l'application active — VS Code, Outlook, Teams, navigateur,
n'importe où. **Aucune donnée audio ni texte ne quitte jamais votre ordinateur.**

<p align="center">
  <img src="docs/images/screenshot-dashboard.png" alt="Interface de Whisperty — tableau de bord (Edge WebView2)" width="760">
  <br>
  <sub><em>Le tableau de bord : sélecteur de mode, statut temps réel, dernière transcription et statistiques du jour — 100 % local.</em></sub>
</p>

```mermaid
flowchart LR
    A["⌨️ Ctrl+Alt+Espace\n(raccourci)"]
    B["🎙️ Capture\nsounddevice · 16 kHz"]
    C["🧠 Cohere 2 ou Whisper\nCPU / GPU"]
    D["📖 Dictionnaire\ncorrections"]
    E["✍️ App active\nCtrl+V robuste FR"]

    A --> B --> C --> D --> E
```

---

## Pourquoi Whisperty ?

- 🔒 **Vraiment privé** — tout tourne en local. Pas de cloud, pas de compte, pas de télémétrie.
  Seule exception : le *premier* téléchargement du modèle. Avec `local_files_only: true`
  (le **défaut**), l'app fonctionne 100 % hors-ligne — vérifiable à Wireshark.
- ⚡ **Partout dans Windows** — la transcription s'injecte dans la fenêtre active, sans copier-coller.
- 🇫🇷 **Pensé pour le français** — collage presse-papiers fiable pour les accents, dictionnaire métier, profils par application.
- 🧩 **Sans friction** — une icône dans la zone de notification, un raccourci global, un seul
  fichier `config.yaml`. Modèle manquant ? La fenêtre propose de le télécharger en un clic.
  Relancer l'exe réaffiche la fenêtre (instance unique) ; erreurs et fins de session sont
  notifiées, pas enfouies dans les logs.
- 🧰 **Hackable** — Python pur, modules clairs, aucune dépendance propriétaire.
  Le code n'est pas publié sous licence libre à ce stade (tous droits réservés).

## Fonctionnalités

**Dictée**
- 🎙️ Raccourci global configurable : `toggle`, push-to-talk ou double-appui.
- 🧠 Transcription locale par **Cohere Transcribe 2**, en deux versions : complète sur **GPU** (Vulkan),
  Nano sur **CPU**. Whisper (base / small / medium / large-v3) reste disponible, notamment pour
  les termes favorisés du dictionnaire, que Cohere ne prend pas en charge.
- ⌨️ **Injection system-wide** dans l'app active (Ctrl+V robuste pour les accents, frappe en repli).
- 📖 **Dictionnaire personnalisé** : termes métier favorisés + corrections automatiques —
  géré depuis la fenêtre (appliqué à chaud) ou par simple fichier texte.
- 🔤 **Ponctuation dictée** (opt-in) — « point », « virgule », « à la ligne », « nouveau
  paragraphe », « ouvrez la parenthèse »… converties en ponctuation réelle, typographie
  française et majuscules gérées. Dictée seulement, jamais en live ni en réunion.
- 🔔 Icône tray colorée selon l'état (gris / rouge / orange / bleu / vert) et **bips de
  confirmation** au démarrage/arrêt de la dictée (locaux, désactivables).

**Interface & historique**
- 🖥️ **Fenêtre WebView2** — dashboard (statut live, dernière transcription, statistiques du jour),
  configuration visuelle, gestion du dictionnaire (termes & corrections) et historique navigable
  (recherche, filtres, copie/suppression).
  La croix réduit dans la zone de notification ; fermeture définitive via « Quitter ».
- 🔎 **Recherche plein texte** dans l'historique (SQLite FTS5) — insensible aux accents
  (« reunion » retrouve « réunion »), par mots et préfixes.
- 📜 **Historique SQLite local** — purge automatique par nombre **et par ancienneté**
  (`max_age_days`, RGPD), « Copier la dernière transcription » depuis le tray.
- ⚙️ **Préréglages de performance** (écran Configuration) — « Rapide » / « Équilibré » /
  « Précis » remplissent les champs en un clic ; **« Tester sur ce poste »** mesure la
  vitesse de transcription réelle sur un audio témoin généré localement (rien à télécharger).
- 📂 **Import de fichiers audio** (WAV / MP3 / M4A / FLAC…) — transcrit, copié et archivé, sans ffmpeg.
- 🔔 **Notifications utilisateur** — micro absent, modèle manquant, erreurs de dictée et résumés de session
  remontés dans l'interface et la zone de notification.

**Modes avancés**
- 🤖 **IA locale** (opt-in) — reponctuation/correction via un LLM sur la machine (Ollama, LM Studio…).
  Tout endpoint distant est refusé ; échec LLM = texte brut conservé.
- 🎯 **Profils de contexte** — prompt, langue et dictionnaire s'adaptent à l'application au premier plan
  (ex. profil « code » dans VS Code, « mail » dans Outlook).
- 🔊 **Transcription live d'une sortie audio** — loopback WASAPI continu, flux en direct dans le dashboard
  et export `.txt` horodaté. Message « Aucun son détecté » si la sortie écoutée reste muette.
- 🧑‍🤝‍🧑 **Mode réunion** — capture micro + sortie système simultanés, export horodaté avec distinction
  par source (`Moi` / `Interlocuteurs`), déterministe et 100 % local.
- 🗣️ **Diarisation des locuteurs** (opt-in) — au-delà de la distinction par source, étiquettes de voix
  individuelles (`Locuteur 1`, `Locuteur 2`…), renommables **pendant** la session comme **après coup**
  depuis l'écran Historique (texte archivé, recherche et fichier exporté réécrits). Deux niveaux de
  précision : « Intégré » (défaut) — empreinte MFCC en pur NumPy, **aucun modèle à télécharger** — ou
  « Modèle local » (~26 Mo, WeSpeaker, téléchargeable en un clic, inférence CPU seule) qui sépare
  nettement mieux les voix proches. Modèle absent ou illisible : repli notifié sur l'empreinte intégrée.
- 📝 **Notes en session** (live / réunion) — saisie dans la fenêtre, citation d'un segment ou signet
  horodaté par raccourci global ; entrelacées chronologiquement dans le transcript.
- 📋 **Résumé de fin de session** (opt-in) — résumé par LLM local à l'arrêt d'un live ou d'une réunion,
  indépendant du raffinage de dictée ; ajouté au transcript et à l'historique. Un **gabarit de compte
  rendu** Markdown éditable (`summary.template`) en dérive au besoin un document structuré.

> ⚖️ Pensez au **consentement** des participants avant d'enregistrer une réunion.

## Démarrage rapide

> **Prérequis** : Windows 10/11 64 bits, **Python 3.10+**, micro autorisé dans
> *Paramètres > Confidentialité et sécurité > Microphone*. `ffmpeg` n'est **pas** nécessaire.

**1. Installer**

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

**2. Lancer**

```powershell
python -m whisperty                       # fenêtre + icône tray + raccourci global
python -m whisperty --no-gui              # zone de notification seule
python -m whisperty --config mon.yaml     # configuration personnalisée
```

> **Modèle absent au premier lancement ?** Le tableau de bord affiche une bannière
> « Télécharger » : un clic récupère le modèle (une seule fois, ~0,5 Go en CPU, ~1,9 Go en GPU),
> l'installe dans `models/` et repasse l'application en 100 % hors-ligne. Pour le
> pré-stager en avance de phase : `python scripts\fetch_model.py --model cohere`.

**3. Dicter**

Appuyez sur **Ctrl+Alt+Espace**, parlez, ré-appuyez (ou faites une pause) : le texte s'insère
dans la fenêtre active.

> La fenêtre utilise **Edge WebView2** (préinstallé sur Windows 10/11). Si absent, Whisperty
> démarre en **mode tray seul**.

## Configuration

Tout se règle dans **`config.yaml`** (à côté de l'exécutable). L'écran **Configuration** de
la fenêtre enregistre directement dans ce fichier en préservant les commentaires et applique
la plupart des changements à chaud.

| Section | Clés notables |
|---------|---------------|
| `audio` | `device`, `samplerate`, `vad_threshold`, `silence_duration`, `max_duration`, `sound_feedback` (bips au démarrage/arrêt de la dictée) |
| `transcription` | `model`, `language`, `device` (cpu/cuda), `compute_type`, `local_files_only` |
| `hotkey` | `mode` (toggle/push_to_talk), `combo`, `double_tap_key` |
| `output` | `method` (paste/type), `restore_clipboard`, `restore_delay` (délai avant restauration du presse-papiers — augmenter sur machine lente/RDP) |
| `dictionary` | `enabled`, `path` |
| `punctuation` | `enabled` (commandes dictées : « point », « virgule », « à la ligne »… — dictée seulement, opt-in) |
| `history` | `enabled`, `path`, `max_entries`, `max_age_days` (rétention en jours, 0 = illimité) |
| `ai` | `enabled`, `endpoint` (**local uniquement**), `model`, `prompt` |
| `profiles` | `enabled`, `definitions` |
| `live` | `device`, `block_duration`, `max_segment`, `silence_duration`, `vad_threshold`, `transcript_dir` |
| `conference` | `system_device`, `mic_device`, `distinguish_speakers`, `mic_label`/`system_label`, `speaker_diarization`, `export_dir`, `export_format` (txt/md) |
| `notes` | `bookmark_hotkey` (signet horodaté en session live/réunion ; `""` désactive le signet, la saisie dans la fenêtre reste possible) |
| `summary` | `enabled`, `prompt`, `timeout`, `max_chars` (résumé LLM local en fin de session), `template` (gabarit de compte rendu Markdown, opt-in) |
| `gui` | `enabled` (`false` ou `--no-gui` = tray seul) |

## Dictionnaire personnalisé

L'écran **Dictionnaire** de la fenêtre liste, ajoute, modifie et supprime les entrées ;
l'enregistrement est appliqué **à chaud** (la dictée suivante en bénéficie, sans redémarrage).
Le fichier **`dictionary.txt`** reste la source de vérité et peut toujours s'éditer à la main
(l'éditeur intégré préserve vos commentaires et l'ordre des entrées), une entrée par ligne :

```
terme                 # mot favorisé par la reconnaissance (Whisper uniquement)
mauvais => correct    # correction appliquée après transcription (tous les modèles)
```

> En mode zone de notification seule, « Ouvrir le dictionnaire » ouvre le fichier dans
> l'éditeur système.

## Tests

La suite est **100 % hors-ligne** : toutes les dépendances matérielles sont remplacées par des
doublures dans `tests/conftest.py`. Tourne sous Windows et Linux.

```powershell
pip install -r requirements-test.txt
python -m pytest tests/ -v
python -m pytest tests/ --cov=whisperty --cov-report=term-missing
```

Une **CI GitHub Actions** (`.github/workflows/ci.yml`) exécute la suite sur Windows et Linux
(Python 3.10 → 3.14), vérifie un seuil de couverture de 80 %, passe `ruff` et une **garde
zéro-réseau** (aucune bibliothèque réseau dans `whisperty/`) ; un dernier job valide le build
PyInstaller et la compilation de l'installeur. Un tag `X.Y.Z` déclenche `release.yml` :
cohérence version / CHANGELOG / tag, puis release brouillon avec l'installeur.

## Déploiement (installeur Windows)

```powershell
.\scripts\build.ps1            # dist\whisperty\ : exe + modèle bundlé (Cohere 2, GPU et CPU)
.\scripts\make_installer.ps1   # dist\installer\Whisperty-Setup-<version>.exe (Inno Setup)

# Distribution publique : signer pour éviter l'avertissement SmartScreen (certificat requis)
.\scripts\build.ps1 -Sign
.\scripts\make_installer.ps1 -Sign
```

L'installeur s'installe **par utilisateur** (`%LocalAppData%\Programs\Whisperty`, sans droits
admin), crée les raccourcis, propose le démarrage avec Windows, ferme proprement une instance
en cours lors d'une mise à jour et préserve config/historique. Si WebView2 manque, il propose
d'ouvrir la page de téléchargement. Variantes build : `-Model small` · `-NoModel` (l'app
proposera alors le téléchargement du modèle au premier lancement).

> **SmartScreen** (« Windows a protégé votre PC ») : l'installeur doit être signé avec un
> certificat Authenticode (OV/EV). Voir [`installer/README.md`](installer/README.md) § Signature.

> Procédure détaillée : **[`installer/README.md`](installer/README.md)**.

Pour activer le démarrage automatique sans installeur (build de dev) :

```powershell
.\scripts\install_autostart.ps1     # activer
.\scripts\uninstall_autostart.ps1   # désactiver
```

## Accélération GPU

Dans l'écran **Configuration** de la fenêtre, choisir le périphérique **GPU**
(`device: cuda` dans `config.yaml`, quel que soit le modèle).

**Cohere Transcribe 2 (défaut)** — le GPU passe par **Vulkan**, fourni par le pilote de la
carte : aucun composant à installer. Testé sur NVIDIA ; les GPU AMD et Intel compatibles
Vulkan devraient fonctionner, mais n'ont pas été testés. Sans GPU utilisable, l'app retombe
sur la version CPU (Nano).

**Whisper** — CTranslate2 ne supporte que **CPU et CUDA** (les GPU AMD / Intel restent en CPU).
Cliquer sur **« Installer le support GPU »** (~1,3 Go, opt-in, suivi par progression). En build
de dev, installation manuelle possible :

```powershell
pip install nvidia-cublas-cu12 nvidia-cudnn-cu12
```

Puis dans `config.yaml` : `device: cuda` et `compute_type: float16`. Sans composants ni GPU,
l'app retombe sur le CPU int8.

## Architecture

Pipeline : raccourci → `recorder` → `transcriber` → post-traitement dictionnaire → `injector`,
état reflété par le `tray`, orchestré par `app.py`.

| Module (`whisperty/`) | Rôle |
|------------------------|------|
| `recorder.py` | Capture micro non bloquante (sounddevice), RMS pour VAD/tray |
| `cohere.py` | Cohere Transcribe 2 : version GPU ou CPU, repli automatique |
| `transcriber.py` | Chargement et transcription (Cohere ou faster-whisper, hotwords Whisper, garde hors-ligne) |
| `cuda.py` | Détection GPU/composants CUDA + installation opt-in depuis l'UI |
| `injector.py` | Injection texte (Ctrl+V par défaut, frappe en repli) |
| `punctuation.py` · `feedback.py` | Ponctuation dictée (opt-in) + bips locaux de confirmation |
| `tray.py` | Icône zone de notification (pystray) |
| `app.py` | Orchestration / machine à états + raccourci global + surveillance VAD |
| `config.py` · `dictionary.py` | Chargement de `config.yaml` / du dictionnaire (édition assistée depuis la fenêtre, commentaires préservés) |
| `history.py` | Historique des transcriptions (SQLite local, thread-safe) |
| `ai.py` · `report.py` | Raffinage/résumé par LLM **local** (garde localhost) + compte rendu par gabarit |
| `profiles.py` · `winutil.py` | Profils par application + détection de l'app active (Win32) |
| `loopback.py` · `live.py` | Capture loopback (soundcard/WASAPI) + transcription live |
| `conference.py` · `diarization.py` | Mode réunion + diarisation des locuteurs (MFCC NumPy par défaut, modèle ONNX local en option) |
| `gui.py` · `web/` | Fenêtre WebView2 (pywebview) + pont Python↔JS + assets UI |
| `configio.py` | Écriture chirurgicale de `config.yaml` (préserve commentaires/ordre) |
| `modeldl.py` | Téléchargement opt-in du modèle depuis l'UI (bannière du dashboard) |
| `singleinstance.py` | Instance unique (relancer l'exe réaffiche la fenêtre) |

Détails de conception et règles de concurrence : voir [`CLAUDE.md`](CLAUDE.md).
Spécifications fonctionnelles : [`docs/specifications/`](docs/specifications/).
Historique des versions : [`CHANGELOG.md`](CHANGELOG.md).
Origine et licences des modèles (Cohere, Whisper, diarisation) : [`NOTICE.md`](NOTICE.md).
