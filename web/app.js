/* AI News Board — Zero-build Vanilla JS Frontend (Dynamic Categories + Admin Mode) */
(function () {
  "use strict";

  const FALLBACK_CATEGORIES = [
    { key: "web-ai", label: "웹개발 × AI", shortLabel: "웹×AI" },
    { key: "streaming", label: "스트리밍 플랫폼", shortLabel: "스트리밍" },
    { key: "vtuber-mcn", label: "버튜버 MCN", shortLabel: "버튜버 MCN" },
    { key: "ai-bigtech", label: "AI 대기업", shortLabel: "AI 빅테크" },
    { key: "kr-tech", label: "국내 기술", shortLabel: "국내기술" },
    { key: "jp-tech", label: "일본 기술", shortLabel: "일본기술" },
    { key: "geeknews", label: "긱뉴스", shortLabel: "긱뉴스" },
  ];

  const BUILTIN_BADGE_KEYS = new Set(["web-ai", "streaming", "vtuber-mcn", "ai-bigtech", "kr-tech", "jp-tech", "geeknews"]);

  const STORAGE_THEME = "ainews:theme";
  const STORAGE_READ = "ainews:read_ids";
  const STORAGE_EXPAND_ALL = "ainews:expand_all";
  const STORAGE_ADMIN_HIDDEN = "ainews:admin_hidden_ids";
  const STORAGE_ADMIN_GH_CFG = "ainews:admin_gh_cfg";
  const LEGACY_STORAGE_KEYS = ["ainews:admin_pw_hash", "ainews:admin_session"];
  const DEFAULT_GH_REPO = "ygSonnnn/ai-news-board";
  const DEFAULT_GH_BRANCH = "main";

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
    adminRemember: true,
    adminGhCfg: { repo: DEFAULT_GH_REPO, branch: DEFAULT_GH_BRANCH, pat: "" },
    // A-2 Public Ratings & GitHub User State
    ratingsMap: {},
    ratingAllowedAuthors: ["ygSonnnn"],
    ratingDiscussionCategory: "Ratings",
    ratingFallbackCategory: "General",
    savingRatingIds: new Set(),
    ghUser: null, // { login: string, whitelisted: boolean, canPush: boolean } | null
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
    // Admin elements (PAT-only authentication)
    adminOpenBtn: document.getElementById("admin-open-btn"),
    adminBtnLabel: document.getElementById("admin-btn-label"),
    adminModal: document.getElementById("admin-modal"),
    adminCloseBtn: document.getElementById("admin-close-btn"),
    adminLoginForm: document.getElementById("admin-login-form"),
    adminPatInput: document.getElementById("admin-pat-input"),
    adminLoginSubmitBtn: document.getElementById("admin-login-submit-btn"),
    adminRememberPat: document.getElementById("admin-remember-pat"),
    adminGhRepo: document.getElementById("admin-gh-repo"),
    adminGhBranch: document.getElementById("admin-gh-branch"),
    adminLoginMsg: document.getElementById("admin-login-msg"),
    adminDashboard: document.getElementById("admin-dashboard"),
    adminAuthBadge: document.getElementById("admin-auth-badge"),
    adminStorageHint: document.getElementById("admin-storage-hint"),
    adminLogoutBtn: document.getElementById("admin-logout-btn"),
    adminGhUserStatus: document.getElementById("admin-gh-user-status"),
    adminHiddenSummary: document.getElementById("admin-hidden-summary"),
    adminHiddenList: document.getElementById("admin-hidden-list"),
    adminGhSyncBtn: document.getElementById("admin-gh-sync-btn"),
    adminExportHiddenBtn: document.getElementById("admin-export-hidden-btn"),
    adminCopyHiddenBtn: document.getElementById("admin-copy-hidden-btn"),
    adminRestoreAllBtn: document.getElementById("admin-restore-all-btn"),
    adminGhMsg: document.getElementById("admin-gh-msg"),
  };

  let toastTimer = null;

  /* --------------------------------------------------------------------------
   * Storage & Theme Helpers
   * ----------------------------------------------------------------------- */
  function saveAdminGhCfg(cfg, remember) {
    try {
      const serialized = JSON.stringify(cfg);
      if (remember) {
        localStorage.setItem(STORAGE_ADMIN_GH_CFG, serialized);
        sessionStorage.removeItem(STORAGE_ADMIN_GH_CFG);
      } else {
        sessionStorage.setItem(STORAGE_ADMIN_GH_CFG, serialized);
        localStorage.removeItem(STORAGE_ADMIN_GH_CFG);
      }
    } catch (_) {}
  }

  function clearAdminGhCfg() {
    try {
      localStorage.removeItem(STORAGE_ADMIN_GH_CFG);
      sessionStorage.removeItem(STORAGE_ADMIN_GH_CFG);
      for (const k of LEGACY_STORAGE_KEYS) localStorage.removeItem(k);
    } catch (_) {}
  }

  function loadLocalPreferences() {
    try {
      // Clean up legacy password-based admin keys
      for (const k of LEGACY_STORAGE_KEYS) {
        localStorage.removeItem(k);
      }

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

      const rawSessionGh = sessionStorage.getItem(STORAGE_ADMIN_GH_CFG);
      const rawLocalGh = localStorage.getItem(STORAGE_ADMIN_GH_CFG);
      const rawGh = rawSessionGh || rawLocalGh;
      state.adminRemember = !rawSessionGh;
      if (rawGh) {
        const parsedGh = JSON.parse(rawGh);
        if (parsedGh && typeof parsedGh === "object") {
          state.adminGhCfg = {
            repo: String(parsedGh.repo || DEFAULT_GH_REPO),
            branch: String(parsedGh.branch || DEFAULT_GH_BRANCH),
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
      if (state.ghUser && state.ghUser.login && state.adminLoggedIn) {
        els.ghUserBadge.hidden = false;
        els.ghUserBadge.textContent = `@${state.ghUser.login} ★`;
        els.ghUserBadge.title = state.ghUser.canPush
          ? `관리자 @${state.ghUser.login} 인증됨 (별점 쓰기 · 영구 숨김 커밋 가능)`
          : `관리자 @${state.ghUser.login} 인증됨 (별점 쓰기 가능 · 저장소 Contents 쓰기 권한 확인 필요)`;
        els.ghUserBadge.classList.add("is-whitelisted");
      } else {
        els.ghUserBadge.hidden = true;
        els.ghUserBadge.classList.remove("is-whitelisted");
      }
    }
    if (els.adminAuthBadge) {
      els.adminAuthBadge.textContent =
        state.ghUser && state.ghUser.login ? `@${state.ghUser.login} 인증됨` : "인증됨";
    }
    if (els.adminStorageHint) {
      els.adminStorageHint.textContent = state.adminRemember
        ? "이 브라우저에 유지됨"
        : "현재 탭에서만 유지";
    }
    if (els.adminGhUserStatus) {
      if (state.ghUser && state.ghUser.login && state.adminLoggedIn) {
        const repoLabel = `${state.adminGhCfg.repo}@${state.adminGhCfg.branch}`;
        els.adminGhUserStatus.textContent = state.ghUser.canPush
          ? `대상 저장소: ${repoLabel} · 별점 쓰기 및 hidden.json 원격 커밋 가능`
          : `대상 저장소: ${repoLabel} · 별점 쓰기 가능 (Contents 쓰기 권한 미포함 시 원격 커밋 불가)`;
      } else {
        els.adminGhUserStatus.textContent = "GitHub PAT 미인증 (읽기 전용)";
      }
    }
  }

  async function verifyGitHubPatUser(options) {
    const opts = options && typeof options === "object" ? options : {};
    const showFeedback = Boolean(opts.showFeedback);
    const candidate = opts.candidate || null;
    const remember = typeof opts.remember === "boolean" ? opts.remember : state.adminRemember;

    const repo = String((candidate ? candidate.repo : state.adminGhCfg.repo) || DEFAULT_GH_REPO).trim();
    const branch = String((candidate ? candidate.branch : state.adminGhCfg.branch) || DEFAULT_GH_BRANCH).trim();
    const pat = String((candidate ? candidate.pat : state.adminGhCfg.pat) || "").trim();

    if (!pat) {
      state.ghUser = null;
      state.ghRepoCache = null;
      state.adminLoggedIn = false;
      syncAdminIndicators();
      if (showFeedback) {
        setFormMsg(els.adminLoginMsg, "GitHub PAT를 입력하세요.", true);
      }
      return null;
    }

    if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
      if (showFeedback) {
        setFormMsg(els.adminLoginMsg, "저장소 형식이 올바르지 않습니다 (owner/repo).", true);
      }
      return null;
    }

    const headers = {
      Authorization: `Bearer ${pat}`,
      Accept: "application/vnd.github+json",
    };

    try {
      const userRes = await fetch("https://api.github.com/user", { headers });
      if (!userRes.ok) {
        throw new Error(
          userRes.status === 401
            ? "유효하지 않거나 만료된 GitHub PAT입니다 (HTTP 401)."
            : `GitHub 계정 확인 실패 (HTTP ${userRes.status})`
        );
      }
      const user = await userRes.json();
      const login = String((user && user.login) || "").trim();
      if (!login) throw new Error("GitHub 사용자 계정을 확인할 수 없습니다.");

      if (!isWhitelistedLogin(login)) {
        throw new Error(`@${login} 계정은 관리자 화이트리스트에 포함되어 있지 않습니다.`);
      }

      let canPush = false;
      try {
        const repoRes = await fetch(`https://api.github.com/repos/${repo}`, { headers });
        if (!repoRes.ok) {
          throw new Error(`저장소(${repo}) 조회 실패 (HTTP ${repoRes.status})`);
        }
        const repoInfo = await repoRes.json();
        const perms = (repoInfo && repoInfo.permissions) || {};
        canPush = Boolean(perms.push || perms.admin || perms.maintain);
      } catch (repoErr) {
        if (candidate) throw repoErr;
      }

      state.adminGhCfg = { repo, branch, pat };
      state.adminRemember = remember;
      state.ghUser = { login, whitelisted: true, canPush };
      state.adminLoggedIn = true;
      state.ghRepoCache = null;

      if (candidate) {
        saveAdminGhCfg(state.adminGhCfg, remember);
      }

      if (showFeedback) {
        setFormMsg(els.adminLoginMsg, "", false);
        showToast(`@${login} 관리자 모드로 로그인했습니다.`);
      }
      renderAll();
      return state.ghUser;
    } catch (err) {
      state.ghUser = null;
      state.ghRepoCache = null;
      state.adminLoggedIn = false;
      if (showFeedback) {
        setFormMsg(els.adminLoginMsg, err.message || "PAT 인증에 실패했습니다.", true);
      }
      renderAll();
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
    setFormMsg(els.adminGhMsg, "", false);
    renderAdminModalState();
    if (!state.adminLoggedIn && els.adminPatInput) {
      els.adminPatInput.value = "";
      els.adminPatInput.focus();
    }
  }

  function closeAdminModal() {
    if (els.adminModal) els.adminModal.hidden = true;
  }

  function renderAdminModalState() {
    if (!els.adminLoginForm || !els.adminDashboard) return;
    els.adminLoginForm.hidden = state.adminLoggedIn;
    els.adminDashboard.hidden = !state.adminLoggedIn;
    syncGhUserBadge();

    if (!state.adminLoggedIn) {
      if (els.adminGhRepo) els.adminGhRepo.value = state.adminGhCfg.repo || DEFAULT_GH_REPO;
      if (els.adminGhBranch) els.adminGhBranch.value = state.adminGhCfg.branch || DEFAULT_GH_BRANCH;
      if (els.adminRememberPat) els.adminRememberPat.checked = Boolean(state.adminRemember);
      return;
    }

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
      els.adminLoginForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const pat = (els.adminPatInput ? els.adminPatInput.value : "").trim();
        const repo = (els.adminGhRepo ? els.adminGhRepo.value : "").trim() || DEFAULT_GH_REPO;
        const branch = (els.adminGhBranch ? els.adminGhBranch.value : "").trim() || DEFAULT_GH_BRANCH;
        const remember = els.adminRememberPat ? Boolean(els.adminRememberPat.checked) : true;

        if (!pat) {
          setFormMsg(els.adminLoginMsg, "GitHub PAT를 입력하세요.", true);
          return;
        }

        if (els.adminLoginSubmitBtn) {
          els.adminLoginSubmitBtn.disabled = true;
          els.adminLoginSubmitBtn.textContent = "확인 중…";
        }
        setFormMsg(els.adminLoginMsg, "GitHub 계정 및 화이트리스트 확인 중…", false);

        try {
          const verified = await verifyGitHubPatUser({
            showFeedback: true,
            candidate: { repo, branch, pat },
            remember,
          });
          if (verified && els.adminPatInput) {
            els.adminPatInput.value = "";
          }
        } finally {
          if (els.adminLoginSubmitBtn) {
            els.adminLoginSubmitBtn.disabled = false;
            els.adminLoginSubmitBtn.textContent = "로그인";
          }
        }
      });
    }

    if (els.adminLogoutBtn) {
      els.adminLogoutBtn.addEventListener("click", () => {
        state.adminLoggedIn = false;
        state.ghUser = null;
        state.ghRepoCache = null;
        state.adminGhCfg = {
          repo: state.adminGhCfg.repo || DEFAULT_GH_REPO,
          branch: state.adminGhCfg.branch || DEFAULT_GH_BRANCH,
          pat: "",
        };
        clearAdminGhCfg();
        setFormMsg(els.adminGhMsg, "", false);
        renderAll();
        showToast("관리자 모드에서 로그아웃하고 PAT를 삭제했습니다.");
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

    if (els.adminGhSyncBtn) {
      els.adminGhSyncBtn.addEventListener("click", () => {
        syncHiddenJsonToGitHub();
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
        verifyGitHubPatUser({ showFeedback: false });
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
