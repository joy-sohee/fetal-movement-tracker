(() => {
  "use strict";

  const STORAGE_KEYS = {
    DATA: "fetalMovementTracker_v1_data",
    ACTIVE_SESSION: "fetalMovementTracker_v1_activeSession",
    ACTIVE_CONTRACTION: "fetalMovementTracker_v1_activeContraction",
    PREFS: "fetalMovementTracker_v1_prefs",
    PROFILE: "fetalMovementTracker_v1_profile",
    ALERT_NOTIFIED: "fetalMovementTracker_v1_alertNotified",
    MORNING_NOTIFIED: "fetalMovementTracker_v1_morningNotified",
    MORNING_DISMISSED: "fetalMovementTracker_v1_morningDismissed",
  };

  const CHANNEL_NAME = "fetalMovementTracker_sync_v1";
  const INSTANCE_ID = `inst_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const isWidgetMode = new URLSearchParams(window.location.search).get("widget") === "1";

  const RING_CIRCUMFERENCE = 2 * Math.PI * 76; // r = 76 -> 477.522
  const ONE_HOUR_MS = 60 * 60 * 1000;
  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const THEMES = {
    coral: { id: "coral", label: "코랄 피치(기본)", themeColor: "#FFF9F5" },
    lavender: { id: "lavender", label: "라벤더", themeColor: "#FAF8FF" },
    sage: { id: "sage", label: "세이지 그린", themeColor: "#F5FBF8" },
    sky: { id: "sky", label: "스카이 블루", themeColor: "#F5FAFF" },
  };

  // 앱 상태
  const state = {
    kicks: [],
    sessions: [],
    contractions: [],
    selectedFeeling: "톡톡",
    selectedType: "kick",
    selectedIntensity: "보통",
    selectedTags: [],
    lastAddedKickId: null,
    widgetLastAddedKickId: null,
    activeTab: "tab-record",
    sessionSubmode: "kick", // "kick" | "contraction"
    briefingDays: 7,
    appWatchStartedMs: Date.now(),
    appWatchDateKey: "",
    userProfile: {
      edd: "",
      babyNickname: "",
      hospitalPhone: "",
      sleepWindow: {
        enabled: true,
        start: "23:00",
        end: "07:30",
      },
      onboardingDone: false,
    },
    prefs: {
      syncSessionToDaily: true,
      floatingWidgetEnabled: true,
      floatingWidgetCollapsed: false,
      alertThresholdHours: 4,
      burstDebounceSec: 2,
      browserNotifyEnabled: false,
      morningReminderEnabled: true,
      hiccupTipSeen: false,
      theme: "coral",
    },
    activeSession: {
      sessionId: null,
      status: "idle", // "idle" | "running" | "paused" | "completed"
      kicksCount: 0,
      startedAt: null,
      completedAt: null,
      elapsedMsBeforePause: 0,
      lastStartedAtMs: null,
      linkedKickIds: [],
      oneHourNotified: false,
      twoHourNotified: false,
    },
    activeContraction: {
      isRunning: false,
      startedAtMs: null,
    },
  };

  let timerIntervalId = null;
  let contractionIntervalId = null;
  let relativeTimeIntervalId = null;
  let toastTimeoutId = null;
  let toastActionHandler = null;
  let modalConfirmHandler = null;
  let modalAltHandler = null;
  let syncChannel = null;
  let pipWindowRef = null;
  let pipRefs = null;
  let swRegistration = null;
  let deferredInstallPrompt = null;
  let isStandaloneApp = false;
  let isIosDevice = false;
  let screenWakeLockSentinel = null;
  let editingKickId = null;
  let editKickSelectedFeeling = "톡톡";
  let editKickSelectedType = "kick";
  let editKickSelectedIntensity = "보통";
  let editKickSelectedTags = [];
  let lastDeletedKickSnapshot = null;
  let lastDeletedContractionsSnapshot = null;

  // DOM 캐시
  const els = {};

  function cacheDom() {
    els.appShell = document.getElementById("appShell");
    els.headerAppTitle = document.getElementById("headerAppTitle");
    els.headerStageBtn = document.getElementById("headerStageBtn");
    els.todayDateLabel = document.getElementById("todayDateLabel");
    els.headerElapsedLabel = document.getElementById("headerElapsedLabel");
    els.activeSessionPill = document.getElementById("activeSessionPill");
    els.pillSessionText = document.getElementById("pillSessionText");
    els.headerInstallBtn = document.getElementById("headerInstallBtn");
    els.headerWidgetPopoutBtn = document.getElementById("headerWidgetPopoutBtn");

    // 장시간 태동 미기록 1단계 리마인드 배너
    els.inactivityAlertBanner = document.getElementById("inactivityAlertBanner");
    els.alertBannerIcon = document.getElementById("alertBannerIcon");
    els.alertBannerTitle = document.getElementById("alertBannerTitle");
    els.alertBannerElapsedBadge = document.getElementById("alertBannerElapsedBadge");
    els.alertBannerMessage = document.getElementById("alertBannerMessage");
    els.alertRecordNowBtn = document.getElementById("alertRecordNowBtn");
    els.alertStartSessionBtn = document.getElementById("alertStartSessionBtn");

    // 아침 기상 태동 리마인드 배너
    els.morningCheckBanner = document.getElementById("morningCheckBanner");
    els.morningBannerTitle = document.getElementById("morningBannerTitle");
    els.morningBannerTimeBadge = document.getElementById("morningBannerTimeBadge");
    els.morningBannerMessage = document.getElementById("morningBannerMessage");
    els.morningRecordNowBtn = document.getElementById("morningRecordNowBtn");
    els.morningDismissBtn = document.getElementById("morningDismissBtn");

    // 주수별 맞춤 안내 배너
    els.stageGuidanceBanner = document.getElementById("stageGuidanceBanner");
    els.stageGuideBtn = document.getElementById("stageGuideBtn");
    els.stageModeBadge = document.getElementById("stageModeBadge");
    els.stageBannerActionBtn = document.getElementById("stageBannerActionBtn");
    els.stageBannerTitle = document.getElementById("stageBannerTitle");
    els.stageBannerDesc = document.getElementById("stageBannerDesc");

    els.todayCountValue = document.getElementById("todayCountValue");
    els.todayHiccupSub = document.getElementById("todayHiccupSub");
    els.lastMovementTime = document.getElementById("lastMovementTime");
    els.lastMovementRelative = document.getElementById("lastMovementRelative");

    els.quickDetailsSummary = document.getElementById("quickDetailsSummary");
    els.quickDetailsToggleBtn = document.getElementById("quickDetailsToggleBtn");
    els.quickDetailsToggleText = document.getElementById("quickDetailsToggleText");
    els.quickDetailsDrawer = document.getElementById("quickDetailsDrawer");
    els.feelingChips = document.getElementById("feelingChips");
    els.intensityChips = document.getElementById("intensityChips");
    els.symptomTagChips = document.getElementById("symptomTagChips");
    els.quickMemoInput = document.getElementById("quickMemoInput");
    els.recordKickBtn = document.getElementById("recordKickBtn");
    els.kickBtnHint = document.getElementById("kickBtnHint");
    els.rippleLayer = document.getElementById("rippleLayer");
    els.recordHiccupBtn = document.getElementById("recordHiccupBtn");
    els.recordContractionShortcutBtn = document.getElementById("recordContractionShortcutBtn");
    els.recordContractionShortcutLabel = document.getElementById("recordContractionShortcutLabel");
    els.recordContractionShortcutElapsed = document.getElementById("recordContractionShortcutElapsed");
    els.hiccupFirstTip = document.getElementById("hiccupFirstTip");
    els.closeHiccupTipBtn = document.getElementById("closeHiccupTipBtn");

    els.undoBar = document.getElementById("undoBar");
    els.undoText = document.getElementById("undoText");
    els.undoLastBtn = document.getElementById("undoLastBtn");

    els.timelineCountBadge = document.getElementById("timelineCountBadge");
    els.todayTimelineList = document.getElementById("todayTimelineList");
    els.timelineEmptyState = document.getElementById("timelineEmptyState");

    // 탭 2 모드 전환 & 10회 집중 측정
    els.submodeKickBtn = document.getElementById("submodeKickBtn");
    els.submodeContractionBtn = document.getElementById("submodeContractionBtn");
    els.contractionLateTag = document.getElementById("contractionLateTag");
    els.kickSessionPanel = document.getElementById("kickSessionPanel");
    els.contractionTimerPanel = document.getElementById("contractionTimerPanel");

    els.sessionStatusBadge = document.getElementById("sessionStatusBadge");
    els.sessionOneHourNotice = document.getElementById("sessionOneHourNotice");
    els.sessionTwoHourAlert = document.getElementById("sessionTwoHourAlert");
    els.sessionCallHospitalBtn = document.getElementById("sessionCallHospitalBtn");
    els.sessionSetPhoneBtn = document.getElementById("sessionSetPhoneBtn");
    els.sessionViewSummaryBtn = document.getElementById("sessionViewSummaryBtn");
    els.sessionProgressCircle = document.getElementById("sessionProgressCircle");
    els.sessionTimerDisplay = document.getElementById("sessionTimerDisplay");
    els.sessionKickCount = document.getElementById("sessionKickCount");
    els.sessionCompleteBanner = document.getElementById("sessionCompleteBanner");
    els.sessionCompleteTitle = document.getElementById("sessionCompleteTitle");
    els.sessionCompleteSummary = document.getElementById("sessionCompleteSummary");
    els.sessionTapKickBtn = document.getElementById("sessionTapKickBtn");
    els.sessionStartPauseBtn = document.getElementById("sessionStartPauseBtn");
    els.sessionUndoKickBtn = document.getElementById("sessionUndoKickBtn");
    els.sessionResetBtn = document.getElementById("sessionResetBtn");
    els.syncSessionToDaily = document.getElementById("syncSessionToDaily");
    els.sessionWakeLockPill = document.getElementById("sessionWakeLockPill");
    els.sessionHistoryCount = document.getElementById("sessionHistoryCount");
    els.sessionHistoryList = document.getElementById("sessionHistoryList");
    els.sessionHistoryEmpty = document.getElementById("sessionHistoryEmpty");

    // 배뭉침·진통 타이머
    els.contractionStatusBadge = document.getElementById("contractionStatusBadge");
    els.contractionPatternAlert = document.getElementById("contractionPatternAlert");
    els.contractionPatternStats = document.getElementById("contractionPatternStats");
    els.contractionPatternDesc = document.getElementById("contractionPatternDesc");
    els.contractionPatternActions = document.getElementById("contractionPatternActions");
    els.contractionCallHospitalBtn = document.getElementById("contractionCallHospitalBtn");
    els.contractionSetPhoneBtn = document.getElementById("contractionSetPhoneBtn");
    els.contractionTimerLabel = document.getElementById("contractionTimerLabel");
    els.contractionTimerDisplay = document.getElementById("contractionTimerDisplay");
    els.contractionLastInterval = document.getElementById("contractionLastInterval");
    els.contractionAvgInterval = document.getElementById("contractionAvgInterval");
    els.contractionToggleBtn = document.getElementById("contractionToggleBtn");
    els.clearContractionsBtn = document.getElementById("clearContractionsBtn");
    els.contractionHistoryList = document.getElementById("contractionHistoryList");
    els.contractionHistoryEmpty = document.getElementById("contractionHistoryEmpty");

    // 진료실 브리핑 리포트 & 통계
    els.briefingPeriod7Btn = document.getElementById("briefingPeriod7Btn");
    els.briefingPeriod14Btn = document.getElementById("briefingPeriod14Btn");
    els.briefingWeekValue = document.getElementById("briefingWeekValue");
    els.briefingAvgSessionValue = document.getElementById("briefingAvgSessionValue");
    els.briefingAvgDailyValue = document.getElementById("briefingAvgDailyValue");
    els.briefingGoldenHourValue = document.getElementById("briefingGoldenHourValue");
    els.briefingHeatmapContainer = document.getElementById("briefingHeatmapContainer");
    els.briefingNotesCount = document.getElementById("briefingNotesCount");
    els.briefingTagSummary = document.getElementById("briefingTagSummary");
    els.briefingNotesList = document.getElementById("briefingNotesList");
    els.briefingNotesEmpty = document.getElementById("briefingNotesEmpty");
    els.briefingContractionBadge = document.getElementById("briefingContractionBadge");
    els.briefingContractionSummary = document.getElementById("briefingContractionSummary");
    els.briefingPreviewText = document.getElementById("briefingPreviewText");
    els.copyBriefingBtn = document.getElementById("copyBriefingBtn");

    // 색상 테마 선택
    els.themeSelectorGrid = document.getElementById("themeSelectorGrid");
    els.metaThemeColor = document.getElementById("metaThemeColor");

    els.peakHourBadge = document.getElementById("peakHourBadge");
    els.hourlyChartContainer = document.getElementById("hourlyChartContainer");
    els.weeklyAvgBadge = document.getElementById("weeklyAvgBadge");
    els.weeklyChartContainer = document.getElementById("weeklyChartContainer");
    els.totalKicksStored = document.getElementById("totalKicksStored");
    els.totalSessionsStored = document.getElementById("totalSessionsStored");
    els.exportJsonBtn = document.getElementById("exportJsonBtn");
    els.importJsonInput = document.getElementById("importJsonInput");
    els.resetAllDataBtn = document.getElementById("resetAllDataBtn");

    // 프로필 설정
    els.profileWeekBadge = document.getElementById("profileWeekBadge");
    els.prefEddInput = document.getElementById("prefEddInput");
    els.calculatedWeekPreview = document.getElementById("calculatedWeekPreview");
    els.prefBabyNicknameInput = document.getElementById("prefBabyNicknameInput");
    els.prefHospitalPhoneInput = document.getElementById("prefHospitalPhoneInput");
    els.prefSleepEnabled = document.getElementById("prefSleepEnabled");
    els.sleepTimeInputsWrap = document.getElementById("sleepTimeInputsWrap");
    els.prefSleepStart = document.getElementById("prefSleepStart");
    els.prefSleepEnd = document.getElementById("prefSleepEnd");
    els.prefMorningReminderEnabled = document.getElementById("prefMorningReminderEnabled");
    els.morningReminderTimeDesc = document.getElementById("morningReminderTimeDesc");
    els.testMorningNotificationBtn = document.getElementById("testMorningNotificationBtn");
    els.morningReminderStatusHint = document.getElementById("morningReminderStatusHint");
    els.saveProfileBtn = document.getElementById("saveProfileBtn");
    els.profileCallHospitalLink = document.getElementById("profileCallHospitalLink");

    // 카운팅 & 위젯 & 알림 설정
    els.burstDebounceChips = document.getElementById("burstDebounceChips");
    els.prefFloatingWidgetEnabled = document.getElementById("prefFloatingWidgetEnabled");
    els.openQuickWidgetBtn = document.getElementById("openQuickWidgetBtn");
    els.widgetSupportHint = document.getElementById("widgetSupportHint");
    els.thresholdStageHint = document.getElementById("thresholdStageHint");
    els.alertThresholdChips = document.getElementById("alertThresholdChips");
    els.prefBrowserNotifyEnabled = document.getElementById("prefBrowserNotifyEnabled");
    els.notifyPermissionStatus = document.getElementById("notifyPermissionStatus");
    els.testNotificationBtn = document.getElementById("testNotificationBtn");

    // PWA 설치 UI
    els.startConnectCard = document.getElementById("startConnectCard");
    els.startConnectSubtitle = document.getElementById("startConnectSubtitle");
    els.startInstallBox = document.getElementById("startInstallBox");
    els.startInstallDesc = document.getElementById("startInstallDesc");
    els.startInstallBtn = document.getElementById("startInstallBtn");
    els.startIosGuide = document.getElementById("startIosGuide");

    els.pwaInstallStatusBadge = document.getElementById("pwaInstallStatusBadge");
    els.pwaInstallStatusDesc = document.getElementById("pwaInstallStatusDesc");
    els.settingsInstallBtn = document.getElementById("settingsInstallBtn");

    // 인앱 플로팅 미니 위젯
    els.floatingQuickWidget = document.getElementById("floatingQuickWidget");
    els.fwExpandBtn = document.getElementById("fwExpandBtn");
    els.fwPillText = document.getElementById("fwPillText");
    els.fwPillKickBtn = document.getElementById("fwPillKickBtn");
    els.fwTodayCount = document.getElementById("fwTodayCount");
    els.fwAlertTag = document.getElementById("fwAlertTag");
    els.fwElapsedText = document.getElementById("fwElapsedText");
    els.fwQuickKickBtn = document.getElementById("fwQuickKickBtn");
    els.fwPopoutBtn = document.getElementById("fwPopoutBtn");
    els.fwCollapseBtn = document.getElementById("fwCollapseBtn");
    els.fwHideBtn = document.getElementById("fwHideBtn");

    // 독립 미니 위젯 뷰 (?widget=1)
    els.standaloneWidgetView = document.getElementById("standaloneWidgetView");
    els.standaloneRefs = {
      card: document.getElementById("standaloneWidgetCard"),
      title: document.getElementById("standaloneTitle"),
      alertBox: document.getElementById("standaloneAlertBox"),
      todayCount: document.getElementById("standaloneTodayCount"),
      subRow: document.getElementById("standaloneSubRow"),
      elapsed: document.getElementById("standaloneElapsed"),
      kickBtn: document.getElementById("standaloneKickBtn"),
      undoBar: document.getElementById("standaloneUndoBar"),
      undoText: document.getElementById("standaloneUndoText"),
      undoBtn: document.getElementById("standaloneUndoBtn"),
    };

    // 온보딩 & 2시간 안내 & 수정 모달
    els.onboardingModal = document.getElementById("onboardingModal");
    els.onbEddInput = document.getElementById("onbEddInput");
    els.onbWeekPreview = document.getElementById("onbWeekPreview");
    els.onbOptionalToggleBtn = document.getElementById("onbOptionalToggleBtn");
    els.onbOptionalToggleText = document.getElementById("onbOptionalToggleText");
    els.onbOptionalFields = document.getElementById("onbOptionalFields");
    els.onbBabyNicknameInput = document.getElementById("onbBabyNicknameInput");
    els.onbHospitalPhoneInput = document.getElementById("onbHospitalPhoneInput");
    els.onbSleepStart = document.getElementById("onbSleepStart");
    els.onbSleepEnd = document.getElementById("onbSleepEnd");
    els.onbSkipBtn = document.getElementById("onbSkipBtn");
    els.onbSaveBtn = document.getElementById("onbSaveBtn");

    els.editKickModal = document.getElementById("editKickModal");
    els.editKickModalTitle = document.getElementById("editKickModalTitle");
    els.editKickTimeInput = document.getElementById("editKickTimeInput");
    els.editKickFeelingGroup = document.getElementById("editKickFeelingGroup");
    els.editKickFeelingChips = document.getElementById("editKickFeelingChips");
    els.editKickIntensityGroup = document.getElementById("editKickIntensityGroup");
    els.editKickIntensityChips = document.getElementById("editKickIntensityChips");
    els.editKickTagChips = document.getElementById("editKickTagChips");
    els.editKickMemoInput = document.getElementById("editKickMemoInput");
    els.editKickCancelBtn = document.getElementById("editKickCancelBtn");
    els.editKickSaveBtn = document.getElementById("editKickSaveBtn");

    els.twoHourAlertModal = document.getElementById("twoHourAlertModal");
    els.twoHourModalMessage = document.getElementById("twoHourModalMessage");
    els.twoHourModalCallLink = document.getElementById("twoHourModalCallLink");
    els.twoHourModalSummaryBtn = document.getElementById("twoHourModalSummaryBtn");
    els.twoHourModalCloseBtn = document.getElementById("twoHourModalCloseBtn");

    // 주수별 태동 가이드 모달
    els.stageGuideModal = document.getElementById("stageGuideModal");
    els.stageGuideSubtitle = document.getElementById("stageGuideSubtitle");
    els.stageGuideUnsetNotice = document.getElementById("stageGuideUnsetNotice");
    els.stageGuideSetEddBtn = document.getElementById("stageGuideSetEddBtn");
    els.stageGuideList = document.getElementById("stageGuideList");
    els.stageGuideCloseTopBtn = document.getElementById("stageGuideCloseTopBtn");
    els.stageGuideEditWeekBtn = document.getElementById("stageGuideEditWeekBtn");
    els.stageGuideCloseBtn = document.getElementById("stageGuideCloseBtn");

    // 네비게이션 & 모달 & 토스트
    els.navItems = document.querySelectorAll(".nav-item");
    els.tabPanels = document.querySelectorAll(".tab-panel");
    els.confirmModal = document.getElementById("confirmModal");
    els.modalTitle = document.getElementById("modalTitle");
    els.modalMessage = document.getElementById("modalMessage");
    els.modalActions = document.getElementById("modalActions");
    els.toastBanner = document.getElementById("toastBanner");
    els.toastText = document.getElementById("toastText");
    els.toastActionBtn = document.getElementById("toastActionBtn");
  }

  // 유틸리티
  function generateId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function getLocalDateKey(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatKoreanDateHeader(date = new Date()) {
    const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
    const m = date.getMonth() + 1;
    const d = date.getDate();
    const w = weekdays[date.getDay()];
    return `${m}월 ${d}일 (${w}) · 오늘의 소중한 움직임`;
  }

  function formatKoreanTime(isoString) {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "-";
    const h = d.getHours();
    const min = String(d.getMinutes()).padStart(2, "0");
    const period = h < 12 ? "오전" : "오후";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${period} ${h12}:${min}`;
  }

  function formatKoreanDateTimeShort(isoString) {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "-";
    return `${d.getMonth() + 1}/${d.getDate()} ${formatKoreanTime(isoString)}`;
  }

  function formatElapsedFromMs(diffMs) {
    if (Number.isNaN(diffMs) || diffMs < 0) return "방금 전";
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 45) return "방금 전";
    const totalMins = Math.floor(diffSec / 60);
    if (totalMins < 1) return "방금 전";
    if (totalMins < 60) return `${totalMins}분 전`;
    const hours = Math.floor(totalMins / 60);
    const remMins = totalMins % 60;
    if (hours < 24) {
      return remMins > 0 ? `${hours}시간 ${remMins}분 경과` : `${hours}시간 경과`;
    }
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days}일 ${remHours}시간 경과` : `${days}일 경과`;
  }

  function formatTimerMMSS(totalMs) {
    const totalSec = Math.max(0, Math.floor(totalMs / 1000));
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hours > 0) {
      return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function formatDurationKorean(totalSec) {
    const s = Math.max(0, Math.round(totalSec));
    const hours = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const parts = [];
    if (hours > 0) parts.push(`${hours}시간`);
    if (mins > 0) parts.push(`${mins}분`);
    if (secs > 0 || parts.length === 0) parts.push(`${secs}초`);
    return parts.join(" ");
  }

  function getBabyDisplayName() {
    const raw = (state.userProfile.babyNickname || "").trim();
    return raw || "아기";
  }

  function getMorningBabyName() {
    const raw = (state.userProfile.babyNickname || "").trim();
    return raw || "우리 아기";
  }

  function formatBabyPossessive(rawName) {
    const name = String(rawName || "").trim() || "우리 아기";
    const lastChar = name.charCodeAt(name.length - 1);
    if (lastChar >= 0xAC00 && lastChar <= 0xD7A3 && (lastChar - 0xAC00) % 28 > 0) {
      return `${name}이의`;
    }
    return `${name}의`;
  }

  function getMorningReminderBody() {
    return `${formatBabyPossessive(getMorningBabyName())} 아침 첫 움직임은 느끼셨나요? 기상 후 가볍게 태동을 확인해 보세요.`;
  }

  function getWakeTimeParts(hhmm = state.userProfile.sleepWindow?.end) {
    const totalMins = parseTimeMinutes(hhmm || "07:30", 7 * 60 + 30);
    const hour = Math.floor(totalMins / 60);
    const minute = totalMins % 60;
    const formatted = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    return { hour, minute, totalMins, hhmm: formatted };
  }

  function formatClockKoreanFromParts(hour, minute) {
    const period = hour < 12 ? "오전" : "오후";
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${period} ${h12}:${String(minute).padStart(2, "0")}`;
  }

  function getLatestValidKickTimestampMs() {
    let latest = 0;
    state.kicks.forEach((k) => {
      if (!isValidMovement(k)) return;
      const ms = new Date(k.timestamp).getTime();
      if (!Number.isNaN(ms) && ms > latest) {
        latest = ms;
      }
    });
    return Math.floor(latest);
  }

  function getBabySubjectParticle(name) {
    if (!name) return "가";
    const lastChar = name.charCodeAt(name.length - 1);
    if (lastChar >= 0xAC00 && lastChar <= 0xD7A3) {
      return (lastChar - 0xAC00) % 28 > 0 ? "이" : "가";
    }
    return "가";
  }

  function sanitizeTelHref(phone) {
    const cleaned = String(phone || "").replace(/[^0-9+*#,]/g, "");
    return cleaned ? `tel:${cleaned}` : "";
  }

  // 임신 주수 계산 & 구간 판별
  function parseTimeMinutes(hhmm, fallback) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
    if (!match) return fallback;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return fallback;
    return h * 60 + m;
  }

  function calculateGestationalAge(eddStr, refDate = new Date()) {
    if (!eddStr || !/^\d{4}-\d{2}-\d{2}$/.test(eddStr)) return null;
    const [ey, em, ed] = eddStr.split("-").map(Number);
    const eddUtc = Date.UTC(ey, em - 1, ed);
    const refUtc = Date.UTC(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    const diffDays = Math.round((refUtc - eddUtc) / DAY_MS);
    const totalDays = 280 + diffDays;
    if (totalDays < 0 || totalDays > 315) return null;
    return {
      weeks: Math.floor(totalDays / 7),
      days: totalDays % 7,
      totalDays,
      daysUntilEdd: -diffDays,
    };
  }

  function getGestationalStageInfo(refDate = new Date()) {
    const ga = calculateGestationalAge(state.userProfile.edd, refDate);
    if (!ga) {
      return {
        key: "unset",
        shortLabel: "주수 설정",
        modeBadge: "표준 모드",
        ga: null,
        alertsMode: "standard",
      };
    }

    const weekText = `${ga.weeks}주 ${ga.days}일`;
    if (ga.weeks < 24) {
      return {
        key: "early",
        shortLabel: weekText,
        modeBadge: `태동 인지 초기 (${weekText})`,
        ga,
        alertsMode: "disabled",
      };
    }
    if (ga.weeks <= 27) {
      return {
        key: "pattern",
        shortLabel: weekText,
        modeBadge: `패턴 형성기 (${weekText})`,
        ga,
        alertsMode: "gentle",
      };
    }
    if (ga.weeks <= 35) {
      return {
        key: "standard",
        shortLabel: weekText,
        modeBadge: `표준 관리기 (${weekText})`,
        ga,
        alertsMode: "standard",
      };
    }
    return {
      key: "late",
      shortLabel: weekText,
      modeBadge: `만삭·대기기 (${weekText})`,
      ga,
      alertsMode: "standard",
    };
  }

  // 취침 시간대(방해금지) 계산
  function isWithinSleepWindow(date = new Date(), sleepWindow = state.userProfile.sleepWindow) {
    if (!sleepWindow || !sleepWindow.enabled) return false;
    const startMin = parseTimeMinutes(sleepWindow.start, 23 * 60);
    const endMin = parseTimeMinutes(sleepWindow.end, 7 * 60 + 30);
    if (startMin === endMin) return false;
    const curMin = date.getHours() * 60 + date.getMinutes();
    if (startMin < endMin) {
      return curMin >= startMin && curMin < endMin;
    }
    return curMin >= startMin || curMin < endMin;
  }

  function computeActiveElapsedMs(startMs, endMs, sleepWindow = state.userProfile.sleepWindow) {
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return 0;
    const rawElapsed = endMs - startMs;
    if (!sleepWindow || !sleepWindow.enabled) return rawElapsed;

    const startMin = parseTimeMinutes(sleepWindow.start, 23 * 60);
    const endMin = parseTimeMinutes(sleepWindow.end, 7 * 60 + 30);
    if (startMin === endMin) return rawElapsed;

    const minOverlapStart = Math.max(startMs, endMs - 7 * DAY_MS);
    const cursor = new Date(minOverlapStart);
    cursor.setHours(0, 0, 0, 0);

    let sleepOverlapMs = 0;
    let safety = 0;
    while (cursor.getTime() <= endMs && safety < 10) {
      safety += 1;
      const dayMidnightMs = cursor.getTime();
      const intervals = [];
      if (startMin > endMin) {
        intervals.push([dayMidnightMs, dayMidnightMs + endMin * 60000]);
        intervals.push([dayMidnightMs + startMin * 60000, dayMidnightMs + 1440 * 60000]);
      } else {
        intervals.push([dayMidnightMs + startMin * 60000, dayMidnightMs + endMin * 60000]);
      }
      intervals.forEach(([ivStart, ivEnd]) => {
        const overlap = Math.min(endMs, ivEnd) - Math.max(startMs, ivStart);
        if (overlap > 0) sleepOverlapMs += overlap;
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    return Math.max(0, rawElapsed - sleepOverlapMs);
  }

  function hideToast() {
    if (!els.toastBanner) return;
    els.toastBanner.classList.add("hidden");
    els.toastBanner.classList.remove("has-action");
    toastActionHandler = null;
    if (els.toastActionBtn) {
      els.toastActionBtn.classList.add("hidden");
    }
  }

  function showToast(message, { actionLabel = null, onAction = null, duration = 2800 } = {}) {
    if (!els.toastBanner) return;
    if (els.toastText) {
      els.toastText.textContent = message;
    } else {
      els.toastBanner.textContent = message;
    }
    toastActionHandler = typeof onAction === "function" ? onAction : null;
    const hasAction = Boolean(actionLabel && toastActionHandler && els.toastActionBtn);
    els.toastBanner.classList.toggle("has-action", hasAction);
    if (els.toastActionBtn) {
      if (hasAction) {
        els.toastActionBtn.textContent = actionLabel;
        els.toastActionBtn.classList.remove("hidden");
      } else {
        els.toastActionBtn.classList.add("hidden");
      }
    }
    els.toastBanner.classList.remove("hidden");
    clearTimeout(toastTimeoutId);
    toastTimeoutId = setTimeout(hideToast, hasAction ? Math.max(duration, 5500) : duration);
  }

  function broadcastSync(reason = "update") {
    if (!syncChannel) return;
    try {
      syncChannel.postMessage({ type: "sync", reason, senderId: INSTANCE_ID, ts: Date.now() });
    } catch (err) {
      // BroadcastChannel 오류 무시
    }
  }

  // 안드로이드 네이티브 브리지 연동
  function getAndroidBridge() {
    if (typeof window !== "undefined" && window.AndroidBridge && typeof window.AndroidBridge === "object") {
      return window.AndroidBridge;
    }
    return null;
  }

  function syncDataToAndroidBridge({ mode = "merge", ackedIds = [] } = {}) {
    const bridge = getAndroidBridge();
    if (!bridge || typeof bridge.syncDataFromWeb !== "function") return;
    try {
      const payload = JSON.stringify({
        version: 2,
        kicks: state.kicks,
        sessions: state.sessions,
        ackedWidgetKickIds: Array.isArray(ackedIds) ? ackedIds : [],
      });
      bridge.syncDataFromWeb(payload, mode);
    } catch (err) {
      console.warn("AndroidBridge 데이터 동기화 오류:", err);
    }
  }

  function syncMorningReminderToAndroidBridge() {
    const bridge = getAndroidBridge();
    if (!bridge || typeof bridge.scheduleMorningReminder !== "function") return;
    try {
      const wake = getWakeTimeParts();
      const enabled = Boolean(state.prefs.morningReminderEnabled);
      const babyName = getMorningBabyName();
      const lastKickMs = getLatestValidKickTimestampMs();
      bridge.scheduleMorningReminder(wake.hour, wake.minute, enabled, babyName, lastKickMs);
    } catch (err) {
      console.warn("AndroidBridge 아침 리마인드 동기화 오류:", err);
    }
  }

  function syncPrefsToAndroidBridge() {
    const bridge = getAndroidBridge();
    if (!bridge) return;
    const wake = getWakeTimeParts();
    if (typeof bridge.syncPrefsFromWeb === "function") {
      try {
        const payload = JSON.stringify({
          alertThresholdHours: Number(state.prefs.alertThresholdHours),
          nativeNotifyEnabled: Boolean(state.prefs.browserNotifyEnabled),
          morningReminderEnabled: Boolean(state.prefs.morningReminderEnabled),
          wakeHour: wake.hour,
          wakeMinute: wake.minute,
          lastKickTimestampMs: getLatestValidKickTimestampMs(),
          edd: state.userProfile.edd || "",
          babyNickname: state.userProfile.babyNickname || "",
          sleepEnabled: Boolean(state.userProfile.sleepWindow.enabled),
          sleepStart: state.userProfile.sleepWindow.start || "23:00",
          sleepEnd: wake.hhmm,
          theme: normalizeTheme(state.prefs.theme),
        });
        bridge.syncPrefsFromWeb(payload);
      } catch (err) {
        console.warn("AndroidBridge 설정 동기화 오류:", err);
      }
    }
    syncMorningReminderToAndroidBridge();
  }

  function pullFromAndroidBridge({ isInit = false, showToastOnNew = false } = {}) {
    const bridge = getAndroidBridge();
    if (!bridge || typeof bridge.getNativeStateJson !== "function") return false;

    try {
      const raw = bridge.getNativeStateJson();
      if (!raw) return false;
      const nativeState = JSON.parse(raw);
      if (!nativeState || typeof nativeState !== "object") return false;

      const nativeKicks = (Array.isArray(nativeState.kicks) ? nativeState.kicks : [])
        .map(normalizeImportedKick)
        .filter(Boolean);
      const nativeSessions = (Array.isArray(nativeState.sessions) ? nativeState.sessions : [])
        .map(normalizeImportedSession)
        .filter(Boolean);
      const pendingKicks = (Array.isArray(nativeState.pendingWidgetKicks) ? nativeState.pendingWidgetKicks : [])
        .map(normalizeImportedKick)
        .filter(Boolean);

      let changed = false;
      let addedWidgetCount = 0;

      if (isInit && state.kicks.length === 0 && state.sessions.length === 0 && (nativeKicks.length > 0 || nativeSessions.length > 0)) {
        state.kicks = nativeKicks;
        state.sessions = nativeSessions;
        state.kicks.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
        state.sessions.sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
        addedWidgetCount = pendingKicks.length;
        changed = true;
      } else if (pendingKicks.length > 0) {
        const existingIds = new Set(state.kicks.map((k) => k.id));
        pendingKicks.forEach((k) => {
          if (!existingIds.has(k.id)) {
            state.kicks.push(k);
            existingIds.add(k.id);
            addedWidgetCount += 1;
            changed = true;
          }
        });
        if (changed) {
          state.kicks.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
        }
      }

      if (changed) {
        saveMainData({ skipAndroidSync: true });
      }

      if (pendingKicks.length > 0) {
        syncDataToAndroidBridge({
          mode: "merge",
          ackedIds: pendingKicks.map((k) => k.id),
        });
      } else if (isInit && !nativeState.hasNativeData && (state.kicks.length > 0 || state.sessions.length > 0)) {
        syncDataToAndroidBridge({ mode: "merge", ackedIds: [] });
      }

      if (isInit) {
        if (!localStorage.getItem(STORAGE_KEYS.PREFS) && nativeState.prefs) {
          if ([0, 1, 2, 3, 4].includes(Number(nativeState.prefs.alertThresholdHours))) {
            state.prefs.alertThresholdHours = Number(nativeState.prefs.alertThresholdHours);
          }
          if (typeof nativeState.prefs.nativeNotifyEnabled === "boolean") {
            state.prefs.browserNotifyEnabled = nativeState.prefs.nativeNotifyEnabled;
          }
          if (typeof nativeState.prefs.morningReminderEnabled === "boolean") {
            state.prefs.morningReminderEnabled = nativeState.prefs.morningReminderEnabled;
          }
          if (typeof nativeState.prefs.theme === "string" && THEMES[nativeState.prefs.theme]) {
            state.prefs.theme = nativeState.prefs.theme;
            applyTheme(state.prefs.theme);
          }
          savePrefs({ skipAndroidSync: true });
          if (state.userProfile.edd || state.userProfile.babyNickname) {
            syncPrefsToAndroidBridge();
          }
        } else {
          syncPrefsToAndroidBridge();
        }
      }

      if (!isInit && changed) {
        renderAll();
      }
      if (showToastOnNew && addedWidgetCount > 0 && !isWidgetMode) {
        showToast(`홈 위젯에서 기록한 태동 ${addedWidgetCount}건을 반영했어요.`);
      }
      return changed;
    } catch (err) {
      console.warn("AndroidBridge 데이터 불러오기 오류:", err);
      return false;
    }
  }

  // 데이터 정규화
  function normalizeImportedKick(item) {
    if (!item || typeof item !== "object" || !item.timestamp) return null;
    const d = new Date(item.timestamp);
    if (Number.isNaN(d.getTime())) return null;
    const type = ["kick", "roll", "hiccup"].includes(item.type) ? item.type : "kick";
    const defaultFeeling = type === "hiccup" ? "딸꾹질" : type === "roll" ? "꾸물" : "톡톡";
    const validFeelings = ["보글보글", "톡톡", "꾸물", "쿵", "딸꾹질"];
    return {
      id: typeof item.id === "string" && item.id ? item.id : generateId(),
      timestamp: d.toISOString(),
      dateKey: typeof item.dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey) ? item.dateKey : getLocalDateKey(d),
      type,
      feeling: validFeelings.includes(item.feeling) ? item.feeling : defaultFeeling,
      intensity: ["약함", "보통", "강함", "-"].includes(item.intensity) ? item.intensity : (type === "hiccup" ? "-" : "보통"),
      burstCount: Math.max(1, Number(item.burstCount) || 1),
      tags: Array.isArray(item.tags) ? item.tags.filter((t) => typeof t === "string").slice(0, 8) : [],
      memo: typeof item.memo === "string" ? item.memo.slice(0, 120) : "",
      gestationalWeek: Number.isFinite(Number(item.gestationalWeek)) ? Number(item.gestationalWeek) : null,
      gestationalDay: Number.isFinite(Number(item.gestationalDay)) ? Number(item.gestationalDay) : null,
      sessionId: typeof item.sessionId === "string" && item.sessionId ? item.sessionId : null,
      source: ["manual", "session", "widget"].includes(item.source) ? item.source : "manual",
    };
  }

  function normalizeImportedSession(item) {
    if (!item || typeof item !== "object" || (!item.completedAt && !item.endTime)) return null;
    const completed = new Date(item.completedAt || item.endTime);
    if (Number.isNaN(completed.getTime())) return null;
    const started = item.startedAt && !Number.isNaN(new Date(item.startedAt).getTime())
      ? new Date(item.startedAt).toISOString()
      : completed.toISOString();
    const recordedCount = Number.isFinite(Number(item.recordedCount))
      ? Number(item.recordedCount)
      : (Number(item.kicksCount) || 10);
    const status = ["completed", "incomplete_alert"].includes(item.status)
      ? item.status
      : (recordedCount >= 10 ? "completed" : "incomplete_alert");
    return {
      id: typeof item.id === "string" && item.id ? item.id : generateId(),
      startedAt: started,
      completedAt: completed.toISOString(),
      durationSec: Math.max(1, Number(item.durationSec) || 1),
      targetCount: Number(item.targetCount) || 10,
      recordedCount,
      kicksCount: recordedCount,
      status,
    };
  }

  function normalizeImportedContraction(item) {
    if (!item || typeof item !== "object" || !item.startTime) return null;
    const start = new Date(item.startTime);
    if (Number.isNaN(start.getTime())) return null;
    const end = item.endTime && !Number.isNaN(new Date(item.endTime).getTime())
      ? new Date(item.endTime)
      : start;
    return {
      id: typeof item.id === "string" && item.id ? item.id : generateId(),
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      dateKey: typeof item.dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey) ? item.dateKey : getLocalDateKey(start),
      durationSec: Math.max(1, Number(item.durationSec) || 1),
      intervalSec: Number.isFinite(Number(item.intervalSec)) && Number(item.intervalSec) > 0 ? Number(item.intervalSec) : null,
    };
  }

  function normalizeUserProfile(raw) {
    const base = {
      edd: "",
      babyNickname: "",
      hospitalPhone: "",
      sleepWindow: { enabled: true, start: "23:00", end: "07:30" },
      onboardingDone: false,
    };
    if (!raw || typeof raw !== "object") return base;
    if (typeof raw.edd === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.edd)) {
      base.edd = raw.edd;
    }
    if (typeof raw.babyNickname === "string") {
      base.babyNickname = raw.babyNickname.trim().slice(0, 20);
    }
    if (typeof raw.hospitalPhone === "string") {
      base.hospitalPhone = raw.hospitalPhone.trim().slice(0, 25);
    }
    if (raw.sleepWindow && typeof raw.sleepWindow === "object") {
      base.sleepWindow = {
        enabled: typeof raw.sleepWindow.enabled === "boolean" ? raw.sleepWindow.enabled : true,
        start: /^\d{2}:\d{2}$/.test(raw.sleepWindow.start) ? raw.sleepWindow.start : "23:00",
        end: /^\d{2}:\d{2}$/.test(raw.sleepWindow.end) ? raw.sleepWindow.end : "07:30",
      };
    }
    if (typeof raw.onboardingDone === "boolean") {
      base.onboardingDone = raw.onboardingDone;
    }
    return base;
  }

  // 저장소 관리
  function loadState() {
    state.kicks = [];
    state.sessions = [];
    state.contractions = [];
    try {
      const rawData = localStorage.getItem(STORAGE_KEYS.DATA);
      if (rawData) {
        const parsed = JSON.parse(rawData);
        if (Array.isArray(parsed.kicks)) {
          state.kicks = parsed.kicks.map(normalizeImportedKick).filter(Boolean);
        }
        if (Array.isArray(parsed.sessions)) {
          state.sessions = parsed.sessions.map(normalizeImportedSession).filter(Boolean);
        }
        if (Array.isArray(parsed.contractions)) {
          state.contractions = parsed.contractions.map(normalizeImportedContraction).filter(Boolean);
        }
      }
    } catch (err) {
      console.error("기록 데이터 불러오기 오류:", err);
    }

    try {
      const rawProfile = localStorage.getItem(STORAGE_KEYS.PROFILE);
      if (rawProfile) {
        state.userProfile = normalizeUserProfile(JSON.parse(rawProfile));
      }
    } catch (err) {
      console.error("프로필 불러오기 오류:", err);
    }

    try {
      const rawSession = localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION);
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed && typeof parsed === "object" && parsed.status) {
          state.activeSession = {
            sessionId: parsed.sessionId || null,
            status: parsed.status,
            kicksCount: Number(parsed.kicksCount) || 0,
            startedAt: parsed.startedAt || null,
            completedAt: parsed.completedAt || null,
            elapsedMsBeforePause: Number(parsed.elapsedMsBeforePause) || 0,
            lastStartedAtMs: parsed.lastStartedAtMs ? Number(parsed.lastStartedAtMs) : null,
            linkedKickIds: Array.isArray(parsed.linkedKickIds) ? parsed.linkedKickIds : [],
            oneHourNotified: Boolean(parsed.oneHourNotified),
            twoHourNotified: Boolean(parsed.twoHourNotified),
          };
        }
      }
    } catch (err) {
      console.error("측정 세션 불러오기 오류:", err);
    }

    try {
      const rawContraction = localStorage.getItem(STORAGE_KEYS.ACTIVE_CONTRACTION);
      if (rawContraction) {
        const parsed = JSON.parse(rawContraction);
        if (parsed && typeof parsed === "object") {
          state.activeContraction = {
            isRunning: Boolean(parsed.isRunning),
            startedAtMs: parsed.startedAtMs ? Number(parsed.startedAtMs) : null,
          };
        }
      }
    } catch (err) {
      console.error("진통 타이머 불러오기 오류:", err);
    }

    let hasSavedPrefs = false;
    try {
      const rawPrefs = localStorage.getItem(STORAGE_KEYS.PREFS);
      if (rawPrefs) {
        hasSavedPrefs = true;
        const parsed = JSON.parse(rawPrefs);
        if (typeof parsed.syncSessionToDaily === "boolean") {
          state.prefs.syncSessionToDaily = parsed.syncSessionToDaily;
        }
        if (typeof parsed.floatingWidgetEnabled === "boolean") {
          state.prefs.floatingWidgetEnabled = parsed.floatingWidgetEnabled;
        }
        if (typeof parsed.floatingWidgetCollapsed === "boolean") {
          state.prefs.floatingWidgetCollapsed = parsed.floatingWidgetCollapsed;
        }
        if ([0, 1, 2, 3, 4].includes(Number(parsed.alertThresholdHours))) {
          state.prefs.alertThresholdHours = Number(parsed.alertThresholdHours);
        }
        if ([0, 1.5, 2].includes(Number(parsed.burstDebounceSec))) {
          state.prefs.burstDebounceSec = Number(parsed.burstDebounceSec);
        }
        if (typeof parsed.browserNotifyEnabled === "boolean") {
          state.prefs.browserNotifyEnabled = parsed.browserNotifyEnabled;
        }
        if (typeof parsed.morningReminderEnabled === "boolean") {
          state.prefs.morningReminderEnabled = parsed.morningReminderEnabled;
        }
        if (typeof parsed.hiccupTipSeen === "boolean") {
          state.prefs.hiccupTipSeen = parsed.hiccupTipSeen;
        }
        if (typeof parsed.theme === "string" && THEMES[parsed.theme]) {
          state.prefs.theme = parsed.theme;
        }
      }
    } catch (err) {
      console.error("설정 불러오기 오류:", err);
    }

    if (!hasSavedPrefs && getAndroidBridge()) {
      state.prefs.browserNotifyEnabled = true;
    }
  }

  function normalizeTheme(themeId) {
    return THEMES[themeId] ? themeId : "coral";
  }

  function getThemeCssVar(name, fallback) {
    try {
      const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return val || fallback;
    } catch (err) {
      return fallback;
    }
  }

  function applyTheme(themeId, { reRenderCharts = false } = {}) {
    const theme = THEMES[normalizeTheme(themeId)];
    state.prefs.theme = theme.id;
    document.documentElement.setAttribute("data-theme", theme.id);
    if (els.metaThemeColor) {
      els.metaThemeColor.setAttribute("content", theme.themeColor);
    }
    if (els.themeSelectorGrid) {
      els.themeSelectorGrid.querySelectorAll("[data-theme-choice]").forEach((btn) => {
        const isSelected = btn.dataset.themeChoice === theme.id;
        btn.classList.toggle("active", isSelected);
        btn.setAttribute("aria-pressed", String(isSelected));
      });
    }
    if (pipWindowRef && !pipWindowRef.closed) {
      try {
        pipWindowRef.document.documentElement.setAttribute("data-theme", theme.id);
      } catch (err) {
        // 무시
      }
    }
    if (reRenderCharts && !isWidgetMode) {
      renderHourlyChart();
      renderWeeklyChart();
    }
  }

  function saveMainData({ syncMode = "merge", skipAndroidSync = false } = {}) {
    try {
      localStorage.setItem(
        STORAGE_KEYS.DATA,
        JSON.stringify({
          version: 2,
          kicks: state.kicks,
          sessions: state.sessions,
          contractions: state.contractions,
        })
      );
      broadcastSync("data");
      if (!skipAndroidSync) {
        syncDataToAndroidBridge({ mode: syncMode, ackedIds: [] });
        syncMorningReminderToAndroidBridge();
      }
    } catch (err) {
      console.error("기록 데이터 저장 오류:", err);
      showToast("저장 공간이 부족해 데이터를 저장하지 못했어요.");
    }
  }

  function saveUserProfile({ skipAndroidSync = false } = {}) {
    try {
      localStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(state.userProfile));
      broadcastSync("profile");
      if (!skipAndroidSync) {
        syncPrefsToAndroidBridge();
      }
    } catch (err) {
      console.error("프로필 저장 오류:", err);
    }
  }

  function saveActiveSession() {
    try {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(state.activeSession));
      broadcastSync("session");
    } catch (err) {
      console.error("세션 저장 오류:", err);
    }
  }

  function saveActiveContraction() {
    try {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_CONTRACTION, JSON.stringify(state.activeContraction));
    } catch (err) {
      console.error("진통 타이머 저장 오류:", err);
    }
  }

  function savePrefs({ skipAndroidSync = false } = {}) {
    try {
      localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(state.prefs));
      broadcastSync("prefs");
      if (!skipAndroidSync) {
        syncPrefsToAndroidBridge();
      }
    } catch (err) {
      console.error("설정 저장 오류:", err);
    }
  }

  // 데이터 파생
  function isValidMovement(k) {
    return k && k.type !== "hiccup";
  }

  function getTodayAllRecords() {
    const todayKey = getLocalDateKey();
    return state.kicks
      .filter((k) => k.dateKey === todayKey)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  function getTodayValidKicks() {
    const todayKey = getLocalDateKey();
    return state.kicks
      .filter((k) => k.dateKey === todayKey && isValidMovement(k))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  function getTodayHiccups() {
    const todayKey = getLocalDateKey();
    return state.kicks.filter((k) => k.dateKey === todayKey && k.type === "hiccup");
  }

  function getTodayContractions() {
    const todayKey = getLocalDateKey();
    return state.contractions
      .filter((c) => c.dateKey === todayKey)
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  }

  function getActiveSessionElapsedMs() {
    const s = state.activeSession;
    if (s.status === "running" && s.lastStartedAtMs) {
      return s.elapsedMsBeforePause + Math.max(0, Date.now() - s.lastStartedAtMs);
    }
    return s.elapsedMsBeforePause;
  }

  function getInactivityStatus() {
    const now = new Date();
    const nowMs = now.getTime();
    const todayKey = getLocalDateKey(now);
    if (state.appWatchDateKey !== todayKey) {
      state.appWatchDateKey = todayKey;
      state.appWatchStartedMs = nowMs;
    }

    const stage = getGestationalStageInfo(now);
    const todayValidKicks = getTodayValidKicks();
    const todayHiccups = getTodayHiccups();
    const thresholdHours = Number(state.prefs.alertThresholdHours);
    const hasTodayKick = todayValidKicks.length > 0;
    const latestKick = hasTodayKick ? todayValidKicks[0] : null;
    const referenceMs = hasTodayKick ? new Date(latestKick.timestamp).getTime() : state.appWatchStartedMs;
    const referenceIso = hasTodayKick ? latestKick.timestamp : new Date(state.appWatchStartedMs).toISOString();

    const rawElapsedMs = Math.max(0, nowMs - referenceMs);
    const activeElapsedMs = computeActiveElapsedMs(referenceMs, nowMs, state.userProfile.sleepWindow);
    const inSleepWindow = isWithinSleepWindow(now, state.userProfile.sleepWindow);

    const elapsedText = formatElapsedFromMs(rawElapsedMs);
    const activeElapsedText = formatElapsedFromMs(activeElapsedMs);
    const thresholdMs = thresholdHours * ONE_HOUR_MS;

    const pastThreshold = !inSleepWindow && thresholdHours > 0 && activeElapsedMs >= thresholdMs;
    const isOverdue = stage.alertsMode === "standard" && pastThreshold;
    const isGentleRemind = stage.alertsMode === "gentle" && pastThreshold;
    const alertsDisabledByStage = stage.alertsMode === "disabled";

    const cycleKey = `${referenceIso}_${thresholdHours}_${stage.key}`;

    return {
      stage,
      todayCount: todayValidKicks.length,
      todayHiccupCount: todayHiccups.length,
      latestKick,
      hasTodayKick,
      referenceMs,
      referenceIso,
      elapsedMs: rawElapsedMs,
      activeElapsedMs,
      elapsedText,
      activeElapsedText,
      inSleepWindow,
      thresholdHours,
      isOverdue,
      isGentleRemind,
      alertsDisabledByStage,
      cycleKey,
    };
  }

  // 애니메이션 피드백
  function triggerKickFeedback() {
    if (!els.recordKickBtn || !els.rippleLayer) return;
    const btn = els.recordKickBtn;
    btn.classList.remove("is-tapped");
    void btn.offsetWidth;
    btn.classList.add("is-tapped");
    setTimeout(() => btn.classList.remove("is-tapped"), 160);

    const ripple = document.createElement("span");
    ripple.className = "kick-ripple";
    els.rippleLayer.appendChild(ripple);
    setTimeout(() => ripple.remove(), 800);

    const symbols = ["♡", "♥", "✨"];
    const floatEl = document.createElement("span");
    floatEl.className = "kick-float-heart";
    floatEl.textContent = symbols[Math.floor(Math.random() * symbols.length)];
    const offsetX = Math.round((Math.random() - 0.5) * 72);
    floatEl.style.left = `calc(50% + ${offsetX}px)`;
    floatEl.style.top = "36%";
    els.rippleLayer.appendChild(floatEl);
    setTimeout(() => floatEl.remove(), 900);
  }

  function formatFeelingLabel(feeling, type) {
    if (feeling === "쿵") return "쿵!";
    if (type === "roll" || feeling === "꾸물") return "꾸물·밀기";
    return feeling || "톡톡";
  }

  function updateQuickDetailsSummary() {
    if (!els.quickDetailsSummary) return;
    const parts = [
      formatFeelingLabel(state.selectedFeeling, state.selectedType),
      state.selectedIntensity || "보통",
    ];
    if (state.selectedTags.length > 0) {
      parts.push(state.selectedTags.join(" "));
    }
    if (els.quickMemoInput && els.quickMemoInput.value.trim()) {
      parts.push("메모");
    }
    els.quickDetailsSummary.textContent = parts.join(" · ");
  }

  function setQuickDetailsExpanded(expanded) {
    if (!els.quickDetailsDrawer || !els.quickDetailsToggleBtn) return;
    const isExpanded = Boolean(expanded);
    els.quickDetailsDrawer.classList.toggle("hidden", !isExpanded);
    els.quickDetailsToggleBtn.setAttribute("aria-expanded", String(isExpanded));
    els.quickDetailsToggleBtn.classList.toggle("is-expanded", isExpanded);
    if (els.quickDetailsToggleText) {
      els.quickDetailsToggleText.textContent = isExpanded ? "세부 기록 접기" : "세부 기록 펼치기";
    }
  }

  // 연타(다다닥 움직임) 쿨다운 처리 (메모·태그 병합 지원)
  function tryCoalesceBurstKick(nowMs = Date.now(), { tags = [], memo = "" } = {}) {
    const debounceSec = Number(state.prefs.burstDebounceSec) || 0;
    if (debounceSec <= 0) return null;
    const validToday = getTodayValidKicks();
    if (validToday.length === 0) return null;
    const latest = validToday[0];
    const latestMs = new Date(latest.timestamp).getTime();
    if (nowMs - latestMs <= debounceSec * 1000) {
      latest.burstCount = (Number(latest.burstCount) || 1) + 1;
      if (Array.isArray(tags) && tags.length > 0) {
        const mergedTags = Array.isArray(latest.tags) ? [...latest.tags] : [];
        tags.forEach((tag) => {
          if (tag && !mergedTags.includes(tag) && mergedTags.length < 8) {
            mergedTags.push(tag);
          }
        });
        latest.tags = mergedTags;
      }
      const trimmedMemo = typeof memo === "string" ? memo.trim() : "";
      if (trimmedMemo) {
        if (!latest.memo) {
          latest.memo = trimmedMemo.slice(0, 120);
        } else {
          const parts = latest.memo.split(" / ").map((p) => p.trim()).filter(Boolean);
          if (!parts.includes(trimmedMemo)) {
            latest.memo = `${latest.memo} / ${trimmedMemo}`.slice(0, 120);
          }
        }
      }
      saveMainData();
      return latest;
    }
    return null;
  }

  // 태동/딸꾹질 기록 추가 / 실행 취소 / 삭제
  function addKickRecord({ type = "kick", feeling, intensity, tags = [], memo = "", sessionId = null, source = "manual" }) {
    const now = new Date();
    const ga = calculateGestationalAge(state.userProfile.edd, now);
    const record = {
      id: generateId(),
      timestamp: now.toISOString(),
      dateKey: getLocalDateKey(now),
      type,
      feeling,
      intensity,
      burstCount: 1,
      tags: Array.isArray(tags) ? [...tags] : [],
      memo: memo.trim(),
      gestationalWeek: ga ? ga.weeks : null,
      gestationalDay: ga ? ga.days : null,
      sessionId,
      source,
    };
    state.kicks.push(record);
    saveMainData();
    return record;
  }

  function clearQuickInputs() {
    els.quickMemoInput.value = "";
    state.selectedTags = [];
    if (els.symptomTagChips) {
      els.symptomTagChips.querySelectorAll(".tag-chip").forEach((c) => c.classList.remove("active"));
    }
    updateQuickDetailsSummary();
  }

  function handleQuickKickRecord() {
    const nowMs = Date.now();
    const memo = els.quickMemoInput.value.trim();
    const tags = [...state.selectedTags];
    const coalesced = tryCoalesceBurstKick(nowMs, { tags, memo });
    if (coalesced) {
      if (memo || tags.length > 0) {
        clearQuickInputs();
      }
      triggerKickFeedback();
      state.lastAddedKickId = coalesced.id;
      els.undoText.textContent = `연속 움직임 ${coalesced.burstCount}회 · 1회 에피소드로 묶여 기록됨`;
      els.undoBar.classList.remove("hidden");
      showToast("짧은 연속 움직임은 의학 기준에 따라 1회로 묶어 기록해요.");
      renderAll();
      return;
    }

    const created = addKickRecord({
      type: state.selectedType || "kick",
      feeling: state.selectedFeeling,
      intensity: state.selectedIntensity,
      tags,
      memo,
      source: "manual",
    });

    clearQuickInputs();
    state.lastAddedKickId = created.id;
    triggerKickFeedback();

    const tagText = created.tags.length > 0 ? ` ${created.tags.join(" ")}` : "";
    els.undoText.textContent = `${formatKoreanTime(created.timestamp)} · ${created.feeling}(${created.intensity})${tagText} 기록됨`;
    els.undoBar.classList.remove("hidden");

    renderAll();
  }

  function handleHiccupRecord() {
    const memo = els.quickMemoInput.value.trim();
    const created = addKickRecord({
      type: "hiccup",
      feeling: "딸꾹질",
      intensity: "-",
      tags: state.selectedTags,
      memo,
      source: "manual",
    });

    clearQuickInputs();
    state.lastAddedKickId = created.id;

    els.undoText.textContent = `${formatKoreanTime(created.timestamp)} · 딸꾹질 기록됨 (태동 횟수 제외)`;
    els.undoBar.classList.remove("hidden");

    if (!state.prefs.hiccupTipSeen && els.hiccupFirstTip) {
      els.hiccupFirstTip.classList.remove("hidden");
    } else {
      showToast("딸꾹질을 기록했어요. (태동 횟수에는 포함되지 않아요)");
    }

    renderAll();
  }

  function handleWidgetQuickKick({ fromStandalone = false, showFeedback = true } = {}) {
    const nowMs = Date.now();
    const coalesced = tryCoalesceBurstKick(nowMs);
    let targetKick = coalesced;
    if (!targetKick) {
      targetKick = addKickRecord({
        type: state.selectedType || "kick",
        feeling: state.selectedFeeling || "톡톡",
        intensity: state.selectedIntensity || "보통",
        memo: "",
        source: "widget",
      });
    }

    state.lastAddedKickId = targetKick.id;
    state.widgetLastAddedKickId = targetKick.id;

    if (!isWidgetMode && els.undoText && els.undoBar) {
      els.undoText.textContent = coalesced
        ? `연속 움직임 ${coalesced.burstCount}회 (1회 인정)`
        : `${formatKoreanTime(targetKick.timestamp)} · 위젯으로 기록됨`;
      els.undoBar.classList.remove("hidden");
    }

    if (fromStandalone && els.standaloneRefs.kickBtn) {
      els.standaloneRefs.kickBtn.classList.remove("is-tapped");
      void els.standaloneRefs.kickBtn.offsetWidth;
      els.standaloneRefs.kickBtn.classList.add("is-tapped");
      setTimeout(() => els.standaloneRefs.kickBtn.classList.remove("is-tapped"), 160);
    }

    if (pipRefs && pipRefs.kickBtn) {
      pipRefs.kickBtn.classList.remove("is-tapped");
      void pipRefs.kickBtn.offsetWidth;
      pipRefs.kickBtn.classList.add("is-tapped");
      setTimeout(() => {
        if (pipRefs && pipRefs.kickBtn) pipRefs.kickBtn.classList.remove("is-tapped");
      }, 160);
    }

    if (showFeedback && !isWidgetMode) {
      showToast(coalesced ? "연속 움직임을 1회로 묶어 기록했어요." : "간편 위젯으로 태동을 기록했어요.");
    }

    renderAll();
  }

  function undoBurstOrDeleteKick(kickId) {
    if (!kickId) return { found: false, deleted: false, kick: null };
    const idx = state.kicks.findIndex((k) => k.id === kickId);
    if (idx === -1) return { found: false, deleted: false, kick: null };
    const target = state.kicks[idx];
    const currentBurst = Math.max(1, Number(target.burstCount) || 1);
    if (currentBurst > 1) {
      target.burstCount = currentBurst - 1;
      saveMainData({ syncMode: "replace" });
      return { found: true, deleted: false, kick: target };
    }
    state.kicks.splice(idx, 1);
    saveMainData({ syncMode: "replace" });
    return { found: true, deleted: true, kick: target };
  }

  function handleWidgetUndoKick() {
    if (!state.widgetLastAddedKickId) return;
    const res = undoBurstOrDeleteKick(state.widgetLastAddedKickId);
    if (res.found && !res.deleted) {
      if (state.lastAddedKickId === state.widgetLastAddedKickId && els.undoText) {
        els.undoText.textContent = res.kick.burstCount > 1
          ? `연속 움직임 ${res.kick.burstCount}회 · 1회 에피소드로 묶여 기록됨`
          : `${formatKoreanTime(res.kick.timestamp)} · ${res.kick.feeling}(${res.kick.intensity}) (1회 유지)`;
      }
      renderAll();
      return;
    }
    if (state.lastAddedKickId === state.widgetLastAddedKickId) {
      state.lastAddedKickId = null;
      if (els.undoBar) els.undoBar.classList.add("hidden");
    }
    state.widgetLastAddedKickId = null;
    renderAll();
  }

  function handleUndoLastKick() {
    if (!state.lastAddedKickId) return;
    const res = undoBurstOrDeleteKick(state.lastAddedKickId);
    if (res.found && !res.deleted) {
      const k = res.kick;
      if (els.undoText) {
        els.undoText.textContent = k.burstCount > 1
          ? `연속 움직임 ${k.burstCount}회 · 1회 에피소드로 묶여 기록됨`
          : `${formatKoreanTime(k.timestamp)} · ${k.feeling}(${k.intensity}) (1회 유지)`;
      }
      showToast(`직전 연속 입력을 취소했어요. (현재 ${k.burstCount}회)`);
      renderAll();
      return;
    }
    if (res.deleted) {
      showToast("방금 기록을 삭제했어요.");
    }
    if (state.widgetLastAddedKickId === state.lastAddedKickId) {
      state.widgetLastAddedKickId = null;
    }
    state.lastAddedKickId = null;
    els.undoBar.classList.add("hidden");
    renderAll();
  }

  function deleteKickById(id) {
    const idx = state.kicks.findIndex((k) => k.id === id);
    if (idx === -1) return;
    const removed = state.kicks[idx];
    lastDeletedKickSnapshot = {
      kick: { ...removed, tags: Array.isArray(removed.tags) ? [...removed.tags] : [] },
      index: idx,
    };
    state.kicks.splice(idx, 1);
    if (state.lastAddedKickId === id) {
      state.lastAddedKickId = null;
      els.undoBar.classList.add("hidden");
    }
    if (state.widgetLastAddedKickId === id) {
      state.widgetLastAddedKickId = null;
    }
    saveMainData({ syncMode: "replace" });
    renderAll();
    showToast("선택한 기록을 삭제했어요.", {
      actionLabel: "실행 취소",
      duration: 5500,
      onAction: () => {
        if (!lastDeletedKickSnapshot) return;
        const snap = lastDeletedKickSnapshot;
        lastDeletedKickSnapshot = null;
        if (!state.kicks.some((k) => k.id === snap.kick.id)) {
          const insertIdx = Math.min(snap.index, state.kicks.length);
          state.kicks.splice(insertIdx, 0, snap.kick);
          saveMainData({ syncMode: "replace" });
          renderAll();
          showToast("삭제한 기록을 복원했어요.");
        }
      },
    });
  }

  function toLocalDatetimeInputValue(isoString) {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function openEditKickModal(kickId) {
    if (!els.editKickModal || isWidgetMode) return;
    const kick = state.kicks.find((k) => k.id === kickId);
    if (!kick) return;
    editingKickId = kick.id;
    const isHiccup = kick.type === "hiccup";

    if (els.editKickModalTitle) {
      els.editKickModalTitle.textContent = isHiccup ? "딸꾹질 기록 수정" : "태동 기록 수정";
    }
    if (els.editKickTimeInput) {
      els.editKickTimeInput.value = toLocalDatetimeInputValue(kick.timestamp);
      els.editKickTimeInput.max = toLocalDatetimeInputValue(new Date().toISOString());
    }

    if (els.editKickFeelingGroup) els.editKickFeelingGroup.classList.toggle("hidden", isHiccup);
    if (els.editKickIntensityGroup) els.editKickIntensityGroup.classList.toggle("hidden", isHiccup);

    editKickSelectedType = kick.type || "kick";
    editKickSelectedFeeling = kick.feeling || "톡톡";
    editKickSelectedIntensity = kick.intensity || "보통";
    editKickSelectedTags = Array.isArray(kick.tags) ? [...kick.tags] : [];

    if (els.editKickFeelingChips) {
      els.editKickFeelingChips.querySelectorAll(".chip").forEach((c) => {
        const match = c.dataset.feeling === editKickSelectedFeeling;
        c.classList.toggle("active", match);
      });
    }
    if (els.editKickIntensityChips) {
      els.editKickIntensityChips.querySelectorAll(".chip").forEach((c) => {
        c.classList.toggle("active", c.dataset.intensity === editKickSelectedIntensity);
      });
    }
    if (els.editKickTagChips) {
      els.editKickTagChips.querySelectorAll(".tag-chip").forEach((c) => {
        c.classList.toggle("active", editKickSelectedTags.includes(c.dataset.tag));
      });
    }
    if (els.editKickMemoInput) {
      els.editKickMemoInput.value = kick.memo || "";
    }

    els.editKickModal.classList.remove("hidden");
  }

  function closeEditKickModal() {
    if (els.editKickModal) els.editKickModal.classList.add("hidden");
    editingKickId = null;
  }

  function saveEditKickModal() {
    if (!editingKickId) return;
    const kick = state.kicks.find((k) => k.id === editingKickId);
    if (!kick) {
      closeEditKickModal();
      return;
    }

    const rawTime = els.editKickTimeInput ? els.editKickTimeInput.value : "";
    const parsedDate = new Date(rawTime);
    if (!rawTime || Number.isNaN(parsedDate.getTime())) {
      showToast("올바른 기록 시각을 입력해 주세요.");
      return;
    }
    if (parsedDate.getTime() > Date.now() + 60 * 1000) {
      showToast("미래 시각으로는 수정할 수 없어요.");
      return;
    }

    const ga = calculateGestationalAge(state.userProfile.edd, parsedDate);
    kick.timestamp = parsedDate.toISOString();
    kick.dateKey = getLocalDateKey(parsedDate);
    kick.gestationalWeek = ga ? ga.weeks : null;
    kick.gestationalDay = ga ? ga.days : null;

    if (kick.type !== "hiccup") {
      kick.type = editKickSelectedType === "roll" ? "roll" : "kick";
      kick.feeling = editKickSelectedFeeling || "톡톡";
      kick.intensity = editKickSelectedIntensity || "보통";
    }
    kick.tags = [...editKickSelectedTags];
    kick.memo = els.editKickMemoInput ? els.editKickMemoInput.value.trim().slice(0, 120) : "";

    saveMainData({ syncMode: "replace" });
    closeEditKickModal();
    renderAll();
    showToast("태동 기록을 수정했어요.");
  }

  // 10회 집중 측정 Wake Lock (웹 Wake Lock API + Android WebView FLAG_KEEP_SCREEN_ON)
  function updateSessionWakeLockUI() {
    if (!els.sessionWakeLockPill) return;
    const isRunning = state.activeSession.status === "running" && !document.hidden;
    els.sessionWakeLockPill.classList.toggle("hidden", !isRunning);
  }

  async function syncSessionWakeLock() {
    const shouldKeepAwake = !isWidgetMode && state.activeSession.status === "running" && !document.hidden;
    updateSessionWakeLockUI();

    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setKeepScreenOn === "function") {
      try {
        bridge.setKeepScreenOn(shouldKeepAwake);
      } catch (err) {
        console.warn("Android WakeLock 연동 오류:", err);
      }
    }

    if (typeof navigator === "undefined" || !navigator.wakeLock || typeof navigator.wakeLock.request !== "function") {
      return;
    }

    if (shouldKeepAwake) {
      if (!screenWakeLockSentinel || screenWakeLockSentinel.released) {
        try {
          const sentinel = await navigator.wakeLock.request("screen");
          if (state.activeSession.status !== "running" || document.hidden) {
            sentinel.release().catch(() => {});
            return;
          }
          screenWakeLockSentinel = sentinel;
          sentinel.addEventListener("release", () => {
            if (screenWakeLockSentinel === sentinel) {
              screenWakeLockSentinel = null;
            }
            updateSessionWakeLockUI();
          });
        } catch (err) {
          // 배터리 절약 모드·미지원 환경 등에서 조용히 폴백
        }
      }
    } else if (screenWakeLockSentinel) {
      const sentinel = screenWakeLockSentinel;
      screenWakeLockSentinel = null;
      try {
        await sentinel.release();
      } catch (err) {
        // 이미 해제된 경우 무시
      }
    }
  }

  // 10회 집중 측정 로직 (1시간/2시간 단계 알림 포함)
  function syncTimerLoop() {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
    if (state.activeSession.status === "running") {
      timerIntervalId = setInterval(() => {
        updateSessionTimerUI();
      }, 250);
    }
    syncSessionWakeLock();
  }

  function upsertSessionRecord(record) {
    const idx = state.sessions.findIndex((item) => item.id === record.id);
    if (idx !== -1) {
      state.sessions[idx] = record;
    } else {
      state.sessions.unshift(record);
    }
    state.sessions.sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  }

  function checkSessionMilestones(elapsedMs) {
    const s = state.activeSession;
    if (s.status !== "running" || s.kicksCount >= 10) return;

    if (elapsedMs >= ONE_HOUR_MS && !s.oneHourNotified) {
      s.oneHourNotified = true;
      saveActiveSession();
      renderSessionNotices();
      showToast("1시간 경과: 아기가 낮잠 중일 수 있어요. 1시간 더 편안히 지켜볼까요?");
      if (state.prefs.browserNotifyEnabled && "Notification" in window && Notification.permission === "granted" && !getAndroidBridge()) {
        dispatchBrowserNotification("집중 측정 1시간 경과 안내", {
          body: "아기가 낮잠 중일 수 있어요. 1시간 더 편안히 누워 지켜볼까요?",
          tag: "fetal-session-1h",
        }).catch(() => {});
      }
    }

    if (elapsedMs >= TWO_HOURS_MS && !s.twoHourNotified) {
      s.twoHourNotified = true;
      saveActiveSession();
      const completedAt = new Date().toISOString();
      const durationSec = Math.max(1, Math.round(elapsedMs / 1000));
      upsertSessionRecord({
        id: s.sessionId || generateId(),
        startedAt: s.startedAt || completedAt,
        completedAt,
        durationSec,
        targetCount: 10,
        recordedCount: s.kicksCount,
        kicksCount: s.kicksCount,
        status: "incomplete_alert",
      });
      saveMainData();
      renderSessionUI();
      openTwoHourAlertModal();
      if (state.prefs.browserNotifyEnabled && "Notification" in window && Notification.permission === "granted" && !getAndroidBridge()) {
        dispatchBrowserNotification("집중 측정 2시간 경과 안내", {
          body: "2시간 동안 태동이 10회 미만으로 기록되었어요. 산부인과에 문의해 확인해 보세요.",
          tag: "fetal-session-2h",
        }).catch(() => {});
      }
    }
  }

  function updateSessionTimerUI() {
    const elapsedMs = getActiveSessionElapsedMs();
    if (els.sessionTimerDisplay) {
      els.sessionTimerDisplay.textContent = formatTimerMMSS(elapsedMs);
    }
    checkSessionMilestones(elapsedMs);
  }

  function startNewSession({ autoSwitch = false } = {}) {
    state.activeSession = {
      sessionId: generateId(),
      status: "running",
      kicksCount: 0,
      startedAt: new Date().toISOString(),
      completedAt: null,
      elapsedMsBeforePause: 0,
      lastStartedAtMs: Date.now(),
      linkedKickIds: [],
      oneHourNotified: false,
      twoHourNotified: false,
    };
    saveActiveSession();
    syncTimerLoop();
    if (autoSwitch) {
      switchSessionSubmode("kick");
      switchTab("tab-session");
    }
    renderSessionUI();
    renderHeaderPill();
    showToast("10회 집중 측정을 시작했어요. 왼쪽으로 편안히 누워주세요.");
  }

  function handleSessionStartOrPause() {
    const s = state.activeSession;
    if (s.status === "idle" || s.status === "completed") {
      startNewSession();
      return;
    }

    if (s.status === "running") {
      s.elapsedMsBeforePause = getActiveSessionElapsedMs();
      s.lastStartedAtMs = null;
      s.status = "paused";
      saveActiveSession();
      syncTimerLoop();
      renderSessionUI();
      renderHeaderPill();
      return;
    }

    if (s.status === "paused") {
      s.lastStartedAtMs = Date.now();
      s.status = "running";
      saveActiveSession();
      syncTimerLoop();
      renderSessionUI();
      renderHeaderPill();
    }
  }

  function handleSessionTapKick() {
    const s = state.activeSession;
    if (s.status !== "running") return;
    if (s.kicksCount >= 10) return;

    const coalesced = tryCoalesceBurstKick(Date.now());
    if (coalesced) {
      showToast(`짧은 연속 움직임(${coalesced.burstCount}회)은 1회로 묶어 계산해요.`);
      renderAll();
      return;
    }

    s.kicksCount += 1;
    if (!s.sessionId) s.sessionId = generateId();

    if (state.prefs.syncSessionToDaily) {
      const linked = addKickRecord({
        type: "kick",
        feeling: "톡톡",
        intensity: "보통",
        memo: `10회 집중 측정 (${s.kicksCount}/10)`,
        sessionId: s.sessionId,
        source: "session",
      });
      s.linkedKickIds.push(linked.id);
    }

    if (s.kicksCount >= 10) {
      const totalMs = getActiveSessionElapsedMs();
      const completedAt = new Date().toISOString();
      const durationSec = Math.max(1, Math.round(totalMs / 1000));

      s.elapsedMsBeforePause = totalMs;
      s.lastStartedAtMs = null;
      s.status = "completed";
      s.completedAt = completedAt;

      upsertSessionRecord({
        id: s.sessionId || generateId(),
        startedAt: s.startedAt || completedAt,
        completedAt,
        durationSec,
        targetCount: 10,
        recordedCount: 10,
        kicksCount: 10,
        status: "completed",
      });
      saveMainData();
      const baby = getBabyDisplayName();
      const minText = formatDurationKorean(durationSec);
      showToast(`${minText} 만에 10회 달성! ${baby}${getBabySubjectParticle(baby)} 오늘도 활발하네요.`);
    }

    saveActiveSession();
    syncTimerLoop();
    renderAll();
  }

  function handleSessionUndoKick() {
    const s = state.activeSession;
    if ((s.status !== "running" && s.status !== "paused") || s.kicksCount <= 0) return;

    s.kicksCount -= 1;
    if (s.linkedKickIds.length > 0) {
      const lastLinkedId = s.linkedKickIds.pop();
      const idx = state.kicks.findIndex((k) => k.id === lastLinkedId);
      if (idx !== -1) {
        state.kicks.splice(idx, 1);
        saveMainData({ syncMode: "replace" });
      }
    }
    saveActiveSession();
    showToast("측정 중 직전 1회를 취소했어요.");
    renderAll();
  }

  function handleSessionReset() {
    state.activeSession = {
      sessionId: null,
      status: "idle",
      kicksCount: 0,
      startedAt: null,
      completedAt: null,
      elapsedMsBeforePause: 0,
      lastStartedAtMs: null,
      linkedKickIds: [],
      oneHourNotified: false,
      twoHourNotified: false,
    };
    saveActiveSession();
    syncTimerLoop();
    renderSessionUI();
    renderHeaderPill();
    showToast("10회 측정을 초기화했어요.");
  }

  function deleteSessionHistoryById(id) {
    const idx = state.sessions.findIndex((item) => item.id === id);
    if (idx === -1) return;
    state.sessions.splice(idx, 1);
    saveMainData({ syncMode: "replace" });
    showToast("측정 기록을 삭제했어요.");
    renderAll();
  }

  // 배뭉침·진통 타이머 로직
  function syncContractionTimerLoop() {
    clearInterval(contractionIntervalId);
    contractionIntervalId = null;
    if (state.activeContraction.isRunning) {
      contractionIntervalId = setInterval(updateContractionStopwatchUI, 250);
    }
  }

  function syncContractionShortcutState() {
    if (!els.recordContractionShortcutBtn) return;
    const isRunning = Boolean(state.activeContraction.isRunning && state.activeContraction.startedAtMs);
    els.recordContractionShortcutBtn.classList.toggle("is-running", isRunning);
    if (els.recordContractionShortcutLabel) {
      els.recordContractionShortcutLabel.textContent = isRunning ? "진통 측정 중" : "배뭉침·진통 재기";
    }
    if (els.recordContractionShortcutElapsed) {
      if (isRunning) {
        const elapsedMs = Math.max(0, Date.now() - state.activeContraction.startedAtMs);
        els.recordContractionShortcutElapsed.textContent = formatTimerMMSS(elapsedMs);
        els.recordContractionShortcutElapsed.classList.remove("hidden");
      } else {
        els.recordContractionShortcutElapsed.textContent = "00:00";
        els.recordContractionShortcutElapsed.classList.add("hidden");
      }
    }
  }

  function updateContractionShortcutButton(status = getInactivityStatus()) {
    if (!els.recordContractionShortcutBtn) return;
    const isLateStage = Boolean(status && status.stage && status.stage.key === "late");
    els.recordContractionShortcutBtn.classList.toggle("hidden", !isLateStage);
    if (isLateStage) {
      syncContractionShortcutState();
    }
  }

  function updateContractionStopwatchUI() {
    const isRunning = Boolean(state.activeContraction.isRunning && state.activeContraction.startedAtMs);
    if (els.contractionTimerDisplay) {
      if (isRunning) {
        const elapsedMs = Math.max(0, Date.now() - state.activeContraction.startedAtMs);
        els.contractionTimerDisplay.textContent = formatTimerMMSS(elapsedMs);
      } else {
        els.contractionTimerDisplay.textContent = "00:00";
      }
    }
    if (els.recordContractionShortcutBtn && !els.recordContractionShortcutBtn.classList.contains("hidden")) {
      syncContractionShortcutState();
    }
  }

  function handleToggleContraction() {
    const c = state.activeContraction;
    if (!c.isRunning) {
      c.isRunning = true;
      c.startedAtMs = Date.now();
      saveActiveContraction();
      syncContractionTimerLoop();
      renderAll();
      showToast("배뭉침(진통) 측정을 시작했어요.");
      return;
    }

    const endMs = Date.now();
    const startMs = c.startedAtMs || endMs;
    const durationSec = Math.max(1, Math.round((endMs - startMs) / 1000));
    const prev = state.contractions[0];
    let intervalSec = null;
    if (prev && prev.startTime) {
      const prevStartMs = new Date(prev.startTime).getTime();
      const diffSec = Math.round((startMs - prevStartMs) / 1000);
      if (diffSec > 0 && diffSec <= 6 * 3600) {
        intervalSec = diffSec;
      }
    }

    const startDate = new Date(startMs);
    state.contractions.unshift({
      id: generateId(),
      startTime: startDate.toISOString(),
      endTime: new Date(endMs).toISOString(),
      dateKey: getLocalDateKey(startDate),
      durationSec,
      intervalSec,
    });

    c.isRunning = false;
    c.startedAtMs = null;
    saveActiveContraction();
    saveMainData();
    syncContractionTimerLoop();
    renderAll();
    showToast(`배뭉침 ${formatDurationKorean(durationSec)} 기록되었어요.`);
  }

  function recalculateContractionIntervals(list) {
    if (!Array.isArray(list)) return;
    list.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
    for (let i = 0; i < list.length; i++) {
      if (i + 1 >= list.length) {
        list[i].intervalSec = null;
        continue;
      }
      const curMs = new Date(list[i].startTime).getTime();
      const prevMs = new Date(list[i + 1].startTime).getTime();
      const diffSec = Math.round((curMs - prevMs) / 1000);
      list[i].intervalSec = diffSec > 0 && diffSec <= 6 * 3600 ? diffSec : null;
    }
  }

  function deleteContractionById(id) {
    const idx = state.contractions.findIndex((c) => c.id === id);
    if (idx === -1) return;
    lastDeletedContractionsSnapshot = state.contractions.map((c) => ({ ...c }));
    state.contractions.splice(idx, 1);
    recalculateContractionIntervals(state.contractions);
    saveMainData({ syncMode: "replace" });
    renderAll();
    showToast("선택한 배뭉침 기록을 삭제했어요.", {
      actionLabel: "실행 취소",
      duration: 5500,
      onAction: () => {
        if (!lastDeletedContractionsSnapshot) return;
        state.contractions = lastDeletedContractionsSnapshot;
        lastDeletedContractionsSnapshot = null;
        saveMainData({ syncMode: "replace" });
        renderAll();
        showToast("삭제한 배뭉침 기록을 복원했어요.");
      },
    });
  }

  function evaluateContraction511Pattern() {
    const nowMs = Date.now();
    const recent2h = [...state.contractions]
      .filter((c) => {
        const t = new Date(c.startTime).getTime();
        return Number.isFinite(t) && t >= nowMs - TWO_HOURS_MS && t <= nowMs + 60 * 1000;
      })
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());

    if (recent2h.length < 3) {
      return { isNear511: false };
    }

    const recent1h = recent2h.filter((c) => new Date(c.startTime).getTime() >= nowMs - ONE_HOUR_MS);
    const windowList = recent1h.length >= 3 ? recent1h.slice(0, 8) : recent2h.slice(0, 6);

    const intervals = [];
    for (let i = 0; i < windowList.length - 1; i++) {
      const curMs = new Date(windowList[i].startTime).getTime();
      const prevMs = new Date(windowList[i + 1].startTime).getTime();
      const diffSec = Math.round((curMs - prevMs) / 1000);
      if (diffSec > 0 && diffSec <= 6 * 3600) {
        intervals.push(diffSec);
      }
    }

    if (intervals.length < 2) {
      return { isNear511: false };
    }

    const avgIntervalSec = intervals.reduce((acc, v) => acc + v, 0) / intervals.length;
    const avgDurationSec = windowList.reduce((acc, c) => acc + (Number(c.durationSec) || 0), 0) / windowList.length;
    const isNear511 = avgIntervalSec <= 360 && avgDurationSec >= 45;

    return {
      isNear511,
      count: windowList.length,
      avgIntervalMin: (avgIntervalSec / 60).toFixed(1),
      avgDurationSec: Math.round(avgDurationSec),
    };
  }

  function handleClearContractions() {
    openModal({
      title: "배뭉침·진통 기록 비우기",
      message: "기록된 배뭉침·진통 내역을 모두 삭제할까요?",
      confirmLabel: "비우기",
      confirmClass: "btn-primary-rose",
      onConfirm: () => {
        state.contractions = [];
        saveMainData({ syncMode: "replace" });
        renderAll();
        showToast("배뭉침·진통 기록을 비웠어요.");
      },
    });
  }

  function switchSessionSubmode(mode) {
    state.sessionSubmode = mode === "contraction" ? "contraction" : "kick";
    if (els.submodeKickBtn) {
      els.submodeKickBtn.classList.toggle("active", state.sessionSubmode === "kick");
      els.submodeKickBtn.setAttribute("aria-selected", String(state.sessionSubmode === "kick"));
    }
    if (els.submodeContractionBtn) {
      els.submodeContractionBtn.classList.toggle("active", state.sessionSubmode === "contraction");
      els.submodeContractionBtn.setAttribute("aria-selected", String(state.sessionSubmode === "contraction"));
    }
    if (els.kickSessionPanel) {
      els.kickSessionPanel.classList.toggle("hidden", state.sessionSubmode !== "kick");
    }
    if (els.contractionTimerPanel) {
      els.contractionTimerPanel.classList.toggle("hidden", state.sessionSubmode !== "contraction");
    }
  }

  // 렌더링
  function computeGoldenTimeInsight(days = 7) {
    const cutoff = Date.now() - days * DAY_MS;
    const recentValid = state.kicks.filter((k) => isValidMovement(k) && new Date(k.timestamp).getTime() >= cutoff);
    if (recentValid.length < 3) return null;

    const hourCounts = new Array(24).fill(0);
    recentValid.forEach((k) => {
      const h = new Date(k.timestamp).getHours();
      if (h >= 0 && h < 24) hourCounts[h] += 1;
    });

    let bestStart = 0;
    let bestSum = -1;
    for (let h = 0; h < 24; h++) {
      const sum = hourCounts[h] + hourCounts[(h + 1) % 24] + hourCounts[(h + 2) % 24];
      if (sum > bestSum) {
        bestSum = sum;
        bestStart = h;
      }
    }
    const endHour = (bestStart + 2) % 24;
    const fmtHour = (hr) => {
      if (hr === 0) return "자정 12시";
      if (hr < 12) return `오전 ${hr}시`;
      if (hr === 12) return "낮 12시";
      return `저녁 ${hr - 12}시`;
    };
    return `${fmtHour(bestStart)}~${endHour === 0 ? 12 : endHour > 12 ? endHour - 12 : endHour}시`;
  }

  function renderHeaderUI(status) {
    const baby = getBabyDisplayName();
    if (els.headerAppTitle) {
      els.headerAppTitle.textContent = state.userProfile.babyNickname
        ? `${baby} · 꼬물꼬물 태동 기록`
        : "꼬물꼬물 태동 기록";
    }
    if (els.headerStageBtn) {
      els.headerStageBtn.textContent = status.stage.shortLabel;
      els.headerStageBtn.classList.toggle("is-unset", status.stage.key === "unset");
    }
    renderHeaderElapsed(status);
    renderHeaderPill();
  }

  function renderHeaderPill() {
    const s = state.activeSession;
    if ((s.status === "running" || s.status === "paused") && state.activeTab !== "tab-session") {
      const label = s.status === "paused" ? "일시정지" : "측정 중";
      els.pillSessionText.textContent = `${label} ${s.kicksCount}/10`;
      els.activeSessionPill.classList.remove("hidden");
    } else {
      els.activeSessionPill.classList.add("hidden");
    }
  }

  function renderStageGuidanceBanner(status) {
    if (!els.stageGuidanceBanner) return;
    const baby = getBabyDisplayName();
    const subject = getBabySubjectParticle(baby);

    els.stageGuidanceBanner.className = "stage-banner";
    els.stageModeBadge.textContent = status.stage.modeBadge;
    els.stageBannerActionBtn.classList.add("hidden");

    if (els.contractionLateTag) {
      els.contractionLateTag.classList.toggle("hidden", status.stage.key !== "late");
    }

    if (status.stage.key === "unset") {
      els.stageBannerTitle.textContent = "임신 주수를 설정해 맞춤 가이드를 받아보세요";
      els.stageBannerDesc.textContent = "출산예정일(EDD) 입력 시 주수별 모드·알림이 자동 조절돼요.";
      els.stageBannerActionBtn.textContent = "주수 설정";
      els.stageBannerActionBtn.classList.remove("hidden");
      els.stageBannerActionBtn.onclick = () => openOnboardingModal();
      return;
    }

    if (status.stage.key === "early") {
      els.stageGuidanceBanner.classList.add("stage-early");
      els.stageBannerTitle.textContent = "자유 기록 & 다이어리 모드 (불안 알림 꺼짐)";
      els.stageBannerDesc.textContent = "아기가 작아 안 느껴지는 날도 흔해요. 움직임 느낌을 편하게 남겨보세요.";
      return;
    }

    if (status.stage.key === "pattern") {
      const golden = computeGoldenTimeInsight(14);
      els.stageBannerTitle.textContent = "패턴 탐색 모드 · 아기 활동 시간 알아가기";
      els.stageBannerDesc.textContent = golden
        ? `${baby}${subject} 주로 ${golden} 무렵 활발해요. 부드러운 체크인만 제공돼요.`
        : "수면 주기(20~40분)가 자리 잡는 시기예요. 편할 때 기록해 보세요.";
      return;
    }

    if (status.stage.key === "standard") {
      els.stageBannerTitle.textContent = "표준 관리기 · 매일 규칙적인 태동 확인";
      els.stageBannerDesc.textContent = "2시간 내 10회 집중 측정 권장 시기예요. 활동 시간 공백 리마인드가 켜져 있어요.";
      return;
    }

    // 36주 ~ 출산 (late)
    els.stageGuidanceBanner.classList.add("stage-late");
    els.stageBannerTitle.textContent = "막달 움직임 안내 · 묵직하게 미는 움직임";
    els.stageBannerDesc.textContent = "막달에는 꿈틀·미는 움직임이 늘어나며, 횟수 기준은 28주 이후와 같아요.";
    els.stageBannerActionBtn.textContent = "배뭉침 타이머 ↗";
    els.stageBannerActionBtn.classList.remove("hidden");
    els.stageBannerActionBtn.onclick = () => {
      switchSessionSubmode("contraction");
      switchTab("tab-session");
    };
  }

  function renderRecordTab(status = getInactivityStatus()) {
    renderStageGuidanceBanner(status);
    updateContractionShortcutButton(status);

    const todayAll = getTodayAllRecords();
    const todayValid = getTodayValidKicks();
    const todayContractions = getTodayContractions();
    const timelineEntries = [
      ...todayAll.map((kick) => ({
        kind: "kick",
        sortMs: new Date(kick.timestamp).getTime(),
        data: kick,
      })),
      ...todayContractions.map((contraction) => ({
        kind: "contraction",
        sortMs: new Date(contraction.startTime).getTime(),
        data: contraction,
      })),
    ].sort((a, b) => b.sortMs - a.sortMs);

    els.todayCountValue.textContent = String(todayValid.length);
    els.timelineCountBadge.textContent = `${timelineEntries.length}건`;

    if (els.todayHiccupSub) {
      if (status.todayHiccupCount > 0) {
        els.todayHiccupSub.textContent = `딸꾹질 ${status.todayHiccupCount}회 (태동 횟수 제외)`;
        els.todayHiccupSub.classList.remove("hidden");
      } else {
        els.todayHiccupSub.classList.add("hidden");
      }
    }

    if (els.kickBtnHint) {
      const debounceSec = Number(state.prefs.burstDebounceSec) || 0;
      els.kickBtnHint.textContent = debounceSec > 0
        ? `${debounceSec}초 내 연속 움직임은 1회로 묶어요`
        : "누르면 현재 시각이 바로 저장돼요";
    }

    if (todayValid.length > 0) {
      const latest = todayValid[0];
      els.lastMovementTime.textContent = formatKoreanTime(latest.timestamp);
      els.lastMovementRelative.textContent = status.inSleepWindow
        ? `${status.elapsedText} · 취침 방해금지`
        : status.elapsedText;
      els.lastMovementRelative.classList.toggle("is-overdue", status.isOverdue);
    } else {
      els.lastMovementTime.textContent = "-";
      els.lastMovementRelative.textContent = status.inSleepWindow
        ? "취침 방해금지 중"
        : status.isOverdue
          ? `앱 실행 후 ${status.elapsedText}`
          : "아직 기록이 없어요";
      els.lastMovementRelative.classList.toggle("is-overdue", status.isOverdue);
    }

    els.todayTimelineList.innerHTML = "";
    if (timelineEntries.length === 0) {
      els.timelineEmptyState.classList.remove("hidden");
      return;
    }

    els.timelineEmptyState.classList.add("hidden");
    const fragment = document.createDocumentFragment();

    timelineEntries.forEach((entry) => {
      if (entry.kind === "contraction") {
        const contraction = entry.data;
        const li = document.createElement("li");
        li.className = "timeline-item is-contraction";

        const left = document.createElement("div");
        left.className = "timeline-left";

        const dot = document.createElement("span");
        dot.className = "timeline-dot is-contraction";

        const info = document.createElement("div");
        info.className = "timeline-info";

        const top = document.createElement("div");
        top.className = "timeline-top";

        const timeEl = document.createElement("span");
        timeEl.className = "timeline-time";
        timeEl.textContent = formatKoreanTime(contraction.startTime);
        top.appendChild(timeEl);

        const typePill = document.createElement("span");
        typePill.className = "tag-pill contraction-tag";
        typePill.textContent = "배뭉침·진통";
        top.appendChild(typePill);

        const durationPill = document.createElement("span");
        durationPill.className = "tag-pill contraction-duration-tag";
        durationPill.textContent = formatDurationKorean(contraction.durationSec);
        top.appendChild(durationPill);

        if (contraction.intervalSec) {
          const intervalPill = document.createElement("span");
          intervalPill.className = "tag-pill contraction-interval-tag";
          intervalPill.textContent = `이전 간격 ${formatDurationKorean(contraction.intervalSec)}`;
          top.appendChild(intervalPill);
        }

        info.appendChild(top);
        left.appendChild(dot);
        left.appendChild(info);

        const actions = document.createElement("div");
        actions.className = "timeline-item-actions";

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "icon-delete-btn";
        delBtn.textContent = "삭제";
        delBtn.setAttribute("aria-label", `${formatKoreanTime(contraction.startTime)} 배뭉침 기록 삭제`);
        delBtn.addEventListener("click", () => deleteContractionById(contraction.id));

        actions.appendChild(delBtn);
        li.appendChild(left);
        li.appendChild(actions);
        fragment.appendChild(li);
        return;
      }

      const kick = entry.data;
      const isHiccup = kick.type === "hiccup";
      const li = document.createElement("li");
      li.className = isHiccup ? "timeline-item is-hiccup" : "timeline-item";

      const left = document.createElement("div");
      left.className = "timeline-left";

      const dot = document.createElement("span");
      dot.className = isHiccup ? "timeline-dot is-hiccup" : "timeline-dot";

      const info = document.createElement("div");
      info.className = "timeline-info";

      const top = document.createElement("div");
      top.className = "timeline-top";

      const timeEl = document.createElement("span");
      timeEl.className = "timeline-time";
      timeEl.textContent = formatKoreanTime(kick.timestamp);
      top.appendChild(timeEl);

      if (isHiccup) {
        const hiccupPill = document.createElement("span");
        hiccupPill.className = "tag-pill hiccup-tag";
        hiccupPill.textContent = "🫧 딸꾹질 · 횟수 제외";
        top.appendChild(hiccupPill);
      } else {
        const feelingPill = document.createElement("span");
        feelingPill.className = "tag-pill";
        feelingPill.textContent = kick.feeling === "쿵" ? "쿵!" : kick.type === "roll" ? "꾸물·밀기" : kick.feeling;
        top.appendChild(feelingPill);

        const intensityPill = document.createElement("span");
        intensityPill.className = "tag-pill intensity";
        intensityPill.textContent = kick.intensity;
        top.appendChild(intensityPill);

        if (kick.burstCount && kick.burstCount > 1) {
          const burstPill = document.createElement("span");
          burstPill.className = "tag-pill burst-tag";
          burstPill.textContent = `연속 ${kick.burstCount}회 → 1회 인정`;
          top.appendChild(burstPill);
        }
      }

      if (kick.source === "session") {
        const srcPill = document.createElement("span");
        srcPill.className = "tag-pill session-tag";
        srcPill.textContent = "10회 측정";
        top.appendChild(srcPill);
      } else if (kick.source === "widget") {
        const srcPill = document.createElement("span");
        srcPill.className = "tag-pill widget-tag";
        srcPill.textContent = "위젯";
        top.appendChild(srcPill);
      }

      if (Array.isArray(kick.tags) && kick.tags.length > 0) {
        kick.tags.forEach((tag) => {
          const tagPill = document.createElement("span");
          tagPill.className = "tag-pill symptom-tag";
          tagPill.textContent = tag;
          top.appendChild(tagPill);
        });
      }

      info.appendChild(top);

      if (kick.memo) {
        const memoEl = document.createElement("p");
        memoEl.className = "timeline-memo";
        memoEl.textContent = kick.memo;
        info.appendChild(memoEl);
      }

      left.appendChild(dot);
      left.appendChild(info);

      const actions = document.createElement("div");
      actions.className = "timeline-item-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "icon-edit-btn";
      editBtn.textContent = "수정";
      editBtn.setAttribute("aria-label", `${formatKoreanTime(kick.timestamp)} 기록 수정`);
      editBtn.addEventListener("click", () => openEditKickModal(kick.id));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-delete-btn";
      delBtn.textContent = "삭제";
      delBtn.setAttribute("aria-label", `${formatKoreanTime(kick.timestamp)} 기록 삭제`);
      delBtn.addEventListener("click", () => deleteKickById(kick.id));

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      li.appendChild(left);
      li.appendChild(actions);
      fragment.appendChild(li);
    });

    els.todayTimelineList.appendChild(fragment);
  }

  function renderSessionNotices() {
    const s = state.activeSession;
    const isRunningOrPaused = s.status === "running" || s.status === "paused";

    if (els.sessionOneHourNotice) {
      const show1h = isRunningOrPaused && s.oneHourNotified && !s.twoHourNotified && s.kicksCount < 10;
      els.sessionOneHourNotice.classList.toggle("hidden", !show1h);
    }

    if (els.sessionTwoHourAlert) {
      const show2h = isRunningOrPaused && s.twoHourNotified && s.kicksCount < 10;
      els.sessionTwoHourAlert.classList.toggle("hidden", !show2h);
      const telHref = sanitizeTelHref(state.userProfile.hospitalPhone);
      if (els.sessionCallHospitalBtn && els.sessionSetPhoneBtn) {
        if (telHref) {
          els.sessionCallHospitalBtn.href = telHref;
          els.sessionCallHospitalBtn.classList.remove("hidden");
          els.sessionSetPhoneBtn.classList.add("hidden");
        } else {
          els.sessionCallHospitalBtn.classList.add("hidden");
          els.sessionSetPhoneBtn.classList.remove("hidden");
        }
      }
    }
  }

  function renderSessionUI() {
    const s = state.activeSession;
    els.sessionKickCount.textContent = String(s.kicksCount);

    const ratio = Math.min(1, Math.max(0, s.kicksCount / 10));
    els.sessionProgressCircle.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    els.sessionProgressCircle.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));

    updateSessionTimerUI();
    renderSessionNotices();

    const statusLabelMap = {
      idle: "대기 중",
      running: "측정 중",
      paused: "일시정지",
      completed: "측정 완료",
    };
    els.sessionStatusBadge.textContent = statusLabelMap[s.status] || "대기 중";

    if (s.status === "running") {
      els.sessionTapKickBtn.classList.remove("hidden");
      els.sessionStartPauseBtn.textContent = "일시정지";
      els.sessionUndoKickBtn.disabled = s.kicksCount === 0;
      els.sessionResetBtn.disabled = false;
      els.sessionCompleteBanner.classList.add("hidden");
    } else if (s.status === "paused") {
      els.sessionTapKickBtn.classList.add("hidden");
      els.sessionStartPauseBtn.textContent = "이어하기";
      els.sessionUndoKickBtn.disabled = s.kicksCount === 0;
      els.sessionResetBtn.disabled = false;
      els.sessionCompleteBanner.classList.add("hidden");
    } else if (s.status === "completed") {
      els.sessionTapKickBtn.classList.add("hidden");
      els.sessionStartPauseBtn.textContent = "새로 측정하기";
      els.sessionUndoKickBtn.disabled = true;
      els.sessionResetBtn.disabled = false;
      const durSec = Math.max(1, Math.round(s.elapsedMsBeforePause / 1000));
      const baby = getBabyDisplayName();
      if (els.sessionCompleteTitle) {
        els.sessionCompleteTitle.textContent = `🎉 ${formatDurationKorean(durSec)} 만에 10회 달성!`;
      }
      els.sessionCompleteSummary.textContent = `${baby}${getBabySubjectParticle(baby)} 오늘도 활발하네요 · 총 소요 시간 ${formatDurationKorean(durSec)}`;
      els.sessionCompleteBanner.classList.remove("hidden");
    } else {
      els.sessionTapKickBtn.classList.add("hidden");
      els.sessionStartPauseBtn.textContent = "측정 시작";
      els.sessionUndoKickBtn.disabled = true;
      els.sessionResetBtn.disabled = true;
      els.sessionCompleteBanner.classList.add("hidden");
    }

    els.syncSessionToDaily.checked = state.prefs.syncSessionToDaily;

    // 완료 기록 목록
    els.sessionHistoryCount.textContent = `${state.sessions.length}건`;
    els.sessionHistoryList.innerHTML = "";
    if (state.sessions.length === 0) {
      els.sessionHistoryEmpty.classList.remove("hidden");
      return;
    }
    els.sessionHistoryEmpty.classList.add("hidden");

    const fragment = document.createDocumentFragment();
    state.sessions.forEach((item) => {
      const li = document.createElement("li");
      li.className = "session-history-item";

      const main = document.createElement("div");
      main.className = "session-history-main";

      const durEl = document.createElement("strong");
      durEl.className = "session-history-duration";
      durEl.textContent = item.status === "incomplete_alert"
        ? `2시간 미달 (${item.recordedCount || item.kicksCount}/10회) · ${formatDurationKorean(item.durationSec)}`
        : `10회 · ${formatDurationKorean(item.durationSec)}`;

      const metaEl = document.createElement("span");
      metaEl.className = "session-history-meta";
      metaEl.textContent = `${formatKoreanDateTimeShort(item.startedAt)} 시작`;

      main.appendChild(durEl);
      main.appendChild(metaEl);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-delete-btn";
      delBtn.textContent = "삭제";
      delBtn.addEventListener("click", () => deleteSessionHistoryById(item.id));

      li.appendChild(main);
      li.appendChild(delBtn);
      fragment.appendChild(li);
    });
    els.sessionHistoryList.appendChild(fragment);
  }

  function renderContractionUI() {
    if (!els.contractionToggleBtn) return;
    const isRunning = state.activeContraction.isRunning;
    els.contractionStatusBadge.textContent = isRunning ? "진행 중" : "대기 중";
    els.contractionTimerLabel.textContent = isRunning
      ? "수축이 가라앉으면 아래 버튼을 눌러 종료하세요"
      : "배뭉침이 시작될 때 버튼을 누르세요";
    els.contractionToggleBtn.textContent = isRunning ? "배뭉침 끝 (기록)" : "배뭉침 시작";
    updateContractionStopwatchUI();

    const todayKey = getLocalDateKey();
    const todayList = state.contractions.filter((c) => c.dateKey === todayKey);

    if (todayList.length > 0 && todayList[0].intervalSec) {
      els.contractionLastInterval.textContent = formatDurationKorean(todayList[0].intervalSec);
    } else {
      els.contractionLastInterval.textContent = "-";
    }

    const oneHourAgo = Date.now() - ONE_HOUR_MS;
    const recentIntervals = state.contractions
      .filter((c) => c.intervalSec && new Date(c.startTime).getTime() >= oneHourAgo)
      .map((c) => c.intervalSec);
    if (recentIntervals.length > 0) {
      const avgSec = Math.round(recentIntervals.reduce((a, b) => a + b, 0) / recentIntervals.length);
      els.contractionAvgInterval.textContent = formatDurationKorean(avgSec);
    } else {
      els.contractionAvgInterval.textContent = "-";
    }

    const pattern = evaluateContraction511Pattern();
    if (els.contractionPatternAlert) {
      els.contractionPatternAlert.classList.toggle("hidden", !pattern.isNear511);
      if (pattern.isNear511) {
        if (els.contractionPatternStats) {
          els.contractionPatternStats.textContent = `최근 ${pattern.count}회 · 평균 간격 ${pattern.avgIntervalMin}분 · 지속 ${pattern.avgDurationSec}초`;
        }
        if (els.contractionPatternDesc) {
          els.contractionPatternDesc.textContent =
            `최근 ${pattern.count}회 수축의 평균 간격이 약 ${pattern.avgIntervalMin}분, 평균 지속시간이 ${pattern.avgDurationSec}초로 ` +
            `5-1-1 참고 기준(5분 간격·1분 안팎 지속·1시간 이상)에 근접했어요. 다니시는 산부인과(분만 병원)에 전화해 현재 수치를 알리고 내원 여부를 확인해 보세요.`;
        }
        const telHref = sanitizeTelHref(state.userProfile.hospitalPhone);
        if (els.contractionPatternActions && els.contractionCallHospitalBtn && els.contractionSetPhoneBtn) {
          els.contractionPatternActions.classList.remove("hidden");
          if (telHref) {
            els.contractionCallHospitalBtn.href = telHref;
            els.contractionCallHospitalBtn.classList.remove("hidden");
            els.contractionSetPhoneBtn.classList.add("hidden");
          } else {
            els.contractionCallHospitalBtn.classList.add("hidden");
            els.contractionSetPhoneBtn.classList.remove("hidden");
          }
        }
      }
    }

    els.clearContractionsBtn.classList.toggle("hidden", state.contractions.length === 0);
    els.contractionHistoryList.innerHTML = "";
    if (state.contractions.length === 0) {
      els.contractionHistoryEmpty.classList.remove("hidden");
      return;
    }
    els.contractionHistoryEmpty.classList.add("hidden");

    const frag = document.createDocumentFragment();
    state.contractions.slice(0, 30).forEach((c) => {
      const li = document.createElement("li");
      li.className = "session-history-item";
      const main = document.createElement("div");
      main.className = "session-history-main";

      const title = document.createElement("strong");
      title.className = "session-history-duration";
      title.textContent = `지속 ${formatDurationKorean(c.durationSec)}`;

      const meta = document.createElement("span");
      meta.className = "session-history-meta";
      const intText = c.intervalSec ? ` · 이전 간격 ${formatDurationKorean(c.intervalSec)}` : " · 첫 기록";
      meta.textContent = `${formatKoreanDateTimeShort(c.startTime)}${intText}`;

      main.appendChild(title);
      main.appendChild(meta);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-delete-btn";
      delBtn.textContent = "삭제";
      delBtn.setAttribute("aria-label", `${formatKoreanDateTimeShort(c.startTime)} 배뭉침 기록 삭제`);
      delBtn.addEventListener("click", () => deleteContractionById(c.id));

      li.appendChild(main);
      li.appendChild(delBtn);
      frag.appendChild(li);
    });
    els.contractionHistoryList.appendChild(frag);
  }

  // 진료실 브리핑 리포트 렌더링
  function computeContractionIntervalsSec(list) {
    if (!Array.isArray(list) || list.length === 0) return [];
    const sorted = [...list].sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
    const intervals = [];
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      if (Number.isFinite(Number(c.intervalSec)) && Number(c.intervalSec) > 0) {
        intervals.push(Number(c.intervalSec));
      } else if (i + 1 < sorted.length) {
        const curMs = new Date(c.startTime).getTime();
        const prevMs = new Date(sorted[i + 1].startTime).getTime();
        const diffSec = Math.round((curMs - prevMs) / 1000);
        if (diffSec > 0 && diffSec <= 6 * 3600) {
          intervals.push(diffSec);
        }
      }
    }
    return intervals;
  }

  function extractUserWrittenMemo(rawMemo) {
    if (typeof rawMemo !== "string") return "";
    const trimmed = rawMemo.trim();
    if (!trimmed) return "";
    const autoPattern = /^10회 집중 측정(?:\s*\(\s*\d+\s*\/\s*\d+\s*\))?$/;
    const parts = trimmed
      .split(" / ")
      .map((p) => p.trim())
      .filter((p) => p && !autoPattern.test(p));
    return parts.join(" / ");
  }

  function formatShortMonthDay(date) {
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }

  function getBriefingSummaryData(days = state.briefingDays) {
    const now = new Date();
    const nowMs = now.getTime();
    const stage = getGestationalStageInfo(now);
    const babyRaw = (state.userProfile.babyNickname || "").trim();
    const baby = getBabyDisplayName();
    const startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1), 0, 0, 0, 0);
    const cutoffMs = startDate.getTime();
    const prevStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days * 2 - 1), 0, 0, 0, 0);
    const prevCutoffMs = prevStartDate.getTime();

    const recentAllKicks = state.kicks.filter((k) => {
      const t = new Date(k.timestamp).getTime();
      return t >= cutoffMs && t <= nowMs;
    });
    const recentValidKicks = recentAllKicks.filter(isValidMovement);
    const recentHiccups = recentAllKicks.filter((k) => k.type === "hiccup");
    const prevValidKicks = state.kicks.filter((k) => {
      const t = new Date(k.timestamp).getTime();
      return isValidMovement(k) && t >= prevCutoffMs && t < cutoffMs;
    });

    const recordedDayKeys = new Set(recentValidKicks.map((k) => k.dateKey));
    const recordedDaysCount = recordedDayKeys.size;

    const avgDailyNum = recentValidKicks.length / days;
    const avgDaily = avgDailyNum.toFixed(1);
    const prevAvgDailyNum = prevValidKicks.length / days;

    let trendSummaryText = `이전 ${days}일 기록 없음 (비교 불가)`;
    if (prevValidKicks.length > 0) {
      const diff = avgDailyNum - prevAvgDailyNum;
      const pct = prevAvgDailyNum > 0 ? Math.round((diff / prevAvgDailyNum) * 100) : 0;
      if (Math.abs(diff) < 0.5 && Math.abs(pct) < 5) {
        trendSummaryText = `유지 (이전 ${prevAvgDailyNum.toFixed(1)}회/일 → 현재 ${avgDaily}회/일)`;
      } else if (diff > 0) {
        trendSummaryText = `증가 (+${diff.toFixed(1)}회/일, +${pct}% · 이전 ${prevAvgDailyNum.toFixed(1)}회/일)`;
      } else {
        trendSummaryText = `감소 (${diff.toFixed(1)}회/일, ${pct}% · 이전 ${prevAvgDailyNum.toFixed(1)}회/일)`;
      }
    }

    const recentAllSessions = state.sessions.filter((s) => {
      const t = new Date(s.completedAt).getTime();
      return t >= cutoffMs && t <= nowMs;
    });
    const recentCompletedSessions = recentAllSessions.filter((s) => s.status !== "incomplete_alert");
    const recentOverTwoHourSessions = recentAllSessions.filter(
      (s) => s.status === "incomplete_alert" || s.durationSec > 7200
    );

    let avgSessionText = "기록 없음";
    let sessionDetailText = "기록 없음";
    if (recentCompletedSessions.length > 0) {
      const durations = recentCompletedSessions.map((s) => s.durationSec);
      const avgSec = durations.reduce((acc, v) => acc + v, 0) / durations.length;
      const minSec = Math.min(...durations);
      const maxSec = Math.max(...durations);
      avgSessionText = formatDurationKorean(avgSec);
      const overTwoHoursText = recentOverTwoHourSessions.length > 0
        ? `2시간 초과·미달 ${recentOverTwoHourSessions.length}건 있음`
        : "2시간 초과 없음";
      sessionDetailText = `완료 ${recentCompletedSessions.length}회 · 평균 ${formatDurationKorean(avgSec)} (최소 ${formatDurationKorean(minSec)} ~ 최대 ${formatDurationKorean(maxSec)}) · ${overTwoHoursText}`;
    } else if (recentOverTwoHourSessions.length > 0) {
      avgSessionText = `2시간 미달 ${recentOverTwoHourSessions.length}건`;
      sessionDetailText = `완료 0회 · 2시간 초과·미달 ${recentOverTwoHourSessions.length}건 있음`;
    }

    const golden = computeGoldenTimeInsight(days) || "데이터 부족";

    const tagCountsMap = {};
    recentAllKicks.forEach((k) => {
      if (Array.isArray(k.tags)) {
        k.tags.forEach((tag) => {
          if (tag) tagCountsMap[tag] = (tagCountsMap[tag] || 0) + 1;
        });
      }
    });
    const tagFrequency = Object.entries(tagCountsMap).sort((a, b) => b[1] - a[1]);

    const noteItems = recentAllKicks
      .map((k) => {
        const userMemo = extractUserWrittenMemo(k.memo);
        const hasTags = Array.isArray(k.tags) && k.tags.length > 0;
        if (!hasTags && !userMemo) return null;
        return {
          ...k,
          memo: userMemo,
        };
      })
      .filter(Boolean)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    // 배뭉침·진통 이력 요약 (객관적 수치만 요약)
    const allContractions = [...state.contractions].sort(
      (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
    );
    const last24hContractions = allContractions.filter(
      (c) => new Date(c.startTime).getTime() >= nowMs - DAY_MS
    );
    const last1hContractions = allContractions.filter(
      (c) => new Date(c.startTime).getTime() >= nowMs - ONE_HOUR_MS
    );
    const periodContractions = allContractions.filter(
      (c) => new Date(c.startTime).getTime() >= cutoffMs
    );

    let contractionSummary = null;
    if (allContractions.length > 0) {
      const avgAllDurSec = Math.round(
        allContractions.reduce((acc, c) => acc + (Number(c.durationSec) || 0), 0) / allContractions.length
      );
      const avg24hDurSec = last24hContractions.length > 0
        ? Math.round(
            last24hContractions.reduce((acc, c) => acc + (Number(c.durationSec) || 0), 0) / last24hContractions.length
          )
        : null;
      const allIntervals = computeContractionIntervalsSec(allContractions);
      const last24hIntervals = computeContractionIntervalsSec(last24hContractions);
      const avgAllIntervalMin = allIntervals.length > 0
        ? (allIntervals.reduce((acc, v) => acc + v, 0) / allIntervals.length / 60).toFixed(1)
        : null;
      const avg24hIntervalMin = last24hIntervals.length > 0
        ? (last24hIntervals.reduce((acc, v) => acc + v, 0) / last24hIntervals.length / 60).toFixed(1)
        : null;
      const latest = allContractions[0];

      contractionSummary = {
        totalCount: allContractions.length,
        periodCount: periodContractions.length,
        last24hCount: last24hContractions.length,
        last1hCount: last1hContractions.length,
        avgAllDurSec,
        avg24hDurSec,
        avgAllIntervalMin,
        avg24hIntervalMin,
        latestStartTime: latest.startTime,
        latestDurationSec: Math.round(Number(latest.durationSec) || 0),
      };
    }

    // 임상 참고용 브리핑 텍스트 생성 (미리보기 & 클립보드 복사 동일 원천)
    const weekStr = stage.ga ? `${stage.ga.weeks}주 ${stage.ga.days}일` : "미설정";
    const eddStr = state.userProfile.edd || "미설정";
    const periodRangeStr = `최근 ${days}일 (${formatShortMonthDay(startDate)} ~ ${formatShortMonthDay(now)})`;
    const babyLabel = babyRaw || "미설정";

    const lines = [
      `[산부인과 진료 참고용 태동·수축 요약]`,
      `■ 산모/아기 정보`,
      `- 태명: ${babyLabel} / 현재 임신 주수: ${weekStr} / 출산예정일: ${eddStr}`,
      `- 분석 기간: ${periodRangeStr}`,
      ``,
      `■ 태동 요약`,
      `- 기록 일수: ${recordedDaysCount}일 / ${days}일`,
      `- 일평균 유효 태동: ${avgDaily}회 (기간 총 ${recentValidKicks.length}회)`,
      `- 최근 추이: ${trendSummaryText}`,
      `- 10회 집중 측정: ${sessionDetailText}`,
      `- 가장 활발한 시간대: ${golden}`,
      `- 딸꾹질 횟수(구분): ${recentHiccups.length}건 (유효 태동 횟수와 별도 집계)`,
    ];

    lines.push(``);
    lines.push(`■ 증상 태그 빈도 및 특이사항 메모`);
    if (tagFrequency.length > 0) {
      lines.push(`- 증상 태그 빈도: ${tagFrequency.map(([tag, cnt]) => `${tag} ${cnt}회`).join(", ")}`);
    } else {
      lines.push(`- 증상 태그 빈도: 없음`);
    }

    if (noteItems.length > 0) {
      lines.push(`- 최근 특이사항 메모 (최대 5건):`);
      noteItems.slice(0, 5).forEach((n) => {
        const tagText = n.tags && n.tags.length > 0 ? `${n.tags.join(" ")} ` : "";
        const memoText = n.memo || "(태그만 기록)";
        lines.push(`  · ${formatKoreanDateTimeShort(n.timestamp)} · ${tagText}${memoText}`);
      });
    } else {
      lines.push(`- 최근 특이사항 메모: 없음`);
    }

    if (contractionSummary) {
      lines.push(``);
      lines.push(`■ 배뭉침·진통 이력 요약 (객관적 수치)`);
      lines.push(`- 총 기록 횟수: 전체 ${contractionSummary.totalCount}회 (최근 ${days}일 ${contractionSummary.periodCount}회 · 최근 24시간 ${contractionSummary.last24hCount}회)`);
      const dur24Str = contractionSummary.avg24hDurSec !== null ? `${contractionSummary.avg24hDurSec}초` : "기록 없음";
      lines.push(`- 평균 지속시간: 최근 24시간 ${dur24Str} / 전체 기간 ${contractionSummary.avgAllDurSec}초`);
      const int24Str = contractionSummary.avg24hIntervalMin !== null ? `${contractionSummary.avg24hIntervalMin}분` : "계산 불가";
      const intAllStr = contractionSummary.avgAllIntervalMin !== null ? `${contractionSummary.avgAllIntervalMin}분` : "계산 불가";
      lines.push(`- 평균 간격: 최근 24시간 ${int24Str} / 전체 기간 ${intAllStr}`);
      lines.push(`- 최근 수축 시각 및 빈도: ${formatKoreanDateTimeShort(contractionSummary.latestStartTime)} (지속 ${contractionSummary.latestDurationSec}초) · 최근 1시간 ${contractionSummary.last1hCount}회, 최근 24시간 ${contractionSummary.last24hCount}회`);
    }

    lines.push(``);
    lines.push(`※ 자가 관찰 참고용 고지: 본 요약은 산모의 일상 관찰 기록을 정리한 참고 자료이며 의학적 진단을 대체하지 않습니다. 다태아 개별 구분은 지원하지 않으며 단태아 기준 기록입니다.`);

    const briefingText = lines.join("\n");

    return {
      days,
      stage,
      baby,
      recentValidKicks,
      recentHiccups,
      recentCompletedSessions,
      recentOverTwoHourSessions,
      recordedDaysCount,
      avgDaily,
      avgSessionText,
      sessionDetailText,
      trendSummaryText,
      golden,
      tagFrequency,
      noteItems,
      contractionSummary,
      briefingText,
    };
  }

  function renderBriefingReport() {
    if (!els.briefingHeatmapContainer) return;
    const days = state.briefingDays === 14 ? 14 : 7;
    if (els.briefingPeriod7Btn) els.briefingPeriod7Btn.classList.toggle("active", days === 7);
    if (els.briefingPeriod14Btn) els.briefingPeriod14Btn.classList.toggle("active", days === 14);

    const info = getBriefingSummaryData(days);
    els.briefingWeekValue.textContent = info.stage.ga
      ? `${info.baby} · ${info.stage.ga.weeks}주 ${info.stage.ga.days}일`
      : `${info.baby} · 주수 미설정`;
    els.briefingAvgSessionValue.textContent = info.avgSessionText;
    els.briefingAvgDailyValue.textContent = info.recentHiccups.length > 0
      ? `${info.avgDaily}회 (딸꾹질 ${info.recentHiccups.length}건)`
      : `${info.avgDaily}회`;
    els.briefingGoldenHourValue.textContent = info.golden;

    // 3시간 블록 x N일 히트맵 렌더링
    const now = new Date();
    const rows = [];
    let maxCell = 0;
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = getLocalDateKey(d);
      const buckets = new Array(8).fill(0);
      state.kicks.forEach((k) => {
        if (k.dateKey === key && isValidMovement(k)) {
          const h = new Date(k.timestamp).getHours();
          const b = Math.min(7, Math.floor(h / 3));
          buckets[b] += 1;
          if (buckets[b] > maxCell) maxCell = buckets[b];
        }
      });
      rows.push({
        label: i === 0 ? "오늘" : `${d.getMonth() + 1}/${d.getDate()}`,
        buckets,
      });
    }

    const colHeads = ["0시", "3시", "6시", "9시", "12시", "15시", "18시", "21시"];
    let html = `<div class="heatmap-grid"><span></span>`;
    colHeads.forEach((c) => {
      html += `<span class="heatmap-col-head">${c}</span>`;
    });
    rows.forEach((r) => {
      html += `<span class="heatmap-row-label">${r.label}</span>`;
      r.buckets.forEach((val, idx) => {
        let lv = "";
        if (val > 0) {
          const ratio = maxCell > 0 ? val / maxCell : 0;
          lv = ratio >= 0.75 ? "lv-4" : ratio >= 0.5 ? "lv-3" : ratio >= 0.25 ? "lv-2" : "lv-1";
        }
        html += `<span class="heatmap-cell ${lv}" title="${r.label} ${idx * 3}~${idx * 3 + 3}시: ${val}회">${val > 0 ? val : ""}</span>`;
      });
    });
    html += `</div>`;
    els.briefingHeatmapContainer.innerHTML = html;

    // 증상 태그 빈도 & 특이사항 메모 리스트
    if (els.briefingTagSummary) {
      els.briefingTagSummary.innerHTML = "";
      if (info.tagFrequency.length > 0) {
        els.briefingTagSummary.classList.remove("hidden");
        info.tagFrequency.forEach(([tag, count]) => {
          const chip = document.createElement("span");
          chip.className = "briefing-tag-chip";
          chip.textContent = `${tag} ${count}회`;
          els.briefingTagSummary.appendChild(chip);
        });
      } else {
        els.briefingTagSummary.classList.add("hidden");
      }
    }

    els.briefingNotesCount.textContent = `${info.noteItems.length}건`;
    els.briefingNotesList.innerHTML = "";
    if (info.noteItems.length === 0) {
      els.briefingNotesEmpty.classList.remove("hidden");
    } else {
      els.briefingNotesEmpty.classList.add("hidden");
      const frag = document.createDocumentFragment();
      info.noteItems.slice(0, 5).forEach((item) => {
        const li = document.createElement("li");
        li.className = "briefing-note-item";
        const meta = document.createElement("span");
        meta.className = "briefing-note-meta";
        const tagsPart = item.tags && item.tags.length > 0 ? ` · ${item.tags.join(" ")}` : "";
        meta.textContent = `${formatKoreanDateTimeShort(item.timestamp)}${tagsPart}`;
        li.appendChild(meta);
        if (item.memo) {
          const body = document.createElement("span");
          body.className = "briefing-note-body";
          body.textContent = item.memo;
          li.appendChild(body);
        }
        frag.appendChild(li);
      });
      els.briefingNotesList.appendChild(frag);
    }

    // 배뭉침·진통 이력 요약 UI
    if (els.briefingContractionBadge && els.briefingContractionSummary) {
      const cs = info.contractionSummary;
      if (cs) {
        els.briefingContractionBadge.textContent = `총 ${cs.totalCount}회`;
        const dur24 = cs.avg24hDurSec !== null ? `${cs.avg24hDurSec}초` : "기록 없음";
        const int24 = cs.avg24hIntervalMin !== null ? `${cs.avg24hIntervalMin}분` : "계산 불가";
        const intAll = cs.avgAllIntervalMin !== null ? `${cs.avgAllIntervalMin}분` : "계산 불가";
        els.briefingContractionSummary.innerHTML =
          `<div>총 <strong>${cs.totalCount}회</strong> 기록 (최근 24시간 <strong>${cs.last24hCount}회</strong> · 최근 1시간 <strong>${cs.last1hCount}회</strong>)</div>` +
          `<div>평균 지속시간: 24시간 <strong>${dur24}</strong> / 전체 <strong>${cs.avgAllDurSec}초</strong></div>` +
          `<div>평균 간격: 24시간 <strong>${int24}</strong> / 전체 <strong>${intAll}</strong></div>` +
          `<div>최근 수축: <strong>${formatKoreanDateTimeShort(cs.latestStartTime)}</strong> (지속 ${cs.latestDurationSec}초)</div>`;
      } else {
        els.briefingContractionBadge.textContent = "0건";
        els.briefingContractionSummary.textContent = "기록된 배뭉침·진통 이력이 없어요.";
      }
    }

    // 미리보기 원문 (복사 텍스트와 100% 동일)
    if (els.briefingPreviewText) {
      els.briefingPreviewText.textContent = info.briefingText;
    }
  }

  async function copyClinicBriefingText() {
    const info = getBriefingSummaryData(state.briefingDays);
    const text = info.briefingText;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      showToast("진료실 브리핑 요약을 클립보드에 복사했어요.");
    } catch (err) {
      showToast("복사에 실패했어요.");
    }
  }

  // 순수 SVG 차트 렌더링 (유효 태동만 집계)
  function renderHourlyChart() {
    const todayKicks = getTodayValidKicks();
    const counts = new Array(24).fill(0);
    todayKicks.forEach((k) => {
      const h = new Date(k.timestamp).getHours();
      if (h >= 0 && h < 24) counts[h] += 1;
    });

    const maxCount = Math.max(...counts);
    if (todayKicks.length === 0) {
      els.peakHourBadge.textContent = "-";
      els.hourlyChartContainer.innerHTML = `<div class="chart-empty">오늘 유효 태동을 기록하면 시간대별 분포 그래프가 그려져요.</div>`;
      return;
    }

    const peakHour = counts.indexOf(maxCount);
    els.peakHourBadge.textContent = `최다 ${peakHour}시 (${maxCount}회)`;

    const width = 400;
    const height = 166;
    const padL = 12;
    const padR = 12;
    const padT = 22;
    const padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const step = plotW / 24;
    const barW = Math.max(6, step - 4);

    const chartEmptyColor = getThemeCssVar("--chart-empty", "#F2E7E0");
    const chartBarColor = getThemeCssVar("--chart-bar", "#F1AEA6");
    const chartPeakColor = getThemeCssVar("--chart-bar-peak", "#D97367");
    const textMutedColor = getThemeCssVar("--text-muted", "#82716C");
    const textLightColor = getThemeCssVar("--text-light", "#A89893");
    const borderColor = getThemeCssVar("--border", "#F2E4DC");

    let barsSvg = "";
    for (let h = 0; h < 24; h++) {
      const val = counts[h];
      const barH = maxCount > 0 ? Math.max(val > 0 ? 6 : 2, (val / maxCount) * plotH) : 2;
      const x = padL + h * step + (step - barW) / 2;
      const y = padT + plotH - barH;
      const isPeak = val > 0 && val === maxCount;
      const fill = val === 0 ? chartEmptyColor : isPeak ? chartPeakColor : chartBarColor;

      barsSvg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${fill}">
        <title>${h}시: ${val}회</title>
      </rect>`;

      if (val > 0) {
        barsSvg += `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${textMutedColor}">${val}</text>`;
      }

      if (h === 0 || h === 6 || h === 12 || h === 18 || h === 23) {
        barsSvg += `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="10" fill="${textLightColor}">${h}시</text>`;
      }
    }

    els.hourlyChartContainer.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="시간대별 태동 막대 차트">
        <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="${borderColor}" stroke-width="1.2" />
        ${barsSvg}
      </svg>
    `;
  }

  function renderWeeklyChart() {
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = getLocalDateKey(d);
      const count = state.kicks.filter((k) => k.dateKey === key && isValidMovement(k)).length;
      const label = i === 0 ? "오늘" : `${d.getMonth() + 1}/${d.getDate()}`;
      days.push({ key, label, count, isToday: i === 0 });
    }

    const total7 = days.reduce((acc, item) => acc + item.count, 0);
    const avg = (total7 / 7).toFixed(1);
    els.weeklyAvgBadge.textContent = `일 평균 ${avg}회`;

    if (total7 === 0) {
      els.weeklyChartContainer.innerHTML = `<div class="chart-empty">최근 7일 동안의 기록이 쌓이면 추이 차트가 나타나요.</div>`;
      return;
    }

    const maxCount = Math.max(1, ...days.map((d) => d.count));
    const width = 400;
    const height = 172;
    const padL = 16;
    const padR = 16;
    const padT = 24;
    const padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const step = plotW / 7;
    const barW = 26;

    const weekEmptyColor = getThemeCssVar("--chart-week-empty", "#EDE4DF");
    const weekTodayColor = getThemeCssVar("--chart-week-today", "#6FA99B");
    const weekBarColor = getThemeCssVar("--chart-week-bar", "#B5D8CF");
    const textMainColor = getThemeCssVar("--text-main", "#3D312E");
    const textMutedColor = getThemeCssVar("--text-muted", "#82716C");
    const sageDeepColor = getThemeCssVar("--sage-deep", "#579385");
    const borderColor = getThemeCssVar("--border", "#F2E4DC");

    let barsSvg = "";
    days.forEach((day, idx) => {
      const barH = day.count > 0 ? Math.max(8, (day.count / maxCount) * plotH) : 3;
      const x = padL + idx * step + (step - barW) / 2;
      const y = padT + plotH - barH;
      const fill = day.count === 0 ? weekEmptyColor : day.isToday ? weekTodayColor : weekBarColor;
      const labelColor = day.isToday ? textMainColor : textMutedColor;
      const labelWeight = day.isToday ? "700" : "500";

      barsSvg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${barH.toFixed(1)}" rx="6" fill="${fill}">
        <title>${day.label}: ${day.count}회</title>
      </rect>`;

      barsSvg += `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="${day.isToday ? sageDeepColor : textMutedColor}">${day.count}</text>`;
      barsSvg += `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="10.5" font-weight="${labelWeight}" fill="${labelColor}">${day.label}</text>`;
    });

    els.weeklyChartContainer.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="최근 7일 일별 태동 추이 차트">
        <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="${borderColor}" stroke-width="1.2" />
        ${barsSvg}
      </svg>
    `;
  }

  function renderHeaderElapsed(status) {
    if (!els.headerElapsedLabel) return;
    if (status.inSleepWindow) {
      const sw = state.userProfile.sleepWindow;
      els.headerElapsedLabel.textContent = status.hasTodayKick
        ? `취침 방해금지 중 (${sw.start}~${sw.end}) · 마지막 ${status.elapsedText}`
        : `취침 방해금지 중 (${sw.start}~${sw.end})`;
      els.headerElapsedLabel.classList.remove("is-overdue");
      return;
    }
    if (status.hasTodayKick) {
      els.headerElapsedLabel.textContent = `마지막 태동 · ${status.elapsedText}`;
    } else if (status.isOverdue || status.isGentleRemind) {
      els.headerElapsedLabel.textContent = `오늘 미기록 · ${status.elapsedText}`;
    } else {
      els.headerElapsedLabel.textContent = "오늘 기록 대기 중";
    }
    els.headerElapsedLabel.classList.toggle("is-overdue", status.isOverdue);
  }

  function renderInactivityBanner(status) {
    if (!els.inactivityAlertBanner) return;
    if (isWidgetMode || status.alertsDisabledByStage || (!status.isOverdue && !status.isGentleRemind)) {
      els.inactivityAlertBanner.classList.add("hidden");
      return;
    }

    const baby = getBabyDisplayName();
    const pos = baby + (baby.charCodeAt(baby.length - 1) >= 0xAC00 && (baby.charCodeAt(baby.length - 1) - 0xAC00) % 28 > 0 ? "이의" : "의");

    if (status.isGentleRemind) {
      els.inactivityAlertBanner.classList.add("is-gentle");
      els.alertBannerIcon.textContent = "♡";
      els.alertBannerTitle.textContent = "가벼운 태동 체크인";
      els.alertBannerElapsedBadge.textContent = "패턴 탐색기";
      els.alertBannerMessage.textContent = `오늘 ${pos} 태동을 느껴보셨나요?\n24~27주에는 아기 자세에 따라 움직임이 둔하게 느껴질 수 있어요. 편안할 때 기록을 남겨보세요.`;
      els.alertStartSessionBtn.textContent = "10회 집중 측정해보기";
      els.inactivityAlertBanner.classList.remove("hidden");
      return;
    }

    els.inactivityAlertBanner.classList.remove("is-gentle");
    els.alertBannerIcon.textContent = "!";
    els.alertBannerTitle.textContent = "1단계 일상 기록 공백 리마인드";
    els.alertBannerElapsedBadge.textContent = status.activeElapsedText;
    els.alertBannerMessage.textContent = status.hasTodayKick
      ? `${pos} 최근 태동 기록이 활동 시간 기준 ${status.thresholdHours}시간 동안 없었어요.\n물 한 잔 마시고 10분 정도 옆으로 누워 집중 측정을 시작해 볼까요?`
      : `활동 시간 기준 ${status.thresholdHours}시간 동안 오늘 태동 기록이 없었어요.\n물 한 잔 마시고 옆으로 누워 움직임을 살펴볼까요?`;
    els.alertStartSessionBtn.textContent = "10회 집중 측정 시작하기";
    els.inactivityAlertBanner.classList.remove("hidden");
  }

  function shouldShowMorningReminderNow(status) {
    if (!state.prefs.morningReminderEnabled) return false;
    if (!status || status.hasTodayKick || status.inSleepWindow) return false;
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const wake = getWakeTimeParts();
    return nowMins >= wake.totalMins;
  }

  function renderMorningBanner(status) {
    if (!els.morningCheckBanner) return;
    const todayKey = getLocalDateKey();
    let dismissedToday = false;
    try {
      dismissedToday = localStorage.getItem(STORAGE_KEYS.MORNING_DISMISSED) === todayKey;
    } catch (_) {
      dismissedToday = false;
    }

    const inactivityVisible = Boolean(
      els.inactivityAlertBanner && !els.inactivityAlertBanner.classList.contains("hidden")
    );
    const shouldShow =
      !isWidgetMode &&
      state.activeTab === "tab-record" &&
      !inactivityVisible &&
      !dismissedToday &&
      shouldShowMorningReminderNow(status);

    if (!shouldShow) {
      els.morningCheckBanner.classList.add("hidden");
      return;
    }

    const wake = getWakeTimeParts();
    if (els.morningBannerTitle) {
      els.morningBannerTitle.textContent = "좋은 아침이에요!";
    }
    if (els.morningBannerTimeBadge) {
      els.morningBannerTimeBadge.textContent = formatClockKoreanFromParts(wake.hour, wake.minute);
    }
    if (els.morningBannerMessage) {
      els.morningBannerMessage.textContent = getMorningReminderBody();
    }
    els.morningCheckBanner.classList.remove("hidden");
  }

  function checkAndSendMorningNotification(status) {
    if (isWidgetMode || getAndroidBridge()) return;
    if (!shouldShowMorningReminderNow(status)) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;

    const todayKey = getLocalDateKey();
    try {
      if (localStorage.getItem(STORAGE_KEYS.MORNING_NOTIFIED) === todayKey) return;
      localStorage.setItem(STORAGE_KEYS.MORNING_NOTIFIED, todayKey);
      dispatchBrowserNotification("좋은 아침이에요! ☀️", {
        body: getMorningReminderBody(),
        tag: "fetal-movement-morning",
      }).catch((err) => {
        console.error("아침 리마인드 브라우저 알림 오류:", err);
      });
    } catch (err) {
      console.error("아침 리마인드 브라우저 알림 오류:", err);
    }
  }

  function renderFloatingWidget(status) {
    if (!els.floatingQuickWidget || !els.appShell) return;
    const enabled = !isWidgetMode && state.prefs.floatingWidgetEnabled && state.activeTab !== "tab-record";
    els.floatingQuickWidget.classList.toggle("hidden", !enabled);
    els.appShell.classList.toggle("has-floating-widget", enabled);
    if (!enabled) return;

    els.floatingQuickWidget.classList.toggle("is-collapsed", state.prefs.floatingWidgetCollapsed);
    els.floatingQuickWidget.classList.toggle("is-overdue", status.isOverdue);

    els.fwTodayCount.textContent = `오늘 ${status.todayCount}회`;
    els.fwAlertTag.classList.toggle("hidden", !status.isOverdue);

    if (status.hasTodayKick) {
      els.fwElapsedText.textContent = `마지막 태동 · ${status.elapsedText}`;
      els.fwPillText.textContent = `${status.todayCount}회 · ${status.elapsedText}`;
    } else if (status.isOverdue) {
      els.fwElapsedText.textContent = `오늘 미기록 · ${status.elapsedText}`;
      els.fwPillText.textContent = `${status.todayCount}회 · 확인`;
    } else {
      els.fwElapsedText.textContent = status.inSleepWindow ? "취침 방해금지 중" : "아직 오늘 기록이 없어요";
      els.fwPillText.textContent = `${status.todayCount}회 · 대기 중`;
    }
  }

  function renderWidgetCard(refs, status) {
    if (!refs) return;
    if (refs.card) {
      refs.card.classList.toggle("is-overdue", status.isOverdue);
    }
    if (refs.title) {
      const nickname = (state.userProfile.babyNickname || "").trim();
      const gaText = status.stage && status.stage.ga ? `${status.stage.ga.weeks}주 ${status.stage.ga.days}일` : null;
      if (nickname && gaText) refs.title.textContent = `${nickname} · ${gaText}`;
      else if (nickname) refs.title.textContent = `${nickname} · 태동`;
      else if (gaText) refs.title.textContent = `꼬물꼬물 태동 · ${gaText}`;
      else refs.title.textContent = "꼬물꼬물 태동";
    }
    refs.todayCount.textContent = String(status.todayCount);
    refs.elapsed.classList.toggle("is-overdue", status.isOverdue);

    if (status.hasTodayKick) {
      refs.elapsed.textContent = `오늘 · ${status.elapsedText}`;
    } else if (status.isOverdue) {
      refs.elapsed.textContent = `오늘 기록 없음 · ${status.elapsedText}`;
    } else {
      refs.elapsed.textContent = status.inSleepWindow ? "취침 방해금지 중" : "아직 기록 없음";
    }

    if (status.isOverdue) {
      refs.alertBox.textContent = `${status.thresholdHours}시간 초과`;
      refs.alertBox.classList.remove("hidden");
    } else {
      refs.alertBox.classList.add("hidden");
    }

    const hasUndo = Boolean(
      state.widgetLastAddedKickId && state.kicks.some((k) => k.id === state.widgetLastAddedKickId)
    );
    if (hasUndo) {
      const kick = state.kicks.find((k) => k.id === state.widgetLastAddedKickId);
      refs.undoText.textContent = kick.burstCount > 1
        ? `연속 ${kick.burstCount}회 (1회 인정)`
        : `${formatKoreanTime(kick.timestamp)} 기록됨`;
      refs.undoBar.classList.remove("hidden");
      if (refs.subRow) refs.subRow.classList.add("hidden");
    } else {
      refs.undoBar.classList.add("hidden");
      if (refs.subRow) refs.subRow.classList.remove("hidden");
    }
  }

  function supportsDocumentPip() {
    return typeof window !== "undefined" &&
      "documentPictureInPicture" in window &&
      typeof window.documentPictureInPicture?.requestWindow === "function";
  }

  function updateNotificationSettingsUI() {
    if (!els.prefBrowserNotifyEnabled || !els.notifyPermissionStatus) return;

    const bridge = getAndroidBridge();
    if (bridge) {
      const permitted = typeof bridge.areNotificationsEnabled === "function"
        ? Boolean(bridge.areNotificationsEnabled())
        : false;
      els.prefBrowserNotifyEnabled.disabled = false;
      els.testNotificationBtn.disabled = false;
      if (!permitted) {
        els.prefBrowserNotifyEnabled.checked = false;
        els.notifyPermissionStatus.textContent = "안드로이드 알림 권한: 꺼져 있음 (켜면 권한을 요청해요)";
      } else {
        els.prefBrowserNotifyEnabled.checked = state.prefs.browserNotifyEnabled;
        els.notifyPermissionStatus.textContent = state.prefs.browserNotifyEnabled
          ? "안드로이드 알림: 허용됨 · 백그라운드 알림 켜짐"
          : "안드로이드 알림: 허용됨 · 백그라운드 알림 꺼짐";
      }
      return;
    }

    if (!("Notification" in window)) {
      els.prefBrowserNotifyEnabled.checked = false;
      els.prefBrowserNotifyEnabled.disabled = true;
      els.testNotificationBtn.disabled = true;
      els.notifyPermissionStatus.textContent = "알림 권한: 이 브라우저에서는 지원되지 않아요";
      return;
    }

    const perm = Notification.permission;
    els.prefBrowserNotifyEnabled.disabled = false;
    els.testNotificationBtn.disabled = false;

    if (perm === "granted") {
      els.prefBrowserNotifyEnabled.checked = state.prefs.browserNotifyEnabled;
      els.notifyPermissionStatus.textContent = state.prefs.browserNotifyEnabled
        ? "알림 권한: 허용됨 · 알림 켜짐"
        : "알림 권한: 허용됨 · 알림 꺼짐";
    } else if (perm === "denied") {
      els.prefBrowserNotifyEnabled.checked = false;
      els.notifyPermissionStatus.textContent = "알림 권한: 브라우저에서 차단됨 (사이트 설정에서 허용 가능)";
    } else {
      els.prefBrowserNotifyEnabled.checked = false;
      els.notifyPermissionStatus.textContent = "알림 권한: 아직 허용되지 않음 (켜면 권한을 요청해요)";
    }
  }

  function renderMorningReminderSettingsUI(previewWakeValue) {
    if (!els.prefMorningReminderEnabled && !els.morningReminderTimeDesc) return;
    const enabled = Boolean(state.prefs.morningReminderEnabled);
    const wake = getWakeTimeParts(previewWakeValue || state.userProfile.sleepWindow.end);
    const wakeText = formatClockKoreanFromParts(wake.hour, wake.minute);

    if (els.prefMorningReminderEnabled) {
      els.prefMorningReminderEnabled.checked = enabled;
    }
    if (els.morningReminderTimeDesc) {
      els.morningReminderTimeDesc.textContent = enabled
        ? `매일 기상 시각(${wakeText})에 오늘 첫 태동 기록이 없으면 다정하게 알려드려요`
        : `꺼짐 · 켜면 기상 시각(${wakeText})에 첫 태동 확인 알림을 보내드려요`;
    }
    if (els.morningReminderStatusHint) {
      const bridge = getAndroidBridge();
      if (!enabled) {
        els.morningReminderStatusHint.textContent = "수면 시간의 기상 시각과 연동 · 현재 꺼져 있어요";
      } else if (bridge) {
        const permitted = typeof bridge.areNotificationsEnabled === "function"
          ? Boolean(bridge.areNotificationsEnabled())
          : false;
        els.morningReminderStatusHint.textContent = permitted
          ? `매일 ${wakeText} 로컬 알림 예약 · 오늘 기록이 있으면 자동 생략돼요`
          : "알림 권한이 꺼져 있어 인앱 배너로 먼저 안내해 드려요";
      } else if ("Notification" in window && Notification.permission === "granted") {
        els.morningReminderStatusHint.textContent = `기상 시각(${wakeText}) 이후 첫 실행 시 알림·인앱 배너로 안내해 드려요`;
      } else {
        els.morningReminderStatusHint.textContent = `기상 시각(${wakeText}) 이후 앱 실행 시 따뜻한 인앱 배너로 안내해 드려요`;
      }
    }
  }

  function renderProfileSettingsUI() {
    if (!els.prefEddInput) return;
    const p = state.userProfile;
    els.prefEddInput.value = p.edd || "";
    els.prefBabyNicknameInput.value = p.babyNickname || "";
    els.prefHospitalPhoneInput.value = p.hospitalPhone || "";
    els.prefSleepEnabled.checked = Boolean(p.sleepWindow.enabled);
    els.prefSleepStart.value = p.sleepWindow.start || "23:00";
    els.prefSleepEnd.value = p.sleepWindow.end || "07:30";
    if (els.sleepTimeInputsWrap) {
      els.sleepTimeInputsWrap.classList.toggle("hidden", !p.sleepWindow.enabled);
    }

    renderMorningReminderSettingsUI(p.sleepWindow.end);
    updateWeekPreview(p.edd, els.calculatedWeekPreview, els.profileWeekBadge);

    const telHref = sanitizeTelHref(p.hospitalPhone);
    if (els.profileCallHospitalLink) {
      if (telHref) {
        els.profileCallHospitalLink.href = telHref;
        els.profileCallHospitalLink.classList.remove("hidden");
      } else {
        els.profileCallHospitalLink.classList.add("hidden");
      }
    }
  }

  function updateWeekPreview(eddStr, descEl, badgeEl) {
    const ga = calculateGestationalAge(eddStr, new Date());
    if (!eddStr) {
      if (descEl) descEl.textContent = "예정일을 입력하면 임신 주수(16~23주/24~27주/28~35주/36주+)가 자동 계산돼요.";
      if (badgeEl) badgeEl.textContent = "미설정";
      return;
    }
    if (!ga) {
      if (descEl) descEl.textContent = "올바른 출산예정일 범위를 입력해 주세요.";
      if (badgeEl) badgeEl.textContent = "범위 확인";
      return;
    }
    let stageName = "태동 인지 초기";
    if (ga.weeks >= 36) stageName = "만삭·분만 대기기";
    else if (ga.weeks >= 28) stageName = "표준 관리기";
    else if (ga.weeks >= 24) stageName = "패턴 형성기";
    const dDayText = ga.daysUntilEdd >= 0 ? `D-${ga.daysUntilEdd}` : `D+${Math.abs(ga.daysUntilEdd)}`;
    if (descEl) descEl.textContent = `현재 임신 ${ga.weeks}주 ${ga.days}일 (${dDayText}) · ${stageName} 모드로 동작해요.`;
    if (badgeEl) badgeEl.textContent = `${ga.weeks}주 ${ga.days}일`;
  }

  function renderWidgetAndAlertSettings(status = getInactivityStatus()) {
    if (els.burstDebounceChips) {
      els.burstDebounceChips.querySelectorAll(".chip").forEach((chip) => {
        const val = Number(chip.dataset.debounce);
        chip.classList.toggle("active", val === Number(state.prefs.burstDebounceSec));
      });
    }
    if (els.prefFloatingWidgetEnabled) {
      els.prefFloatingWidgetEnabled.checked = state.prefs.floatingWidgetEnabled;
    }
    if (els.widgetSupportHint || els.openQuickWidgetBtn) {
      if (getAndroidBridge()) {
        if (els.widgetSupportHint) {
          els.widgetSupportHint.textContent = "폰 바탕화면에 '꼬물꼬물 태동 기록' 홈 화면 위젯을 추가해 앱을 열지 않고 바로 기록할 수 있어요.";
        }
        if (els.openQuickWidgetBtn) {
          els.openQuickWidgetBtn.textContent = "홈 화면에 위젯 추가하기";
        }
      } else if (supportsDocumentPip()) {
        if (els.widgetSupportHint) {
          els.widgetSupportHint.textContent = "다른 창 위에도 항상 띄워두고 1탭으로 태동을 기록할 수 있어요.";
        }
        if (els.openQuickWidgetBtn) {
          els.openQuickWidgetBtn.textContent = "항상 위에 미니 위젯 띄우기";
        }
      } else {
        if (els.widgetSupportHint) {
          els.widgetSupportHint.textContent = "별도의 작은 독립 창을 열어두고 1탭으로 태동을 기록할 수 있어요.";
        }
        if (els.openQuickWidgetBtn) {
          els.openQuickWidgetBtn.textContent = "독립 미니 위젯 창 열기";
        }
      }
    }
    if (els.thresholdStageHint) {
      if (status.alertsDisabledByStage) {
        els.thresholdStageHint.textContent = "현재 16~23주(인지 초기)이므로 불안 유발을 막기 위해 미기록 경고 알림이 자동 비활성화됩니다.";
      } else if (status.stage.key === "pattern") {
        els.thresholdStageHint.textContent = "24~27주(패턴 형성기)에는 강제 경고 대신 가벼운 체크인 리마인드만 표시됩니다.";
      } else {
        els.thresholdStageHint.textContent = "28주 이후 활동 시간대 기준 · 3~4시간 권장 (취침 시간대는 자동 일시 정지)";
      }
    }
    if (els.alertThresholdChips) {
      els.alertThresholdChips.querySelectorAll(".chip").forEach((chip) => {
        const val = Number(chip.dataset.threshold);
        chip.classList.toggle("active", val === Number(state.prefs.alertThresholdHours));
      });
    }
    updateNotificationSettingsUI();
  }

  async function dispatchBrowserNotification(title, options) {
    const opts = {
      icon: "icon-192.png",
      badge: "icon-192.png",
      data: { url: "./index.html" },
      ...options,
    };
    if (swRegistration && typeof swRegistration.showNotification === "function") {
      await swRegistration.showNotification(title, opts);
      return;
    }
    if ("Notification" in window) {
      const n = new Notification(title, opts);
      n.onclick = () => {
        window.focus();
        n.close();
      };
    }
  }

  function checkAndSendInactivityNotification(status) {
    if (getAndroidBridge()) return;
    if (!status.isOverdue || status.inSleepWindow || !state.prefs.browserNotifyEnabled) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;

    try {
      const lastNotified = localStorage.getItem(STORAGE_KEYS.ALERT_NOTIFIED);
      if (lastNotified === status.cycleKey) return;
      localStorage.setItem(STORAGE_KEYS.ALERT_NOTIFIED, status.cycleKey);

      const baby = getBabyDisplayName();
      dispatchBrowserNotification(`꼬물꼬물 태동 기록 · ${baby} 태동 확인 안내`, {
        body: `${baby}의 최근 태동 기록이 ${status.thresholdHours}시간 동안 없었어요. 물 한 잔 마시고 10분 정도 옆으로 누워 집중 측정을 시작해 볼까요?`,
        tag: "fetal-movement-inactivity",
      }).catch((err) => {
        console.error("브라우저 알림 표시 오류:", err);
      });
    } catch (err) {
      console.error("브라우저 알림 표시 오류:", err);
    }
  }

  function updateElapsedAndAlertUI() {
    const status = getInactivityStatus();

    if (isWidgetMode) {
      renderWidgetCard(els.standaloneRefs, status);
      checkAndSendInactivityNotification(status);
      return;
    }

    els.todayDateLabel.textContent = formatKoreanDateHeader(new Date());
    renderHeaderUI(status);
    renderInactivityBanner(status);
    renderMorningBanner(status);
    renderFloatingWidget(status);

    if (status.hasTodayKick) {
      els.lastMovementRelative.textContent = status.inSleepWindow
        ? `${status.elapsedText} · 취침 방해금지`
        : status.elapsedText;
      els.lastMovementRelative.classList.toggle("is-overdue", status.isOverdue);
    } else {
      els.lastMovementRelative.textContent = status.inSleepWindow
        ? "취침 방해금지 중"
        : status.isOverdue
          ? `앱 실행 후 ${status.elapsedText}`
          : "아직 기록이 없어요";
      els.lastMovementRelative.classList.toggle("is-overdue", status.isOverdue);
    }

    if (pipWindowRef && !pipWindowRef.closed && pipRefs) {
      renderWidgetCard(pipRefs, status);
    }

    checkAndSendInactivityNotification(status);
    checkAndSendMorningNotification(status);
  }

  function renderStatsTab(status = getInactivityStatus()) {
    applyTheme(state.prefs.theme);
    renderBriefingReport();
    renderHourlyChart();
    renderWeeklyChart();
    renderProfileSettingsUI();
    renderWidgetAndAlertSettings(status);
    renderPwaInstallUI();
    els.totalKicksStored.textContent = `${state.kicks.length}건`;
    els.totalSessionsStored.textContent = `${state.sessions.length}건`;
  }

  function renderAll() {
    const status = getInactivityStatus();
    if (isWidgetMode) {
      document.body.classList.add("widget-mode");
      if (els.appShell) els.appShell.classList.add("hidden");
      if (els.standaloneWidgetView) els.standaloneWidgetView.classList.remove("hidden");
      renderWidgetCard(els.standaloneRefs, status);
      checkAndSendInactivityNotification(status);
      return;
    }

    document.body.classList.remove("widget-mode");
    if (els.appShell) els.appShell.classList.remove("hidden");
    if (els.standaloneWidgetView) els.standaloneWidgetView.classList.add("hidden");

    els.todayDateLabel.textContent = formatKoreanDateHeader(new Date());
    renderHeaderUI(status);
    renderInactivityBanner(status);
    renderMorningBanner(status);
    renderRecordTab(status);
    renderSessionUI();
    renderContractionUI();
    renderStatsTab(status);
    renderFloatingWidget(status);

    if (pipWindowRef && !pipWindowRef.closed && pipRefs) {
      renderWidgetCard(pipRefs, status);
    }

    checkAndSendInactivityNotification(status);
    checkAndSendMorningNotification(status);
  }

  // 모달 컨트롤 (확인, 온보딩, 2시간 경과)
  function openModal({ title, message, confirmLabel = "확인", confirmClass = "btn-primary-rose", altLabel = null, onConfirm, onAlt = null }) {
    els.modalTitle.textContent = title;
    els.modalMessage.textContent = message;
    modalConfirmHandler = onConfirm;
    modalAltHandler = onAlt;

    els.modalActions.innerHTML = "";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn-outline";
    cancelBtn.textContent = "취소";
    cancelBtn.addEventListener("click", closeModal);
    els.modalActions.appendChild(cancelBtn);

    if (altLabel && onAlt) {
      const altBtn = document.createElement("button");
      altBtn.type = "button";
      altBtn.className = "btn-primary-sage";
      altBtn.textContent = altLabel;
      altBtn.addEventListener("click", () => {
        const fn = modalAltHandler;
        closeModal();
        if (fn) fn();
      });
      els.modalActions.appendChild(altBtn);
    }

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = confirmClass;
    confirmBtn.textContent = confirmLabel;
    confirmBtn.addEventListener("click", () => {
      const fn = modalConfirmHandler;
      closeModal();
      if (fn) fn();
    });
    els.modalActions.appendChild(confirmBtn);

    els.confirmModal.classList.remove("hidden");
  }

  function closeModal() {
    els.confirmModal.classList.add("hidden");
    modalConfirmHandler = null;
    modalAltHandler = null;
  }

  function setOnboardingOptionalExpanded(expanded) {
    if (!els.onbOptionalFields || !els.onbOptionalToggleBtn) return;
    const isExpanded = Boolean(expanded);
    els.onbOptionalFields.classList.toggle("hidden", !isExpanded);
    els.onbOptionalToggleBtn.setAttribute("aria-expanded", String(isExpanded));
    els.onbOptionalToggleBtn.classList.toggle("is-expanded", isExpanded);
  }

  function openOnboardingModal() {
    if (!els.onboardingModal || isWidgetMode) return;
    const p = state.userProfile;
    els.onbEddInput.value = p.edd || "";
    els.onbBabyNicknameInput.value = p.babyNickname || "";
    els.onbHospitalPhoneInput.value = p.hospitalPhone || "";
    els.onbSleepStart.value = p.sleepWindow.start || "23:00";
    els.onbSleepEnd.value = p.sleepWindow.end || "07:30";
    if (els.onbOptionalToggleText) {
      const hasOptional = Boolean(p.babyNickname || p.hospitalPhone);
      els.onbOptionalToggleText.textContent = hasOptional
        ? "태명 · 병원 연락처 · 취침시간 설정 (입력됨)"
        : "태명 · 병원 연락처 · 취침시간 설정 (선택)";
    }
    setOnboardingOptionalExpanded(false);
    updateWeekPreview(p.edd, els.onbWeekPreview, null);
    els.onboardingModal.classList.remove("hidden");
  }

  function closeOnboardingModal(markDone = true) {
    if (markDone && !state.userProfile.onboardingDone) {
      state.userProfile.onboardingDone = true;
      saveUserProfile();
    }
    if (els.onboardingModal) els.onboardingModal.classList.add("hidden");
  }

  function saveOnboardingProfile() {
    state.userProfile.edd = els.onbEddInput.value || "";
    state.userProfile.babyNickname = (els.onbBabyNicknameInput.value || "").trim().slice(0, 20);
    state.userProfile.hospitalPhone = (els.onbHospitalPhoneInput.value || "").trim().slice(0, 25);
    state.userProfile.sleepWindow = {
      enabled: true,
      start: els.onbSleepStart.value || "23:00",
      end: els.onbSleepEnd.value || "07:30",
    };
    state.userProfile.onboardingDone = true;
    saveUserProfile();
    closeOnboardingModal(false);
    renderAll();
    showToast("맞춤 프로필 설정을 저장했어요.");
  }

  function openTwoHourAlertModal() {
    if (!els.twoHourAlertModal) return;
    const telHref = sanitizeTelHref(state.userProfile.hospitalPhone);
    if (els.twoHourModalCallLink) {
      if (telHref) {
        els.twoHourModalCallLink.href = telHref;
        els.twoHourModalCallLink.classList.remove("hidden");
      } else {
        els.twoHourModalCallLink.classList.add("hidden");
      }
    }
    els.twoHourAlertModal.classList.remove("hidden");
  }

  function closeTwoHourAlertModal() {
    if (els.twoHourAlertModal) els.twoHourAlertModal.classList.add("hidden");
  }

  function openStageGuideModal() {
    if (!els.stageGuideModal || isWidgetMode) return;
    const stage = getGestationalStageInfo();
    const stageTitles = {
      early: "태동 인지 초기",
      pattern: "패턴 형성기",
      standard: "표준 관리기",
      late: "만삭·대기기",
    };

    if (els.stageGuideSubtitle) {
      if (stage.key === "unset" || !stage.ga) {
        els.stageGuideSubtitle.textContent = "주수에 따른 태동 변화와 앱의 맞춤 동작 방식을 한눈에 비교해 보세요.";
      } else if (stage.ga.weeks < 16) {
        els.stageGuideSubtitle.textContent = `현재 임신 ${stage.ga.weeks}주 ${stage.ga.days}일이에요.\n본격적인 태동 인지 전 단계로 ‘태동 인지 초기’ 모드가 적용 중입니다.`;
      } else {
        els.stageGuideSubtitle.textContent = `현재 임신 ${stage.ga.weeks}주 ${stage.ga.days}일 · ${stageTitles[stage.key] || "맞춤"} 모드로 동작하고 있어요.`;
      }
    }

    if (els.stageGuideUnsetNotice) {
      els.stageGuideUnsetNotice.classList.toggle("hidden", stage.key !== "unset");
    }

    if (els.stageGuideEditWeekBtn) {
      els.stageGuideEditWeekBtn.textContent = stage.key === "unset" ? "주수 설정하기" : "주수 설정 변경";
    }

    if (els.stageGuideList) {
      const items = els.stageGuideList.querySelectorAll(".stage-guide-item");
      items.forEach((item) => {
        const isCurrent = item.dataset.stageKey === stage.key;
        item.classList.toggle("is-current", isCurrent);
        if (isCurrent) {
          item.setAttribute("aria-current", "true");
        } else {
          item.removeAttribute("aria-current");
        }
        const pill = item.querySelector(".stage-current-pill");
        if (pill) pill.classList.toggle("hidden", !isCurrent);
      });
    }

    const card = els.stageGuideModal.querySelector(".stage-guide-card");
    if (card) card.scrollTop = 0;
    els.stageGuideModal.classList.remove("hidden");
  }

  function closeStageGuideModal() {
    if (els.stageGuideModal) els.stageGuideModal.classList.add("hidden");
  }

  // 내보내기 / 가져오기 / 초기화
  function handleExportJson() {
    const payload = {
      app: "fetal-movement-tracker",
      version: 2,
      exportedAt: new Date().toISOString(),
      theme: normalizeTheme(state.prefs.theme),
      userProfile: state.userProfile,
      kicks: state.kicks,
      sessions: state.sessions,
      contractions: state.contractions,
    };
    const jsonStr = JSON.stringify(payload, null, 2);
    const filename = `fetal-movement-backup-${getLocalDateKey()}.json`;

    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.exportJson === "function") {
      try {
        const exported = bridge.exportJson(jsonStr, filename);
        if (exported) {
          showToast("JSON 백업 파일을 내보냈어요.");
          return;
        }
      } catch (err) {
        console.warn("AndroidBridge JSON 내보내기 오류:", err);
      }
    }

    const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("JSON 백업 파일을 내보냈어요.");
  }

  function applyImportedData(kicks, sessions, contractions, importedProfile, importedTheme, mode) {
    if (mode === "replace") {
      state.kicks = kicks;
      state.sessions = sessions;
      state.contractions = contractions;
      if (importedProfile) {
        state.userProfile = normalizeUserProfile({ ...importedProfile, onboardingDone: true });
        saveUserProfile();
      }
      if (importedTheme && THEMES[importedTheme]) {
        state.prefs.theme = importedTheme;
        savePrefs();
        applyTheme(importedTheme);
      }
    } else {
      const existingKickIds = new Set(state.kicks.map((k) => k.id));
      kicks.forEach((k) => {
        if (!existingKickIds.has(k.id)) {
          state.kicks.push(k);
          existingKickIds.add(k.id);
        }
      });
      const existingSessionIds = new Set(state.sessions.map((s) => s.id));
      sessions.forEach((s) => {
        if (!existingSessionIds.has(s.id)) {
          state.sessions.push(s);
          existingSessionIds.add(s.id);
        }
      });
      const existingContractionIds = new Set(state.contractions.map((c) => c.id));
      contractions.forEach((c) => {
        if (!existingContractionIds.has(c.id)) {
          state.contractions.push(c);
          existingContractionIds.add(c.id);
        }
      });
    }
    state.sessions.sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
    state.contractions.sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
    state.lastAddedKickId = null;
    els.undoBar.classList.add("hidden");
    saveMainData({ syncMode: mode === "replace" ? "replace" : "merge" });
    renderAll();
    showToast(`태동 ${kicks.length}건, 10회 측정 ${sessions.length}건을 불러왔어요.`);
  }

  function handleImportFileChange(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        if (!parsed || typeof parsed !== "object" || (!Array.isArray(parsed.kicks) && !Array.isArray(parsed.sessions))) {
          showToast("올바른 태동 백업 JSON 파일이 아니에요.");
          return;
        }

        const importedKicks = (Array.isArray(parsed.kicks) ? parsed.kicks : [])
          .map(normalizeImportedKick)
          .filter(Boolean);
        const importedSessions = (Array.isArray(parsed.sessions) ? parsed.sessions : [])
          .map(normalizeImportedSession)
          .filter(Boolean);
        const importedContractions = (Array.isArray(parsed.contractions) ? parsed.contractions : [])
          .map(normalizeImportedContraction)
          .filter(Boolean);
        const importedProfile = parsed.userProfile && typeof parsed.userProfile === "object" ? parsed.userProfile : null;
        const rawImportedTheme = typeof parsed.theme === "string"
          ? parsed.theme
          : (parsed.prefs && typeof parsed.prefs.theme === "string" ? parsed.prefs.theme : null);
        const importedTheme = rawImportedTheme && THEMES[rawImportedTheme] ? rawImportedTheme : null;

        if (importedKicks.length === 0 && importedSessions.length === 0 && importedContractions.length === 0) {
          showToast("가져올 수 있는 유효한 기록이 없어요.");
          return;
        }

        if (state.kicks.length === 0 && state.sessions.length === 0 && state.contractions.length === 0) {
          applyImportedData(importedKicks, importedSessions, importedContractions, importedProfile, importedTheme, "replace");
          return;
        }

        openModal({
          title: "JSON 데이터 가져오기",
          message: `파일에서 태동 ${importedKicks.length}건, 10회 측정 ${importedSessions.length}건을 찾았어요.\n기존 기록과 합치시겠어요, 아니면 덮어쓰시겠어요?`,
          altLabel: "기존과 합치기",
          confirmLabel: "덮어쓰기",
          confirmClass: "btn-primary-rose",
          onAlt: () => applyImportedData(importedKicks, importedSessions, importedContractions, importedProfile, importedTheme, "merge"),
          onConfirm: () => applyImportedData(importedKicks, importedSessions, importedContractions, importedProfile, importedTheme, "replace"),
        });
      } catch (err) {
        console.error("JSON 파싱 오류:", err);
        showToast("JSON 파일을 읽는 중 오류가 발생했어요.");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function handleResetAllData() {
    openModal({
      title: "전체 데이터 초기화",
      message: "저장된 모든 태동 기록과 10회 측정·배뭉침 히스토리가 영구 삭제됩니다.\n필요하다면 먼저 JSON 내보내기로 백업해 주세요.",
      confirmLabel: "모두 삭제하기",
      confirmClass: "btn-primary-rose",
      onConfirm: () => {
        state.kicks = [];
        state.sessions = [];
        state.contractions = [];
        state.lastAddedKickId = null;
        els.undoBar.classList.add("hidden");
        handleSessionReset();
        saveMainData({ syncMode: "replace" });
        renderAll();
        showToast("모든 데이터를 초기화했어요.");
      },
    });
  }

  // 독립 미니 위젯 창 (Document PiP & ?widget=1 팝업)
  function openPopupWidgetWindow() {
    const bridge = getAndroidBridge();
    if (bridge) {
      if (typeof bridge.requestPinHomeWidget === "function" && bridge.requestPinHomeWidget()) {
        showToast("홈 화면에 위젯 추가 창을 열었어요.");
      } else {
        showToast("폰 홈 화면을 길게 눌러 [위젯] → [꼬물꼬물 태동 기록]을 추가해 주세요.");
      }
      return null;
    }

    const url = new URL(window.location.href);
    url.searchParams.set("widget", "1");
    const popup = window.open(
      url.toString(),
      "fetalMovementQuickWidget",
      "width=330,height=130,popup=yes,resizable=yes,scrollbars=no"
    );
    if (!popup) {
      showToast("팝업이 차단되었어요. 브라우저에서 팝업 허용 후 다시 시도해 주세요.");
      return null;
    }
    popup.focus();
    return popup;
  }

  async function openDocumentPipWidget() {
    if (pipWindowRef && !pipWindowRef.closed) {
      pipWindowRef.focus();
      return;
    }

    const pipWin = await window.documentPictureInPicture.requestWindow({
      width: 330,
      height: 130,
    });

    pipWin.document.title = "꼬물꼬물 태동 기록 위젯";
    [...document.styleSheets].forEach((sheet) => {
      try {
        const cssRules = [...sheet.cssRules].map((r) => r.cssText).join("\n");
        const styleEl = pipWin.document.createElement("style");
        styleEl.textContent = cssRules;
        pipWin.document.head.appendChild(styleEl);
      } catch (err) {
        if (sheet.href) {
          const linkEl = pipWin.document.createElement("link");
          linkEl.rel = "stylesheet";
          linkEl.href = sheet.href;
          pipWin.document.head.appendChild(linkEl);
        }
      }
    });

    pipWin.document.documentElement.setAttribute("data-theme", normalizeTheme(state.prefs.theme));
    pipWin.document.body.className = "widget-mode";
    pipWin.document.body.innerHTML = `
      <main class="standalone-widget-shell pip-shell">
        <section class="widget-card" id="pipWidgetCard">
          <div class="widget-left-col">
            <a href="#app" class="widget-left-area" id="pipFocusAppBtn" title="전체 앱 보기">
              <header class="widget-card-header">
                <div class="widget-brand">
                  <svg viewBox="0 0 36 36" width="16" height="16" fill="none" aria-hidden="true">
                    <circle cx="18" cy="18" r="17" fill="var(--bg-soft-rose, #FDE6E1)" />
                    <path d="M18 26.2c-.5 0-1-.2-1.4-.5-3.4-2.8-6.6-5.7-6.6-9.3 0-2.5 1.9-4.4 4.3-4.4 1.5 0 2.9.8 3.7 2 0.8-1.2 2.2-2 3.7-2 2.4 0 4.3 1.9 4.3 4.4 0 3.6-3.2 6.5-6.6 9.3-.4.3-.9.5-1.4.5Z" fill="var(--rose, #E88D82)" />
                  </svg>
                  <strong class="widget-brand-title" id="pipTitle">꼬물꼬물 태동</strong>
                  <span class="widget-open-hint" aria-hidden="true">↗</span>
                </div>
                <span class="widget-alert-badge hidden" id="pipAlertBox" role="alert">미기록 주의</span>
              </header>
              <div class="widget-stat-val-row">
                <strong class="widget-stat-number" id="pipTodayCount">0</strong>
                <span class="widget-stat-unit">회</span>
              </div>
              <div class="widget-sub-row" id="pipSubRow">
                <span class="widget-stat-elapsed" id="pipElapsed">아직 기록 없음</span>
              </div>
            </a>
            <div class="widget-undo-bar hidden" id="pipUndoBar" role="status">
              <span class="widget-undo-text" id="pipUndoText">방금 기록되었어요</span>
              <a href="#undo" role="button" class="widget-undo-btn" id="pipUndoBtn">취소</a>
            </div>
          </div>
          <button type="button" class="widget-kick-btn" id="pipKickBtn" aria-label="태동 +1 기록하기">
            <svg class="widget-kick-heart-icon" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
            </svg>
            <span class="widget-kick-plus">+1</span>
            <span class="widget-kick-label">태동</span>
          </button>
        </section>
      </main>
    `;

    pipWindowRef = pipWin;
    pipRefs = {
      card: pipWin.document.getElementById("pipWidgetCard"),
      title: pipWin.document.getElementById("pipTitle"),
      alertBox: pipWin.document.getElementById("pipAlertBox"),
      todayCount: pipWin.document.getElementById("pipTodayCount"),
      subRow: pipWin.document.getElementById("pipSubRow"),
      elapsed: pipWin.document.getElementById("pipElapsed"),
      kickBtn: pipWin.document.getElementById("pipKickBtn"),
      undoBar: pipWin.document.getElementById("pipUndoBar"),
      undoText: pipWin.document.getElementById("pipUndoText"),
      undoBtn: pipWin.document.getElementById("pipUndoBtn"),
    };

    pipRefs.kickBtn.addEventListener("click", () => handleWidgetQuickKick({ showFeedback: false }));
    pipRefs.undoBtn.addEventListener("click", (e) => {
      e.preventDefault();
      handleWidgetUndoKick();
    });
    pipWin.document.getElementById("pipFocusAppBtn").addEventListener("click", (e) => {
      e.preventDefault();
      window.focus();
    });

    pipWin.addEventListener("pagehide", () => {
      pipWindowRef = null;
      pipRefs = null;
    });

    renderWidgetCard(pipRefs, getInactivityStatus());
  }

  async function openQuickWidgetWindow() {
    const bridge = getAndroidBridge();
    if (bridge) {
      openPopupWidgetWindow();
      return;
    }
    if (supportsDocumentPip()) {
      try {
        await openDocumentPipWidget();
        return;
      } catch (err) {
        console.warn("Document PiP 실행 실패, 팝업 위젯으로 전환합니다:", err);
      }
    }
    openPopupWidgetWindow();
  }

  async function handleBrowserNotifyToggle() {
    const bridge = getAndroidBridge();
    if (bridge) {
      if (!els.prefBrowserNotifyEnabled.checked) {
        state.prefs.browserNotifyEnabled = false;
        savePrefs();
        updateNotificationSettingsUI();
        showToast("백그라운드 미기록 알림을 껐어요.");
        return;
      }
      state.prefs.browserNotifyEnabled = true;
      savePrefs();
      const permitted = typeof bridge.areNotificationsEnabled === "function"
        ? Boolean(bridge.areNotificationsEnabled())
        : false;
      if (!permitted && typeof bridge.requestNotificationPermission === "function") {
        bridge.requestNotificationPermission();
        updateNotificationSettingsUI();
        showToast("알림 권한을 허용해 주세요.");
      } else {
        updateNotificationSettingsUI();
        showToast("백그라운드 미기록 알림이 켜졌어요.");
      }
      return;
    }

    if (!("Notification" in window)) {
      els.prefBrowserNotifyEnabled.checked = false;
      showToast("이 브라우저는 푸시 알림을 지원하지 않아요.");
      return;
    }

    if (!els.prefBrowserNotifyEnabled.checked) {
      state.prefs.browserNotifyEnabled = false;
      savePrefs();
      updateNotificationSettingsUI();
      showToast("브라우저 미기록 알림을 껐어요.");
      return;
    }

    let perm = Notification.permission;
    if (perm === "default") {
      perm = await Notification.requestPermission();
    }

    if (perm === "granted") {
      state.prefs.browserNotifyEnabled = true;
      savePrefs();
      updateNotificationSettingsUI();
      showToast("브라우저 미기록 알림이 켜졌어요.");
    } else {
      state.prefs.browserNotifyEnabled = false;
      els.prefBrowserNotifyEnabled.checked = false;
      savePrefs();
      updateNotificationSettingsUI();
      showToast("알림 권한이 허용되지 않아 켤 수 없어요.");
    }
  }

  async function handleTestNotification() {
    const bridge = getAndroidBridge();
    if (bridge) {
      const permitted = typeof bridge.areNotificationsEnabled === "function"
        ? Boolean(bridge.areNotificationsEnabled())
        : false;
      if (!permitted) {
        if (typeof bridge.requestNotificationPermission === "function") {
          bridge.requestNotificationPermission();
        }
        showToast("안드로이드 설정에서 알림 권한을 먼저 허용해 주세요.");
        return;
      }
      if (typeof bridge.sendTestNotification === "function" && bridge.sendTestNotification()) {
        showToast("테스트 알림을 보냈어요.");
      } else {
        showToast("테스트 알림을 보내지 못했어요.");
      }
      return;
    }

    if (!("Notification" in window)) {
      showToast("이 브라우저는 푸시 알림을 지원하지 않아요.");
      return;
    }

    let perm = Notification.permission;
    if (perm === "default") {
      perm = await Notification.requestPermission();
      updateNotificationSettingsUI();
    }

    if (perm !== "granted") {
      showToast("브라우저 설정에서 알림 권한을 먼저 허용해 주세요.");
      return;
    }

    try {
      await dispatchBrowserNotification("꼬물꼬물 태동 기록 · 알림 테스트", {
        body: "꼬물꼬물 태동 기록 미기록 알림이 정상적으로 작동하고 있어요.",
        tag: "fetal-movement-test",
      });
      showToast("테스트 알림을 보냈어요.");
    } catch (err) {
      console.error("테스트 알림 오류:", err);
      showToast("알림을 띄우는 중 오류가 발생했어요.");
    }
  }

  async function handleMorningReminderToggle() {
    const enabled = Boolean(els.prefMorningReminderEnabled && els.prefMorningReminderEnabled.checked);
    state.prefs.morningReminderEnabled = enabled;
    savePrefs();

    const wake = getWakeTimeParts();
    const wakeText = formatClockKoreanFromParts(wake.hour, wake.minute);
    const bridge = getAndroidBridge();

    if (!enabled) {
      renderMorningReminderSettingsUI();
      renderMorningBanner(getInactivityStatus());
      showToast("아침 기상 태동 리마인드 알림을 껐어요.");
      return;
    }

    if (bridge) {
      const permitted = typeof bridge.areNotificationsEnabled === "function"
        ? Boolean(bridge.areNotificationsEnabled())
        : false;
      if (!permitted && typeof bridge.requestNotificationPermission === "function") {
        bridge.requestNotificationPermission();
        renderMorningReminderSettingsUI();
        renderMorningBanner(getInactivityStatus());
        showToast("알림 권한을 허용해 주시면 아침 기상 리마인드를 보내드릴게요.");
      } else {
        renderMorningReminderSettingsUI();
        renderMorningBanner(getInactivityStatus());
        showToast(`매일 ${wakeText} 아침 기상 리마인드를 켰어요.`);
      }
      return;
    }

    if ("Notification" in window && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch (_) {}
      updateNotificationSettingsUI();
    }

    renderMorningReminderSettingsUI();
    renderMorningBanner(getInactivityStatus());
    showToast(`기상 시각(${wakeText}) 아침 태동 리마인드를 켰어요.`);
  }

  async function handleTestMorningNotification() {
    const babyName = getMorningBabyName();
    const title = "좋은 아침이에요! ☀️";
    const body = getMorningReminderBody();
    const bridge = getAndroidBridge();

    if (bridge) {
      const permitted = typeof bridge.areNotificationsEnabled === "function"
        ? Boolean(bridge.areNotificationsEnabled())
        : false;
      if (!permitted) {
        if (typeof bridge.requestNotificationPermission === "function") {
          bridge.requestNotificationPermission();
        }
        showToast("안드로이드 설정에서 알림 권한을 먼저 허용해 주세요.");
        return;
      }
      if (typeof bridge.sendMorningTestNotification === "function" && bridge.sendMorningTestNotification(babyName)) {
        showToast("아침 리마인드 테스트 알림을 보냈어요.");
      } else {
        showToast("테스트 알림을 보내지 못했어요.");
      }
      return;
    }

    if ("Notification" in window) {
      let perm = Notification.permission;
      if (perm === "default") {
        try {
          perm = await Notification.requestPermission();
        } catch (_) {
          perm = Notification.permission;
        }
        updateNotificationSettingsUI();
        renderMorningReminderSettingsUI();
      }
      if (perm === "granted") {
        try {
          await dispatchBrowserNotification(title, {
            body,
            tag: "fetal-movement-morning-test",
          });
          showToast("아침 리마인드 테스트 알림을 보냈어요.");
          return;
        } catch (err) {
          console.warn("아침 리마인드 웹 테스트 알림 오류:", err);
        }
      }
    }

    showToast(`${title} ${body}`, { duration: 4500 });
  }

  // 탭 전환
  function switchTab(tabId) {
    state.activeTab = tabId;
    els.tabPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.id === tabId);
    });
    els.navItems.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabId);
    });
    renderHeaderPill();
    renderMorningBanner(getInactivityStatus());
    renderFloatingWidget(getInactivityStatus());
    if (tabId === "tab-stats") {
      renderStatsTab();
    }
  }

  // 이벤트 바인딩
  function bindEvents() {
    els.navItems.forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    if (els.headerStageBtn) {
      els.headerStageBtn.addEventListener("click", openOnboardingModal);
    }

    if (els.stageGuideBtn) {
      els.stageGuideBtn.addEventListener("click", openStageGuideModal);
    }

    els.activeSessionPill.addEventListener("click", () => switchTab("tab-session"));

    els.feelingChips.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      state.selectedFeeling = chip.dataset.feeling;
      state.selectedType = chip.dataset.type || "kick";
      els.feelingChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === chip));
      updateQuickDetailsSummary();
    });

    els.intensityChips.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      state.selectedIntensity = chip.dataset.intensity;
      els.intensityChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === chip));
      updateQuickDetailsSummary();
    });

    if (els.symptomTagChips) {
      els.symptomTagChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".tag-chip");
        if (!chip) return;
        const tag = chip.dataset.tag;
        if (!tag) return;
        const idx = state.selectedTags.indexOf(tag);
        if (idx === -1) {
          state.selectedTags.push(tag);
          chip.classList.add("active");
        } else {
          state.selectedTags.splice(idx, 1);
          chip.classList.remove("active");
        }
        updateQuickDetailsSummary();
      });
    }

    if (els.quickDetailsToggleBtn) {
      els.quickDetailsToggleBtn.addEventListener("click", () => {
        const isExpanded = els.quickDetailsToggleBtn.getAttribute("aria-expanded") === "true";
        setQuickDetailsExpanded(!isExpanded);
      });
    }

    if (els.quickMemoInput) {
      els.quickMemoInput.addEventListener("input", updateQuickDetailsSummary);
    }

    if (els.toastActionBtn) {
      els.toastActionBtn.addEventListener("click", () => {
        const fn = toastActionHandler;
        clearTimeout(toastTimeoutId);
        hideToast();
        if (fn) fn();
      });
    }

    els.recordKickBtn.addEventListener("click", handleQuickKickRecord);
    if (els.recordHiccupBtn) {
      els.recordHiccupBtn.addEventListener("click", handleHiccupRecord);
    }
    if (els.recordContractionShortcutBtn) {
      els.recordContractionShortcutBtn.addEventListener("click", () => {
        switchSessionSubmode("contraction");
        switchTab("tab-session");
      });
    }
    if (els.closeHiccupTipBtn) {
      els.closeHiccupTipBtn.addEventListener("click", () => {
        state.prefs.hiccupTipSeen = true;
        savePrefs();
        if (els.hiccupFirstTip) els.hiccupFirstTip.classList.add("hidden");
      });
    }

    els.quickMemoInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleQuickKickRecord();
      }
    });
    els.undoLastBtn.addEventListener("click", handleUndoLastKick);

    // 탭 2 서브모드 전환 & 10회 측정 & 배뭉침 타이머
    if (els.submodeKickBtn) {
      els.submodeKickBtn.addEventListener("click", () => switchSessionSubmode("kick"));
    }
    if (els.submodeContractionBtn) {
      els.submodeContractionBtn.addEventListener("click", () => switchSessionSubmode("contraction"));
    }

    els.sessionStartPauseBtn.addEventListener("click", handleSessionStartOrPause);
    els.sessionTapKickBtn.addEventListener("click", handleSessionTapKick);
    els.sessionUndoKickBtn.addEventListener("click", handleSessionUndoKick);
    els.sessionResetBtn.addEventListener("click", handleSessionReset);

    if (els.sessionSetPhoneBtn) {
      els.sessionSetPhoneBtn.addEventListener("click", openOnboardingModal);
    }
    if (els.sessionViewSummaryBtn) {
      els.sessionViewSummaryBtn.addEventListener("click", () => {
        switchTab("tab-stats");
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    els.syncSessionToDaily.addEventListener("change", () => {
      state.prefs.syncSessionToDaily = els.syncSessionToDaily.checked;
      savePrefs();
    });

    if (els.contractionToggleBtn) {
      els.contractionToggleBtn.addEventListener("click", handleToggleContraction);
    }
    if (els.clearContractionsBtn) {
      els.clearContractionsBtn.addEventListener("click", handleClearContractions);
    }
    if (els.contractionSetPhoneBtn) {
      els.contractionSetPhoneBtn.addEventListener("click", openOnboardingModal);
    }

    // 진료실 브리핑 리포트
    if (els.briefingPeriod7Btn) {
      els.briefingPeriod7Btn.addEventListener("click", () => {
        state.briefingDays = 7;
        renderBriefingReport();
      });
    }
    if (els.briefingPeriod14Btn) {
      els.briefingPeriod14Btn.addEventListener("click", () => {
        state.briefingDays = 14;
        renderBriefingReport();
      });
    }
    if (els.copyBriefingBtn) {
      els.copyBriefingBtn.addEventListener("click", copyClinicBriefingText);
    }

    // 프로필 설정
    if (els.prefEddInput) {
      els.prefEddInput.addEventListener("input", () => {
        updateWeekPreview(els.prefEddInput.value, els.calculatedWeekPreview, els.profileWeekBadge);
      });
    }
    if (els.prefSleepEnabled) {
      els.prefSleepEnabled.addEventListener("change", () => {
        if (els.sleepTimeInputsWrap) {
          els.sleepTimeInputsWrap.classList.toggle("hidden", !els.prefSleepEnabled.checked);
        }
      });
    }
    if (els.prefSleepEnd) {
      els.prefSleepEnd.addEventListener("input", () => {
        renderMorningReminderSettingsUI(els.prefSleepEnd.value);
      });
      els.prefSleepEnd.addEventListener("change", () => {
        const wake = getWakeTimeParts(els.prefSleepEnd.value || "07:30");
        state.userProfile.sleepWindow = {
          ...state.userProfile.sleepWindow,
          end: wake.hhmm,
        };
        saveUserProfile();
        renderMorningReminderSettingsUI(wake.hhmm);
        renderMorningBanner(getInactivityStatus());
        if (state.prefs.morningReminderEnabled) {
          showToast(`기상 시각(${formatClockKoreanFromParts(wake.hour, wake.minute)})으로 아침 리마인드를 연동했어요.`);
        }
      });
    }
    if (els.prefMorningReminderEnabled) {
      els.prefMorningReminderEnabled.addEventListener("change", handleMorningReminderToggle);
    }
    if (els.testMorningNotificationBtn) {
      els.testMorningNotificationBtn.addEventListener("click", handleTestMorningNotification);
    }
    if (els.saveProfileBtn) {
      els.saveProfileBtn.addEventListener("click", () => {
        state.userProfile.edd = els.prefEddInput.value || "";
        state.userProfile.babyNickname = (els.prefBabyNicknameInput.value || "").trim().slice(0, 20);
        state.userProfile.hospitalPhone = (els.prefHospitalPhoneInput.value || "").trim().slice(0, 25);
        state.userProfile.sleepWindow = {
          enabled: Boolean(els.prefSleepEnabled.checked),
          start: els.prefSleepStart.value || "23:00",
          end: els.prefSleepEnd.value || "07:30",
        };
        state.userProfile.onboardingDone = true;
        saveUserProfile();
        renderAll();
        showToast("주수 · 프로필 설정을 저장했어요.");
      });
    }

    // 온보딩 모달
    if (els.onbOptionalToggleBtn) {
      els.onbOptionalToggleBtn.addEventListener("click", () => {
        const isExpanded = els.onbOptionalToggleBtn.getAttribute("aria-expanded") === "true";
        setOnboardingOptionalExpanded(!isExpanded);
      });
    }
    if (els.onbEddInput) {
      els.onbEddInput.addEventListener("input", () => {
        updateWeekPreview(els.onbEddInput.value, els.onbWeekPreview, null);
      });
    }
    if (els.onbSkipBtn) {
      els.onbSkipBtn.addEventListener("click", () => closeOnboardingModal(true));
    }
    if (els.onbSaveBtn) {
      els.onbSaveBtn.addEventListener("click", saveOnboardingProfile);
    }
    if (els.onboardingModal) {
      els.onboardingModal.addEventListener("click", (e) => {
        if (e.target === els.onboardingModal) closeOnboardingModal(true);
      });
    }

    // 2시간 경과 모달
    if (els.twoHourModalSummaryBtn) {
      els.twoHourModalSummaryBtn.addEventListener("click", () => {
        closeTwoHourAlertModal();
        switchTab("tab-stats");
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    if (els.twoHourModalCloseBtn) {
      els.twoHourModalCloseBtn.addEventListener("click", closeTwoHourAlertModal);
    }

    // 주수별 태동 가이드 모달
    if (els.stageGuideCloseTopBtn) {
      els.stageGuideCloseTopBtn.addEventListener("click", closeStageGuideModal);
    }
    if (els.stageGuideCloseBtn) {
      els.stageGuideCloseBtn.addEventListener("click", closeStageGuideModal);
    }
    if (els.stageGuideSetEddBtn) {
      els.stageGuideSetEddBtn.addEventListener("click", () => {
        closeStageGuideModal();
        openOnboardingModal();
      });
    }
    if (els.stageGuideEditWeekBtn) {
      els.stageGuideEditWeekBtn.addEventListener("click", () => {
        closeStageGuideModal();
        openOnboardingModal();
      });
    }
    if (els.stageGuideModal) {
      els.stageGuideModal.addEventListener("click", (e) => {
        if (e.target === els.stageGuideModal) closeStageGuideModal();
      });
    }

    // 태동 기록 수정 모달
    if (els.editKickFeelingChips) {
      els.editKickFeelingChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        editKickSelectedFeeling = chip.dataset.feeling;
        editKickSelectedType = chip.dataset.type || "kick";
        els.editKickFeelingChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === chip));
      });
    }
    if (els.editKickIntensityChips) {
      els.editKickIntensityChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        editKickSelectedIntensity = chip.dataset.intensity;
        els.editKickIntensityChips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === chip));
      });
    }
    if (els.editKickTagChips) {
      els.editKickTagChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".tag-chip");
        if (!chip) return;
        const tag = chip.dataset.tag;
        if (!tag) return;
        const idx = editKickSelectedTags.indexOf(tag);
        if (idx === -1) {
          editKickSelectedTags.push(tag);
          chip.classList.add("active");
        } else {
          editKickSelectedTags.splice(idx, 1);
          chip.classList.remove("active");
        }
      });
    }
    if (els.editKickCancelBtn) {
      els.editKickCancelBtn.addEventListener("click", closeEditKickModal);
    }
    if (els.editKickSaveBtn) {
      els.editKickSaveBtn.addEventListener("click", saveEditKickModal);
    }
    if (els.editKickModal) {
      els.editKickModal.addEventListener("click", (e) => {
        if (e.target === els.editKickModal) closeEditKickModal();
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (els.editKickModal && !els.editKickModal.classList.contains("hidden")) {
        closeEditKickModal();
        return;
      }
      if (els.twoHourAlertModal && !els.twoHourAlertModal.classList.contains("hidden")) {
        closeTwoHourAlertModal();
        return;
      }
      if (els.stageGuideModal && !els.stageGuideModal.classList.contains("hidden")) {
        closeStageGuideModal();
        return;
      }
      if (els.onboardingModal && !els.onboardingModal.classList.contains("hidden")) {
        closeOnboardingModal(true);
        return;
      }
      if (els.confirmModal && !els.confirmModal.classList.contains("hidden")) {
        closeModal();
      }
    });

    // 데이터 관리
    els.exportJsonBtn.addEventListener("click", handleExportJson);
    els.importJsonInput.addEventListener("change", handleImportFileChange);
    els.resetAllDataBtn.addEventListener("click", handleResetAllData);

    els.confirmModal.addEventListener("click", (e) => {
      if (e.target === els.confirmModal) closeModal();
    });

    // 헤더 위젯 & 미기록 주의 배너
    if (els.headerWidgetPopoutBtn) {
      els.headerWidgetPopoutBtn.addEventListener("click", openQuickWidgetWindow);
    }
    if (els.alertRecordNowBtn) {
      els.alertRecordNowBtn.addEventListener("click", () => {
        handleWidgetQuickKick({ showFeedback: false });
        showToast("태동을 바로 기록했어요.");
      });
    }
    if (els.morningRecordNowBtn) {
      els.morningRecordNowBtn.addEventListener("click", () => {
        handleWidgetQuickKick({ showFeedback: false });
        showToast("좋은 아침이에요! 오늘 첫 태동을 기록했어요.");
      });
    }
    if (els.morningDismissBtn) {
      els.morningDismissBtn.addEventListener("click", () => {
        try {
          localStorage.setItem(STORAGE_KEYS.MORNING_DISMISSED, getLocalDateKey());
        } catch (_) {}
        if (els.morningCheckBanner) els.morningCheckBanner.classList.add("hidden");
      });
    }
    if (els.alertStartSessionBtn) {
      els.alertStartSessionBtn.addEventListener("click", () => {
        if (state.activeSession.status === "idle" || state.activeSession.status === "completed") {
          startNewSession({ autoSwitch: true });
        } else {
          switchSessionSubmode("kick");
          switchTab("tab-session");
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    // 인앱 플로팅 미니 위젯
    if (els.fwQuickKickBtn) {
      els.fwQuickKickBtn.addEventListener("click", () => handleWidgetQuickKick());
    }
    if (els.fwPillKickBtn) {
      els.fwPillKickBtn.addEventListener("click", () => handleWidgetQuickKick());
    }
    if (els.fwPopoutBtn) {
      els.fwPopoutBtn.addEventListener("click", openQuickWidgetWindow);
    }
    if (els.fwCollapseBtn) {
      els.fwCollapseBtn.addEventListener("click", () => {
        state.prefs.floatingWidgetCollapsed = true;
        savePrefs();
        renderFloatingWidget(getInactivityStatus());
      });
    }
    if (els.fwExpandBtn) {
      els.fwExpandBtn.addEventListener("click", () => {
        state.prefs.floatingWidgetCollapsed = false;
        savePrefs();
        renderFloatingWidget(getInactivityStatus());
      });
    }
    if (els.fwHideBtn) {
      els.fwHideBtn.addEventListener("click", () => {
        state.prefs.floatingWidgetEnabled = false;
        savePrefs();
        renderAll();
        showToast("플로팅 위젯을 숨겼어요. 리포트·설정 탭에서 다시 켤 수 있어요.");
      });
    }

    // 연타 쿨다운 & 위젯 & 알림 설정
    if (els.burstDebounceChips) {
      els.burstDebounceChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        const val = Number(chip.dataset.debounce);
        if (![0, 1.5, 2].includes(val)) return;
        state.prefs.burstDebounceSec = val;
        savePrefs();
        renderAll();
        showToast(val === 0 ? "연속 움직임 묶기를 껐어요." : `${val}초 내 연속 움직임을 1회로 묶어요.`);
      });
    }
    if (els.prefFloatingWidgetEnabled) {
      els.prefFloatingWidgetEnabled.addEventListener("change", () => {
        state.prefs.floatingWidgetEnabled = els.prefFloatingWidgetEnabled.checked;
        savePrefs();
        renderAll();
      });
    }
    if (els.openQuickWidgetBtn) {
      els.openQuickWidgetBtn.addEventListener("click", openQuickWidgetWindow);
    }
    if (els.alertThresholdChips) {
      els.alertThresholdChips.addEventListener("click", (e) => {
        const chip = e.target.closest(".chip");
        if (!chip) return;
        const val = Number(chip.dataset.threshold);
        if (![0, 1, 2, 3, 4].includes(val)) return;
        state.prefs.alertThresholdHours = val;
        savePrefs();
        renderAll();
        showToast(val === 0 ? "미기록 리마인드를 껐어요." : `미기록 리마인드 기준을 ${val}시간으로 설정했어요.`);
      });
    }
    if (els.prefBrowserNotifyEnabled) {
      els.prefBrowserNotifyEnabled.addEventListener("change", handleBrowserNotifyToggle);
    }
    if (els.testNotificationBtn) {
      els.testNotificationBtn.addEventListener("click", handleTestNotification);
    }

    // 독립 미니 위젯 (?widget=1)
    if (els.standaloneRefs.kickBtn) {
      els.standaloneRefs.kickBtn.addEventListener("click", () => handleWidgetQuickKick({ fromStandalone: true, showFeedback: false }));
    }
    if (els.standaloneRefs.undoBtn) {
      els.standaloneRefs.undoBtn.addEventListener("click", (e) => {
        e.preventDefault();
        handleWidgetUndoKick();
      });
    }

    // PWA 설치 버튼
    [els.headerInstallBtn, els.startInstallBtn, els.settingsInstallBtn].forEach((btn) => {
      if (btn) btn.addEventListener("click", handleInstallAppClick);
    });

    // 색상 테마 선택
    if (els.themeSelectorGrid) {
      els.themeSelectorGrid.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-theme-choice]");
        if (!btn) return;
        const themeId = normalizeTheme(btn.dataset.themeChoice);
        applyTheme(themeId, { reRenderCharts: true });
        savePrefs();
        showToast(`${THEMES[themeId].label} 테마를 적용했어요.`);
      });
    }

    // PWA 설치 이벤트
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      renderPwaInstallUI();
    });
    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      isStandaloneApp = true;
      renderPwaInstallUI();
      showToast("앱이 성공적으로 설치되었어요!");
    });

    // 창 간 실시간 동기화
    window.addEventListener("storage", (e) => {
      if (Object.values(STORAGE_KEYS).includes(e.key)) {
        loadState();
        applyTheme(state.prefs.theme);
        syncTimerLoop();
        syncContractionTimerLoop();
        renderAll();
      }
    });
    window.addEventListener("focus", () => {
      loadState();
      pullFromAndroidBridge({ isInit: false, showToastOnNew: true });
      syncTimerLoop();
      syncContractionTimerLoop();
      renderAll();
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        loadState();
        pullFromAndroidBridge({ isInit: false, showToastOnNew: true });
        syncTimerLoop();
        syncContractionTimerLoop();
        renderAll();
      } else {
        syncSessionWakeLock();
      }
    });
    window.addEventListener("pagehide", () => {
      if (screenWakeLockSentinel) {
        screenWakeLockSentinel.release().catch(() => {});
        screenWakeLockSentinel = null;
      }
      const bridge = getAndroidBridge();
      if (bridge && typeof bridge.setKeepScreenOn === "function") {
        try {
          bridge.setKeepScreenOn(false);
        } catch (_) {}
      }
    });
  }

  // PWA 설치 & 서비스 워커
  function detectStandaloneMode() {
    return (
      (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true
    );
  }

  function detectIosDevice() {
    const ua = navigator.userAgent || "";
    return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  async function registerServiceWorker() {
    const proto = window.location.protocol;
    if (proto !== "http:" && proto !== "https:") {
      return null;
    }
    if (!("serviceWorker" in navigator)) {
      return null;
    }
    try {
      swRegistration = await navigator.serviceWorker.register("./sw.js", { scope: "./" });
      return swRegistration;
    } catch (err) {
      console.warn("서비스 워커 등록 건너뜀:", err);
      return null;
    }
  }

  async function handleInstallAppClick() {
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          deferredInstallPrompt = null;
        }
        renderPwaInstallUI();
      } catch (err) {
        console.warn("앱 설치 프롬프트 오류:", err);
      }
      return;
    }

    if (isIosDevice && !isStandaloneApp) {
      openModal({
        title: "iPhone / iPad 홈 화면에 추가",
        message: "iOS Safari에서는 브라우저 하단(또는 상단)의 공유 버튼(□↑)을 누른 뒤\n'홈 화면에 추가'를 선택하면 앱처럼 설치해 사용할 수 있어요.",
        confirmLabel: "확인",
        confirmClass: "btn-primary-rose",
        onConfirm: () => {},
      });
    }
  }

  function renderPwaInstallUI() {
    if (isWidgetMode) return;

    isStandaloneApp = detectStandaloneMode();
    isIosDevice = detectIosDevice();

    const canNativeInstall = Boolean(deferredInstallPrompt) && !isStandaloneApp;
    const showIosGuide = isIosDevice && !isStandaloneApp && !canNativeInstall;

    if (els.headerInstallBtn) {
      els.headerInstallBtn.classList.toggle("hidden", !(canNativeInstall || showIosGuide));
    }
    if (els.startInstallBox) {
      els.startInstallBox.classList.toggle("hidden", !(canNativeInstall || showIosGuide));
    }
    if (els.startInstallBtn) {
      els.startInstallBtn.classList.toggle("hidden", !canNativeInstall);
    }
    if (els.startIosGuide) {
      els.startIosGuide.classList.toggle("hidden", !showIosGuide);
    }
    if (els.startInstallDesc) {
      els.startInstallDesc.classList.toggle("hidden", showIosGuide);
    }
    if (els.settingsInstallBtn) {
      els.settingsInstallBtn.classList.toggle("hidden", !(canNativeInstall || showIosGuide));
      els.settingsInstallBtn.textContent = showIosGuide ? "iOS 설치 방법 보기" : "앱으로 설치하기";
    }

    if (els.pwaInstallStatusBadge && els.pwaInstallStatusDesc) {
      if (getAndroidBridge()) {
        els.pwaInstallStatusBadge.textContent = "안드로이드 앱";
        els.pwaInstallStatusDesc.textContent = "안드로이드 전용 앱으로 실행 중이에요.\n폰 홈 화면에 위젯을 추가하면 앱을 열지 않고도 태동을 바로 기록할 수 있어요.";
      } else if (isStandaloneApp) {
        els.pwaInstallStatusBadge.textContent = "앱 실행 중";
        els.pwaInstallStatusDesc.textContent = "이미 앱으로 설치되어 독립 창에서 실행 중이에요.\n오프라인에서도 기록할 수 있습니다.";
      } else if (canNativeInstall) {
        els.pwaInstallStatusBadge.textContent = "설치 가능";
        els.pwaInstallStatusDesc.textContent = "아래 [앱으로 설치하기] 버튼을 누르면 홈 화면에 앱으로 설치돼요.";
      } else if (showIosGuide) {
        els.pwaInstallStatusBadge.textContent = "iOS 안내";
        els.pwaInstallStatusDesc.textContent = "Safari 공유(□↑) → '홈 화면에 추가'를 선택하면 앱 아이콘이 생성돼요.";
      } else if (window.location.protocol === "file:") {
        els.pwaInstallStatusBadge.textContent = "로컬 파일";
        els.pwaInstallStatusDesc.textContent = "로컬 파일 모드에서는 앱 설치(PWA) 등 일부 브라우저 기능이 제한될 수 있어요.";
      } else {
        els.pwaInstallStatusBadge.textContent = "웹 사용 중";
        els.pwaInstallStatusDesc.textContent = "브라우저 메뉴에서 '앱 설치' 또는 '홈 화면에 추가'를 선택해 설치할 수 있어요.";
      }
    }

    updateStartConnectCardVisibility();
  }

  function updateStartConnectCardVisibility() {
    if (!els.startConnectCard) return;
    const installVisible = els.startInstallBox && !els.startInstallBox.classList.contains("hidden");
    els.startConnectCard.classList.toggle("hidden", !installVisible);
  }

  function init() {
    state.appWatchDateKey = getLocalDateKey();
    state.appWatchStartedMs = Date.now();
    if (typeof BroadcastChannel !== "undefined") {
      try {
        syncChannel = new BroadcastChannel(CHANNEL_NAME);
        syncChannel.addEventListener("message", (e) => {
          if (e.data && e.data.senderId !== INSTANCE_ID) {
            loadState();
            applyTheme(state.prefs.theme);
            syncTimerLoop();
            syncContractionTimerLoop();
            renderAll();
          }
        });
      } catch (err) {
        syncChannel = null;
      }
    }

    cacheDom();
    loadState();
    applyTheme(state.prefs.theme);
    pullFromAndroidBridge({ isInit: true, showToastOnNew: true });
    setQuickDetailsExpanded(false);
    updateQuickDetailsSummary();
    bindEvents();
    syncTimerLoop();
    syncContractionTimerLoop();
    renderAll();

    // 첫 방문 시 온보딩/면책 고지 모달 노출 (위젯 모드 제외)
    if (!isWidgetMode && !state.userProfile.onboardingDone && !state.userProfile.edd) {
      openOnboardingModal();
    }

    if (typeof window !== "undefined") {
      window.__androidBridge = {
        onNativeDataUpdated() {
          loadState();
          const changed = pullFromAndroidBridge({ isInit: false, showToastOnNew: true });
          if (!changed) {
            renderAll();
          }
        },
        onNotificationPermissionChanged() {
          updateNotificationSettingsUI();
          renderMorningReminderSettingsUI();
        },
        handleBackPress() {
          if (els.editKickModal && !els.editKickModal.classList.contains("hidden")) {
            closeEditKickModal();
            return true;
          }
          if (els.twoHourAlertModal && !els.twoHourAlertModal.classList.contains("hidden")) {
            closeTwoHourAlertModal();
            return true;
          }
          if (els.stageGuideModal && !els.stageGuideModal.classList.contains("hidden")) {
            closeStageGuideModal();
            return true;
          }
          if (els.onboardingModal && !els.onboardingModal.classList.contains("hidden")) {
            closeOnboardingModal(true);
            return true;
          }
          if (els.confirmModal && !els.confirmModal.classList.contains("hidden")) {
            closeModal();
            return true;
          }
          if (!isWidgetMode && state.activeTab !== "tab-record") {
            switchTab("tab-record");
            return true;
          }
          return false;
        },
      };
    }

    registerServiceWorker();

    relativeTimeIntervalId = setInterval(() => {
      updateElapsedAndAlertUI();
    }, 15000);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
