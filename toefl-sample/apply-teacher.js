import { auth } from "./js/firebase-config.js";
import { isDeveloperUser } from "./js/developer-access.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { watchTeachingRole, watchTeacherApplication, applyToTeach } from "./js/tutor-service.js?v=20261230-apply";

const $ = id => document.getElementById(id);
const form = $("applyForm");
let user = null, teacher, application, reapplying = false, stops = [];

function card(glyph, title, text, ...actions) {
    const node = document.createElement("section"), icon = document.createElement("i"), heading = document.createElement("h2"), copy = document.createElement("p");
    node.className = "apply-card apply-notice";
    icon.className = `ti ti-${glyph}`; icon.setAttribute("aria-hidden", "true");
    heading.textContent = title; copy.textContent = text;
    node.append(icon, heading, copy, ...actions);
    $("applyStatus").replaceChildren(node);
}
function link(text, href) {
    const node = document.createElement("a");
    node.className = "mkt-btn"; node.href = href; node.textContent = text;
    return node;
}
const day = value => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(value);
function render() {
    form.hidden = true;
    if (!user) return card("lock", "Sign in to apply", "You need a Quick Check account before you can apply as a teacher.", link("Sign in or create an account", "signup.html?role=teacher"));
    if (!user.emailVerified) return card("mail", "Verify your email first", "Sign in again and we will send you a new verification link.", link("Go to sign in", "signup.html?verify=required"));
    if (isDeveloperUser(user)) return card("shield", "This account is for admin work", "The Quick Check account reviews teachers and cannot teach.", link("Review applications", "teacher-applications.html"));
    if (teacher === undefined || application === undefined) return card("loader-2", "Loading your application", "This takes a moment.");
    if (teacher) return location.replace("tutor-check.html?studio=1");
    if (application?.status === "pending") return card("clock", "Your application is being reviewed", `You applied on ${day(application.appliedAt)}. This page updates as soon as the Quick Check team decides.`, link("Back to Academy", "tutor-check.html"));
    if (application?.status === "rejected" && !reapplying) {
        const again = document.createElement("button");
        again.type = "button"; again.className = "mkt-btn"; again.textContent = "Update and apply again";
        again.addEventListener("click", () => { reapplying = true; render(); form.elements.name.focus(); });
        fill(application);
        return card("info-circle", "Your application was not approved", application.reviewerNote ? `Note from the reviewer: ${application.reviewerNote}` : "You can update your details and apply again.", again);
    }
    $("applyStatus").replaceChildren();
    if (!form.elements.name.value) form.elements.name.value = user.displayName || "";
    form.hidden = false;
}
function fill(values) {
    for (const key of ["name", "qualification", "experience", "subjects", "about", "link"]) form.elements.namedItem(key).value = values[key] ?? "";
}
function failed(problem) {
    console.error("[ApplyTeacher]", problem);
    form.hidden = true;
    card("alert-triangle", "Your application could not load", "Check your connection and refresh this page.");
}
form.addEventListener("submit", async event => {
    event.preventDefault();
    $("applySubmit").disabled = true; $("applyError").hidden = true;
    try {
        await applyToTeach(Object.fromEntries(new FormData(form)));
        reapplying = false;
        render();
        $("applyStatus").scrollIntoView({ block: "center" });
    } catch (problem) {
        console.error("[ApplyTeacher]", problem);
        $("applyError").textContent = `Your application was not sent. ${problem.message}`;
        $("applyError").hidden = false;
    } finally { $("applySubmit").disabled = false; }
});
onAuthStateChanged(auth, next => {
    stops.forEach(stop => stop()); stops = [];
    user = next && !next.isAnonymous ? next : null; teacher = application = undefined; reapplying = false; form.reset();
    render();
    if (user?.emailVerified && !isDeveloperUser(user)) stops = [
        watchTeachingRole(user.uid, value => { teacher = value; render(); }, failed),
        watchTeacherApplication(user.uid, value => { application = value; render(); }, failed)
    ];
});
