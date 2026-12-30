import { watchDeveloperAccess } from "./js/developer-access.js";
import { watchTeacherApplications, reviewTeacherApplication } from "./js/tutor-service.js?v=20261230-apply";

const $ = id => document.getElementById(id);
const TABS = [["pending", "Waiting"], ["approved", "Approved"], ["rejected", "Not approved"]];
const EMPTY = { pending: "No one is waiting for review.", approved: "No applications approved yet.", rejected: "No applications turned down." };
let tab = "pending", applications = null, stop = () => {};
const notes = new Map();
const el = (tag, className = "", text = "") => { const node = document.createElement(tag); node.className = className; node.textContent = text; return node; };
const when = value => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(value);
function notice(title, text) {
    $("reviewTabs").hidden = true;
    const node = el("section", "apply-card apply-notice");
    node.append(el("h2", "", title), el("p", "", text));
    $("reviewList").replaceChildren(node);
}
function application(uid, row) {
    const node = el("article", "apply-card review-card"), head = el("div", "review-head"), who = el("div"), facts = el("dl");
    node.dataset.uid = uid;
    who.append(el("h2", "", row.name), el("p", "apply-hint", `${row.email} · applied ${when(row.appliedAt)}`));
    head.append(who);
    for (const [label, value] of [["Qualification", row.qualification], ["Experience", `${row.experience} year${row.experience === 1 ? "" : "s"}`], ["Wants to teach", row.subjects], ["About", row.about]]) {
        const pair = el("div"); pair.append(el("dt", "", label), el("dd", "", value)); facts.append(pair);
    }
    node.append(head, facts);
    if (/^https:\/\//.test(row.link || "")) {
        const link = el("a", "review-link", row.link);
        link.href = row.link; link.target = "_blank"; link.rel = "noopener noreferrer";
        node.append(link);
    }
    if (row.status !== "pending") {
        node.append(el("p", "apply-hint", `${row.status === "approved" ? "Approved" : "Not approved"} ${when(row.reviewedAt)}${row.reviewerNote ? ` · Note: ${row.reviewerNote}` : ""}`));
        return node;
    }
    const label = el("label", "", "Note to the applicant"), note = el("textarea"), actions = el("div", "review-actions");
    label.append(el("span", "apply-optional", "Shown if you do not approve"));
    note.maxLength = 500; note.rows = 2; note.value = notes.get(uid) || "";
    note.addEventListener("input", () => notes.set(uid, note.value));
    label.append(note);
    for (const [status, text, className] of [["approved", "Approve as teacher", "mkt-btn"], ["rejected", "Do not approve", "mkt-btn mkt-btn--outline"]]) {
        const button = el("button", className, text);
        button.type = "button";
        button.setAttribute("aria-label", `${text}: ${row.name}`);
        button.addEventListener("click", async () => {
            actions.querySelectorAll("button").forEach(item => { item.disabled = true; });
            $("reviewError").hidden = true;
            try {
                await reviewTeacherApplication(uid, status, note.value);
                notes.delete(uid);
                $("reviewStatus").textContent = status === "approved" ? `${row.name} is now a teacher.` : `${row.name} was not approved and can see your note.`;
            } catch (problem) {
                console.error("[TeacherApplications]", problem);
                $("reviewError").textContent = `That decision was not saved. ${problem.message}`;
                $("reviewError").hidden = false;
                actions.querySelectorAll("button").forEach(item => { item.disabled = false; });
            }
        });
        actions.append(button);
    }
    node.append(label, actions);
    return node;
}
function render() {
    const rows = Object.entries(applications), typing = document.activeElement?.closest(".review-card textarea") ? document.activeElement : null;
    const typingIn = typing?.closest(".review-card").dataset.uid, range = typing && [typing.selectionStart, typing.selectionEnd];
    $("reviewTabs").hidden = false;
    $("reviewTabs").replaceChildren(...TABS.map(([id, label]) => {
        const button = el("button", "apply-tab", `${label} (${rows.filter(([, row]) => row.status === id).length})`);
        button.type = "button"; button.setAttribute("aria-pressed", String(id === tab));
        button.addEventListener("click", () => { tab = id; render(); $("reviewTabs").querySelector('[aria-pressed="true"]').focus(); });
        return button;
    }));
    const shown = rows.filter(([, row]) => row.status === tab)
        .sort(([, a], [, b]) => tab === "pending" ? a.appliedAt - b.appliedAt : b.reviewedAt - a.reviewedAt);
    $("reviewList").replaceChildren(...shown.map(([uid, row]) => application(uid, row)));
    if (!shown.length) $("reviewList").append(el("p", "apply-card apply-empty", EMPTY[tab]));
    if (typingIn) {
        const note = [...$("reviewList").children].find(node => node.dataset.uid === typingIn)?.querySelector("textarea");
        note?.focus({ preventScroll: true }); note?.setSelectionRange(...range);
    }
}
watchDeveloperAccess(allowed => {
    stop(); stop = () => {}; applications = null; notes.clear();
    if (!allowed) return notice("Only the Quick Check admin can open this page", "Sign in with the Quick Check account to review teacher applications.");
    $("reviewList").replaceChildren(el("p", "apply-card apply-empty", "Loading applications…"));
    stop = watchTeacherApplications(data => { applications = data; render(); }, problem => {
        console.error("[TeacherApplications]", problem);
        notice("Applications could not load", "Log out, sign in again with the Quick Check account, then reopen this page.");
    });
});
