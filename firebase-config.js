// firebase-config.js
// Chess Community — Independent Firebase Configuration
// Uses existing Firebase project: mgraphite-studio
// All Chess Community collections are strictly isolated under the `chess_*` namespace.

export const firebaseConfig = {
  apiKey: "AIzaSyDRc8qempLpUGNdrreMSM2XYNGGWDaDq8c",
  authDomain: "mgraphite-studio.firebaseapp.com",
  projectId: "mgraphite-studio",
  storageBucket: "mgraphite-studio.firebasestorage.app",
  messagingSenderId: "458331948756",
  appId: "1:458331948756:web:f36fa0640f7fd19487dd41",
  measurementId: "G-Y4826TGYLV"
};

// Optional Web Push (FCM) VAPID public key from Firebase Console -> Project Settings -> Cloud Messaging.
// Leave empty if browser push is not yet configured; in-app real-time notifications always work without it.
export const FCM_VAPID_KEY = "";

// Designated community administrator email (also enforced server-side in Firestore Security Rules).
export const ADMIN_EMAIL = "frihyassine696@gmail.com";

// Isolated Firestore collection names (never touches previous website collections)
export const COLLECTIONS = {
  USERS: "chess_users",
  MATCHES: "chess_matches",
  NOTIFICATIONS: "chess_notifications",
  DISPUTES: "chess_disputes",
  SETTINGS: "chess_settings",
  AUDIT_LOGS: "chess_audit_logs",
  PENDING_PAIRS: "chess_pending_pairs"
};
