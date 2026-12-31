(() => {
  const SETTINGS_KEY = "event-ledger-settings-v1";
  const CACHE_KEY = "event-ledger-cache-v1";

  // 시트 미연동 시 미리보기용 가상 샘플 데이터 (실제 개인정보 없음)
  const DEMO_DATA = {
    updatedAt: "미리보기",
    config: {
      happyEvents: ["결혼", "자녀결혼", "돌잔치", "출산", "기타경사"],
      sadEvents: ["부친상", "모친상", "조부상", "조모상", "빙부상", "빙모상", "형제상", "누나상", "기타조사"],
      quickAmounts: [50000, 100000, 200000, 300000, 500000]
    },
    records: [
      { rowNumber: 2, date: "2026-12-12", year: 2026, category: "경사", name: "김민수", event: "결혼", amount: 100000, note: "샘플 · 직장" },
      { rowNumber: 3, date: "2026-10-03", year: 2026, category: "조사", name: "이서연", event: "조모상", amount: 50000, note: "샘플 · 동창" },
      { rowNumber: 4, date: "2025-11-18", year: 2025, category: "경사", name: "박지훈", event: "돌잔치", amount: 100000, note: "샘플 · 친구" },
      { rowNumber: 5, date: "2025-05-09", year: 2025, category: "조사", name: "최유진", event: "부친상", amount: 100000, note: "샘플 · 지인" },
      { rowNumber: 6, date: "2024-09-21", year: 2024, category: "경사", name: "정우성", event: "출산", amount: 50000, note: "샘플 · 직장" }
    ]
  };

  const HAPPY_PALETTE = ["#e05e5b", "#f08a80", "#f4a896", "#e9967a", "#f7c1b4"];
  const SAD_PALETTE = ["#364559", "#4f627a", "#687d96", "#889ab0", "#263140", "#a6b5c6"];

  const state = {
    view: "input",
    category: "경사",
    selectedEvent: "",
    editingRecord: null,
    filterCat: "ALL",
    settings: loadJson(SETTINGS_KEY, { apiUrl: "", pin: "" }),
    data: loadJson(CACHE_KEY, null) || structuredClone(DEMO_DATA),
    isLive: false,
    deferredPrompt: null,
    yearChart: null,
    eventChart: null
  };

  const el = {
    syncStatus: document.getElementById("syncStatus"),
    demoBanner: document.getElementById("demoBanner"),
    bannerConnectBtn: document.getElementById("bannerConnectBtn"),
    refreshBtn: document.getElementById("refreshBtn"),
    openSettingsBtn: document.getElementById("openSettingsBtn"),
    views: {
      input: document.getElementById("view-input"),
      history: document.getElementById("view-history"),
      stats: document.getElementById("view-stats")
    },
    navBtns: Array.from(document.querySelectorAll(".nav-btn")),
    // 폼
    formTitle: document.getElementById("formTitle"),
    cancelEditBtn: document.getElementById("cancelEditBtn"),
    catBtns: Array.from(document.querySelectorAll(".cat-btn")),
    eventChipGrid: document.getElementById("eventChipGrid"),
    inputDate: document.getElementById("inputDate"),
    inputName: document.getElementById("inputName"),
    inputAmount: document.getElementById("inputAmount"),
    amountPreview: document.getElementById("amountPreview"),
    quickAmountGrid: document.getElementById("quickAmountGrid"),
    inputNote: document.getElementById("inputNote"),
    saveBtn: document.getElementById("saveBtn"),
    recentList: document.getElementById("recentList"),
    goHistoryBtn: document.getElementById("goHistoryBtn"),
    // 내역
    yearFilter: document.getElementById("yearFilter"),
    searchInput: document.getElementById("searchInput"),
    filterChips: Array.from(document.querySelectorAll(".filter-chip")),
    historyCountText: document.getElementById("historyCountText"),
    historyList: document.getElementById("historyList"),
    // 통계
    statsYearLabel: document.getElementById("statsYearLabel"),
    kpiTotal: document.getElementById("kpiTotal"),
    kpiMeta: document.getElementById("kpiMeta"),
    kpiHappy: document.getElementById("kpiHappy"),
    kpiHappyMeta: document.getElementById("kpiHappyMeta"),
    kpiSad: document.getElementById("kpiSad"),
    kpiSadMeta: document.getElementById("kpiSadMeta"),
    eventChartLabel: document.getElementById("eventChartLabel"),
    yearChart: document.getElementById("yearChart"),
    eventChart: document.getElementById("eventChart"),
    exportCsvBtn: document.getElementById("exportCsvBtn"),
    installAppBtn: document.getElementById("installAppBtn"),
    // 설정 모달
    settingsModal: document.getElementById("settingsModal"),
    closeSettingsBtn: document.getElementById("closeSettingsBtn"),
    apiUrlInput: document.getElementById("apiUrlInput"),
    apiPinInput: document.getElementById("apiPinInput"),
    connectSaveBtn: document.getElementById("connectSaveBtn"),
    disconnectBtn: document.getElementById("disconnectBtn"),
    toast: document.getElementById("toast")
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore storage errors
    }
  }

  // UTC 하루 밀림 버그 방지: 로컬(한국 시간) yyyy-MM-dd
  function getTodayLocal() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatWon(num) {
    return `${Number(num || 0).toLocaleString("ko-KR")}원`;
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("is-show"), 2400);
  }

  // Google Apps Script JSON API 호출 (text/plain으로 CORS preflight 회피)
  async function apiRequest(action, payload) {
    const { apiUrl, pin } = state.settings;
    if (!apiUrl || !pin) {
      throw new Error("시트 URL과 비밀번호(PIN)를 먼저 설정해 주세요.");
    }
    const res = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, pin, payload })
    });
    const json = await res.json();
    if (!json || !json.ok) {
      throw new Error((json && json.error) || "요청 처리에 실패했습니다.");
    }
    return json.data;
  }

  function hasConnectionConfig() {
    return Boolean(state.settings.apiUrl && state.settings.pin);
  }

  async function syncFromSheet(silent = false) {
    if (!hasConnectionConfig()) {
      state.isLive = false;
      updateSyncUI();
      return;
    }
    el.syncStatus.textContent = "시트 동기화 중...";
    try {
      const data = await apiRequest("get");
      state.data = data;
      state.isLive = true;
      saveJson(CACHE_KEY, data);
      renderAll();
      if (!silent) showToast("시트와 동기화했어요.");
    } catch (err) {
      el.syncStatus.textContent = "동기화 실패 · 캐시 표시 중";
      showToast(err.message);
    }
  }

  function updateSyncUI() {
    if (hasConnectionConfig()) {
      el.demoBanner.classList.add("is-hidden");
      const timeLabel = state.data.updatedAt ? state.data.updatedAt.slice(5, 16) : "";
      el.syncStatus.textContent = state.isLive
        ? `시트 연동됨 · ${timeLabel}`
        : `캐시 표시 중 · ${timeLabel || "새로고침 필요"}`;
    } else {
      el.demoBanner.classList.remove("is-hidden");
      el.syncStatus.textContent = "미리보기 모드 · 시트 미연동";
    }
  }

  // 뷰 전환
  function setView(viewName) {
    state.view = viewName;
    Object.entries(el.views).forEach(([name, node]) => {
      node.classList.toggle("is-active", name === viewName);
    });
    el.navBtns.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.view === viewName);
    });
    if (viewName === "stats") renderStats();
    if (viewName === "history") renderHistory();
  }

  // 내역 칩 렌더링
  function renderEventChips() {
    const list = state.category === "경사"
      ? (state.data.config.happyEvents || [])
      : (state.data.config.sadEvents || []);

    if (!list.includes(state.selectedEvent)) {
      state.selectedEvent = list[0] || "";
    }

    el.catBtns.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.cat === state.category);
    });

    el.eventChipGrid.innerHTML = "";
    list.forEach((ev) => {
      const chip = document.createElement("button");
      chip.type = "button";
      const active = ev === state.selectedEvent;
      chip.className = `event-chip ${active ? `is-active ${state.category === "경사" ? "is-happy" : "is-sad"}` : ""}`;
      chip.textContent = ev;
      chip.addEventListener("click", () => {
        state.selectedEvent = ev;
        renderEventChips();
      });
      el.eventChipGrid.appendChild(chip);
    });
  }

  function renderQuickAmounts() {
    const list = state.data.config.quickAmounts || [50000, 100000, 200000, 300000, 500000];
    el.quickAmountGrid.innerHTML = "";
    list.forEach((amt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quick-btn";
      btn.textContent = `${amt / 10000}만`;
      btn.addEventListener("click", () => {
        el.inputAmount.value = amt;
        updateAmountPreview();
      });
      el.quickAmountGrid.appendChild(btn);
    });
  }

  function updateAmountPreview() {
    const val = Number(el.inputAmount.value) || 0;
    el.amountPreview.textContent = formatWon(val);
    el.amountPreview.style.color = state.category === "경사" ? "var(--happy-deep)" : "var(--sad-deep)";
  }

  function populateYearFilter() {
    const prev = el.yearFilter.value || "ALL";
    const years = Array.from(new Set(state.data.records.map((r) => r.year))).sort((a, b) => b - a);
    el.yearFilter.innerHTML = `<option value="ALL">전체 연도</option>`;
    years.forEach((y) => {
      const opt = document.createElement("option");
      opt.value = String(y);
      opt.textContent = `${y}년`;
      el.yearFilter.appendChild(opt);
    });
    el.yearFilter.value = years.map(String).includes(prev) ? prev : "ALL";
  }

  function getFilteredRecords(includeCategory = true) {
    const yearVal = el.yearFilter.value || "ALL";
    const keyword = el.searchInput.value.trim().toLowerCase();
    return state.data.records.filter((r) => {
      const okYear = yearVal === "ALL" || String(r.year) === yearVal;
      const okCat = !includeCategory || state.filterCat === "ALL" || r.category === state.filterCat;
      const okKey = !keyword || [r.name, r.event, r.note, r.category].some((v) => String(v || "").toLowerCase().includes(keyword));
      return okYear && okCat && okKey;
    });
  }

  function createRecordRow(r, showActions = true) {
    const isHappy = r.category === "경사";
    const row = document.createElement("div");
    row.className = "record-item";
    row.innerHTML = `
      <div class="rec-badge ${isHappy ? "happy" : "sad"}">${escapeHtml(r.category)}</div>
      <div class="rec-main">
        <div class="rec-top">
          <span class="rec-name">${escapeHtml(r.name)}</span>
          <span class="rec-event">${escapeHtml(r.event)}</span>
        </div>
        <div class="rec-sub">${escapeHtml(r.date)}${r.note ? ` · ${escapeHtml(r.note)}` : ""}</div>
      </div>
      <div class="rec-right">
        <div class="rec-amount">${formatWon(r.amount)}</div>
        ${showActions ? `
          <div class="rec-actions">
            <button type="button" class="mini-action" data-edit="${r.rowNumber}">수정</button>
            <button type="button" class="mini-action del" data-del="${r.rowNumber}">삭제</button>
          </div>
        ` : ""}
      </div>
    `;

    if (showActions) {
      row.querySelector("[data-edit]").addEventListener("click", () => startEdit(r));
      row.querySelector("[data-del]").addEventListener("click", () => handleDelete(r));
    }
    return row;
  }

  function renderRecent() {
    el.recentList.innerHTML = "";
    const recent = state.data.records.slice(0, 4);
    if (recent.length === 0) {
      el.recentList.innerHTML = `<div class="empty-state">아직 기록된 내역이 없어요.</div>`;
      return;
    }
    recent.forEach((r) => el.recentList.appendChild(createRecordRow(r, true)));
  }

  function renderHistory() {
    const list = getFilteredRecords(true);
    const sum = list.reduce((s, r) => s + r.amount, 0);
    el.historyCountText.textContent = `${list.length}건 · ${formatWon(sum)}`;

    el.historyList.innerHTML = "";
    if (list.length === 0) {
      el.historyList.innerHTML = `<div class="empty-state">조건에 맞는 내역이 없어요.</div>`;
      return;
    }
    list.forEach((r) => el.historyList.appendChild(createRecordRow(r, true)));
  }

  function renderStats() {
    const yearVal = el.yearFilter.value || "ALL";
    const list = getFilteredRecords(false);
    const total = list.reduce((s, r) => s + r.amount, 0);
    const avg = list.length ? Math.round(total / list.length) : 0;

    const happyList = list.filter((r) => r.category === "경사");
    const sadList = list.filter((r) => r.category === "조사");
    const happySum = happyList.reduce((s, r) => s + r.amount, 0);
    const sadSum = sadList.reduce((s, r) => s + r.amount, 0);
    const happyPct = total ? ((happySum / total) * 100).toFixed(1) : "0";
    const sadPct = total ? ((sadSum / total) * 100).toFixed(1) : "0";

    el.statsYearLabel.textContent = yearVal === "ALL" ? "전체 누적 지출" : `${yearVal}년 지출`;
    el.kpiTotal.textContent = formatWon(total);
    el.kpiMeta.textContent = `총 ${list.length}건 · 평균 ${formatWon(avg)}`;
    el.kpiHappy.textContent = formatWon(happySum);
    el.kpiHappyMeta.textContent = `${happyList.length}건 · ${happyPct}%`;
    el.kpiSad.textContent = formatWon(sadSum);
    el.kpiSadMeta.textContent = `${sadList.length}건 · ${sadPct}%`;
    el.eventChartLabel.textContent = yearVal === "ALL" ? "전체 기준" : `${yearVal}년 기준`;

    renderCharts(list);
  }

  function renderCharts(filtered) {
    if (typeof Chart === "undefined") return;

    const yearHappy = {};
    const yearSad = {};
    state.data.records.forEach((r) => {
      if (r.category === "경사") yearHappy[r.year] = (yearHappy[r.year] || 0) + r.amount;
      else yearSad[r.year] = (yearSad[r.year] || 0) + r.amount;
    });
    const yLabels = Array.from(new Set(state.data.records.map((r) => r.year))).sort();

    if (state.yearChart) state.yearChart.destroy();
    state.yearChart = new Chart(el.yearChart, {
      type: "bar",
      data: {
        labels: yLabels.map((y) => `${y}년`),
        datasets: [
          { label: "경사", data: yLabels.map((y) => yearHappy[y] || 0), backgroundColor: "#e05e5b", borderRadius: 6, maxBarThickness: 32 },
          { label: "조사", data: yLabels.map((y) => yearSad[y] || 0), backgroundColor: "#415165", borderRadius: 6, maxBarThickness: 32 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { usePointStyle: true, pointStyle: "circle", boxWidth: 8, font: { size: 11 } } },
          tooltip: { callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${formatWon(ctx.raw)}` } }
        },
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: {
            stacked: true,
            beginAtZero: true,
            grid: { color: "#f2ece5" },
            border: { display: false },
            ticks: {
              color: "#988e85",
              callback: (v) => (v === 0 ? "0" : v >= 10000 ? `${v / 10000}만` : v.toLocaleString())
            }
          }
        }
      }
    });

    const evMap = {};
    const evCat = {};
    filtered.forEach((r) => {
      evMap[r.event] = (evMap[r.event] || 0) + r.amount;
      evCat[r.event] = r.category;
    });
    const eLabels = Object.keys(evMap);
    const eVals = eLabels.map((k) => evMap[k]);
    let hi = 0;
    let si = 0;
    const eColors = eLabels.map((k) =>
      evCat[k] === "경사" ? HAPPY_PALETTE[hi++ % HAPPY_PALETTE.length] : SAD_PALETTE[si++ % SAD_PALETTE.length]
    );

    if (state.eventChart) state.eventChart.destroy();
    state.eventChart = new Chart(el.eventChart, {
      type: "doughnut",
      data: {
        labels: eLabels,
        datasets: [{ data: eVals, backgroundColor: eColors, borderWidth: 2, borderColor: "#ffffff" }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "62%",
        plugins: {
          legend: { position: "bottom", labels: { usePointStyle: true, pointStyle: "circle", boxWidth: 8, font: { size: 11 } } },
          tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatWon(ctx.raw)}` } }
        }
      }
    });
  }

  function renderAll() {
    updateSyncUI();
    renderEventChips();
    renderQuickAmounts();
    updateAmountPreview();
    populateYearFilter();
    renderRecent();
    if (state.view === "history") renderHistory();
    if (state.view === "stats") renderStats();
  }

  // 수정 모드 진입 / 취소
  function startEdit(record) {
    state.editingRecord = record;
    state.category = record.category === "조사" ? "조사" : "경사";
    state.selectedEvent = record.event;
    el.inputDate.value = record.date;
    el.inputName.value = record.name;
    el.inputAmount.value = record.amount;
    el.inputNote.value = record.note || "";
    el.formTitle.textContent = "내역 수정";
    el.saveBtn.textContent = "수정 저장하기";
    el.cancelEditBtn.classList.remove("is-hidden");
    renderEventChips();
    updateAmountPreview();
    setView("input");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function resetForm() {
    state.editingRecord = null;
    el.inputDate.value = getTodayLocal();
    el.inputName.value = "";
    el.inputAmount.value = "";
    el.inputNote.value = "";
    el.formTitle.textContent = "새 내역 기록";
    el.saveBtn.textContent = "기록 저장하기";
    el.cancelEditBtn.classList.add("is-hidden");
    updateAmountPreview();
  }

  // 저장 (추가 / 수정)
  async function handleSave() {
    const payload = {
      date: el.inputDate.value,
      category: state.category,
      name: el.inputName.value.trim(),
      event: state.selectedEvent,
      amount: Number(el.inputAmount.value) || 0,
      note: el.inputNote.value.trim()
    };

    if (!payload.date || !payload.name || !payload.event || payload.amount <= 0) {
      showToast("날짜, 이름, 내역, 금액을 모두 입력해 주세요.");
      return;
    }

    // 미리보기 모드에서는 로컬에만 반영
    if (!hasConnectionConfig()) {
      if (state.editingRecord) {
        const idx = state.data.records.findIndex((r) => r.rowNumber === state.editingRecord.rowNumber);
        if (idx >= 0) {
          state.data.records[idx] = { ...state.data.records[idx], ...payload, year: Number(payload.date.slice(0, 4)) };
        }
        showToast("미리보기에서 수정했어요.");
      } else {
        const nextRow = Math.max(1, ...state.data.records.map((r) => r.rowNumber)) + 1;
        state.data.records.unshift({ rowNumber: nextRow, year: Number(payload.date.slice(0, 4)), ...payload });
        showToast("미리보기에서 저장했어요.");
      }
      resetForm();
      renderAll();
      return;
    }

    el.saveBtn.disabled = true;
    el.saveBtn.textContent = "저장 중...";
    try {
      if (state.editingRecord) {
        const data = await apiRequest("update", {
          ...payload,
          rowNumber: state.editingRecord.rowNumber,
          original: {
            date: state.editingRecord.date,
            name: state.editingRecord.name,
            amount: state.editingRecord.amount
          }
        });
        state.data = data;
        showToast("수정되었습니다.");
      } else {
        const data = await apiRequest("add", payload);
        state.data = data;
        showToast("시트에 저장되었습니다.");
      }
      state.isLive = true;
      saveJson(CACHE_KEY, state.data);
      resetForm();
      renderAll();
    } catch (err) {
      showToast(err.message);
    } finally {
      el.saveBtn.disabled = false;
      el.saveBtn.textContent = state.editingRecord ? "수정 저장하기" : "기록 저장하기";
    }
  }

  // 삭제
  async function handleDelete(record) {
    if (!confirm(`${record.name} (${record.event} · ${formatWon(record.amount)}) 내역을 삭제할까요?`)) return;

    if (!hasConnectionConfig()) {
      state.data.records = state.data.records.filter((r) => r.rowNumber !== record.rowNumber);
      renderAll();
      showToast("미리보기에서 삭제했어요.");
      return;
    }

    try {
      const data = await apiRequest("delete", {
        rowNumber: record.rowNumber,
        original: { date: record.date, name: record.name, amount: record.amount }
      });
      state.data = data;
      state.isLive = true;
      saveJson(CACHE_KEY, data);
      renderAll();
      showToast("삭제되었습니다.");
    } catch (err) {
      showToast(err.message);
    }
  }

  // CSV 내보내기
  function exportCsv() {
    const header = ["날짜", "연도", "구분", "이름", "내역", "금액", "비고"];
    const rows = state.data.records.map((r) =>
      [r.date, r.year, r.category, r.name, r.event, r.amount, r.note]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `경조사내역_${getTodayLocal()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("CSV 백업 파일을 내려받았어요.");
  }

  // 설정 모달
  function openSettings() {
    el.apiUrlInput.value = state.settings.apiUrl || "";
    el.apiPinInput.value = state.settings.pin || "";
    el.settingsModal.classList.remove("is-hidden");
  }

  function closeSettings() {
    el.settingsModal.classList.add("is-hidden");
  }

  // 이벤트 바인딩
  el.navBtns.forEach((btn) => btn.addEventListener("click", () => setView(btn.dataset.view)));
  el.goHistoryBtn.addEventListener("click", () => setView("history"));

  el.catBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.category = btn.dataset.cat;
      renderEventChips();
      updateAmountPreview();
    });
  });

  el.inputAmount.addEventListener("input", updateAmountPreview);
  el.saveBtn.addEventListener("click", handleSave);
  el.cancelEditBtn.addEventListener("click", resetForm);

  el.yearFilter.addEventListener("change", () => {
    if (state.view === "history") renderHistory();
    if (state.view === "stats") renderStats();
  });
  el.searchInput.addEventListener("input", renderHistory);
  el.filterChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      state.filterCat = chip.dataset.filter;
      el.filterChips.forEach((c) => c.classList.toggle("is-active", c === chip));
      renderHistory();
    });
  });

  el.refreshBtn.addEventListener("click", () => {
    if (hasConnectionConfig()) syncFromSheet(false);
    else showToast("설정에서 Google 시트를 먼저 연결해 주세요.");
  });

  el.openSettingsBtn.addEventListener("click", openSettings);
  el.bannerConnectBtn.addEventListener("click", openSettings);
  el.closeSettingsBtn.addEventListener("click", closeSettings);
  el.settingsModal.addEventListener("click", (e) => {
    if (e.target === el.settingsModal) closeSettings();
  });

  el.connectSaveBtn.addEventListener("click", async () => {
    const apiUrl = el.apiUrlInput.value.trim();
    const pin = el.apiPinInput.value.trim();
    if (!apiUrl || !pin) {
      showToast("URL과 비밀번호(PIN)를 모두 입력해 주세요.");
      return;
    }
    state.settings = { apiUrl, pin };
    saveJson(SETTINGS_KEY, state.settings);
    closeSettings();
    await syncFromSheet(false);
  });

  el.disconnectBtn.addEventListener("click", () => {
    state.settings = { apiUrl: "", pin: "" };
    state.isLive = false;
    state.data = structuredClone(DEMO_DATA);
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(CACHE_KEY);
    closeSettings();
    renderAll();
    showToast("연동을 해제하고 미리보기로 전환했어요.");
  });

  el.exportCsvBtn.addEventListener("click", exportCsv);

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
  });

  el.installAppBtn.addEventListener("click", async () => {
    if (state.deferredPrompt) {
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
    } else {
      showToast("Chrome ⋮ 메뉴 → 홈 화면에 추가를 눌러주세요.");
    }
  });

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  // 초기 실행
  el.inputDate.value = getTodayLocal();
  renderAll();
  if (hasConnectionConfig()) {
    syncFromSheet(true);
  }
})();
