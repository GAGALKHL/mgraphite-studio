// js/chess-helpers.js
// Pure utility functions for Chess Community (ranking, deltas, validation, escaping, SVG avatars)

export const AVATAR_PRESETS = [
  {
    id: "king-gold",
    label: "الملك الذهبي",
    url: "data:image/svg+xml;utf8," + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#13261d"/><stop offset="100%" stop-color="#080d0b"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fde68a"/><stop offset="100%" stop-color="#d4af37"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#bg)"/><path d="M56 18h8v8h8v8h-8v7c9 3 15 11 15 21 0 9-5 16-12 20l4 14H49l4-14c-7-4-12-11-12-20 0-10 6-18 15-21v-7h-8v-8h8v-8zm-14 82h36v8H42v-8z" fill="url(#g)"/></svg>`
    )
  },
  {
    id: "knight-emerald",
    label: "الحصان الزمردي",
    url: "data:image/svg+xml;utf8," + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0b1f18"/><stop offset="100%" stop-color="#060b09"/></linearGradient><linearGradient id="e" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#34d399"/><stop offset="100%" stop-color="#059669"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#bg)"/><path d="M40 94l6-22c-8-4-12-12-10-21 2-12 14-24 30-28l4-7 10 9c8 8 11 20 8 34-2 9-7 16-14 21l4 14H40zm-3 6h46v8H37v-8z" fill="url(#e)"/></svg>`
    )
  },
  {
    id: "queen-royal",
    label: "الملكة الملكية",
    url: "data:image/svg+xml;utf8," + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#121820"/><path d="M26 42l16 18 18-24 18 24 16-18-8 42H34L26 42zm8 48h52v10H34V90z" fill="#fde68a"/><circle cx="26" cy="36" r="5" fill="#10b981"/><circle cx="60" cy="28" r="6" fill="#d4af37"/><circle cx="94" cy="36" r="5" fill="#10b981"/></svg>`
    )
  },
  {
    id: "rook-obsidian",
    label: "القلعة الحصينة",
    url: "data:image/svg+xml;utf8," + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#101815"/><path d="M36 28h10v10h9V28h10v10h9V28h10v20l-7 8v32H43V56l-7-8V28zm-2 66h52v10H34V94z" fill="#34d399" stroke="#d4af37" stroke-width="2"/></svg>`
    )
  },
  {
    id: "bishop-crown",
    label: "الفيل الاستراتيجي",
    url: "data:image/svg+xml;utf8," + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#151510"/><path d="M60 20c8 7 15 17 15 29 0 9-4 17-10 22l11 20H44l11-20c-6-5-10-13-10-22 0-12 7-22 15-29zm-20 76h40v9H40v-9z" fill="#d4af37"/><path d="M53 43l14 14" stroke="#151510" stroke-width="4" stroke-linecap="round"/></svg>`
    )
  },
  {
    id: "pawn-rising",
    label: "البيدق الصاعد",
    url: "data:image/svg+xml;utf8," + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="#0d1714"/><circle cx="60" cy="36" r="13" fill="#10b981"/><path d="M46 53h28l-6 18 11 21H41l11-21-6-18zm-10 43h48v9H36v-9z" fill="#e2e8f0"/></svg>`
    )
  }
];

export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function createInitialsAvatar(name = "لاعب") {
  const clean = (name || "ش").trim();
  const ch = Array.from(clean)[0] || "ش";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#10b981"/><stop offset="100%" stop-color="#064e3b"/></linearGradient></defs><rect width="100" height="100" rx="50" fill="url(#g)"/><text x="50" y="61" text-anchor="middle" fill="#fde68a" font-family="Cairo, Arial, sans-serif" font-size="42" font-weight="800">${escapeHtml(ch)}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

export function sanitizeAvatarUrl(url, displayName = "لاعب") {
  if (typeof url === "string") {
    const trimmed = url.trim();
    if (
      trimmed.startsWith("https://") ||
      trimmed.startsWith("http://") ||
      trimmed.startsWith("data:image/svg+xml") ||
      trimmed.startsWith("data:image/png") ||
      trimmed.startsWith("data:image/jpeg") ||
      trimmed.startsWith("data:image/webp")
    ) {
      return trimmed;
    }
  }
  return createInitialsAvatar(displayName);
}

export function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === "number") return ts;
  return 0;
}

export function formatArabicDate(ts) {
  const ms = toMillis(ts);
  if (!ms) return "الآن";
  try {
    return new Intl.DateTimeFormat("ar-MA", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString("ar");
  }
}

export function formatRelativeTime(ts) {
  const ms = toMillis(ts);
  if (!ms) return "الآن";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "منذ لحظات";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} دقيقة`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} ساعة`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `منذ ${diffDays} يوم`;
  return formatArabicDate(ms);
}

export function computeWinRate(player) {
  const total = Number(player?.totalMatches || 0);
  const wins = Number(player?.wins || 0);
  if (total <= 0) return 0;
  return Math.round((wins / total) * 100);
}

/**
 * Deterministic leaderboard ranking:
 * 1. Total points (descending)
 * 2. Wins (descending)
 * 3. Draws (descending)
 * 4. Fewer matches played for equal record (ascending)
 * 5. Earlier join date (ascending)
 * 6. UID lexicographic tie-breaker
 */
export function sortPlayersLeaderboard(players) {
  return [...players].sort((a, b) => {
    const ptsDiff = (b.points || 0) - (a.points || 0);
    if (ptsDiff !== 0) return ptsDiff;

    const winsDiff = (b.wins || 0) - (a.wins || 0);
    if (winsDiff !== 0) return winsDiff;

    const drawsDiff = (b.draws || 0) - (a.draws || 0);
    if (drawsDiff !== 0) return drawsDiff;

    const matchesDiff = (a.totalMatches || 0) - (b.totalMatches || 0);
    if (matchesDiff !== 0) return matchesDiff;

    const createdDiff = toMillis(a.createdAt) - toMillis(b.createdAt);
    if (createdDiff !== 0) return createdDiff;

    return String(a.uid || "").localeCompare(String(b.uid || ""));
  });
}

export function getMatchDeltas(reportedResult) {
  switch (reportedResult) {
    case "reporter_win":
      return {
        reporterPoints: 2,
        opponentPoints: 0,
        reporterW: 1,
        reporterD: 0,
        reporterL: 0,
        opponentW: 0,
        opponentD: 0,
        opponentL: 1
      };
    case "draw":
      return {
        reporterPoints: 1,
        opponentPoints: 1,
        reporterW: 0,
        reporterD: 1,
        reporterL: 0,
        opponentW: 0,
        opponentD: 1,
        opponentL: 0
      };
    case "reporter_loss":
      return {
        reporterPoints: 0,
        opponentPoints: 2,
        reporterW: 0,
        reporterD: 0,
        reporterL: 1,
        opponentW: 1,
        opponentD: 0,
        opponentL: 0
      };
    default:
      throw new Error("نتيجة مباراة غير صالحة");
  }
}

export function buildPendingMatchMessage(reporterName, reportedResult) {
  const safeName = reporterName || "أحد اللاعبين";
  if (reportedResult === "reporter_win") {
    return `${safeName} يقول إنه لعب معك مباراة وفاز عليك. هل تؤكد النتيجة؟`;
  }
  if (reportedResult === "draw") {
    return `${safeName} يقول إنه لعب معك مباراة وانتهت بالتعادل. هل تؤكد النتيجة؟`;
  }
  return `${safeName} يقول إنه لعب معك مباراة وخسر أمامك (أي أنك فزت عليه). هل تؤكد النتيجة؟`;
}

export function describeResultForViewer(match, viewerUid) {
  const result = match.finalResult || match.reportedResult;
  const isReporter = match.reporterUid === viewerUid;
  const isOpponent = match.opponentUid === viewerUid;

  if (match.status === "voided") {
    return { label: "مباراة ملغاة", short: "ملغاة", outcome: "voided", pointsEarned: 0 };
  }

  if (result === "draw") {
    return {
      label: "تعادل",
      short: "تعادل",
      outcome: "draw",
      pointsEarned: match.status === "confirmed" ? 1 : 0
    };
  }

  if (isReporter) {
    const won = result === "reporter_win";
    return {
      label: won ? "فوز" : "خسارة",
      short: won ? "فزت" : "خسرت",
      outcome: won ? "win" : "loss",
      pointsEarned: match.status === "confirmed" ? (won ? 2 : 0) : 0
    };
  }

  if (isOpponent) {
    const won = result === "reporter_loss";
    return {
      label: won ? "فوز" : "خسارة",
      short: won ? "فزت" : "خسرت",
      outcome: won ? "win" : "loss",
      pointsEarned: match.status === "confirmed" ? (won ? 2 : 0) : 0
    };
  }

  // Neutral community perspective
  const winnerName =
    result === "reporter_win" ? match.reporterName : match.opponentName;
  return {
    label: `فاز ${winnerName || "اللاعب"}`,
    short: `فوز ${winnerName || ""}`,
    outcome: "neutral",
    pointsEarned: 2
  };
}

export function describeReportedClaim(match) {
  const rep = match.reporterName || "المبلّغ";
  const opp = match.opponentName || "الخصم";
  if (match.reportedResult === "reporter_win") return `فوز ${rep} على ${opp}`;
  if (match.reportedResult === "draw") return `تعادل بين ${rep} و${opp}`;
  return `فوز ${opp} على ${rep}`;
}

export function validateChessProfile({ displayName, chessUsername, bio, photoURL }) {
  const errors = {};
  const cleanName = (displayName || "").trim();
  const cleanUsername = (chessUsername || "").trim();
  const cleanBio = (bio || "").trim();
  const cleanPhoto = (photoURL || "").trim();

  if (cleanName.length < 2 || cleanName.length > 50) {
    errors.displayName = "يجب أن يكون الاسم بين حرفين و50 حرفاً.";
  }

  if (!/^[a-zA-Z0-9_-]{3,30}$/.test(cleanUsername)) {
    errors.chessUsername = "اسم مستخدم Chess.com يجب أن يتكون من 3 إلى 30 حرفاً (أحرف إنجليزية أو أرقام أو _ أو - بدون مسافات).";
  }

  if (cleanPhoto && !/^https?:\/\/.+/i.test(cleanPhoto) && !cleanPhoto.startsWith("data:image/")) {
    errors.photoURL = "يرجى إدخال رابط صورة صالح يبدأ بـ https:// أو اختيار صورة من القائمة.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    cleaned: {
      displayName: cleanName,
      chessUsername: cleanUsername,
      bio: cleanBio.slice(0, 120),
      photoURL: cleanPhoto
    }
  };
}

export function makePairKey(uidA, uidB) {
  return [uidA, uidB].sort().join("_");
}
