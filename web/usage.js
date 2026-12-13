/* AI News Board — Gemini Usage Monitoring View (web/usage.js) */
(function () {
  "use strict";

  const STORAGE_THEME = "ainews:theme";

  const els = {
    updatedAt: document.getElementById("usage-updated-at"),
    statusBox: document.getElementById("usage-status-box"),
    cards: document.getElementById("usage-cards"),
    modelLabel: document.getElementById("usage-model-label"),
    dailyTbody: document.getElementById("usage-daily-tbody"),
    monthlyTbody: document.getElementById("usage-monthly-tbody"),
    runsTbody: document.getElementById("usage-runs-tbody"),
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

  function fmtNum(n) {
    return Number(n || 0).toLocaleString("ko-KR");
  }

  function fmtPct(part, total) {
    if (!total) return "-";
    return `${((part / total) * 100).toFixed(1)}%`;
  }

  function formatKst(isoString) {
    if (!isoString) return "-";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "-";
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
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
  }

  function todayKstKey() {
    const fmt = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date()).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  async function fetchUsageData() {
    const path = window.location.pathname || "";
    const candidates = /\/web(\/|$)/.test(path)
      ? ["../data/usage.json", "./data/usage.json"]
      : ["./data/usage.json", "../data/usage.json"];

    let lastErr = null;
    for (const url of candidates) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) {
          lastErr = new Error(`HTTP ${res.status}`);
          continue;
        }
        return await res.json();
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("usage.json을 불러오지 못했습니다.");
  }

  function buildCard(label, value, sub) {
    const card = document.createElement("div");
    card.className = "usage-card";
    const l = document.createElement("div");
    l.className = "usage-card-label";
    l.textContent = label;
    const v = document.createElement("div");
    v.className = "usage-card-value";
    v.textContent = value;
    const s = document.createElement("div");
    s.className = "usage-card-sub";
    s.textContent = sub;
    card.appendChild(l);
    card.appendChild(v);
    card.appendChild(s);
    return card;
  }

  function buildBar(ok, f429, fOther) {
    const total = ok + f429 + fOther;
    const track = document.createElement("span");
    track.className = "usage-bar-track";
    if (!total) return track;

    const addSeg = (cls, count) => {
      if (!count) return;
      const seg = document.createElement("span");
      seg.className = cls;
      seg.style.width = `${(count / total) * 100}%`;
      track.appendChild(seg);
    };
    addSeg("usage-bar-ok", ok);
    addSeg("usage-bar-429", f429);
    addSeg("usage-bar-other", fOther);
    return track;
  }

  function appendCell(tr, text) {
    const td = document.createElement("td");
    td.textContent = text;
    tr.appendChild(td);
  }

  function renderEmptyRow(tbody, colspan, text) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = colspan;
    td.textContent = text;
    td.style.textAlign = "center";
    td.style.color = "var(--text-muted)";
    tr.appendChild(td);
    tbody.replaceChildren(tr);
  }

  function render(data) {
    const daily = Array.isArray(data.daily) ? data.daily : [];
    const monthly = Array.isArray(data.monthly) ? data.monthly : [];
    const runs = Array.isArray(data.recent_runs) ? data.recent_runs : [];

    els.updatedAt.textContent = data.updated_at ? `갱신 ${formatKst(data.updated_at)} KST` : "집계 대기";
    els.modelLabel.textContent = data.model ? `모델: ${data.model}` : "";

    const todayKey = todayKstKey();
    const monthKey = todayKey.slice(0, 7);
    const todayRow = daily.find((d) => d.date === todayKey) || {
      attempted: 0, gemini_success: 0, fallback_429: 0, total_tokens: 0,
    };
    const monthRow = monthly.find((m) => m.month === monthKey) || {
      attempted: 0, gemini_success: 0, fallback_429: 0, prompt_tokens: 0, candidates_tokens: 0, total_tokens: 0,
    };

    const totalAttempted = daily.reduce((a, r) => a + Number(r.attempted || 0), 0);
    const totalOk = daily.reduce((a, r) => a + Number(r.gemini_success || 0), 0);
    const total429 = daily.reduce((a, r) => a + Number(r.fallback_429 || 0), 0);

    const cardFrag = document.createDocumentFragment();
    cardFrag.appendChild(
      buildCard(
        `오늘 호출 (${todayKey})`,
        `${fmtNum(todayRow.attempted)}회`,
        `토큰 ${fmtNum(todayRow.total_tokens)} · 실요약 ${fmtNum(todayRow.gemini_success)} · 429 ${fmtNum(todayRow.fallback_429)}`
      )
    );
    cardFrag.appendChild(
      buildCard(
        `이번 달 누적 (${monthKey})`,
        `${fmtNum(monthRow.total_tokens)} tok`,
        `호출 ${fmtNum(monthRow.attempted)}회 · 입력 ${fmtNum(monthRow.prompt_tokens)} / 출력 ${fmtNum(monthRow.candidates_tokens)}`
      )
    );
    cardFrag.appendChild(
      buildCard(
        "누적 실요약 성공률",
        fmtPct(totalOk, totalAttempted),
        `총 ${fmtNum(totalAttempted)}건 중 ${fmtNum(totalOk)}건 Gemini 요약`
      )
    );
    cardFrag.appendChild(
      buildCard(
        "누적 429 폴백률",
        fmtPct(total429, totalAttempted),
        `총 ${fmtNum(total429)}건 429 제한 폴백`
      )
    );
    els.cards.replaceChildren(cardFrag);

    // Daily table
    if (daily.length === 0) {
      renderEmptyRow(els.dailyTbody, 9, "아직 집계된 Gemini 실행 이력이 없습니다. 다음 수집 사이클부터 자동 기록됩니다.");
    } else {
      const frag = document.createDocumentFragment();
      for (const row of daily) {
        const tr = document.createElement("tr");
        appendCell(tr, row.date || "-");
        appendCell(tr, fmtNum(row.runs));
        appendCell(tr, fmtNum(row.attempted));
        appendCell(tr, fmtNum(row.gemini_success));
        appendCell(tr, fmtNum(row.fallback_429));
        const barTd = document.createElement("td");
        barTd.appendChild(buildBar(row.gemini_success || 0, row.fallback_429 || 0, row.fallback_other || 0));
        tr.appendChild(barTd);
        appendCell(tr, fmtNum(row.prompt_tokens));
        appendCell(tr, fmtNum(row.candidates_tokens));
        appendCell(tr, fmtNum(row.total_tokens));
        frag.appendChild(tr);
      }
      els.dailyTbody.replaceChildren(frag);
    }

    // Monthly table
    if (monthly.length === 0) {
      renderEmptyRow(els.monthlyTbody, 9, "월별 집계 데이터가 아직 없습니다.");
    } else {
      const frag = document.createDocumentFragment();
      for (const row of monthly) {
        const tr = document.createElement("tr");
        appendCell(tr, row.month || "-");
        appendCell(tr, fmtNum(row.runs));
        appendCell(tr, fmtNum(row.attempted));
        appendCell(tr, fmtNum(row.gemini_success));
        appendCell(tr, fmtNum(row.fallback_429));
        appendCell(tr, fmtPct(row.gemini_success || 0, row.attempted || 0));
        appendCell(tr, fmtNum(row.prompt_tokens));
        appendCell(tr, fmtNum(row.candidates_tokens));
        appendCell(tr, fmtNum(row.total_tokens));
        frag.appendChild(tr);
      }
      els.monthlyTbody.replaceChildren(frag);
    }

    // Recent runs table
    if (runs.length === 0) {
      renderEmptyRow(els.runsTbody, 7, "최근 실행 로그가 아직 없습니다.");
    } else {
      const frag = document.createDocumentFragment();
      for (const row of runs) {
        const tr = document.createElement("tr");
        appendCell(tr, formatKst(row.run_at));
        appendCell(tr, row.model || "-");
        appendCell(tr, fmtNum(row.attempted));
        appendCell(tr, fmtNum(row.gemini_success));
        appendCell(tr, fmtNum(row.fallback_429));
        appendCell(tr, fmtNum(row.fallback_other));
        appendCell(tr, fmtNum(row.total_tokens));
        frag.appendChild(tr);
      }
      els.runsTbody.replaceChildren(frag);
    }
  }

  async function init() {
    syncThemeButton();
    els.themeToggle.addEventListener("click", toggleTheme);
    els.statusBox.hidden = false;
    els.statusBox.textContent = "사용량 데이터를 불러오는 중…";

    try {
      const data = await fetchUsageData();
      els.statusBox.hidden = true;
      render(data);
    } catch (err) {
      els.statusBox.hidden = false;
      els.statusBox.textContent = `사용량 데이터를 불러오지 못했습니다: ${err.message}`;
    }
  }

  init();
})();
