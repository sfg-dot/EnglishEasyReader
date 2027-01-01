// =========================================
// EasyRead Chrome Extension Main Script
// (CSP-safe: no inline handlers, no CDN)
// =========================================
const MODEL_NAME = "gemini-3-flash-preview";
const VOCAB_STORAGE_KEY = "easyread_vocab_v1";
const DICT_CACHE_KEY = "easyread_dict_cache_v1";
const API_KEY_STORAGE_KEY = "easyread_gemini_api_key_v1";

// ★ ここに Firebase コンソールでコピーした firebaseConfig を貼り付けてください
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBBNdtnYOjQTTeAzZjHX153XYMs_MQzcjo",
  authDomain: "englisheasyreader.firebaseapp.com",
  projectId: "englisheasyreader",
  storageBucket: "englisheasyreader.firebasestorage.app",
  messagingSenderId: "512738267336",
  appId: "1:512738267336:web:1df244e6b54fc13cae95fd"
};
const APP_ID = "english-easy-reader";

const SAMPLES = {
  melos: `メロスは激怒した。必ず、かの邪智暴虐の王を除かなければならぬと決意した。メロスには政治がわからぬ。メロスは、村の牧人である。笛を吹き、羊と遊んで暮して来た。けれども邪悪に対しては、人一倍に敏感であった。`,
  restaurant: `二人の若い紳士が、すっかりイギリスの兵隊のかたちをして、ぴかぴかする鉄砲をかついで、白熊のような犬を二疋つれて、だいぶ山奥の、木の葉のかさかさしたとこを、こんなことを云いながら、あるいておりました。「ぜんたい、ここらの山は怪しからんね。鳥も獣も一疋も居やがらん。」`,
  cat: `吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。吾輩はここで始めて人間というものを見た。`
};

const DIFFICULTY_PROMPTS = {
  jhs1: "中学1年生レベル（基本の約600〜800語、現在形・過去形・簡単な助動詞のみ、1文は短くシンプルに）",
  jhs23: "中学2〜3年生レベル（基本の約1200語、不定詞・動名詞・比較・簡単な接続詞まで。関係代名詞や難しい熟語は避ける）",
  eiken3: "英検3級以下レベル（自然でわかりやすい英語。難解な単語や複雑な構文は使わず、短い文に分割する）"
};

let currentSentences = [];
let showTranslations = true;
let selectedWordInfo = null;
let activeWordChip = null;
let vocabList = [];
let dictCache = {};
let englishVoices = [];
let isPlayingAll = false;
let playQueueIndex = 0;

// Firebase state
let fbAuth = null;
let fbDb = null;
let currentUser = null;
let unsubscribeVocab = null;

// =========================================
// Initialization & Event Binding
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  loadStorage();
  updateVocabBadge();
  initVoices();
  bindEvents();
  checkPendingSelectionFromContextMenu();

  if (window.firebaseModules) {
    initFirebase();
  } else {
    window.addEventListener("firebase-ready", initFirebase, { once: true });
  }

  // Default sample
  const sourceEl = document.getElementById("source-text");
  if (!sourceEl.value.trim()) {
    loadSample("melos", false);
  }
});

function bindEvents() {
  // Navigation
  document.getElementById("nav-learn").addEventListener("click", () => switchView("learn"));
  document.getElementById("nav-vocab").addEventListener("click", () => switchView("vocab"));

  // Input mode tabs
  document.getElementById("input-tab-text").addEventListener("click", () => switchInputMode("text"));
  document.getElementById("input-tab-url").addEventListener("click", () => switchInputMode("url"));
  document.getElementById("input-tab-file").addEventListener("click", () => switchInputMode("file"));

  // API key save
  document.getElementById("save-api-key-btn").addEventListener("click", () => {
    const val = document.getElementById("api-key-input").value.trim();
    localStorage.setItem(API_KEY_STORAGE_KEY, val);
    showToast(val ? "APIキーを保存しました" : "APIキーをクリアしました", "success");
    if (val) {
      document.getElementById("api-key-box").classList.add("hidden");
    }
  });

  // Settings (API key box) toggle
  const apiKeyBox = document.getElementById("api-key-box");
  document.getElementById("toggle-settings-btn").addEventListener("click", () => {
    apiKeyBox.classList.toggle("hidden");
  });
  document.getElementById("close-settings-btn").addEventListener("click", () => {
    apiKeyBox.classList.add("hidden");
  });

  // Samples & clear
  document.querySelectorAll("[data-sample]").forEach((btn) => {
    btn.addEventListener("click", () => loadSample(btn.dataset.sample));
  });
  document.getElementById("clear-input-btn").addEventListener("click", clearInput);

  // URL fetch & convert
  document.getElementById("fetch-url-btn").addEventListener("click", fetchFromUrl);
  document.getElementById("convert-btn").addEventListener("click", convertToSimpleEnglish);

  // File input & drag-drop
  initAozoraFileInput();

  // Audio controls
  document.getElementById("play-all-btn").addEventListener("click", togglePlayAll);
  document.getElementById("stop-audio-btn").addEventListener("click", stopAudio);
  document.getElementById("toggle-ja-btn").addEventListener("click", toggleAllTranslations);

  const rateSlider = document.getElementById("speech-rate");
  const rateLabel = document.getElementById("speech-rate-label");
  rateSlider.addEventListener("input", () => {
    rateLabel.textContent = `${parseFloat(rateSlider.value).toFixed(1)}x`;
  });

  // Popover controls
  document.getElementById("wc-speak-btn").addEventListener("click", speakCurrentWord);
  document.getElementById("wc-close-btn").addEventListener("click", closeWordPopover);
  document.getElementById("wc-save-btn").addEventListener("click", toggleSaveCurrentWord);

  // Clear vocab
  document.getElementById("clear-vocab-btn").addEventListener("click", clearAllVocab);

  // Firebase Auth buttons
  document.getElementById("auth-login-btn").addEventListener("click", loginWithGoogle);
  document.getElementById("auth-logout-btn").addEventListener("click", logoutFromGoogle);

  // Close popover outside click / Esc / resize
  document.addEventListener("click", (e) => {
    const popover = document.getElementById("word-popover");
    if (popover.classList.contains("hidden")) return;
    if (!popover.contains(e.target) && !e.target.closest(".word-chip")) {
      closeWordPopover();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeWordPopover();
  });
  window.addEventListener("resize", () => {
    if (activeWordChip && !document.getElementById("word-popover").classList.contains("hidden")) {
      positionWordPopover(activeWordChip);
    }
  });
}

// Receive text selected via Chrome right-click context menu
function checkPendingSelectionFromContextMenu() {
  if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) return;

  const applyPending = (res) => {
    if (res && res.pendingText) {
      document.getElementById("source-text").value = res.pendingText;
      switchView("learn");
      switchInputMode("text");
      showToast("選択したテキストを取り込みました！", "success");
      chrome.storage.local.remove(["pendingText", "pendingTimestamp"]);
    }
  };

  chrome.storage.local.get(["pendingText"], applyPending);

  // Also listen if side panel is already open when user right-clicks
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes.pendingText && changes.pendingText.newValue) {
      applyPending({ pendingText: changes.pendingText.newValue });
    }
  });
}

// =========================================
// Storage
// =========================================
function loadStorage() {
  try {
    const savedKey = localStorage.getItem(API_KEY_STORAGE_KEY);
    if (savedKey) {
      document.getElementById("api-key-input").value = savedKey;
      // 保存済みの場合は最初から折りたたんで画面を広く使う
      document.getElementById("api-key-box").classList.add("hidden");
    }
    const savedVocab = localStorage.getItem(VOCAB_STORAGE_KEY);
    if (savedVocab) vocabList = JSON.parse(savedVocab);
    const savedCache = localStorage.getItem(DICT_CACHE_KEY);
    if (savedCache) dictCache = JSON.parse(savedCache);
  } catch (e) {
    console.error("Storage load error:", e);
  }
}

function getApiKey() {
  const inputVal = document.getElementById("api-key-input").value.trim();
  if (inputVal) {
    localStorage.setItem(API_KEY_STORAGE_KEY, inputVal);
    return inputVal;
  }
  return (localStorage.getItem(API_KEY_STORAGE_KEY) || "").trim();
}

function saveVocabStorage() {
  localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(vocabList));
  updateVocabBadge();
}

function saveDictCache() {
  localStorage.setItem(DICT_CACHE_KEY, JSON.stringify(dictCache));
}

// =========================================
// Firebase Cloud Sync (Google Auth + Firestore)
// =========================================
function isFirebaseConfigured() {
  return FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY";
}

function initFirebase() {
  if (!window.firebaseModules || !isFirebaseConfigured()) {
    return;
  }
  try {
    const { initializeApp, getAuth, getFirestore, onAuthStateChanged } = window.firebaseModules;
    const app = initializeApp(FIREBASE_CONFIG);
    fbAuth = getAuth(app);
    fbDb = getFirestore(app);

    onAuthStateChanged(fbAuth, (user) => {
      currentUser = user || null;
      updateAuthUI();
      if (currentUser) {
        subscribeVocabFromCloud(currentUser.uid);
      } else {
        if (unsubscribeVocab) {
          unsubscribeVocab();
          unsubscribeVocab = null;
        }
      }
    });
  } catch (err) {
    console.error("Firebase init error:", err);
    showToast("クラウド同期の初期化に失敗しました", "error");
  }
}

function updateAuthUI() {
  const statusEl = document.getElementById("sync-status-text");
  const loginBtn = document.getElementById("auth-login-btn");
  const logoutBtn = document.getElementById("auth-logout-btn");
  if (!statusEl || !loginBtn || !logoutBtn) return;

  if (currentUser) {
    statusEl.textContent = `☁ 同期中: ${currentUser.email || "Googleアカウント"}`;
    loginBtn.classList.add("hidden");
    logoutBtn.classList.remove("hidden");
  } else {
    statusEl.textContent = "☁ 同期: 未ログイン（ローカル保存）";
    loginBtn.classList.remove("hidden");
    logoutBtn.classList.add("hidden");
  }
}

async function loginWithGoogle() {
  if (!isFirebaseConfigured()) {
    showToast("easy_read.js に FIREBASE_CONFIG を設定してください", "warning");
    return;
  }
  if (!fbAuth || !window.firebaseModules) return;
  try {
    const { GoogleAuthProvider, signInWithPopup } = window.firebaseModules;
    const provider = new GoogleAuthProvider();
    await signInWithPopup(fbAuth, provider);
    showToast("Googleでログインしました！単語帳を同期します", "success");
  } catch (err) {
    console.error("Login error:", err);
    showToast("ログインに失敗しました", "error");
  }
}

async function logoutFromGoogle() {
  if (!fbAuth || !window.firebaseModules) return;
  try {
    await window.firebaseModules.signOut(fbAuth);
    showToast("ログアウトしました", "info");
  } catch (err) {
    console.error("Logout error:", err);
  }
}

function subscribeVocabFromCloud(uid) {
  if (!fbDb || !window.firebaseModules) return;
  if (unsubscribeVocab) unsubscribeVocab();

  const { collection, onSnapshot } = window.firebaseModules;
  const colRef = collection(fbDb, "artifacts", APP_ID, "users", uid, "vocab");
  unsubscribeVocab = onSnapshot(
    colRef,
    (snapshot) => {
      const items = [];
      snapshot.forEach((docSnap) => {
        items.push(docSnap.data());
      });
      items.sort((a, b) => (b.savedAt || "").localeCompare(a.savedAt || ""));
      vocabList = items;
      saveVocabStorage();
      if (!document.getElementById("view-vocab").classList.contains("hidden")) {
        renderVocabList();
      }
      updateSaveButtonState();
    },
    (error) => {
      console.error("Firestore subscribe error:", error);
      showToast("クラウド同期の読み込みエラー", "error");
    }
  );
}

async function saveWordToCloud(item) {
  if (!currentUser || !fbDb || !window.firebaseModules) return;
  const { doc, setDoc } = window.firebaseModules;
  const docId = item.word.toLowerCase();
  const ref = doc(fbDb, "artifacts", APP_ID, "users", currentUser.uid, "vocab", docId);
  await setDoc(ref, item);
}

async function deleteWordFromCloud(word) {
  if (!currentUser || !fbDb || !window.firebaseModules) return;
  const { doc, deleteDoc } = window.firebaseModules;
  const docId = word.toLowerCase();
  const ref = doc(fbDb, "artifacts", APP_ID, "users", currentUser.uid, "vocab", docId);
  await deleteDoc(ref);
}

// =========================================
// UI Helpers
// =========================================
function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.25s ease";
    setTimeout(() => toast.remove(), 250);
  }, 2800);
}

function switchView(view) {
  const isLearn = view === "learn";
  document.getElementById("view-learn").classList.toggle("hidden", !isLearn);
  document.getElementById("view-vocab").classList.toggle("hidden", isLearn);
  document.getElementById("nav-learn").classList.toggle("active", isLearn);
  document.getElementById("nav-vocab").classList.toggle("active", !isLearn);
  if (!isLearn) renderVocabList();
  closeWordPopover();
}

function switchInputMode(mode) {
  ["text", "url", "file"].forEach((m) => {
    const active = m === mode;
    document.getElementById(`input-pane-${m}`).classList.toggle("hidden", !active);
    document.getElementById(`input-tab-${m}`).classList.toggle("active", active);
  });
}

function loadSample(key, notify = true) {
  const text = SAMPLES[key];
  if (!text) return;
  document.getElementById("source-text").value = text;
  switchInputMode("text");
  if (notify) showToast("サンプル文章を読み込みました", "success");
}

function clearInput() {
  document.getElementById("source-text").value = "";
  document.getElementById("source-url").value = "";
  document.getElementById("file-status-box").classList.add("hidden");
}

// =========================================
// URL Fetch
// =========================================
async function fetchFromUrl() {
  const urlInput = document.getElementById("source-url").value.trim();
  const statusEl = document.getElementById("url-status");
  const btn = document.getElementById("fetch-url-btn");
  if (!urlInput) {
    showToast("URLを入力してください", "warning");
    return;
  }

  btn.disabled = true;
  statusEl.classList.remove("hidden");
  statusEl.textContent = "本文を取得しています...";

  try {
    const res = await fetch(`https://r.jina.ai/${urlInput}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    document.getElementById("source-text").value = text.slice(0, 4000);
    switchInputMode("text");
    statusEl.textContent = "本文を取得しました。";
    showToast("URLから本文を取得しました！", "success");
  } catch (err) {
    console.error(err);
    statusEl.textContent = "取得に失敗しました。サイトから本文をコピーして貼り付けてください。";
    showToast("URLからの取得に失敗しました", "error");
  } finally {
    btn.disabled = false;
  }
}

// =========================================
// Aozora Bunko .txt Loader (Shift_JIS / UTF-8)
// =========================================
function initAozoraFileInput() {
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("aozora-file-input");

  dropZone.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (e) => {
    if (e.target.files?.[0]) handleAozoraFile(e.target.files[0]);
  });

  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("dragover");
  });
  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("dragover");
  });
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    if (e.dataTransfer.files?.[0]) handleAozoraFile(e.dataTransfer.files[0]);
  });
}

function decodeAozoraBytes(uint8Array) {
  try {
    const utf8 = new TextDecoder("utf-8", { fatal: true }).decode(uint8Array);
    return { text: utf8, encoding: "UTF-8" };
  } catch {
    const sjis = new TextDecoder("shift_jis").decode(uint8Array);
    return { text: sjis, encoding: "Shift_JIS" };
  }
}

function cleanAozoraText(raw) {
  let text = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const dividerRegex = /-{10,}[\s\S]*?-{10,}/;
  if (dividerRegex.test(text)) {
    text = text.replace(dividerRegex, "");
  }
  const footerIdx = text.indexOf("底本：");
  if (footerIdx !== -1) text = text.slice(0, footerIdx);
  return text
    .replace(/《[^》]*》/g, "")
    .replace(/［＃[^］]*］/g, "")
    .replace(/｜/g, "")
    .trim();
}

async function handleAozoraFile(file) {
  const name = file.name.toLowerCase();
  if (!name.endsWith(".txt")) {
    showToast("拡張機能版では解凍済みの .txt ファイルを選択してください", "warning");
    return;
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { text, encoding } = decodeAozoraBytes(bytes);
    const cleaned = cleanAozoraText(text);
    document.getElementById("source-text").value = cleaned.slice(0, 4000);

    document.getElementById("file-status-box").classList.remove("hidden");
    document.getElementById("file-encoding-badge").textContent = encoding;
    document.getElementById("file-status-meta").textContent = `${file.name}（約 ${cleaned.length} 文字）`;
    switchInputMode("text");
    showToast("青空文庫 .txt を読み込みました！", "success");
  } catch (err) {
    console.error(err);
    showToast("ファイルの読み込みに失敗しました", "error");
  }
}

// =========================================
// Gemini API
// =========================================
async function callGeminiJSON(prompt, responseSchema) {
  const key = getApiKey();
  if (!key) {
    // 未保存なら自動で設定欄を開いて気づきやすくする
    document.getElementById("api-key-box").classList.remove("hidden");
    throw new Error("Gemini APIキーを入力して保存してください");
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${encodeURIComponent(key)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema
      }
    })
  });
  if (!res.ok) {
    let detail = "";
    try {
      const errData = await res.json();
      detail = errData?.error?.message ? ` (${errData.error.message})` : "";
    } catch {
      // ignore json parse error
    }
    throw new Error(`APIエラー: HTTP ${res.status}${detail}`);
  }
  const data = await res.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error("AIからの応答が空でした");
  return JSON.parse(rawText);
}

async function convertToSimpleEnglish() {
  const source = document.getElementById("source-text").value.trim();
  if (!source) {
    showToast("変換したい文章を入力してください", "warning");
    return;
  }

  const difficulty = document.getElementById("difficulty-select").value;
  const levelDesc = DIFFICULTY_PROMPTS[difficulty] || DIFFICULTY_PROMPTS.jhs23;

  stopAudio();
  closeWordPopover();
  document.getElementById("loading-state").classList.remove("hidden");
  document.getElementById("reader-section").classList.add("hidden");
  document.getElementById("convert-btn").disabled = true;

  const prompt = `
次の日本語の文章を、英語学習者向けに「${levelDesc}」の自然な英文に書き換えてください。
条件：
- 1文を短く区切って、配列の各要素に「en（英文）」と「ja（対応するわかりやすい日本語訳）」を入れる。
- 元の意味や物語の雰囲気をなるべく保つ。

元の文章：
${source.slice(0, 2500)}
`;
  const schema = {
    type: "OBJECT",
    properties: {
      sentences: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            en: { type: "STRING" },
            ja: { type: "STRING" }
          },
          required: ["en", "ja"]
        }
      }
    },
    required: ["sentences"]
  };

  try {
    const result = await callGeminiJSON(prompt, schema);
    currentSentences = result.sentences || [];
    renderSentences();
    document.getElementById("reader-section").classList.remove("hidden");
    showToast(`${currentSentences.length}文の英文に変換しました！`, "success");
  } catch (err) {
    console.error(err);
    showToast(err.message || "変換に失敗しました", "error");
  } finally {
    document.getElementById("loading-state").classList.add("hidden");
    document.getElementById("convert-btn").disabled = false;
  }
}

function renderSentences() {
  const container = document.getElementById("sentences-container");
  container.innerHTML = "";

  currentSentences.forEach((item, index) => {
    const card = document.createElement("div");
    card.id = `sentence-card-${index}`;
    card.className = "sentence-card";

    const topRow = document.createElement("div");
    topRow.className = "sentence-top";

    const enWrap = document.createElement("div");
    enWrap.className = "en-wrap";

    const tokens = item.en.match(/[A-Za-z0-9'’-]+|[^\sA-Za-z0-9'’-]+/g) || [];
    tokens.forEach((token) => {
      if (/^[A-Za-z]/.test(token)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "word-chip";
        btn.textContent = token;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          handleWordClick(token, item.en, btn);
        });
        enWrap.appendChild(btn);
      } else {
        const span = document.createElement("span");
        span.className = "punct";
        span.textContent = token;
        enWrap.appendChild(span);
      }
    });

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "btn btn-outline btn-icon";
    playBtn.title = "この文を読み上げ";
    playBtn.textContent = "🔊";
    playBtn.addEventListener("click", () => playSingleSentence(index));

    topRow.appendChild(enWrap);
    topRow.appendChild(playBtn);

    const jaEl = document.createElement("p");
    jaEl.className = `ja-translation ${showTranslations ? "" : "hidden"}`;
    jaEl.textContent = item.ja;

    card.appendChild(topRow);
    card.appendChild(jaEl);
    container.appendChild(card);
  });
}

function toggleAllTranslations() {
  showTranslations = !showTranslations;
  document.querySelectorAll(".ja-translation").forEach((el) => {
    el.classList.toggle("hidden", !showTranslations);
  });
  document.getElementById("toggle-ja-btn").textContent = showTranslations ? "和訳を隠す" : "和訳を表示";
}

// =========================================
// Inline Popover Dictionary + Vocab
// =========================================
function positionWordPopover(targetEl) {
  const popover = document.getElementById("word-popover");
  if (!targetEl || !popover) return;
  const rect = targetEl.getBoundingClientRect();
  const popWidth = popover.offsetWidth || 300;
  const popHeight = popover.offsetHeight || 210;
  const margin = 10;

  let top = rect.bottom + 8;
  if (top + popHeight > window.innerHeight - margin) {
    top = rect.top - popHeight - 8;
  }
  if (top < margin) {
    top = Math.max(margin, Math.min(window.innerHeight - popHeight - margin, rect.top));
  }

  let left = rect.left;
  if (left + popWidth > window.innerWidth - margin) {
    left = window.innerWidth - popWidth - margin;
  }
  if (left < margin) left = margin;

  popover.style.top = `${top}px`;
  popover.style.left = `${left}px`;
}

function closeWordPopover() {
  document.getElementById("word-popover").classList.add("hidden");
  document.querySelectorAll(".word-chip.active").forEach((el) => el.classList.remove("active"));
  activeWordChip = null;
}

async function handleWordClick(rawWord, sentence, chipEl) {
  document.querySelectorAll(".word-chip.active").forEach((el) => el.classList.remove("active"));
  if (chipEl) {
    chipEl.classList.add("active");
    activeWordChip = chipEl;
  }

  const popover = document.getElementById("word-popover");
  popover.classList.remove("hidden");
  document.getElementById("word-card-content").classList.add("hidden");
  document.getElementById("word-card-loading").classList.remove("hidden");
  positionWordPopover(chipEl);

  const wordKey = rawWord.toLowerCase();
  const cached = dictCache[wordKey];
  if (cached) {
    selectedWordInfo = { ...cached, word: rawWord, sentence };
    renderWordCard(selectedWordInfo, true);
    positionWordPopover(chipEl);
    return;
  }

  const prompt = `
次の英単語を中学生にもわかりやすく辞書のように解説してください。
単語: "${rawWord}"
使われている英文: "${sentence}"
`;
  const schema = {
    type: "OBJECT",
    properties: {
      pos: { type: "STRING" },
      pron: { type: "STRING" },
      meaning: { type: "STRING" },
      nuance: { type: "STRING" }
    },
    required: ["pos", "pron", "meaning", "nuance"]
  };

  try {
    const info = await callGeminiJSON(prompt, schema);
    dictCache[wordKey] = info;
    saveDictCache();
    selectedWordInfo = { ...info, word: rawWord, sentence };
    renderWordCard(selectedWordInfo, false);
    positionWordPopover(chipEl);
  } catch (err) {
    console.error(err);
    closeWordPopover();
    showToast(err.message || "単語の意味を取得できませんでした", "error");
  }
}

function renderWordCard(info, fromCache) {
  document.getElementById("word-card-loading").classList.add("hidden");
  document.getElementById("word-card-content").classList.remove("hidden");
  document.getElementById("wc-pos").textContent = info.pos || "単語";
  document.getElementById("wc-word").textContent = info.word;
  document.getElementById("wc-pron").textContent = info.pron || "";
  document.getElementById("wc-meaning").textContent = info.meaning;
  document.getElementById("wc-nuance").textContent = info.nuance;
  document.getElementById("wc-cache-badge").classList.toggle("hidden", !fromCache);
  updateSaveButtonState();
}

function updateSaveButtonState() {
  if (!selectedWordInfo) return;
  const exists = vocabList.some((v) => v.word.toLowerCase() === selectedWordInfo.word.toLowerCase());
  const btn = document.getElementById("wc-save-btn");
  btn.textContent = exists ? "保存済み（解除）" : "単語帳に保存";
  btn.className = exists ? "btn btn-outline" : "btn btn-primary";
  btn.style.width = "100%";
}

function toggleSaveCurrentWord() {
  if (!selectedWordInfo) return;
  const lower = selectedWordInfo.word.toLowerCase();
  const idx = vocabList.findIndex((v) => v.word.toLowerCase() === lower);
  if (idx >= 0) {
    vocabList.splice(idx, 1);
    deleteWordFromCloud(selectedWordInfo.word).catch((e) => console.error(e));
    showToast(`「${selectedWordInfo.word}」を外しました`, "info");
  } else {
    const newItem = {
      word: selectedWordInfo.word,
      pos: selectedWordInfo.pos,
      pron: selectedWordInfo.pron,
      meaning: selectedWordInfo.meaning,
      nuance: selectedWordInfo.nuance,
      savedAt: new Date().toISOString()
    };
    vocabList.unshift(newItem);
    saveWordToCloud(newItem).catch((e) => console.error(e));
    showToast(`「${selectedWordInfo.word}」を保存しました！`, "success");
  }
  saveVocabStorage();
  updateSaveButtonState();
}

function updateVocabBadge() {
  document.getElementById("vocab-count-badge").textContent = vocabList.length;
}

function renderVocabList() {
  const emptyEl = document.getElementById("vocab-empty");
  const listEl = document.getElementById("vocab-list");
  const clearBtn = document.getElementById("clear-vocab-btn");

  if (vocabList.length === 0) {
    emptyEl.classList.remove("hidden");
    clearBtn.classList.add("hidden");
    listEl.innerHTML = "";
    return;
  }

  emptyEl.classList.add("hidden");
  clearBtn.classList.remove("hidden");
  listEl.innerHTML = "";

  vocabList.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = "vocab-card";

    const head = document.createElement("div");
    head.className = "wc-head";

    const info = document.createElement("div");
    const pos = document.createElement("span");
    pos.className = "wc-pos";
    pos.textContent = item.pos || "";
    const word = document.createElement("h3");
    word.className = "wc-word";
    word.style.fontSize = "16px";
    word.textContent = item.word;
    const pron = document.createElement("p");
    pron.className = "wc-pron";
    pron.textContent = item.pron || "";
    info.append(pos, word, pron);

    const actions = document.createElement("div");
    actions.className = "row";
    const speakBtn = document.createElement("button");
    speakBtn.className = "btn btn-soft btn-icon";
    speakBtn.textContent = "🔊";
    speakBtn.addEventListener("click", () => speakText(item.word));
    const delBtn = document.createElement("button");
    delBtn.className = "btn btn-danger btn-icon";
    delBtn.textContent = "✕";
    delBtn.addEventListener("click", () => {
      const removed = vocabList[index];
      vocabList.splice(index, 1);
      if (removed?.word) {
        deleteWordFromCloud(removed.word).catch((e) => console.error(e));
      }
      saveVocabStorage();
      renderVocabList();
    });
    actions.append(speakBtn, delBtn);

    head.append(info, actions);

    const meaning = document.createElement("p");
    meaning.className = "wc-meaning";
    meaning.textContent = item.meaning;

    const nuance = document.createElement("p");
    nuance.className = "wc-nuance";
    nuance.textContent = item.nuance || "";

    card.append(head, meaning, nuance);
    listEl.appendChild(card);
  });
}

function clearAllVocab() {
  const words = vocabList.map((v) => v.word);
  vocabList = [];
  saveVocabStorage();
  renderVocabList();
  words.forEach((w) => deleteWordFromCloud(w).catch((e) => console.error(e)));
  showToast("単語帳を空にしました", "info");
}

// =========================================
// Web Speech API
// =========================================
function initVoices() {
  const populate = () => {
    const all = window.speechSynthesis.getVoices() || [];
    englishVoices = all.filter((v) => /^en[-_]/i.test(v.lang));
    const select = document.getElementById("voice-select");
    select.innerHTML = "";
    if (englishVoices.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "標準の英語音声";
      select.appendChild(opt);
      return;
    }
    englishVoices.forEach((v, i) => {
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = `${v.name} (${v.lang})`;
      select.appendChild(opt);
    });
  };
  populate();
  if (window.speechSynthesis.onvoiceschanged !== undefined) {
    window.speechSynthesis.onvoiceschanged = populate;
  }
}

function speakText(text, onEnd) {
  if (!("speechSynthesis" in window)) {
    showToast("音声読み上げに非対応です", "warning");
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "en-US";
  const idx = document.getElementById("voice-select").value;
  if (idx !== "" && englishVoices[Number(idx)]) {
    utter.voice = englishVoices[Number(idx)];
  } else if (englishVoices[0]) {
    utter.voice = englishVoices[0];
  }
  utter.rate = parseFloat(document.getElementById("speech-rate").value) || 0.9;
  if (onEnd) utter.onend = onEnd;
  utter.onerror = () => {
    if (onEnd) onEnd();
  };
  window.speechSynthesis.speak(utter);
}

function speakCurrentWord() {
  if (selectedWordInfo?.word) speakText(selectedWordInfo.word);
}

function clearSpeakingHighlight() {
  document.querySelectorAll(".sentence-card.speaking").forEach((el) => el.classList.remove("speaking"));
}

function playSingleSentence(index) {
  isPlayingAll = false;
  updatePlayAllBtn();
  clearSpeakingHighlight();
  const item = currentSentences[index];
  if (!item) return;
  const card = document.getElementById(`sentence-card-${index}`);
  if (card) card.classList.add("speaking");
  speakText(item.en, () => {
    if (card) card.classList.remove("speaking");
  });
}

function togglePlayAll() {
  if (isPlayingAll) {
    stopAudio();
    return;
  }
  if (currentSentences.length === 0) return;
  isPlayingAll = true;
  playQueueIndex = 0;
  updatePlayAllBtn();
  playNextInQueue();
}

function playNextInQueue() {
  if (!isPlayingAll || playQueueIndex >= currentSentences.length) {
    stopAudio();
    return;
  }
  clearSpeakingHighlight();
  const idx = playQueueIndex;
  const card = document.getElementById(`sentence-card-${idx}`);
  if (card) {
    card.classList.add("speaking");
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  speakText(currentSentences[idx].en, () => {
    if (!isPlayingAll) return;
    playQueueIndex++;
    playNextInQueue();
  });
}

function stopAudio() {
  isPlayingAll = false;
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  clearSpeakingHighlight();
  updatePlayAllBtn();
}

function updatePlayAllBtn() {
  const btn = document.getElementById("play-all-btn");
  btn.textContent = isPlayingAll ? "⏸ 停止" : "▶ 全文を読み上げ";
  btn.className = isPlayingAll ? "btn btn-dark" : "btn btn-primary";
}
