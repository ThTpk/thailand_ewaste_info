(() => {
  "use strict";

  const DATA_PATHS = {
    cases: "./data/cases_by_province_year.json",
    sources: "./data/sources.json",
    regionalStats: "./data/regional_stats.json",
  };

  const CATEGORY_META = {
    "ขยะอุตสาหกรรม": { color: "#d97706", badgeClass: "badge-cat-industrial", dotClass: "dot-industrial" },
    "สารพิษ": { color: "#dc2626", badgeClass: "badge-cat-toxic", dotClass: "dot-toxic" },
    "ขยะอิเล็กทรอนิกส์": { color: "#0284c7", badgeClass: "badge-cat-ewaste", dotClass: "dot-ewaste" },
  };

  const PRECISION_META = {
    exact: { label: "พิกัดจุดเกิดเหตุ", radius: 8, halo: 0 },
    subdistrict: { label: "พิกัดระดับตำบล/แขวง", radius: 9, halo: 18 },
    district: { label: "พิกัดระดับอำเภอ/เขต", radius: 10, halo: 28 },
    province: { label: "พิกัดระดับจังหวัด (โดยประมาณ)", radius: 11, halo: 40 },
    unknown: { label: "ไม่มีพิกัดแผนที่", radius: 0, halo: 0 },
  };

  const THAILAND_CENTER = [13.7367, 100.5232];
  const THAILAND_ZOOM = 6;

  const state = {
    cases: [],
    sources: [],
    regionalStats: [],
    sourcesById: new Map(),
    yearsBe: [],
    categories: ["ขยะอุตสาหกรรม", "สารพิษ", "ขยะอิเล็กทรอนิกส์"],
    provinceSummary: {},
    updatedAt: null,
    status: "loading",
    filters: {
      province: "",
      provinceQuery: "",
      year: "",
      category: "",
      search: "",
      sort: "year_desc",
      sourceSearch: "",
    },
    showAllProvinceChips: false,
    provinceStats: [],
    chart: null,
    map: null,
    markerLayer: null,
    markersByCaseId: new Map(),
  };

  const els = {
    statusDot: document.getElementById("status-dot"),
    statusLabel: document.getElementById("status-label"),
    statusUpdated: document.getElementById("status-updated"),
    activeScopeText: document.getElementById("active-scope-text"),
    filterProvince: document.getElementById("filter-province"),
    filterProvinceSearch: document.getElementById("filter-province-search"),
    provinceDatalist: document.getElementById("province-datalist"),
    provinceQuickChips: document.getElementById("province-quick-chips"),
    btnToggleAllProvinces: document.getElementById("btn-toggle-all-provinces"),
    filterYear: document.getElementById("filter-year"),
    filterCategory: document.getElementById("filter-category"),
    filterSearch: document.getElementById("filter-search"),
    btnResetFilters: document.getElementById("btn-reset-filters"),
    kpiTotalCases: document.getElementById("kpi-total-cases"),
    kpiCasesScope: document.getElementById("kpi-cases-scope"),
    kpiTrendCard: document.getElementById("kpi-trend-card"),
    kpiYoyValue: document.getElementById("kpi-yoy-value"),
    kpiYoyNote: document.getElementById("kpi-yoy-note"),
    kpiTotalProvinces: document.getElementById("kpi-total-provinces"),
    kpiMappedNote: document.getElementById("kpi-mapped-note"),
    kpiTotalSources: document.getElementById("kpi-total-sources"),
    kpiYearRange: document.getElementById("kpi-year-range"),
    trendChartTitle: document.getElementById("trend-chart-title"),
    trendChartSubtitle: document.getElementById("trend-chart-subtitle"),
    trendChartCanvas: document.getElementById("trend-chart-canvas"),
    trendChartEmpty: document.getElementById("trend-chart-empty"),
    trendSummaryCallout: document.getElementById("trend-summary-callout"),
    categoryBreakdown: document.getElementById("category-breakdown"),
    mapStatsText: document.getElementById("map-stats-text"),
    mapContainer: document.getElementById("incident-map"),
    mapOverlayNotice: document.getElementById("map-overlay-notice"),
    provinceMatrixContainer: document.getElementById("province-matrix-container"),
    sortCases: document.getElementById("sort-cases"),
    resultsCount: document.getElementById("results-count"),
    casesList: document.getElementById("cases-list"),
    regionalStatsGrid: document.getElementById("regional-stats-grid"),
    filterSources: document.getElementById("filter-sources"),
    sourcesCount: document.getElementById("sources-count"),
    sourcesList: document.getElementById("sources-list"),
    modal: document.getElementById("case-modal"),
    modalBadges: document.getElementById("modal-badges"),
    modalTitle: document.getElementById("modal-title"),
    modalBody: document.getElementById("modal-body"),
  };

  function esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    if (!url || typeof url !== "string") return "";
    const cleaned = url.trim().replace(/\s+\([^)]*\)\s*$/, "");
    if (!/^https?:\/\//i.test(cleaned)) return "";
    return cleaned.replace(/\s+/g, "%20");
  }

  function isHomepageOrIndexUrl(url) {
    if (!url) return false;
    try {
      const parsed = new URL(url);
      const path = parsed.pathname.replace(/\/+$/, "").toLowerCase();
      return (
        path === "" ||
        path === "/th" ||
        path === "/en" ||
        path === "/index" ||
        path === "/th/index" ||
        path === "/index.html" ||
        path === "/newsarticle" ||
        path === "/news/detail"
      );
    } catch {
      return false;
    }
  }

  function toNumOrNull(val) {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function formatYearBe(yearAd, yearBe) {
    const be = toNumOrNull(yearBe);
    const ad = toNumOrNull(yearAd);
    if (be && be > 2400) return be;
    if (ad && ad > 1900 && ad < 2400) return ad + 543;
    return null;
  }

  function formatYearAd(yearAd, yearBe) {
    const be = toNumOrNull(yearBe);
    const ad = toNumOrNull(yearAd);
    if (ad && ad > 1900 && ad < 2400) return ad;
    if (be && be > 2400) return be - 543;
    return null;
  }

  function getCategoryInfo(category) {
    return (
      CATEGORY_META[category] || {
        color: "#64748b",
        badgeClass: "badge-cat-other",
        dotClass: "",
      }
    );
  }

  function getPrecisionInfo(precision, hasCoords) {
    if (!hasCoords) return PRECISION_META.unknown;
    return PRECISION_META[precision] || PRECISION_META.province;
  }

  function formatLocationLine(item) {
    const parts = [];
    if (item.location_name && item.location_name !== "ไม่ระบุ") parts.push(item.location_name);
    if (item.subdistrict && item.subdistrict !== "ไม่ระบุ") parts.push(`ต.${item.subdistrict}`);
    if (item.district && item.district !== "ไม่ระบุ") parts.push(`อ.${item.district}`);
    if (item.province && item.province !== "ไม่ระบุ" && item.province !== "ไม่ระบุจังหวัด") {
      parts.push(`จ.${item.province}`);
    } else if (parts.length === 0) {
      parts.push("ไม่ระบุพื้นที่");
    }
    return parts.join(" ");
  }

  function normalizeSource(raw, idx) {
    return {
      id: raw.id ?? idx + 1,
      title: raw.title || raw.name || "แหล่งข้อมูลอ้างอิง",
      organization: raw.organization || raw.publisher || "ไม่ระบุหน่วยงาน",
      url: safeUrl(raw.url || raw.link),
      published_year: raw.published_year || raw.year || null,
      source_type: raw.source_type || raw.type || "ไม่ระบุ",
      retrieved_at: raw.retrieved_at || "",
      notes: raw.notes || "",
    };
  }

  function normalizeCase(raw, idx, fallbackProvince, fallbackYear) {
    const fallbackNum = toNumOrNull(fallbackYear);
    const rawYearAd = raw.year_ad ?? (fallbackNum && fallbackNum < 2400 ? fallbackNum : null);
    const rawYearBe = raw.year_be ?? (fallbackNum && fallbackNum > 2400 ? fallbackNum : null);
    const yearAd = formatYearAd(rawYearAd, rawYearBe);
    const yearBe = formatYearBe(rawYearAd, rawYearBe);

    const lat = toNumOrNull(raw.latitude);
    const lng = toNumOrNull(raw.longitude);
    const hasCoords = lat !== null && lng !== null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    const precision = hasCoords ? String(raw.location_precision || "province").toLowerCase() : "unknown";

    const refs = [];
    if (Array.isArray(raw.sources)) {
      for (const s of raw.sources) {
        if (typeof s === "string") {
          const u = safeUrl(s);
          if (u) refs.push({ title: u, url: u });
        } else if (s && typeof s === "object") {
          refs.push({
            id: s.id ?? null,
            title: s.title || s.source_title || s.organization || s.url || "แหล่งอ้างอิง",
            organization: s.organization || "",
            url: safeUrl(s.url || s.source_url),
          });
        }
      }
    }
    if (raw.source_url || raw.source_title || raw.source_id != null) {
      const url = safeUrl(raw.source_url);
      if (!url || !refs.some((r) => r.url === url)) {
        refs.push({
          id: raw.source_id ?? null,
          title: raw.source_title || url || "แหล่งข้อมูลอ้างอิง",
          organization: raw.source_organization || "",
          url,
        });
      }
    }

    return {
      id: raw.id ?? `case-${idx + 1}`,
      year_ad: yearAd,
      year_be: yearBe,
      province: String(raw.province || fallbackProvince || "ไม่ระบุจังหวัด").trim(),
      district: String(raw.district || "ไม่ระบุ").trim(),
      subdistrict: String(raw.subdistrict || "ไม่ระบุ").trim(),
      location_name: String(raw.location_name || "ไม่ระบุ").trim(),
      latitude: hasCoords ? lat : null,
      longitude: hasCoords ? lng : null,
      has_coords: hasCoords,
      location_precision: precision,
      category: String(raw.category || "ไม่ระบุประเภท").trim(),
      case_title: String(raw.case_title || raw.title || "ไม่ระบุชื่อเหตุการณ์").trim(),
      summary: String(raw.summary || raw.description || "ไม่มีรายละเอียดเพิ่มเติม").trim(),
      impact: String(raw.impact || "ไม่ระบุ").trim(),
      legal_status: String(raw.legal_status || "ไม่ระบุ").trim(),
      incident_date: String(raw.incident_date || "ไม่ระบุ").trim(),
      source_id: raw.source_id ?? null,
      references: refs,
    };
  }

  function extractCasesPayload(payload) {
    if (!payload) return [];
    if (Array.isArray(payload)) {
      return payload.map((item, idx) => normalizeCase(item, idx));
    }
    if (Array.isArray(payload.cases) && payload.cases.length > 0) {
      return payload.cases.map((item, idx) => normalizeCase(item, idx));
    }

    // Schema v1.1 uses `by_province`; also support `by_province_year` / `provinces`
    const nested = payload.by_province || payload.by_province_year || payload.provinces;
    const collected = [];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      let counter = 0;
      for (const [k1, v1] of Object.entries(nested)) {
        if (Array.isArray(v1)) {
          for (const item of v1) collected.push(normalizeCase(item, counter++, k1, null));
        } else if (v1 && typeof v1 === "object") {
          for (const [k2, v2] of Object.entries(v1)) {
            const list = Array.isArray(v2) ? v2 : Array.isArray(v2?.cases) ? v2.cases : [];
            const k1IsYear = /^\d{4}$/.test(k1);
            const province = k1IsYear ? k2 : k1;
            const year = k1IsYear ? k1 : k2;
            for (const item of list) {
              collected.push(normalizeCase(item, counter++, province, year));
            }
          }
        }
      }
    }
    return collected;
  }

  function extractSourcesPayload(payload) {
    if (!payload) return [];
    const list = Array.isArray(payload) ? payload : Array.isArray(payload.sources) ? payload.sources : [];
    return list.map((item, idx) => normalizeSource(item, idx));
  }

  function resolveCaseReferences(item) {
    const resolved = [];
    const seen = new Set();
    for (const ref of item.references) {
      let enriched = { ...ref };
      if (ref.id != null && state.sourcesById.has(ref.id)) {
        const src = state.sourcesById.get(ref.id);
        enriched = {
          id: src.id,
          title: ref.title && ref.title !== "แหล่งข้อมูลอ้างอิง" ? ref.title : src.title,
          organization: ref.organization || src.organization,
          url: ref.url || src.url,
        };
      }
      const key = `${enriched.url}|${enriched.title}`;
      if (!seen.has(key) && (enriched.url || enriched.title)) {
        seen.add(key);
        resolved.push(enriched);
      }
    }
    return resolved;
  }

  function formatDateDisplay(iso) {
    if (!iso) return "ยังไม่มีข้อมูลอัปเดต";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
  }

  function getScopedCases(options = { ignoreYear: false }) {
    const { province, year, category, search } = state.filters;
    const q = search.trim().toLowerCase();

    return state.cases.filter((c) => {
      if (province && c.province !== province) return false;
      if (!options.ignoreYear && year && String(c.year_be || "") !== String(year)) return false;
      if (category && c.category !== category) return false;
      if (q) {
        const hay = [
          c.case_title,
          c.summary,
          c.province,
          c.district,
          c.subdistrict,
          c.location_name,
          c.category,
          c.impact,
          c.legal_status,
          c.incident_date,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getYearsList(cases) {
    const set = new Set();
    for (const y of state.yearsBe) {
      const n = toNumOrNull(y);
      if (n) set.add(n);
    }
    for (const c of cases) {
      if (c.year_be) set.add(c.year_be);
    }
    return Array.from(set).sort((a, b) => a - b);
  }

  function computeYoY(casesForTrend) {
    const years = getYearsList(casesForTrend);
    if (years.length < 2 || casesForTrend.length === 0) {
      return { status: "insufficient_data", latestYear: years[years.length - 1] || null, prevYear: null, latestCount: 0, prevCount: 0, diff: 0, pct: null };
    }

    const countsByYear = new Map(years.map((y) => [y, 0]));
    for (const c of casesForTrend) {
      if (c.year_be && countsByYear.has(c.year_be)) {
        countsByYear.set(c.year_be, countsByYear.get(c.year_be) + 1);
      }
    }

    // Use the latest 2 years in the covered 5-year range
    const latestYear = years[years.length - 1];
    const prevYear = years[years.length - 2];
    const latestCount = countsByYear.get(latestYear) || 0;
    const prevCount = countsByYear.get(prevYear) || 0;
    const diff = latestCount - prevCount;
    const pct = prevCount > 0 ? Math.round((diff / prevCount) * 100) : null;
    const status = diff > 0 ? "up" : diff < 0 ? "down" : "flat";

    return { status, latestYear, prevYear, latestCount, prevCount, diff, pct };
  }

  function updateStatusBanner() {
    els.statusDot.classList.remove("ready", "error");
    if (state.status === "error") {
      els.statusDot.classList.add("error");
      els.statusLabel.textContent = "ไม่สามารถโหลดไฟล์ข้อมูลได้";
      els.statusUpdated.textContent = "ตรวจสอบไฟล์ data/cases_by_province_year.json";
      return;
    }
    if (state.cases.length === 0) {
      els.statusLabel.textContent = "แดชบอร์ดพร้อมใช้งาน • รอข้อมูลจริง";
      els.statusUpdated.textContent = "ยังไม่มีเคสที่นำเข้า (Schema v1.1)";
      return;
    }
    els.statusDot.classList.add("ready");
    els.statusLabel.textContent = `พร้อมใช้งาน (${state.cases.length.toLocaleString("th-TH")} เคส)`;
    els.statusUpdated.textContent = `อัปเดตล่าสุด: ${formatDateDisplay(state.updatedAt)}`;
  }

  function updateActiveScopeText() {
    const parts = [
      state.filters.province ? `จังหวัด${state.filters.province}` : "ภาพรวมทั้งประเทศ",
      state.filters.year ? `ปี พ.ศ. ${state.filters.year}` : "ทุกปี",
      state.filters.category || "ทุกประเภทปัญหา",
    ];
    if (state.filters.search.trim()) {
      parts.push(`คำค้น "${state.filters.search.trim()}"`);
    }
    els.activeScopeText.textContent = `กำลังแสดง: ${parts.join(" • ")}`;
  }

  function renderKpis(filteredCases, trendCases) {
    const provinces = new Set(
      filteredCases
        .map((c) => c.province)
        .filter((p) => p && p !== "ไม่ระบุ" && p !== "ไม่ระบุจังหวัด")
    );
    const mappedCount = filteredCases.filter((c) => c.has_coords).length;
    const years = getYearsList(filteredCases);

    els.kpiTotalCases.textContent = filteredCases.length.toLocaleString("th-TH");
    els.kpiCasesScope.textContent = state.filters.province
      ? `เฉพาะจังหวัด${state.filters.province}${state.filters.year ? ` ปี พ.ศ. ${state.filters.year}` : ""}`
      : state.filters.year
      ? `ทั้งประเทศ ปี พ.ศ. ${state.filters.year}`
      : "ภาพรวมทั้งประเทศ (ย้อนหลัง 5 ปี)";

    els.kpiTotalProvinces.textContent = provinces.size.toLocaleString("th-TH");
    els.kpiMappedNote.textContent = `ปักหมุดบนแผนที่ได้ ${mappedCount.toLocaleString("th-TH")} / ${filteredCases.length.toLocaleString("th-TH")} เคส`;
    els.kpiTotalSources.textContent = state.sources.length.toLocaleString("th-TH");
    els.kpiYearRange.textContent =
      years.length === 0
        ? "ช่วงปี: —"
        : years.length === 1
        ? `ช่วงปี: พ.ศ. ${years[0]}`
        : `ช่วงปี: พ.ศ. ${years[0]}–${years[years.length - 1]}`;

    // YoY Trend KPI
    const yoy = computeYoY(trendCases);
    els.kpiTrendCard.classList.remove("is-up", "is-down", "is-flat");

    if (yoy.status === "insufficient_data") {
      els.kpiYoyValue.textContent = "—";
      els.kpiYoyNote.textContent = "รอข้อมูลอย่างน้อย 2 ปีเพื่อคำนวณแนวโน้ม";
      return;
    }

    const pctText = yoy.pct !== null ? ` (${yoy.pct > 0 ? "+" : ""}${yoy.pct}%)` : "";
    if (yoy.status === "up") {
      els.kpiTrendCard.classList.add("is-up");
      els.kpiYoyValue.textContent = `▲ เพิ่มขึ้น +${yoy.diff}${pctText}`;
    } else if (yoy.status === "down") {
      els.kpiTrendCard.classList.add("is-down");
      els.kpiYoyValue.textContent = `▼ ลดลง ${yoy.diff}${pctText}`;
    } else {
      els.kpiTrendCard.classList.add("is-flat");
      els.kpiYoyValue.textContent = "▬ คงที่ (0)";
    }
    els.kpiYoyNote.textContent = `พ.ศ. ${yoy.latestYear} (${yoy.latestCount} เคส) เทียบ พ.ศ. ${yoy.prevYear} (${yoy.prevCount} เคส)`;
  }

  function renderTrendChart(trendCases) {
    const scopeLabel = state.filters.province ? `จังหวัด${state.filters.province}` : "ภาพรวมทั้งประเทศ";
    els.trendChartTitle.textContent = `แนวโน้มจำนวนเคสรายปี — ${scopeLabel}`;

    if (trendCases.length === 0) {
      if (state.chart) {
        state.chart.destroy();
        state.chart = null;
      }
      els.trendChartCanvas.hidden = true;
      els.trendChartEmpty.hidden = false;
      els.trendSummaryCallout.hidden = true;
      els.trendChartEmpty.innerHTML =
        state.cases.length === 0
          ? `<strong>กำลังรอข้อมูลจริงสำหรับกราฟแนวโน้ม 5 ปี</strong>
             <p>เมื่อนำเข้าไฟล์ <code>data/cases_by_province_year.json</code> แล้ว ระบบจะแสดงกราฟเส้นแนวโน้มและสัดส่วนรายปีโดยอัตโนมัติ</p>`
          : `<strong>ไม่พบเคสตามตัวกรองที่เลือก</strong>
             <p>ลองเปลี่ยนประเภทปัญหาหรือกดล้างตัวกรองเพื่อดูแนวโน้มรายปี</p>`;
      return;
    }

    const years = getYearsList(trendCases);
    const labels = years.map((y) => `พ.ศ. ${y}`);
    const categories = state.categories.length > 0 ? state.categories : Object.keys(CATEGORY_META);

    const totals = years.map((y) => trendCases.filter((c) => c.year_be === y).length);
    const barDatasets = categories.map((cat) => {
      const info = getCategoryInfo(cat);
      return {
        type: "bar",
        label: cat,
        data: years.map((y) => trendCases.filter((c) => c.year_be === y && c.category === cat).length),
        backgroundColor: info.color,
        borderRadius: 5,
        stack: "cases",
        order: 2,
      };
    });

    const lineDataset = {
      type: "line",
      label: "จำนวนเคสรวม",
      data: totals,
      borderColor: "#0f5c4d",
      backgroundColor: "#0f5c4d",
      borderWidth: 2.5,
      tension: 0.25,
      pointRadius: 4.5,
      pointHoverRadius: 6,
      fill: false,
      order: 1,
    };

    if (typeof window.Chart === "function") {
      els.trendChartCanvas.hidden = false;
      els.trendChartEmpty.hidden = true;
      if (state.chart) state.chart.destroy();

      state.chart = new window.Chart(els.trendChartCanvas, {
        data: {
          labels,
          datasets: [lineDataset, ...barDatasets],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          onClick: (_evt, elements) => {
            if (!elements || elements.length === 0) return;
            const yearClicked = String(years[elements[0].index]);
            state.filters.year = state.filters.year === yearClicked ? "" : yearClicked;
            els.filterYear.value = state.filters.year;
            renderAll();
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => (items[0] ? items[0].label : ""),
              },
            },
          },
          scales: {
            x: { stacked: true, grid: { display: false } },
            y: {
              stacked: true,
              beginAtZero: true,
              ticks: { precision: 0 },
              grid: { color: "#e8eff3" },
            },
          },
        },
      });
    } else {
      // Offline fallback if Chart.js CDN is unreachable
      els.trendChartCanvas.hidden = true;
      els.trendChartEmpty.hidden = false;
      const maxVal = Math.max(...totals, 1);
      els.trendChartEmpty.innerHTML = years
        .map((y, idx) => {
          const cnt = totals[idx];
          const pct = Math.round((cnt / maxVal) * 100);
          return `<div class="cat-row" style="text-align:left; margin-bottom:8px;">
            <div class="cat-row-head"><span class="cat-name">พ.ศ. ${y}</span><span class="cat-count">${cnt} เคส</span></div>
            <div class="cat-track"><div class="cat-fill" style="width:${Math.max(4, pct)}%; background:#0f5c4d;"></div></div>
          </div>`;
        })
        .join("");
    }

    const yoy = computeYoY(trendCases);
    if (yoy.status !== "insufficient_data") {
      const dirWord =
        yoy.status === "up"
          ? `เพิ่มขึ้น ${yoy.diff} เคส`
          : yoy.status === "down"
          ? `ลดลง ${Math.abs(yoy.diff)} เคส`
          : "เท่าเดิม";
      const pctWord = yoy.pct !== null ? ` (${yoy.pct > 0 ? "+" : ""}${yoy.pct}%)` : "";
      els.trendSummaryCallout.hidden = false;
      els.trendSummaryCallout.innerHTML = `<strong>สรุปแนวโน้ม (${esc(scopeLabel)}):</strong> ปี พ.ศ. ${yoy.latestYear} พบ ${yoy.latestCount.toLocaleString("th-TH")} เคส เทียบกับปี พ.ศ. ${yoy.prevYear} (${yoy.prevCount.toLocaleString("th-TH")} เคส) — <strong>${esc(dirWord)}${esc(pctWord)}</strong>`;
    } else {
      els.trendSummaryCallout.hidden = true;
    }
  }

  function renderCategoryBreakdown(filteredCases) {
    if (filteredCases.length === 0) {
      els.categoryBreakdown.innerHTML = `
        <div class="empty-state">
          <strong>ยังไม่มีข้อมูลสัดส่วนประเภทปัญหา</strong>
          <p>ระบบจะคำนวณสัดส่วนขยะอุตสาหกรรม สารพิษ และขยะอิเล็กทรอนิกส์ตามตัวกรองที่เลือก</p>
        </div>
      `;
      return;
    }

    const counts = new Map();
    for (const c of filteredCases) {
      counts.set(c.category, (counts.get(c.category) || 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const total = filteredCases.length;

    els.categoryBreakdown.innerHTML = sorted
      .map(([cat, count]) => {
        const pct = Math.round((count / total) * 100);
        const info = getCategoryInfo(cat);
        return `
          <div class="cat-row">
            <div class="cat-row-head">
              <span class="cat-name"><i class="dot" style="background:${info.color}"></i>${esc(cat)}</span>
              <span class="cat-count">${count.toLocaleString("th-TH")} เคส (${pct}%)</span>
            </div>
            <div class="cat-track">
              <div class="cat-fill" style="width:${Math.max(4, pct)}%; background:${info.color};"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function ensureMapInitialized() {
    if (state.map) return true;
    if (typeof window.L !== "object") {
      els.mapStatsText.textContent = "ไม่สามารถโหลดแผนที่ Leaflet ได้ในขณะนี้ (ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต)";
      els.mapOverlayNotice.hidden = false;
      els.mapOverlayNotice.textContent = "แผนที่ต้องเชื่อมต่อ CDN ของ Leaflet และ OpenStreetMap";
      return false;
    }

    state.map = window.L.map(els.mapContainer, {
      center: THAILAND_CENTER,
      zoom: THAILAND_ZOOM,
      scrollWheelZoom: true,
    });

    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(state.map);

    state.markerLayer = window.L.layerGroup().addTo(state.map);
    return true;
  }

  function renderMap(filteredCases) {
    if (!ensureMapInitialized()) return;

    state.markerLayer.clearLayers();
    state.markersByCaseId.clear();

    const mappable = filteredCases.filter((c) => c.has_coords);
    const unmappedCount = filteredCases.length - mappable.length;

    if (state.cases.length === 0) {
      els.mapStatsText.textContent = "แผนที่พร้อมปักหมุด • กำลังรอข้อมูลพิกัดจริงจากระบบประมวลผลข้อมูล";
      els.mapOverlayNotice.hidden = false;
      els.mapOverlayNotice.textContent =
        "เมื่อข้อมูลจริงพร้อมพิกัด (latitude, longitude, location_precision) ถูกนำเข้า ระบบจะปักหมุดและซูมตามจังหวัดที่เลือกโดยอัตโนมัติ";
      state.map.setView(THAILAND_CENTER, THAILAND_ZOOM);
      return;
    }

    els.mapStatsText.textContent = `แสดงหมุด ${mappable.length.toLocaleString("th-TH")} จุด${
      unmappedCount > 0 ? ` (อีก ${unmappedCount.toLocaleString("th-TH")} เคสยังไม่มีพิกัดแผนที่)` : ""
    }`;

    if (mappable.length === 0) {
      els.mapOverlayNotice.hidden = false;
      els.mapOverlayNotice.textContent = "ไม่พบเคสที่มีพิกัดแผนที่ตามตัวกรองปัจจุบัน";
      state.map.setView(THAILAND_CENTER, THAILAND_ZOOM);
      return;
    }

    els.mapOverlayNotice.hidden = true;
    const bounds = [];

    // Spread markers that share identical coordinates (e.g. province centroids) into a readable micro-ring
    const coordGroups = new Map();
    for (const item of mappable) {
      const key = `${item.latitude.toFixed(4)},${item.longitude.toFixed(4)}`;
      if (!coordGroups.has(key)) coordGroups.set(key, []);
      coordGroups.get(key).push(item);
    }

    for (const group of coordGroups.values()) {
      const groupSize = group.length;
      group.forEach((item, idx) => {
        const catInfo = getCategoryInfo(item.category);
        const precInfo = getPrecisionInfo(item.location_precision, item.has_coords);

        let displayLat = item.latitude;
        let displayLng = item.longitude;
        if (groupSize > 1) {
          const angle = (2 * Math.PI * idx) / groupSize;
          const offset = 0.018;
          displayLat = item.latitude + Math.sin(angle) * offset;
          displayLng = item.longitude + Math.cos(angle) * offset;
        }
        const latLng = [displayLat, displayLng];
        bounds.push(latLng);

        // Soft accuracy halo for non-exact precision
        if (precInfo.halo > 0) {
          window.L.circleMarker(latLng, {
            radius: precInfo.halo,
            color: catInfo.color,
            weight: 1,
            dashArray: item.location_precision === "province" ? "4 4" : "2 3",
            fillColor: catInfo.color,
            fillOpacity: 0.12,
            interactive: false,
          }).addTo(state.markerLayer);
        }

        const marker = window.L.circleMarker(latLng, {
          radius: precInfo.radius,
          color: "#ffffff",
          weight: 2,
          fillColor: catInfo.color,
          fillOpacity: 0.92,
        });

        const refs = resolveCaseReferences(item);
        const firstRef = refs.find((r) => r.url);
        const yearLabel = item.year_be ? `พ.ศ. ${item.year_be}` : "ไม่ระบุปี";

        const popupHtml = `
          <div>
            <div class="badge-row">
              <span class="badge badge-year">${esc(yearLabel)}</span>
              <span class="badge ${catInfo.badgeClass}">${esc(item.category)}</span>
              <span class="badge badge-precision">${esc(precInfo.label)}</span>
            </div>
            <div class="popup-title">${esc(item.case_title)}</div>
            <div class="popup-meta"><strong>พื้นที่:</strong> ${esc(formatLocationLine(item))}</div>
            <div class="popup-meta"><strong>สถานะคดี:</strong> ${esc(item.legal_status)}</div>
            <div class="popup-actions">
              <button type="button" class="btn btn-primary btn-sm" data-popup-open-case="${esc(item.id)}">ดูรายละเอียดเต็ม</button>
              ${
                firstRef
                  ? `<a class="btn btn-secondary btn-sm" href="${esc(firstRef.url)}" target="_blank" rel="noopener noreferrer">แหล่งอ้างอิง &nearr;</a>`
                  : ""
              }
            </div>
          </div>
        `;

        marker.bindPopup(popupHtml, { maxWidth: 320 });
        marker.addTo(state.markerLayer);
        state.markersByCaseId.set(String(item.id), { marker, latLng });
      });
    }

    if (bounds.length === 1) {
      const targetZoom = state.filters.province ? 11 : 10;
      state.map.setView(bounds[0], targetZoom);
    } else if (bounds.length > 1) {
      state.map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
    }
  }

  function syncUrlWithFilters() {
    if (!window.history || typeof window.history.replaceState !== "function") return;
    const params = new URLSearchParams(window.location.search);
    if (state.filters.province) params.set("province", state.filters.province);
    else params.delete("province");
    if (state.filters.year) params.set("year", state.filters.year);
    else params.delete("year");
    if (state.filters.category) params.set("category", state.filters.category);
    else params.delete("category");

    const qs = params.toString();
    const hash = location.hash && location.hash.startsWith("#case-") ? location.hash : "";
    const nextUrl = `${location.pathname}${qs ? `?${qs}` : ""}${hash}`;
    window.history.replaceState(null, "", nextUrl);
  }

  function applyFiltersFromUrl() {
    const params = new URLSearchParams(window.location.search);
    let prov = params.get("province") || "";
    if (!prov && location.hash.startsWith("#province=")) {
      prov = decodeURIComponent(location.hash.slice("#province=".length));
    }
    const year = params.get("year") || "";
    const category = params.get("category") || "";

    if (prov && state.provinceStats.some((p) => p.name === prov)) {
      state.filters.province = prov;
      els.filterProvince.value = prov;
      if (els.filterProvinceSearch) els.filterProvinceSearch.value = prov;
    }
    if (year && Array.from(els.filterYear.options).some((o) => o.value === year)) {
      state.filters.year = year;
      els.filterYear.value = year;
    }
    if (category && Array.from(els.filterCategory.options).some((o) => o.value === category)) {
      state.filters.category = category;
      els.filterCategory.value = category;
    }
  }

  function setProvinceFilter(provinceName) {
    state.filters.province = provinceName || "";
    els.filterProvince.value = state.filters.province;
    if (els.filterProvinceSearch) {
      els.filterProvinceSearch.value = state.filters.province;
      state.filters.provinceQuery = "";
    }
    syncUrlWithFilters();
    renderAll();
  }

  function renderProvinceQuickChips() {
    if (!els.provinceQuickChips) return;
    if (state.provinceStats.length === 0) {
      els.provinceQuickChips.innerHTML = `<span class="muted-text">ยังไม่มีรายชื่อจังหวัด</span>`;
      if (els.btnToggleAllProvinces) els.btnToggleAllProvinces.hidden = true;
      return;
    }

    const q = (state.filters.provinceQuery || "").trim().toLowerCase();
    const matching = q
      ? state.provinceStats.filter((p) => p.name.toLowerCase().includes(q))
      : state.provinceStats;

    const MAX_DEFAULT = 10;
    const isExpanded = state.showAllProvinceChips || Boolean(q);
    const visible = isExpanded ? matching : matching.slice(0, MAX_DEFAULT);

    // Ensure currently selected province chip is always visible even when collapsed
    if (
      state.filters.province &&
      !visible.some((p) => p.name === state.filters.province)
    ) {
      const selectedObj = state.provinceStats.find((p) => p.name === state.filters.province);
      if (selectedObj) visible.unshift(selectedObj);
    }

    const allChip = `
      <button type="button" class="province-chip${state.filters.province === "" ? " active" : ""}" data-quick-province="">
        แสดงทุกจังหวัด <span class="province-chip-count">(${state.cases.length.toLocaleString("th-TH")})</span>
      </button>
    `;

    const chipsHtml =
      visible.length > 0
        ? visible
            .map(
              (p) => `
                <button type="button" class="province-chip${state.filters.province === p.name ? " active" : ""}" data-quick-province="${esc(p.name)}">
                  ${esc(p.name)} <span class="province-chip-count">(${p.count.toLocaleString("th-TH")})</span>
                </button>
              `
            )
            .join("")
        : `<span class="muted-text">ไม่พบจังหวัดที่ตรงกับ "${esc(state.filters.provinceQuery)}"</span>`;

    els.provinceQuickChips.innerHTML = allChip + chipsHtml;

    if (els.btnToggleAllProvinces) {
      if (!q && matching.length > MAX_DEFAULT) {
        els.btnToggleAllProvinces.hidden = false;
        els.btnToggleAllProvinces.textContent = state.showAllProvinceChips
          ? "ย่อรายชื่อจังหวัด"
          : `ดูครบทั้ง ${matching.length} จังหวัด`;
      } else {
        els.btnToggleAllProvinces.hidden = true;
      }
    }

    els.provinceQuickChips.querySelectorAll("[data-quick-province]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prov = btn.getAttribute("data-quick-province") || "";
        setProvinceFilter(prov);
      });
    });
  }

  function renderProvinceYearMatrix() {
    if (state.cases.length === 0) {
      els.provinceMatrixContainer.innerHTML = `
        <div class="empty-state">
          <strong>ยังไม่มีตารางสรุปรายจังหวัดและรายปี</strong>
          <p>เมื่อนำเข้าข้อมูลจริง ตารางนี้จะแสดงจำนวนเคสรายปีและแนวโน้มเพิ่ม-ลดของแต่ละจังหวัด โดยคลิกเพื่อกรองแดชบอร์ดและซูมแผนที่ได้ทันที</p>
        </div>
      `;
      return;
    }

    const years = getYearsList(state.cases);
    const matrixSourceCases = state.filters.province
      ? state.cases.filter((c) => c.province === state.filters.province)
      : state.cases;
    const provinceMap = new Map();

    for (const c of matrixSourceCases) {
      if (!provinceMap.has(c.province)) {
        provinceMap.set(c.province, { total: 0, byYear: new Map(), cases: [] });
      }
      const entry = provinceMap.get(c.province);
      entry.total += 1;
      entry.cases.push(c);
      if (c.year_be) {
        entry.byYear.set(c.year_be, (entry.byYear.get(c.year_be) || 0) + 1);
      }
    }

    const provinces = Array.from(provinceMap.entries()).sort((a, b) => {
      if (b[1].total !== a[1].total) return b[1].total - a[1].total;
      return a[0].localeCompare(b[0], "th");
    });

    const headerCells = years.map((y) => `<th>พ.ศ. ${esc(y)}</th>`).join("");
    const bodyRows = provinces
      .map(([province, info]) => {
        const yearCells = years
          .map((y) => {
            const cnt = info.byYear.get(y) || 0;
            if (cnt === 0) return `<td><span class="matrix-zero">—</span></td>`;
            return `<td><button type="button" class="matrix-cell-btn" data-prov="${esc(province)}" data-year="${esc(y)}">${cnt}</button></td>`;
          })
          .join("");

        const precomputed = state.provinceSummary[province];
        const yoy = precomputed
          ? { status: precomputed.trend || "insufficient_data", diff: precomputed.yoy_change || 0 }
          : computeYoY(info.cases);

        let trendBadge = `<span class="muted-text">—</span>`;
        if (yoy.status === "up") {
          trendBadge = `<span class="trend-pill up">▲ +${Math.abs(yoy.diff)}</span>`;
        } else if (yoy.status === "down") {
          trendBadge = `<span class="trend-pill down">▼ -${Math.abs(yoy.diff)}</span>`;
        } else if (yoy.status === "flat") {
          trendBadge = `<span class="trend-pill flat">▬ คงที่</span>`;
        }

        return `
          <tr>
            <td><button type="button" class="province-link-btn" data-prov="${esc(province)}" data-year="">${esc(province)}</button></td>
            ${yearCells}
            <td><strong>${info.total.toLocaleString("th-TH")}</strong></td>
            <td>${trendBadge}</td>
          </tr>
        `;
      })
      .join("");

    const filterBanner = state.filters.province
      ? `<div class="matrix-filter-banner">
          <span>กำลังแสดงตารางเฉพาะจังหวัด<strong>${esc(state.filters.province)}</strong></span>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-matrix-show-all">แสดงทุกจังหวัดในตาราง</button>
        </div>`
      : "";

    els.provinceMatrixContainer.innerHTML = `
      ${filterBanner}
      <table class="matrix-table">
        <thead>
          <tr>
            <th>จังหวัด</th>
            ${headerCells}
            <th>รวม</th>
            <th>แนวโน้มล่าสุด</th>
          </tr>
        </thead>
        <tbody>
          ${bodyRows}
        </tbody>
      </table>
    `;

    const showAllBtn = document.getElementById("btn-matrix-show-all");
    if (showAllBtn) {
      showAllBtn.addEventListener("click", () => setProvinceFilter(""));
    }

    els.provinceMatrixContainer.querySelectorAll("[data-prov]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prov = btn.getAttribute("data-prov") || "";
        const year = btn.getAttribute("data-year") || "";
        state.filters.province = prov;
        state.filters.year = year;
        els.filterProvince.value = prov;
        if (els.filterProvinceSearch) els.filterProvinceSearch.value = prov;
        els.filterYear.value = year;
        syncUrlWithFilters();
        renderAll();
        document.getElementById("cases").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function populateFilterOptions() {
    const provCountMap = new Map();
    for (const c of state.cases) {
      if (!c.province) continue;
      provCountMap.set(c.province, (provCountMap.get(c.province) || 0) + 1);
    }

    // Sort by case count descending (with "ไม่ระบุ" at end) for quick chips
    state.provinceStats = Array.from(provCountMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        const aUnk = a.name === "ไม่ระบุ" || a.name === "ไม่ระบุจังหวัด" ? 1 : 0;
        const bUnk = b.name === "ไม่ระบุ" || b.name === "ไม่ระบุจังหวัด" ? 1 : 0;
        if (aUnk !== bUnk) return aUnk - bUnk;
        if (b.count !== a.count) return b.count - a.count;
        return a.name.localeCompare(b.name, "th");
      });

    // Sort Thai alphabetical for dropdown (with "ไม่ระบุ" at end)
    const dropdownProvs = state.provinceStats.slice().sort((a, b) => {
      const aUnk = a.name === "ไม่ระบุ" || a.name === "ไม่ระบุจังหวัด" ? 1 : 0;
      const bUnk = b.name === "ไม่ระบุ" || b.name === "ไม่ระบุจังหวัด" ? 1 : 0;
      if (aUnk !== bUnk) return aUnk - bUnk;
      return a.name.localeCompare(b.name, "th");
    });

    const namedProvCount = state.provinceStats.filter(
      (p) => p.name !== "ไม่ระบุ" && p.name !== "ไม่ระบุจังหวัด"
    ).length;

    const years = getYearsList(state.cases).slice().reverse();
    const categories = Array.from(
      new Set([...state.categories, ...state.cases.map((c) => c.category).filter(Boolean)])
    );

    els.filterProvince.innerHTML =
      `<option value="">ทุกจังหวัด (${namedProvCount} จังหวัด • ${state.cases.length} เคส)</option>` +
      dropdownProvs
        .map((p) => `<option value="${esc(p.name)}">${esc(p.name)} (${p.count} เคส)</option>`)
        .join("");

    if (els.provinceDatalist) {
      els.provinceDatalist.innerHTML = dropdownProvs
        .map((p) => `<option value="${esc(p.name)}">${esc(p.name)} (${p.count} เคส)</option>`)
        .join("");
    }

    els.filterYear.innerHTML =
      `<option value="">ทุกปี (${years.length})</option>` +
      years.map((y) => `<option value="${esc(y)}">พ.ศ. ${esc(y)} (ค.ศ. ${esc(y - 543)})</option>`).join("");

    els.filterCategory.innerHTML =
      `<option value="">ทุกประเภท (${categories.length})</option>` +
      categories.map((cat) => `<option value="${esc(cat)}">${esc(cat)}</option>`).join("");
  }

  function renderCases(filteredCases) {
    if (state.cases.length === 0) {
      els.resultsCount.textContent = "แสดง 0 รายการ";
      els.casesList.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <strong>ยังไม่มีรายการเคสในระบบ</strong>
          <p>หน้าเว็บพร้อมแสดงรายละเอียดพื้นที่ พิกัดแผนที่ ผลกระทบ สถานะคดีความ และแหล่งอ้างอิงทันทีที่ได้รับไฟล์ข้อมูลจริง</p>
        </div>
      `;
      return;
    }

    const sorted = filteredCases.slice().sort((a, b) => {
      if (state.filters.sort === "year_asc") {
        return (a.year_be || 0) - (b.year_be || 0) || a.province.localeCompare(b.province, "th");
      }
      if (state.filters.sort === "province_asc") {
        return a.province.localeCompare(b.province, "th") || (b.year_be || 0) - (a.year_be || 0);
      }
      return (b.year_be || 0) - (a.year_be || 0) || a.province.localeCompare(b.province, "th");
    });

    els.resultsCount.textContent = `แสดง ${sorted.length.toLocaleString("th-TH")} จากทั้งหมด ${state.cases.length.toLocaleString("th-TH")} รายการ`;

    if (sorted.length === 0) {
      els.casesList.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <strong>ไม่พบเคสที่ตรงกับเงื่อนไขการค้นหา</strong>
          <p>ลองเปลี่ยนจังหวัด ปี ประเภทปัญหา หรือกดปุ่ม "ล้างตัวกรองทั้งหมด"</p>
        </div>
      `;
      return;
    }

    els.casesList.innerHTML = sorted
      .map((item) => {
        const refs = resolveCaseReferences(item);
        const catInfo = getCategoryInfo(item.category);
        const precInfo = getPrecisionInfo(item.location_precision, item.has_coords);
        const yearBadge = item.year_be ? `พ.ศ. ${item.year_be}` : "ไม่ระบุปี";
        const firstRefLink = refs.find((r) => r.url);

        const firstRefIsHomepage = firstRefLink ? isHomepageOrIndexUrl(firstRefLink.url) : false;

        return `
          <article class="case-card">
            <div class="badge-row">
              <span class="badge badge-year">${esc(yearBadge)}</span>
              <span class="badge badge-province">${esc(item.province)}</span>
              <span class="badge ${catInfo.badgeClass}">${esc(item.category)}</span>
              <span class="badge badge-precision">${esc(precInfo.label)}</span>
            </div>
            <h3 class="case-title">
              <button type="button" class="case-title-btn" data-open-case="${esc(item.id)}">${esc(item.case_title)}</button>
            </h3>
            <p class="case-summary">${esc(item.summary)}</p>
            <div class="case-meta-list">
              <div><strong>พื้นที่:</strong> ${esc(formatLocationLine(item))}</div>
              <div><strong>ผลกระทบ:</strong> ${esc(item.impact)}</div>
              <div><strong>สถานะคดี:</strong> ${esc(item.legal_status)}</div>
            </div>
            <div class="case-card-footer">
              ${
                firstRefLink
                  ? `<a href="${esc(firstRefLink.url)}" target="_blank" rel="noopener noreferrer" title="${firstRefIsHomepage ? "ลิงก์นี้ชี้ไปยังหน้าหลักของแหล่งที่มา" : "เปิดลิงก์ข่าวต้นฉบับ"}">${firstRefIsHomepage ? "หน้าหลักแหล่งที่มา" : `แหล่งอ้างอิง (${refs.length})`} &nearr;</a>`
                  : `<span class="muted-text">แหล่งอ้างอิง: ${refs.length} รายการ</span>`
              }
              <div class="case-footer-actions">
                ${
                  item.has_coords
                    ? `<button type="button" class="btn btn-secondary btn-sm" data-focus-map="${esc(item.id)}">ดูบนแผนที่</button>`
                    : ""
                }
                <button type="button" class="btn btn-primary btn-sm" data-open-case="${esc(item.id)}">ดูรายละเอียด</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    els.casesList.querySelectorAll("[data-focus-map]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-focus-map");
        const entry = state.markersByCaseId.get(String(id));
        if (entry && state.map) {
          document.getElementById("incident-map-section").scrollIntoView({ behavior: "smooth" });
          state.map.setView(entry.latLng, 12, { animate: true });
          entry.marker.openPopup();
        }
      });
    });
  }

  function openCaseModal(item) {
    const refs = resolveCaseReferences(item);
    const catInfo = getCategoryInfo(item.category);
    const precInfo = getPrecisionInfo(item.location_precision, item.has_coords);
    const yearText = item.year_be
      ? `พ.ศ. ${item.year_be}${item.year_ad ? ` (ค.ศ. ${item.year_ad})` : ""}`
      : "ไม่ระบุปี";

    els.modalBadges.innerHTML = `
      <span class="badge badge-year">${esc(yearText)}</span>
      <span class="badge badge-province">${esc(item.province)}</span>
      <span class="badge ${catInfo.badgeClass}">${esc(item.category)}</span>
      <span class="badge badge-precision">${esc(precInfo.label)}</span>
    `;
    els.modalTitle.textContent = item.case_title;

    const coordsText = item.has_coords
      ? `${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)} (${precInfo.label})`
      : "ไม่มีข้อมูลพิกัดแผนที่";

    const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(
      `${item.case_title} ${item.province !== "ไม่ระบุ" ? item.province : ""}`.trim()
    )}`;

    const refsHtml =
      refs.length > 0
        ? `<ul class="source-ref-list">
            ${refs
              .map((r) => {
                const org = r.organization ? ` (${esc(r.organization)})` : "";
                const isHome = isHomepageOrIndexUrl(r.url);
                return `<li class="source-ref-item">
                  <div><strong>${esc(r.title)}</strong>${org}</div>
                  ${
                    isHome
                      ? `<div class="source-ref-note">หมายเหตุ: ลิงก์ต้นทางที่บันทึกไว้เป็นหน้าหลัก/หน้าดัชนีของหน่วยงาน ไม่ใช่ลิงก์หน้าข่าวตรง</div>`
                      : ""
                  }
                  <div class="source-ref-actions">
                    ${
                      r.url
                        ? `<a class="btn btn-secondary btn-sm" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${isHome ? "เปิดหน้าหลักแหล่งที่มา" : "เปิดลิงก์ข่าวต้นฉบับ"} &nearr;</a>`
                        : ""
                    }
                    <a class="btn btn-primary btn-sm" href="${esc(googleSearchUrl)}" target="_blank" rel="noopener noreferrer">ค้นหาข่าวนี้เพิ่มเติมบน Google &nearr;</a>
                  </div>
                </li>`;
              })
              .join("")}
          </ul>`
        : `<p class="muted-text">ยังไม่มีลิงก์อ้างอิงที่ระบุ</p>`;

    els.modalBody.innerHTML = `
      <div class="detail-block">
        <h4>พื้นที่เกิดเหตุและพิกัด</h4>
        <p>${esc(formatLocationLine(item))}</p>
        <p class="muted-text">พิกัด: ${esc(coordsText)} • วันที่เกิดเหตุ/รายงาน: ${esc(item.incident_date)}</p>
      </div>
      <div class="detail-block">
        <h4>สรุปเหตุการณ์</h4>
        <p>${esc(item.summary)}</p>
      </div>
      <div class="detail-block">
        <h4>ผลกระทบต่อสิ่งแวดล้อมและประชาชน</h4>
        <p>${esc(item.impact)}</p>
      </div>
      <div class="detail-block">
        <h4>สถานะคดีความ / การดำเนินการของหน่วยงาน</h4>
        <p>${esc(item.legal_status)}</p>
      </div>
      <div class="detail-block">
        <h4>แหล่งข้อมูลอ้างอิง</h4>
        ${refsHtml}
      </div>
    `;

    els.modal.hidden = false;
    document.body.style.overflow = "hidden";
    if (window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState(null, "", `#case-${encodeURIComponent(String(item.id))}`);
    }
  }

  function closeCaseModal() {
    els.modal.hidden = true;
    document.body.style.overflow = "";
    if (window.history && typeof window.history.replaceState === "function" && location.hash.startsWith("#case-")) {
      window.history.replaceState(null, "", `${location.pathname}${location.search}`);
    }
  }

  function openCaseById(id) {
    const found = state.cases.find((c) => String(c.id) === String(id));
    if (found) openCaseModal(found);
  }

  function renderSources() {
    if (state.sources.length === 0) {
      els.sourcesCount.textContent = "0 แหล่งข้อมูล";
      els.sourcesList.innerHTML = `
        <div class="empty-state">
          <strong>ยังไม่มีรายการแหล่งข้อมูลอ้างอิง</strong>
          <p>เมื่อนำเข้าไฟล์ <code>data/sources.json</code> แล้ว รายชื่อหน่วยงาน รายงาน และลิงก์ข่าวทั้งหมดจะแสดงที่นี่</p>
        </div>
      `;
      return;
    }

    const q = state.filters.sourceSearch.trim().toLowerCase();
    const filtered = state.sources.filter((s) => {
      if (!q) return true;
      return [s.title, s.organization, s.source_type, s.notes, s.published_year]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });

    els.sourcesCount.textContent = `${filtered.length.toLocaleString("th-TH")} / ${state.sources.length.toLocaleString("th-TH")} แหล่งข้อมูล`;

    if (filtered.length === 0) {
      els.sourcesList.innerHTML = `
        <div class="empty-state">
          <strong>ไม่พบแหล่งข้อมูลที่ตรงกับคำค้นหา</strong>
          <p>ลองใช้คำค้นอื่น เช่น ชื่อหน่วยงาน หรือปีที่เผยแพร่</p>
        </div>
      `;
      return;
    }

    els.sourcesList.innerHTML = filtered
      .map((s) => {
        const metaParts = [
          s.organization,
          s.source_type ? `ประเภท: ${s.source_type}` : "",
          s.published_year ? `ปี ${s.published_year}` : "",
        ].filter(Boolean);

        return `
          <div class="source-item">
            <div class="source-main">
              <div class="source-title">${esc(s.title)}</div>
              <div class="source-meta">${esc(metaParts.join(" • "))}</div>
              ${s.notes ? `<div class="source-meta">${esc(s.notes)}</div>` : ""}
            </div>
            ${
              s.url
                ? `<a class="btn btn-secondary btn-sm" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">เปิดลิงก์ต้นฉบับ &nearr;</a>`
                : `<span class="muted-text">ไม่มีลิงก์ภายนอก</span>`
            }
          </div>
        `;
      })
      .join("");
  }

  function renderRegionalStats() {
    if (!els.regionalStatsGrid) return;
    if (!Array.isArray(state.regionalStats) || state.regionalStats.length === 0) {
      els.regionalStatsGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <strong>ยังไม่มีข้อมูลสถิติรายภาค</strong>
          <p>เมื่อนำเข้าไฟล์ <code>data/regional_stats.json</code> ระบบจะแสดงสถิติจากรายงาน สคพ.1–16 ที่นี่</p>
        </div>
      `;
      return;
    }

    const activeProv = state.filters.province;
    const sorted = state.regionalStats.slice().sort((a, b) => {
      const aMatch = activeProv && Array.isArray(a.provinces) && a.provinces.includes(activeProv) ? 1 : 0;
      const bMatch = activeProv && Array.isArray(b.provinces) && b.provinces.includes(activeProv) ? 1 : 0;
      return bMatch - aMatch;
    });

    els.regionalStatsGrid.innerHTML = sorted
      .map((item) => {
        const provs = Array.isArray(item.provinces) ? item.provinces : [];
        const isHighlighted = activeProv && provs.includes(activeProv);
        const pdfUrl = safeUrl(item.source_url);
        const provButtons = provs
          .map(
            (p) =>
              `<button type="button" class="regional-prov-btn${p === activeProv ? " active" : ""}" data-regional-prov="${esc(p)}">${esc(p)}</button>`
          )
          .join("");

        return `
          <article class="regional-card${isHighlighted ? " is-highlighted" : ""}">
            <div class="regional-card-head">
              <h3>${esc(item.epo || "สำนักงานสิ่งแวดล้อมฯ")}</h3>
              <span class="badge badge-year">พ.ศ. ${esc(item.year_be || "—")}</span>
            </div>
            <div class="regional-provinces">${provButtons}</div>
            <p class="regional-summary">${esc(item.summary || "")}</p>
            <div class="regional-footer">
              ${
                pdfUrl
                  ? `<a class="btn btn-secondary btn-sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener noreferrer">เปิดรายงาน PDF ต้นฉบับ &nearr;</a>`
                  : `<span class="muted-text">ไม่มีลิงก์รายงาน</span>`
              }
            </div>
          </article>
        `;
      })
      .join("");

    els.regionalStatsGrid.querySelectorAll("[data-regional-prov]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prov = btn.getAttribute("data-regional-prov") || "";
        const hasOption = state.provinceStats.some((p) => p.name === prov);
        if (!hasOption) return;
        setProvinceFilter(state.filters.province === prov ? "" : prov);
        document.getElementById("cases").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  function renderAll() {
    updateActiveScopeText();
    renderProvinceQuickChips();
    const filteredCases = getScopedCases({ ignoreYear: false });
    const trendCases = getScopedCases({ ignoreYear: true });

    renderKpis(filteredCases, trendCases);
    renderTrendChart(trendCases);
    renderCategoryBreakdown(filteredCases);
    renderMap(filteredCases);
    renderProvinceYearMatrix();
    renderCases(filteredCases);
    renderRegionalStats();
  }

  function bindEvents() {
    els.filterProvince.addEventListener("change", (e) => {
      setProvinceFilter(e.target.value);
    });
    if (els.filterProvinceSearch) {
      els.filterProvinceSearch.addEventListener("input", (e) => {
        const val = e.target.value.trim();
        state.filters.provinceQuery = val;
        const exact = state.provinceStats.find((p) => p.name === val);
        if (exact) {
          setProvinceFilter(exact.name);
        } else if (val === "" && state.filters.province) {
          setProvinceFilter("");
        } else {
          renderProvinceQuickChips();
        }
      });
      els.filterProvinceSearch.addEventListener("change", (e) => {
        const val = e.target.value.trim();
        if (!val) {
          setProvinceFilter("");
          return;
        }
        const match =
          state.provinceStats.find((p) => p.name === val) ||
          state.provinceStats.find((p) => p.name.includes(val));
        if (match) setProvinceFilter(match.name);
      });
    }
    if (els.btnToggleAllProvinces) {
      els.btnToggleAllProvinces.addEventListener("click", () => {
        state.showAllProvinceChips = !state.showAllProvinceChips;
        renderProvinceQuickChips();
      });
    }
    els.filterYear.addEventListener("change", (e) => {
      state.filters.year = e.target.value;
      syncUrlWithFilters();
      renderAll();
    });
    els.filterCategory.addEventListener("change", (e) => {
      state.filters.category = e.target.value;
      syncUrlWithFilters();
      renderAll();
    });
    els.filterSearch.addEventListener("input", (e) => {
      state.filters.search = e.target.value;
      renderAll();
    });
    els.sortCases.addEventListener("change", (e) => {
      state.filters.sort = e.target.value;
      renderCases(getScopedCases({ ignoreYear: false }));
    });
    els.btnResetFilters.addEventListener("click", () => {
      state.filters.province = "";
      state.filters.provinceQuery = "";
      state.filters.year = "";
      state.filters.category = "";
      state.filters.search = "";
      state.filters.sort = "year_desc";
      els.filterProvince.value = "";
      if (els.filterProvinceSearch) els.filterProvinceSearch.value = "";
      els.filterYear.value = "";
      els.filterCategory.value = "";
      els.filterSearch.value = "";
      els.sortCases.value = "year_desc";
      syncUrlWithFilters();
      renderAll();
    });
    els.filterSources.addEventListener("input", (e) => {
      state.filters.sourceSearch = e.target.value;
      renderSources();
    });

    els.modal.querySelectorAll("[data-close-modal]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        closeCaseModal();
      });
    });

    // Document-level event delegation for all "ดูรายละเอียด" buttons (cards, titles, Leaflet popups)
    document.addEventListener("click", (e) => {
      const target = e.target.closest("[data-open-case], [data-popup-open-case]");
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      const id = target.getAttribute("data-open-case") || target.getAttribute("data-popup-open-case");
      if (id) openCaseById(id);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !els.modal.hidden) closeCaseModal();
    });

    window.addEventListener("hashchange", () => {
      if (location.hash.startsWith("#case-")) {
        const id = decodeURIComponent(location.hash.slice("#case-".length));
        if (id) openCaseById(id);
      } else if (!els.modal.hidden) {
        closeCaseModal();
      }
    });

    const navLinks = Array.from(document.querySelectorAll(".nav-link"));
    navLinks.forEach((link) => {
      link.addEventListener("click", () => {
        navLinks.forEach((l) => l.classList.remove("active"));
        link.classList.add("active");
      });
    });
  }

  async function fetchJson(path) {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
    return response.json();
  }

  async function init() {
    bindEvents();
    try {
      const [casesPayload, sourcesPayload, regionalPayload] = await Promise.all([
        fetchJson(DATA_PATHS.cases),
        fetchJson(DATA_PATHS.sources),
        fetchJson(DATA_PATHS.regionalStats).catch(() => null),
      ]);

      state.sources = extractSourcesPayload(sourcesPayload);
      state.sourcesById = new Map(state.sources.map((s) => [s.id, s]));
      state.cases = extractCasesPayload(casesPayload);
      state.regionalStats = Array.isArray(regionalPayload?.regional_stats) ? regionalPayload.regional_stats : [];
      state.yearsBe = Array.isArray(casesPayload?.years_be) ? casesPayload.years_be : [];
      if (Array.isArray(casesPayload?.categories) && casesPayload.categories.length > 0) {
        state.categories = casesPayload.categories;
      }
      state.provinceSummary = casesPayload?.province_summary || {};
      state.updatedAt = casesPayload?.updated_at || casesPayload?.generated_at || sourcesPayload?.updated_at || null;
      state.status = "ready";
    } catch (err) {
      console.error("Failed to load waste dataset:", err);
      state.status = "error";
    }

    updateStatusBanner();
    populateFilterOptions();
    applyFiltersFromUrl();
    renderAll();
    renderSources();

    if (location.hash.startsWith("#case-")) {
      const initialId = decodeURIComponent(location.hash.slice("#case-".length));
      if (initialId) openCaseById(initialId);
    }
  }

  init();
})();
