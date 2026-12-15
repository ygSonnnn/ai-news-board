/* AI News Board — Sources Catalog View (web/sources.js) */
(function () {
  "use strict";

  const STORAGE_THEME = "ainews:theme";
  const BUILTIN_BADGE_KEYS = new Set(["web-ai", "streaming", "vtuber-mcn", "ai-bigtech", "kr-tech", "jp-tech", "geeknews"]);

  const TYPE_LABELS = {
    rss: "RSS",
    atom: "Atom",
    google_news_rss: "Google News",
  };

  const STATUS_LABELS = {
    ok: "정상",
    error: "오류",
    disabled: "비활성",
    idle: "대기",
  };

  const state = {
    catalog: null,
    activeCategory: "all",
    query: "",
  };

  const els = {
    tabs: document.getElementById("source-category-tabs"),
    summaryBar: document.getElementById("sources-summary-bar"),
    searchInput: document.getElementById("source-search-input"),
    searchClear: document.getElementById("source-search-clear"),
    resultCount: document.getElementById("source-result-count"),
    statusBox: document.getElementById("sources-status-box"),
    container: document.getElementById("sources-container"),
    updatedAt: document.getElementById("sources-updated-at"),
    themeToggle: document.getElementById("theme-toggle"),
    themeIcon: document.getElementById("theme-icon"),
    themeLabel: document.getElementById("theme-label"),
  };

  function syncThemeButton() {
    const isDark = document.documentElement.dataset.theme === "dark";
    els.themeIcon.textContent = isDark ? "☀️" : "🌙";
    els.themeLabel.textContent = isDark ? "라이트" : "다크";
  }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(STORAGE_THEME, next);
    } catch (_) {}
    syncThemeButton();
  }

  function safeUrl(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || ""));
      if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
    } catch (_) {}
    return "#";
  }

  function badgeClassForCategory(catKey) {
    if (BUILTIN_BADGE_KEYS.has(catKey)) return `cat-badge cat-badge--${catKey}`;
    let hash = 0;
    for (let i = 0; i < catKey.length; i++) hash = (hash * 31 + catKey.charCodeAt(i)) >>> 0;
    return `cat-badge cat-badge--palette-${hash % 6}`;
  }

  function formatKst(isoString) {
    if (!isoString) return "";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "";
    const fmt = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} KST`;
  }

  async function fetchSourcesCatalog() {
    const path = window.location.pathname || "";
    const candidates = /\/web(\/|$)/.test(path)
      ? ["../data/sources.json", "./data/sources.json"]
      : ["./data/sources.json", "../data/sources.json"];

    let lastErr = null;
    for (const url of candidates) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) {
          lastErr = new Error(`HTTP ${res.status}`);
          continue;
        }
        const json = await res.json();
        if (!json || !Array.isArray(json.categories)) {
          throw new Error("sources.json 형식이 올바르지 않습니다.");
        }
        return json;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("공급원 목록을 불러오지 못했습니다.");
  }

  function renderSummaryBar() {
    const cat = state.catalog;
    if (!cat) return;
    const s = cat.summary || {};
    const d = cat.defaults || {};
    els.summaryBar.replaceChildren();

    const items = [
      `주제 ${s.total_categories || 0}개`,
      `공급원 ${s.total_sources || 0}개 (활성 ${s.enabled_sources || 0}개)`,
      `회당 전체 상한 ${d.max_total_items_per_run || 25}건`,
      `수집 기간 최근 ${d.max_age_hours || 48}시간`,
    ];
    for (const text of items) {
      const span = document.createElement("span");
      span.textContent = text;
      els.summaryBar.appendChild(span);
    }
  }

  function renderTabs() {
    const cats = state.catalog ? state.catalog.categories : [];
    const totalSources = cats.reduce((acc, c) => acc + (c.sources ? c.sources.length : 0), 0);

    const tabDefs = [
      { key: "all", label: "전체", count: totalSources },
      ...cats.map((c) => ({
        key: c.key,
        label: c.label_ko || c.key,
        count: (c.sources || []).length,
      })),
    ];

    const frag = document.createDocumentFragment();
    for (const tab of tabDefs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-tab";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(state.activeCategory === tab.key));
      btn.dataset.cat = tab.key;

      const labelSpan = document.createElement("span");
      labelSpan.textContent = tab.label;
      const countSpan = document.createElement("span");
      countSpan.className = "cat-count";
      countSpan.textContent = String(tab.count);

      btn.appendChild(labelSpan);
      btn.appendChild(countSpan);
      btn.addEventListener("click", () => {
        state.activeCategory = tab.key;
        renderTabs();
        renderSources();
      });
      frag.appendChild(btn);
    }
    els.tabs.replaceChildren(frag);
  }

  function matchesQuery(src, cat) {
    const q = state.query.trim().toLowerCase();
    if (!q) return true;
    const hay = [
      cat.key,
      cat.label_ko,
      src.id,
      src.name,
      src.url,
      src.type,
      src.lang,
      src.note,
      (src.include_keywords || []).join(" "),
      (src.exclude_keywords || []).join(" "),
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  }

  function renderSources() {
    if (!state.catalog) return;
    els.searchClear.hidden = state.query.length === 0;

    const cats = state.catalog.categories.filter(
      (c) => state.activeCategory === "all" || c.key === state.activeCategory
    );

    const frag = document.createDocumentFragment();
    let totalMatched = 0;

    for (const cat of cats) {
      const matchedSources = (cat.sources || []).filter((s) => matchesQuery(s, cat));
      if (matchedSources.length === 0) continue;
      totalMatched += matchedSources.length;

      const card = document.createElement("section");
      card.className = "source-cat-card";

      const head = document.createElement("div");
      head.className = "source-cat-head";

      const titleRow = document.createElement("div");
      titleRow.className = "source-cat-title-row";

      const badge = document.createElement("span");
      badge.className = badgeClassForCategory(cat.key);
      badge.textContent = cat.short_label || cat.key;
      titleRow.appendChild(badge);

      const h2 = document.createElement("h2");
      h2.textContent = `${cat.label_ko || cat.key} (${matchedSources.length}개 · 회당 최대 ${cat.max_items_per_run}건)`;
      titleRow.appendChild(h2);

      head.appendChild(titleRow);
      if (cat.description) {
        const desc = document.createElement("p");
        desc.className = "source-cat-desc";
        desc.textContent = cat.description;
        head.appendChild(desc);
      }
      card.appendChild(head);

      for (const src of matchedSources) {
        const row = document.createElement("div");
        row.className = "source-row";
        if (!src.enabled) row.classList.add("is-disabled");

        const top = document.createElement("div");
        top.className = "source-row-top";

        const nameLink = document.createElement("a");
        nameLink.className = "source-name-link";
        nameLink.href = safeUrl(src.url);
        nameLink.target = "_blank";
        nameLink.rel = "noopener noreferrer";
        nameLink.textContent = src.name;
        top.appendChild(nameLink);

        const typePill = document.createElement("span");
        typePill.className = "source-pill";
        typePill.textContent = TYPE_LABELS[src.type] || src.type;
        top.appendChild(typePill);

        const langPill = document.createElement("span");
        langPill.className = "lang-badge";
        langPill.textContent = src.lang || "";
        top.appendChild(langPill);

        const statusKey = src.enabled ? src.last_status || "idle" : "disabled";
        const statusPill = document.createElement("span");
        statusPill.className = "source-pill";
        if (statusKey === "ok") statusPill.classList.add("source-pill--ok");
        if (statusKey === "error") statusPill.classList.add("source-pill--error");
        statusPill.textContent =
          statusKey === "ok"
            ? `${STATUS_LABELS.ok} (${src.last_count || 0}건)`
            : STATUS_LABELS[statusKey] || statusKey;
        top.appendChild(statusPill);

        row.appendChild(top);

        const meta = document.createElement("div");
        meta.className = "source-row-meta";

        const filterText = src.require_filter
          ? `키워드 필터 적용 (포함 ${(src.include_keywords || []).length || "카테고리 기본"} · 제외 ${(src.exclude_keywords || []).length})`
          : "전체 수집 (제외 키워드만 차단)";
        const filterSpan = document.createElement("span");
        filterSpan.textContent = filterText;
        meta.appendChild(filterSpan);

        if (src.note) {
          const noteSpan = document.createElement("span");
          noteSpan.textContent = `· ${src.note}`;
          meta.appendChild(noteSpan);
        }

        if (src.last_error) {
          const errSpan = document.createElement("span");
          errSpan.textContent = `· 최근 오류: ${src.last_error}`;
          meta.appendChild(errSpan);
        }
        row.appendChild(meta);

        const urlCode = document.createElement("div");
        urlCode.className = "source-url-code";
        urlCode.textContent = src.url;
        row.appendChild(urlCode);

        card.appendChild(row);
      }

      frag.appendChild(card);
    }

    els.resultCount.textContent = `표시 ${totalMatched}개`;
    if (totalMatched === 0) {
      els.container.replaceChildren();
      els.statusBox.hidden = false;
      els.statusBox.textContent = `'${state.query}'에 해당하는 공급원이 없습니다.`;
    } else {
      els.statusBox.hidden = true;
      els.container.replaceChildren(frag);
    }
  }

  function bindEvents() {
    els.themeToggle.addEventListener("click", toggleTheme);
    els.searchInput.addEventListener("input", (e) => {
      state.query = e.target.value;
      renderSources();
    });
    els.searchClear.addEventListener("click", () => {
      state.query = "";
      els.searchInput.value = "";
      renderSources();
      els.searchInput.focus();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement !== els.searchInput && !e.metaKey && !e.ctrlKey) {
        const tag = (document.activeElement && document.activeElement.tagName) || "";
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          e.preventDefault();
          els.searchInput.focus();
        }
      } else if (e.key === "Escape" && document.activeElement === els.searchInput) {
        state.query = "";
        els.searchInput.value = "";
        renderSources();
      }
    });
  }

  async function init() {
    syncThemeButton();
    bindEvents();
    els.statusBox.hidden = false;
    els.statusBox.textContent = "공급원 목록을 불러오는 중…";

    try {
      state.catalog = await fetchSourcesCatalog();
      const ts = formatKst(state.catalog.updated_at);
      els.updatedAt.textContent = ts ? `갱신 ${ts}` : "카탈로그 로드됨";
      renderSummaryBar();
      renderTabs();
      renderSources();
    } catch (err) {
      els.statusBox.hidden = false;
      els.statusBox.textContent = `공급원 목록을 불러오지 못했습니다: ${err.message}`;
    }
  }

  init();
})();
