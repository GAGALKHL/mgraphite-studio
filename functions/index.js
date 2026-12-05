// functions/index.js
// Optional Firebase Cloud Functions (Gen 2) for server-side FCM browser push delivery.
// Note: Core match confirmation, point math, and admin enforcement already run atomically
// via Firestore Transactions + Security Rules (`firestore.rules`), so the app works on Spark plan too.

const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

initializeApp();

exports.sendChessPushOnNotification = onDocumentCreated(
  "chess_notifications/{notifId}",
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const notif = snap.data();
    const db = getFirestore();

    let tokens = [];
    if (notif.recipientUid && notif.recipientUid !== "admin") {
      const userSnap = await db.collection("chess_users").doc(notif.recipientUid).get();
      if (userSnap.exists) {
        const userData = userSnap.data();
        if (Array.isArray(userData.fcmTokens)) {
          tokens = userData.fcmTokens.filter(Boolean);
        }
      }
    }

    if (tokens.length === 0) return;

    await getMessaging().sendEachForMulticast({
      tokens,
      notification: {
        title: notif.title || "Chess Community",
        body: notif.message || "لديك إشعار جديد في مجتمع الشطرنج"
      },
      data: {
        matchId: String(notif.matchId || ""),
        type: String(notif.type || "")
      }
    });
  }
);
