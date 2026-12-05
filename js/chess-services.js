// js/chess-services.js
// Atomic Firestore operations, auth helpers, and optional FCM push notifications.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  arrayUnion
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getMessaging,
  getToken,
  onMessage,
  isSupported as isMessagingSupported
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";

import { firebaseConfig, COLLECTIONS, ADMIN_EMAIL, FCM_VAPID_KEY } from "../firebase-config.js";
import {
  getMatchDeltas,
  buildPendingMatchMessage,
  makePairKey,
  sanitizeAvatarUrl
} from "./chess-helpers.js";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export function isAdminEmail(email) {
  return Boolean(email && email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
}

export async function signInWithGoogleAccount() {
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    if (
      err?.code === "auth/popup-blocked" ||
      err?.code === "auth/operation-not-supported-in-this-environment"
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function checkGoogleRedirectResult() {
  try {
    return await getRedirectResult(auth);
  } catch (err) {
    console.warn("Google redirect check:", err?.message || err);
    return null;
  }
}

export async function signOutAccount() {
  await signOut(auth);
}

export function subscribeAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

/**
 * Subscribe to all registered Chess Community players (realtime leaderboard).
 */
export function subscribePlayers(onData, onError) {
  const ref = collection(db, COLLECTIONS.USERS);
  return onSnapshot(
    ref,
    (snap) => {
      const list = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      onData(list);
    },
    onError
  );
}

/**
 * Subscribe to matches (latest 200 matches for community history, pending strip & stats).
 */
export function subscribeMatches(onData, onError) {
  const q = query(
    collection(db, COLLECTIONS.MATCHES),
    orderBy("createdAt", "desc"),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(list);
    },
    onError
  );
}

/**
 * Subscribe to notifications for a specific user (and admin notifications if admin).
 */
export function subscribeUserNotifications(uid, isAdmin, onData, onError) {
  let personalNotifs = [];
  let adminNotifs = [];

  const emitMerged = () => {
    const map = new Map();
    for (const item of [...personalNotifs, ...adminNotifs]) {
      map.set(item.id, item);
    }
    const merged = Array.from(map.values()).sort((a, b) => {
      const aMs = a.createdAt?.toMillis?.() || a.createdAt?.seconds * 1000 || Date.now();
      const bMs = b.createdAt?.toMillis?.() || b.createdAt?.seconds * 1000 || Date.now();
      return bMs - aMs;
    });
    onData(merged);
  };

  let unsubPersonal = () => {};
  const listenPersonal = (useOrderBy) => {
    const q = useOrderBy
      ? query(
          collection(db, COLLECTIONS.NOTIFICATIONS),
          where("recipientUid", "==", uid),
          orderBy("createdAt", "desc"),
          limit(60)
        )
      : query(
          collection(db, COLLECTIONS.NOTIFICATIONS),
          where("recipientUid", "==", uid),
          limit(60)
        );

    unsubPersonal = onSnapshot(
      q,
      (snap) => {
        personalNotifs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        emitMerged();
      },
      (err) => {
        if (useOrderBy && err?.code === "failed-precondition") {
          unsubPersonal();
          listenPersonal(false);
          return;
        }
        if (onError) onError(err);
      }
    );
  };
  listenPersonal(true);

  let unsubAdmin = () => {};
  if (isAdmin) {
    const listenAdmin = (useOrderBy) => {
      const q = useOrderBy
        ? query(
            collection(db, COLLECTIONS.NOTIFICATIONS),
            where("targetRole", "==", "admin"),
            orderBy("createdAt", "desc"),
            limit(50)
          )
        : query(
            collection(db, COLLECTIONS.NOTIFICATIONS),
            where("targetRole", "==", "admin"),
            limit(50)
          );

      unsubAdmin = onSnapshot(
        q,
        (snap) => {
          adminNotifs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          emitMerged();
        },
        (err) => {
          if (useOrderBy && err?.code === "failed-precondition") {
            unsubAdmin();
            listenAdmin(false);
            return;
          }
          if (onError) onError(err);
        }
      );
    };
    listenAdmin(true);
  }

  return () => {
    unsubPersonal();
    unsubAdmin();
  };
}

export function subscribeCommunitySettings(onData, onError) {
  const ref = doc(db, COLLECTIONS.SETTINGS, "community");
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? snap.data() : {
        seasonTitle: "الموسم التنافسي النشط",
        announcement: "",
        registrationOpen: true
      });
    },
    onError
  );
}

export function subscribeAdminDisputes(onData, onError) {
  const q = query(
    collection(db, COLLECTIONS.DISPUTES),
    orderBy("createdAt", "desc"),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}

export function subscribeAdminAuditLogs(onData, onError) {
  const q = query(
    collection(db, COLLECTIONS.AUDIT_LOGS),
    orderBy("createdAt", "desc"),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}

/**
 * Create new independent chess profile on first login or update editable fields.
 */
export async function saveChessProfile(user, cleanedData, isExistingProfile) {
  const userRef = doc(db, COLLECTIONS.USERS, user.uid);
  const photo = sanitizeAvatarUrl(cleanedData.photoURL || user.photoURL, cleanedData.displayName);

  // Check duplicate Chess.com username (friendly warning/guard)
  const existingUsersSnap = await getDocs(
    query(
      collection(db, COLLECTIONS.USERS),
      where("chessUsernameLower", "==", cleanedData.chessUsername.toLowerCase()),
      limit(2)
    )
  );
  const conflict = existingUsersSnap.docs.find((d) => d.id !== user.uid);
  if (conflict) {
    throw new Error("اسم المستخدم في Chess.com مسجل بالفعل للاعب آخر في المجتمع.");
  }

  if (!isExistingProfile) {
    await setDoc(userRef, {
      uid: user.uid,
      email: user.email || "",
      displayName: cleanedData.displayName,
      chessUsername: cleanedData.chessUsername,
      chessUsernameLower: cleanedData.chessUsername.toLowerCase(),
      photoURL: photo,
      bio: cleanedData.bio || "",
      points: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      totalMatches: 0,
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } else {
    await updateDoc(userRef, {
      displayName: cleanedData.displayName,
      chessUsername: cleanedData.chessUsername,
      chessUsernameLower: cleanedData.chessUsername.toLowerCase(),
      photoURL: photo,
      bio: cleanedData.bio || "",
      updatedAt: serverTimestamp()
    });
  }
}

/**
 * Report a match inside an atomic transaction.
 * Does NOT award points yet; creates pending match, pair lock, and opponent notification.
 */
export async function reportMatchTransaction({ reporterUid, opponentUid, reportedResult }) {
  if (!reporterUid || !opponentUid) throw new Error("بيانات اللاعبين غير مكتملة.");
  if (reporterUid === opponentUid) throw new Error("لا يمكنك تسجيل مباراة ضد نفسك.");

  const pairKey = makePairKey(reporterUid, opponentUid);
  const pairRef = doc(db, COLLECTIONS.PENDING_PAIRS, pairKey);
  const reporterRef = doc(db, COLLECTIONS.USERS, reporterUid);
  const opponentRef = doc(db, COLLECTIONS.USERS, opponentUid);
  const newMatchRef = doc(collection(db, COLLECTIONS.MATCHES));
  const notifRef = doc(collection(db, COLLECTIONS.NOTIFICATIONS));

  await runTransaction(db, async (tx) => {
    const [pairSnap, reporterSnap, opponentSnap] = await Promise.all([
      tx.get(pairRef),
      tx.get(reporterRef),
      tx.get(opponentRef)
    ]);

    if (!reporterSnap.exists() || reporterSnap.data().status !== "active") {
      throw new Error("يجب أن يكون حسابك نشطاً لتسجيل مباراة.");
    }
    if (!opponentSnap.exists() || opponentSnap.data().status !== "active") {
      throw new Error("حساب الخصم غير متاح أو معلّق حالياً.");
    }

    if (pairSnap.exists() && pairSnap.data().status === "pending") {
      const existingMatchId = pairSnap.data().activeMatchId;
      if (existingMatchId) {
        const existingMatchSnap = await tx.get(doc(db, COLLECTIONS.MATCHES, existingMatchId));
        if (existingMatchSnap.exists() && existingMatchSnap.data().status === "pending") {
          throw new Error("توجد بالفعل مباراة بانتظار التأكيد بينكما. يرجى انتظار رد الخصم أولاً.");
        }
      }
    }

    const reporter = reporterSnap.data();
    const opponent = opponentSnap.data();

    tx.set(newMatchRef, {
      reporterUid,
      opponentUid,
      reporterName: reporter.displayName,
      reporterChessUsername: reporter.chessUsername,
      reporterPhotoURL: reporter.photoURL || "",
      opponentName: opponent.displayName,
      opponentChessUsername: opponent.chessUsername,
      opponentPhotoURL: opponent.photoURL || "",
      reportedResult,
      status: "pending",
      createdAt: serverTimestamp(),
      confirmedAt: null,
      resolvedBy: null
    });

    tx.set(pairRef, {
      participants: [reporterUid, opponentUid].sort(),
      status: "pending",
      activeMatchId: newMatchRef.id,
      updatedAt: serverTimestamp()
    });

    tx.set(notifRef, {
      recipientUid: opponentUid,
      senderUid: reporterUid,
      senderName: reporter.displayName,
      type: "match_pending",
      title: "تأكيد نتيجة مباراة",
      message: buildPendingMatchMessage(reporter.displayName, reportedResult),
      matchId: newMatchRef.id,
      reportedResult,
      isRead: false,
      handled: false,
      createdAt: serverTimestamp()
    });
  });

  return newMatchRef.id;
}

/**
 * Opponent confirms a pending match atomically.
 * Updates match, awards points/stats to both players, writes audit log, handles notification & notifies reporter.
 */
export async function confirmMatchTransaction({ matchId, opponentUid, notificationIds = [] }) {
  const matchRef = doc(db, COLLECTIONS.MATCHES, matchId);
  const auditRef = doc(db, COLLECTIONS.AUDIT_LOGS, `match_${matchId}`);
  const reporterNotifRef = doc(collection(db, COLLECTIONS.NOTIFICATIONS));

  await runTransaction(db, async (tx) => {
    const matchSnap = await tx.get(matchRef);
    if (!matchSnap.exists()) throw new Error("المباراة غير موجودة.");

    const match = matchSnap.data();
    if (match.status !== "pending") {
      throw new Error("تمت معالجة هذه المباراة مسبقاً ولا يمكن تأكيدها مرتين.");
    }
    if (match.opponentUid !== opponentUid) {
      throw new Error("فقط الخصم المُبلّغ ضده يمكنه تأكيد النتيجة.");
    }

    const reporterRef = doc(db, COLLECTIONS.USERS, match.reporterUid);
    const opponentRef = doc(db, COLLECTIONS.USERS, match.opponentUid);
    const pairRef = doc(db, COLLECTIONS.PENDING_PAIRS, makePairKey(match.reporterUid, match.opponentUid));

    const [reporterSnap, opponentSnap, pairSnap] = await Promise.all([
      tx.get(reporterRef),
      tx.get(opponentRef),
      tx.get(pairRef)
    ]);

    if (!reporterSnap.exists() || !opponentSnap.exists()) {
      throw new Error("تعذر العثور على ملف أحد اللاعبين.");
    }
    if (opponentSnap.data().status !== "active") {
      throw new Error("حسابك غير نشط لتأكيد المباراة.");
    }

    const reporter = reporterSnap.data();
    const opponent = opponentSnap.data();
    const deltas = getMatchDeltas(match.reportedResult);

    tx.update(matchRef, {
      status: "confirmed",
      confirmedAt: serverTimestamp(),
      resolvedBy: opponentUid
    });

    tx.update(reporterRef, {
      points: (reporter.points || 0) + deltas.reporterPoints,
      wins: (reporter.wins || 0) + deltas.reporterW,
      draws: (reporter.draws || 0) + deltas.reporterD,
      losses: (reporter.losses || 0) + deltas.reporterL,
      totalMatches: (reporter.totalMatches || 0) + 1,
      lastMatchEventId: matchId,
      updatedAt: serverTimestamp()
    });

    tx.update(opponentRef, {
      points: (opponent.points || 0) + deltas.opponentPoints,
      wins: (opponent.wins || 0) + deltas.opponentW,
      draws: (opponent.draws || 0) + deltas.opponentD,
      losses: (opponent.losses || 0) + deltas.opponentL,
      totalMatches: (opponent.totalMatches || 0) + 1,
      lastMatchEventId: matchId,
      updatedAt: serverTimestamp()
    });

    if (pairSnap.exists()) {
      tx.update(pairRef, {
        status: "closed",
        activeMatchId: null,
        updatedAt: serverTimestamp()
      });
    }

    tx.set(auditRef, {
      type: "match_confirmed",
      matchId,
      actorUid: opponentUid,
      reporterUid: match.reporterUid,
      opponentUid: match.opponentUid,
      reporterName: reporter.displayName,
      opponentName: opponent.displayName,
      reportedResult: match.reportedResult,
      reporterPointsDelta: deltas.reporterPoints,
      opponentPointsDelta: deltas.opponentPoints,
      reason: "تأكيد الخصم لنتيجة المباراة",
      createdAt: serverTimestamp()
    });

    tx.set(reporterNotifRef, {
      recipientUid: match.reporterUid,
      senderUid: opponentUid,
      senderName: opponent.displayName,
      type: "match_confirmed",
      title: "تم تأكيد نتيجة المباراة",
      message: `أكد ${opponent.displayName} نتيجة مباراتكم وتم تحديث النقاط والترتيب تلقائياً.`,
      matchId,
      isRead: false,
      handled: true,
      createdAt: serverTimestamp()
    });

    for (const notifId of notificationIds) {
      tx.update(doc(db, COLLECTIONS.NOTIFICATIONS, notifId), {
        isRead: true,
        handled: true,
        actionTaken: "confirmed",
        handledAt: serverTimestamp()
      });
    }
  });
}

/**
 * Opponent rejects a pending match -> marks disputed, opens dispute record, notifies reporter & admin.
 */
export async function rejectMatchTransaction({ matchId, opponentUid, reason, notificationIds = [] }) {
  const cleanReason = (reason || "").trim();
  if (cleanReason.length < 3) {
    throw new Error("يرجى كتابة سبب الرفض (3 أحرف على الأقل).");
  }

  const matchRef = doc(db, COLLECTIONS.MATCHES, matchId);
  const disputeRef = doc(collection(db, COLLECTIONS.DISPUTES));
  const reporterNotifRef = doc(collection(db, COLLECTIONS.NOTIFICATIONS));
  const adminNotifRef = doc(collection(db, COLLECTIONS.NOTIFICATIONS));

  await runTransaction(db, async (tx) => {
    const matchSnap = await tx.get(matchRef);
    if (!matchSnap.exists()) throw new Error("المباراة غير موجودة.");

    const match = matchSnap.data();
    if (match.status !== "pending") {
      throw new Error("تمت معالجة هذه المباراة مسبقاً.");
    }
    if (match.opponentUid !== opponentUid) {
      throw new Error("فقط الخصم يمكنه رفض النتيجة.");
    }

    const pairRef = doc(db, COLLECTIONS.PENDING_PAIRS, makePairKey(match.reporterUid, match.opponentUid));
    const pairSnap = await tx.get(pairRef);

    tx.update(matchRef, {
      status: "disputed",
      resolvedBy: opponentUid,
      disputeReason: cleanReason,
      confirmedAt: null
    });

    tx.set(disputeRef, {
      matchId,
      reporterUid: match.reporterUid,
      opponentUid: match.opponentUid,
      reporterName: match.reporterName,
      opponentName: match.opponentName,
      reportedResult: match.reportedResult,
      reason: cleanReason,
      status: "open",
      createdAt: serverTimestamp(),
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null
    });

    if (pairSnap.exists()) {
      tx.update(pairRef, {
        status: "closed",
        activeMatchId: null,
        updatedAt: serverTimestamp()
      });
    }

    tx.set(reporterNotifRef, {
      recipientUid: match.reporterUid,
      senderUid: opponentUid,
      senderName: match.opponentName,
      type: "match_disputed",
      title: "تم الاعتراض على نتيجة المباراة",
      message: `رفض ${match.opponentName} نتيجة المباراة المُبلّغ عنها ("${cleanReason}") وتم تحويلها لمراجعة مدير المجتمع.`,
      matchId,
      isRead: false,
      handled: true,
      createdAt: serverTimestamp()
    });

    tx.set(adminNotifRef, {
      recipientUid: "admin",
      targetRole: "admin",
      senderUid: opponentUid,
      senderName: match.opponentName,
      type: "admin_dispute",
      title: "نزاع جديد يحتاج مراجعة الإدارة",
      message: `رفض ${match.opponentName} نتيجة مباراة أمام ${match.reporterName}. السبب: ${cleanReason}`,
      matchId,
      disputeId: disputeRef.id,
      isRead: false,
      handled: false,
      createdAt: serverTimestamp()
    });

    for (const notifId of notificationIds) {
      tx.update(doc(db, COLLECTIONS.NOTIFICATIONS, notifId), {
        isRead: true,
        handled: true,
        actionTaken: "rejected",
        handledAt: serverTimestamp()
      });
    }
  });
}

/**
 * Send an in-app challenge notification to another player.
 */
export async function sendChallengeNotification({ sender, opponent, timeControl, note }) {
  if (!sender || !opponent) throw new Error("بيانات اللاعب غير مكتملة.");
  if (sender.uid === opponent.uid) throw new Error("لا يمكنك تحدي نفسك.");
  if (sender.status !== "active") throw new Error("حسابك غير نشط لإرسال تحديات.");

  const notePart = note?.trim() ? ` — رسالة: "${note.trim()}"` : "";
  await addDoc(collection(db, COLLECTIONS.NOTIFICATIONS), {
    recipientUid: opponent.uid,
    senderUid: sender.uid,
    senderName: sender.displayName,
    type: "challenge",
    title: `تحدٍ جديد من ${sender.displayName}`,
    message: `يدعوك ${sender.displayName} (@${sender.chessUsername}) لمباراة بنظام ${timeControl}${notePart}`,
    isRead: false,
    handled: false,
    createdAt: serverTimestamp()
  });
}

export async function markNotificationRead(notifId) {
  await updateDoc(doc(db, COLLECTIONS.NOTIFICATIONS, notifId), {
    isRead: true
  });
}

export async function markAllNotificationsRead(notifications) {
  const unread = notifications.filter((n) => !n.isRead);
  await Promise.all(
    unread.map((n) =>
      updateDoc(doc(db, COLLECTIONS.NOTIFICATIONS, n.id), { isRead: true })
    )
  );
}

/**
 * Admin: Resolve a disputed match (approve reported, correct result, or void match).
 */
export async function adminResolveDisputeTransaction({
  disputeId,
  adminUid,
  decision,
  resolutionNote
}) {
  const note = (resolutionNote || "").trim();
  if (note.length < 3) throw new Error("يرجى كتابة ملاحظة توضيحية للقرار.");

  const disputeRef = doc(db, COLLECTIONS.DISPUTES, disputeId);
  const auditRef = doc(collection(db, COLLECTIONS.AUDIT_LOGS));
  const repNotifRef = doc(collection(db, COLLECTIONS.NOTIFICATIONS));
  const oppNotifRef = doc(collection(db, COLLECTIONS.NOTIFICATIONS));

  await runTransaction(db, async (tx) => {
    const disputeSnap = await tx.get(disputeRef);
    if (!disputeSnap.exists()) throw new Error("النزاع غير موجود.");

    const dispute = disputeSnap.data();
    if (dispute.status !== "open") {
      throw new Error("تم البت في هذا النزاع مسبقاً.");
    }

    const matchRef = doc(db, COLLECTIONS.MATCHES, dispute.matchId);
    const matchSnap = await tx.get(matchRef);
    if (!matchSnap.exists()) throw new Error("المباراة المرتبطة غير موجودة.");

    const match = matchSnap.data();
    if (match.status === "confirmed") {
      throw new Error("هذه المباراة مؤكدة مسبقاً.");
    }

    const reporterRef = doc(db, COLLECTIONS.USERS, match.reporterUid);
    const opponentRef = doc(db, COLLECTIONS.USERS, match.opponentUid);
    const [reporterSnap, opponentSnap] = await Promise.all([
      tx.get(reporterRef),
      tx.get(opponentRef)
    ]);

    if (decision === "void") {
      tx.update(matchRef, {
        status: "voided",
        resolvedBy: adminUid,
        adminResolutionNote: note
      });
      tx.update(disputeRef, {
        status: "resolved_voided",
        finalDecision: "void",
        resolutionNote: note,
        resolvedAt: serverTimestamp(),
        resolvedBy: adminUid
      });
      tx.set(auditRef, {
        type: "dispute_voided",
        disputeId,
        matchId: dispute.matchId,
        actorUid: adminUid,
        reporterUid: match.reporterUid,
        opponentUid: match.opponentUid,
        reporterName: match.reporterName,
        opponentName: match.opponentName,
        reason: note,
        createdAt: serverTimestamp()
      });
    } else {
      const finalResult =
        decision === "approve_reported" ? match.reportedResult : decision;
      const deltas = getMatchDeltas(finalResult);
      const reporter = reporterSnap.data();
      const opponent = opponentSnap.data();

      tx.update(reporterRef, {
        points: (reporter.points || 0) + deltas.reporterPoints,
        wins: (reporter.wins || 0) + deltas.reporterW,
        draws: (reporter.draws || 0) + deltas.reporterD,
        losses: (reporter.losses || 0) + deltas.reporterL,
        totalMatches: (reporter.totalMatches || 0) + 1,
        lastAuditId: auditRef.id,
        updatedAt: serverTimestamp()
      });

      tx.update(opponentRef, {
        points: (opponent.points || 0) + deltas.opponentPoints,
        wins: (opponent.wins || 0) + deltas.opponentW,
        draws: (opponent.draws || 0) + deltas.opponentD,
        losses: (opponent.losses || 0) + deltas.opponentL,
        totalMatches: (opponent.totalMatches || 0) + 1,
        lastAuditId: auditRef.id,
        updatedAt: serverTimestamp()
      });

      tx.update(matchRef, {
        status: "confirmed",
        finalResult,
        confirmedAt: serverTimestamp(),
        resolvedBy: adminUid,
        adminResolutionNote: note
      });

      tx.update(disputeRef, {
        status: "resolved_confirmed",
        finalDecision: finalResult,
        resolutionNote: note,
        resolvedAt: serverTimestamp(),
        resolvedBy: adminUid
      });

      tx.set(auditRef, {
        type: "dispute_resolved",
        disputeId,
        matchId: dispute.matchId,
        actorUid: adminUid,
        reporterUid: match.reporterUid,
        opponentUid: match.opponentUid,
        reporterName: match.reporterName,
        opponentName: match.opponentName,
        finalResult,
        reporterPointsDelta: deltas.reporterPoints,
        opponentPointsDelta: deltas.opponentPoints,
        reason: note,
        createdAt: serverTimestamp()
      });
    }

    const decisionMsg =
      decision === "void"
        ? `قرر مدير المجتمع إلغاء المباراة المتنازع عليها (${note}) دون احتساب نقاط.`
        : `حسم مدير المجتمع النزاع واعتماد النتيجة النهائية (${note}) وتم تحديث النقاط.`;

    tx.set(repNotifRef, {
      recipientUid: match.reporterUid,
      senderUid: adminUid,
      type: "admin_decision",
      title: "قرار الإدارة بشأن النزاع",
      message: decisionMsg,
      matchId: dispute.matchId,
      isRead: false,
      handled: true,
      createdAt: serverTimestamp()
    });

    tx.set(oppNotifRef, {
      recipientUid: match.opponentUid,
      senderUid: adminUid,
      type: "admin_decision",
      title: "قرار الإدارة بشأن النزاع",
      message: decisionMsg,
      matchId: dispute.matchId,
      isRead: false,
      handled: true,
      createdAt: serverTimestamp()
    });
  });
}

/**
 * Admin: Manual points / stats adjustment with mandatory audit trail.
 */
export async function adminAdjustPointsTransaction({
  targetUid,
  adminUid,
  pointsDelta,
  winsDelta = 0,
  drawsDelta = 0,
  lossesDelta = 0,
  reason
}) {
  const cleanReason = (reason || "").trim();
  if (cleanReason.length < 4) throw new Error("سبب التعديل إلزامي (4 أحرف على الأقل).");

  const userRef = doc(db, COLLECTIONS.USERS, targetUid);
  const auditRef = doc(collection(db, COLLECTIONS.AUDIT_LOGS));
  const notifRef = doc(collection(db, COLLECTIONS.NOTIFICATIONS));

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists()) throw new Error("اللاعب غير موجود.");

    const player = snap.data();
    const newPoints = (player.points || 0) + pointsDelta;
    const newWins = (player.wins || 0) + winsDelta;
    const newDraws = (player.draws || 0) + drawsDelta;
    const newLosses = (player.losses || 0) + lossesDelta;

    if (newPoints < 0 || newWins < 0 || newDraws < 0 || newLosses < 0) {
      throw new Error("لا يمكن أن تصبح النقاط أو الإحصائيات أقل من الصفر.");
    }

    const newTotalMatches = newWins + newDraws + newLosses;

    tx.update(userRef, {
      points: newPoints,
      wins: newWins,
      draws: newDraws,
      losses: newLosses,
      totalMatches: newTotalMatches,
      lastAuditId: auditRef.id,
      updatedAt: serverTimestamp()
    });

    tx.set(auditRef, {
      type: "manual_points_adjustment",
      actorUid: adminUid,
      targetUid,
      targetName: player.displayName,
      pointsDelta,
      winsDelta,
      drawsDelta,
      lossesDelta,
      pointsBefore: player.points || 0,
      pointsAfter: newPoints,
      reason: cleanReason,
      createdAt: serverTimestamp()
    });

    const sign = pointsDelta >= 0 ? `+${pointsDelta}` : `${pointsDelta}`;
    tx.set(notifRef, {
      recipientUid: targetUid,
      senderUid: adminUid,
      type: "admin_decision",
      title: "تعديل إداري على النقاط",
      message: `قام مدير المجتمع بتعديل نقاطك بمقدار (${sign}). السبب: ${cleanReason}`,
      isRead: false,
      handled: true,
      createdAt: serverTimestamp()
    });
  });
}

/**
 * Admin: Suspend, reactivate, or remove player with audit log.
 */
export async function adminUpdatePlayerStatusTransaction({ targetUid, adminUid, newStatus, reason }) {
  const userRef = doc(db, COLLECTIONS.USERS, targetUid);
  const auditRef = doc(collection(db, COLLECTIONS.AUDIT_LOGS));
  const notifRef = doc(collection(db, COLLECTIONS.NOTIFICATIONS));

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(userRef);
    if (!snap.exists()) throw new Error("اللاعب غير موجود.");
    const player = snap.data();

    tx.update(userRef, {
      status: newStatus,
      updatedAt: serverTimestamp()
    });

    tx.set(auditRef, {
      type: "player_status_change",
      actorUid: adminUid,
      targetUid,
      targetName: player.displayName,
      statusBefore: player.status,
      statusAfter: newStatus,
      reason: reason || `تغيير حالة اللاعب إلى ${newStatus}`,
      createdAt: serverTimestamp()
    });

    const msgMap = {
      active: "تمت إعادة تفعيل حسابك في مجتمع الشطرنج.",
      suspended: "تم تعليق حسابك مؤقتاً من قِبل مدير المجتمع.",
      removed: "تمت إزالة ملفك من جدول الترتيب العام من قِبل مدير المجتمع."
    };

    tx.set(notifRef, {
      recipientUid: targetUid,
      senderUid: adminUid,
      type: "admin_decision",
      title: "تحديث حالة الحساب",
      message: msgMap[newStatus] || "تم تحديث حالة حسابك.",
      isRead: false,
      handled: true,
      createdAt: serverTimestamp()
    });
  });
}

/**
 * Admin: Void a stuck pending match & free pair lock.
 */
export async function adminVoidPendingMatchTransaction({ matchId, adminUid, reason }) {
  const matchRef = doc(db, COLLECTIONS.MATCHES, matchId);
  const auditRef = doc(collection(db, COLLECTIONS.AUDIT_LOGS));

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(matchRef);
    if (!snap.exists()) throw new Error("المباراة غير موجودة.");
    const match = snap.data();
    if (match.status !== "pending") throw new Error("يمكن إلغاء المباريات المعلقة فقط.");

    const pairRef = doc(db, COLLECTIONS.PENDING_PAIRS, makePairKey(match.reporterUid, match.opponentUid));
    const pairSnap = await tx.get(pairRef);

    tx.update(matchRef, {
      status: "voided",
      resolvedBy: adminUid,
      adminResolutionNote: reason || "إلغاء إداري لمباراة معلقة"
    });

    if (pairSnap.exists()) {
      tx.update(pairRef, {
        status: "closed",
        activeMatchId: null,
        updatedAt: serverTimestamp()
      });
    }

    tx.set(auditRef, {
      type: "pending_match_voided",
      actorUid: adminUid,
      matchId,
      reporterName: match.reporterName,
      opponentName: match.opponentName,
      reason: reason || "إلغاء إداري لمباراة معلقة",
      createdAt: serverTimestamp()
    });
  });
}

export async function adminSaveCommunitySettings({ adminUid, seasonTitle, announcement, registrationOpen }) {
  await setDoc(
    doc(db, COLLECTIONS.SETTINGS, "community"),
    {
      seasonTitle: (seasonTitle || "الموسم التنافسي النشط").trim(),
      announcement: (announcement || "").trim(),
      registrationOpen: Boolean(registrationOpen),
      updatedBy: adminUid,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

/**
 * Optional Browser Push Notifications via Firebase Cloud Messaging.
 * Fails gracefully if unsupported, denied, or VAPID key is not configured.
 */
export async function checkPushAvailability() {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    return { supported: false, permission: "unsupported", configured: false };
  }
  const fcmSupported = await isMessagingSupported().catch(() => false);
  return {
    supported: fcmSupported,
    permission: Notification.permission,
    configured: Boolean(FCM_VAPID_KEY)
  };
}

export async function enableBrowserPushNotifications(uid, onForegroundMessage) {
  const status = await checkPushAvailability();
  if (!status.supported) {
    return { ok: false, reason: "المتصفح الحالي لا يدعم إشعارات الدفع (Push)." };
  }
  if (!status.configured) {
    return {
      ok: false,
      reason: "إشعارات الدفع في المتصفح تحتاج إضافة مفتاح VAPID في firebase-config.js؛ الإشعارات الفورية داخل الموقع تعمل تلقائياً."
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { ok: false, reason: "تم رفض إذن إشعارات المتصفح. يمكنك متابعة كل التحديثات من الجرس داخل الموقع." };
  }

  const swReg = await navigator.serviceWorker.register("./firebase-messaging-sw.js");
  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: FCM_VAPID_KEY,
    serviceWorkerRegistration: swReg
  });

  if (token && uid) {
    await updateDoc(doc(db, COLLECTIONS.USERS, uid), {
      fcmTokens: arrayUnion(token),
      updatedAt: serverTimestamp()
    });
  }

  onMessage(messaging, (payload) => {
    if (onForegroundMessage) onForegroundMessage(payload);
  });

  return { ok: true, token };
}
