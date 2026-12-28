import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

// Client-side calendar lock. Mock tests open only on the first days of each month:
// TOEFL on days 1-4, IELTS on days 1-5. The developer account bypasses the lock.
// This runs in the browser, so it is a convenience lock, not a security boundary.
export const ADMIN_EMAIL = "quickcheck.edu@gmail.com";
const LAST_OPEN_DAY = { toefl: 4, ielts: 5 };
let currentUser = null;
const listeners = new Set();

onAuthStateChanged(auth, (user) => {
    currentUser = user;
    listeners.forEach((listener) => listener(user));
});

export function isAdminUser(user = currentUser) {
    return Boolean(user && user.email === ADMIN_EMAIL && user.emailVerified === true);
}

export function testOpen(exam, day, user = currentUser) {
    if (isAdminUser(user)) return true;
    return day <= LAST_OPEN_DAY[exam];
}

export function onAccessChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
