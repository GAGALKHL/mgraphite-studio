// firebase-messaging-sw.js
// Optional Service Worker for Firebase Cloud Messaging (Browser Push Notifications).
// The site remains 100% functional via real-time Firestore notifications even if push is denied or unconfigured.

importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyDRc8qempLpUGNdrreMSM2XYNGGWDaDq8c",
  authDomain: "mgraphite-studio.firebaseapp.com",
  projectId: "mgraphite-studio",
  storageBucket: "mgraphite-studio.firebasestorage.app",
  messagingSenderId: "458331948756",
  appId: "1:458331948756:web:f36fa0640f7fd19487dd41"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload?.notification?.title || "Chess Community";
  const options = {
    body: payload?.notification?.body || "لديك إشعار جديد في مجتمع الشطرنج",
    dir: "rtl",
    lang: "ar",
    data: payload?.data || {}
  };
  self.registration.showNotification(title, options);
});
