/* AI News Board — Zero-build Vanilla JS Frontend */
(function () {
  "use strict";

  const CATEGORIES = [
    { key: "all", label: "전체", shortLabel: "전체" },
    { key: "web-ai", label: "웹개발 × AI", shortLabel: "웹×AI" },
    { key: "streaming", label: "스트리밍 플랫폼", shortLabel: "스트리밍" },
    { key: "vtuber-mcn", label: "버튜버 MCN", shortLabel: "버튜버 MCN" },
    { key: "ai-bigtech", label: "AI 대기업", shortLabel: "AI 빅테크" },
  ];

  const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
  const VALID_CAT_KEYS = new Set(CATEGORIES.map((c) => c.key));

  const STORAGE_THEME = "ainews:theme";
  const STORAGE_READ = "ainews:read_ids";
  const STORAGE_EXPAND_ALL = "ainews:expand_all";

  const state = {
    items: [],
    isSample: false,
    updatedAt: null,
    activeCategory: "all",
    query: "",
    expandAll: false,
    expandedIds: new Set(),
    readIds: new Set(),
    highlightedId: null,
  };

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
  };

  let toastTimer = null;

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
    } catch (_) {
      // Ignore storage failures (private browsing etc.)
    }
  }

  function saveReadIds() {
    try {
      const arr = Array.from(state.readIds).slice(-500);
      localStorage.setItem(STORAGE_READ, JSON.stringify(arr));
    } catch (_) {
      // Ignore storage failures
    }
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
    } catch (_) {
      // Ignore storage failures
    }
    syncThemeButton();
  }

  function showToast(message) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2200);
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
    } catch (_) {
      // Fall through
    }
    return "#";
  }

  function extractDomain(rawUrl) {
    try {
      const hostname = new URL(String(rawUrl || "")).hostname;
      return hostname.replace(/^www\./i, "");
    } catch (_) {
      return "";
    }
  }

  function toKstDateParts(isoString) {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) {
      return { dateKey: "날짜 미상", timeText: "", weekday: "" };
    }
    // Format explicitly in Asia/Seoul (KST)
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
    const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
    const timeText = `${parts.hour}:${parts.minute} KST`;
    return { dateKey, timeText, weekday: parts.weekday || "" };
  }

  function formatDateHeading(dateKey, weekday, referenceDateKey) {
    if (dateKey === "날짜 미상") return dateKey;
    const todayKey = referenceDateKey;
    if (dateKey === todayKey) {
      return `오늘 · ${dateKey} (${weekday})`;
    }
    // Check yesterday relative to referenceDateKey
    const ref = new Date(`${todayKey}T00:00:00+09:00`);
    const target = new Date(`${dateKey}T00:00:00+09:00`);
    const diffDays = Math.round((ref.getTime() - target.getTime()) / 86400000);
    if (diffDays === 1) {
      return `어제 · ${dateKey} (${weekday})`;
    }
    return `${dateKey} (${weekday})`;
  }

  function formatUpdatedAt(isoString) {
    if (!isoString) return "";
    const { dateKey, timeText } = toKstDateParts(isoString);
    if (dateKey === "날짜 미상") return "";
    return `갱신 ${dateKey} ${timeText}`;
  }

  /* --------------------------------------------------------------------------
   * Data Fetching (Platform-Neutral: supports /web/ local dev & root deploy)
   * ----------------------------------------------------------------------- */
  function getDataCandidatePaths() {
    const path = window.location.pathname || "";
    if (/\/web(\/|$)/.test(path)) {
      return ["../data/latest.json", "./data/latest.json"];
    }
    return ["./data/latest.json", "../data/latest.json"];
  }

  async function fetchLatestData() {
    const candidates = getDataCandidatePaths();
    let lastError = null;
    for (const url of candidates) {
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

  /* --------------------------------------------------------------------------
   * URL Query (?cat=) & Permalink (#item-<id>) Synchronization
   * ----------------------------------------------------------------------- */
  function readCategoryFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const cat = params.get("cat");
    return cat && VALID_CAT_KEYS.has(cat) ? cat : "all";
  }

  function writeCategoryToUrl(catKey, replace) {
    const url = new URL(window.location.href);
    if (catKey === "all") {
      url.searchParams.delete("cat");
    } else {
      url.searchParams.set("cat", catKey);
    }
    const method = replace ? "replaceState" : "pushState";
    window.history[method]({ cat: catKey }, "", url.toString());
  }

  function extractHashItemId() {
    const hash = window.location.hash || "";
    const match = /^#item-([a-zA-Z0-9_-]+)$/.exec(hash);
    return match ? match[1] : null;
  }

  function focusPermalinkItem(itemId, shouldScroll) {
    if (!itemId) return;
    const targetItem = state.items.find((it) => it.id === itemId);
    if (!targetItem) return;

    // Ensure target item is visible even if filtered out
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
        if (node) {
          node.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }
  }

  /* --------------------------------------------------------------------------
   * Filtering & Grouping
   * ----------------------------------------------------------------------- */
  function getCategoryCounts() {
    const counts = { all: state.items.length };
    for (const cat of CATEGORIES) {
      if (cat.key !== "all") counts[cat.key] = 0;
    }
    for (const item of state.items) {
      if (Object.prototype.hasOwnProperty.call(counts, item.category)) {
        counts[item.category] += 1;
      }
    }
    return counts;
  }

  function getFilteredItems() {
    const q = state.query.trim().toLowerCase();
    return state.items.filter((item) => {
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
   * Rendering (DOM-safe, no untrusted innerHTML)
   * ----------------------------------------------------------------------- */
  function renderCategoryTabs() {
    const counts = getCategoryCounts();
    const frag = document.createDocumentFragment();

    for (const cat of CATEGORIES) {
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
    const totalInCat =
      state.activeCategory === "all"
        ? state.items.length
        : state.items.filter((i) => i.category === state.activeCategory).length;

    if (state.query.trim()) {
      els.resultCount.textContent = `검색 ${filteredLength} / ${totalInCat}건`;
    } else {
      els.resultCount.textContent = `총 ${filteredLength}건`;
    }

    els.toggleAllBtn.textContent = state.expandAll ? "전체 접기" : "전체 펼치기";
    els.toggleAllBtn.setAttribute("aria-pressed", String(state.expandAll));

    els.clearReadBtn.hidden = state.readIds.size === 0;
    els.searchClear.hidden = state.query.length === 0;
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

    // 1. Sequence index
    const idxDiv = document.createElement("div");
    idxDiv.className = "item-index";
    idxDiv.textContent = `${seqNumber}.`;
    article.appendChild(idxDiv);

    // 2. Main content column
    const bodyDiv = document.createElement("div");
    bodyDiv.className = "item-body";

    // Row 1: Category badge + Title + Domain + Lang
    const headerDiv = document.createElement("div");
    headerDiv.className = "item-header";

    const catInfo = CATEGORY_MAP[item.category] || { shortLabel: item.category };
    const badge = document.createElement("span");
    badge.className = `cat-badge cat-badge--${item.category}`;
    badge.textContent = catInfo.shortLabel;
    headerDiv.appendChild(badge);

    const href = safeUrl(item.url);
    const titleLink = document.createElement("a");
    titleLink.className = "item-title-link";
    titleLink.href = href;
    titleLink.target = "_blank";
    titleLink.rel = "noopener noreferrer";
    titleLink.textContent = item.title_ko || item.title_orig || "(제목 없음)";
    titleLink.addEventListener("click", () => {
      markRead(item.id, true);
    });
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

    // Row 2: Summary (collapsed preview vs expanded bullets + takeaway)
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

    // Row 3: Metadata + Tags + Actions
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

    // Expand / Collapse button
    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "meta-action-btn";
    if (isExpanded) toggleBtn.classList.add("is-active");
    toggleBtn.setAttribute("aria-expanded", String(isExpanded));
    toggleBtn.textContent = isExpanded ? "요약 접기" : `요약 펼치기 (${bullets.length}줄)`;
    toggleBtn.addEventListener("click", () => toggleItemExpand(item.id));
    actionsWrap.appendChild(toggleBtn);

    // Permalink button
    const permalinkBtn = document.createElement("button");
    permalinkBtn.type = "button";
    permalinkBtn.className = "meta-action-btn";
    permalinkBtn.textContent = "#링크";
    permalinkBtn.title = "고유 링크 이동 및 복사";
    permalinkBtn.addEventListener("click", () => handlePermalinkCopy(item.id));
    actionsWrap.appendChild(permalinkBtn);

    // Read toggle button
    const readBtn = document.createElement("button");
    readBtn.type = "button";
    readBtn.className = "meta-action-btn";
    readBtn.textContent = isRead ? "읽음 해제" : "읽음";
    readBtn.addEventListener("click", () => markRead(item.id, !isRead));
    actionsWrap.appendChild(readBtn);

    // External link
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

  function createMetaSep() {
    const sep = document.createElement("span");
    sep.className = "meta-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "·";
    return sep;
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

    // Group by KST date (YYYY-MM-DD)
    const groups = new Map();
    for (const item of filtered) {
      const { dateKey, weekday } = toKstDateParts(item.published_at);
      if (!groups.has(dateKey)) {
        groups.set(dateKey, { dateKey, weekday, items: [] });
      }
      groups.get(dateKey).items.push(item);
    }

    // Reference date for "오늘 / 어제": use latest data's updated_at or current local KST date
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
    renderCategoryTabs();
    renderFeed();
  }

  /* --------------------------------------------------------------------------
   * User Interactions
   * ----------------------------------------------------------------------- */
  function toggleItemExpand(itemId) {
    if (state.expandAll) {
      // Transition from expandAll to individual control keeping others expanded except clicked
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
    if (isRead) {
      state.readIds.add(itemId);
    } else {
      state.readIds.delete(itemId);
    }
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
      if (e.key === "/" && document.activeElement !== els.searchInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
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
    state.activeCategory = readCategoryFromUrl();

    els.statusBox.hidden = false;
    els.statusBox.textContent = "뉴스 요약을 불러오는 중…";

    try {
      const data = await fetchLatestData();
      state.isSample = Boolean(data.is_sample);
      state.updatedAt = data.updated_at || null;
      state.items = data.items
        .slice()
        .sort((a, b) => new Date(b.published_at || 0).getTime() - new Date(a.published_at || 0).getTime());

      els.updatedAt.textContent = formatUpdatedAt(state.updatedAt) || "갱신 시각 없음";
      els.sampleBadge.hidden = !state.isSample;
      els.sampleBanner.hidden = !state.isSample;

      renderAll();

      const hashId = extractHashItemId();
      if (hashId) {
        focusPermalinkItem(hashId, true);
      }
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
