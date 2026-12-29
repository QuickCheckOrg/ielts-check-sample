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

const LOCK_COPY = {
    toefl: "This TOEFL mock test is locked. It opens on days 1–4 of each month.",
    ielts: "This IELTS mock test is locked. It opens on days 1–5 of each month."
};

export function showLockedNotice(exam) {
    let notice = document.getElementById("qcLockedNotice");
    if (!notice) {
        notice = document.createElement("div");
        notice.id = "qcLockedNotice";
        notice.className = "qc-locked-notice";
        notice.setAttribute("role", "dialog");
        notice.setAttribute("aria-modal", "true");
        notice.setAttribute("aria-labelledby", "qcLockedNoticeTitle");
        notice.innerHTML = '<div class="qc-locked-notice__card"><strong id="qcLockedNoticeTitle">Test locked</strong><p class="qc-locked-notice__text"></p><button type="button" class="qc-locked-notice__close">Got it</button></div>';
        notice.addEventListener("click", (event) => {
            if (event.target === notice || event.target.classList.contains("qc-locked-notice__close")) notice.hidden = true;
        });
        document.body.append(notice);
        if (!document.getElementById("qcLockedNoticeStyle")) {
            const style = document.createElement("style");
            style.id = "qcLockedNoticeStyle";
            style.textContent = ".qc-locked-notice{position:fixed;inset:0;z-index:20000;display:grid;place-items:center;padding:20px;background:rgba(6,34,61,.42);}.qc-locked-notice[hidden]{display:none;}.qc-locked-notice__card{width:min(340px,100%);padding:22px;border-radius:16px;background:#fff;color:#0c2c2a;box-shadow:0 18px 40px rgba(0,0,0,.25);font-family:Inter,system-ui,sans-serif;text-align:center;}.qc-locked-notice__card strong{font-size:17px;}.qc-locked-notice__text{margin:10px 0 16px;font-size:14px;line-height:1.5;color:#4d6b67;}.qc-locked-notice__close{min-height:38px;padding:0 18px;border:0;border-radius:10px;background:#0f7a74;color:#fff;font-weight:700;cursor:pointer;}";
            document.head.append(style);
        }
    }
    notice.querySelector(".qc-locked-notice__text").textContent = LOCK_COPY[exam] || LOCK_COPY.toefl;
    notice.hidden = false;
    notice.querySelector(".qc-locked-notice__close").focus();
}

document.addEventListener("click", (event) => {
    const locked = event.target.closest("[data-test-locked]");
    if (locked) showLockedNotice(locked.dataset.testLocked);
});
