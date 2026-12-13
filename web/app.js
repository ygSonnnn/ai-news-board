/* AI News Board — Zero-build Vanilla JS Frontend (Dynamic Categories + Admin Mode) */
(function () {
  "use strict";

  const FALLBACK_CATEGORIES = [
    { key: "web-ai", label: "웹개발 × AI", shortLabel: "웹×AI" },
    { key: "streaming", label: "스트리밍 플랫폼", shortLabel: "스트리밍" },
    { key: "vtuber-mcn", label: "버튜버 MCN", shortLabel: "버튜버 MCN" },
    { key: "ai-bigtech", label: "AI 대기업", shortLabel: "AI 빅테크" },
    { key: "kr-tech", label: "국내 기술", shortLabel: "국내기술" },
  ];

  const BUILTIN_BADGE_KEYS = new Set(["web-ai", "streaming", "vtuber-mcn", "ai-bigtech", "kr-tech"]);

  const STORAGE_THEME = "ainews:theme";
  const STORAGE_READ = "ainews:read_ids";
  const STORAGE_EXPAND_ALL = "ainews:expand_all";
  const STORAGE_ADMIN_PW_HASH = "ainews:admin_pw_hash";
  const STORAGE_ADMIN_SESSION = "ainews:admin_session";
  const STORAGE_ADMIN_HIDDEN = "ainews:admin_hidden_ids";
  const STORAGE_ADMIN_GH_CFG = "ainews:admin_gh_cfg";

  // SHA-256("1234")
  const DEFAULT_ADMIN_PW_HASH =
    "03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4";

  const state = {
    categories: [{ key: "all", label: "전체", shortLabel: "전체" }, ...FALLBACK_CATEGORIES],
    categoryMap: {},
    items: [],
    isSample: false,
    updatedAt: null,
    activeCategory: "all",
    query: "",
    expandAll: false,
    expandedIds: new Set(),
    readIds: new Set(),
    highlightedId: null,
    publicHiddenIds: new Set(),
    localHiddenIds: new Set(),
    adminLoggedIn: false,
    adminGhCfg: { repo: "ygSonnnn/ai-news-board", branch: "main", pat: "" },
    // A-2 Public Ratings & GitHub User State
    ratingsMap: {},
    ratingAllowedAuthors: ["ygSonnnn"],
    ratingDiscussionCategory: "Ratings",
    ratingFallbackCategory: "General",
    savingRatingIds: new Set(),
    ghUser: null, // { login: string, whitelisted: boolean } | null
    ghRepoCache: null, // { repoKey, repoId, categoryId, categoryName, discussionsByItemId }
  };

  function rebuildCategoryMap() {
    state.categoryMap = Object.fromEntries(state.categories.map((c) => [c.key, c]));
  }
  rebuildCategoryMap();

  const els = {
    categoryTabs: document.getElementById("category-tabs"),
    newsFeed: document.getElementById("news-feed"),
    statusBox: document.getElementById("status-box"),
    searchInput: document.getElementById("search-input"),
    searchClear: document.getElementById("search-clear"),
    resultCount: document.getElementById("result-count"),
    toggleAllBtn: document.getElementById("toggle-all-btn"),
    clearReadBtn: document.getElementById("clear-read-btn"),
    updatedAt: document.getElementById("updated-at"),
    sampleBadge: document.getElementById("sample-badge"),
    sampleBanner: document.getElementById("sample-banner"),
    themeToggle: document.getElementById("theme-toggle"),
    themeIcon: document.getElementById("theme-icon"),
    themeLabel: document.getElementById("theme-label"),
    brandHome: document.getElementById("brand-home"),
    toast: document.getElementById("toast"),
    ghUserBadge: document.getElementById("gh-user-badge"),
    // Admin elements
    adminOpenBtn: document.getElementById("admin-open-btn"),
    adminBtnLabel: document.getElementById("admin-btn-label"),
    adminModal: document.getElementById("admin-modal"),
    adminCloseBtn: document.getElementById("admin-close-btn"),
    adminLoginForm: document.getElementById("admin-login-form"),
    adminPasswordInput: document.getElementById("admin-password-input"),
    adminLoginMsg: document.getElementById("admin-login-msg"),
    adminDashboard: document.getElementById("admin-dashboard"),
    adminLogoutBtn: document.getElementById("admin-logout-btn"),
    adminHiddenSummary: document.getElementById("admin-hidden-summary"),
    adminHiddenList: document.getElementById("admin-hidden-list"),
    adminExportHiddenBtn: document.getElementById("admin-export-hidden-btn"),
    adminCopyHiddenBtn: document.getElementById("admin-copy-hidden-btn"),
    adminRestoreAllBtn: document.getElementById("admin-restore-all-btn"),
    adminPwChangeForm: document.getElementById("admin-pw-change-form"),
    adminPwCurrent: document.getElementById("admin-pw-current"),
    adminPwNext: document.getElementById("admin-pw-next"),
    adminPwConfirm: document.getElementById("admin-pw-confirm"),
    adminPwMsg: document.getElementById("admin-pw-msg"),
    adminGhForm: document.getElementById("admin-gh-form"),
    adminGhUserStatus: document.getElementById("admin-gh-user-status"),
    adminGhRepo: document.getElementById("admin-gh-repo"),
    adminGhBranch: document.getElementById("admin-gh-branch"),
    adminGhPat: document.getElementById("admin-gh-pat"),
    adminGhSyncBtn: document.getElementById("admin-gh-sync-btn"),
    adminGhClearBtn: document.getElementById("admin-gh-clear-btn"),
    adminGhMsg: document.getElementById("admin-gh-msg"),
  };

  let toastTimer = null;

  /* --------------------------------------------------------------------------
   * Pure-JS SHA-256 (works identically on HTTPS, http://localhost, and tests)
   * ----------------------------------------------------------------------- */
  function sha256Hex(input) {
    const str = String(input || "");
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) {
        bytes.push(c);
      } else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        const c2 = str.charCodeAt(++i);
        const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else {
        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }

    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    bytes.push(
      (hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff,
      (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff
    );

    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

    const w = new Array(64);
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));

    for (let offset = 0; offset < bytes.length; offset += 64) {
      for (let i = 0; i < 16; i++) {
        w[i] =
          (bytes[offset + i * 4] << 24) |
          (bytes[offset + i * 4 + 1] << 16) |
          (bytes[offset + i * 4 + 2] << 8) |
          bytes[offset + i * 4 + 3];
      }
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
        const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[i] + w[i]) | 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7]
      .map((n) => (n >>> 0).toString(16).padStart(8, "0"))
      .join("");
  }

  /* --------------------------------------------------------------------------
   * Storage & Theme Helpers
   * ----------------------------------------------------------------------- */
  function loadLocalPreferences() {
    try {
      const rawRead = localStorage.getItem(STORAGE_READ);
      if (rawRead) {
        const parsed = JSON.parse(rawRead);
        if (Array.isArray(parsed)) {
          state.readIds = new Set(parsed.filter((id) => typeof id === "string"));
        }
      }
      state.expandAll = localStorage.getItem(STORAGE_EXPAND_ALL) === "1";

      const rawHidden = localStorage.getItem(STORAGE_ADMIN_HIDDEN);
      if (rawHidden) {
        const parsedH = JSON.parse(rawHidden);
        if (Array.isArray(parsedH)) {
          state.localHiddenIds = new Set(parsedH.filter((id) => typeof id === "string"));
        }
      }
      state.adminLoggedIn = localStorage.getItem(STORAGE_ADMIN_SESSION) === "1";

      const rawGh = localStorage.getItem(STORAGE_ADMIN_GH_CFG);
      if (rawGh) {
        const parsedGh = JSON.parse(rawGh);
        if (parsedGh && typeof parsedGh === "object") {
          state.adminGhCfg = {
            repo: String(parsedGh.repo || "ygSonnnn/ai-news-board"),
            branch: String(parsedGh.branch || "main"),
            pat: String(parsedGh.pat || ""),
          };
        }
      }
    } catch (_) {
      // Ignore storage failures
    }
  }

  function saveReadIds() {
    try {
      localStorage.setItem(STORAGE_READ, JSON.stringify(Array.from(state.readIds).slice(-500)));
    } catch (_) {}
  }

  function saveLocalHiddenIds() {
    try {
      localStorage.setItem(
        STORAGE_ADMIN_HIDDEN,
        JSON.stringify(Array.from(state.localHiddenIds))
      );
    } catch (_) {}
  }

  function getStoredAdminPwHash() {
    try {
      const h = localStorage.getItem(STORAGE_ADMIN_PW_HASH);
      if (h && /^[a-f0-9]{64}$/.test(h)) return h;
    } catch (_) {}
    return DEFAULT_ADMIN_PW_HASH;
  }

  function syncThemeButton() {
    const isDark = document.documentElement.dataset.theme === "dark";
    els.themeIcon.textContent = isDark ? "☀️" : "🌙";
    els.themeLabel.textContent = isDark ? "라이트" : "다크";
    els.themeToggle.setAttribute("aria-label", isDark ? "라이트모드로 전환" : "다크모드로 전환");
  }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(STORAGE_THEME, next);
    } catch (_) {}
    syncThemeButton();
  }

  function showToast(message) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  /* --------------------------------------------------------------------------
   * Formatting & URL Safety Helpers
   * ----------------------------------------------------------------------- */
  function safeUrl(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || ""));
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch (_) {}
    return "#";
  }

  function extractDomain(rawUrl) {
    try {
      return new URL(String(rawUrl || "")).hostname.replace(/^www\./i, "");
    } catch (_) {
      return "";
    }
  }

  function badgeClassForCategory(catKey) {
    if (BUILTIN_BADGE_KEYS.has(catKey)) {
      return `cat-badge cat-badge--${catKey}`;
    }
    let hash = 0;
    for (let i = 0; i < catKey.length; i++) {
      hash = (hash * 31 + catKey.charCodeAt(i)) >>> 0;
    }
    return `cat-badge cat-badge--palette-${hash % 6}`;
  }

  function toKstDateParts(isoString) {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) {
      return { dateKey: "날짜 미상", timeText: "", weekday: "" };
    }
    const fmt = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
    return {
      dateKey: `${parts.year}-${parts.month}-${parts.day}`,
      timeText: `${parts.hour}:${parts.minute} KST`,
      weekday: parts.weekday || "",
    };
  }

  function formatDateHeading(dateKey, weekday, referenceDateKey) {
    if (dateKey === "날짜 미상") return dateKey;
    if (dateKey === referenceDateKey) return `오늘 · ${dateKey} (${weekday})`;
    const ref = new Date(`${referenceDateKey}T00:00:00+09:00`);
    const target = new Date(`${dateKey}T00:00:00+09:00`);
    const diffDays = Math.round((ref.getTime() - target.getTime()) / 86400000);
    if (diffDays === 1) return `어제 · ${dateKey} (${weekday})`;
    return `${dateKey} (${weekday})`;
  }

  function formatUpdatedAt(isoString) {
    if (!isoString) return "";
    const { dateKey, timeText } = toKstDateParts(isoString);
    return dateKey === "날짜 미상" ? "" : `갱신 ${dateKey} ${timeText}`;
  }

  /* --------------------------------------------------------------------------
   * Data Fetching (Platform-Neutral: supports /web/ local dev & _site/ root)
   * ----------------------------------------------------------------------- */
  function getDataPrefix() {
    const path = window.location.pathname || "";
    return /\/web(\/|$)/.test(path) ? "../data/" : "./data/";
  }

  async function fetchJsonOptional(fileName) {
    const primary = getDataPrefix() + fileName;
    try {
      const res = await fetch(primary, { cache: "no-store" });
      if (res.ok) return await res.json();
    } catch (_) {}
    return null;
  }

  async function fetchLatestData() {
    const primary = getDataPrefix() + "latest.json";
    const fallback = (primary.startsWith("../") ? "./data/" : "../data/") + "latest.json";
    let lastError = null;
    for (const url of [primary, fallback]) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) {
          lastError = new Error(`HTTP ${res.status} (${url})`);
          continue;
        }
        const json = await res.json();
        if (!json || !Array.isArray(json.items)) {
          throw new Error("데이터 형식이 올바르지 않습니다 (items 배열 누락).");
        }
        return json;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error("뉴스 데이터를 불러오지 못했습니다.");
  }

  function applyDynamicCategories(sourcesJson, items) {
    const dynamic = [{ key: "all", label: "전체", shortLabel: "전체" }];
    const seen = new Set(["all"]);

    if (sourcesJson && Array.isArray(sourcesJson.categories) && sourcesJson.categories.length > 0) {
      for (const cat of sourcesJson.categories) {
        if (!cat || !cat.key || seen.has(cat.key)) continue;
        seen.add(cat.key);
        dynamic.push({
          key: String(cat.key),
          label: String(cat.label_ko || cat.key),
          shortLabel: String(cat.short_label || cat.label_ko || cat.key),
        });
      }
    } else {
      for (const fb of FALLBACK_CATEGORIES) {
        seen.add(fb.key);
        dynamic.push(fb);
      }
    }

    // Ensure any category present in items is also represented
    for (const it of items || []) {
      const k = it && it.category ? String(it.category) : "";
      if (k && !seen.has(k)) {
        seen.add(k);
        dynamic.push({ key: k, label: k, shortLabel: k });
      }
    }

    state.categories = dynamic;
    rebuildCategoryMap();
  }

  /* --------------------------------------------------------------------------
   * Hidden Items & Filtering
   * ----------------------------------------------------------------------- */
  function isHiddenItem(itemId) {
    return state.publicHiddenIds.has(itemId) || state.localHiddenIds.has(itemId);
  }

  function getVisibleItems() {
    return state.items.filter((it) => !isHiddenItem(it.id));
  }

  function getMergedHiddenIds() {
    return Array.from(new Set([...state.publicHiddenIds, ...state.localHiddenIds])).sort();
  }

  function buildHiddenJsonPayload() {
    return (
      JSON.stringify(
        {
          schema_version: 1,
          updated_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
          hidden_ids: getMergedHiddenIds(),
        },
        null,
        2
      ) + "\n"
    );
  }

  /* --------------------------------------------------------------------------
   * URL Query (?cat=) & Permalink (#item-<id>) Synchronization
   * ----------------------------------------------------------------------- */
  function readCategoryFromUrl() {
    const cat = new URLSearchParams(window.location.search).get("cat");
    return cat && Object.prototype.hasOwnProperty.call(state.categoryMap, cat) ? cat : "all";
  }

  function writeCategoryToUrl(catKey, replace) {
    const url = new URL(window.location.href);
    if (catKey === "all") {
      url.searchParams.delete("cat");
    } else {
      url.searchParams.set("cat", catKey);
    }
    window.history[replace ? "replaceState" : "pushState"]({ cat: catKey }, "", url.toString());
  }

  function extractHashItemId() {
    const match = /^#item-([a-zA-Z0-9_-]+)$/.exec(window.location.hash || "");
    return match ? match[1] : null;
  }

  function focusPermalinkItem(itemId, shouldScroll) {
    if (!itemId) return;
    const targetItem = getVisibleItems().find((it) => it.id === itemId);
    if (!targetItem) return;

    let stateChanged = false;
    if (state.activeCategory !== "all" && state.activeCategory !== targetItem.category) {
      state.activeCategory = "all";
      writeCategoryToUrl("all", true);
      stateChanged = true;
    }
    if (state.query) {
      state.query = "";
      els.searchInput.value = "";
      els.searchClear.hidden = true;
      stateChanged = true;
    }

    state.highlightedId = itemId;
    state.expandedIds.add(itemId);

    if (stateChanged) {
      renderAll();
    } else {
      renderFeed();
    }

    if (shouldScroll) {
      requestAnimationFrame(() => {
        const node = document.getElementById(`item-${itemId}`);
        if (node) node.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }

  /* --------------------------------------------------------------------------
   * Filtering & Counts
   * ----------------------------------------------------------------------- */
  function getCategoryCounts() {
    const visible = getVisibleItems();
    const counts = { all: visible.length };
    for (const cat of state.categories) {
      if (cat.key !== "all") counts[cat.key] = 0;
    }
    for (const item of visible) {
      if (Object.prototype.hasOwnProperty.call(counts, item.category)) {
        counts[item.category] += 1;
      }
    }
    return counts;
  }

  function getFilteredItems() {
    const q = state.query.trim().toLowerCase();
    return getVisibleItems().filter((item) => {
      if (state.activeCategory !== "all" && item.category !== state.activeCategory) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.title_ko || "",
        item.title_orig || "",
        item.source || "",
        item.takeaway || "",
        Array.isArray(item.summary_bullets) ? item.summary_bullets.join(" ") : "",
        Array.isArray(item.tags) ? item.tags.join(" ") : "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  /* --------------------------------------------------------------------------
   * Rendering (DOM-safe)
   * ----------------------------------------------------------------------- */
  function isWhitelistedLogin(login) {
    if (!login) return false;
    const lower = String(login).trim().toLowerCase();
    return state.ratingAllowedAuthors.some((a) => String(a).trim().toLowerCase() === lower);
  }

  function syncGhUserBadge() {
    if (els.ghUserBadge) {
      if (state.ghUser && state.ghUser.login) {
        els.ghUserBadge.hidden = false;
        els.ghUserBadge.textContent = state.ghUser.whitelisted
          ? `@${state.ghUser.login} ★`
          : `@${state.ghUser.login}`;
        els.ghUserBadge.title = state.ghUser.whitelisted
          ? `GitHub @${state.ghUser.login} 연동됨 (별점 쓰기 허용)`
          : `GitHub @${state.ghUser.login} 연동됨 (화이트리스트 미포함 — 읽기 전용)`;
        if (state.ghUser.whitelisted) {
          els.ghUserBadge.classList.add("is-whitelisted");
        } else {
          els.ghUserBadge.classList.remove("is-whitelisted");
        }
      } else {
        els.ghUserBadge.hidden = true;
        els.ghUserBadge.classList.remove("is-whitelisted");
      }
    }
    if (els.adminGhUserStatus) {
      if (state.ghUser && state.ghUser.login) {
        els.adminGhUserStatus.textContent = state.ghUser.whitelisted
          ? `연동 계정: @${state.ghUser.login} (별점 쓰기 화이트리스트 허용)`
          : `연동 계정: @${state.ghUser.login} (화이트리스트 미포함 — 별점 읽기 전용)`;
      } else if (state.adminGhCfg.pat) {
        els.adminGhUserStatus.textContent = "PAT가 저장되어 있으나 계정 확인에 실패했습니다.";
      } else {
        els.adminGhUserStatus.textContent = "GitHub 계정 미연동 (별점 읽기 전용)";
      }
    }
  }

  async function verifyGitHubPatUser(showFeedback) {
    const pat = (state.adminGhCfg.pat || "").trim();
    if (!pat) {
      state.ghUser = null;
      state.ghRepoCache = null;
      syncGhUserBadge();
      return null;
    }
    try {
      const res = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${pat}`,
          Accept: "application/vnd.github+json",
        },
      });
      if (!res.ok) {
        throw new Error(`GitHub 인증 실패 (HTTP ${res.status})`);
      }
      const user = await res.json();
      const login = String((user && user.login) || "").trim();
      if (!login) throw new Error("GitHub 사용자 login을 확인할 수 없습니다.");
      state.ghUser = { login, whitelisted: isWhitelistedLogin(login) };
      state.ghRepoCache = null;
      syncGhUserBadge();
      if (showFeedback) {
        setFormMsg(
          els.adminGhMsg,
          state.ghUser.whitelisted
            ? `@${login} 연동 완료 (별점 1클릭 기록 및 영구 삭제 활성)`
            : `@${login} 확인됨 (화이트리스트 미포함으로 별점은 읽기 전용)`,
          false
        );
      }
      renderFeed();
      return state.ghUser;
    } catch (err) {
      state.ghUser = null;
      state.ghRepoCache = null;
      syncGhUserBadge();
      if (showFeedback) {
        setFormMsg(els.adminGhMsg, `PAT 계정 확인 실패: ${err.message}`, true);
      }
      renderFeed();
      return null;
    }
  }

  async function callGitHubGraphql(pat, query, variables) {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pat}`,
        "Content-Type": "application/json",
        Accept: "application/vnd.github+json",
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) {
      throw new Error(`GraphQL HTTP ${res.status}`);
    }
    const body = await res.json();
    if (Array.isArray(body.errors) && body.errors.length > 0) {
      const msg = body.errors.map((e) => e.message || String(e)).join("; ");
      throw new Error(msg);
    }
    return body.data;
  }

  async function resolveRepoDiscussionsContext(pat, repoStr) {
    if (state.ghRepoCache && state.ghRepoCache.repoKey === `${repoStr}:${pat.slice(-6)}`) {
      return state.ghRepoCache;
    }
    const parts = repoStr.split("/");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error("저장소 형식이 올바르지 않습니다 (owner/repo).");
    }
    const [owner, name] = parts;
    const query = `
      query($owner: String!, $name: String!) {
        repository(owner: $owner, name: $name) {
          id
          hasDiscussionsEnabled
          discussionCategories(first: 25) {
            nodes { id name }
          }
          discussions(first: 100, orderBy: {field: UPDATED_AT, direction: DESC}) {
            nodes { id number url title }
          }
        }
      }
    `;
    const data = await callGitHubGraphql(pat, query, { owner, name });
    const repo = data && data.repository;
    if (!repo || !repo.id) {
      throw new Error("저장소 정보를 조회할 수 없습니다.");
    }
    if (repo.hasDiscussionsEnabled === false) {
      throw new Error("저장소에서 GitHub Discussions가 비활성화되어 있습니다.");
    }
    const catNodes = (repo.discussionCategories && repo.discussionCategories.nodes) || [];
    const wanted = state.ratingDiscussionCategory.toLowerCase();
    const fallback = state.ratingFallbackCategory.toLowerCase();
    const chosenCat =
      catNodes.find((c) => c && String(c.name).toLowerCase() === wanted) ||
      catNodes.find((c) => c && String(c.name).toLowerCase() === fallback) ||
      catNodes[0];
    if (!chosenCat || !chosenCat.id) {
      throw new Error("사용 가능한 Discussion 카테고리를 찾을 수 없습니다.");
    }

    const discMap = new Map();
    const discNodes = (repo.discussions && repo.discussions.nodes) || [];
    for (const d of discNodes) {
      if (!d || !d.title) continue;
      const m = /^\[rate:([a-zA-Z0-9_-]{6,32})\]/.exec(String(d.title).trim());
      if (m && !discMap.has(m[1])) {
        discMap.set(m[1], { id: d.id, number: d.number, url: d.url });
      }
    }

    state.ghRepoCache = {
      repoKey: `${repoStr}:${pat.slice(-6)}`,
      repoId: repo.id,
      categoryId: chosenCat.id,
      categoryName: chosenCat.name,
      discussionsByItemId: discMap,
    };
    return state.ghRepoCache;
  }

  async function handleRateItem(item, score) {
    if (!state.ghUser || !state.ghUser.whitelisted) {
      showToast("별점 입력은 화이트리스트 GitHub 계정(PAT) 연동이 필요합니다 (헤더 '관리자' 패널).");
      return;
    }
    const pat = (state.adminGhCfg.pat || "").trim();
    const repoStr = (state.adminGhCfg.repo || "ygSonnnn/ai-news-board").trim();
    if (!pat) {
      showToast("GitHub PAT가 설정되어 있지 않습니다.");
      return;
    }
    if (state.savingRatingIds.has(item.id)) return;

    const prevRecord = state.ratingsMap[item.id] ? { ...state.ratingsMap[item.id] } : null;
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    // Optimistic UI update
    state.ratingsMap[item.id] = {
      ...(prevRecord || {}),
      rating: score,
      updated_by: state.ghUser.login,
      updated_at: nowIso,
      category: item.category || "",
      source: item.source || "",
    };
    state.savingRatingIds.add(item.id);
    renderFeed();

    try {
      const ctx = await resolveRepoDiscussionsContext(pat, repoStr);
      const existing = ctx.discussionsByItemId.get(item.id);
      if (!existing) {
        const metaBlock = JSON.stringify(
          {
            id: item.id,
            category: item.category || "",
            source: item.source || "",
            url: item.url || "",
            title_ko: item.title_ko || "",
          },
          null,
          2
        );
        const titleSnippet = String(item.title_ko || item.title_orig || item.id).slice(0, 80);
        const discTitle = `[rate:${item.id}] ${titleSnippet}`;
        const discBody =
          `### AI News Board Rating\n\n\`\`\`json\n${metaBlock}\n\`\`\`\n\n/rate ${score}\n`;
        const createMutation = `
          mutation($repositoryId: ID!, $categoryId: ID!, $title: String!, $body: String!) {
            createDiscussion(input: {repositoryId: $repositoryId, categoryId: $categoryId, title: $title, body: $body}) {
              discussion { id number url }
            }
          }
        `;
        const res = await callGitHubGraphql(pat, createMutation, {
          repositoryId: ctx.repoId,
          categoryId: ctx.categoryId,
          title: discTitle,
          body: discBody,
        });
        const created = res && res.createDiscussion && res.createDiscussion.discussion;
        if (!created || !created.id) {
          throw new Error("Discussion 생성 응답이 비어 있습니다.");
        }
        ctx.discussionsByItemId.set(item.id, {
          id: created.id,
          number: created.number,
          url: created.url,
        });
        state.ratingsMap[item.id].discussion_number = created.number;
        state.ratingsMap[item.id].discussion_url = created.url;
      } else {
        const commentMutation = `
          mutation($discussionId: ID!, $body: String!) {
            addDiscussionComment(input: {discussionId: $discussionId, body: $body}) {
              comment { id }
            }
          }
        `;
        await callGitHubGraphql(pat, commentMutation, {
          discussionId: existing.id,
          body: `/rate ${score}`,
        });
        state.ratingsMap[item.id].discussion_number = existing.number;
        state.ratingsMap[item.id].discussion_url = existing.url;
      }
      showToast(`별점 ${score}점을 저장했습니다.`);
    } catch (err) {
      // Roll back optimistic state on failure
      if (prevRecord) {
        state.ratingsMap[item.id] = prevRecord;
      } else {
        delete state.ratingsMap[item.id];
      }
      state.ghRepoCache = null;
      showToast(`별점 저장 실패: ${err.message}`);
    } finally {
      state.savingRatingIds.delete(item.id);
      renderFeed();
    }
  }

  function buildStarRatingElement(item) {
    const canWrite = Boolean(state.ghUser && state.ghUser.whitelisted);
    const rec = state.ratingsMap[item.id];
    const currentScore = rec && Number.isInteger(rec.rating) ? rec.rating : 0;
    const isSaving = state.savingRatingIds.has(item.id);

    const wrap = document.createElement("span");
    wrap.className = "star-rating";
    wrap.dataset.itemRating = item.id;
    if (!canWrite) wrap.classList.add("is-readonly");
    if (isSaving) wrap.classList.add("is-saving");

    const starButtons = [];
    for (let n = 1; n <= 5; n++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "star-btn";
      if (n <= currentScore) btn.classList.add("is-filled");
      btn.dataset.star = String(n);
      btn.setAttribute("aria-label", `${n}점`);
      btn.title = canWrite
        ? `${n}점으로 별점 설정`
        : currentScore > 0
          ? `현재 별점 ${currentScore}점 (화이트리스트 PAT 연동 시 수정 가능)`
          : "별점 읽기 전용 (화이트리스트 PAT 연동 시 입력 가능)";
      btn.textContent = n <= currentScore ? "★" : "☆";

      btn.addEventListener("mouseenter", () => {
        if (!canWrite) return;
        for (let i = 0; i < starButtons.length; i++) {
          if (i < n) {
            starButtons[i].classList.add("is-preview");
            starButtons[i].textContent = "★";
          } else {
            starButtons[i].classList.remove("is-preview");
            starButtons[i].textContent = i < currentScore ? "★" : "☆";
          }
        }
      });

      btn.addEventListener("click", () => handleRateItem(item, n));
      starButtons.push(btn);
      wrap.appendChild(btn);
    }

    wrap.addEventListener("mouseleave", () => {
      for (let i = 0; i < starButtons.length; i++) {
        starButtons[i].classList.remove("is-preview");
        starButtons[i].textContent = i < currentScore ? "★" : "☆";
      }
    });

    if (currentScore > 0) {
      const scoreLbl = document.createElement("span");
      scoreLbl.className = "star-score-label";
      scoreLbl.textContent = `${currentScore}/5`;
      wrap.appendChild(scoreLbl);
    }

    return wrap;
  }

  function syncAdminIndicators() {
    syncGhUserBadge();
    if (!els.adminOpenBtn) return;
    if (state.adminLoggedIn) {
      els.adminOpenBtn.classList.add("is-admin-on");
      els.adminBtnLabel.textContent = "관리자 ●";
      els.adminOpenBtn.title = "관리자 모드 활성 (클릭하여 패널 열기)";
    } else {
      els.adminOpenBtn.classList.remove("is-admin-on");
      els.adminBtnLabel.textContent = "관리자";
      els.adminOpenBtn.title = "관리자 모드 열기";
    }
  }

  function renderCategoryTabs() {
    const counts = getCategoryCounts();
    const frag = document.createDocumentFragment();

    for (const cat of state.categories) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-tab";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(state.activeCategory === cat.key));
      btn.dataset.cat = cat.key;

      const labelSpan = document.createElement("span");
      labelSpan.textContent = cat.label;

      const countSpan = document.createElement("span");
      countSpan.className = "cat-count";
      countSpan.textContent = String(counts[cat.key] || 0);

      btn.appendChild(labelSpan);
      btn.appendChild(countSpan);
      btn.addEventListener("click", () => {
        if (state.activeCategory === cat.key) return;
        state.activeCategory = cat.key;
        state.highlightedId = null;
        writeCategoryToUrl(cat.key, false);
        renderAll();
      });

      frag.appendChild(btn);
    }

    els.categoryTabs.replaceChildren(frag);
  }

  function updateToolbarControls(filteredLength) {
    const visible = getVisibleItems();
    const totalInCat =
      state.activeCategory === "all"
        ? visible.length
        : visible.filter((i) => i.category === state.activeCategory).length;

    els.resultCount.textContent = state.query.trim()
      ? `검색 ${filteredLength} / ${totalInCat}건`
      : `총 ${filteredLength}건`;

    els.toggleAllBtn.textContent = state.expandAll ? "전체 접기" : "전체 펼치기";
    els.toggleAllBtn.setAttribute("aria-pressed", String(state.expandAll));

    els.clearReadBtn.hidden = state.readIds.size === 0;
    els.searchClear.hidden = state.query.length === 0;
  }

  function createMetaSep() {
    const sep = document.createElement("span");
    sep.className = "meta-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "·";
    return sep;
  }

  function buildNewsItemElement(item, seqNumber) {
    const isExpanded = state.expandAll || state.expandedIds.has(item.id);
    const isRead = state.readIds.has(item.id);
    const isHighlighted = state.highlightedId === item.id;

    const article = document.createElement("article");
    article.id = `item-${item.id}`;
    article.className = "news-item";
    if (isRead) article.classList.add("is-read");
    if (isHighlighted) article.classList.add("is-highlighted");

    const idxDiv = document.createElement("div");
    idxDiv.className = "item-index";
    idxDiv.textContent = `${seqNumber}.`;
    article.appendChild(idxDiv);

    const bodyDiv = document.createElement("div");
    bodyDiv.className = "item-body";

    const headerDiv = document.createElement("div");
    headerDiv.className = "item-header";

    const catInfo = state.categoryMap[item.category] || { shortLabel: item.category };
    const badge = document.createElement("span");
    badge.className = badgeClassForCategory(item.category);
    badge.textContent = catInfo.shortLabel;
    headerDiv.appendChild(badge);

    const href = safeUrl(item.url);
    const titleLink = document.createElement("a");
    titleLink.className = "item-title-link";
    titleLink.href = href;
    titleLink.target = "_blank";
    titleLink.rel = "noopener noreferrer";
    titleLink.textContent = item.title_ko || item.title_orig || "(제목 없음)";
    titleLink.addEventListener("click", () => markRead(item.id, true));
    headerDiv.appendChild(titleLink);

    const domain = extractDomain(href);
    if (domain) {
      const domainSpan = document.createElement("span");
      domainSpan.className = "item-domain";
      domainSpan.textContent = `(${domain})`;
      headerDiv.appendChild(domainSpan);
    }

    if (item.lang) {
      const langSpan = document.createElement("span");
      langSpan.className = "lang-badge";
      langSpan.textContent = item.lang;
      headerDiv.appendChild(langSpan);
    }

    bodyDiv.appendChild(headerDiv);

    const bullets = Array.isArray(item.summary_bullets) ? item.summary_bullets : [];
    if (bullets.length > 0 || item.takeaway) {
      const summaryWrap = document.createElement("div");
      summaryWrap.className = "item-summary-wrap";

      if (!isExpanded) {
        const preview = document.createElement("p");
        preview.className = "summary-preview";
        preview.title = "클릭하여 전체 요약 펼치기";
        preview.textContent = bullets.join(" ");
        preview.addEventListener("click", () => toggleItemExpand(item.id));
        summaryWrap.appendChild(preview);
      } else {
        const expandedBox = document.createElement("div");
        expandedBox.className = "summary-expanded";

        if (item.title_orig && item.title_orig !== item.title_ko) {
          const origP = document.createElement("p");
          origP.className = "summary-orig-title";
          origP.textContent = `원제: ${item.title_orig}`;
          expandedBox.appendChild(origP);
        }

        if (bullets.length > 0) {
          const ul = document.createElement("ul");
          ul.className = "summary-bullets";
          for (const line of bullets) {
            const li = document.createElement("li");
            li.textContent = line;
            ul.appendChild(li);
          }
          expandedBox.appendChild(ul);
        }

        if (item.takeaway) {
          const takeP = document.createElement("p");
          takeP.className = "summary-takeaway";
          const strong = document.createElement("strong");
          strong.textContent = "시사점";
          takeP.appendChild(strong);
          takeP.appendChild(document.createTextNode(item.takeaway));
          expandedBox.appendChild(takeP);
        }

        summaryWrap.appendChild(expandedBox);
      }

      bodyDiv.appendChild(summaryWrap);
    }

    const metaDiv = document.createElement("div");
    metaDiv.className = "item-meta";

    const sourceSpan = document.createElement("span");
    sourceSpan.className = "meta-source";
    sourceSpan.textContent = item.source || "출처 미상";
    metaDiv.appendChild(sourceSpan);

    const { timeText } = toKstDateParts(item.published_at);
    if (timeText) {
      metaDiv.appendChild(createMetaSep());
      const timeEl = document.createElement("time");
      timeEl.dateTime = item.published_at;
      timeEl.textContent = timeText;
      metaDiv.appendChild(timeEl);
    }

    if (Array.isArray(item.tags) && item.tags.length > 0) {
      metaDiv.appendChild(createMetaSep());
      const tagsWrap = document.createElement("span");
      tagsWrap.className = "meta-tags";
      for (const tag of item.tags) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "tag-chip";
        chip.textContent = `#${tag}`;
        chip.title = `'${tag}' 태그로 필터링`;
        chip.addEventListener("click", () => {
          state.query = tag;
          els.searchInput.value = tag;
          renderFeed();
          els.searchInput.focus();
        });
        tagsWrap.appendChild(chip);
      }
      metaDiv.appendChild(tagsWrap);
    }

    const actionsWrap = document.createElement("span");
    actionsWrap.className = "meta-actions";

    actionsWrap.appendChild(buildStarRatingElement(item));

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "meta-action-btn";
    if (isExpanded) toggleBtn.classList.add("is-active");
    toggleBtn.setAttribute("aria-expanded", String(isExpanded));
    toggleBtn.textContent = isExpanded ? "요약 접기" : `요약 펼치기 (${bullets.length}줄)`;
    toggleBtn.addEventListener("click", () => toggleItemExpand(item.id));
    actionsWrap.appendChild(toggleBtn);

    const permalinkBtn = document.createElement("button");
    permalinkBtn.type = "button";
    permalinkBtn.className = "meta-action-btn";
    permalinkBtn.textContent = "#링크";
    permalinkBtn.title = "고유 링크 이동 및 복사";
    permalinkBtn.addEventListener("click", () => handlePermalinkCopy(item.id));
    actionsWrap.appendChild(permalinkBtn);

    const readBtn = document.createElement("button");
    readBtn.type = "button";
    readBtn.className = "meta-action-btn";
    readBtn.textContent = isRead ? "읽음 해제" : "읽음";
    readBtn.addEventListener("click", () => markRead(item.id, !isRead));
    actionsWrap.appendChild(readBtn);

    if (state.adminLoggedIn) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "meta-action-btn is-danger";
      delBtn.dataset.adminDelete = item.id;
      delBtn.textContent = "삭제";
      delBtn.title = "관리자 모드: 기사 숨김 처리";
      delBtn.addEventListener("click", () => handleAdminDeleteItem(item.id));
      actionsWrap.appendChild(delBtn);
    }

    const origLink = document.createElement("a");
    origLink.className = "meta-action-link";
    origLink.href = href;
    origLink.target = "_blank";
    origLink.rel = "noopener noreferrer";
    origLink.textContent = "원문 ↗";
    origLink.addEventListener("click", () => markRead(item.id, true));
    actionsWrap.appendChild(origLink);

    metaDiv.appendChild(actionsWrap);
    bodyDiv.appendChild(metaDiv);
    article.appendChild(bodyDiv);

    return article;
  }

  function renderFeed() {
    const filtered = getFilteredItems();
    updateToolbarControls(filtered.length);

    if (filtered.length === 0) {
      els.newsFeed.replaceChildren();
      els.statusBox.hidden = false;
      els.statusBox.replaceChildren();

      const msg = document.createElement("p");
      msg.textContent = state.query
        ? `'${state.query}'에 해당하는 뉴스 항목이 없습니다.`
        : "표시할 뉴스 항목이 없습니다.";
      els.statusBox.appendChild(msg);

      if (state.query || state.activeCategory !== "all") {
        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "text-btn";
        resetBtn.textContent = "필터 초기화";
        resetBtn.addEventListener("click", () => {
          state.query = "";
          state.activeCategory = "all";
          els.searchInput.value = "";
          writeCategoryToUrl("all", false);
          renderAll();
        });
        els.statusBox.appendChild(resetBtn);
      }
      return;
    }

    els.statusBox.hidden = true;

    const groups = new Map();
    for (const item of filtered) {
      const { dateKey, weekday } = toKstDateParts(item.published_at);
      if (!groups.has(dateKey)) {
        groups.set(dateKey, { dateKey, weekday, items: [] });
      }
      groups.get(dateKey).items.push(item);
    }

    const refIso = state.updatedAt || new Date().toISOString();
    const referenceDateKey = toKstDateParts(refIso).dateKey;

    const frag = document.createDocumentFragment();
    let seq = 1;

    for (const group of groups.values()) {
      const section = document.createElement("div");
      section.className = "date-group";

      const heading = document.createElement("h2");
      heading.className = "date-heading";

      const titleSpan = document.createElement("span");
      titleSpan.textContent = formatDateHeading(group.dateKey, group.weekday, referenceDateKey);

      const countSpan = document.createElement("span");
      countSpan.className = "date-heading-count";
      countSpan.textContent = `${group.items.length}건`;

      heading.appendChild(titleSpan);
      heading.appendChild(countSpan);
      section.appendChild(heading);

      for (const item of group.items) {
        section.appendChild(buildNewsItemElement(item, seq));
        seq += 1;
      }

      frag.appendChild(section);
    }

    els.newsFeed.replaceChildren(frag);
  }

  function renderAll() {
    syncAdminIndicators();
    renderCategoryTabs();
    renderFeed();
    if (els.adminModal && !els.adminModal.hidden) {
      renderAdminModalState();
    }
  }

  /* --------------------------------------------------------------------------
   * Admin Mode Logic
   * ----------------------------------------------------------------------- */
  function setFormMsg(el, text, isError) {
    if (!el) return;
    el.textContent = text;
    el.hidden = !text;
    if (isError) {
      el.classList.add("is-error");
    } else {
      el.classList.remove("is-error");
    }
  }

  function openAdminModal() {
    if (!els.adminModal) return;
    els.adminModal.hidden = false;
    setFormMsg(els.adminLoginMsg, "", false);
    setFormMsg(els.adminPwMsg, "", false);
    setFormMsg(els.adminGhMsg, "", false);
    renderAdminModalState();
    if (!state.adminLoggedIn && els.adminPasswordInput) {
      els.adminPasswordInput.value = "";
      els.adminPasswordInput.focus();
    }
  }

  function closeAdminModal() {
    if (els.adminModal) els.adminModal.hidden = true;
  }

  function renderAdminModalState() {
    if (!els.adminLoginForm || !els.adminDashboard) return;
    els.adminLoginForm.hidden = state.adminLoggedIn;
    els.adminDashboard.hidden = !state.adminLoggedIn;

    if (!state.adminLoggedIn) return;

    const pubCount = state.publicHiddenIds.size;
    const locCount = state.localHiddenIds.size;
    els.adminHiddenSummary.textContent = `공용 ${pubCount}건 · 로컬 ${locCount}건`;

    const frag = document.createDocumentFragment();
    const itemById = new Map(state.items.map((it) => [it.id, it]));
    const localIds = Array.from(state.localHiddenIds);

    if (localIds.length === 0) {
      const empty = document.createElement("p");
      empty.className = "muted-small";
      empty.textContent = "이 브라우저에서 숨긴 기사가 없습니다.";
      frag.appendChild(empty);
    } else {
      for (const id of localIds) {
        const row = document.createElement("div");
        row.className = "hidden-row";
        const found = itemById.get(id);
        const titleSpan = document.createElement("span");
        titleSpan.className = "hidden-row-title";
        titleSpan.textContent = found ? `${found.title_ko} (${id})` : `기사 ID: ${id}`;

        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "text-btn";
        restoreBtn.textContent = "복구";
        restoreBtn.addEventListener("click", () => {
          state.localHiddenIds.delete(id);
          saveLocalHiddenIds();
          renderAll();
          showToast("기사를 복구했습니다.");
        });

        row.appendChild(titleSpan);
        row.appendChild(restoreBtn);
        frag.appendChild(row);
      }
    }
    els.adminHiddenList.replaceChildren(frag);

    els.adminGhRepo.value = state.adminGhCfg.repo || "";
    els.adminGhBranch.value = state.adminGhCfg.branch || "main";
    els.adminGhPat.value = state.adminGhCfg.pat || "";
  }

  async function syncHiddenJsonToGitHub() {
    const repo = (state.adminGhCfg.repo || "").trim();
    const branch = (state.adminGhCfg.branch || "main").trim();
    const pat = (state.adminGhCfg.pat || "").trim();
    if (!repo || !pat) {
      setFormMsg(els.adminGhMsg, "repo와 PAT를 먼저 저장하세요.", true);
      return false;
    }

    const apiUrl = `https://api.github.com/repos/${repo}/contents/data/hidden.json`;
    const headers = {
      Authorization: `Bearer ${pat}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    };

    try {
      let existingSha = null;
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
      if (getRes.ok) {
        const meta = await getRes.json();
        existingSha = meta.sha || null;
      }

      const contentText = buildHiddenJsonPayload();
      const bytes = new TextEncoder().encode(contentText);
      let bin = "";
      for (const b of bytes) bin += String.fromCharCode(b);
      const b64 = btoa(bin);

      const body = {
        message: "chore(data): update hidden.json via admin mode",
        content: b64,
        branch,
      };
      if (existingSha) body.sha = existingSha;

      const putRes = await fetch(apiUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify(body),
      });
      if (!putRes.ok) {
        throw new Error(`GitHub API HTTP ${putRes.status}`);
      }
      for (const id of state.localHiddenIds) state.publicHiddenIds.add(id);
      setFormMsg(els.adminGhMsg, "data/hidden.json 커밋 완료 (Pages 재배포 후 공용 반영).", false);
      showToast("data/hidden.json 원격 커밋 완료");
      return true;
    } catch (err) {
      setFormMsg(els.adminGhMsg, `원격 커밋 실패 (로컬 숨김은 유지됨): ${err.message}`, true);
      return false;
    }
  }

  function handleAdminDeleteItem(itemId) {
    state.localHiddenIds.add(itemId);
    saveLocalHiddenIds();
    renderAll();
    if (state.adminGhCfg.pat && state.adminGhCfg.repo) {
      showToast("기사를 숨겼습니다. GitHub 영구 반영 시도 중…");
      syncHiddenJsonToGitHub();
    } else {
      showToast("기사를 숨겼습니다 (관리자 패널에서 복구·내보내기 가능).");
    }
  }

  /* --------------------------------------------------------------------------
   * User Interactions
   * ----------------------------------------------------------------------- */
  function toggleItemExpand(itemId) {
    if (state.expandAll) {
      state.expandAll = false;
      try {
        localStorage.setItem(STORAGE_EXPAND_ALL, "0");
      } catch (_) {}
      state.expandedIds = new Set(state.items.map((i) => i.id));
      state.expandedIds.delete(itemId);
    } else if (state.expandedIds.has(itemId)) {
      state.expandedIds.delete(itemId);
    } else {
      state.expandedIds.add(itemId);
    }
    renderFeed();
  }

  function toggleAllSummaries() {
    state.expandAll = !state.expandAll;
    state.expandedIds.clear();
    try {
      localStorage.setItem(STORAGE_EXPAND_ALL, state.expandAll ? "1" : "0");
    } catch (_) {}
    renderFeed();
  }

  function markRead(itemId, isRead) {
    if (isRead) state.readIds.add(itemId);
    else state.readIds.delete(itemId);
    saveReadIds();
    renderFeed();
  }

  function handlePermalinkCopy(itemId) {
    const url = new URL(window.location.href);
    url.hash = `item-${itemId}`;
    window.history.replaceState(window.history.state, "", url.toString());
    focusPermalinkItem(itemId, true);

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(url.toString())
        .then(() => showToast("고유 링크(#item)를 클립보드에 복사했습니다."))
        .catch(() => showToast("고유 링크(#item)로 이동했습니다."));
    } else {
      showToast("고유 링크(#item)로 이동했습니다.");
    }
  }

  function bindEvents() {
    els.themeToggle.addEventListener("click", toggleTheme);

    els.brandHome.addEventListener("click", (e) => {
      e.preventDefault();
      state.activeCategory = "all";
      state.query = "";
      state.highlightedId = null;
      els.searchInput.value = "";
      const url = new URL(window.location.href);
      url.searchParams.delete("cat");
      url.hash = "";
      window.history.pushState({ cat: "all" }, "", url.toString());
      renderAll();
    });

    els.searchInput.addEventListener("input", (e) => {
      state.query = e.target.value;
      renderFeed();
    });

    els.searchClear.addEventListener("click", () => {
      state.query = "";
      els.searchInput.value = "";
      renderFeed();
      els.searchInput.focus();
    });

    els.toggleAllBtn.addEventListener("click", toggleAllSummaries);

    els.clearReadBtn.addEventListener("click", () => {
      state.readIds.clear();
      saveReadIds();
      renderFeed();
      showToast("읽음 표시를 초기화했습니다.");
    });

    // Admin events
    if (els.adminOpenBtn) els.adminOpenBtn.addEventListener("click", openAdminModal);
    if (els.adminCloseBtn) els.adminCloseBtn.addEventListener("click", closeAdminModal);
    if (els.adminModal) {
      els.adminModal.addEventListener("click", (e) => {
        if (e.target === els.adminModal) closeAdminModal();
      });
    }

    if (els.adminLoginForm) {
      els.adminLoginForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const entered = els.adminPasswordInput.value;
        if (sha256Hex(entered) === getStoredAdminPwHash()) {
          state.adminLoggedIn = true;
          try {
            localStorage.setItem(STORAGE_ADMIN_SESSION, "1");
          } catch (_) {}
          setFormMsg(els.adminLoginMsg, "", false);
          renderAll();
          showToast("관리자 모드로 로그인했습니다.");
        } else {
          setFormMsg(els.adminLoginMsg, "비밀번호가 일치하지 않습니다.", true);
        }
      });
    }

    if (els.adminLogoutBtn) {
      els.adminLogoutBtn.addEventListener("click", () => {
        state.adminLoggedIn = false;
        try {
          localStorage.setItem(STORAGE_ADMIN_SESSION, "0");
        } catch (_) {}
        renderAll();
        showToast("관리자 모드에서 로그아웃했습니다.");
      });
    }

    if (els.adminPwChangeForm) {
      els.adminPwChangeForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const cur = els.adminPwCurrent.value;
        const nxt = els.adminPwNext.value;
        const cfm = els.adminPwConfirm.value;
        if (sha256Hex(cur) !== getStoredAdminPwHash()) {
          setFormMsg(els.adminPwMsg, "현재 비밀번호가 올바르지 않습니다.", true);
          return;
        }
        if (nxt.length < 4) {
          setFormMsg(els.adminPwMsg, "새 비밀번호는 4자 이상이어야 합니다.", true);
          return;
        }
        if (nxt !== cfm) {
          setFormMsg(els.adminPwMsg, "새 비밀번호 확인이 일치하지 않습니다.", true);
          return;
        }
        try {
          localStorage.setItem(STORAGE_ADMIN_PW_HASH, sha256Hex(nxt));
        } catch (_) {}
        els.adminPwCurrent.value = "";
        els.adminPwNext.value = "";
        els.adminPwConfirm.value = "";
        setFormMsg(els.adminPwMsg, "비밀번호를 변경했습니다.", false);
        showToast("관리자 비밀번호를 변경했습니다.");
      });
    }

    if (els.adminExportHiddenBtn) {
      els.adminExportHiddenBtn.addEventListener("click", () => {
        const payload = buildHiddenJsonPayload();
        const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = "hidden.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 500);
        showToast("hidden.json 파일을 내보냈습니다.");
      });
    }

    if (els.adminCopyHiddenBtn) {
      els.adminCopyHiddenBtn.addEventListener("click", () => {
        const payload = buildHiddenJsonPayload();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard
            .writeText(payload)
            .then(() => showToast("hidden.json 내용을 클립보드에 복사했습니다."))
            .catch(() => showToast("클립보드 복사에 실패했습니다."));
        }
      });
    }

    if (els.adminRestoreAllBtn) {
      els.adminRestoreAllBtn.addEventListener("click", () => {
        state.localHiddenIds.clear();
        saveLocalHiddenIds();
        renderAll();
        showToast("로컬 숨김 기사를 모두 복구했습니다.");
      });
    }

    if (els.adminGhForm) {
      els.adminGhForm.addEventListener("submit", (e) => {
        e.preventDefault();
        state.adminGhCfg = {
          repo: els.adminGhRepo.value.trim() || "ygSonnnn/ai-news-board",
          branch: els.adminGhBranch.value.trim() || "main",
          pat: els.adminGhPat.value.trim(),
        };
        try {
          localStorage.setItem(STORAGE_ADMIN_GH_CFG, JSON.stringify(state.adminGhCfg));
        } catch (_) {}
        if (state.adminGhCfg.pat) {
          setFormMsg(els.adminGhMsg, "GitHub 계정 확인 중…", false);
          verifyGitHubPatUser(true);
        } else {
          state.ghUser = null;
          state.ghRepoCache = null;
          syncGhUserBadge();
          setFormMsg(els.adminGhMsg, "PAT가 비어 있어 계정을 해제했습니다.", false);
          renderFeed();
        }
      });
    }

    if (els.adminGhSyncBtn) {
      els.adminGhSyncBtn.addEventListener("click", () => {
        syncHiddenJsonToGitHub();
      });
    }

    if (els.adminGhClearBtn) {
      els.adminGhClearBtn.addEventListener("click", () => {
        state.adminGhCfg = { repo: "ygSonnnn/ai-news-board", branch: "main", pat: "" };
        state.ghUser = null;
        state.ghRepoCache = null;
        try {
          localStorage.removeItem(STORAGE_ADMIN_GH_CFG);
        } catch (_) {}
        syncGhUserBadge();
        renderAdminModalState();
        renderFeed();
        setFormMsg(els.adminGhMsg, "저장된 PAT 설정을 삭제했습니다.", false);
      });
    }

    window.addEventListener("popstate", () => {
      state.activeCategory = readCategoryFromUrl();
      renderAll();
      const hashId = extractHashItemId();
      if (hashId) focusPermalinkItem(hashId, true);
    });

    window.addEventListener("hashchange", () => {
      const hashId = extractHashItemId();
      if (hashId) {
        focusPermalinkItem(hashId, true);
      } else {
        state.highlightedId = null;
        renderFeed();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && els.adminModal && !els.adminModal.hidden) {
        closeAdminModal();
        return;
      }
      if (
        e.key === "/" &&
        document.activeElement !== els.searchInput &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const tag = (document.activeElement && document.activeElement.tagName) || "";
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          e.preventDefault();
          els.searchInput.focus();
        }
      } else if (e.key === "Escape" && document.activeElement === els.searchInput) {
        if (state.query) {
          state.query = "";
          els.searchInput.value = "";
          renderFeed();
        } else {
          els.searchInput.blur();
        }
      }
    });
  }

  /* --------------------------------------------------------------------------
   * Bootstrap
   * ----------------------------------------------------------------------- */
  async function init() {
    syncThemeButton();
    loadLocalPreferences();
    bindEvents();

    els.statusBox.hidden = false;
    els.statusBox.textContent = "뉴스 요약을 불러오는 중…";

    try {
      const [latestData, sourcesData, hiddenData, ratingsData] = await Promise.all([
        fetchLatestData(),
        fetchJsonOptional("sources.json"),
        fetchJsonOptional("hidden.json"),
        fetchJsonOptional("ratings.json"),
      ]);

      state.isSample = Boolean(latestData.is_sample);
      state.updatedAt = latestData.updated_at || null;
      state.items = latestData.items
        .slice()
        .sort(
          (a, b) => new Date(b.published_at || 0).getTime() - new Date(a.published_at || 0).getTime()
        );

      state.publicHiddenIds = new Set();
      if (hiddenData && Array.isArray(hiddenData.hidden_ids)) {
        for (const id of hiddenData.hidden_ids) {
          if (typeof id === "string" && id.trim()) state.publicHiddenIds.add(id.trim());
        }
      }

      if (ratingsData && typeof ratingsData === "object") {
        if (Array.isArray(ratingsData.allowed_authors) && ratingsData.allowed_authors.length > 0) {
          state.ratingAllowedAuthors = ratingsData.allowed_authors.map(String);
        }
        if (ratingsData.discussion_category) {
          state.ratingDiscussionCategory = String(ratingsData.discussion_category);
        }
        if (ratingsData.ratings && typeof ratingsData.ratings === "object") {
          state.ratingsMap = { ...ratingsData.ratings };
        }
      }

      applyDynamicCategories(sourcesData, state.items);
      state.activeCategory = readCategoryFromUrl();

      els.updatedAt.textContent = formatUpdatedAt(state.updatedAt) || "갱신 시각 없음";
      els.sampleBadge.hidden = !state.isSample;
      els.sampleBanner.hidden = !state.isSample;

      renderAll();

      if (state.adminGhCfg.pat) {
        verifyGitHubPatUser(false);
      }

      const hashId = extractHashItemId();
      if (hashId) focusPermalinkItem(hashId, true);
    } catch (err) {
      els.statusBox.hidden = false;
      els.statusBox.replaceChildren();
      const p = document.createElement("p");
      p.textContent = `데이터를 불러오지 못했습니다: ${err.message}`;
      els.statusBox.appendChild(p);

      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "text-btn";
      retryBtn.textContent = "다시 시도";
      retryBtn.addEventListener("click", init);
      els.statusBox.appendChild(retryBtn);
    }
  }

  init();
})();
