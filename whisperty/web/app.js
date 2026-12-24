/* Whisperty — contrôleur de l'interface (vanilla JS, aucune dépendance réseau).
 *
 * Couche données : préfère window.pywebview.api (pont Python) ; en son absence
 * (ouverture du fichier seul / aperçu Artifact), retombe sur des données factices
 * INTERACTIVES, fidèles à la maquette. Le même fichier sert donc d'application
 * réelle ET d'aperçu autonome. 100 % local : aucun fetch, aucune CDN. */
"use strict";

// ───────────────────────────── Couche données ──────────────────────────────
const Mock = (() => {
  const cfg = {
    model: "small", device: "CPU", langue: "fr", compute: "int8",
    mic: null,
    mics: [
      { value: null, label: "Microphone par défaut" },
      { value: 1, label: "Casque USB — Jabra Evolve" },
      { value: 2, label: "Microphone de la webcam" },
    ],
    vad: 10, silence: 1500,
    combo: "<alt>+<shift>+d",
    injection: "presse", delai: 5,
    ia: false, iaEndpoint: "http://localhost:11434", iaModel: "qwen2.5:3b",
    resume: false,
    localOnly: true,
    distinguishSpeakers: true,
    diarization: false,
    maxSpeakers: 6,
    labelPrefix: "Locuteur",
    diarBackend: "mfcc",
  };
  const stats = { words: 3482, dur: 47, trans: 18 };
  let lastText = "Pense à relancer l'équipe produit sur la roadmap du quatrième trimestre, et préparer un récapitulatif des retours utilisateurs avant la réunion de lundi matin.";

  const texts = [
    "Pense à relancer l'équipe produit sur la roadmap du quatrième trimestre avant la réunion de lundi.",
    "Compte rendu de l'entretien client : besoin d'une intégration SSO et d'un export CSV des rapports mensuels.",
    "Note rapide, vérifier la latence du modèle small sur le processeur, elle reste correcte en dessous de cinq cents millisecondes.",
    "Bonjour Marc, peux-tu m'envoyer les chiffres consolidés du mois dernier ? Merci d'avance et bonne journée.",
    "Idée d'article : comparer la transcription locale et les services cloud sous l'angle de la confidentialité des données.",
    "Réunion d'équipe, décider du passage au modèle medium pour les conférences et tester la charge sur le GPU.",
    "Rappel important, signer le devis du prestataire audio et planifier l'installation des micros pour jeudi prochain.",
    "Brouillon de message : confirmer la disponibilité pour la démonstration du produit mercredi après-midi.",
    "Observation, le seuil de détection vocale à quarante-cinq pour cent élimine bien le bruit de fond du clavier.",
    "Synthèse de la conférence : trois axes prioritaires, performance, accessibilité et support du mode hors ligne.",
    "Mémo personnel, revoir la documentation d'installation et clarifier l'étape de téléchargement initial du modèle.",
    "Penser à exporter le journal des sessions de dictée pour le rapport hebdomadaire de productivité de l'équipe.",
  ];
  const sources = ["dictée", "live", "réunion"];
  const times = ["Aujourd'hui 15:42","Aujourd'hui 14:08","Aujourd'hui 11:23","Aujourd'hui 09:51","Hier 18:30","Hier 16:12","Hier 13:45","Hier 10:02","19 juin 17:20","19 juin 14:55","19 juin 09:30","18 juin 16:40","18 juin 11:15","17 juin 15:00","17 juin 10:48","16 juin 14:20","16 juin 09:05","15 juin 17:55","15 juin 12:30","14 juin 16:10","14 juin 10:25","13 juin 15:35","13 juin 11:00","12 juin 09:40"];
  // ids = chaînes numériques, comme l'API réelle (str(e.id) d'un entier SQLite).
  // Les entrées « réunion » simulent une session diarisée : texte à étiquettes de
  // locuteur et registre renommable après coup (FR-31, renommage post-session).
  let history = times.map((t, i) => ({
    id: String(i + 1), time: t, sec: 18 + (i * 23) % 172,
    words: 38 + (i * 17) % 170, source: sources[i % 3],
    text: sources[i % 3] === "réunion"
      ? "[00:04] Locuteur 1 : " + texts[i % texts.length] +
        "\n[00:21] Locuteur 2 : " + texts[(i + 1) % texts.length]
      : texts[i % texts.length],
    speakers: sources[i % 3] === "réunion"
      ? [{ key: "spk:0", auto: "Locuteur 1", name: "" },
         { key: "spk:1", auto: "Locuteur 2", name: "" }]
      : [],
  }));

  // Dictionnaire factice (aperçu autonome de l'onglet Dictionnaire, UC-19).
  const dictData = {
    enabled: true,
    hotwords: ["faster-whisper", "Whisperty", "WebView2", "SCADA"],
    corrections: [
      { wrong: "whispeurtie", right: "Whisperty" },
      { wrong: "web viou", right: "WebView2" },
    ],
  };

  // Machine à états factice (anime le visualiseur dans l'aperçu).
  let state = "idle", timer = null, mode = "dictee";

  // État GPU factice : GPU présent mais composants absents → démontre le flux d'install.
  let gpu = { gpu: true, components: false, canInstall: true, install: "idle", message: "" };

  // Bench local factice (préréglages de performance) : ~2 s de « mesure », résultat plausible.
  let bench = { state: "idle", seconds: null, load: null, message: "" };

  // Modèle de diarisation ONNX factice (CO-19) : absent au départ pour démontrer le
  // flux de téléchargement opt-in, installé après ~3 s.
  let diarModel = { installed: false, download: { state: "idle", message: "", mb: 0 } };

  // Flux live factice (modes live/conférence) : des segments s'ajoutent au fil de
  // l'eau pour démontrer l'affichage progressif dans la tuile « Dernière transcription ».
  // liveStamps = horodatage par ligne (parallèle), comme l'API réelle (notes, UC-16).
  let liveRev = 0, liveLines = [], liveStamps = [], liveTimer = null;
  // Locuteurs factices (UC-18) : peuplés en conférence pour démontrer le panneau
  // de renommage. {key, auto, name}. speakerLabel = nom personnalisé ou étiquette auto.
  let speakers = [];
  const speakerLabel = (k) => { const s = speakers.find(x => x.key === k); return s ? (s.name || s.auto) : k; };
  const liveSamples = [
    "Bonjour à tous, merci d'être présents pour ce point d'avancement.",
    "On commence par un rapide tour des sujets prioritaires de la semaine.",
    "La transcription locale tient la latence sous les cinq cents millisecondes.",
    "Question pour l'équipe produit : où en est la roadmap du trimestre ?",
    "Côté confidentialité, aucune donnée audio ne quitte la machine.",
    "On valide le passage au modèle medium pour les conférences plus longues.",
    "Prochain jalon : préparer la démonstration pour mercredi après-midi.",
  ];
  function mockStamp(seconds) {
    const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  function startLiveMock() {
    liveLines = []; liveStamps = []; speakers = []; liveRev++;
    const diar = (mode === "conference");   // en réunion, on démontre la diarisation UC-18
    let i = 0;
    liveTimer = setInterval(() => {
      let line = liveSamples[i % liveSamples.length];
      if (diar) {
        const idx = i % 3;                   // trois voix qui alternent
        const key = "spk:" + idx;
        if (!speakers.find(s => s.key === key)) speakers.push({ key, auto: "Locuteur " + (idx + 1), name: "" });
        line = "[" + mockStamp(i * 2.2) + "] " + speakerLabel(key) + " : " + line;
      }
      liveLines.push(line);
      liveStamps.push(mockStamp(i * 2.2)); i++; liveRev++;
    }, 2200);
  }
  function stopLiveMock() {
    if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
  }

  return {
    poll: () => ({
      state,
      level: (state === "recording" || state === "live" || state === "conference")
        ? 0.35 + Math.random() * 0.5 : (state === "processing" ? 0.2 : 0),
      liveRev,
      noticeRev: 0, modelOk: true, modelLoaded: true,
    }),
    get_notice: () => ({ rev: 0, text: "", kind: "info" }),
    // Modèle présent dans l'aperçu autonome (la bannière de téléchargement reste
    // masquée ; le flux complet se voit avec le vrai backend).
    model_status: () => ({
      ok: true, error: "", size: "small", canDownload: true, sizeLabel: "~485 Mo",
      download: { state: "idle", message: "", mb: 0 },
    }),
    download_model: () => ({ ok: true, state: "running" }),
    get_dashboard: () => ({ lastText, statsWords: stats.words, statsDur: stats.dur, statsTrans: stats.trans, combo: cfg.combo, model: cfg.model, device: cfg.device }),
    set_mode: (m) => { if (m) mode = m; return { ok: true }; },
    get_live_text: () => ({ rev: liveRev, text: liveLines.join("\n"), stamps: liveStamps.slice() }),
    // Diarisation (UC-18) : liste des locuteurs + renommage rétroactif (aperçu autonome).
    get_speakers: () => ({
      active: state === "conference" && speakers.length > 0,
      speakers: speakers.map(s => ({ key: s.key, auto: s.auto, name: s.name, label: s.name || s.auto, count: 1 })),
    }),
    rename_speaker: (key, name) => {
      const s = speakers.find(x => x.key === key);
      if (!s) return { ok: false, error: "Locuteur inconnu." };
      const before = s.name || s.auto;
      s.name = (name || "").trim();
      const after = s.name || s.auto;
      // Rétroactif : réécrit les lignes déjà affichées avec le nouveau libellé (US-12).
      liveLines = liveLines.map(l => l.replace("] " + before + " : ", "] " + after + " : "));
      liveRev++;
      return { ok: true };
    },
    // Notes en session (UC-16) : simule WhispertyApp.add_note (aperçu autonome).
    add_note: (text, stamp) => {
      text = (text || "").trim();
      if (!text) return { ok: false, error: "Note vide." };
      if (state !== "live" && state !== "conference") return { ok: false, error: "Aucune session live ou réunion en cours." };
      liveLines.push("[Note] " + text); liveStamps.push(stamp || ""); liveRev++;
      return { ok: true };
    },
    toggle_record: () => {
      if (state === "idle") {
        if (mode === "live") { state = "live"; startLiveMock(); }
        else if (mode === "conference") { state = "conference"; startLiveMock(); }
        else { state = "recording"; }
      } else if (state === "recording") {
        state = "processing";
        clearTimeout(timer);
        timer = setTimeout(() => { state = "idle"; stats.words += 42 + Math.floor(Math.random() * 60); stats.trans += 1; }, 1700);
      } else if (state === "live" || state === "conference") {
        stopLiveMock();
        if (liveLines.length) { lastText = liveLines.join("\n"); stats.trans += 1; }
        state = "idle";
      } else { state = "idle"; }
      return { ok: true };
    },
    get_config: () => JSON.parse(JSON.stringify(cfg)),
    save_config: (p) => { Object.assign(cfg, p); return { ok: true }; },
    // Dictionnaire (UC-19) : jeu d'exemple pour l'aperçu autonome.
    get_dictionary: () => JSON.parse(JSON.stringify(dictData)),
    save_dictionary: (p) => { dictData.hotwords = (p.hotwords || []).slice(); dictData.corrections = (p.corrections || []).map(c => ({ ...c })); return { ok: true, hotwords: dictData.hotwords.length, corrections: dictData.corrections.length }; },
    open_dictionary: () => ({ ok: true }),
    gpu_status: () => ({ ...gpu }),
    install_gpu: () => {
      if (gpu.install === "running") return { ok: true, state: "running" };
      gpu.install = "running"; gpu.message = "Téléchargement des composants GPU (~1,3 Go)…";
      setTimeout(() => {
        gpu.install = "done"; gpu.components = true;
        gpu.message = "Composants GPU installés. Activez « CUDA (GPU) » puis enregistrez.";
      }, 3500);
      return { ok: true, state: "running" };
    },
    run_bench: () => {
      if (bench.state === "running") return { ok: true };
      bench = { state: "running", seconds: null, load: null, message: "Mesure en cours (audio témoin local)…" };
      setTimeout(() => { bench = { state: "done", seconds: 1.42, load: 0.86, message: "" }; }, 2200);
      return { ok: true };
    },
    bench_status: () => ({ ...bench }),
    diar_model_status: () => ({
      backend: cfg.diarBackend, installed: diarModel.installed,
      sizeLabel: "~26 Mo", download: { ...diarModel.download },
    }),
    download_diar_model: () => {
      if (diarModel.download.state === "running") return { ok: true };
      diarModel.download = { state: "running", message: "Téléchargement du modèle de diarisation (~26 Mo)…", mb: 8 };
      setTimeout(() => {
        diarModel = { installed: true, download: { state: "done", message: "Modèle de diarisation installé.", mb: 26 } };
      }, 3000);
      return { ok: true };
    },
    list_microphones: () => cfg.mics,
    list_audio_outputs: () => [
      { value: null, label: "Sortie par défaut" },
      { value: 0, label: "Haut-parleurs (Realtek) (défaut)" },
      { value: 1, label: "Casque USB — Jabra Evolve" },
      { value: 2, label: "Écran HDMI — Dell U2720Q" },
    ],
    set_source: () => ({ ok: true }),
    get_history: () => ({ total: history.length, items: history.map(h => ({ ...h })) }),
    search_history: (q) => ({
      ids: history
        .filter(h => (h.text || "").toLowerCase().includes(String(q || "").toLowerCase()))
        .map(h => String(h.id)),
    }),
    delete_history: (id) => { history = history.filter(h => h.id !== id); return { ok: true }; },
    clear_history: () => { history = []; return { ok: true }; },
    // Renommage post-session (FR-31) : rétroactif sur le texte archivé (aperçu autonome).
    rename_history_speaker: (id, key, name) => {
      const h = history.find(x => x.id === id);
      const s = h && (h.speakers || []).find(x => x.key === key);
      if (!s) return { ok: false, error: "Locuteur inconnu." };
      const before = s.name || s.auto;
      s.name = (name || "").trim();
      const after = s.name || s.auto;
      h.text = h.text.split("] " + before + " : ").join("] " + after + " : ");
      return { ok: true, fileUpdated: true };
    },
    copy_text: (t) => { try { navigator.clipboard && navigator.clipboard.writeText(t); } catch (e) {} return { ok: true }; },
    win_minimize: () => ({ ok: true }), win_maximize: () => ({ ok: true }), win_close: () => ({ ok: true }),
    win_move: () => ({ ok: true }),
    get_version: () => ({ version: "1.1.0" }),
  };
})();

// Appelle une méthode du pont Python si présent, sinon la doublure locale.
function call(method, ...args) {
  const api = window.pywebview && window.pywebview.api;
  if (api && typeof api[method] === "function") {
    return Promise.resolve(api[method](...args));
  }
  return Promise.resolve(Mock[method] ? Mock[method](...args) : null);
}

// ───────────────────────────── État de l'UI ────────────────────────────────
const ui = {
  tab: "dashboard",
  mode: "dictee",
  state: "idle",
  source: null,        // sortie audio choisie pour les modes loopback (null = défaut)
  sourceCount: 0,      // nombre d'options de source (sélecteur masqué si ≤ 1)
  cfg: null,
  dict: { enabled: true, hotwords: [], corrections: [] },  // éditeur dictionnaire (UC-19)
  hist: { all: [], query: "", mode: "all", words: 0, page: 1, expanded: null, searchIds: null },
  capturing: false,
  copiedId: null,
  stopping: false,  // arrêt demandé : retour visuel immédiat le temps que le worker finalise
  liveRev: -1,      // dernière révision du flux live vue (live/conférence) ; -1 = à récupérer
  liveLines: [],    // lignes du flux affiché (rendu + copie + citation de note)
  liveStamps: [],   // horodatage par ligne (parallèle) — ancrage des notes-citations (FR-25)
  speakerKeys: "",  // signature des locuteurs rendus (UC-18) — re-render seulement si elle change
  noteStamp: null,  // horodatage en attente pour la prochaine note (« Noter » sur une ligne)
  noticeRev: null,  // dernière notice vue (toasts) ; null = premier poll pas encore passé
  modelOk: true,    // false = échec de chargement du modèle → bannière de téléchargement
  modelLoaded: true, // modèle en mémoire ? (libellé « Chargement du modèle… » sinon)
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// ───────────────────────────── Raccourci clavier ───────────────────────────
const MOD_LABEL = { "<ctrl>": "Ctrl", "<alt>": "Alt", "<shift>": "Maj", "<cmd>": "Win" };
const KEY_LABEL = { "<space>": "Espace", "<enter>": "Entrée", "<tab>": "Tab", "<esc>": "Échap", "<backspace>": "Retour" };

function comboToKeys(combo) {
  if (!combo) return ["—"];
  return combo.split("+").map(tok => {
    tok = tok.trim();
    if (MOD_LABEL[tok]) return MOD_LABEL[tok];
    if (KEY_LABEL[tok]) return KEY_LABEL[tok];
    if (/^<f\d+>$/.test(tok)) return tok.slice(1, -1).toUpperCase();
    return tok.replace(/[<>]/g, "").toUpperCase();
  });
}

function renderKeys(container, combo) {
  const keys = comboToKeys(combo);
  container.innerHTML = keys.map(k => `<span class="kbd">${escapeHtml(k)}</span>`).join('<span class="kbd-plus">+</span>');
}

// Convertit un évènement clavier (capture) en combo format pynput.
function eventToCombo(e) {
  const mods = [];
  if (e.ctrlKey) mods.push("<ctrl>");
  if (e.altKey) mods.push("<alt>");
  if (e.shiftKey) mods.push("<shift>");
  if (e.metaKey) mods.push("<cmd>");
  let key = e.key;
  if (["Control", "Alt", "Shift", "Meta"].includes(key)) return null; // modificateur seul
  const special = { " ": "<space>", "Enter": "<enter>", "Tab": "<tab>", "Escape": "<esc>", "Backspace": "<backspace>" };
  if (special[key]) key = special[key];
  else if (/^F\d{1,2}$/.test(key)) key = "<" + key.toLowerCase() + ">";
  else if (key.length === 1) key = key.toLowerCase();
  else return null; // touche non gérée
  return mods.concat([key]).join("+");
}

// ───────────────────────────── Onglets / navigation ────────────────────────
function setTab(tab) {
  ui.tab = tab;
  $$(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".screen").forEach(s => s.classList.toggle("active", s.id === "screen-" + tab));
  if (tab === "configuration") loadConfig();
  if (tab === "dictionnaire") loadDictionary();
  if (tab === "historique") loadHistory();
}

// ───────────────────────────── Dashboard ───────────────────────────────────
let waveBars = null;
function ensureBars() {
  if (waveBars) return waveBars;
  waveBars = [];
  for (let i = 0; i < 44; i++) {
    waveBars.push({ dur: (0.65 + Math.random() * 0.85).toFixed(2), delay: (Math.random() * 0.7).toFixed(2) });
  }
  return waveBars;
}

// Code couleur partagé par mode : Dictée = violet, Live = vert, Conférence = ambre.
// (Cohérent avec les catégories de l'historique, cf. CAT.) Source unique de vérité
// pour teinter le sélecteur de mode, le bouton « Démarrer », le visualiseur et l'état.
const MODE_THEME = {
  dictee:     { accent: "#c084fc", ring: "rgba(168,85,247,0.5)", glow: "rgba(124,58,237,0.42)", grad: "linear-gradient(135deg,#7c3aed,#a855f7)", wave: "linear-gradient(180deg,#c084fc,#7c3aed)" },
  live:       { accent: "#4ade80", ring: "rgba(34,197,94,0.5)",  glow: "rgba(22,163,74,0.45)",  grad: "linear-gradient(135deg,#16a34a,#22c55e)", wave: "linear-gradient(180deg,#4ade80,#16a34a)" },
  conference: { accent: "#fbbf24", ring: "rgba(245,158,11,0.5)", glow: "rgba(217,119,6,0.45)",  grad: "linear-gradient(135deg,#d97706,#f59e0b)", wave: "linear-gradient(180deg,#fbbf24,#d97706)" },
};
function modeTheme() { return MODE_THEME[ui.mode] || MODE_THEME.dictee; }

// Courte explication de chaque mode (affichée sous le sélecteur du dashboard).
const MODE_INFO = {
  dictee:     "Dictée à la demande via le raccourci : vous parlez, le texte est inséré dans l'application active.",
  live:       "Transcription en continu d'une sortie audio (vidéo, appel…) en temps réel, sans injection.",
  conference: "Réunion : micro et sortie système capturés ensemble, transcrits par locuteur puis exportés (.txt/.md).",
};
function renderModeDesc() {
  const el = $("#mode-desc");
  if (!el) return;
  el.innerHTML = `<span class="accent" style="background:${modeTheme().accent}"></span><span>${MODE_INFO[ui.mode] || ""}</span>`;
}

// États « en cours » (capture active) et leurs libellés.
const RUNNING = ["recording", "live", "conference"];
const RUN_LABEL = {
  recording:  "Enregistrement en cours",
  live:       "Live en cours",
  conference: "Réunion en cours",
};

// État transitoire « Arrêt en cours… » : l'arrêt d'un live/réunion/dictée n'est pas
// instantané (le worker termine la transcription du segment en cours avant de rendre
// la main). On le signale tout de suite pour que le clic sur « Arrêter » soit visible.
function renderStopping() {
  $("#status-row").innerHTML = `<span class="spinner"></span><span class="status-label" style="color:#fbbf24">Arrêt en cours…</span>`;
  $("#action-slot").innerHTML = `<button class="btn-busy" disabled><span class="spinner sm"></span>Arrêt…</button>`;
}

function onRecClick() {
  const running = RUNNING.includes(ui.state);
  call("toggle_record").then(refreshState);
  if (running) {
    ui.stopping = true;
    renderStopping();
    // Filet de sécurité : si l'arrêt traîne anormalement, on redonne la main (nouvel essai).
    clearTimeout(onRecClick._t);
    onRecClick._t = setTimeout(() => { if (ui.stopping) { ui.stopping = false; renderStatus(ui.state); } }, 30000);
  }
}

function renderStatus(state) {
  // Pendant un arrêt demandé, on garde le retour visuel tant que l'état n'a pas changé.
  if (ui.stopping && state !== "idle" && state !== "processing") {
    renderStopping();
    return;
  }
  const t = modeTheme();

  // Ligne d'état (point + libellé), teintée par le mode quand la capture est active.
  const row = $("#status-row");
  if (state === "processing") {
    // Au démarrage (préchargement) le modèle n'est pas encore en mémoire : afficher
    // « Transcription… » serait faux et déroutant — on nomme la vraie attente.
    const busy = ui.modelLoaded ? "Transcription…" : "Chargement du modèle…";
    row.innerHTML = `<span class="spinner"></span><span class="status-label" style="color:#fbbf24">${busy}</span>`;
  } else if (RUNNING.includes(state)) {
    row.innerHTML = `<span class="dot pulse" style="background:${t.accent};--ring:${t.ring}"></span><span class="status-label" style="color:${t.accent}">${RUN_LABEL[state] || "En cours"}</span>`;
  } else {
    row.innerHTML = `<span class="dot idle"></span><span class="status-label" style="color:#86efac">En attente</span>`;
  }

  // Visualiseur (barres aux couleurs du mode ; ambre pendant la transcription).
  const wave = $("#wave");
  if (state === "idle") {
    wave.innerHTML = `<div class="idle"></div>`;
  } else {
    const bars = ensureBars();
    const fill = state === "processing" ? "#f59e0b" : t.wave;
    wave.innerHTML = bars.map(b =>
      `<div class="bar" style="background:${fill};animation-duration:${b.dur}s;animation-delay:${b.delay}s;"></div>`
    ).join("");
  }

  // Bouton d'action (le « Démarrer » prend le dégradé du mode ; « Arrêter » reste rouge).
  const slot = $("#action-slot");
  if (state === "idle") {
    const label = ui.mode === "live" ? "Démarrer le live" : ui.mode === "conference" ? "Démarrer la réunion" : "Démarrer la dictée";
    slot.innerHTML = `<button class="btn-primary" id="rec-btn" style="background:${t.grad};box-shadow:0 6px 20px ${t.glow}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5.5" y="2" width="5" height="8" rx="2.5"/><path d="M3.5 8a4.5 4.5 0 0 0 9 0"/><line x1="8" y1="12.5" x2="8" y2="14.5"/></svg>${label}</button>`;
  } else if (state === "processing") {
    const busy = ui.modelLoaded ? "Traitement…" : "Chargement du modèle…";
    slot.innerHTML = `<button class="btn-busy" disabled><span class="spinner sm"></span>${busy}</button>`;
  } else {
    slot.innerHTML = `<button class="btn-stop" id="rec-btn"><svg width="14" height="14" viewBox="0 0 14 14"><rect x="2.5" y="2.5" width="9" height="9" rx="2" fill="currentColor"/></svg>Arrêter</button>`;
  }
  const recBtn = $("#rec-btn");
  if (recBtn) recBtn.addEventListener("click", onRecClick);
}

function applyState(state) {
  if (state === ui.state) return;
  const prev = ui.state;
  ui.state = state;
  ui.stopping = false;            // l'état réel a changé : fin du transitoire « Arrêt… »
  clearTimeout(onRecClick._t);
  renderStatus(state);
  updateSourceVisibility();       // visible seulement au repos (modes loopback)
  // Entrée/sortie du flux live (live/conférence) : bascule la tuile « Dernière transcription ».
  const wasFeed = isLiveFeed(prev), nowFeed = isLiveFeed(state);
  if (nowFeed && !wasFeed) setLiveTile(true);
  else if (wasFeed && !nowFeed) { setLiveTile(false); loadDashboard(); }  // texte final via l'historique
  // Rechargement du dashboard quand une dictée vient de se terminer.
  if (state === "idle" && (prev === "processing" || prev === "recording")) {
    loadDashboard();
  }
}

async function refreshState() {
  const p = await call("poll");
  const { state, level, liveRev } = p;
  // Modèle en mémoire ? (avant applyState : renderStatus lit ui.modelLoaded.)
  const loaded = p.modelLoaded !== false;
  if (loaded !== ui.modelLoaded) {
    ui.modelLoaded = loaded;
    if (state === ui.state && state === "processing") renderStatus(state);
  }
  applyState(state);
  // Modulation discrète de l'amplitude par le niveau réel.
  const amp = Math.max(0.25, Math.min(1, 0.3 + level));
  $("#wave").style.setProperty("--amp", amp.toFixed(2));
  // Flux live « au fil de l'eau » : met à jour la tuile si de nouveaux segments sont arrivés.
  pollLiveFeed(state, liveRev);
  // Retours utilisateur (toasts) et bannière modèle : payload minimal, contenu à la demande.
  pollNotice(p.noticeRev);
  pollModelBanner(p.modelOk !== false);
}

// ── Toasts (notices du backend) ──────────────────────────────────────────────
// Le backend publie un compteur (noticeRev) ; le texte n'est récupéré qu'au
// changement, puis affiché en toast (erreur micro/modèle, fin de session, copie…).
async function pollNotice(rev) {
  if (rev == null) return;
  if (ui.noticeRev === null && rev === 0) { ui.noticeRev = 0; return; }  // rien à rejouer
  if (rev === ui.noticeRev) return;
  ui.noticeRev = rev;
  const n = (await call("get_notice")) || {};
  if (n.rev != null) ui.noticeRev = n.rev;
  if (n.text) showToast(n.text, n.kind || "info");
}

function showToast(text, kind) {
  const el = $("#toast");
  if (!el) return;
  $("#toast-text").textContent = text;
  el.className = "toast " + (["error", "warn", "info"].includes(kind) ? kind : "info");
  el.style.display = "flex";
  clearTimeout(showToast._t);
  // Les erreurs restent plus longtemps (le temps de lire l'action à faire).
  showToast._t = setTimeout(hideToast, kind === "error" ? 9000 : 6000);
}

function hideToast() {
  clearTimeout(showToast._t);
  const el = $("#toast");
  if (el) el.style.display = "none";
}

// ── Bannière modèle (téléchargement guidé) ───────────────────────────────────
// Visible quand le dernier chargement du modèle a échoué (poll().modelOk faux) :
// propose le téléchargement opt-in, suit sa progression (polling 1,5 s pendant le
// téléchargement, comme l'installation GPU), puis disparaît quand le modèle charge.
function pollModelBanner(ok) {
  if (ok === ui.modelOk) return;
  ui.modelOk = ok;
  if (ok) hideModelBanner();
  else refreshModelBanner();
}

function hideModelBanner() {
  clearTimeout(refreshModelBanner._t);
  const b = $("#model-banner");
  if (b) b.style.display = "none";
}

async function refreshModelBanner() {
  clearTimeout(refreshModelBanner._t);
  const s = (await call("model_status")) || {};
  const b = $("#model-banner");
  if (!b) return;
  if (s.ok || ui.modelOk) { hideModelBanner(); return; }
  const dl = s.download || {};
  let html;
  if (dl.state === "running" || dl.state === "done") {
    b.className = "model-banner running";
    const head = dl.state === "done" ? "Modèle téléchargé — activation…" : (dl.message || "Téléchargement du modèle…");
    const prog = dl.state === "running" && dl.mb ? `${(+dl.mb).toLocaleString("fr-FR")} Mo téléchargés. ` : "";
    html = `<span class="mb-ico"><span class="spinner"></span></span>
      <span class="mb-text"><b>${escapeHtml(head)}</b>
      <span class="mb-sub">${prog}Téléchargement unique — ensuite, tout reste 100 % hors-ligne.</span></span>`;
    refreshModelBanner._t = setTimeout(refreshModelBanner, 1500);
  } else {
    b.className = "model-banner";
    const label = s.sizeLabel ? ` (${s.sizeLabel})` : "";
    const sub = dl.state === "error"
      ? (dl.message || "Le téléchargement a échoué.")
      : "La dictée est indisponible sans modèle. Téléchargement unique ; ensuite tout reste hors-ligne.";
    const btn = s.canDownload
      ? `<button class="btn-primary sm" id="model-dl-btn"><span>${dl.state === "error" ? "Réessayer" : "Télécharger" + escapeHtml(label)}</span></button>`
      : "";
    html = `<span class="mb-ico">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#fbbf24" stroke-width="1.5"><path d="M10 3L2.5 16h15z" stroke-linejoin="round"/><line x1="10" y1="8" x2="10" y2="11.5"/><circle cx="10" cy="13.8" r="0.4" fill="#fbbf24"/></svg>
      </span>
      <span class="mb-text"><b>Le modèle « ${escapeHtml(s.size || "?")} » n'est pas installé.</b>
      <span class="mb-sub">${escapeHtml(sub)}</span></span>${btn}`;
  }
  b.innerHTML = html;
  b.style.display = "flex";
  const btn = $("#model-dl-btn");
  if (btn) btn.addEventListener("click", async () => {
    btn.disabled = true;
    const r = (await call("download_model")) || {};
    if (r.ok === false && r.error) showToast(r.error, "error");
    refreshModelBanner();
  });
}

async function loadVersion() {
  const data = (await call("get_version")) || {};
  const version = data.version || "0.0.0";
  const label = "v" + version;
  const sb = $("#app-version");
  if (sb) sb.textContent = label;
  const cfg = $("#config-version");
  if (cfg) cfg.textContent = "Whisperty " + label;
}

async function loadDashboard() {
  const d = await call("get_dashboard");
  // En flux live/conférence, la tuile est pilotée par pollLiveFeed : ne pas l'écraser.
  if (!isLiveFeed(ui.state)) {
    const el = $("#last-text");
    if (d.lastText) {
      el.textContent = d.lastText;
    } else {
      // Premier lancement (historique vide) : guider le premier geste plutôt
      // qu'afficher un tiret — le raccourci réel est mis en évidence.
      const keys = comboToKeys(d.combo)
        .map(k => `<span class="kbd">${escapeHtml(k)}</span>`)
        .join('<span class="kbd-plus">+</span>');
      el.innerHTML = `<span class="hint">Aucune transcription pour le moment. Appuyez sur ${keys}, parlez, faites une courte pause : le texte s'insère dans l'application active.</span>`;
    }
  }
  $("#stat-words").textContent = (d.statsWords || 0).toLocaleString("fr-FR");
  $("#stat-dur").textContent = d.statsDur || 0;
  $("#stat-trans").textContent = d.statsTrans || 0;
  renderKeys($("#dash-hotkey"), d.combo);
  $("#sb-model").textContent = d.model === "cohere" ? "cohere-2" : "whisper-" + (d.model || "small");
  $("#sb-device").textContent = d.device || "CPU";
}

// ── Flux live « au fil de l'eau » (modes Live continu / Conférence) ──────────
// La tuile « Dernière transcription » devient un flux en direct : chaque segment
// transcrit s'y ajoute, le titre passe à « Transcription en direct » et la zone
// défile vers le dernier segment. Hors de ces modes, comportement inchangé.
const LIVE_FEED = ["live", "conference"];
function isLiveFeed(state) { return LIVE_FEED.includes(state); }

// Bascule la tuile en mode flux direct (on=true) ou la restaure (on=false).
// En flux direct, la classe live-feed sur la section dashboard étend la carte de
// transcription à toute la hauteur disponible et masque les stats du jour, afin
// d'afficher l'ensemble du texte (cf. styles.css).
function setLiveTile(on) {
  const title = $("#last-title");
  const el = $("#last-text");
  const screen = $("#screen-dashboard");
  const noteRow = $("#note-row");
  if (on) {
    if (title) title.textContent = "Transcription en direct";
    el.classList.add("live");
    if (screen) screen.classList.add("live-feed");
    el.textContent = "En écoute…";
    ui.liveRev = -1;   // force la récupération du texte au prochain poll
    ui.liveLines = [];
    ui.liveStamps = [];
    if (noteRow) noteRow.style.display = "flex";  // prise de note en session (UC-16)
  } else {
    if (title) title.textContent = "Dernière transcription";
    el.classList.remove("live");
    if (screen) screen.classList.remove("live-feed");
    if (noteRow) noteRow.style.display = "none";
  }
  const noteInput = $("#note-input");
  if (noteInput) noteInput.value = "";
  ui.noteStamp = null;
  // Panneau des locuteurs (UC-18) : masqué à l'entrée comme à la sortie ; il ne
  // réapparaît que si refreshSpeakers détecte une diarisation active en conférence.
  const speakers = $("#speakers-panel");
  if (speakers) speakers.style.display = "none";
  ui.speakerKeys = "";
}

// Une ligne du flux est-elle une note utilisateur ? (préfixe « [Note] » en live,
// « [MM:SS] Note : … » en réunion — cf. live.add_note / conference.add_note.)
function isNoteLine(line) {
  return line.startsWith("[Note]") || /^\[\d{1,4}:[0-5]\d\] Note :/.test(line);
}

// Rend le flux ligne par ligne : les notes sont mises en valeur (US-10) et chaque
// segment porte une action « Noter » au survol (note-citation, FR-25).
function renderLiveLines(el, lines) {
  el.innerHTML = lines.map((l, i) => {
    const note = isNoteLine(l);
    const btn = note ? "" :
      `<button class="line-note-btn" data-i="${i}" title="Noter ce passage">` +
      `<svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M9.5 2.5l2 2L5 11l-2.6.6L3 9z"/><path d="M8.5 3.5l2 2"/></svg></button>`;
    return `<span class="live-line${note ? " note" : ""}">${escapeHtml(l)}${btn}</span>`;
  }).join("");
}

// Récupère le texte du flux quand de nouveaux segments sont arrivés (rev a changé).
// Appelé à chaque tick de polling ; ne fait un aller-retour que sur changement réel.
async function pollLiveFeed(state, liveRev) {
  if (!isLiveFeed(state)) return;
  if (liveRev === ui.liveRev) return;            // rien de neuf depuis le dernier fetch
  let data;
  try {
    data = (await call("get_live_text")) || {};
  } catch (_err) {
    return; // rev non consommée : la mise à jour sera retentée au prochain tick
  }
  ui.liveRev = liveRev;                          // consommée APRÈS un fetch réussi
  if (data.rev != null) ui.liveRev = data.rev;   // évite un re-fetch si rev a avancé entre-temps
  const el = $("#last-text");
  if (!isLiveFeed(ui.state)) return;             // le mode a pu changer pendant l'await
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  ui.liveLines = (data.text || "").trim() ? (data.text || "").split("\n") : [];
  ui.liveStamps = data.stamps || [];
  if (!ui.liveLines.length) el.textContent = "En écoute…";
  else renderLiveLines(el, ui.liveLines);
  if (atBottom) el.scrollTop = el.scrollHeight;  // suit le dernier segment (sauf défilement manuel)
  if (ui.state === "conference") refreshSpeakers();  // locuteurs (UC-18) : suivent les segments
}

// ── Locuteurs détectés (UC-18, diarisation) ──────────────────────────────────
// Panneau visible uniquement en réunion diarisée : liste les voix détectées avec un
// champ de renommage à chaud (FR-31/US-12). Récupéré au fil des segments (liveRev
// change) ; re-rendu seulement quand la liste des locuteurs change, pour ne pas voler
// le focus d'un champ en cours d'édition.
async function refreshSpeakers() {
  const panel = $("#speakers-panel");
  if (!panel) return;
  const data = (await call("get_speakers")) || {};
  const list = data.speakers || [];
  if (ui.state !== "conference" || !data.active || !list.length) {
    panel.style.display = "none";
    ui.speakerKeys = "";
    return;
  }
  panel.style.display = "block";
  const sig = list.map(s => s.key).join("|");
  if (sig === ui.speakerKeys) return;    // même ensemble de locuteurs : ne pas re-render (édition en cours)
  ui.speakerKeys = sig;
  renderSpeakers(list);
}

function renderSpeakers(list) {
  $("#speakers-list").innerHTML = list.map(s =>
    `<div class="speaker-row">` +
    `<span class="speaker-tag">${escapeHtml(s.auto)}</span>` +
    `<input class="speaker-input" type="text" maxlength="60" data-key="${escapeHtml(s.key)}" ` +
    `value="${escapeHtml(s.name || "")}" placeholder="Renommer (ex. Marie Dupont)…">` +
    `</div>`
  ).join("");
}

async function saveSpeakerName(key, name) {
  if (!key) return;
  await call("rename_speaker", key, (name || "").trim());
  // Le backend réémet le flux (liveRev change) → la tuile et l'export reflètent le nom.
}

function bindSpeakers() {
  const list = $("#speakers-list");
  if (!list) return;
  // change = validation (blur / Entrée-blur) ; on force le blur sur Entrée.
  list.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.classList.contains("speaker-input")) {
      e.preventDefault(); e.target.blur();
    }
  });
  list.addEventListener("change", e => {
    if (e.target.classList.contains("speaker-input")) saveSpeakerName(e.target.dataset.key, e.target.value);
  });
}

// ── Notes en session (UC-16) ─────────────────────────────────────────────────
// Champ sous la tuile (Entrée/bouton = valider ; vide = ignorée, US-10) et action
// « Noter » sur une ligne du flux (citation ancrée à l'horodatage du segment).
async function submitNote() {
  const input = $("#note-input");
  const text = (input.value || "").trim();
  if (!text) return;                             // note vide ignorée silencieusement
  const r = (await call("add_note", text, ui.noteStamp)) || {};
  if (r.ok) { input.value = ""; ui.noteStamp = null; }
}

function quoteLine(i) {
  const line = ui.liveLines[i] || "";
  // Citation sans l'horodatage de tête (réunion) : le stamp est transmis à part.
  const text = line.replace(/^\[\d{1,4}:[0-5]\d(:[0-5]\d)?\]\s*/, "");
  const input = $("#note-input");
  input.value = "Citation : « " + text + " » — ";
  ui.noteStamp = ui.liveStamps[i] || null;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function bindNotes() {
  $("#note-add").addEventListener("click", submitNote);
  $("#note-input").addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); submitNote(); }
  });
  // Champ vidé à la main : la note suivante reprend l'horodatage « maintenant ».
  $("#note-input").addEventListener("input", e => { if (!e.target.value.trim()) ui.noteStamp = null; });
  // Délégation : les lignes du flux sont re-rendues à chaque nouveau segment.
  $("#last-text").addEventListener("click", e => {
    const btn = e.target.closest(".line-note-btn");
    if (btn) quoteLine(+btn.dataset.i);
  });
}

// Source audio (sortie système) des modes loopback — équivalent inline des
// sous-menus du tray. Choix éphémère (par démarrage), transmis à start_live/
// start_conference côté Python via set_source.
async function loadSources() {
  const opts = (await call("list_audio_outputs")) || [];
  ui.sourceCount = opts.length;
  const sel = $("#dash-source");
  sel.innerHTML = opts.map(o =>
    `<option value="${o.value === null ? "" : o.value}">${escapeHtml(o.label)}</option>`
  ).join("");
  const wanted = ui.source == null ? "" : String(ui.source);
  sel.value = wanted;
  // La source mémorisée a pu disparaître (périphérique débranché entre deux chargements) :
  // si l'affectation n'a pas « pris », on retombe sur la sortie par défaut et on
  // resynchronise le backend pour éviter de démarrer sur un index invalide.
  if (sel.value !== wanted) {
    ui.source = null;
    sel.value = "";
    call("set_source", null);
  }
  updateSourceVisibility();
}

// Le sélecteur n'a de sens qu'au repos, en mode loopback, et s'il y a un choix
// réel (plus que « Sortie par défaut »). Sinon masqué (cohérent avec le tray).
function updateSourceVisibility() {
  const loop = ui.mode === "live" || ui.mode === "conference";
  const show = loop && ui.state === "idle" && ui.sourceCount > 1;
  const row = $("#source-row");
  if (row) row.style.display = show ? "" : "none";
}

// ───────────────────────────── Configuration ───────────────────────────────
const MODELS = ["cohere", "tiny", "base", "small", "medium", "large-v3"];

// Préréglages de performance (Q-07/RSK-02) : combinaisons taille + compute_type
// prêtes à l'emploi pour qui ne sait pas les composer. Ils REMPLISSENT les champs
// (ui.cfg), l'application passe par « Enregistrer » (circuit save_config habituel).
// « Précis » ne force pas le périphérique : float16 seulement si CUDA est déjà choisi.
const PRESETS = {
  rapide:    { model: "base",     compute: () => "int8" },
  equilibre: { model: "cohere",   compute: () => "int8" },
  precis:    { model: "large-v3", compute: () => (ui.cfg.device || "").toUpperCase() === "CUDA" ? "float16" : "int8" },
};

function applyPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  ui.cfg.model = p.model;
  ui.cfg.compute = p.compute();
  $$("#model-opts .seg").forEach(x => x.classList.toggle("active", x.dataset.model === p.model));
  refreshGpuStatus();
  syncPresets();
}

// Surligne le préréglage qui correspond à la sélection courante (taille + compute,
// compute attendu recalculé selon le périphérique) ; aucun si combinaison manuelle.
function syncPresets() {
  $$("#preset-opts .seg").forEach(b => {
    const p = PRESETS[b.dataset.preset];
    b.classList.toggle(
      "active",
      !!p && ui.cfg.model === p.model && (ui.cfg.compute || "int8") === p.compute()
    );
  });
}

async function loadConfig() {
  const c = await call("get_config");
  ui.cfg = c;

  // Taille du modèle
  $("#model-opts").innerHTML = MODELS.map(m =>
    `<button class="seg soft ${m === c.model ? "active" : ""}" data-model="${m}"><span>${m}</span></button>`
  ).join("");
  $$("#model-opts .seg").forEach(b => b.addEventListener("click", () => {
    ui.cfg.model = b.dataset.model;
    $$("#model-opts .seg").forEach(x => x.classList.toggle("active", x === b));
    refreshGpuStatus();
    syncPresets();  // une taille choisie à la main peut sortir du préréglage
  }));
  syncPresets();
  refreshBenchStatus();  // reflète une mesure encore en cours (retour sur l'onglet)

  $("#cfg-device").value = c.device;
  $("#cfg-langue").value = c.langue;

  // Micros
  const mics = c.mics || (await call("list_microphones"));
  // Libellés échappés : les noms de périphériques viennent du matériel (cf. loadSources).
  $("#cfg-mic").innerHTML = mics.map(m =>
    `<option value="${m.value === null ? "" : m.value}">${escapeHtml(m.label)}</option>`
  ).join("");
  $("#cfg-mic").value = c.mic === null || c.mic === undefined ? "" : String(c.mic);

  // VAD / silence
  $("#cfg-vad").value = c.vad;
  $("#vad-label").textContent = (c.vad / 1000).toFixed(3);
  $("#cfg-silence").value = c.silence;
  $("#silence-label").textContent = c.silence + " ms";

  // Raccourci
  renderKeys($("#combo-display"), c.combo);
  ui.cfg.combo = c.combo;

  // Injection
  $$("#inj-switch .seg").forEach(b => b.classList.toggle("active", b.dataset.inj === c.injection));
  $("#cfg-delai").value = c.delai;
  $("#delai-label").textContent = c.delai + " ms";

  // IA (raffinage de dictée + résumé de fin de session — même LLM local)
  setSwitch($("#ia-switch"), c.ia);
  setSwitch($("#resume-switch"), c.resume);
  $("#cfg-ia-endpoint").value = c.iaEndpoint || "";
  $("#cfg-ia-model").value = c.iaModel || "";
  applyIaState(c.ia || c.resume);

  // Confidentialité
  setSwitch($("#local-switch"), c.localOnly);
  $("#local-badge").style.display = c.localOnly ? "" : "none";

  // Réunion (UC-10 / UC-18)
  ui.cfg.distinguishSpeakers = c.distinguishSpeakers !== false;
  ui.cfg.diarization = !!c.diarization;
  ui.cfg.maxSpeakers = c.maxSpeakers ?? 6;
  ui.cfg.labelPrefix = c.labelPrefix || "Locuteur";
  ui.cfg.diarBackend = c.diarBackend === "onnx" ? "onnx" : "mfcc";

  // Support GPU (affiché si CUDA sélectionné)
  refreshGpuStatus();
  applyConferenceConfigState();
}

function applyConferenceConfigState() {
  const distinguish = !!ui.cfg.distinguishSpeakers;
  const diarization = !!ui.cfg.diarization;
  const distSw = $("#conf-distinguish-switch");
  const diarSw = $("#conf-diarization-switch");
  const fields = $("#conf-diarization-fields");
  const hint = $("#conf-diarization-hint");
  if (!distSw || !diarSw) return;

  setSwitch(distSw, distinguish);
  setSwitch(diarSw, diarization);
  diarSw.disabled = !distinguish;
  diarSw.style.opacity = distinguish ? "" : "0.45";
  if (hint) hint.style.display = distinguish ? "none" : "block";
  if (fields) fields.style.display = diarization && distinguish ? "grid" : "none";

  const maxEl = $("#cfg-max-speakers");
  const prefixEl = $("#cfg-label-prefix");
  if (maxEl) maxEl.value = ui.cfg.maxSpeakers ?? 6;
  if (prefixEl) prefixEl.value = ui.cfg.labelPrefix || "Locuteur";

  // Backend d'empreinte vocale (CO-19) : visible avec la diarisation seulement.
  const block = $("#conf-backend-block");
  if (block) {
    const show = diarization && distinguish;
    block.style.display = show ? "block" : "none";
    const backend = ui.cfg.diarBackend === "onnx" ? "onnx" : "mfcc";
    $$("#diar-backend-switch .seg").forEach(b =>
      b.classList.toggle("active", b.dataset.diarbk === backend));
    if (show) refreshDiarModel(); else stopDiarModelPolling();
  }
}

function wireConferenceConfig() {
  const distSw = $("#conf-distinguish-switch");
  const diarSw = $("#conf-diarization-switch");
  const maxEl = $("#cfg-max-speakers");
  const prefixEl = $("#cfg-label-prefix");
  if (!distSw || !diarSw) return;

  distSw.addEventListener("click", () => {
    ui.cfg.distinguishSpeakers = !distSw.classList.contains("on");
    if (!ui.cfg.distinguishSpeakers) ui.cfg.diarization = false;
    applyConferenceConfigState();
  });
  diarSw.addEventListener("click", () => {
    if (diarSw.disabled) return;
    ui.cfg.diarization = !diarSw.classList.contains("on");
    if (ui.cfg.diarization) ui.cfg.distinguishSpeakers = true;
    applyConferenceConfigState();
  });
  if (maxEl) maxEl.addEventListener("change", () => {
    ui.cfg.maxSpeakers = Math.min(20, Math.max(2, parseInt(maxEl.value, 10) || 6));
    maxEl.value = ui.cfg.maxSpeakers;
  });
  if (prefixEl) prefixEl.addEventListener("input", () => {
    ui.cfg.labelPrefix = prefixEl.value;
  });
  $$("#diar-backend-switch .seg").forEach(b => b.addEventListener("click", () => {
    ui.cfg.diarBackend = b.dataset.diarbk;
    applyConferenceConfigState();     // re-rend la sélection + l'état du modèle
  }));
  const dlBtn = $("#diar-model-btn");
  if (dlBtn) dlBtn.addEventListener("click", downloadDiarModel);
}

// ── Modèle de diarisation ONNX (CO-19) ───────────────────────────────────────
// Téléchargement OPT-IN (~26 Mo), doctrine du modèle Whisper : jamais silencieux,
// progression par polling, puis 100 % hors-ligne. La zone d'état n'apparaît que pour
// le backend « Modèle local » — l'option intégrée n'a rien à télécharger.
let diarPollTimer = null;

function stopDiarModelPolling() {
  if (diarPollTimer) { clearTimeout(diarPollTimer); diarPollTimer = null; }
}

async function refreshDiarModel() {
  const box = $("#diar-model-status");
  const txt = $("#diar-model-text");
  const btn = $("#diar-model-btn");
  if (!box || !txt || !btn) return;
  stopDiarModelPolling();
  if (ui.cfg.diarBackend !== "onnx") {      // option intégrée : rien à afficher
    box.style.display = "none";
    return;
  }
  box.style.display = "";
  const s = (await call("diar_model_status")) || {};
  const dl = s.download || {};
  btn.style.display = "none";
  btn.disabled = false;

  if (dl.state === "running") {
    txt.style.color = "var(--violet-2)";
    txt.textContent = (dl.message || "Téléchargement du modèle de diarisation…")
      + (dl.mb ? ` (${dl.mb} Mo)` : "");
    diarPollTimer = setTimeout(refreshDiarModel, 1200);
    return;
  }
  if (dl.state === "error") {
    txt.style.color = "var(--red-2)";
    txt.textContent = dl.message || "Le téléchargement a échoué.";
    btn.textContent = "Réessayer le téléchargement";
    btn.style.display = "";
    return;
  }
  if (s.installed) {
    txt.style.color = "var(--green-2)";
    txt.textContent = "✓ Modèle de diarisation installé — tout reste hors-ligne. "
      + "Il sera utilisé dès la prochaine réunion.";
    return;
  }
  txt.style.color = "var(--muted)";
  // Consentement INFORMÉ : nommer le modèle, le serveur contacté et la licence.
  // Un opt-in « jamais silencieux » doit dire ce qui part et vers où (cf. NOTICE.md).
  txt.textContent = "Modèle absent : les réunions utilisent l'empreinte intégrée "
    + "(moins précise) jusqu'au téléchargement. Modèle WeSpeaker ResNet34-LM "
    + "(" + (s.sizeLabel || "~26 Mo") + ", licence CC-BY-4.0) téléchargé depuis "
    + "huggingface.co — un seul téléchargement, déclenché par ce bouton ; ensuite "
    + "plus aucun accès réseau. Attributions : fichier NOTICE.md.";
  btn.textContent = "Télécharger le modèle (" + (s.sizeLabel || "~26 Mo") + ")";
  btn.style.display = "";
}

async function downloadDiarModel() {
  const btn = $("#diar-model-btn");
  const txt = $("#diar-model-text");
  btn.disabled = true;
  const r = (await call("download_diar_model")) || {};
  if (r.ok === false) {
    txt.style.color = "var(--red-2)";
    txt.textContent = r.error || "Téléchargement impossible.";
    btn.disabled = false;
    return;
  }
  refreshDiarModel();     // bascule en « running » + démarre le polling
}

function setSwitch(el, on) {
  el.classList.toggle("on", !!on);
  // Accessibilité : l'état visuel (classe .on) doit aussi être annoncé aux
  // lecteurs d'écran (role="switch" + aria-checked posés dans index.html).
  el.setAttribute("aria-checked", on ? "true" : "false");
}

// ───────────────────────────── Support GPU (CUDA) ──────────────────────────
let gpuPollTimer = null;

// Met à jour la zone d'état GPU selon le périphérique choisi et l'état détecté/installé.
// Modèle polling (cohérent avec le reste) : reprogrammé toutes les 1,5 s pendant une
// installation, sinon ponctuel (au chargement et au changement de périphérique).
async function refreshGpuStatus() {
  const box = $("#gpu-status");
  const txt = $("#gpu-status-text");
  const btn = $("#gpu-install-btn");
  if (!box) return;
  if (gpuPollTimer) { clearTimeout(gpuPollTimer); gpuPollTimer = null; }

  // Affichée uniquement quand CUDA est sélectionné (le CPU n'a rien à installer).
  if (($("#cfg-device").value || "").toUpperCase() !== "CUDA") {
    box.style.display = "none";
    return;
  }
  box.style.display = "";

  if (ui.cfg.model === "cohere") {  // Vulkan : le pilote graphique suffit
    btn.style.display = "none";
    txt.style.color = "var(--muted)";
    txt.textContent = "Cohere 2 utilise le GPU via le pilote graphique : aucun composant à "
      + "installer. Sans GPU compatible, la version CPU prend le relais.";
    return;
  }

  const s = (await call("gpu_status")) || {};
  btn.style.display = "none";
  btn.disabled = false;

  if (s.install === "running") {
    txt.style.color = "var(--violet-2)";
    txt.textContent = s.message || "Installation des composants GPU en cours…";
    gpuPollTimer = setTimeout(refreshGpuStatus, 1500);  // suit la progression
    return;
  }
  if (s.install === "error") {
    txt.style.color = "var(--red-2)";
    txt.textContent = s.message || "L'installation a échoué.";
    btn.textContent = "Réessayer l'installation";
    btn.style.display = "";
    return;
  }
  if (s.components) {
    txt.style.color = "var(--green-2)";
    txt.textContent = s.gpu
      ? "✓ Support GPU prêt — la dictée utilisera le GPU (CUDA)."
      : "✓ Composants GPU installés (aucun GPU détecté pour l'instant).";
    return;
  }
  if (!s.gpu) {
    txt.style.color = "var(--muted)";
    txt.textContent = "Aucun GPU NVIDIA détecté — la dictée restera sur le CPU.";
    return;
  }
  // GPU présent, composants absents.
  if (s.canInstall) {
    txt.style.color = "var(--muted)";
    txt.textContent = "Le mode GPU nécessite des composants NVIDIA (cuBLAS/cuDNN), "
      + "téléchargés une seule fois depuis PyPI (~1,3 Go). En attendant, la dictée reste sur le CPU.";
    btn.textContent = "Installer le support GPU (~1,3 Go)";
    btn.style.display = "";
  } else {
    txt.style.color = "var(--muted)";
    txt.textContent = "Composants GPU requis mais installation automatique indisponible "
      + "dans cette version. La dictée reste sur le CPU.";
  }
}

async function installGpu() {
  const btn = $("#gpu-install-btn");
  btn.disabled = true;
  const r = (await call("install_gpu")) || {};
  if (r.ok === false) {
    const txt = $("#gpu-status-text");
    txt.style.color = "var(--red-2)";
    txt.textContent = r.error || "Installation impossible.";
    btn.disabled = false;
    return;
  }
  refreshGpuStatus();  // bascule en mode « running » + démarre le polling
}

// ───────────────────────────── Bench local (préréglages) ────────────────────
// « Tester sur ce poste » : mesure la durée de transcription d'un audio témoin
// généré localement (zéro réseau), sur la configuration ENREGISTRÉE. Suivi par
// polling bench_status (même modèle que gpu_status) ; mode exclusif côté Python
// (machine à états) : une dictée en cours fait refuser le lancement, jamais l'inverse.
let benchPollTimer = null;

function fmtSeconds(v) {
  return Number(v).toFixed(2).replace(".", ",") + " s";
}

async function refreshBenchStatus() {
  const el = $("#bench-status");
  const btn = $("#bench-btn");
  if (!el || !btn) return;
  if (benchPollTimer) { clearTimeout(benchPollTimer); benchPollTimer = null; }
  const s = (await call("bench_status")) || {};
  if (s.state === "running") {
    btn.disabled = true;
    el.style.color = "var(--violet-2)";
    el.textContent = s.message || "Mesure en cours…";
    benchPollTimer = setTimeout(refreshBenchStatus, 1000);
    return;
  }
  btn.disabled = false;
  if (s.state === "done") {
    el.style.color = "var(--green-2)";
    el.textContent = "Audio témoin transcrit en " + fmtSeconds(s.seconds)
      + (s.load != null ? " (chargement du modèle : " + fmtSeconds(s.load) + ")" : "")
      + ".";
  } else if (s.state === "error") {
    el.style.color = "var(--red-2)";
    el.textContent = s.message || "Mesure impossible.";
  }
  // state « idle » : on laisse le texte d'aide initial (rien à afficher).
}

async function runBench() {
  const el = $("#bench-status");
  const btn = $("#bench-btn");
  btn.disabled = true;
  const res = (await call("run_bench")) || {};
  if (res.ok === false) {
    btn.disabled = false;
    el.style.color = "var(--red-2)";
    el.textContent = res.error || "Mesure impossible.";
    return;
  }
  refreshBenchStatus();  // bascule en « running » + démarre le polling
}

// Les champs endpoint/modèle servent au raffinage ET au résumé de session :
// actifs dès que l'un des deux usages est activé.
function applyIaState(on) {
  const f = $("#ia-fields");
  f.style.opacity = on ? "1" : "0.4";
  f.style.pointerEvents = on ? "auto" : "none";
}

function bindConfig() {
  // Le compute attendu de « Précis » dépend du périphérique : resynchroniser.
  $("#cfg-device").addEventListener("change", e => { ui.cfg.device = e.target.value; refreshGpuStatus(); syncPresets(); });
  $("#gpu-install-btn").addEventListener("click", installGpu);
  $$("#preset-opts .seg").forEach(b => b.addEventListener("click", () => applyPreset(b.dataset.preset)));
  $("#bench-btn").addEventListener("click", runBench);
  $("#cfg-langue").addEventListener("change", e => { ui.cfg.langue = e.target.value; });
  $("#cfg-mic").addEventListener("change", e => { ui.cfg.mic = e.target.value === "" ? null : Number(e.target.value); });

  $("#cfg-vad").addEventListener("input", e => { ui.cfg.vad = +e.target.value; $("#vad-label").textContent = (e.target.value / 1000).toFixed(3); });
  $("#cfg-silence").addEventListener("input", e => { ui.cfg.silence = +e.target.value; $("#silence-label").textContent = e.target.value + " ms"; });
  $("#cfg-delai").addEventListener("input", e => { ui.cfg.delai = +e.target.value; $("#delai-label").textContent = e.target.value + " ms"; });

  $$("#inj-switch .seg").forEach(b => b.addEventListener("click", () => {
    ui.cfg.injection = b.dataset.inj;
    $$("#inj-switch .seg").forEach(x => x.classList.toggle("active", x === b));
  }));

  $("#ia-switch").addEventListener("click", () => {
    ui.cfg.ia = !ui.cfg.ia; setSwitch($("#ia-switch"), ui.cfg.ia);
    applyIaState(ui.cfg.ia || ui.cfg.resume);
  });
  $("#resume-switch").addEventListener("click", () => {
    ui.cfg.resume = !ui.cfg.resume; setSwitch($("#resume-switch"), ui.cfg.resume);
    applyIaState(ui.cfg.ia || ui.cfg.resume);
  });
  $("#cfg-ia-endpoint").addEventListener("input", e => { ui.cfg.iaEndpoint = e.target.value; });
  $("#cfg-ia-model").addEventListener("input", e => { ui.cfg.iaModel = e.target.value; });

  $("#local-switch").addEventListener("click", () => {
    ui.cfg.localOnly = !ui.cfg.localOnly; setSwitch($("#local-switch"), ui.cfg.localOnly);
    $("#local-badge").style.display = ui.cfg.localOnly ? "" : "none";
  });

  // Capture du raccourci
  $("#combo-capture").addEventListener("click", toggleCapture);

  wireConferenceConfig();

  // Sauvegarde
  $("#save-config").addEventListener("click", saveConfig);

  // Accordéons
  $$(".accordion .acc-head").forEach(h => h.addEventListener("click", () => h.parentElement.classList.toggle("open")));
}

function toggleCapture() {
  ui.capturing = !ui.capturing;
  const btn = $("#combo-capture").querySelector("span");
  const disp = $("#combo-display");
  if (ui.capturing) {
    btn.textContent = "Annuler";
    disp.innerHTML = `<span style="font-size:12.5px; color:var(--violet); font-weight:500; animation:wsp-blink 1.2s ease-in-out infinite;">Appuyez sur une combinaison…</span>`;
    window.addEventListener("keydown", onCaptureKey, true);
  } else {
    btn.textContent = "Modifier";
    renderKeys(disp, ui.cfg.combo);
    window.removeEventListener("keydown", onCaptureKey, true);
  }
}

function onCaptureKey(e) {
  e.preventDefault(); e.stopPropagation();
  // Échap = ANNULER la capture (le raccourci précédent est conservé) — sinon
  // l'utilisateur qui veut annuler se retrouverait avec <esc> seul comme
  // déclencheur de dictée (déclenché à chaque Échap système).
  if (e.key === "Escape") {
    endCapture(ui.cfg.combo);
    return;
  }
  const combo = eventToCombo(e);
  if (!combo) return; // attend une touche non-modificatrice valide
  // Touche « nue » (lettre, espace, entrée…) : exiger un modificateur, sinon
  // chaque frappe normale de cette touche déclencherait la dictée. Les touches
  // de fonction (F1-F24) restent acceptées seules.
  const isFnKey = /^<f\d{1,2}>$/.test(combo.split("+").pop());
  const hasMod = e.ctrlKey || e.altKey || e.shiftKey || e.metaKey;
  if (!hasMod && !isFnKey) return;
  ui.cfg.combo = combo;
  endCapture(combo);
}

function endCapture(combo) {
  ui.capturing = false;
  $("#combo-capture").querySelector("span").textContent = "Modifier";
  renderKeys($("#combo-display"), combo);
  window.removeEventListener("keydown", onCaptureKey, true);
}

async function saveConfig() {
  const payload = {
    model: ui.cfg.model, device: ui.cfg.device, langue: ui.cfg.langue,
    compute: ui.cfg.compute,
    mic: ui.cfg.mic, vad: ui.cfg.vad, silence: ui.cfg.silence, combo: ui.cfg.combo,
    injection: ui.cfg.injection, delai: ui.cfg.delai,
    ia: ui.cfg.ia, iaEndpoint: ui.cfg.iaEndpoint, iaModel: ui.cfg.iaModel,
    resume: ui.cfg.resume,
    localOnly: ui.cfg.localOnly,
    distinguishSpeakers: ui.cfg.distinguishSpeakers,
    diarization: ui.cfg.diarization,
    maxSpeakers: ui.cfg.maxSpeakers,
    labelPrefix: ui.cfg.labelPrefix,
    diarBackend: ui.cfg.diarBackend,
  };
  await call("save_config", payload);
  const note = $("#saved-note");
  note.style.display = "flex";
  clearTimeout(saveConfig._t);
  saveConfig._t = setTimeout(() => { note.style.display = "none"; }, 1800);
  loadDashboard(); // rafraîchit l'étiquette modèle/raccourci de la sidebar et du dashboard
}

// ───────────────────────────── Dictionnaire (UC-19) ────────────────────────
// Éditeur structuré : deux listes (termes favorisés / corrections) éditables en
// mémoire, enregistrées d'un bloc via save_dictionary (écriture préservant
// commentaires/ordre + rechargement à chaud côté Python). Repli « Ouvrir le fichier ».
async function loadDictionary() {
  const d = (await call("get_dictionary")) || {};
  ui.dict = {
    enabled: d.enabled !== false,
    hotwords: (d.hotwords || []).map(String),
    corrections: (d.corrections || []).map(c => ({ wrong: String(c.wrong || ""), right: String(c.right || "") })),
  };
  const warn = $("#dict-warn");
  if (warn) warn.style.display = ui.dict.enabled ? "none" : "block";
  renderDictionary();
}

function renderDictionary() {
  const dc = ui.dict || { hotwords: [], corrections: [] };

  // Termes favorisés : une ligne = un champ texte + bouton suppression.
  const hot = $("#dict-hotwords");
  hot.innerHTML = dc.hotwords.map((_, i) =>
    `<div class="dict-row" data-kind="hot" data-i="${i}">
       <input type="text" class="dict-term" data-i="${i}" placeholder="terme (ex. faster-whisper)" maxlength="120">
       <button class="dict-del" data-kind="hot" data-i="${i}" type="button" title="Supprimer">
         <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.5 3.5h8M5 3.5V2.3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1.2M3.5 3.5l.5 7a1 1 0 0 0 1 .9h3a1 1 0 0 0 1-.9l.5-7"/></svg>
       </button>
     </div>`
  ).join("");
  dc.hotwords.forEach((t, i) => { const el = hot.querySelector(`.dict-term[data-i="${i}"]`); if (el) el.value = t; });
  $("#dict-hot-empty").style.display = dc.hotwords.length ? "none" : "block";

  // Corrections : deux champs (mauvais → correct) + bouton suppression.
  const corr = $("#dict-corrections");
  corr.innerHTML = dc.corrections.map((_, i) =>
    `<div class="dict-row corr" data-kind="corr" data-i="${i}">
       <input type="text" class="dict-wrong" data-i="${i}" placeholder="mauvais" maxlength="120">
       <span class="dict-arrow">→</span>
       <input type="text" class="dict-right" data-i="${i}" placeholder="correct" maxlength="120">
       <button class="dict-del" data-kind="corr" data-i="${i}" type="button" title="Supprimer">
         <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.5 3.5h8M5 3.5V2.3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1.2M3.5 3.5l.5 7a1 1 0 0 0 1 .9h3a1 1 0 0 0 1-.9l.5-7"/></svg>
       </button>
     </div>`
  ).join("");
  dc.corrections.forEach((c, i) => {
    const w = corr.querySelector(`.dict-wrong[data-i="${i}"]`); if (w) w.value = c.wrong;
    const r = corr.querySelector(`.dict-right[data-i="${i}"]`); if (r) r.value = c.right;
  });
  $("#dict-corr-empty").style.display = dc.corrections.length ? "none" : "block";
}

function bindDictionary() {
  // Édition en mémoire : les champs mettent à jour ui.dict par index (pas de re-render,
  // pour ne pas perdre le focus pendant la frappe).
  $("#dict-hotwords").addEventListener("input", e => {
    const el = e.target.closest(".dict-term"); if (!el) return;
    ui.dict.hotwords[+el.dataset.i] = el.value;
  });
  $("#dict-corrections").addEventListener("input", e => {
    const row = e.target.closest(".dict-row"); if (!row) return;
    const i = +row.dataset.i;
    if (e.target.classList.contains("dict-wrong")) ui.dict.corrections[i].wrong = e.target.value;
    else if (e.target.classList.contains("dict-right")) ui.dict.corrections[i].right = e.target.value;
  });
  // Suppression (délégation : re-render après retrait).
  const onDelete = e => {
    const btn = e.target.closest(".dict-del"); if (!btn) return;
    const i = +btn.dataset.i;
    if (btn.dataset.kind === "hot") ui.dict.hotwords.splice(i, 1);
    else ui.dict.corrections.splice(i, 1);
    renderDictionary();
  };
  $("#dict-hotwords").addEventListener("click", onDelete);
  $("#dict-corrections").addEventListener("click", onDelete);

  // Ajout d'une ligne vide (puis focus sur le nouveau champ).
  $("#dict-add-hot").addEventListener("click", () => {
    ui.dict.hotwords.push(""); renderDictionary();
    const el = $(`#dict-hotwords .dict-term[data-i="${ui.dict.hotwords.length - 1}"]`); if (el) el.focus();
  });
  $("#dict-add-corr").addEventListener("click", () => {
    ui.dict.corrections.push({ wrong: "", right: "" }); renderDictionary();
    const el = $(`#dict-corrections .dict-wrong[data-i="${ui.dict.corrections.length - 1}"]`); if (el) el.focus();
  });

  $("#dict-save").addEventListener("click", saveDictionary);
  $("#dict-open-file").addEventListener("click", () => call("open_dictionary"));
}

async function saveDictionary() {
  const dc = ui.dict || { hotwords: [], corrections: [] };
  // Payload nettoyé : entrées vides écartées (la normalisation fine est refaite côté Python).
  const payload = {
    hotwords: dc.hotwords.map(s => s.trim()).filter(Boolean),
    corrections: dc.corrections
      .map(c => ({ wrong: (c.wrong || "").trim(), right: (c.right || "").trim() }))
      .filter(c => c.wrong && c.right),
  };
  const r = (await call("save_dictionary", payload)) || {};
  if (r.ok === false) { showToast(r.error || "Enregistrement impossible.", "error"); return; }
  const note = $("#dict-saved-note");
  note.style.display = "flex";
  clearTimeout(saveDictionary._t);
  saveDictionary._t = setTimeout(() => { note.style.display = "none"; }, 1800);
}

// ───────────────────────────── Historique ──────────────────────────────────
const PAGE_SIZE = 8;
const CAT = {
  dictee:    { bg: "rgba(168,85,247,0.13)", bd: "rgba(168,85,247,0.28)", stroke: "#c084fc",
               svg: '<rect x="5.5" y="2" width="5" height="8" rx="2.5"/><path d="M3.5 8a4.5 4.5 0 0 0 9 0"/><line x1="8" y1="12.5" x2="8" y2="14.5"/>' },
  live:      { bg: "rgba(34,197,94,0.12)", bd: "rgba(34,197,94,0.26)", stroke: "#4ade80",
               svg: '<line x1="4" y1="6" x2="4" y2="10"/><line x1="8" y1="3" x2="8" y2="13"/><line x1="12" y1="6" x2="12" y2="10"/>' },
  conference:{ bg: "rgba(245,158,11,0.12)", bd: "rgba(245,158,11,0.26)", stroke: "#fbbf24",
               svg: '<circle cx="6" cy="6.5" r="2.5"/><circle cx="10.5" cy="6.5" r="2.5"/><path d="M2.5 13a3.5 3.5 0 0 1 7 0"/><path d="M8 10.5a3.5 3.5 0 0 1 5.5 2.5"/>' },
};

function categoryOf(source) {
  const s = (source || "").toLowerCase();
  if (s.includes("réunion") || s.includes("reunion") || s.includes("conf")) return "conference";
  if (s.includes("live")) return "live";  // « live » et « résumé live » (UC-17)
  return "dictee";
}
function srcLabel(source) {
  const c = categoryOf(source);
  return c === "live" ? "Live" : c === "conference" ? "Conférence" : "Dictée";
}
function fmtSec(s) { const m = Math.floor(s / 60); return m + ":" + String(s % 60).padStart(2, "0"); }

async function loadHistory(keepView = false) {
  const data = await call("get_history");
  ui.hist.all = data.items || [];
  if (!keepView) ui.hist.page = 1;   // keepView : rechargement en place (renommage FR-31)
  renderHistory();
}

function filteredHistory() {
  let list = ui.hist.all;
  const q = ui.hist.query.trim().toLowerCase();
  if (q) {
    // Résultats serveur (FTS5 : mots/préfixes, accents ignorés) quand disponibles ;
    // sinon repli sous-chaîne local (aperçu autonome, pont en erreur).
    if (ui.hist.searchIds) list = list.filter(x => ui.hist.searchIds.has(String(x.id)));
    else list = list.filter(x => (x.text || "").toLowerCase().includes(q));
  }
  if (ui.hist.mode !== "all") list = list.filter(x => categoryOf(x.source) === ui.hist.mode);
  if (ui.hist.words > 0) list = list.filter(x => (x.words || 0) >= ui.hist.words);
  return list;
}

// Recherche plein texte côté Python (débouncée) : le rendu immédiat utilise le
// filtre local, affiné dès la réponse du pont. Une réponse périmée (la requête a
// changé pendant l'await) est ignorée.
async function runHistorySearch() {
  const q = ui.hist.query.trim();
  if (!q) { ui.hist.searchIds = null; renderHistory(); return; }
  let res;
  try {
    res = (await call("search_history", q)) || {};
  } catch (_err) {
    res = { ids: null };
  }
  if (ui.hist.query.trim() !== q) return;
  ui.hist.searchIds = Array.isArray(res.ids) ? new Set(res.ids.map(String)) : null;
  renderHistory();
}

function renderHistory() {
  const list = filteredHistory();
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(ui.hist.page, pages);
  ui.hist.page = page;
  $("#hist-total").textContent = ui.hist.all.length;
  $("#hist-page").textContent = page;
  $("#hist-pages").textContent = pages;
  $("#hist-prev").style.opacity = page <= 1 ? "0.35" : "1";
  $("#hist-next").style.opacity = page >= pages ? "0.35" : "1";

  const slice = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const root = $("#hist-list");
  if (total === 0) {
    root.innerHTML = `<div class="hist-empty">Aucune transcription ne correspond à ces filtres.</div>`;
    return;
  }
  root.innerHTML = slice.map(it => {
    const cat = categoryOf(it.source);
    const c = CAT[cat];
    const open = ui.hist.expanded === it.id;
    const copied = ui.copiedId === it.id;
    const excerpt = it.text.length > 92 ? it.text.slice(0, 92) + "…" : it.text;
    const metaParts = [it.time];
    if (it.sec != null) metaParts.push(fmtSec(it.sec));
    metaParts.push((it.words || 0) + " mots", srcLabel(it.source));
    const meta = metaParts.join(" · ");
    const chev = open
      ? `<svg class="hist-chev" width="12" height="12" viewBox="0 0 13 13" fill="none" stroke="#94a3b8" stroke-width="1.6"><path d="M3 8l3.5-3.5L10 8"/></svg>`
      : `<svg class="hist-chev" width="12" height="12" viewBox="0 0 13 13" fill="none" stroke="#64748b" stroke-width="1.6"><path d="M3 5l3.5 3.5L10 5"/></svg>`;
    const copyBtn = copied
      ? `<svg width="12" height="12" viewBox="0 0 13 13" fill="none" stroke="#4ade80" stroke-width="1.6"><path d="M2.5 7l3 3 5-6.5"/></svg><span class="copied">Copié</span>`
      : `<svg width="12" height="12" viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><path d="M2 8.5V2.5A1 1 0 0 1 3 1.5h6"/></svg>Copier`;
    // Réunion diarisée archivée : locuteurs renommables après la session (FR-31).
    // Réutilise le pattern du panneau live (speaker-row/tag/input) ; le texte de
    // l'entrée et le fichier exporté sont re-rendus côté Python à l'enregistrement.
    const spk = (it.speakers && it.speakers.length) ? `
          <div class="speakers hist-speakers">
            <div class="speakers-head">
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="5.5" cy="5" r="2.2"/><path d="M2 12.6c0-2.1 1.7-3.1 3.5-3.1s3.5 1 3.5 3.1"/><circle cx="11.2" cy="5.6" r="1.7"/><path d="M10.2 9.7c1.9 0 3 1 3 2.9"/></svg>
              <span>Locuteurs (renommage rétroactif)</span>
            </div>
            <div class="speakers-list">${it.speakers.map(s =>
              `<div class="speaker-row"><span class="speaker-tag">${escapeHtml(s.auto)}</span>` +
              `<input class="speaker-input" type="text" maxlength="60" data-key="${escapeHtml(s.key)}" ` +
              `value="${escapeHtml(s.name || "")}" placeholder="Renommer (ex. Marie Dupont)…"></div>`
            ).join("")}</div>
          </div>` : "";
    return `
      <div class="hist-item ${open ? "open" : ""}" data-id="${it.id}">
        <button class="row" data-act="toggle">
          <span class="hist-ico" style="background:${c.bg}; border:1px solid ${c.bd};">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="${c.stroke}" stroke-width="1.45">${c.svg}</svg>
          </span>
          <span class="hist-mid"><span class="hist-excerpt">${escapeHtml(excerpt)}</span><span class="hist-meta">${escapeHtml(meta)}</span></span>
          ${chev}
        </button>
        <div class="hist-detail">
          <p>${escapeHtml(it.text)}</p>${spk}
          <div style="display:flex; gap:8px;">
            <button class="btn-ghost" data-act="copy">${copyBtn}</button>
            <button class="btn-danger" data-act="delete"><svg width="12" height="12" viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.5 3.5h8M5 3.5V2.3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1.2M3.5 3.5l.5 7a1 1 0 0 0 1 .9h3a1 1 0 0 0 1-.9l.5-7"/></svg>Supprimer</button>
          </div>
        </div>
      </div>`;
  }).join("");

  $$("#hist-list .hist-item").forEach(item => {
    const id = item.dataset.id;
    const entry = ui.hist.all.find(h => h.id === id);
    item.querySelector('[data-act="toggle"]').addEventListener("click", () => {
      ui.hist.expanded = ui.hist.expanded === id ? null : id;
      renderHistory();
    });
    const copyB = item.querySelector('[data-act="copy"]');
    if (copyB) copyB.addEventListener("click", () => {
      call("copy_text", entry.text);
      ui.copiedId = id; renderHistory();
      clearTimeout(renderHistory._ct);
      renderHistory._ct = setTimeout(() => { ui.copiedId = null; renderHistory(); }, 1400);
    });
    const delB = item.querySelector('[data-act="delete"]');
    if (delB) delB.addEventListener("click", async () => {
      await call("delete_history", id);
      if (ui.hist.expanded === id) ui.hist.expanded = null;
      loadHistory();
    });
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function bindHistory() {
  // Tout changement de filtre réinitialise la page ET l'élément déplié (sinon un id
  // déplié pourrait ne plus figurer dans les résultats filtrés).
  $("#hist-search").addEventListener("input", e => {
    ui.hist.query = e.target.value; ui.hist.page = 1; ui.hist.expanded = null;
    renderHistory();  // réactivité immédiate (filtre local), affinée par le serveur
    clearTimeout(bindHistory._st);
    bindHistory._st = setTimeout(runHistorySearch, 180);
  });
  $$("#hist-mode .seg").forEach(b => b.addEventListener("click", () => {
    ui.hist.mode = b.dataset.hmode; ui.hist.page = 1; ui.hist.expanded = null;
    $$("#hist-mode .seg").forEach(x => x.classList.toggle("active", x === b));
    renderHistory();
  }));
  $("#hist-dur").addEventListener("change", e => { ui.hist.words = +e.target.value; ui.hist.page = 1; ui.hist.expanded = null; renderHistory(); });
  $("#hist-prev").addEventListener("click", () => { ui.hist.page = Math.max(1, ui.hist.page - 1); ui.hist.expanded = null; renderHistory(); });
  $("#hist-next").addEventListener("click", () => { ui.hist.page += 1; ui.hist.expanded = null; renderHistory(); });
  // Renommage post-session des locuteurs (FR-31) : délégué au conteneur (la liste est
  // re-rendue à chaque changement). Même modèle que le panneau live : change =
  // validation (blur, ou Entrée qui force le blur) — pas d'appel si valeur inchangée.
  $("#hist-list").addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.classList.contains("speaker-input")) {
      e.preventDefault(); e.target.blur();
    }
  });
  $("#hist-list").addEventListener("change", e => {
    if (!e.target.classList.contains("speaker-input")) return;
    const item = e.target.closest(".hist-item");
    if (item) saveHistSpeaker(item.dataset.id, e.target.dataset.key, e.target.value);
  });
}

async function saveHistSpeaker(entryId, key, name) {
  if (!entryId || !key) return;
  const res = await call("rename_history_speaker", entryId, key, (name || "").trim());
  // Recharge en place (page et entrée dépliée conservées) : le texte re-rendu et les
  // libellés viennent du backend — pas de mise à jour optimiste côté JS.
  if (res && res.ok) loadHistory(true);
}

// ───────────────────────────── Barre de titre / fenêtre ─────────────────────
function bindTitlebar() {
  $$(".win-btn").forEach(b => b.addEventListener("click", () => {
    const a = b.dataset.win;
    if (a === "minimize") call("win_minimize");
    else if (a === "maximize") call("win_maximize");
    else if (a === "close") call("win_close");
  }));

  // Déplacement de la fenêtre par drag sur la barre de titre.
  // On NE lit JAMAIS la position de la fenêtre depuis Python (la lecture de .x/.y
  // se fait hors du thread UI WinForms → plantage). On calcule le coin haut-gauche
  // visé par : position écran du curseur − décalage du curseur DANS la fenêtre.
  // Ce décalage (grab) est capté une fois au mousedown via clientX/clientY (px CSS =
  // px logiques attendus par window.move). win_move s'appuie sur SetWindowPos
  // (thread-safe). Mathématiquement identique à « origine + delta », sans lecture.
  const titlebar = $(".titlebar");
  let dragging = false;
  let grab = { x: 0, y: 0 };
  let movePending = false;
  let pendingPos = null;

  titlebar.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest(".win-controls")) return;
    e.preventDefault();
    grab = { x: e.clientX, y: e.clientY };
    dragging = true;
    document.body.style.cursor = "grabbing";
  });

  document.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const nx = Math.round(e.screenX - grab.x);
    const ny = Math.round(e.screenY - grab.y);
    if (movePending) { pendingPos = { x: nx, y: ny }; return; }
    movePending = true;
    pendingPos = null;
    call("win_move", nx, ny).finally(() => {
      movePending = false;
      if (pendingPos) {
        const p = pendingPos; pendingPos = null;
        call("win_move", p.x, p.y);
      }
    });
  });

  document.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.cursor = "";
  });
}

// ───────────────────────────── Initialisation ──────────────────────────────
function bindNav() {
  $$(".nav-btn").forEach(b => b.addEventListener("click", () => setTab(b.dataset.tab)));
  $$("#mode-switch .seg").forEach(b => b.addEventListener("click", () => {
    ui.mode = b.dataset.mode;
    $$("#mode-switch .seg").forEach(x => x.classList.toggle("active", x === b));
    call("set_mode", ui.mode);
    renderStatus(ui.state); // met à jour le libellé du bouton
    renderModeDesc();         // met à jour l'explication du mode
    updateSourceVisibility(); // affiche le sélecteur de source en Live/Conférence
  }));
  $("#dash-source").addEventListener("change", e => {
    ui.source = e.target.value === "" ? null : Number(e.target.value);
    call("set_source", ui.source);
  });
  $("#copy-last").addEventListener("click", () => {
    // En flux direct, le texte est rendu ligne par ligne (spans) : textContent ne
    // conserverait pas les retours à la ligne — on copie depuis les lignes.
    const t = isLiveFeed(ui.state) ? ui.liveLines.join("\n") : $("#last-text").textContent;
    call("copy_text", t);
    const span = $("#copy-last span"); const old = span.textContent;
    span.textContent = "Copié"; span.classList.add("copied");
    setTimeout(() => { span.textContent = old; span.classList.remove("copied"); }, 1400);
  });
}

function init() {
  bindNav();
  bindConfig();
  bindDictionary();
  bindHistory();
  bindNotes();
  bindSpeakers();
  bindTitlebar();
  $("#toast").addEventListener("click", hideToast);
  renderStatus("idle");
  renderModeDesc();
  loadVersion();
  loadDashboard();
  loadSources();
  pollLoop();
}

// Boucle de polling CHAÎNÉE (pas de setInterval) : jamais deux poll() en vol —
// chaque appel du pont crée un thread Python côté pywebview et prend le verrou de
// la machine à états ; un verrou tenu quelques secondes (ouverture du micro) ne
// doit pas empiler des rafales d'appels résolus dans le désordre. En cas d'erreur
// du pont, repli progressif (jusqu'à 5 s) puis retour au rythme nominal.
const POLL_MS = 200;
let pollDelay = POLL_MS;
async function pollLoop() {
  try {
    await refreshState();
    pollDelay = POLL_MS;
  } catch (_err) {
    pollDelay = Math.min(pollDelay * 2, 5000);
  }
  setTimeout(pollLoop, pollDelay);
}

// window.pywebview est injecté après le chargement ; on initialise dès que le DOM
// est prêt (l'aperçu factice marche tout de suite) et on rafraîchit le dashboard
// quand le pont devient disponible.
if (document.readyState !== "loading") init();
else document.addEventListener("DOMContentLoaded", init);
window.addEventListener("pywebviewready", () => { loadVersion(); loadDashboard(); loadSources(); if (ui.tab === "configuration") loadConfig(); if (ui.tab === "dictionnaire") loadDictionary(); if (ui.tab === "historique") loadHistory(); });
