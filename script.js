// script.js
// Chess Community — Main Application Controller (Pure ES Module JavaScript)

import {
  AVATAR_PRESETS,
  escapeHtml,
  sanitizeAvatarUrl,
  createInitialsAvatar,
  formatArabicDate,
  formatRelativeTime,
  computeWinRate,
  sortPlayersLeaderboard,
  describeResultForViewer,
  describeReportedClaim,
  validateChessProfile,
  toMillis
} from "./js/chess-helpers.js";

import {
  isAdminEmail,
  signInWithGoogleAccount,
  checkGoogleRedirectResult,
  signOutAccount,
  subscribeAuth,
  subscribePlayers,
  subscribeMatches,
  subscribeUserNotifications,
  subscribeCommunitySettings,
  subscribeAdminDisputes,
  subscribeAdminAuditLogs,
  saveChessProfile,
  reportMatchTransaction,
  confirmMatchTransaction,
  rejectMatchTransaction,
  sendChallengeNotification,
  markNotificationRead,
  markAllNotificationsRead,
  adminResolveDisputeTransaction,
  adminAdjustPointsTransaction,
  adminUpdatePlayerStatusTransaction,
  adminVoidPendingMatchTransaction,
  adminSaveCommunitySettings,
  checkPushAvailability,
  enableBrowserPushNotifications
} from "./js/chess-services.js";

// ============================================================================
// Application State
// ============================================================================

const state = {
  authUser: null,
  authReady: false,
  isAdmin: false,
  playersRaw: [],
  playersSorted: [],
  playersByUid: new Map(),
  matches: [],
  notifications: [],
  disputes: [],
  auditLogs: [],
  settings: {
    seasonTitle: "الموسم التنافسي النشط",
    announcement: "",
    registrationOpen: true
  },
  playersLoaded: false,
  matchesLoaded: false,
  firestorePermissionError: false,

  // Navigation & Filters
  currentRoute: "home",
  viewedProfileUid: null,
  leaderboardSearch: "",
  playersSearch: "",
  playersSort: "rank",
  historyScope: "mine",
  historyFilter: "all",
  adminTab: "disputes",
  adminPlayersSearch: "",
  adminMatchesFilter: "all",

  // Modal Target State
  reportOpponentUid: null,
  reportSelectedResult: null,
  challengeOpponentUid: null,
  rejectMatchId: null,
  adminPointsTargetUid: null,
  adminDisputeId: null,
  confirmCallback: null
};

let unsubUserNotifs = null;
let unsubAdminDisputes = null;
let unsubAdminAudit = null;

// ============================================================================
// DOM Element Cache
// ============================================================================

const el = (id) => document.getElementById(id);

function getCurrentChessProfile() {
  if (!state.authUser) return null;
  return state.playersByUid.get(state.authUser.uid) || null;
}

function getPlayerRank(uid) {
  const idx = state.playersSorted.findIndex((p) => p.uid === uid);
  return idx >= 0 ? idx + 1 : null;
}

// ============================================================================
// Toast & Confirmation Utilities
// ============================================================================

function showToast(message, type = "success", durationMs = 4200) {
  const container = el("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "toast--error" : type === "info" ? "toast--info" : ""}`;
  toast.innerHTML = `
    <span class="status-dot ${type === "error" ? "" : "status-dot--active"}" style="${type === "error" ? "background:#ef4444;" : ""}"></span>
    <span>${escapeHtml(message)}</span>
  `;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    toast.style.transition = "0.2s ease";
    setTimeout(() => toast.remove(), 220);
  }, durationMs);
}

function openConfirmDialog({ title, message, acceptLabel = "تأكيد", danger = false, onAccept }) {
  el("confirmModalTitle").textContent = title;
  el("confirmModalMessage").textContent = message;
  const acceptBtn = el("confirmModalAcceptBtn");
  acceptBtn.textContent = acceptLabel;
  acceptBtn.className = `btn ${danger ? "btn--danger" : "btn--primary"}`;
  state.confirmCallback = onAccept;
  openModal("confirmModal");
}

function openModal(id) {
  const modal = el(id);
  if (!modal) return;
  modal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeModal(id) {
  const modal = el(id);
  if (!modal) return;
  modal.classList.add("hidden");
  const anyOpen = document.querySelector(".modal-backdrop:not(.hidden)");
  if (!anyOpen) document.body.style.overflow = "";
}

function closeAllModals() {
  document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
  document.body.style.overflow = "";
}

// ============================================================================
// Router
// ============================================================================

function parseHashRoute() {
  const raw = (window.location.hash || "#home").replace(/^#/, "");
  const [routePart, paramPart] = raw.split("/");
  const validRoutes = ["home", "players", "history", "profile", "admin"];
  const route = validRoutes.includes(routePart) ? routePart : "home";
  return { route, param: paramPart || null };
}

function navigateTo(route, param = null) {
  const targetHash = param ? `#${route}/${encodeURIComponent(param)}` : `#${route}`;
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  } else {
    applyRouteFromHash();
  }
}

function applyRouteFromHash() {
  const { route, param } = parseHashRoute();

  // Protect admin view UI
  if (route === "admin" && !state.isAdmin) {
    state.currentRoute = "home";
    state.viewedProfileUid = null;
    if (state.authReady) {
      showToast("هذه الصفحة مخصصة لمدير المجتمع فقط.", "error");
      window.location.hash = "#home";
    }
  } else {
    state.currentRoute = route;
    state.viewedProfileUid = route === "profile" ? param || state.authUser?.uid || null : null;
  }

  document.querySelectorAll(".view").forEach((v) => v.classList.remove("is-active"));
  const activeView = el(`view-${state.currentRoute}`);
  if (activeView) activeView.classList.add("is-active");

  document.querySelectorAll("[data-nav]").forEach((link) => {
    const isMatch = link.dataset.nav === state.currentRoute;
    link.classList.toggle("is-active", isMatch);
  });

  // Close mobile nav & dropdowns on navigation
  el("mobileNav")?.classList.add("hidden");
  el("userDropdown")?.classList.add("hidden");
  el("notifDropdown")?.classList.add("hidden");

  renderCurrentRoute();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ============================================================================
// Avatar Helper DOM Binding
// ============================================================================

function renderAvatarImg(photoURL, displayName, sizeClass = "avatar--md") {
  const safeSrc = escapeHtml(sanitizeAvatarUrl(photoURL, displayName));
  const fallback = escapeHtml(createInitialsAvatar(displayName));
  return `<img src="${safeSrc}" alt="${escapeHtml(displayName)}" class="avatar ${sizeClass}" onerror="this.onerror=null;this.src='${fallback}';" />`;
}

// ============================================================================
// Renderers: Navbar, Hero, Stats, Podium, Leaderboard
// ============================================================================

function renderAuthControls() {
  const profile = getCurrentChessProfile();
  const signedIn = Boolean(state.authUser);

  el("googleSignInBtn").classList.toggle("hidden", signedIn);
  el("userMenu").classList.toggle("hidden", !signedIn);
  el("notifWrapper").classList.toggle("hidden", !signedIn);
  el("navProfileLink").classList.toggle("hidden", !signedIn);
  el("mobileProfileLink").classList.toggle("hidden", !signedIn);

  el("navAdminLink").classList.toggle("hidden", !state.isAdmin);
  el("mobileAdminLink").classList.toggle("hidden", !state.isAdmin);
  el("dropdownAdminBtn").classList.toggle("hidden", !state.isAdmin);

  el("historyScopeSwitch").classList.toggle("hidden", !signedIn);
  if (!signedIn) state.historyScope = "all";

  const isSuspended = profile && profile.status !== "active";
  el("suspendedBanner").classList.toggle("hidden", !isSuspended);

  if (signedIn) {
    const displayName = profile?.displayName || state.authUser.displayName || "لاعب جديد";
    const avatarSrc = sanitizeAvatarUrl(profile?.photoURL || state.authUser.photoURL, displayName);
    const navAvatar = el("navUserAvatar");
    navAvatar.src = avatarSrc;
    navAvatar.alt = displayName;
    navAvatar.onerror = () => {
      navAvatar.onerror = null;
      navAvatar.src = createInitialsAvatar(displayName);
    };
    el("navUserName").textContent = displayName;
    el("navUserPoints").textContent = profile ? `${profile.points || 0} نقطة` : "أكمل التسجيل";
  }
}

function renderSettingsBanner() {
  const { seasonTitle, announcement } = state.settings || {};
  el("seasonBadgeText").textContent = `${seasonTitle || "الموسم التنافسي النشط"} • Chess Community`;

  const hasBanner = Boolean(announcement && announcement.trim());
  el("announcementBanner").classList.toggle("hidden", !hasBanner);
  if (hasBanner) {
    el("announcementText").textContent = announcement;
  }
}

function renderHeroPanel() {
  const container = el("heroRightPanel");
  if (!container) return;

  const profile = getCurrentChessProfile();
  if (state.authUser && profile) {
    const rank = getPlayerRank(profile.uid);
    const winRate = computeWinRate(profile);
    const pendingForMe = state.matches.filter(
      (m) => m.status === "pending" && m.opponentUid === profile.uid
    ).length;

    container.innerHTML = `
      <div class="hero-panel-card">
        <div class="hero-panel-card__head">
          <div class="hero-panel-card__player">
            ${renderAvatarImg(profile.photoURL, profile.displayName, "avatar--md")}
            <div>
              <strong style="display:block;font-size:1rem;">${escapeHtml(profile.displayName)}</strong>
              <span class="text-xs text-muted" dir="ltr">@${escapeHtml(profile.chessUsername)}</span>
            </div>
          </div>
          <span class="rank-badge ${rank && rank <= 3 ? `rank-badge--${rank}` : ""}">
            ${rank ? `المركز #${rank}` : "غير مصنف"}
          </span>
        </div>

        <div class="hero-panel-card__stats">
          <div class="mini-stat">
            <strong class="text-gold tabular">${profile.points || 0}</strong>
            <span>النقاط</span>
          </div>
          <div class="mini-stat">
            <strong class="text-emerald tabular">${profile.wins || 0}</strong>
            <span>فوز</span>
          </div>
          <div class="mini-stat">
            <strong class="tabular">${profile.draws || 0}</strong>
            <span>تعادل</span>
          </div>
          <div class="mini-stat">
            <strong class="tabular">${winRate}%</strong>
            <span>نسبة الفوز</span>
          </div>
        </div>

        <div style="display:flex;gap:0.55rem;flex-wrap:wrap;">
          <button type="button" class="btn btn--outline-emerald btn--sm" style="flex:1;" data-action="go-my-profile">
            ملفي الشخصي
          </button>
          <a href="#history" class="btn btn--ghost btn--sm" style="flex:1;" data-nav="history">
            سجل مبارياتي ${pendingForMe > 0 ? `(${pendingForMe} معلق)` : ""}
          </a>
        </div>
      </div>
    `;
    return;
  }

  if (state.authUser && !profile && state.playersLoaded) {
    container.innerHTML = `
      <div class="hero-panel-card">
        <h3 style="margin:0 0 0.5rem;">أكمل ملفك في المجتمع</h3>
        <p class="text-sm text-secondary" style="margin:0 0 1rem;">
          تم تسجيل دخولك بحساب Google بنجاح! أضف اسمك واسم مستخدم Chess.com للانضمام لجدول المتصدرين.
        </p>
        <button type="button" class="btn btn--primary" style="width:100%;" id="heroCompleteProfileBtn">
          إنشاء ملف اللاعب الآن
        </button>
      </div>
    `;
    el("heroCompleteProfileBtn")?.addEventListener("click", () => openProfileModal(false));
    return;
  }

  container.innerHTML = `
    <div class="hero-panel-card">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.85rem;">
        <strong style="font-size:1.02rem;color:var(--gold-bright);">نظام احتساب النقاط المعتمد</strong>
        <span class="scoring-pill scoring-pill--win">تأكيد ثنائي</span>
      </div>
      <div class="rules-showcase">
        <div class="rule-row">
          <strong>الفوز في المباراة</strong>
          <span class="scoring-pill scoring-pill--win">+2 نقطة للفائز</span>
        </div>
        <div class="rule-row">
          <strong>التعادل</strong>
          <span class="scoring-pill scoring-pill--draw">+1 نقطة لكل لاعب</span>
        </div>
        <div class="rule-row">
          <strong>الخسارة</strong>
          <span class="scoring-pill scoring-pill--loss">0 نقطة</span>
        </div>
      </div>
      <p class="text-xs text-muted" style="margin:0.85rem 0 0;">
        تُحتسب النقاط فور تأكيد الخصم داخل الإشعارات، مع سجل تدقيق وحسم للنزاعات عبر الإدارة.
      </p>
    </div>
  `;
}

function renderPendingMatchesStrip() {
  const strip = el("pendingMatchesStrip");
  if (!strip) return;

  const profile = getCurrentChessProfile();
  if (!profile) {
    strip.classList.add("hidden");
    strip.innerHTML = "";
    return;
  }

  const awaitingMe = state.matches.filter(
    (m) => m.status === "pending" && m.opponentUid === profile.uid
  );

  if (awaitingMe.length === 0) {
    strip.classList.add("hidden");
    strip.innerHTML = "";
    return;
  }

  strip.classList.remove("hidden");
  strip.innerHTML = awaitingMe
    .map((m) => {
      const claimMsg =
        m.reportedResult === "reporter_win"
          ? `يقول إنه فاز عليك`
          : m.reportedResult === "draw"
          ? `يقول إن مباراتكم انتهت بالتعادل`
          : `يقول إنك فزت عليه`;
      return `
        <div class="pending-alert">
          <div class="pending-alert__info">
            ${renderAvatarImg(m.reporterPhotoURL, m.reporterName, "avatar--sm")}
            <div>
              <strong>${escapeHtml(m.reporterName)} ${claimMsg}. هل تؤكد النتيجة؟</strong>
              <div class="text-xs text-muted">${formatArabicDate(m.createdAt)}</div>
            </div>
          </div>
          <div class="pending-alert__actions">
            <button type="button" class="btn btn--primary btn--sm" data-confirm-match="${escapeHtml(m.id)}">تأكيد النتيجة</button>
            <button type="button" class="btn btn--danger btn--sm" data-reject-match="${escapeHtml(m.id)}">رفض النتيجة</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderCommunityStats() {
  const activeCount = state.playersSorted.length;
  const confirmedCount = state.matches.filter((m) => m.status === "confirmed").length;
  const pendingCount = state.matches.filter((m) => m.status === "pending").length;
  const leader = state.playersSorted[0];

  el("statTotalPlayers").textContent = state.playersLoaded ? String(activeCount) : "—";
  el("statConfirmedMatches").textContent = state.matchesLoaded ? String(confirmedCount) : "—";
  el("statPendingMatches").textContent = state.matchesLoaded ? String(pendingCount) : "—";
  el("statLeaderName").textContent = leader
    ? `${leader.displayName} (${leader.points || 0})`
    : state.playersLoaded
    ? "لا يوجد بعد"
    : "—";
}

function renderPodium() {
  const container = el("podiumContainer");
  if (!container) return;

  if (!state.playersLoaded) return;

  if (state.firestorePermissionError) {
    container.innerHTML = renderRulesSetupCard();
    return;
  }

  const top3 = state.playersSorted.slice(0, 3);
  if (top3.length === 0) {
    container.innerHTML = `
      <div class="card empty-state" style="grid-column:1/-1;">
        <p>لا يوجد لاعبون مسجلون حتى الآن. كن أول بطل ينضم إلى Chess Community!</p>
      </div>
    `;
    return;
  }

  const myUid = state.authUser?.uid;
  const rankLabels = { 1: "المركز الأول", 2: "المركز الثاني", 3: "المركز الثالث" };

  container.innerHTML = top3
    .map((player, idx) => {
      const rank = idx + 1;
      const isMe = player.uid === myUid;
      const winRate = computeWinRate(player);

      return `
        <article class="podium-card podium-card--rank-${rank}">
          <span class="podium-crown podium-crown--${rank}">
            ${rank === 1 ? "👑 " : ""}${rankLabels[rank]}
          </span>
          ${renderAvatarImg(player.photoURL, player.displayName, rank === 1 ? "avatar--xl" : "avatar--lg")}
          <h3 class="podium-card__name" data-view-profile="${escapeHtml(player.uid)}">${escapeHtml(player.displayName)}</h3>
          <span class="podium-card__username">@${escapeHtml(player.chessUsername)}</span>
          <div class="podium-card__points tabular">${player.points || 0} <span class="text-sm text-secondary">نقطة</span></div>
          <div class="podium-card__wdl tabular">
            <span>فوز: <strong class="text-emerald">${player.wins || 0}</strong></span>
            <span>تعادل: <strong class="text-gold">${player.draws || 0}</strong></span>
            <span>خسارة: <strong>${player.losses || 0}</strong></span>
            <span>(${winRate}%)</span>
          </div>
          <div class="podium-card__actions">
            <button type="button" class="btn btn--ghost btn--xs" data-view-profile="${escapeHtml(player.uid)}">الملف</button>
            ${
              !isMe
                ? `
                  <button type="button" class="btn btn--outline-gold btn--xs" data-challenge-uid="${escapeHtml(player.uid)}">تحدي</button>
                  <button type="button" class="btn btn--primary btn--xs" data-report-uid="${escapeHtml(player.uid)}">لعبت له مباراة</button>
                `
                : `<span class="scoring-pill scoring-pill--win">أنت</span>`
            }
          </div>
        </article>
      `;
    })
    .join("");
}

function renderLeaderboard() {
  const tbody = el("leaderboardTableBody");
  const mobileWrap = el("leaderboardMobileCards");
  const emptyBox = el("leaderboardEmpty");
  if (!tbody || !mobileWrap || !emptyBox) return;

  if (!state.playersLoaded) return;

  if (state.firestorePermissionError) {
    tbody.innerHTML = "";
    mobileWrap.innerHTML = "";
    emptyBox.classList.remove("hidden");
    emptyBox.innerHTML = renderRulesSetupCard();
    return;
  }

  const term = state.leaderboardSearch.trim().toLowerCase();
  const myUid = state.authUser?.uid;

  const filtered = state.playersSorted
    .map((player, index) => ({ ...player, rank: index + 1 }))
    .filter((p) => {
      if (!term) return true;
      return (
        (p.displayName || "").toLowerCase().includes(term) ||
        (p.chessUsername || "").toLowerCase().includes(term)
      );
    });

  if (filtered.length === 0) {
    tbody.innerHTML = "";
    mobileWrap.innerHTML = "";
    const msg =
      state.playersSorted.length === 0
        ? "لا يوجد لاعبون في جدول الترتيب بعد — سجّل دخولك عبر Google وكن أول بطل ينضم!"
        : "لم يتم العثور على لاعبين مطابقين لبحثك.";
    const pEl = emptyBox.querySelector("p");
    if (pEl) pEl.textContent = msg;
    emptyBox.classList.remove("hidden");
    return;
  }

  emptyBox.classList.add("hidden");

  tbody.innerHTML = filtered
    .map((p) => {
      const isMe = p.uid === myUid;
      const rankClass = p.rank <= 3 ? `rank-badge--${p.rank}` : "";
      return `
        <tr class="${isMe ? "is-me" : ""}">
          <td class="col-rank">
            <span class="rank-badge ${rankClass}">#${p.rank}</span>
          </td>
          <td>
            <div class="player-cell" data-view-profile="${escapeHtml(p.uid)}" role="button" tabindex="0">
              ${renderAvatarImg(p.photoURL, p.displayName, "avatar--md")}
              <div>
                <span class="player-cell__name">${escapeHtml(p.displayName)} ${isMe ? '<span class="text-xs text-emerald">(أنت)</span>' : ""}</span>
                <span class="player-cell__sub">@${escapeHtml(p.chessUsername)}</span>
              </div>
            </div>
          </td>
          <td class="col-num"><span class="points-pill">${p.points || 0}</span></td>
          <td class="col-num text-emerald"><strong>${p.wins || 0}</strong></td>
          <td class="col-num text-gold">${p.draws || 0}</td>
          <td class="col-num text-muted">${p.losses || 0}</td>
          <td class="col-num">${p.totalMatches || 0}</td>
          <td class="col-actions">
            <div class="action-group">
              ${
                !isMe
                  ? `
                    <button type="button" class="btn btn--outline-gold btn--xs" data-challenge-uid="${escapeHtml(p.uid)}">تحدي</button>
                    <button type="button" class="btn btn--primary btn--xs" data-report-uid="${escapeHtml(p.uid)}">لعبت له مباراة</button>
                  `
                  : `<button type="button" class="btn btn--ghost btn--xs" data-view-profile="${escapeHtml(p.uid)}">ملفي</button>`
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  mobileWrap.innerHTML = filtered
    .map((p) => {
      const isMe = p.uid === myUid;
      const rankClass = p.rank <= 3 ? `rank-badge--${p.rank}` : "";
      return `
        <div class="lb-mobile-card ${isMe ? "is-me" : ""}">
          <div class="lb-mobile-card__top">
            <div class="player-cell" data-view-profile="${escapeHtml(p.uid)}">
              <span class="rank-badge ${rankClass}">#${p.rank}</span>
              ${renderAvatarImg(p.photoURL, p.displayName, "avatar--md")}
              <div>
                <span class="player-cell__name">${escapeHtml(p.displayName)}</span>
                <span class="player-cell__sub">@${escapeHtml(p.chessUsername)}</span>
              </div>
            </div>
            <span class="points-pill">${p.points || 0} نقطة</span>
          </div>
          <div class="lb-mobile-card__stats tabular">
            <div><strong class="text-emerald">${p.wins || 0}</strong><div>فوز</div></div>
            <div><strong class="text-gold">${p.draws || 0}</strong><div>تعادل</div></div>
            <div><strong>${p.losses || 0}</strong><div>خسارة</div></div>
            <div><strong>${p.totalMatches || 0}</strong><div>مباريات</div></div>
          </div>
          ${
            !isMe
              ? `
                <div class="lb-mobile-card__actions">
                  <button type="button" class="btn btn--outline-gold btn--sm" data-challenge-uid="${escapeHtml(p.uid)}">تحدي</button>
                  <button type="button" class="btn btn--primary btn--sm" data-report-uid="${escapeHtml(p.uid)}">لعبت له مباراة</button>
                </div>
              `
              : `<button type="button" class="btn btn--ghost btn--sm" style="width:100%;" data-view-profile="${escapeHtml(p.uid)}">عرض ملفي</button>`
          }
        </div>
      `;
    })
    .join("");
}

// ============================================================================
// Renderer: Players Directory
// ============================================================================

function renderPlayersDirectory() {
  const grid = el("playersGrid");
  if (!grid) return;

  if (state.firestorePermissionError) {
    grid.innerHTML = renderRulesSetupCard();
    return;
  }

  const term = state.playersSearch.trim().toLowerCase();
  const myUid = state.authUser?.uid;

  let list = state.playersSorted.map((p, idx) => ({ ...p, rank: idx + 1 }));
  if (term) {
    list = list.filter(
      (p) =>
        (p.displayName || "").toLowerCase().includes(term) ||
        (p.chessUsername || "").toLowerCase().includes(term)
    );
  }

  if (state.playersSort === "wins") {
    list.sort((a, b) => (b.wins || 0) - (a.wins || 0) || a.rank - b.rank);
  } else if (state.playersSort === "matches") {
    list.sort((a, b) => (b.totalMatches || 0) - (a.totalMatches || 0) || a.rank - b.rank);
  } else if (state.playersSort === "newest") {
    list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="card empty-state" style="grid-column:1/-1;">
        <p>لا يوجد لاعبون مطابقون لمعايير البحث الحالية.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = list
    .map((p) => {
      const isMe = p.uid === myUid;
      const winRate = computeWinRate(p);
      return `
        <article class="player-card">
          <div class="player-card__head">
            <div class="player-cell" data-view-profile="${escapeHtml(p.uid)}">
              ${renderAvatarImg(p.photoURL, p.displayName, "avatar--md")}
              <div>
                <span class="player-cell__name">${escapeHtml(p.displayName)}</span>
                <span class="player-cell__sub">@${escapeHtml(p.chessUsername)}</span>
              </div>
            </div>
            <span class="rank-badge ${p.rank <= 3 ? `rank-badge--${p.rank}` : ""}">#${p.rank}</span>
          </div>

          ${p.bio ? `<p class="text-xs text-secondary" style="margin:0 0 0.85rem;">${escapeHtml(p.bio)}</p>` : ""}

          <div class="player-card__stats tabular">
            <div><strong class="text-gold">${p.points || 0}</strong><span>نقاط</span></div>
            <div><strong class="text-emerald">${p.wins || 0}</strong><span>فوز</span></div>
            <div><strong>${p.draws || 0}</strong><span>تعادل</span></div>
            <div><strong>${winRate}%</strong><span>نسبة الفوز</span></div>
          </div>

          <div class="player-card__actions">
            <button type="button" class="btn btn--ghost btn--sm" data-view-profile="${escapeHtml(p.uid)}">الملف</button>
            ${
              !isMe
                ? `
                  <button type="button" class="btn btn--outline-gold btn--sm" data-challenge-uid="${escapeHtml(p.uid)}">تحدي</button>
                  <button type="button" class="btn btn--primary btn--sm" data-report-uid="${escapeHtml(p.uid)}">لعبت له مباراة</button>
                `
                : `<button type="button" class="btn btn--outline-emerald btn--sm" data-action="edit-profile">تعديل ملفي</button>`
            }
          </div>
        </article>
      `;
    })
    .join("");
}

// ============================================================================
// Renderer: Match History
// ============================================================================

function renderMatchRowHtml(m, viewerUid) {
  const isReporter = viewerUid === m.reporterUid;
  const isOpponent = viewerUid === m.opponentUid;
  const isParticipant = isReporter || isOpponent;
  const desc = describeResultForViewer(m, viewerUid);

  const statusMap = {
    confirmed: { cls: "status-badge--confirmed", text: "مؤكدة" },
    pending: { cls: "status-badge--pending", text: "بانتظار التأكيد" },
    disputed: { cls: "status-badge--disputed", text: "متنازع عليها" },
    voided: { cls: "status-badge--voided", text: "ملغاة" }
  };
  const statusInfo = statusMap[m.status] || statusMap.pending;

  const opponentSideName = isParticipant
    ? isReporter
      ? m.opponentName
      : m.reporterName
    : `${m.reporterName} ضد ${m.opponentName}`;

  const opponentSideUid = isParticipant
    ? isReporter
      ? m.opponentUid
      : m.reporterUid
    : m.reporterUid;

  const opponentAvatar = isParticipant
    ? isReporter
      ? m.opponentPhotoURL
      : m.reporterPhotoURL
    : m.reporterPhotoURL;

  const pointsText =
    m.status === "confirmed" && isParticipant
      ? `+${desc.pointsEarned} نقطة`
      : m.status === "confirmed"
      ? describeResultForViewer(m, null).label
      : describeReportedClaim(m);

  const canConfirmHere =
    state.authUser && m.status === "pending" && m.opponentUid === state.authUser.uid;

  return `
    <article class="match-row">
      <div class="match-row__players">
        ${renderAvatarImg(opponentAvatar, opponentSideName, "avatar--md")}
        <div>
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn-text" style="color:var(--text-primary);font-size:0.98rem;" data-view-profile="${escapeHtml(opponentSideUid)}">
              ${escapeHtml(opponentSideName)}
            </button>
            <span class="status-badge ${statusInfo.cls}">${statusInfo.text}</span>
          </div>
          <div class="text-xs text-muted" style="margin-top:0.15rem;">
            ${escapeHtml(formatArabicDate(m.createdAt))}
            ${m.disputeReason ? ` • السبب: ${escapeHtml(m.disputeReason)}` : ""}
          </div>
        </div>
      </div>

      <div class="match-row__meta">
        <span class="scoring-pill ${
          desc.outcome === "win"
            ? "scoring-pill--win"
            : desc.outcome === "draw"
            ? "scoring-pill--draw"
            : "scoring-pill--loss"
        }">
          ${escapeHtml(isParticipant ? `${desc.label} (${pointsText})` : pointsText)}
        </span>

        ${
          canConfirmHere
            ? `
              <button type="button" class="btn btn--primary btn--xs" data-confirm-match="${escapeHtml(m.id)}">تأكيد النتيجة</button>
              <button type="button" class="btn btn--danger btn--xs" data-reject-match="${escapeHtml(m.id)}">رفض النتيجة</button>
            `
            : ""
        }
      </div>
    </article>
  `;
}

function renderMatchHistory() {
  const listEl = el("historyList");
  if (!listEl) return;

  const myUid = state.authUser?.uid || null;
  let matches = [...state.matches];

  if (state.historyScope === "mine" && myUid) {
    matches = matches.filter((m) => m.reporterUid === myUid || m.opponentUid === myUid);
  }

  // Scope buttons active state
  document.querySelectorAll(".scope-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.scope === state.historyScope);
  });

  // Filter pills active state
  document.querySelectorAll(".filter-pill").forEach((pill) => {
    pill.classList.toggle("is-active", pill.dataset.filter === state.historyFilter);
  });

  const filterTargetUid = myUid || "__community__";
  if (state.historyFilter === "pending") {
    matches = matches.filter((m) => m.status === "pending");
  } else if (state.historyFilter === "disputed") {
    matches = matches.filter((m) => m.status === "disputed");
  } else if (state.historyFilter === "wins") {
    matches = matches.filter((m) => {
      if (m.status !== "confirmed") return false;
      if (!myUid) return true;
      return describeResultForViewer(m, myUid).outcome === "win";
    });
  } else if (state.historyFilter === "draws") {
    matches = matches.filter((m) => m.status === "confirmed" && (m.finalResult || m.reportedResult) === "draw");
  } else if (state.historyFilter === "losses") {
    matches = matches.filter((m) => {
      if (m.status !== "confirmed") return false;
      if (!myUid) return false;
      return describeResultForViewer(m, myUid).outcome === "loss";
    });
  }

  if (matches.length === 0) {
    listEl.innerHTML = `
      <div class="card empty-state">
        <p>${myUid ? "لا توجد مباريات مطابقة لهذا التصنيف حتى الآن." : "سجّل دخولك لمشاهدة مبارياتك أو اختر عرض كل المجتمع."}</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = matches.map((m) => renderMatchRowHtml(m, filterTargetUid)).join("");
}

// ============================================================================
// Renderer: Player Profile Page
// ============================================================================

function renderProfileView() {
  const container = el("profileContainer");
  if (!container) return;

  const targetUid = state.viewedProfileUid || state.authUser?.uid;
  const player = targetUid ? state.playersByUid.get(targetUid) : null;

  if (!player) {
    container.innerHTML = `
      <div class="card empty-state">
        <p>${state.authUser ? "لم يتم العثور على ملف هذا اللاعب." : "اختر لاعباً من الجدول أو سجّل دخولك لعرض ملفك."}</p>
        <a href="#home" class="btn btn--primary btn--sm" data-nav="home">العودة للرئيسية</a>
      </div>
    `;
    return;
  }

  const isMe = state.authUser?.uid === player.uid;
  const rank = getPlayerRank(player.uid);
  const total = player.totalMatches || 0;
  const wins = player.wins || 0;
  const draws = player.draws || 0;
  const losses = player.losses || 0;
  const winRate = computeWinRate(player);

  const winPct = total > 0 ? Math.round((wins / total) * 100) : 0;
  const drawPct = total > 0 ? Math.round((draws / total) * 100) : 0;
  const lossPct = total > 0 ? Math.max(0, 100 - winPct - drawPct) : 0;

  const playerMatches = state.matches.filter(
    (m) => m.reporterUid === player.uid || m.opponentUid === player.uid
  );

  container.innerHTML = `
    <div class="profile-hero">
      <div class="profile-hero__identity">
        ${renderAvatarImg(player.photoURL, player.displayName, "avatar--xl")}
        <div>
          <div style="display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap;">
            <h1 class="profile-hero__name">${escapeHtml(player.displayName)}</h1>
            <span class="rank-badge ${rank && rank <= 3 ? `rank-badge--${rank}` : ""}">
              ${rank ? `المركز #${rank}` : player.status === "suspended" ? "معلّق" : "غير مصنف"}
            </span>
          </div>
          <div class="text-sm text-muted" dir="ltr" style="text-align:right;">@${escapeHtml(player.chessUsername)} • Chess.com</div>
          ${player.bio ? `<p class="text-sm text-secondary" style="margin:0.4rem 0 0;">${escapeHtml(player.bio)}</p>` : ""}
        </div>
      </div>

      <div style="display:flex;gap:0.6rem;flex-wrap:wrap;">
        ${
          isMe
            ? `<button type="button" class="btn btn--outline-emerald" data-action="edit-profile">تعديل الملف الشخصي</button>`
            : `
              <button type="button" class="btn btn--outline-gold" data-challenge-uid="${escapeHtml(player.uid)}">تحدي اللاعب</button>
              <button type="button" class="btn btn--primary" data-report-uid="${escapeHtml(player.uid)}">لعبت له مباراة</button>
            `
        }
      </div>
    </div>

    <div class="profile-bento tabular">
      <div class="bento-stat"><strong class="text-gold">${player.points || 0}</strong><span>إجمالي النقاط</span></div>
      <div class="bento-stat"><strong>${total}</strong><span>إجمالي المباريات</span></div>
      <div class="bento-stat"><strong class="text-emerald">${wins}</strong><span>الانتصارات</span></div>
      <div class="bento-stat"><strong class="text-gold">${draws}</strong><span>التعادلات</span></div>
      <div class="bento-stat"><strong>${losses}</strong><span>الخسائر</span></div>
      <div class="bento-stat"><strong class="text-emerald">${winRate}%</strong><span>نسبة الفوز</span></div>
    </div>

    <div class="wdl-bar-card">
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;font-size:0.84rem;">
        <strong>توزيع النتائج</strong>
        <div class="text-muted">فوز ${winPct}% • تعادل ${drawPct}% • خسارة ${lossPct}%</div>
      </div>
      <div class="wdl-bar" aria-label="نسبة الفوز والتعادل والخسارة">
        <div class="wdl-bar__win" style="width:${winPct}%"></div>
        <div class="wdl-bar__draw" style="width:${drawPct}%"></div>
        <div class="wdl-bar__loss" style="width:${lossPct}%"></div>
      </div>
    </div>

    <div class="section-header">
      <div>
        <span class="section-eyebrow">المواجهات الأخيرة</span>
        <h2 class="section-title">سجل مباريات ${escapeHtml(player.displayName)}</h2>
      </div>
    </div>

    <div class="history-list">
      ${
        playerMatches.length
          ? playerMatches.slice(0, 25).map((m) => renderMatchRowHtml(m, player.uid)).join("")
          : `<div class="card empty-state"><p>لم يشارك هذا اللاعب في مباريات مسجلة بعد.</p></div>`
      }
    </div>
  `;
}

// ============================================================================
// Renderer: Notifications Center & Push Status
// ============================================================================

async function refreshPushStatusBar() {
  const dot = el("pushStatusDot");
  const text = el("pushStatusText");
  const btn = el("enablePushBtn");
  if (!dot || !text || !btn) return;

  const status = await checkPushAvailability();
  if (!status.supported) {
    dot.className = "status-dot";
    text.textContent = "إشعارات المتصفح غير مدعومة هنا";
    btn.classList.add("hidden");
  } else if (!status.configured) {
    dot.className = "status-dot status-dot--warn";
    text.textContent = "الإشعارات الفورية داخل الموقع مفعّلة";
    btn.textContent = "دفع المتصفح";
    btn.classList.remove("hidden");
  } else if (status.permission === "granted") {
    dot.className = "status-dot status-dot--active";
    text.textContent = "إشعارات المتصفح مفعّلة";
    btn.classList.add("hidden");
  } else {
    dot.className = "status-dot status-dot--warn";
    text.textContent = "إشعارات المتصفح متاحة";
    btn.textContent = "تفعيل";
    btn.classList.remove("hidden");
  }
}

function renderNotifications() {
  const listEl = el("notifList");
  const badgeEl = el("notifBadge");
  if (!listEl || !badgeEl) return;

  const unreadCount = state.notifications.filter((n) => !n.isRead).length;
  badgeEl.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
  badgeEl.classList.toggle("hidden", unreadCount === 0);

  if (state.notifications.length === 0) {
    listEl.innerHTML = `<div class="empty-state empty-state--compact">لا توجد إشعارات حالياً</div>`;
    return;
  }

  listEl.innerHTML = state.notifications
    .map((n) => {
      const match = n.matchId ? state.matches.find((m) => m.id === n.matchId) : null;
      const isPendingAction =
        n.type === "match_pending" &&
        !n.handled &&
        (!match || match.status === "pending");

      return `
        <article class="notif-item ${!n.isRead ? "is-unread" : ""}" data-notif-id="${escapeHtml(n.id)}">
          <div class="notif-item__top">
            <span class="notif-item__title">${escapeHtml(n.title || "إشعار")}</span>
            <span class="notif-item__time">${escapeHtml(formatRelativeTime(n.createdAt))}</span>
          </div>
          <p class="notif-item__msg">${escapeHtml(n.message || "")}</p>
          ${
            isPendingAction && n.matchId
              ? `
                <div class="notif-item__actions">
                  <button type="button" class="btn btn--primary btn--xs" data-confirm-match="${escapeHtml(n.matchId)}">تأكيد النتيجة</button>
                  <button type="button" class="btn btn--danger btn--xs" data-reject-match="${escapeHtml(n.matchId)}">رفض النتيجة</button>
                </div>
              `
              : n.handled && n.actionTaken
              ? `<div class="text-xs text-muted" style="margin-top:0.45rem;">${n.actionTaken === "confirmed" ? "✓ تم تأكيد النتيجة" : "✕ تم رفض النتيجة وإحالتها للإدارة"}</div>`
              : n.type === "admin_dispute" && state.isAdmin
              ? `<div class="notif-item__actions"><button type="button" class="btn btn--gold btn--xs" data-action="go-admin">مراجعة النزاع الآن</button></div>`
              : ""
          }
        </article>
      `;
    })
    .join("");
}

// ============================================================================
// Renderer: Admin Dashboard (frihyassine696@gmail.com)
// ============================================================================

function renderAdminDashboard() {
  const container = el("adminContainer");
  if (!container) return;

  if (!state.isAdmin) {
    container.innerHTML = `<div class="card empty-state"><p>غير مصرح لك بالوصول إلى لوحة الإدارة.</p></div>`;
    return;
  }

  const openDisputes = state.disputes.filter((d) => d.status === "open");
  const confirmedCount = state.matches.filter((m) => m.status === "confirmed").length;
  const pendingMatches = state.matches.filter((m) => m.status === "pending");

  const adminBadge = el("adminDisputeBadge");
  adminBadge.textContent = String(openDisputes.length);
  adminBadge.classList.toggle("hidden", openDisputes.length === 0);

  let tabContentHtml = "";

  if (state.adminTab === "disputes") {
    tabContentHtml = `
      <div>
        <h3 style="margin-top:0;">مراجعة النزاعات (${openDisputes.length} مفتوح)</h3>
        ${
          state.disputes.length === 0
            ? `<div class="card empty-state"><p>لا توجد أي نزاعات مسجلة. المجتمع يعمل بسلاسة!</p></div>`
            : state.disputes
                .map((d) => {
                  const isOpen = d.status === "open";
                  return `
                    <article class="dispute-card">
                      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;margin-bottom:0.6rem;">
                        <div>
                          <strong>${escapeHtml(d.reporterName)} ضد ${escapeHtml(d.opponentName)}</strong>
                          <span class="status-badge ${isOpen ? "status-badge--disputed" : "status-badge--confirmed"}" style="margin-right:0.5rem;">
                            ${isOpen ? "نزاع مفتوح" : d.status === "resolved_voided" ? "أُلغيت المباراة" : "تم الحسم"}
                          </span>
                        </div>
                        <span class="text-xs text-muted">${escapeHtml(formatArabicDate(d.createdAt))}</span>
                      </div>
                      <p class="text-sm" style="margin:0 0 0.4rem;">
                        الادعاء الأصلي: <strong>${escapeHtml(describeReportedClaim(d))}</strong>
                      </p>
                      <p class="text-sm text-secondary" style="margin:0 0 0.85rem;">
                        سبب رفض الخصم: "${escapeHtml(d.reason)}"
                      </p>
                      ${
                        isOpen
                          ? `<button type="button" class="btn btn--gold btn--sm" data-admin-resolve-dispute="${escapeHtml(d.id)}">اتخاذ قرار نهائي</button>`
                          : `<div class="text-xs text-emerald">القرار الإداري: ${escapeHtml(d.resolutionNote || "محسوم")}</div>`
                      }
                    </article>
                  `;
                })
                .join("")
        }
      </div>
    `;
  } else if (state.adminTab === "players") {
    const q = state.adminPlayersSearch.trim().toLowerCase();
    const list = state.playersRaw.filter(
      (p) =>
        !q ||
        (p.displayName || "").toLowerCase().includes(q) ||
        (p.chessUsername || "").toLowerCase().includes(q) ||
        (p.email || "").toLowerCase().includes(q)
    );
    tabContentHtml = `
      <div style="margin-bottom:1rem;display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;align-items:center;">
        <h3 style="margin:0;">إدارة اللاعبين (${list.length})</h3>
        <div class="search-box">
          <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="search" id="adminPlayerSearchInput" value="${escapeHtml(state.adminPlayersSearch)}" placeholder="ابحث عن لاعب..." />
        </div>
      </div>
      <div class="card card--table">
        <div class="table-responsive">
          <table class="leaderboard-table">
            <thead>
              <tr>
                <th>اللاعب</th>
                <th class="col-num">النقاط</th>
                <th class="col-num">ف / ت / خ</th>
                <th>الحالة</th>
                <th class="col-actions">إجراءات إدارية</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((p) => {
                  const statusLabel =
                    p.status === "active" ? "نشط" : p.status === "suspended" ? "معلّق" : "مُزال";
                  const badgeCls =
                    p.status === "active"
                      ? "status-badge--confirmed"
                      : p.status === "suspended"
                      ? "status-badge--pending"
                      : "status-badge--disputed";
                  return `
                    <tr>
                      <td>
                        <div class="player-cell" data-view-profile="${escapeHtml(p.uid)}">
                          ${renderAvatarImg(p.photoURL, p.displayName, "avatar--sm")}
                          <div>
                            <span class="player-cell__name">${escapeHtml(p.displayName)}</span>
                            <span class="player-cell__sub">@${escapeHtml(p.chessUsername)}</span>
                          </div>
                        </div>
                      </td>
                      <td class="col-num"><strong>${p.points || 0}</strong></td>
                      <td class="col-num tabular">${p.wins || 0} / ${p.draws || 0} / ${p.losses || 0}</td>
                      <td><span class="status-badge ${badgeCls}">${statusLabel}</span></td>
                      <td class="col-actions">
                        <div class="action-group">
                          <button type="button" class="btn btn--outline-gold btn--xs" data-admin-adjust-points="${escapeHtml(p.uid)}">تعديل النقاط</button>
                          ${
                            p.status === "active"
                              ? `<button type="button" class="btn btn--danger btn--xs" data-admin-status="${escapeHtml(p.uid)}" data-next-status="suspended">تعليق</button>`
                              : `<button type="button" class="btn btn--outline-emerald btn--xs" data-admin-status="${escapeHtml(p.uid)}" data-next-status="active">تفعيل</button>`
                          }
                          ${
                            p.status !== "removed"
                              ? `<button type="button" class="btn btn--ghost btn--xs" data-admin-status="${escapeHtml(p.uid)}" data-next-status="removed">إزالة</button>`
                              : ""
                          }
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (state.adminTab === "matches") {
    const filteredMatches =
      state.adminMatchesFilter === "all"
        ? state.matches
        : state.matches.filter((m) => m.status === state.adminMatchesFilter);

    tabContentHtml = `
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;margin-bottom:1rem;align-items:center;">
        <h3 style="margin:0;">جميع المباريات (${filteredMatches.length})</h3>
        <select id="adminMatchesFilterSelect" class="select-input">
          <option value="all" ${state.adminMatchesFilter === "all" ? "selected" : ""}>كل الحالات</option>
          <option value="pending" ${state.adminMatchesFilter === "pending" ? "selected" : ""}>معلقة (${pendingMatches.length})</option>
          <option value="confirmed" ${state.adminMatchesFilter === "confirmed" ? "selected" : ""}>مؤكدة</option>
          <option value="disputed" ${state.adminMatchesFilter === "disputed" ? "selected" : ""}>متنازع عليها</option>
          <option value="voided" ${state.adminMatchesFilter === "voided" ? "selected" : ""}>ملغاة</option>
        </select>
      </div>
      <div class="history-list">
        ${filteredMatches
          .map((m) => {
            return `
              <div class="match-row">
                <div>
                  <strong>${escapeHtml(describeReportedClaim(m))}</strong>
                  <div class="text-xs text-muted">${escapeHtml(formatArabicDate(m.createdAt))} • الحالة: ${escapeHtml(m.status)}</div>
                </div>
                <div class="action-group">
                  ${
                    m.status === "pending"
                      ? `<button type="button" class="btn btn--danger btn--xs" data-admin-void-match="${escapeHtml(m.id)}">إلغاء المعلقة</button>`
                      : ""
                  }
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  } else if (state.adminTab === "audit") {
    tabContentHtml = `
      <h3 style="margin-top:0;">سجل التدقيق غير القابل للتعديل (${state.auditLogs.length})</h3>
      ${
        state.auditLogs.length === 0
          ? `<div class="card empty-state"><p>لا توجد عمليات مسجلة بعد.</p></div>`
          : state.auditLogs
              .map((log) => {
                const labelMap = {
                  match_confirmed: "تأكيد مباراة",
                  dispute_resolved: "حسم نزاع",
                  dispute_voided: "إلغاء نزاع",
                  manual_points_adjustment: "تعديل نقاط يدوي",
                  player_status_change: "تغيير حالة لاعب",
                  pending_match_voided: "إلغاء مباراة معلقة"
                };
                return `
                  <div class="audit-item">
                    <div>
                      <span class="scoring-pill scoring-pill--draw">${escapeHtml(labelMap[log.type] || log.type)}</span>
                      <strong style="margin-right:0.5rem;">${escapeHtml(log.targetName || `${log.reporterName || ""} ضد ${log.opponentName || ""}`)}</strong>
                      <div class="text-xs text-secondary" style="margin-top:0.25rem;">${escapeHtml(log.reason || "")}</div>
                    </div>
                    <div class="text-xs text-muted">${escapeHtml(formatArabicDate(log.createdAt))}</div>
                  </div>
                `;
              })
              .join("")
      }
    `;
  } else if (state.adminTab === "settings") {
    tabContentHtml = `
      <div class="card" style="padding:1.5rem;max-width:620px;">
        <h3 style="margin-top:0;">إعدادات مجتمع الشطرنج</h3>
        <form id="adminSettingsForm">
          <div class="form-group">
            <label for="settingSeasonTitle" class="form-label">اسم الموسم الحالي</label>
            <input type="text" id="settingSeasonTitle" class="form-input" value="${escapeHtml(state.settings.seasonTitle || "الموسم التنافسي النشط")}" maxlength="80" />
          </div>
          <div class="form-group">
            <label for="settingAnnouncement" class="form-label">شريط الإعلان العام (اتركه فارغاً لإخفائه)</label>
            <input type="text" id="settingAnnouncement" class="form-input" value="${escapeHtml(state.settings.announcement || "")}" maxlength="180" placeholder="مثال: تنطلق جولة الأسبوع الثالث يوم الجمعة الساعة 8 مساءً" />
          </div>
          <div class="form-group" style="display:flex;align-items:center;gap:0.6rem;">
            <input type="checkbox" id="settingRegOpen" ${state.settings.registrationOpen !== false ? "checked" : ""} />
            <label for="settingRegOpen" style="cursor:pointer;">السماح بتسجيل أعضاء جدد في المجتمع</label>
          </div>
          <button type="submit" class="btn btn--primary">حفظ الإعدادات</button>
        </form>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <span class="section-eyebrow" style="color:var(--gold-bright);">صلاحيات المدير الموثقة</span>
        <h1 class="page-title">لوحة تحكم مدير المجتمع</h1>
        <p class="page-subtitle">إدارة اللاعبين، حسم النزاعات، وتدقيق جميع العمليات وتعديلات النقاط.</p>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card"><div><span class="stat-card__label">إجمالي اللاعبين</span><strong class="stat-card__value">${state.playersRaw.length}</strong></div></div>
      <div class="stat-card"><div><span class="stat-card__label">المباريات المؤكدة</span><strong class="stat-card__value text-emerald">${confirmedCount}</strong></div></div>
      <div class="stat-card"><div><span class="stat-card__label">تقارير معلقة</span><strong class="stat-card__value">${pendingMatches.length}</strong></div></div>
      <div class="stat-card"><div><span class="stat-card__label">نزاعات مفتوحة</span><strong class="stat-card__value text-danger">${openDisputes.length}</strong></div></div>
    </div>

    <div class="admin-tabs">
      <button type="button" class="admin-tab ${state.adminTab === "disputes" ? "is-active" : ""}" data-admin-tab="disputes">
        النزاعات (${openDisputes.length})
      </button>
      <button type="button" class="admin-tab ${state.adminTab === "players" ? "is-active" : ""}" data-admin-tab="players">
        اللاعبون
      </button>
      <button type="button" class="admin-tab ${state.adminTab === "matches" ? "is-active" : ""}" data-admin-tab="matches">
        المباريات
      </button>
      <button type="button" class="admin-tab ${state.adminTab === "audit" ? "is-active" : ""}" data-admin-tab="audit">
        سجل التدقيق
      </button>
      <button type="button" class="admin-tab ${state.adminTab === "settings" ? "is-active" : ""}" data-admin-tab="settings">
        الإعدادات
      </button>
    </div>

    ${tabContentHtml}
  `;

  el("adminPlayerSearchInput")?.addEventListener("input", (e) => {
    state.adminPlayersSearch = e.target.value;
    renderAdminDashboard();
    el("adminPlayerSearchInput")?.focus();
  });

  el("adminMatchesFilterSelect")?.addEventListener("change", (e) => {
    state.adminMatchesFilter = e.target.value;
    renderAdminDashboard();
  });

  el("adminSettingsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await adminSaveCommunitySettings({
        adminUid: state.authUser.uid,
        seasonTitle: el("settingSeasonTitle").value,
        announcement: el("settingAnnouncement").value,
        registrationOpen: el("settingRegOpen").checked
      });
      showToast("تم حفظ إعدادات المجتمع بنجاح.");
    } catch (err) {
      showToast(err.message || "تعذر حفظ الإعدادات.", "error");
    }
  });
}

function renderRulesSetupCard() {
  return `
    <div style="text-align:right;max-width:680px;margin:0 auto;padding:1.25rem;border-radius:16px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.35);">
      <strong style="color:#fde68a;display:block;margin-bottom:0.4rem;">يلزم نشر قواعد الأمان الجديدة على مشروع Firebase (mgraphite-studio)</strong>
      <p class="text-sm text-secondary" style="margin:0 0 0.5rem;">
        مشروع Firebase يحظر حالياً الوصول إلى مجموعات <code>chess_*</code> لأن قواعد الأمان المرفوعة حالياً لا تزال تخص الموقع السابق.
      </p>
      <p class="text-xs text-muted" style="margin:0;">
        انشر ملف <code>firestore.rules</code> و<code>firestore.indexes.json</code> الموجودين في المجلد عبر:
        <code dir="ltr">firebase deploy --only firestore</code>
        (تم الحفاظ على جميع قواعد الموقع القديم داخله بالكامل دون تعديل).
      </p>
    </div>
  `;
}

function renderCurrentRoute() {
  renderAuthControls();
  renderSettingsBanner();

  if (state.currentRoute === "home") {
    renderPendingMatchesStrip();
    renderHeroPanel();
    renderCommunityStats();
    renderPodium();
    renderLeaderboard();
  } else if (state.currentRoute === "players") {
    renderPlayersDirectory();
  } else if (state.currentRoute === "history") {
    renderMatchHistory();
  } else if (state.currentRoute === "profile") {
    renderProfileView();
  } else if (state.currentRoute === "admin") {
    renderAdminDashboard();
  }
}

// ============================================================================
// Modal Openers & Handlers
// ============================================================================

function requireSignedInActiveProfile() {
  if (!state.authUser) {
    showToast("يرجى تسجيل الدخول بحساب Google أولاً.", "info");
    return null;
  }
  const profile = getCurrentChessProfile();
  if (!profile) {
    openProfileModal(false);
    showToast("يرجى إكمال ملفك الشخصي أولاً.", "info");
    return null;
  }
  if (profile.status !== "active") {
    showToast("حسابك غير نشط حالياً.", "error");
    return null;
  }
  return profile;
}

function openProfileModal(isEditing = false) {
  if (!state.authUser) return;
  const profile = getCurrentChessProfile();

  el("profileModalTitle").textContent = isEditing
    ? "تعديل ملفك الشخصي"
    : "إعداد ملفك في Chess Community";
  el("profileModalSubtitle").textContent = isEditing
    ? "حدّث بياناتك الظاهرة في جدول الترتيب"
    : "أنشئ ملف شطرنج مستقل للمنافسة داخل المجتمع";
  el("saveProfileBtn").textContent = isEditing ? "حفظ التعديلات" : "حفظ ودخول المجتمع";
  el("cancelProfileModalBtn").classList.toggle("hidden", !isEditing);
  el("closeProfileModalBtn").classList.toggle("hidden", !isEditing);

  const defaultName = profile?.displayName || state.authUser.displayName || "";
  const defaultChess = profile?.chessUsername || "";
  const defaultBio = profile?.bio || "";
  const googlePhoto = state.authUser.photoURL || "";
  const currentPhoto = profile?.photoURL || googlePhoto || AVATAR_PRESETS[0].url;

  el("profileDisplayName").value = defaultName;
  el("profileChessUsername").value = defaultChess;
  el("profileBio").value = defaultBio;
  el("profilePhotoInput").value = currentPhoto.startsWith("http") ? currentPhoto : "";
  el("displayNameError").textContent = "";
  el("chessUsernameError").textContent = "";

  const preview = el("profileAvatarPreview");
  preview.src = sanitizeAvatarUrl(currentPhoto, defaultName);
  preview.dataset.selectedUrl = currentPhoto;

  const presetsEl = el("avatarPresets");
  const allOptions = [
    ...(googlePhoto ? [{ id: "google", label: "صورة Google", url: googlePhoto }] : []),
    ...AVATAR_PRESETS
  ];

  presetsEl.innerHTML = allOptions
    .map(
      (opt) => `
      <button type="button" class="avatar-preset-btn ${opt.url === currentPhoto ? "is-selected" : ""}" data-avatar-url="${escapeHtml(opt.url)}" title="${escapeHtml(opt.label)}">
        <img src="${escapeHtml(opt.url)}" alt="${escapeHtml(opt.label)}" />
      </button>
    `
    )
    .join("");

  presetsEl.querySelectorAll(".avatar-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const url = btn.dataset.avatarUrl;
      preview.src = sanitizeAvatarUrl(url, el("profileDisplayName").value || "لاعب");
      preview.dataset.selectedUrl = url;
      el("profilePhotoInput").value = url.startsWith("http") ? url : "";
      presetsEl.querySelectorAll(".avatar-preset-btn").forEach((b) => b.classList.remove("is-selected"));
      btn.classList.add("is-selected");
    });
  });

  openModal("profileModal");
}

function openReportMatchModal(opponentUid) {
  const me = requireSignedInActiveProfile();
  if (!me) return;
  if (opponentUid === me.uid) {
    showToast("لا يمكنك تسجيل مباراة مع نفسك.", "error");
    return;
  }

  const opponent = state.playersByUid.get(opponentUid);
  if (!opponent || opponent.status !== "active") {
    showToast("هذا اللاعب غير متاح لتسجيل مباريات حالياً.", "error");
    return;
  }

  state.reportOpponentUid = opponentUid;
  state.reportSelectedResult = null;

  el("reportOpponentBanner").innerHTML = `
    ${renderAvatarImg(opponent.photoURL, opponent.displayName, "avatar--md")}
    <div>
      <strong style="display:block;">الخصم: ${escapeHtml(opponent.displayName)}</strong>
      <span class="text-xs text-muted" dir="ltr">@${escapeHtml(opponent.chessUsername)}</span>
    </div>
  `;

  document.querySelectorAll(".result-choice").forEach((c) => c.classList.remove("is-selected"));
  el("reportSummaryBox").classList.add("hidden");
  el("submitReportBtn").disabled = true;

  openModal("reportMatchModal");
}

function openChallengeModal(opponentUid) {
  const me = requireSignedInActiveProfile();
  if (!me) return;
  const opponent = state.playersByUid.get(opponentUid);
  if (!opponent || opponent.status !== "active") {
    showToast("هذا اللاعب غير متاح للتحدي.", "error");
    return;
  }

  state.challengeOpponentUid = opponentUid;
  el("challengeOpponentBanner").innerHTML = `
    ${renderAvatarImg(opponent.photoURL, opponent.displayName, "avatar--md")}
    <div>
      <strong style="display:block;">تحدي: ${escapeHtml(opponent.displayName)}</strong>
      <span class="text-xs text-muted" dir="ltr">@${escapeHtml(opponent.chessUsername)}</span>
    </div>
  `;
  el("challengeNote").value = "";
  openModal("challengeModal");
}

function openRejectMatchModal(matchId) {
  const match = state.matches.find((m) => m.id === matchId);
  if (!match) return;
  state.rejectMatchId = matchId;
  el("rejectMatchSummary").innerHTML = `
    ${renderAvatarImg(match.reporterPhotoURL, match.reporterName, "avatar--sm")}
    <div>
      <strong>${escapeHtml(describeReportedClaim(match))}</strong>
      <div class="text-xs text-muted">${escapeHtml(formatArabicDate(match.createdAt))}</div>
    </div>
  `;
  el("rejectReasonInput").value = "";
  openModal("rejectMatchModal");
}

function openAdminPointsModal(targetUid) {
  const player = state.playersByUid.get(targetUid);
  if (!player) return;
  state.adminPointsTargetUid = targetUid;
  el("adminPointsTargetBanner").innerHTML = `
    ${renderAvatarImg(player.photoURL, player.displayName, "avatar--md")}
    <div>
      <strong>${escapeHtml(player.displayName)}</strong>
      <div class="text-xs text-muted">النقاط الحالية: ${player.points || 0} • ف ${player.wins || 0} / ت ${player.draws || 0} / خ ${player.losses || 0}</div>
    </div>
  `;
  el("adminPointsDelta").value = "";
  el("adminWinsDelta").value = "0";
  el("adminDrawsDelta").value = "0";
  el("adminLossesDelta").value = "0";
  el("adminPointsReason").value = "";
  openModal("adminPointsModal");
}

function openAdminDisputeModal(disputeId) {
  const d = state.disputes.find((item) => item.id === disputeId);
  if (!d) return;
  state.adminDisputeId = disputeId;
  el("adminDisputeSummary").innerHTML = `
    <h4>${escapeHtml(d.reporterName)} ضد ${escapeHtml(d.opponentName)}</h4>
    <p><strong>النتيجة المُبلّغ عنها:</strong> ${escapeHtml(describeReportedClaim(d))}</p>
    <p style="margin-bottom:0;"><strong>سبب الرفض:</strong> "${escapeHtml(d.reason)}"</p>
  `;
  el("adminDisputeDecision").value = "approve_reported";
  el("adminDisputeNote").value = "";
  openModal("adminDisputeModal");
}

// ============================================================================
// Match Confirmation Action Handler
// ============================================================================

async function handleConfirmMatch(matchId) {
  const me = requireSignedInActiveProfile();
  if (!me) return;

  const match = state.matches.find((m) => m.id === matchId);
  if (!match) return;

  const relatedNotifIds = state.notifications
    .filter((n) => n.matchId === matchId && n.type === "match_pending" && !n.handled)
    .map((n) => n.id);

  openConfirmDialog({
    title: "تأكيد نتيجة المباراة",
    message: `هل تؤكد صحة النتيجة (${describeReportedClaim(match)})؟ سيتم تحديث النقاط وترتيب اللاعبين فوراً.`,
    acceptLabel: "تأكيد النتيجة واحتساب النقاط",
    onAccept: async () => {
      try {
        await confirmMatchTransaction({
          matchId,
          opponentUid: me.uid,
          notificationIds: relatedNotifIds
        });
        showToast("تم تأكيد النتيجة وتحديث النقاط والترتيب بنجاح!");
      } catch (err) {
        showToast(err.message || "تعذر تأكيد النتيجة.", "error");
      }
    }
  });
}

// ============================================================================
// Global Event Bindings & Delegation
// ============================================================================

function setupEventListeners() {
  window.addEventListener("hashchange", applyRouteFromHash);

  // Escape closes modals/dropdowns
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeAllModals();
      el("notifDropdown")?.classList.add("hidden");
      el("userDropdown")?.classList.add("hidden");
    }
  });

  // Close dropdowns on outside click
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#notifWrapper")) {
      el("notifDropdown")?.classList.add("hidden");
      el("notifBellBtn")?.setAttribute("aria-expanded", "false");
    }
    if (!e.target.closest("#userMenu")) {
      el("userDropdown")?.classList.add("hidden");
      el("userMenuToggle")?.setAttribute("aria-expanded", "false");
    }
  });

  // Global delegated actions across views & notifications
  document.addEventListener("click", async (e) => {
    const navEl = e.target.closest("[data-nav]");
    if (navEl) {
      e.preventDefault();
      navigateTo(navEl.dataset.nav);
      return;
    }

    const viewProfEl = e.target.closest("[data-view-profile]");
    if (viewProfEl) {
      navigateTo("profile", viewProfEl.dataset.viewProfile);
      return;
    }

    const reportBtn = e.target.closest("[data-report-uid]");
    if (reportBtn) {
      openReportMatchModal(reportBtn.dataset.reportUid);
      return;
    }

    const challengeBtn = e.target.closest("[data-challenge-uid]");
    if (challengeBtn) {
      openChallengeModal(challengeBtn.dataset.challengeUid);
      return;
    }

    const confirmMatchBtn = e.target.closest("[data-confirm-match]");
    if (confirmMatchBtn) {
      handleConfirmMatch(confirmMatchBtn.dataset.confirmMatch);
      return;
    }

    const rejectMatchBtn = e.target.closest("[data-reject-match]");
    if (rejectMatchBtn) {
      if (!requireSignedInActiveProfile()) return;
      openRejectMatchModal(rejectMatchBtn.dataset.rejectMatch);
      return;
    }

    const actionEl = e.target.closest("[data-action]");
    if (actionEl) {
      const act = actionEl.dataset.action;
      if (act === "go-my-profile") {
        if (state.authUser) navigateTo("profile", state.authUser.uid);
      } else if (act === "edit-profile") {
        openProfileModal(true);
      } else if (act === "go-admin") {
        navigateTo("admin");
      }
      return;
    }

    const adminTabBtn = e.target.closest("[data-admin-tab]");
    if (adminTabBtn) {
      state.adminTab = adminTabBtn.dataset.adminTab;
      renderAdminDashboard();
      return;
    }

    const resolveBtn = e.target.closest("[data-admin-resolve-dispute]");
    if (resolveBtn) {
      openAdminDisputeModal(resolveBtn.dataset.adminResolveDispute);
      return;
    }

    const adjustBtn = e.target.closest("[data-admin-adjust-points]");
    if (adjustBtn) {
      openAdminPointsModal(adjustBtn.dataset.adminAdjustPoints);
      return;
    }

    const statusBtn = e.target.closest("[data-admin-status]");
    if (statusBtn) {
      const targetUid = statusBtn.dataset.adminStatus;
      const nextStatus = statusBtn.dataset.nextStatus;
      const player = state.playersByUid.get(targetUid);
      const actionWords = {
        suspended: "تعليق حساب",
        active: "إعادة تفعيل حساب",
        removed: "إزالة من الترتيب"
      };
      openConfirmDialog({
        title: `${actionWords[nextStatus]} ${player?.displayName || ""}`,
        message: "هل أنت متأكد من تنفيذ هذا الإجراء الإداري؟ سيتم تسجيله في سجل التدقيق.",
        danger: nextStatus !== "active",
        onAccept: async () => {
          try {
            await adminUpdatePlayerStatusTransaction({
              targetUid,
              adminUid: state.authUser.uid,
              newStatus: nextStatus
            });
            showToast("تم تحديث حالة اللاعب بنجاح.");
          } catch (err) {
            showToast(err.message || "تعذر تحديث الحالة.", "error");
          }
        }
      });
      return;
    }

    const voidBtn = e.target.closest("[data-admin-void-match]");
    if (voidBtn) {
      const matchId = voidBtn.dataset.adminVoidMatch;
      openConfirmDialog({
        title: "إلغاء مباراة معلقة",
        message: "سيتم إلغاء هذه المباراة المعلقة دون احتساب أي نقاط وفك القفل بين اللاعبين.",
        danger: true,
        onAccept: async () => {
          try {
            await adminVoidPendingMatchTransaction({
              matchId,
              adminUid: state.authUser.uid
            });
            showToast("تم إلغاء المباراة المعلقة.");
          } catch (err) {
            showToast(err.message || "تعذر إلغاء المباراة.", "error");
          }
        }
      });
      return;
    }

    // Clicking an unread non-actionable notification marks it read
    const notifItem = e.target.closest(".notif-item.is-unread");
    if (notifItem && !e.target.closest("button")) {
      markNotificationRead(notifItem.dataset.notifId).catch(() => {});
    }
  });

  // Navbar Buttons
  el("googleSignInBtn")?.addEventListener("click", async () => {
    try {
      await signInWithGoogleAccount();
    } catch (err) {
      if (err?.code === "auth/popup-closed-by-user") return;
      showToast(err.message || "تعذر تسجيل الدخول عبر Google.", "error");
    }
  });

  el("signOutBtn")?.addEventListener("click", async () => {
    await signOutAccount();
    showToast("تم تسجيل الخروج بنجاح.", "info");
    navigateTo("home");
  });

  el("userMenuToggle")?.addEventListener("click", () => {
    const dd = el("userDropdown");
    const open = dd.classList.toggle("hidden");
    el("userMenuToggle").setAttribute("aria-expanded", String(!open));
  });

  el("notifBellBtn")?.addEventListener("click", () => {
    const dd = el("notifDropdown");
    const open = dd.classList.toggle("hidden");
    el("notifBellBtn").setAttribute("aria-expanded", String(!open));
    if (!open) refreshPushStatusBar();
  });

  el("markAllReadBtn")?.addEventListener("click", async () => {
    try {
      await markAllNotificationsRead(state.notifications);
      showToast("تم تحديد جميع الإشعارات كمقروءة.");
    } catch (err) {
      showToast("تعذر تحديث الإشعارات.", "error");
    }
  });

  el("enablePushBtn")?.addEventListener("click", async () => {
    if (!state.authUser) return;
    try {
      const res = await enableBrowserPushNotifications(state.authUser.uid, (payload) => {
        showToast(payload?.notification?.body || "لديك إشعار جديد", "info");
      });
      if (res.ok) {
        showToast("تم تفعيل إشعارات المتصفح بنجاح!");
        refreshPushStatusBar();
      } else {
        showToast(res.reason, "info", 5500);
      }
    } catch (err) {
      showToast("تعذر تفعيل إشعارات المتصفح حالياً.", "info");
    }
  });

  el("mobileMenuBtn")?.addEventListener("click", () => {
    const nav = el("mobileNav");
    const isHidden = nav.classList.toggle("hidden");
    el("mobileMenuBtn").setAttribute("aria-expanded", String(!isHidden));
  });

  el("heroScrollLeaderboardBtn")?.addEventListener("click", () => {
    el("leaderboardSection")?.scrollIntoView({ behavior: "smooth" });
  });

  // Search & Filters
  el("leaderboardSearchInput")?.addEventListener("input", (e) => {
    state.leaderboardSearch = e.target.value;
    renderLeaderboard();
  });

  el("playersSearchInput")?.addEventListener("input", (e) => {
    state.playersSearch = e.target.value;
    renderPlayersDirectory();
  });

  el("playersSortSelect")?.addEventListener("change", (e) => {
    state.playersSort = e.target.value;
    renderPlayersDirectory();
  });

  el("historyScopeSwitch")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".scope-btn");
    if (!btn) return;
    state.historyScope = btn.dataset.scope;
    renderMatchHistory();
  });

  el("historyFilterPills")?.addEventListener("click", (e) => {
    const pill = e.target.closest(".filter-pill");
    if (!pill) return;
    state.historyFilter = pill.dataset.filter;
    renderMatchHistory();
  });

  // Profile Form Submit
  el("profilePhotoInput")?.addEventListener("input", (e) => {
    const val = e.target.value.trim();
    if (val.startsWith("http")) {
      el("profileAvatarPreview").src = val;
      el("profileAvatarPreview").dataset.selectedUrl = val;
    }
  });

  el("profileForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.authUser) return;

    const btn = el("saveProfileBtn");
    const chosenUrl =
      el("profilePhotoInput").value.trim() ||
      el("profileAvatarPreview").dataset.selectedUrl ||
      state.authUser.photoURL ||
      "";

    const check = validateChessProfile({
      displayName: el("profileDisplayName").value,
      chessUsername: el("profileChessUsername").value,
      bio: el("profileBio").value,
      photoURL: chosenUrl
    });

    el("displayNameError").textContent = check.errors.displayName || "";
    el("chessUsernameError").textContent = check.errors.chessUsername || "";
    if (!check.valid) return;

    btn.disabled = true;
    try {
      const existing = Boolean(getCurrentChessProfile());
      await saveChessProfile(state.authUser, check.cleaned, existing);
      closeModal("profileModal");
      showToast(existing ? "تم تحديث ملفك الشخصي." : "مرحباً بك في Chess Community!");
    } catch (err) {
      showToast(err.message || "تعذر حفظ الملف الشخصي.", "error");
    } finally {
      btn.disabled = false;
    }
  });

  el("closeProfileModalBtn")?.addEventListener("click", () => closeModal("profileModal"));
  el("cancelProfileModalBtn")?.addEventListener("click", () => closeModal("profileModal"));

  // Report Match Modal Controls
  document.querySelectorAll(".result-choice").forEach((choice) => {
    choice.addEventListener("click", () => {
      document.querySelectorAll(".result-choice").forEach((c) => c.classList.remove("is-selected"));
      choice.classList.add("is-selected");
      state.reportSelectedResult = choice.dataset.result;

      const opp = state.playersByUid.get(state.reportOpponentUid);
      const summaryMap = {
        reporter_win: `أنت تبلّغ عن فوزك على ${opp?.displayName || "الخصم"} (ستحصل على +2 نقطة، ويحصل الخصم على 0 نقطة بعد التأكيد).`,
        draw: `أنت تبلّغ عن تعادلك مع ${opp?.displayName || "الخصم"} (سيحصل كل منكما على +1 نقطة بعد التأكيد).`,
        reporter_loss: `أنت تبلّغ عن خسارتك أمام ${opp?.displayName || "الخصم"} (ستحصل على 0 نقطة، ويحصل الخصم على +2 نقطة بعد التأكيد).`
      };

      el("reportSummaryText").textContent = summaryMap[state.reportSelectedResult] || "";
      el("reportSummaryBox").classList.remove("hidden");
      el("submitReportBtn").disabled = false;
    });
  });

  el("submitReportBtn")?.addEventListener("click", async () => {
    const me = requireSignedInActiveProfile();
    if (!me || !state.reportOpponentUid || !state.reportSelectedResult) return;

    const btn = el("submitReportBtn");
    btn.disabled = true;
    try {
      await reportMatchTransaction({
        reporterUid: me.uid,
        opponentUid: state.reportOpponentUid,
        reportedResult: state.reportSelectedResult
      });
      closeModal("reportMatchModal");
      showToast("تم إرسال نتيجة المباراة للخصم بانتظار تأكيده!");
    } catch (err) {
      showToast(err.message || "تعذر إرسال النتيجة.", "error");
      btn.disabled = false;
    }
  });

  el("closeReportModalBtn")?.addEventListener("click", () => closeModal("reportMatchModal"));
  el("cancelReportModalBtn")?.addEventListener("click", () => closeModal("reportMatchModal"));

  // Challenge Modal Controls
  el("challengeForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const me = requireSignedInActiveProfile();
    if (!me || !state.challengeOpponentUid) return;
    const opp = state.playersByUid.get(state.challengeOpponentUid);
    const btn = el("sendChallengeBtn");
    btn.disabled = true;
    try {
      await sendChallengeNotification({
        sender: me,
        opponent: opp,
        timeControl: el("challengeTimeControl").value,
        note: el("challengeNote").value
      });
      closeModal("challengeModal");
      showToast(`تم إرسال التحدي إلى ${opp.displayName}!`);
    } catch (err) {
      showToast(err.message || "تعذر إرسال التحدي.", "error");
    } finally {
      btn.disabled = false;
    }
  });

  el("closeChallengeModalBtn")?.addEventListener("click", () => closeModal("challengeModal"));
  el("cancelChallengeModalBtn")?.addEventListener("click", () => closeModal("challengeModal"));

  // Reject Match Modal Controls
  el("quickRejectReasons")?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-reason]");
    if (!chip) return;
    el("rejectReasonInput").value = chip.dataset.reason;
  });

  el("rejectMatchForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const me = requireSignedInActiveProfile();
    if (!me || !state.rejectMatchId) return;

    const reason = el("rejectReasonInput").value.trim();
    const relatedNotifIds = state.notifications
      .filter((n) => n.matchId === state.rejectMatchId && n.type === "match_pending" && !n.handled)
      .map((n) => n.id);

    const btn = el("confirmRejectBtn");
    btn.disabled = true;
    try {
      await rejectMatchTransaction({
        matchId: state.rejectMatchId,
        opponentUid: me.uid,
        reason,
        notificationIds: relatedNotifIds
      });
      closeModal("rejectMatchModal");
      showToast("تم رفض النتيجة وإحالتها إلى مراجعة الإدارة.", "info");
    } catch (err) {
      showToast(err.message || "تعذر رفض النتيجة.", "error");
    } finally {
      btn.disabled = false;
    }
  });

  el("closeRejectModalBtn")?.addEventListener("click", () => closeModal("rejectMatchModal"));
  el("cancelRejectModalBtn")?.addEventListener("click", () => closeModal("rejectMatchModal"));

  // Admin Adjust Points Form
  el("adminPointsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.isAdmin || !state.adminPointsTargetUid) return;
    const btn = el("saveAdminPointsBtn");
    btn.disabled = true;
    try {
      await adminAdjustPointsTransaction({
        targetUid: state.adminPointsTargetUid,
        adminUid: state.authUser.uid,
        pointsDelta: parseInt(el("adminPointsDelta").value || "0", 10),
        winsDelta: parseInt(el("adminWinsDelta").value || "0", 10),
        drawsDelta: parseInt(el("adminDrawsDelta").value || "0", 10),
        lossesDelta: parseInt(el("adminLossesDelta").value || "0", 10),
        reason: el("adminPointsReason").value
      });
      closeModal("adminPointsModal");
      showToast("تم تعديل النقاط وحفظ سجل التدقيق بنجاح.");
    } catch (err) {
      showToast(err.message || "تعذر تعديل النقاط.", "error");
    } finally {
      btn.disabled = false;
    }
  });

  el("closeAdminPointsBtn")?.addEventListener("click", () => closeModal("adminPointsModal"));
  el("cancelAdminPointsBtn")?.addEventListener("click", () => closeModal("adminPointsModal"));

  // Admin Dispute Form
  el("adminDisputeForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.isAdmin || !state.adminDisputeId) return;
    const btn = el("saveAdminDisputeBtn");
    btn.disabled = true;
    try {
      await adminResolveDisputeTransaction({
        disputeId: state.adminDisputeId,
        adminUid: state.authUser.uid,
        decision: el("adminDisputeDecision").value,
        resolutionNote: el("adminDisputeNote").value
      });
      closeModal("adminDisputeModal");
      showToast("تم حسم النزاع وتحديث الإحصائيات بنجاح.");
    } catch (err) {
      showToast(err.message || "تعذر حسم النزاع.", "error");
    } finally {
      btn.disabled = false;
    }
  });

  el("closeAdminDisputeBtn")?.addEventListener("click", () => closeModal("adminDisputeModal"));
  el("cancelAdminDisputeBtn")?.addEventListener("click", () => closeModal("adminDisputeModal"));

  // Confirm Dialog Controls
  el("confirmModalAcceptBtn")?.addEventListener("click", async () => {
    const cb = state.confirmCallback;
    closeModal("confirmModal");
    state.confirmCallback = null;
    if (cb) await cb();
  });
  el("closeConfirmModalBtn")?.addEventListener("click", () => closeModal("confirmModal"));
  el("confirmModalCancelBtn")?.addEventListener("click", () => closeModal("confirmModal"));
}

// ============================================================================
// Bootstrap Firestore Listeners & Auth
// ============================================================================

function handleFirestoreListenerError(err) {
  console.error("Firestore error:", err);
  if (err?.code === "permission-denied") {
    state.firestorePermissionError = true;
    state.playersLoaded = true;
    state.matchesLoaded = true;
    renderCurrentRoute();
  }
}

function initApp() {
  setupEventListeners();
  checkGoogleRedirectResult();

  subscribeCommunitySettings(
    (settings) => {
      state.settings = settings;
      renderSettingsBanner();
    },
    (err) => console.warn("Settings read notice:", err?.code)
  );

  subscribePlayers(
    (players) => {
      state.firestorePermissionError = false;
      state.playersRaw = players;
      state.playersByUid = new Map(players.map((p) => [p.uid, p]));
      const activePlayers = players.filter((p) => p.status === "active");
      state.playersSorted = sortPlayersLeaderboard(activePlayers);
      state.playersLoaded = true;

      // Prompt first-time Google user to create their independent Chess profile
      if (state.authReady && state.authUser && !state.playersByUid.has(state.authUser.uid)) {
        if (el("profileModal").classList.contains("hidden")) {
          openProfileModal(false);
        }
      }

      renderCurrentRoute();
    },
    handleFirestoreListenerError
  );

  subscribeMatches(
    (matches) => {
      state.matches = matches;
      state.matchesLoaded = true;
      renderCurrentRoute();
    },
    handleFirestoreListenerError
  );

  subscribeAuth((user) => {
    state.authUser = user;
    state.authReady = true;
    state.isAdmin = Boolean(user && isAdminEmail(user.email));

    if (unsubUserNotifs) {
      unsubUserNotifs();
      unsubUserNotifs = null;
    }
    if (unsubAdminDisputes) {
      unsubAdminDisputes();
      unsubAdminDisputes = null;
    }
    if (unsubAdminAudit) {
      unsubAdminAudit();
      unsubAdminAudit = null;
    }

    if (user) {
      if (state.playersLoaded && !state.playersByUid.has(user.uid)) {
        openProfileModal(false);
      }

      unsubUserNotifs = subscribeUserNotifications(
        user.uid,
        state.isAdmin,
        (notifs) => {
          state.notifications = notifs;
          renderNotifications();
        },
        (err) => console.warn("Notifications listener:", err?.code)
      );

      if (state.isAdmin) {
        unsubAdminDisputes = subscribeAdminDisputes(
          (disputes) => {
            state.disputes = disputes;
            const openCount = disputes.filter((d) => d.status === "open").length;
            const badge = el("adminDisputeBadge");
            badge.textContent = String(openCount);
            badge.classList.toggle("hidden", openCount === 0);
            if (state.currentRoute === "admin") renderAdminDashboard();
          },
          (err) => console.warn("Admin disputes listener:", err?.code)
        );

        unsubAdminAudit = subscribeAdminAuditLogs(
          (logs) => {
            state.auditLogs = logs;
            if (state.currentRoute === "admin") renderAdminDashboard();
          },
          (err) => console.warn("Admin audit listener:", err?.code)
        );
      }
    } else {
      state.notifications = [];
      state.disputes = [];
      state.auditLogs = [];
      renderNotifications();
    }

    applyRouteFromHash();
  });

  applyRouteFromHash();
}

initApp();
