import { auth } from "./js/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL, getBlob, deleteObject } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js";
import { TUTOR_CATEGORIES, TUTOR_TYPES, selectCourses, courseFormat, isOnSale, courseStats, teachingSummary, rupiah, priceText, validateCourse, courseAgreement, courseFaq, courseKeywords, upcomingSessions, monthlyEarnings } from "./js/tutor-model.js?v=20270101-keywords";
import { LEARNING_KEYWORDS } from "./js/community-model.js?v=20261228-level-target";
import { createClassRoom } from "./class-room.js?v=20261231-meet";
import { watchCatalog, watchReviews, watchTeachingProfile, watchTeacherIdentity, watchCourseStats, watchAccount, saveCourse, saveCourseDraft, deleteCourseDraft, saveTeachingProfile, setCourseState, toggleLibrary, requestEnrollment, changeRequest, submitReview, requestTutorVerification, getTutorVerificationStatus, listTutorVerificationRequests, reviewTutorVerification } from "./js/tutor-service.js?v=20270101-keywords";

const $ = id => document.getElementById(id);
$("editorFieldBank").append($("courseEditorFields").content.cloneNode(true));
let courses = {}, reviews = {}, library = {}, requests = {}, inbox = {};
let drafts = {}, editingDraftId = "";
const editorSource = () => drafts[editingDraftId] || courses[editingId];
let uid = "", role = "student", roleReady = false, authReady = false, version = 0, accountStop = () => {};
let category = "", editingId = "", detailId = "";
let studioCourseFilter = "all";
let selectedTeacher = new URLSearchParams(location.search).get("teacher") || "";
let detailProfile = {}, detailProfileReady = false, detailProfileStop = () => {};
let catalogReady = false, reviewsReady = false, checkoutBusy = false;
let catalogFailure = "", reviewsFailure = "";
const pendingEnrollments = new Set();
let verificationStatus = { status: "loading" }, verificationLoading = false, verificationBusy = false, isMarketplaceModerator = false;
const teacherIdentities = {}, publicStudents = {}, publicReserved = {};
const teacherIdentityStops = new Map(), courseStudentStops = new Map();
const filterPanel = document.querySelector(".filter-panel");
// null means that end of the price range is not limited.
let minPrice = null, maxPrice = null, priceCeiling = 0;
const CATEGORY_EMOJI = { ielts: "🇬🇧", speaking: "🗣️", listening: "🎧", reading: "📖", writing: "📝", general: "🎓", business: "💼", others: "✨" };
// Checkbox filters: ticked values in one group widen the results, and the groups combine.
const FACETS = {
    format: (course, value) => courseFormat(course) === value,
    tutor: course => teacherIdentities[course.teacherId]?.verified === true,
    mode: (course, value) => course.mode === value,
    free: course => course.price === 0,
    deal: isOnSale,
    availability: (course, value) => value === "open" ? !courseSeats(course).full : startsSoon(course)
};
const facetInputs = () => [...filterPanel.querySelectorAll('input[type="checkbox"]')];
function courseSeats(course) {
    const taken = Math.max(publicReserved[course.id] || 0, publicStudents[course.id] || 0);
    const capacity = Number.isSafeInteger(course.maxStudents) ? course.maxStudents : 0;
    return { taken: Math.min(taken, capacity), capacity, full: capacity > 0 && taken >= capacity };
}
function startsSoon(course) {
    if (!course.startDate) return false;
    const days = (new Date(`${course.startDate}T00:00:00`) - new Date().setHours(0, 0, 0, 0)) / 86400000;
    return days >= 0 && days <= 30;
}
function agreementText(agreement) {
    return `${agreement.sessionCount} sessions, ${agreement.sessionDurationMinutes} minutes each.\nComplete all sessions by ${agreement.completionDeadline}, 23:59 UTC.\n\nCancellation and rescheduling:\n${agreement.cancellationTerms}`;
}
function agreementSection(agreement) {
    const section = el("section", "detail-section-card panel course-agreement");
    section.append(el("h3", "", "Course agreement"), el("p", "detail-copy", agreement
        ? agreementText(agreement) : "No session agreement has been defined for this listing."));
    return section;
}
function courseTeacher(course) {
    return teacherIdentities[course.teacherId]?.displayName || course.teacherName;
}
function reviewedBadge(uid) {
    if (teacherIdentities[uid]?.verified !== true) return null;
    const badge = el("span", "verified-badge", "Profile reviewed");
    badge.title = "A Quick Check moderator reviewed this tutor profile; it is not a guarantee of course quality.";
    return badge;
}
function syncPublicCourseData() {
    const teacherIds = new Set(Object.values(courses).map(course => course.teacherId));
    for (const [id, stop] of teacherIdentityStops) {
        if (!teacherIds.has(id)) { stop(); teacherIdentityStops.delete(id); delete teacherIdentities[id]; }
    }
    for (const id of teacherIds) {
        if (teacherIdentityStops.has(id)) continue;
        teacherIdentityStops.set(id, watchTeacherIdentity(id, profile => {
            teacherIdentities[id] = profile;
            renderCatalog();
            if (!$("coursePage").hidden) renderDetail();
        }, failure => {
            console.error("[TutorCheck] Public teacher sync failed:", failure);
            error("Some course details could not sync. You can still browse courses. Refresh to retry.");
        }));
    }
    for (const [id, stop] of courseStudentStops) {
        if (!(id in courses)) { stop(); courseStudentStops.delete(id); delete publicStudents[id]; delete publicReserved[id]; }
    }
    for (const id of Object.keys(courses)) {
        if (courseStudentStops.has(id)) continue;
        courseStudentStops.set(id, watchCourseStats(id, stats => {
            publicStudents[id] = Number.isSafeInteger(stats.students) && stats.students >= 0 ? stats.students : null;
            publicReserved[id] = Number.isSafeInteger(stats.reserved) && stats.reserved >= 0 ? stats.reserved : null;
            renderCatalog();
            if (!$("coursePage").hidden) renderDetail();
        }, failure => {
            publicStudents[id] = null;
            publicReserved[id] = null;
            renderCatalog();
            console.error("[TutorCheck] Public student totals sync failed:", failure);
            error("Some course details could not sync. You can still browse courses. Refresh to retry.");
        }));
    }
}
const pageParams = new URLSearchParams(location.search);
let initialCourse = pageParams.get("course") || "";
let initialStudio = pageParams.get("studio") === "1";
let initialCreate = ["1", "free"].includes(pageParams.get("create"));
let initialClasses = pageParams.get("classes") === "1";
let initialRoom = initialClasses ? pageParams.get("class") || "" : "";
let classesView = false, requestsReady = false, inboxReady = false;
let archiveId = "";
let editorDirty = false, editorBusy = false, editorReturnCourse = "";
let editorFaq = [];
let editorFaqCustomized = false;
let teacherEditDirty = false, teacherEditBusy = false;
let editorProfileStop = () => {};
let removedPreview = false;
let pendingEditorExit = null, cancellingEdits = false;
let autosaveTimer = 0, autosaving = null, autosaved = false, draftBaseline = null, editRevision = 0;
const editorLabels = [...$("editorFieldBank").querySelectorAll("label, :scope > p, #mediaPreview")];
const storage = getStorage(auth.app);
// The default keeps retrying a blocked download for two minutes.
storage.maxOperationRetryTime = 10000;
async function updateCourseState(id, state) {
    const current = version;
    await setCourseState(id, state);
    if (current === version) $("marketStatus").textContent = `Course ${state}. Existing learner records are unchanged.`;
}
async function sendEnrollment(course) {
    if (pendingEnrollments.has(course.id)) throw new Error("This enrollment request is already being sent.");
    const agreement = courseAgreement(course);
    if (agreement && !window.confirm(`Agree to the course terms for "${course.title}" ${course.price === 0 ? "(free class)" : `at ${rupiah(course.price)}`}?\n\n${agreementText(agreement)}\n\nNo payment is collected yet. Payouts and refunds are not active.`)) {
        throw new Error("Enrollment was not sent because the course agreement was not confirmed.");
    }
    const current = version;
    pendingEnrollments.add(course.id);
    if (detailId === course.id && !$("coursePage").hidden) renderDetail();
    try {
        return await requestEnrollment(course);
    } finally {
        if (current === version) {
            pendingEnrollments.delete(course.id);
            if (detailId === course.id && !$("coursePage").hidden) renderDetail();
        }
    }
}
$("teacherEnrollmentFilter").addEventListener("change", renderStudio);
$("teacherMobileHome").addEventListener("click", () => setStudioView(true));
$("teacherMobileCourses").addEventListener("click", () => {
    const show = () => { setStudioView(true); $("ownCourses").scrollIntoView({ block: "start" }); };
    if ($("courseEditor").hidden) show();
    else requestEditorExit(show);
});
$("teacherMobileCreate").addEventListener("click", () => openEditor());
$("teacherMobileLearners").addEventListener("click", () => {
    if ($("courseEditor").hidden) showClasses(false);
    else requestEditorExit(() => showClasses(false));
});
$("studioCourseFilters").addEventListener("click", event => {
    const button = event.target.closest("[data-studio-filter]");
    if (!button) return;
    studioCourseFilter = button.dataset.studioFilter;
    renderStudio();
    $("studioCourseFilters").querySelector(`[data-studio-filter="${studioCourseFilter}"]`).focus();
});
$("requestVerificationButton").addEventListener("click", async event => {
    if (verificationBusy || verificationLoading) return;
    const current = version;
    verificationBusy = true;
    renderVerificationStatus();
    $("verificationError").hidden = true;
    try {
        const result = await requestTutorVerification();
        if (current !== version) return;
        verificationStatus = { ...verificationStatus, ...result, requestedAt: Date.now() };
    } catch (failure) {
        if (current !== version) return;
        console.error("[TutorCheck] Tutor profile review request failed:", failure);
        $("verificationError").textContent = failure.message || "Your review request could not be sent.";
        $("verificationError").hidden = false;
    } finally {
        if (current === version) {
            verificationBusy = false;
            renderVerificationStatus();
        }
    }
});
$("refreshVerificationButton").addEventListener("click", () => loadTutorVerificationStatus(version));
$("refreshModeratorQueue").addEventListener("click", () => loadModeratorVerificationQueue(version));
$("archiveCancel").addEventListener("click", () => $("archiveDialog").close());
$("archiveConfirm").addEventListener("click", async () => {
    const current = version, id = archiveId;
    $("archiveConfirm").disabled = true;
    try {
        await updateCourseState(id, "archived");
        if (current === version) {
            $("archiveDialog").close();
            if (!$("courseEditor").hidden && editingId === id) { closeEditor(); setStudioView(true); }
        }
    }
    catch (err) { if (current === version) error(err, $("archiveError")); }
    finally { $("archiveConfirm").disabled = false; }
});
const el = (tag, className = "", text = "") => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
};
function icon(name) { const node = el("i", `ti ti-${name}`); node.setAttribute("aria-hidden", "true"); return node; }
function error(message, target = ($("cartDialog")?.open && $("cartError")) || ($("courseEditor")?.hidden === false && $("editorError")) || (!$("coursePage").hidden && $("detailError")) || ($("myClasses")?.hidden === false && $("browseLayout")?.hidden === false && $("classesError")) || $("marketError")) {
    console.error("[TutorCheck]", message);
    const text = message instanceof Error ? message.message : String(message);
    if (target.textContent !== text) target.textContent = text;
    target.hidden = false;
}
function action(text, className, callback, errorTarget) {
    const node = el("button", className, text);
    node.type = "button";
    node.addEventListener("click", async () => {
        const hadFocus = document.activeElement === node;
        const courseId = node.closest(".course-card")?.dataset.courseId;
        const focusKey = node.dataset.focusKey;
        node.disabled = true;
        const current = version;
        if (errorTarget) errorTarget.hidden = true;
        try { await callback(); }
        catch (failure) { if (current === version) error(failure, errorTarget); }
        finally {
            if (node.isConnected) node.disabled = false;
            if (current === version && hadFocus && courseId && focusKey && !$("browseLayout").hidden && document.activeElement === document.body) {
                const card = [...$("catalog").querySelectorAll(".course-card")].find(card => card.dataset.courseId === courseId);
                const control = card?.querySelector(`[data-focus-key="${focusKey}"]`);
                (control && !control.disabled ? control : $("resultCount")).focus({ preventScroll: true });
            }
        }
    });
    return node;
}
function requireLogin() {
    if (uid) return true;
    error("Sign in to save courses, use the cart or request enrollment.");
    return false;
}
function openDialog(id) {
    const dialog = $(id);
    dialog._returnFocus = document.activeElement;
    dialog.showModal();
}
document.querySelectorAll("dialog").forEach(dialog => {
    dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog._returnFocus?.focus());
    dialog.addEventListener("click", event => {
        const bounds = dialog.getBoundingClientRect();
        if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
    });
});
function stats() {
    return Object.fromEntries(Object.keys(courses).map(id => {
        const courseRequests = courses[id].teacherId === uid
            ? Object.fromEntries(Object.entries(inbox).filter(([, request]) => request.courseId === id))
            : {};
        return [id, courseStats(reviews[id], courseRequests)];
    }));
}
function cover(course, detail = false) {
    const url = course.previewURL || course.coverURL;
    if (course.previewType === "video" && url) {
        const node = el("video", `course-cover${detail ? " detail-cover" : ""}`);
        node.src = url;
        node.controls = true;
        node.preload = "metadata";
        node.playsInline = true;
        if (!detail) node.muted = true;
        if (course.coverURL) node.poster = course.coverURL;
        node.setAttribute("aria-label", `${course.title} video preview`);
        node.addEventListener("error", () => node.replaceWith(el("div", "course-cover muted", "Course video unavailable")), { once: true });
        return node;
    }
    if (!url) {
        const node = el("div", `course-cover course-cover--fallback${detail ? " detail-cover" : ""}`);
        const category = TUTOR_CATEGORIES.find(([id]) => id === course.category);
        node.setAttribute("aria-label", `${course.title} course cover preview`);
        node.append(
            icon(category?.[2] || "book"),
            el("span", "fallback-category", category?.[1] || "English course"),
            el("strong", "fallback-title", course.title)
        );
        return node;
    }
    const node = el("img", `course-cover${detail ? " detail-cover" : ""}`);
    node.src = url;
    node.alt = `${course.title} course cover`;
    node.loading = "lazy";
    node.addEventListener("error", () => {
        const fallback = el("div", "course-cover muted", "Course image unavailable");
        node.replaceWith(fallback);
    }, { once: true });
    return node;
}
const TYPE_ICONS = { live: "video", self: "player-play", package: "package" };
function showKeywords(row, keywords) {
    row.classList.toggle("muted", !keywords.length);
    row.replaceChildren(...(keywords.length ? keywords.map(tag => el("span", "course-keyword", tag)) : ["No learning keywords yet"]));
}
function coursePills(category, type) {
    const match = TUTOR_CATEGORIES.find(([id]) => id === category);
    return [[match?.[1] || "English", match?.[2] || "book"], [TUTOR_TYPES[type], TYPE_ICONS[type] || "video"]].map(([label, glyph]) => {
        const pill = el("span", "detail-category-pill", label);
        pill.prepend(icon(glyph));
        return pill;
    });
}
const itemCount = count => `${count} course item${count === 1 ? "" : "s"}`;
function curriculumItem(line, index, locked = false) {
    const item = el("li");
    const lesson = el("span", "curriculum-index", `Lesson ${String(index + 1).padStart(2, "0")}`);
    if (locked) {
        const lock = icon("lock-filled");
        lock.title = "Opens after the teacher accepts your request";
        lesson.append(lock);
    }
    item.append(icon("player-play-filled"), el("span", "", line), lesson);
    return item;
}
/* Uploaded videos get an intro label and a large play button until they start. */
function introVideo(media) {
    const video = media.querySelector("video");
    if (!video) return;
    const label = el("span", "detail-media-label", "Course Intro");
    label.prepend(icon("player-play-filled"));
    const play = action("", "detail-media-play", () => video.play());
    play.append(icon("player-play-filled"));
    play.setAttribute("aria-label", "Play course intro");
    const sync = () => { label.hidden = play.hidden = !video.paused; };
    video.onplay = video.onpause = sync;
    video.addEventListener("error", () => { label.remove(); play.remove(); }, { once: true });
    media.append(label, play);
    sync();
}
const purchaseTerms = value => value === 0 ? "Free class. Learners join right away, with no payment or approval." : "No payment is collected here.";
function price(course) {
    const node = el("p", "course-price");
    node.append(el("span", "course-price-amount", priceText(course.price)));
    if (course.originalPrice > course.price) {
        node.append(el("del", "", rupiah(course.originalPrice)), el("span", "discount", `${Math.round((1 - course.price / course.originalPrice) * 100)}% OFF`));
    }
    return node;
}
function card(course, statistics) {
    const node = el("article", "course-card");
    node.dataset.courseId = course.id;
    const seats = courseSeats(course);
    const artwork = el("div", "course-artwork");
    artwork.append(cover(course));
    const detail = action("", "course-open", () => showCourse(course.id));
    detail.setAttribute("aria-label", `View ${course.title}`);
    detail.dataset.focusKey = "preview";
    if (!artwork.querySelector("video")) artwork.append(detail);
    if (role === "teacher" && course.teacherId === uid && !course.archived) {
        const editMedia = action("", "course-media-edit", () => openEditor(course.id, { name: "previewFile" }));
        editMedia.append(icon("pencil"));
        editMedia.setAttribute("aria-label", `Edit picture or video for ${course.title}`);
        editMedia.title = "Edit picture or video";
        editMedia.dataset.focusKey = "edit-media";
        artwork.append(editMedia);
    }
    const badge = el("span", "course-badge", seats.full ? "Class full" : TUTOR_CATEGORIES.find(([id]) => id === course.category)?.[1] || "English");
    badge.dataset.tone = seats.full ? "full" : course.category;
    artwork.append(badge);

    const content = el("div", "course-content");
    const heading = el("h3");
    heading.append(action(course.title, "course-title", () => showCourse(course.id)));
    heading.firstElementChild.dataset.focusKey = "title";
    const byline = el("p", "course-byline");
    const teacher = el("a", "teacher-name", courseTeacher(course));
    teacher.href = `profile.html?uid=${encodeURIComponent(course.teacherId)}`;
    teacher.dataset.focusKey = "teacher";
    byline.append(teacher);
    if (teacherIdentities[course.teacherId]?.verified === true) {
        const reviewed = icon("rosette-discount-check-filled");
        reviewed.removeAttribute("aria-hidden");
        reviewed.setAttribute("role", "img");
        reviewed.setAttribute("aria-label", "Profile reviewed");
        reviewed.title = "A Quick Check moderator reviewed this tutor profile; it is not a guarantee of course quality.";
        byline.append(reviewed);
    }
    byline.append(` • ${COURSE_FORMATS[courseFormat(course)]}`);
    const rating = el("p", "course-rating");
    rating.append(icon(statistics.count ? "star-filled" : "star"));
    if (statistics.count) rating.append(el("strong", "", statistics.rating.toFixed(1)), ` (${statistics.count} review${statistics.count === 1 ? "" : "s"})`);
    else rating.append("No reviews yet");

    const formatTime = value => String(value || "").replace(":", ".");
    const startDate = course.startDate && new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${course.startDate}T00:00:00`));
    const facts = [
        course.mode === "online" ? "Online" : course.mode === "offline" ? "In person" : "",
        course.scheduleDays,
        course.startTime && course.endTime ? `${formatTime(course.startTime)}–${formatTime(course.endTime)}` : "",
        startDate ? `Starts ${startDate}` : "",
        seats.capacity ? `${seats.taken}/${seats.capacity} seats taken` : ""
    ].filter(Boolean);
    const meta = el("p", "course-meta", facts.join(" • ") || "Schedule arranged with the teacher");
    const cost = price(course);
    cost.classList.toggle("is-sale", isOnSale(course));
    if (isOnSale(course)) cost.querySelector(".discount").textContent = `-${Math.round((1 - course.price / course.originalPrice) * 100)}%`;
    const view = action(course.type === "live" ? "View Class" : "View Course", "mkt-btn course-view", () => showCourse(course.id));
    view.setAttribute("aria-label", `${view.textContent}: ${course.title}`);
    view.dataset.focusKey = "detail";
    content.append(heading, byline, rating, cost, meta, view);
    node.append(artwork, content);
    return node;
}
const formatInputs = () => facetInputs().filter(input => input.name === "format");
function renderFilterState() {
    const target = $("activeFilters");
    const focusedIndex = [...target.children].indexOf(document.activeElement);
    target.replaceChildren();
    const add = (label, clear) => {
        const button = el("button", "", `${label} ×`);
        button.type = "button";
        button.addEventListener("click", () => { clear(); renderCatalog(); });
        button.setAttribute("aria-label", `Remove filter: ${label}`);
        target.append(button);
    };
    if (selectedTeacher) {
        const course = Object.values(courses).find(course => course.teacherId === selectedTeacher);
        const teacher = course ? courseTeacher(course) : "Selected teacher";
        add(teacher, () => { selectedTeacher = ""; $("teacherFilter").value = ""; });
    }
    if (category) add(TUTOR_CATEGORIES.find(([id]) => id === category)[1], () => category = "");
    facetInputs().filter(input => input.checked).forEach(input => add(input.nextElementSibling.textContent, () => input.checked = false));
    if (minPrice !== null) add(`From ${rupiah(minPrice)}`, () => minPrice = null);
    if (maxPrice !== null) add(`Up to ${rupiah(maxPrice)}`, () => maxPrice = null);
    const rating = document.querySelector('[name="rating"]:checked');
    if (rating?.value) add(`${rating.value} stars & up`, () => document.querySelector('[name="rating"][value=""]').checked = true);
    const search = $("courseSearch").value.trim();
    if (search) add(`Search: ${search}`, () => $("courseSearch").value = "");
    const count = target.children.length;
    target.hidden = !count;
    $("filterCount").hidden = !count;
    $("filterCount").textContent = count;
    $("resetFilters").disabled = !count && $("courseSort").value === "newest";
    $("searchCategory").value = category;
    const formats = formatInputs().filter(input => input.checked);
    const several = $("searchFormat").querySelector('[value="several"]');
    several.hidden = formats.length < 2;
    several.textContent = `${formats.length} formats`;
    $("searchFormat").value = formats.length > 1 ? "several" : formats[0]?.value || "";
    document.querySelectorAll("[data-category]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.category === category)));
    if (focusedIndex >= 0) {
        (target.children[Math.min(focusedIndex, count - 1)] || $("filterHeading")).focus();
    }
}
const parsePrice = text => { const digits = text.replace(/\D/g, ""); return digits ? Number(digits) : null; };
function setPriceRange(low, high) {
    minPrice = low === null || low <= 0 ? null : low;
    maxPrice = high === null || high >= priceCeiling ? null : high;
    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) [minPrice, maxPrice] = [maxPrice, minPrice];
}
function syncPriceFilter(listed) {
    priceCeiling = Math.ceil(Math.max(0, ...listed.map(course => course.price)) / 10000) * 10000;
    const low = Math.min(minPrice ?? 0, priceCeiling), high = Math.min(maxPrice ?? priceCeiling, priceCeiling);
    for (const [id, value] of [["priceMinRange", low], ["priceMaxRange", high]]) {
        $(id).max = priceCeiling;
        $(id).value = value;
        $(id).setAttribute("aria-valuetext", rupiah(value));
    }
    for (const [id, value] of [["priceMin", minPrice ?? 0], ["priceMax", maxPrice ?? priceCeiling]]) {
        if (document.activeElement !== $(id)) $(id).value = rupiah(value);
    }
    const slider = document.querySelector(".price-slider");
    slider.style.setProperty("--low", `${priceCeiling ? low / priceCeiling * 100 : 0}%`);
    slider.style.setProperty("--high", `${priceCeiling ? high / priceCeiling * 100 : 100}%`);
}
function syncFacetCounts(listed) {
    facetInputs().forEach(input => {
        const label = input.closest("label");
        const count = label.querySelector(".filter-total") || label.appendChild(el("span", "filter-total"));
        count.textContent = listed.filter(course => FACETS[input.name](course, input.value)).length;
    });
}
function renderCatalog() {
    $("manageButton").hidden = role !== "teacher";
    syncMarketplaceNavigation();
    const cartSize = Object.keys(library.cart || {}).length;
    $("cartCount").textContent = cartSize;
    $("cartCount").hidden = !cartSize;
    $("cartButton").setAttribute("aria-label", `Cart, ${cartSize} course${cartSize === 1 ? "" : "s"}`);
    const teacherOptions = $("teacherFilter");
    const teacherSelection = selectedTeacher;
    const teacherRows = [...new Map(Object.values(courses).filter(course => course.published && !course.archived).map(course => [course.teacherId, courseTeacher(course)])).entries()]
        .sort((a, b) => a[1].localeCompare(b[1]));
    const teacherSignature = JSON.stringify(teacherRows);
    if (teacherOptions.dataset.options !== teacherSignature) {
        teacherOptions.replaceChildren(new Option("All teachers", ""));
        teacherRows.forEach(([id, name]) => teacherOptions.append(new Option(name, id)));
        teacherOptions.dataset.options = teacherSignature;
    }
    selectedTeacher = teacherRows.some(([id]) => id === teacherSelection) || (!catalogReady && !teacherRows.length) ? teacherSelection : "";
    teacherOptions.value = selectedTeacher;
    const listed = Object.entries(courses).map(([id, course]) => ({ ...course, id })).filter(course => course.published && !course.archived);
    syncPriceFilter(listed);
    syncFacetCounts(listed);
    renderFilterState();
    if (!catalogReady || !reviewsReady || catalogFailure || reviewsFailure) return;
    const statistics = stats();
    const filters = { teacher: selectedTeacher, category, search: $("courseSearch").value, sort: $("courseSort").value,
        rating: document.querySelector('[name="rating"]:checked')?.value || "",
        minPrice, maxPrice };
    const displayCourses = Object.fromEntries(Object.entries(courses).map(([id, course]) => [id, { ...course, teacherName: courseTeacher(course) }]));
    const ticked = Object.groupBy ? Object.groupBy(facetInputs().filter(input => input.checked), input => input.name)
        : facetInputs().filter(input => input.checked).reduce((groups, input) => ({ ...groups, [input.name]: [...(groups[input.name] || []), input] }), {});
    const rows = selectCourses(displayCourses, filters, statistics)
        .filter(course => Object.entries(ticked).every(([name, inputs]) => inputs.some(input => FACETS[name](course, input.value))));
    const grid = $("courseGrid");
    // The untouched catalog leads with the biggest discounts; searching, filtering or sorting merges everything into one list.
    const untouched = $("filterCount").hidden && $("courseSort").value === "newest";
    const onSale = untouched ? rows.filter(isOnSale).sort((a, b) => a.price / a.originalPrice - b.price / b.originalPrice) : [];
    const deals = onSale.slice(0, 4);
    const rest = rows.filter(course => !deals.includes(course));
    const focusedCard = document.activeElement?.closest(".course-card");
    const focusedCourse = focusedCard?.dataset.courseId;
    const focusKey = document.activeElement?.dataset.focusKey;
    grid.replaceChildren();
    grid.setAttribute("aria-busy", "false");
    $("dealsGrid").replaceChildren(...deals.map(course => card(course, statistics[course.id])));
    $("dealsSection").hidden = !deals.length;
    $("seeAllDeals").hidden = onSale.length <= deals.length;
    $("coursesSection").hidden = Boolean(deals.length) && !rest.length;
    (rest.length || !deals.length ? $("coursesSection") : $("dealsSection")).querySelector(".mkt-section__head").append($("catalogTools"));
    const resultText = `${rows.length} course${rows.length === 1 ? "" : "s"}${$("filterCount").hidden ? " available" : rows.length === 1 ? " matches your filters" : " match your filters"}`;
    if ($("resultCount").textContent !== resultText) $("resultCount").textContent = resultText;
    if (!rows.length) {
        const empty = el("div", "empty-state");
        const noCatalog = !Object.values(courses).some(course => course.published && !course.archived);
        empty.append(icon("school"), el("h3", "", noCatalog ? "Your next course is on its way" : "No matching courses"),
            el("p", "muted", noCatalog ? "Teachers can publish their first course. New listings appear here automatically." : "Try another category, search or filter."));
        if (!noCatalog) {
            const reset = el("button", "text-button", "Clear all filters");
            reset.type = "button";
            reset.addEventListener("click", resetFilters);
            empty.append(reset);
        }
        grid.append(empty);
    } else rest.forEach(course => grid.append(card(course, statistics[course.id])));
    if (focusedCourse && focusKey && !$("browseLayout").hidden) {
        const replacement = [...$("catalog").querySelectorAll(".course-card")].find(card => card.dataset.courseId === focusedCourse);
        const control = replacement?.querySelector(`[data-focus-key="${focusKey}"]`);
        (control && !control.disabled ? control : $("resultCount")).focus({ preventScroll: true });
    }
    document.querySelectorAll("[data-category]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.category === category)));
    renderCart();
    renderClasses();
    renderStudio();
    if (initialCourse && authReady && (!uid || roleReady)) {
        const id = initialCourse;
        initialCourse = "";
        const course = courses[id];
        const ownCourse = role === "teacher" && course?.teacherId === uid;
        if (course && !course.archived && (course.published || ownCourse) && (!selectedTeacher || course.teacherId === selectedTeacher)) showCourse(id);
        else error("This course is no longer available for enrollment.");
    }
    if (initialStudio && role === "teacher") { initialStudio = false; setStudioView(true, false); }
    if (initialCreate && role === "teacher") {
        initialCreate = false;
        setStudioView(true, false);
        openEditor("", { name: "title" }, "", pageParams.get("create") === "free");
    }
    if (initialClasses && authReady && (!uid || roleReady)) {
        initialClasses = false;
        if (initialRoom) { const id = initialRoom; initialRoom = ""; showClassRoom(id, false); return; }
        showClasses(false);
    }
}
function syncMarketplaceNavigation() {
    const teacher = role === "teacher";
    document.body.classList.toggle("marketplace-teacher", teacher);
    $("teacherMobileNav").hidden = !teacher;
    $("teacherMobileHome").setAttribute("aria-current", !$("teacherStudio").hidden ? "page" : "false");
    document.body.classList.toggle("tutor-home", teacher && !$("teacherStudio").hidden);
    const browsing = !$("browseLayout").hidden && $("courseEditor").hidden;
    document.body.classList.toggle("marketplace-browsing", browsing);
    document.body.classList.toggle("marketplace-classes", browsing && classesView);
    $("qcnavMarketplaceStudentSidebar").hidden = teacher;
    $("qcnavMarketplaceTeacherSidebar").hidden = browsing && !classRoom.id || !teacher;
    $("cartButton").hidden = teacher;
    const classesShown = classesView && $("teacherStudio").hidden;
    [["startTeaching", "tutor-check.html?studio=1"], ["createClass", "tutor-check.html?studio=1&create=1"]]
        .forEach(([id, href]) => { $(id).href = teacher ? href : "apply-teacher.html"; });
    const params = new URLSearchParams(location.search);
    const studio = teacher && params.get("studio") === "1";
    const classes = params.get("classes") === "1";
    const homeLink = $("qcnavHomeLink");
    const currentLink = (link, active) => {
        if (!link) return;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    };
    if (homeLink) {
        homeLink.href = teacher ? "tutor-check.html?studio=1" : "index.html";
        currentLink(homeLink, studio);
    }
    currentLink($("browseTab"), !studio && (teacher || !classesShown));
    currentLink($("classesTab"), classesShown);
    $("qcnavMarketplaceStudentSidebar").querySelectorAll('[href^="tutor-check.html"]').forEach(link => currentLink(link, link.search.includes("classes=1") === classesShown));
    currentLink($("classesTab"), classesShown);
    const teacherLinks = $("qcnavMarketplaceTeacherSidebar");
    if (teacherLinks) {
        teacherLinks.querySelectorAll(".qcnav-item").forEach(link => currentLink(link, false));
        const hash = location.hash.slice(1);
        const activeTeacherLink = hash
            ? [...teacherLinks.querySelectorAll(".qcnav-item")].find(link => link.hash === `#${hash}`)
            : classes ? [...teacherLinks.querySelectorAll(".qcnav-item")].find(link => link.hash === "#teacherInbox")
                : studio ? teacherLinks.querySelector(".qcnav-item")
                    : [...teacherLinks.querySelectorAll(".qcnav-item")].find(link => link.getAttribute("href") === "tutor-check.html");
        currentLink(activeTeacherLink, true);
    }
}
window.addEventListener("hashchange", syncMarketplaceNavigation);
window.addEventListener("qcnav:rolechange", syncMarketplaceNavigation);
function row(title, description) {
    const node = el("div", "request-row");
    const text = el("div");
    text.append(el("h3", "", title), el("p", "muted", description));
    node.append(text);
    return node;
}
function renderCart() {
    const items = $("cartItems");
    items.replaceChildren();
    let total = 0, validCount = 0;
    Object.keys(library.cart || {}).forEach(id => {
        const course = courses[id];
        const available = course?.published && !course.archived && course.teacherId !== uid;
        const node = row(course?.title || "Unavailable course", available ? priceText(course.price) : "No longer open for enrollment");
        if (available) { total += course.price; validCount++; }
        node.append(action("Remove", "text-button", () => toggleLibrary("cart", id, false), $("cartError")));
        items.append(node);
    });
    if (!items.children.length) items.append(el("p", "muted", "Your cart is empty. Add courses you would like to join."));
    $("cartTotal").textContent = `Total: ${rupiah(total)}`;
    $("checkoutButton").textContent = validCount && !total ? "Join for free" : "Request enrollment";
    $("checkoutButton").disabled = checkoutBusy || !validCount || !uid;
}
const COURSE_FORMATS = { private: "1-on-1 Live Class", group: "Group Live Class", self: "Self-Paced", package: "Package" };
const CLASS_STATUS = {
    accepted: ["Active", "class-status--active"],
    pending: ["Waiting for teacher", "class-status--pending"],
    declined: ["Declined", "class-status--closed"],
    cancelled: ["Cancelled", "class-status--closed"]
};
let classTab = "", scheduleExpanded = false;
const CLASS_TABS = [["active", "My Class", "player-play"], ["upcoming", "Upcoming", "calendar-event"], ["completed", "Completed", "circle-check"], ["closed", "Closed", "circle-x"]];
const curriculumLines = course => String(course?.curriculum || "").split(/\r?\n/).filter(line => line.trim());
/* Learners tick lessons off themselves; the count stays in this browser. */
const progressKey = () => `qc-class-progress:${uid}`;
function lessonProgress() {
    try { return JSON.parse(localStorage.getItem(progressKey())) || {}; } catch { return {}; }
}
function classProgress(courseId) {
    const total = curriculumLines(courses[courseId]).length;
    const done = Math.min(Math.max(Number(lessonProgress()[courseId]) || 0, 0), total);
    return { total, done, percent: total ? Math.round(done / total * 100) : 0 };
}
function setLessonsDone(courseId, done) {
    try { localStorage.setItem(progressKey(), JSON.stringify({ ...lessonProgress(), [courseId]: done })); }
    catch { throw new Error("This browser could not save your progress."); }
    renderClasses();
}
function classGroup(request) {
    if (request.status === "pending") return "upcoming";
    if (request.status !== "accepted") return "closed";
    const { total, done } = classProgress(request.courseId);
    if (total && done === total) return "completed";
    const start = courses[request.courseId]?.startDate;
    return start && new Date(`${start}T00:00:00`) > new Date() ? "upcoming" : "active";
}
const shortDate = value => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(value);
/* A large play button and the real length replace the browser controls until the intro starts. */
function classMedia(course) {
    const media = el("div", "class-card-media");
    media.append(course ? cover(course) : el("div", "course-cover course-cover--fallback"));
    const video = media.querySelector("video");
    if (!video) return media;
    video.controls = false;
    const play = action("", "class-play", () => { video.controls = true; play.remove(); length.remove(); return video.play(); });
    play.append(icon("player-play-filled"));
    play.setAttribute("aria-label", `Play the intro of ${course.title}`);
    const length = el("span", "class-length");
    length.hidden = true;
    video.addEventListener("loadedmetadata", () => {
        if (!Number.isFinite(video.duration)) return;
        const seconds = Math.round(video.duration);
        length.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
        length.hidden = false;
    });
    video.addEventListener("error", () => { play.remove(); length.remove(); }, { once: true });
    media.append(play, length);
    return media;
}
function classAvatar(course) {
    const avatar = el("span", "class-card-avatar", courseTeacher(course).trim().charAt(0).toUpperCase());
    avatar.setAttribute("aria-hidden", "true");
    const photo = teacherIdentities[course.teacherId]?.photoURL;
    if (photo) {
        const image = el("img"); image.src = photo; image.alt = ""; image.loading = "lazy";
        image.addEventListener("error", () => image.remove(), { once: true });
        avatar.append(image);
    }
    return avatar;
}
/* Teachers can also put a public meeting link in the course's schedule or access details. */
const meetingLink = course => String(course.schedule || "").match(/https:\/\/[^\s<>"')]+/)?.[0].replace(/[.,;]+$/, "") || "";
function classCard(id, request) {
    const course = courses[request.courseId];
    const group = classGroup(request);
    const accepted = request.status === "accepted";
    const title = request.agreement?.courseTitle || course?.title || "Course unavailable";
    let [label, tone] = CLASS_STATUS[request.status] || [request.status, "class-status--closed"];
    if (group === "completed") label = "Completed";
    else if (accepted && group === "upcoming") label = `Starts ${shortDate(new Date(`${course.startDate}T00:00:00`))}`;
    const node = el("article", "class-card");
    node.dataset.requestId = id;
    const body = el("div", "class-card-body");
    body.append(el("span", `class-status ${tone}`, label), el("h3", "", title));
    if (course) {
        const name = courseTeacher(course);
        const teacher = el("p", "class-card-teacher");
        teacher.append(classAvatar(course), `by ${name}`);
        const statistics = stats()[request.courseId];
        const rating = el("p", "class-card-rating");
        rating.append(icon(statistics.count ? "star-filled" : "star"), statistics.count
            ? `${statistics.rating.toFixed(1)} (${statistics.count} review${statistics.count === 1 ? "" : "s"})` : "No reviews yet");
        body.append(teacher, rating);
    }
    const { total, done, percent } = classProgress(request.courseId);
    if (accepted && total) {
        const progress = el("div", "class-progress");
        const bar = el("div", "class-progress-bar");
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-label", `Your progress in ${title}`);
        bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100"); bar.setAttribute("aria-valuenow", String(percent));
        const fill = el("span"); fill.style.width = `${percent}%`; bar.append(fill);
        progress.append(el("p", "", `Your Progress · ${done} of ${total} lesson${total === 1 ? "" : "s"}`), bar, el("strong", "", `${percent}%`));
        body.append(progress);
    } else if (request.status === "pending") body.append(el("p", "class-card-note", `Requested at ${rupiah(request.price)}. No payment has been collected.`));
    if (request.agreement) {
        const terms = el("details", "class-terms");
        terms.append(el("summary", "", "Course agreement"), el("p", "detail-copy", agreementText(request.agreement)));
        body.append(terms);
    }

    const menu = el("details", "class-menu");
    const toggle = el("summary"); toggle.append(icon("dots-vertical"));
    toggle.setAttribute("aria-label", `More options for ${title}`); toggle.dataset.focusKey = "menu";
    const list = el("div", "class-menu-list");
    const item = (text, glyph, callback) => {
        const button = action(text, "", callback, $("classesError"));
        button.prepend(icon(glyph)); button.dataset.focusKey = "menu"; list.append(button);
        return button;
    };
    const itemLink = (text, glyph, href) => { const link = el("a", "", text); link.href = href; link.prepend(icon(glyph)); list.append(link); };
    if (accepted && done < total) item("Mark next lesson done", "circle-check", () => setLessonsDone(request.courseId, done + 1));
    if (accepted && done) item("Undo last lesson", "arrow-back-up", () => setLessonsDone(request.courseId, done - 1));
    if (accepted && course) item("Course page", "book-2", () => showCourse(request.courseId));
    if (accepted) itemLink("Message teacher", "message-circle", `message.html?to=${encodeURIComponent(request.teacherId)}`);
    itemLink("Teacher profile", "user", `profile.html?uid=${encodeURIComponent(request.teacherId)}`);
    if (request.status === "pending") item("Cancel request", "x", () => changeRequest(id, "cancelled")).classList.add("is-danger");
    menu.append(toggle, list);
    node.append(classMedia(course), body, menu);
    if (course) {
        const open = action(`${accepted ? group === "completed" ? "Review Class" : "Continue Learning" : "View Course"} →`, "class-open", () => accepted ? showClassRoom(request.courseId) : showCourse(request.courseId));
        open.setAttribute("aria-label", `${open.textContent.replace(" →", "")}: ${title}`);
        open.dataset.focusKey = "open";
        node.append(open);
    }
    return node;
}
function renderClassSchedule() {
    const target = $("classSchedule");
    const accepted = Object.values(requests).filter(request => request.status === "accepted" && courses[request.courseId] && classGroup(request) !== "completed");
    const sessions = accepted.flatMap(request => upcomingSessions(courses[request.courseId], { until: request.agreement?.completionDeadline })
        .map(date => ({ date, request, course: courses[request.courseId] }))).sort((a, b) => a.date - b.date);
    $("scheduleAll").hidden = sessions.length < 2;
    $("scheduleAll").setAttribute("aria-expanded", String(scheduleExpanded));
    $("scheduleAll").textContent = scheduleExpanded ? "Show Less" : "See All →";
    target.replaceChildren();
    if (!sessions.length) {
        target.append(el("p", "class-schedule-empty", accepted.length ? "Your teacher has not set class dates yet. Message them to agree on a time." : "Your next class appears here once a teacher accepts your request."));
        return;
    }
    sessions.slice(0, scheduleExpanded ? 6 : 1).forEach(({ date, request, course }, index) => {
        const row = el("div", "class-session");
        const day = el("time", "class-session-date");
        day.dateTime = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        day.append(el("span", "", new Intl.DateTimeFormat("en", { month: "short" }).format(date)), el("strong", "", String(date.getDate())));
        const copy = el("div");
        copy.append(el("h4", "", course.title), el("p", "", course.startTime ? [course.startTime, course.endTime].filter(Boolean).join(" – ") : "Time to be arranged"));
        if (course.mode) {
            const mode = el("p", "", course.mode === "online" ? "Online" : "In person");
            mode.prepend(icon(course.mode === "online" ? "video" : "map-pin"));
            copy.append(mode);
        }
        row.append(day, copy);
        target.append(row);
        if (index) return;
        const meeting = meetingLink(course);
        const join = el("a", "class-join", meeting ? "Join Class" : "Ask for Class Link");
        join.href = meeting || `message.html?to=${encodeURIComponent(request.teacherId)}`;
        if (meeting) { join.target = "_blank"; join.rel = "noopener noreferrer"; }
        join.prepend(icon(meeting ? "video-filled" : "message-circle"));
        if (meeting || course.mode !== "offline") target.append(join);
    });
}
function renderClasses() {
    classRoom.render();
    if ($("myClasses").hidden) return;
    const content = $("classesContent"), tabs = $("classTabs");
    const focused = $("myClasses").contains(document.activeElement) ? document.activeElement : null;
    const focusRequest = focused?.closest(".class-card")?.dataset.requestId;
    const focusKey = focused?.dataset.focusKey, focusTab = focused?.dataset.classTab;
    const rows = Object.entries(requests).sort(([, a], [, b]) => (b.createdAt || 0) - (a.createdAt || 0));
    const groups = Object.fromEntries(CLASS_TABS.map(([id]) => [id, []]));
    rows.forEach(row => groups[classGroup(row[1])].push(row));
    const ready = authReady && Boolean(uid) && requestsReady && catalogReady;
    content.replaceChildren();
    tabs.hidden = !ready || !rows.length;
    renderClassSchedule();
    const firstActive = rows.find(([, request]) => request.status === "accepted");
    $("quickMessage").href = firstActive ? `message.html?to=${encodeURIComponent(firstActive[1].teacherId)}` : "message.html";
    const emptyState = (glyph, title, text, linkText, href) => {
        const empty = el("div", "empty-state");
        empty.append(icon(glyph), el("h3", "", title), el("p", "muted", text));
        const link = el("a", "primary class-empty-action", linkText);
        link.href = href;
        if (href === "tutor-check.html") link.addEventListener("click", event => { event.preventDefault(); openCatalog(); });
        empty.append(link);
        return empty;
    };
    if (authReady && !uid) {
        content.append(emptyState("lock", "Sign in to see your classes", "Your accepted classes and enrollment requests appear here after you sign in.", "Sign in", "signup.html"));
        return;
    }
    content.setAttribute("aria-busy", String(!ready));
    if (!ready) {
        content.append(el("div", "skeleton class-skeleton"), el("div", "skeleton class-skeleton"));
        return;
    }
    if (!rows.length) {
        content.append(emptyState("school", "No classes yet", "Join a free class right away, or send a request for a course you like. Accepted classes appear here.", "Browse courses", "tutor-check.html"));
        return;
    }
    if (!classTab || classTab === "closed" && !groups.closed.length) classTab = CLASS_TABS.find(([id]) => groups[id].length)[0];
    tabs.replaceChildren(...CLASS_TABS.filter(([id]) => id !== "closed" || groups.closed.length).map(([id, label, glyph]) => {
        const button = action(`${label} (${groups[id].length})`, id === classTab ? "active" : "", () => { classTab = id; renderClasses(); });
        button.prepend(icon(glyph));
        button.dataset.classTab = id;
        button.setAttribute("aria-pressed", String(id === classTab));
        return button;
    }));
    const list = el("div", "class-list");
    groups[classTab].forEach(([id, request]) => list.append(classCard(id, request)));
    if (!groups[classTab].length) list.append(el("p", "class-none", {
        active: "No class is running right now. Check Upcoming for classes that start later.",
        upcoming: "No upcoming classes or waiting requests.",
        completed: "Classes move here once you mark every lesson as done."
    }[classTab]));
    content.append(list);
    if (focusTab) tabs.querySelector(`[data-class-tab="${focusTab}"]`)?.focus({ preventScroll: true });
    else if (focusRequest && focusKey) {
        const card = [...content.querySelectorAll(".class-card")].find(node => node.dataset.requestId === focusRequest);
        const control = card?.querySelector(`[data-focus-key="${focusKey}"]`);
        (control && !control.disabled ? control : tabs.querySelector(".active")).focus({ preventScroll: true });
    }
}
function toggleSchedule(open) {
    scheduleExpanded = open;
    renderClassSchedule();
}
$("scheduleAll").addEventListener("click", () => toggleSchedule(!scheduleExpanded));
$("exploreCourses").addEventListener("click", () => openCatalog());
$("quickCourses").addEventListener("click", () => {
    classTab = "active";
    renderClasses();
    const target = $("classTabs").querySelector(".active") || $("classesContent");
    target.scrollIntoView({ block: "center" });
    target.focus?.({ preventScroll: true });
});
$("quickSchedule").addEventListener("click", () => {
    toggleSchedule(true);
    $("classScheduleTitle").scrollIntoView({ block: "center" });
    $("classScheduleTitle").focus({ preventScroll: true });
});
document.addEventListener("click", event => document.querySelectorAll(".class-menu[open]").forEach(menu => { if (!menu.contains(event.target)) menu.open = false; }));
document.addEventListener("keydown", event => {
    const menu = event.key === "Escape" && document.querySelector(".class-menu[open]");
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary").focus();
});
const studioExpanded = { classes: false, courses: false, activity: false };
function studioMore(id, key, needed, label) {
    $(id).hidden = !needed;
    $(id).setAttribute("aria-expanded", String(studioExpanded[key]));
    $(id).textContent = studioExpanded[key] ? "Show Less" : label;
}
for (const [id, key] of [["studioClassesAll", "classes"], ["studioCoursesAll", "courses"], ["studioActivityAll", "activity"]]) {
    $(id).addEventListener("click", () => { studioExpanded[key] = !studioExpanded[key]; renderStudio(); });
}
$("studioEarningsPeriod").addEventListener("change", renderStudioEarnings);
$("studioEarningsDetails").addEventListener("click", () => {
    $("teacherEnrollmentFilter").value = "accepted";
    renderStudio();
    $("teacherInbox").closest("section").scrollIntoView({ block: "start" });
    $("teacherEnrollmentFilter").focus({ preventScroll: true });
});
/* Dated classes come first; live classes with learners but no dates follow. */
function studioSessions(ownedRows, accepted) {
    const rows = ownedRows.filter(([, course]) => course.type === "live" && !course.archived).map(([id, course]) => ({
        id, course, learners: accepted.filter(request => request.courseId === id)
    })).filter(row => row.course.published || row.learners.length);
    const dated = rows.flatMap(row => upcomingSessions(row.course, { limit: 7 }).map(date => ({ ...row, date }))).sort((a, b) => a.date - b.date);
    const undated = rows.filter(row => row.learners.length && !dated.some(session => session.id === row.id));
    return { dated, undated };
}
function renderStudioMetrics({ accepted, pending, averageRating, ownedReviews }, { dated }) {
    const now = new Date();
    const monthStart = +new Date(now.getFullYear(), now.getMonth(), 1);
    const joined = new Set(accepted.filter(request => request.createdAt >= monthStart).map(request => request.studentId)).size;
    const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
    const metrics = $("studioMetrics");
    metrics.replaceChildren();
    [
        ["users-group", new Set(accepted.map(request => request.studentId)).size, "Total Students",
            pending.length ? `${pending.length} request${pending.length === 1 ? "" : "s"} waiting` : joined ? `↑ ${joined} this month` : "", Boolean(!pending.length && joined)],
        ["calendar-event", dated.filter(session => session.date < week).length, "Upcoming Classes", "Next 7 days"],
        ["star-filled", averageRating === null ? "–" : averageRating.toFixed(1), "Average Rating",
            ownedReviews.length ? `${ownedReviews.length} review${ownedReviews.length === 1 ? "" : "s"}` : "No reviews yet"],
        ["wallet", rupiah(accepted.reduce((sum, request) => sum + (Number(request.price) || 0), 0)), "Est. Earnings", "All time"]
    ].forEach(([glyph, value, label, note, up]) => {
        const metric = el("article", "studio-metric");
        metric.dataset.metric = glyph;
        const copy = el("div");
        copy.append(el("strong", "", String(value)), el("p", "", label));
        metric.append(icon(glyph), copy, el("span", up ? "is-up" : "", note));
        metrics.append(metric);
    });
}
function renderStudioEarnings() {
    const months = monthlyEarnings(Object.values(inbox));
    const period = $("studioEarningsPeriod").value;
    const at = period === "last" ? 10 : 11;
    const total = period === "year" ? months.reduce((sum, month) => sum + month.total, 0) : months[at].total;
    const before = months[at - 1].total;
    $("studioEarningsTotal").textContent = rupiah(total);
    const change = before ? Math.round((total / before - 1) * 100) : null;
    $("studioEarningsNote").textContent = period === "year" ? "Across the last 12 months"
        : change === null ? "Nothing to compare with the month before" : !change ? "Same as the month before" : `${change < 0 ? "↓" : "↑"} ${Math.abs(change)}% from the month before`;
    const chart = $("studioEarningsChart");
    const peak = Math.max(...months.map(month => month.total), 1);
    const name = new Intl.DateTimeFormat("en", { month: "short", year: "numeric" });
    chart.replaceChildren(...months.map((month, index) => {
        const bar = el("span", period === "year" || index === at ? "is-current" : "");
        bar.style.setProperty("--bar", `${Math.max(month.total / peak * 100, 5)}%`);
        bar.title = `${name.format(month.date)}: ${rupiah(month.total)}`;
        bar.append(el("i"), el("small", "", name.format(month.date).slice(0, 1)));
        return bar;
    }));
    chart.setAttribute("aria-label", `Estimated earnings by month. ${months.filter(month => month.total).map(month => `${name.format(month.date)}: ${rupiah(month.total)}`).join(", ") || "None yet"}.`);
}
function renderStudioClasses({ dated, undated }) {
    const target = $("studioClasses");
    const rows = [...dated, ...undated];
    target.replaceChildren();
    rows.slice(0, studioExpanded.classes ? 12 : 3).forEach(({ id, course, learners, date }) => {
        const row = el("div", "studio-class");
        const day = el(date ? "time" : "div", "studio-class-date");
        if (date) {
            day.dateTime = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
            day.append(el("strong", "", new Intl.DateTimeFormat("en", { weekday: "short" }).format(date)), el("span", "", new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(date)));
        } else day.append(el("strong", "", "Date"), el("span", "", "Not set"));
        const faces = el("div", "studio-class-faces");
        faces.setAttribute("aria-hidden", "true");
        learners.slice(0, 2).forEach(request => faces.append(el("span", "", (request.studentName || "L").trim().charAt(0).toUpperCase())));
        if (!learners.length) { faces.append(el("span", "is-empty")); faces.lastChild.append(icon("user")); }
        const copy = el("div", "studio-class-copy");
        const title = el("h4", "", course.title);
        copy.append(title);
        if (course.mode) {
            const mode = el("span", "studio-class-mode", course.mode === "online" ? "Online" : "In person");
            mode.prepend(icon(course.mode === "online" ? "video" : "map-pin"));
            copy.append(mode);
        }
        const time = course.startTime ? [course.startTime, course.endTime].filter(Boolean).join(" – ") : course.schedule || "Time not set";
        copy.append(el("p", "", `${time} • ${learners.length} Student${learners.length === 1 ? "" : "s"}`));
        const meeting = date?.toDateString() === new Date().toDateString()
            && String(course.schedule || "").match(/https:\/\/[^\s<>"')]+/)?.[0].replace(/[.,;]+$/, "");
        let open;
        if (meeting) {
            open = el("a", "primary studio-class-open", "Join Class →");
            open.href = meeting;
            open.target = "_blank";
            open.rel = "noopener noreferrer";
        } else open = action("View Details →", "studio-class-open", () => showCourse(id));
        row.append(day, faces, copy, open);
        target.append(row);
    });
    if (!rows.length) target.append(el("p", "studio-empty-note", "No classes planned yet. Add class days and a start date to a live course and they will appear here."));
    studioMore("studioClassesAll", "classes", rows.length > 3, "See All →");
}
function timeAgo(at) {
    const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
    if (minutes < 1) return "Now";
    if (minutes < 60) return `${minutes}m ago`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
    if (minutes < 10080) return `${Math.floor(minutes / 1440)}d ago`;
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(at);
}
function renderStudioActivity(ownedRows) {
    const verbs = { pending: "asked to join your class", accepted: "is in your class", declined: "was declined", cancelled: "cancelled their request" };
    const events = Object.values(inbox).map(request => ({
        at: request.updatedAt || request.createdAt, detail: courses[request.courseId]?.title || "A course",
        text: `${request.studentName || "A learner"} ${request.price === 0 && request.status === "accepted" ? "joined your free class" : verbs[request.status] || "updated a request"}`
    }));
    ownedRows.forEach(([id, course]) => Object.values(reviews[id] || {}).forEach(review => {
        events.push({ at: review.updatedAt, detail: course.title, star: true, text: `${review.studentName || "A learner"} left a ${review.rating}-star review` });
    }));
    const target = $("studioActivity");
    target.replaceChildren();
    events.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, studioExpanded.activity ? 15 : 4).forEach(event => {
        const item = el("div", "studio-event");
        const copy = el("div");
        const detail = el("p", "", event.detail);
        if (event.star) detail.prepend(icon("star-filled"));
        copy.append(el("strong", "", event.text), detail);
        item.append(copy);
        if (Number.isFinite(event.at)) {
            const time = el("time", "", timeAgo(event.at));
            time.dateTime = new Date(event.at).toISOString();
            item.append(time);
        }
        target.append(item);
    });
    if (!events.length) target.append(el("p", "studio-empty-note", "New requests and learner reviews will appear here."));
    studioMore("studioActivityAll", "activity", events.length > 4, "View All Activity →");
}
function renderStudio() {
    if (role !== "teacher") { $("teacherStudio").hidden = true; return; }
    renderVerificationStatus();
    const ownedRows = Object.entries(courses).filter(([, course]) => course.teacherId === uid);
    const ownedReviews = ownedRows.flatMap(([id]) => Object.values(reviews[id] || {}).filter(review => Number.isInteger(review.rating) && review.rating >= 1 && review.rating <= 5));
    const accepted = Object.values(inbox).filter(request => request.status === "accepted");
    const pending = Object.values(inbox).filter(request => request.status === "pending");
    const averageRating = ownedReviews.length ? ownedReviews.reduce((sum, review) => sum + review.rating, 0) / ownedReviews.length : null;
    $("studioTeacherName").textContent = auth.currentUser?.displayName?.trim() || "Teacher";
    const hour = new Date().getHours();
    $("studioGreeting").textContent = hour < 12 ? "Good Morning" : hour < 18 ? "Good Afternoon" : "Good Evening";
    const sessions = studioSessions(ownedRows, accepted);
    renderStudioMetrics({ accepted, pending, averageRating, ownedReviews }, sessions);
    renderStudioEarnings();
    const owned = $("ownCourses");
    owned.replaceChildren();
    const visibleRows = ownedRows.filter(([, course]) => studioCourseFilter === "all"
        || studioCourseFilter === "archived" && course.archived
        || studioCourseFilter === "published" && course.published && !course.archived
        || studioCourseFilter === "draft" && !course.published && !course.archived);
    $("studioCourseFilters").querySelectorAll("[data-studio-filter]").forEach(button => {
        button.setAttribute("aria-pressed", String(button.dataset.studioFilter === studioCourseFilter));
    });
    $("studioCourseCount").textContent = `${visibleRows.length} course${visibleRows.length === 1 ? "" : "s"}`;
    visibleRows.sort(([, a], [, b]) => (b.published && !b.archived) - (a.published && !a.archived) || (b.createdAt || 0) - (a.createdAt || 0));
    visibleRows.forEach(([id, course]) => {
        const node = el("article", "studio-course");
        const media = el("div", "studio-course-media");
        media.append(cover(course), el("span", "studio-course-tag", TUTOR_CATEGORIES.find(([key]) => key === course.category)?.[1] || "English"));
        media.lastChild.dataset.category = course.category;
        node.append(media);
        const content = el("div", "studio-course-copy");
        const rating = stats()[id];
        const learners = Object.values(inbox).filter(request => request.courseId === id && request.status === "accepted").length;
        const facts = el("p", "studio-course-facts");
        if (rating?.rating) facts.append(icon("star-filled"), `${rating.rating.toFixed(1)} `);
        facts.append(`${rating?.rating ? "(" : ""}${learners} student${learners === 1 ? "" : "s"}${rating?.rating ? ")" : " · No reviews yet"}`);
        content.append(
            el("span", `course-state${course.archived ? " is-archived" : course.published ? " is-published" : ""}`, course.archived ? "Archived" : course.published ? "Published" : "Paused"),
            el("h4", "", course.title), facts, price(course)
        );
        const actions = el("div", "row-actions");
        if (course.archived) actions.append(action("Restore as paused", "text-button", () => updateCourseState(id, "paused")));
        else {
            actions.append(action("Edit Course →", "primary", () => openEditor(id)),
                action("Open Class", "text-button", () => showClassRoom(id)),
                action(course.published ? "Pause" : "Publish", "text-button", () => updateCourseState(id, course.published ? "paused" : "published")),
                action("Archive", "text-button", () => {
                    archiveId = id; $("archiveCourseName").textContent = course.title; $("archiveError").hidden = true;
                    openDialog("archiveDialog"); $("archiveCancel").focus();
                }));
        }
        content.append(actions);
        node.append(content);
        owned.append(node);
    });
    if (studioCourseFilter === "all" || studioCourseFilter === "draft") {
        Object.entries(drafts).sort(([, a], [, b]) => b.updatedAt - a.updatedAt).forEach(([id, draft]) => {
            const node = el("article", "studio-course");
            const content = el("div", "studio-course-copy");
            content.append(el("span", "course-state", "Private draft"), el("h4", "", draft.title || "Untitled course"),
                el("p", "muted", "Only you can see this saved work. Publishing requires complete course details."));
            const actions = el("div", "row-actions");
            actions.append(action("Resume draft", "text-button", () => openEditor(draft.courseId, { name: "title" }, id)),
                action("Delete draft", "text-button", async () => {
                    if (!window.confirm(`Delete the private draft "${draft.title || "Untitled course"}"? The published course will not change.`)) return;
                    const current = version;
                    await deleteCourseDraft(id);
                    if (draft.previewPath?.startsWith("tutor-drafts/")) {
                        try { await deleteObject(storageRef(storage, draft.previewPath)); }
                        catch (failure) {
                            console.error("[TutorCheck] Deleted draft media cleanup failed:", failure);
                            if (current === version) error("Draft deleted, but its private preview could not be removed from storage.");
                        }
                    }
                }));
            content.append(actions);
            node.append(content);
            owned.append(node);
        });
        const count = visibleRows.length + Object.keys(drafts).length;
        $("studioCourseCount").textContent = `${count} course${count === 1 ? "" : "s"}`;
    }
    if (!owned.children.length) {
        const empty = el("div", "studio-empty");
        empty.append(icon("book-upload"), el("h4", "", ownedRows.length ? "No courses in this view" : "Your first course starts here"),
            el("p", "muted", ownedRows.length ? "Choose another filter to see your courses." : "Choose Create a course to fill in your live course template."));
        owned.append(empty);
    }
    const allCourses = [...owned.children].filter(node => node.matches(".studio-course"));
    allCourses.forEach((node, index) => { node.hidden = !studioExpanded.courses && index > 2; });
    studioMore("studioCoursesAll", "courses", allCourses.length > 3, "See All →");
    renderStudioClasses(sessions);
    renderStudioActivity(ownedRows);
    const items = $("teacherInbox");
    items.replaceChildren();
    const enrollmentLabels = { "": "All enrollments", pending: "Pending requests", accepted: "Accepted learners", declined: "Declined requests", cancelled: "Cancelled requests" };
    for (const option of $("teacherEnrollmentFilter").options) {
        const count = Object.values(inbox).filter(request => !option.value || request.status === option.value).length;
        option.textContent = `${enrollmentLabels[option.value]} (${count})`;
    }
    Object.entries(inbox).sort(([, a], [, b]) => b.createdAt - a.createdAt).forEach(([id, request]) => {
        if ($("teacherEnrollmentFilter").value && request.status !== $("teacherEnrollmentFilter").value) return;
        const node = row(`${request.studentName} - ${request.agreement?.courseTitle || courses[request.courseId]?.title || "Course"}`, `${request.status} | ${priceText(request.price)}`);
        if (request.agreement) node.append(agreementSection(request.agreement));
        const buttons = el("div", "row-actions");
        if (request.status === "pending") {
            buttons.append(action("Accept", "primary", () => changeRequest(id, "accepted")), action("Decline", "", () => changeRequest(id, "declined")));
        }
        const contact = el("a", "", "Learner profile");
        contact.href = `profile.html?uid=${encodeURIComponent(request.studentId)}`;
        buttons.append(contact);
        const message = el("a", "", "Message learner");
        message.href = `message.html?to=${encodeURIComponent(request.studentId)}`;
        buttons.append(message);
        node.append(buttons);
        items.append(node);
    });
    if (!items.children.length) items.append(el("p", "muted", $("teacherEnrollmentFilter").value ? "No enrollments with this status." : "Enrollment requests will appear here in real time."));
}
function renderVerificationStatus() {
    const status = verificationStatus.status;
    const messages = {
        loading: "Loading your profile review status...",
        unavailable: "Profile review status is unavailable. Refresh to try again.",
        not_requested: "Your public teacher profile has not been reviewed.",
        pending: "Your request is waiting for moderator review.",
        verified: "A Quick Check moderator reviewed this tutor profile. This badge is not a guarantee of course quality or payment protection.",
        rejected: verificationStatus.reviewerNote
            ? `Review not approved: ${verificationStatus.reviewerNote}`
            : "Your profile review was not approved. Update your public teaching profile before requesting another review."
    };
    $("verificationStatus").textContent = verificationBusy ? "Sending your profile review request..." : messages[status] || "Profile review status is unavailable.";
    const cooldown = Number.isFinite(verificationStatus.requestedAt) &&
        Date.now() - verificationStatus.requestedAt < 24 * 60 * 60 * 1000;
    const canRequest = status === "not_requested" || status === "rejected" && !cooldown;
    $("requestVerificationButton").hidden = !canRequest;
    $("requestVerificationButton").disabled = verificationBusy || verificationLoading;
    $("refreshVerificationButton").disabled = verificationBusy || verificationLoading;
    if (status === "rejected" && cooldown) $("verificationStatus").textContent += " You can request another review 24 hours after your previous request.";
}
async function loadTutorVerificationStatus(expectedVersion) {
    if (verificationLoading || verificationBusy || expectedVersion !== version) return;
    verificationLoading = true;
    renderVerificationStatus();
    try {
        const status = await getTutorVerificationStatus();
        if (expectedVersion !== version) return;
        verificationStatus = status;
        $("verificationError").hidden = true;
    } catch (failure) {
        if (expectedVersion !== version) return;
        console.error("[TutorCheck] Tutor review status failed:", failure);
        $("verificationError").textContent = `Profile review status could not load. ${failure.message}`;
        $("verificationError").hidden = false;
        verificationStatus = { status: "unavailable" };
    } finally {
        if (expectedVersion === version) {
            verificationLoading = false;
            renderVerificationStatus();
        }
    }
}
async function loadModeratorVerificationQueue(expectedVersion) {
    if (expectedVersion !== version || !isMarketplaceModerator) return;
    $("refreshModeratorQueue").disabled = true;
    const queue = $("moderatorVerificationQueue");
    queue.replaceChildren(el("p", "muted", "Loading review requests…"));
    $("moderatorVerificationError").hidden = true;
    try {
        const requests = await listTutorVerificationRequests();
        if (expectedVersion !== version) return;
        queue.replaceChildren();
        if (!requests.length) {
            queue.append(el("p", "muted", "There are no pending tutor profile reviews."));
            return;
        }
        requests.forEach(request => {
            const item = el("article", "verification-queue-item");
            item.append(el("h3", "", request.displayName));
            const email = el("a", "", request.email || "No account email available");
            if (request.email) email.href = `mailto:${request.email}`;
            item.append(email);
            if (request.qualification) item.append(el("p", "muted", request.qualification));
            if (request.experience !== null) item.append(el("p", "muted", `${request.experience} years of experience (self-reported)`));
            if (request.about) item.append(el("p", "muted", request.about));
            const note = el("textarea", "verification-note");
            note.maxLength = 500;
            note.rows = 2;
            note.placeholder = "Review note (rejection reasons are shared with the tutor)";
            note.setAttribute("aria-label", `Moderator note for ${request.displayName}`);
            const actions = el("div", "row-actions");
            actions.append(
                action("Approve profile review", "primary", async () => {
                    if (expectedVersion !== version) return;
                    await reviewTutorVerification(request.uid, "verified", note.value);
                    await loadModeratorVerificationQueue(expectedVersion);
                }, $("moderatorVerificationError")),
                action("Reject", "", async () => {
                    if (expectedVersion !== version) return;
                    if (!note.value.trim()) throw new Error("Add a short reason before rejecting this request.");
                    await reviewTutorVerification(request.uid, "rejected", note.value);
                    await loadModeratorVerificationQueue(expectedVersion);
                }, $("moderatorVerificationError"))
            );
            item.append(note, actions);
            queue.append(item);
        });
    } catch (failure) {
        if (expectedVersion !== version) return;
        console.error("[TutorCheck] Tutor review queue failed:", failure);
        queue.replaceChildren();
        $("moderatorVerificationError").textContent = `Tutor review requests could not load. ${failure.message}`;
        $("moderatorVerificationError").hidden = false;
    } finally {
        if (expectedVersion === version) $("refreshModeratorQueue").disabled = false;
    }
}
async function loadModeratorAccess(user, expectedVersion) {
    try {
        const token = await user.getIdTokenResult();
        if (expectedVersion !== version) return;
        isMarketplaceModerator = token.claims.role === "developer" &&
            token.claims.email === "quickcheck.edu@gmail.com" && user.emailVerified;
        $("moderatorVerificationPanel").hidden = !isMarketplaceModerator;
        if (isMarketplaceModerator) await loadModeratorVerificationQueue(expectedVersion);
    } catch (failure) {
        if (expectedVersion !== version) return;
        console.error("[TutorCheck] Moderator access could not be checked:", failure);
        $("moderatorVerificationPanel").hidden = true;
    }
}
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
function rememberScroll() {
    history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, "");
}
function userHasFocus() {
    const active = document.activeElement;
    return Boolean(active && active !== document.body);
}
function revealView(view, heading, title, moveFocus) {
    document.title = `${title ? `${title} | ` : ""}Market | Quick Check`;
    if (!reduceMotion.matches) {
        view.classList.remove("view-enter");
        void view.offsetWidth;
        view.classList.add("view-enter");
        view.addEventListener("animationend", () => view.classList.remove("view-enter"), { once: true });
    }
    if (!moveFocus || !heading || heading.closest("[hidden]")) return;
    if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
}
function showCourse(id, scroll = true) {
    if (!$("courseEditor").hidden) return requestEditorExit(() => showCourse(id, scroll));
    const moveFocus = userHasFocus() && !$("coursePage").contains(document.activeElement);
    const changing = $("coursePage").hidden || detailId !== id;
    detailProfileStop();
    if (courses[detailId]?.teacherId !== courses[id]?.teacherId) { detailProfile = {}; detailProfileReady = false; }
    detailId = id;
    const url = new URL(location.href);
    if (url.searchParams.get("course") !== id || url.searchParams.has("studio") || url.searchParams.has("classes") || url.searchParams.has("class")) {
        url.searchParams.set("course", id);
        url.searchParams.delete("studio");
        url.searchParams.delete("classes");
        url.searchParams.delete("class");
        rememberScroll();
        history.pushState({ marketplaceCourse: id }, "", url);
    }
    $("browseLayout").hidden = true;
    $("coursePage").hidden = false;
    $("teacherStudio").hidden = true;
    syncMarketplaceNavigation();
    renderDetail();
    if (scroll) $("coursePage").scrollIntoView({ block: "start" });
    if (changing) revealView($("coursePage"), $("coursePage").querySelector(".detail-title") || $("backToCatalog"), courses[id]?.title, moveFocus);
    else document.title = `${courses[id]?.title ? `${courses[id].title} | ` : ""}Market | Quick Check`;
    const course = courses[id];
    if (course) {
        detailProfileStop = watchTeachingProfile(course.teacherId, profile => {
            if (detailId !== id) return;
            detailProfile = profile;
            detailProfileReady = true;
            if (!$("coursePage").hidden) renderDetail();
        }, err => error(`Teacher profile could not load. ${err.message}`));
    }
}
function setBrowseSection(showClassesSection, roomId = "") {
    classesView = showClassesSection;
    document.querySelectorAll("[data-browse-only]").forEach(node => node.hidden = showClassesSection);
    $("myClasses").hidden = !showClassesSection || Boolean(roomId);
    $("classRoom").hidden = !roomId;
    classRoom.open(roomId);
}
function showCatalog(scroll = true) {
    if (!$("courseEditor").hidden) return requestEditorExit(() => showCatalog(scroll));
    const moveFocus = userHasFocus() && !$("catalog").contains(document.activeElement) && !document.querySelector(".qcnav-links").contains(document.activeElement);
    const wasHidden = $("browseLayout").hidden || classesView;
    detailProfileStop();
    detailProfileStop = () => {};
    detailId = "";
    $("teacherStudio").hidden = true;
    $("coursePage").hidden = true;
    $("browseLayout").hidden = false;
    setBrowseSection(false);
    syncMarketplaceNavigation();
    if (scroll) $("browseLayout").scrollIntoView({ block: "start" });
    if (wasHidden) revealView($("browseLayout"), $("marketplaceHeading"), "", moveFocus);
    else document.title = "Market | Quick Check";
}
function setStudioView(show, updateHistory = true, scroll = true) {
    if (!$("courseEditor").hidden) return requestEditorExit(() => setStudioView(show, updateHistory, scroll));
    if (show && role !== "teacher") return;
    const target = $(show ? "teacherStudio" : "browseLayout");
    const moveFocus = userHasFocus() && !target.contains(document.activeElement);
    const wasHidden = target.hidden;
    if (updateHistory) {
        const url = new URL(location.href);
        url.searchParams.delete("course");
        url.searchParams.delete("classes");
        url.searchParams.delete("class");
        if (show) url.searchParams.set("studio", "1");
        else url.searchParams.delete("studio");
        url.hash = "";
        rememberScroll();
        history.pushState({ marketplaceStudio: show }, "", url);
    }
    detailProfileStop();
    detailProfileStop = () => {};
    detailId = "";
    $("coursePage").hidden = true;
    $("browseLayout").hidden = show;
    $("teacherStudio").hidden = !show;
    if (!show) setBrowseSection(false);
    syncMarketplaceNavigation();
    const section = show && !updateHistory && location.hash ? document.getElementById(location.hash.slice(1)) : null;
    if (scroll) (target.contains(section) ? section : target).scrollIntoView({ block: "start" });
    if (wasHidden) revealView(target, $(show ? "studioTitle" : "marketplaceHeading"), show ? "Teacher studio" : "", moveFocus);
}
function showClassRoom(id, updateHistory = true, scroll = true) {
    if (!$("courseEditor").hidden) return requestEditorExit(() => showClassRoom(id, updateHistory, scroll));
    if (updateHistory) {
        const url = new URL(location.href);
        for (const key of ["course", "studio", "create"]) url.searchParams.delete(key);
        url.searchParams.set("classes", "1");
        url.searchParams.set("class", id);
        url.hash = "";
        rememberScroll();
        history.pushState({ marketplaceRoom: id }, "", url);
    }
    detailProfileStop();
    detailProfileStop = () => {};
    detailId = "";
    $("teacherStudio").hidden = true;
    $("coursePage").hidden = true;
    $("browseLayout").hidden = false;
    setBrowseSection(true, id);
    syncMarketplaceNavigation();
    classRoom.render();
    if (scroll) window.scrollTo(0, 0);
    revealView($("classRoom"), $("classRoomTitle"), courses[id]?.title || "My class", updateHistory);
}
const classRoom = createClassRoom({
    root: $("classRoom"), el, icon, action, media: classMedia, badge: reviewedBadge,
    state: () => ({ ready: authReady && catalogReady && (!uid || roleReady && requestsReady && inboxReady), uid, courses, requests, inbox }),
    teacherName: courseTeacher, avatar: classAvatar, meetingLink,
    rating: id => stats()[id] || { count: 0 }, reviews: id => reviews[id] || {},
    progress: classProgress, setLessons: setLessonsDone,
    say: text => { $("marketStatus").textContent = text; },
    back: () => role === "teacher" ? setStudioView(true) : showClasses()
});
function showClasses(updateHistory = true, scroll = true) {
    if (role === "teacher") {
        setStudioView(true, false);
        $("teacherInbox").scrollIntoView({ block: "start" });
        return;
    }
    if (!$("courseEditor").hidden) return requestEditorExit(() => showClasses(updateHistory, scroll));
    const moveFocus = userHasFocus() && !$("myClasses").contains(document.activeElement) && !document.querySelector(".qcnav-links").contains(document.activeElement);
    const wasHidden = $("browseLayout").hidden || !classesView || Boolean(classRoom.id);
    if (updateHistory) {
        const url = new URL(location.href);
        url.searchParams.delete("course");
        url.searchParams.delete("studio");
        url.searchParams.set("classes", "1");
        url.searchParams.delete("class");
        rememberScroll();
        history.pushState({ marketplaceClasses: true }, "", url);
    }
    detailProfileStop();
    detailProfileStop = () => {};
    detailId = "";
    $("teacherStudio").hidden = true;
    $("coursePage").hidden = true;
    $("browseLayout").hidden = false;
    setBrowseSection(true);
    $("classesError").hidden = true;
    syncMarketplaceNavigation();
    renderClasses();
    if (scroll) $("browseLayout").scrollIntoView({ block: "start" });
    if (wasHidden) revealView($("myClasses"), $("myClassesTitle"), "My classes", moveFocus);
    else document.title = "My classes | Market | Quick Check";
}
function renderDetail(target = $("courseDetail"), editorCourse = null) {
    if (!editorCourse && !$("courseEditor").hidden) return;
    const savedCourse = editorCourse || courses[detailId];
    const course = savedCourse ? { ...savedCourse, teacherName: courseTeacher(savedCourse) } : null;
    const courseId = detailId;
    const oldForm = target.querySelector("form");
    const draft = oldForm ? new FormData(oldForm) : null;
    const focused = target.contains(document.activeElement) ? document.activeElement : null;
    const focusedName = focused?.name;
    const focusedTab = focused?.dataset.detailTab;
    const sameCourse = target.dataset.courseId === detailId;
    const selectedTab = sameCourse ? target.querySelector('[data-detail-tab][aria-selected="true"]')?.dataset.detailTab || "overview" : "overview";
    const selectionStart = focused?.selectionStart, selectionEnd = focused?.selectionEnd;
    const existingVideo = target.querySelector("video.detail-cover");
    const previousFeedback = sameCourse ? target.querySelector(".detail-feedback")?.textContent || "" : "";
    const previousError = sameCourse ? target.querySelector("#detailError:not([hidden])")?.textContent || "" : "";
    target.dataset.courseId = detailId;
    target.replaceChildren();
    if (!course) { target.append(el("p", "error", "This course is unavailable.")); return; }
    if (!editorCourse) $("coursePageTitle").textContent = course.title;
    const courseStats = stats()[detailId] || courseStatsFor(detailId);
    const teacherStats = teachingSummary(courses, reviews, course.teacherId);
    const curriculumLines = String(course.curriculum || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const outcomeLines = String(course.whatYouLearn || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const teacherAvatar = () => {
        const imageURL = detailProfile.imageURL || teacherIdentities[course.teacherId]?.photoURL;
        const avatar = imageURL
            ? el("img", "teacher-profile-image")
            : el("span", "teacher-profile-image teacher-profile-initial", course.teacherName.trim().charAt(0).toUpperCase() || "T");
        if (imageURL) {
            avatar.src = imageURL;
            avatar.alt = `${course.teacherName} profile`;
            avatar.addEventListener("error", () => avatar.replaceWith(el("span", "teacher-profile-image teacher-profile-initial", course.teacherName.trim().charAt(0).toUpperCase() || "T")), { once: true });
        }
        return avatar;
    };
    const detailLayout = el("div", "detail-layout");
    const detailMain = el("div", "detail-main");
    const purchase = el("aside", "purchase-panel");
    purchase.setAttribute("aria-label", "Course enrollment");
    const intro = el("section", "detail-intro");
    const media = el("div", "detail-media");
    media.append(existingVideo?.getAttribute("src") === course.previewURL && course.previewType === "video" ? existingVideo : cover(course, true));
    if (!editorCourse) introVideo(media);
    const introCopy = el("div", "detail-intro-copy");
    const teacherLink = el("a", "detail-teacher-link", course.teacherName);
    teacherLink.href = `profile.html?uid=${encodeURIComponent(course.teacherId)}`;
    const introTeacher = el("div", "detail-intro-teacher");
    const introTeacherCopy = el("div");
    const introTeacherName = el("div", "detail-teacher-name");
    const detailBadge = reviewedBadge(course.teacherId);
    introTeacherName.append(teacherLink);
    if (detailBadge) {
        detailBadge.replaceChildren(icon("rosette-discount-check-filled"), el("span", "sr-only", "Profile reviewed"));
        introTeacherName.append(detailBadge);
    }
    introTeacherCopy.append(introTeacherName);
    introTeacher.append(teacherAvatar(), introTeacherCopy);
    introCopy.append(introTeacher);
    const ratingLine = el("p", "detail-rating");
    if (courseStats.count) {
        ratingLine.append(
            el("strong", "", courseStats.rating.toFixed(1)),
            el("span", "", `(${courseStats.count} review${courseStats.count === 1 ? "" : "s"})`)
        );
    } else ratingLine.append(el("span", "", "No reviews yet"));
    introTeacherCopy.append(ratingLine);
    const introTags = el("div", "course-kicker");
    introTags.append(...coursePills(course.category, course.type));
    introCopy.append(el("h3", "detail-title", course.title), el("p", "detail-intro-summary", course.summary), introTags);
    const keywords = courseKeywords(course);
    if (keywords.length || course.teacherId === uid) {
        const keywordRow = el("div", "course-keywords");
        showKeywords(keywordRow, keywords);
        introCopy.append(keywordRow);
    }
    intro.append(media, introCopy);
    detailMain.append(intro);

    const courseFacts = el("section", "course-detail-facts");
    courseFacts.setAttribute("aria-label", "Course details");
    const courseFactGrid = el("div", "course-detail-fact-grid");
    const formatFactTime = value => String(value || "");
    const startDateText = course.startDate
        ? new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${course.startDate}T00:00:00`))
        : "To be arranged";
    const factCapacity = Number.isSafeInteger(course.maxStudents) ? course.maxStudents : 0;
    const timeValue = course.startTime && course.endTime
        ? `${formatFactTime(course.startTime)} – ${formatFactTime(course.endTime)}`
        : course.startTime ? `From ${formatFactTime(course.startTime)}`
            : course.endTime ? `Until ${formatFactTime(course.endTime)}` : "To be arranged";
    const addCourseFact = (field, glyph, label, value) => {
        const fact = el("div", "course-detail-fact");
        fact.dataset.courseFact = field;
        fact.dataset.editField = field;
        const copy = el("div", "course-detail-fact-copy");
        copy.append(el("span", "course-detail-fact-label", label));
        const valueNode = el("strong", "course-detail-fact-value", value);
        if (field === "mode") valueNode.dataset.mode = course.mode || "";
        fact.append(icon(glyph), copy, valueNode);
        courseFactGrid.append(fact);
    };
    addCourseFact("scheduleDays", "calendar", "Day", course.scheduleDays || "Flexible");
    addCourseFact("startTime", "clock", "Time", timeValue);
    addCourseFact("startDate", "calendar", "Start Date", startDateText);
    addCourseFact("mode", "device-laptop", "Mode", course.mode === "online" ? "Online" : course.mode === "offline" ? "In person" : "Not specified");
    addCourseFact("maxStudents", "users-group", "Quota", factCapacity ? `${factCapacity} Student${factCapacity === 1 ? "" : "s"}` : "No limit");
    courseFacts.append(courseFactGrid);
    detailMain.append(courseFacts);

    const tabs = el("nav", "detail-tabs");
    tabs.setAttribute("aria-label", "Course information");
    tabs.setAttribute("role", "tablist");
    const tabNames = [["overview", "Overview"], ["curriculum", "Curriculum"], ["teacher", "About Teacher"], ["reviews", "Reviews"], ["faq", "FAQ"]];
    tabNames.forEach(([id, label]) => {
        const button = el("button", "detail-tab", label);
        button.type = "button";
        button.dataset.detailTab = id;
        button.id = `course-tab-${id}`;
        button.setAttribute("aria-controls", `course-panel-${id}`);
        button.setAttribute("role", "tab");
        button.setAttribute("aria-selected", String(id === selectedTab));
        button.tabIndex = id === selectedTab ? 0 : -1;
        button.addEventListener("click", () => selectDetailTab(id, false, target));
        button.addEventListener("keydown", event => {
            const index = tabNames.findIndex(([key]) => key === id);
            const next = event.key === "ArrowRight" ? (index + 1) % tabNames.length
                : event.key === "ArrowLeft" ? (index + tabNames.length - 1) % tabNames.length
                    : event.key === "Home" ? 0 : event.key === "End" ? tabNames.length - 1 : -1;
            if (next < 0) return;
            event.preventDefault();
            selectDetailTab(tabNames[next][0], false, target);
            tabs.children[next].focus();
        });
        tabs.append(button);
    });
    detailMain.append(tabs);

    const panels = el("div", "detail-panels");
    const overview = el("section", "detail-tab-panel");
    overview.id = "course-panel-overview";
    overview.setAttribute("role", "tabpanel");
    overview.setAttribute("aria-labelledby", "course-tab-overview");
    overview.dataset.detailPanel = "overview";
    const aboutSection = el("section", "detail-section-card panel");
    aboutSection.dataset.courseSection = "summary";
    aboutSection.append(el("h3", "", "About this course"), el("p", "detail-copy", course.summary));
    const outcomesSection = el("section", "detail-section-card panel");
    outcomesSection.dataset.courseSection = "outcomes";
    outcomesSection.append(el("h3", "", "What you'll learn"));
    const outcomes = el("ul", "learning-outcomes");
    outcomeLines.forEach(line => {
        const item = el("li");
        item.append(icon("circle-check-filled"), el("span", "", line));
        outcomes.append(item);
    });
    if (!outcomeLines.length) outcomesSection.append(el("p", "muted", "The teacher has not added learning outcomes yet."));
    outcomesSection.append(outcomes);
    const curriculumPreview = el("section", "curriculum-preview detail-section-card panel");
    curriculumPreview.dataset.courseSection = "curriculum";
    const lessonsLocked = !editorCourse && course.teacherId !== uid && requests[`${detailId}_${uid}`]?.status !== "accepted";
    const curriculumHeading = el("div", "detail-side-heading");
    curriculumHeading.append(el("h3", "", "Course curriculum"), el("span", "muted", itemCount(curriculumLines.length)),
        action("View detailed curriculum →", "text-link", () => selectDetailTab("curriculum", true, target)));
    const curriculumPreviewList = el("ol", "curriculum-list");
    curriculumLines.slice(0, 3).forEach((line, index) => {
        curriculumPreviewList.append(curriculumItem(line, index, lessonsLocked));
    });
    curriculumPreview.append(curriculumHeading, curriculumPreviewList);
    const scheduleSection = el("section", "detail-section-card panel");
    scheduleSection.dataset.courseSection = "schedule";
    scheduleSection.append(el("h3", "", "Schedule and access"), el("p", "detail-copy", course.schedule));
    overview.append(aboutSection, outcomesSection, curriculumPreview, scheduleSection);
    let agreement = null, agreementFailure = "";
    if (!editorCourse) {
        try { agreement = courseAgreement(course); }
        catch (failure) {
            console.error("[TutorCheck] Invalid course agreement:", failure);
            agreementFailure = "This course has incomplete or invalid session terms. The teacher must correct them before enrollment.";
        }
    }
    const agreementCard = agreementSection(agreement);
    agreementCard.dataset.courseSection = "agreement";
    agreementCard.append(el("p", "muted", "Session terms are saved when you request enrollment. Payments, payouts and refunds are not active yet."));
    if (agreementFailure) {
        const failure = el("p", "error", agreementFailure);
        failure.setAttribute("role", "alert");
        agreementCard.append(failure);
    }
    overview.append(agreementCard);
    panels.append(overview);

    const curriculumPanel = el("section", "detail-tab-panel detail-section-card panel");
    curriculumPanel.id = "course-panel-curriculum";
    curriculumPanel.setAttribute("role", "tabpanel");
    curriculumPanel.setAttribute("aria-labelledby", "course-tab-curriculum");
    curriculumPanel.dataset.detailPanel = "curriculum";
    curriculumPanel.append(el("h3", "", "Course curriculum"), el("p", "muted", itemCount(curriculumLines.length)));
    const curriculumList = el("ol", "curriculum-list");
    curriculumLines.forEach((line, index) => {
        curriculumList.append(curriculumItem(line, index, lessonsLocked));
    });
    curriculumPanel.append(curriculumList);
    panels.append(curriculumPanel);

    const reviewsPanel = el("section", "detail-tab-panel detail-section-card panel");
    reviewsPanel.id = "course-panel-reviews";
    reviewsPanel.setAttribute("role", "tabpanel");
    reviewsPanel.setAttribute("aria-labelledby", "course-tab-reviews");
    reviewsPanel.dataset.detailPanel = "reviews";
    reviewsPanel.append(buildReviewSummary(detailId, courseStats));
    const courseReviews = reviews[detailId] || {};
    const reviewList = el("div", "detail-review-list");
    Object.values(courseReviews).forEach(review => {
        const reviewCard = el("article", "detail-review");
        reviewCard.append(el("strong", "", review.studentName || "Learner"), el("span", "review-stars", `${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}`), el("p", "", review.text));
        reviewList.append(reviewCard);
    });
    if (!Object.keys(courseReviews).length) reviewList.append(el("p", "muted", "No learner reviews yet. Reviews appear after an accepted learner completes a course."));
    reviewsPanel.append(reviewList);
    let reviewFocus = null;
    if (!editorCourse && requests[`${detailId}_${uid}`]?.status === "accepted") {
        const form = el("form", "review-form");
        const label = el("label", "", "Your rating");
        const rating = el("select"); rating.name = "rating";
        for (let n = 5; n >= 1; n--) { const option = el("option", "", `${n} star${n === 1 ? "" : "s"}`); option.value = n; rating.append(option); }
        label.append(rating);
        const textLabel = el("label", "", "Your review");
        const text = el("textarea"); text.name = "text"; text.maxLength = 1000; text.required = true;
        textLabel.append(text);
        const save = el("button", "primary", "Save review"); save.type = "submit";
        const failure = el("p", "error"); failure.setAttribute("role", "alert"); failure.hidden = true;
        rating.value = draft?.get("rating") ?? courseReviews[uid]?.rating ?? 5;
        text.value = draft?.get("text") ?? courseReviews[uid]?.text ?? "";
        form.append(el("h4", "", "Share your experience"), label, textLabel, failure, save);
        form.addEventListener("submit", async event => {
            event.preventDefault(); save.disabled = true;
            const id = detailId, current = version;
            try { await submitReview(id, Number(rating.value), text.value); if (current === version) $("marketStatus").textContent = "Your review was saved."; }
            catch (err) { if (current === version) error(err, target.querySelector(".review-form .error") || $("marketError")); }
            finally { save.disabled = false; }
        });
        reviewsPanel.append(form);
        if (focusedName) reviewFocus = { name: focusedName, start: selectionStart, end: selectionEnd };
    }
    panels.append(reviewsPanel);

    const teacherPanel = el("section", "detail-tab-panel teacher-detail-panel detail-section-card panel");
    teacherPanel.id = "course-panel-teacher";
    teacherPanel.setAttribute("role", "tabpanel");
    teacherPanel.setAttribute("aria-labelledby", "course-tab-teacher");
    teacherPanel.dataset.detailPanel = "teacher";
    const teacherImage = teacherAvatar();
    const teacherInfo = el("div");
    teacherInfo.append(el("h3", "", course.teacherName), el("p", "muted", detailProfile.qualification || "Independent English teacher"));
    if (Number.isInteger(detailProfile.experience)) teacherInfo.append(el("p", "muted", `${detailProfile.experience} years of teaching experience`));
    teacherInfo.append(el("p", "detail-copy", detailProfile.about || "This teacher has not added an introduction yet."));
    const profileLink = el("a", "text-link", "View teacher profile");
    profileLink.href = `profile.html?uid=${encodeURIComponent(course.teacherId)}`;
    teacherInfo.append(profileLink);
    teacherPanel.append(teacherImage, teacherInfo);
    panels.append(teacherPanel);

    const faqPanel = el("section", "detail-tab-panel detail-faq detail-section-card panel");
    faqPanel.id = "course-panel-faq";
    faqPanel.setAttribute("role", "tabpanel");
    faqPanel.setAttribute("aria-labelledby", "course-tab-faq");
    faqPanel.dataset.detailPanel = "faq";
    courseFaq(course, { draft: Boolean(editorCourse) }).forEach(({ question, answer }, index) => {
        const disclosure = faqDisclosure(question, answer);
        disclosure.dataset.faqIndex = String(index);
        faqPanel.append(disclosure);
    });
    if (!faqPanel.children.length) faqPanel.append(el("p", "muted", "The teacher has not added FAQs yet."));
    panels.append(faqPanel);
    detailMain.append(panels);

    purchase.append(price(course));
    if (course.originalPrice > course.price) {
        const offer = el("div", "offer-note");
        offer.append(icon("tag"), el("span", "", "Course offer - Save " + rupiah(course.originalPrice - course.price)));
        purchase.append(offer);
    }
    const purchaseNotice = el("p", "purchase-note", course.archived ? "This listing is archived." : course.published ? purchaseTerms(course.price) : "This listing is paused.");
    const capacity = Number.isSafeInteger(course.maxStudents) ? course.maxStudents : 0;
    const seatsTaken = Math.max(
        Number.isSafeInteger(publicReserved[courseId]) ? publicReserved[courseId] : 0,
        Number.isSafeInteger(publicStudents[courseId]) ? publicStudents[courseId] : 0
    );
    const courseFull = capacity > 0 && seatsTaken >= capacity;
    const add = action(courseFull ? "Course full" : library.cart?.[courseId] ? "In cart" : "Add to Cart", "primary purchase-action", async () => {
        if (requireLogin()) await toggleLibrary("cart", courseId, true);
    });
    add.prepend(icon("shopping-cart"));
    add.disabled = Boolean(agreementFailure) || courseFull || !course.published || course.archived || course.teacherId === uid || pendingEnrollments.has(courseId) || Boolean(requests[`${courseId}_${uid}`]);
    if (requests[`${detailId}_${uid}`]) add.textContent = "Already requested";
    add.dataset.purchase = "cart";
    const free = course.price === 0;
    const enrolled = !editorCourse && requests[`${detailId}_${uid}`]?.status === "accepted";
    if (editorCourse || (!free && !enrolled)) purchase.append(add);
    const book = action("", `${free && !editorCourse ? "primary" : "secondary"} purchase-action`, async () => {
        if (!requireLogin()) return;
        const current = version;
        let joined = false;
        try {
            joined = (await sendEnrollment({ ...course, id: courseId }))?.status === "accepted";
        } catch (failure) {
            if (current === version) error(`${course.title}: ${failure.message}`, detailId === courseId ? $("detailError") : $("marketError"));
            return;
        }
        if (current !== version) return;
        const outcome = joined ? "You're in! This class is now in My Class." : "Request sent. The teacher will confirm the schedule.";
        $("marketStatus").textContent = outcome;
        if (detailId === courseId) target.querySelector(".detail-feedback").textContent = outcome;
        renderCatalog();
    });
    const bookLabel = el("span", "", courseFull && free ? "Class full" : free ? "Join for Free" : "Book a Class");
    book.dataset.purchase = "book";
    book.append(icon(free ? "gift" : "calendar-event"), bookLabel);
    book.disabled = Boolean(agreementFailure) || courseFull || !course.published || course.archived || course.teacherId === uid || pendingEnrollments.has(courseId) || Boolean(requests[`${courseId}_${uid}`]);
    if (requests[`${detailId}_${uid}`]) bookLabel.textContent = "Request sent";
    if (enrolled) {
        const open = action("Go to My Class", "primary purchase-action", () => showClasses());
        open.prepend(icon("player-play"));
        purchase.append(el("p", "purchase-joined", "You're in this class"), open);
    } else purchase.append(book);
    const share = action("Share this course", "text-button share-action", async () => {
        const url = new URL(`tutor-check.html?course=${encodeURIComponent(detailId)}`, location.href).href;
        if (navigator.share) {
            try { await navigator.share({ title: course.title, url }); }
            catch (err) { if (err.name !== "AbortError") throw err; }
        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            target.querySelector(".detail-feedback").textContent = "Course link copied.";
        } else {
            const feedback = target.querySelector(".detail-feedback");
            feedback.textContent = url;
        }
    });
    share.append(icon("share-3"));
    share.setAttribute("aria-label", "Share this course");
    share.title = "Share this course";
    const shareURL = new URL(`tutor-check.html?course=${encodeURIComponent(detailId)}`, location.href).href;
    const copyLink = action("", "share-icon", async () => {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareURL);
            target.querySelector(".detail-feedback").textContent = "Course link copied.";
        } else target.querySelector(".detail-feedback").textContent = shareURL;
    });
    copyLink.append(icon("link"));
    copyLink.setAttribute("aria-label", "Copy course link");
    copyLink.title = "Copy course link";
    const shareLinks = el("div", "course-share-links");
    shareLinks.append(copyLink);
    [
        ["Facebook", "brand-facebook", `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareURL)}`],
        ["X", "brand-x", `https://twitter.com/intent/tweet?url=${encodeURIComponent(shareURL)}&text=${encodeURIComponent(course.title)}`]
    ].forEach(([label, glyph, href]) => {
        const link = el("a", "share-icon");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.setAttribute("aria-label", `Share on ${label}`);
        link.title = `Share on ${label}`;
        link.append(icon(glyph));
        shareLinks.append(link);
    });
    shareLinks.append(share);
    const shareSection = el("div", "course-share detail-side-card panel");
    shareSection.append(el("p", "muted", "Share this course"), shareLinks);
    purchase.append(purchaseNotice);
    const feedback = el("p", "detail-feedback", previousFeedback);
    feedback.setAttribute("role", "status");
    purchase.append(feedback);
    const detailError = el("p", "error", previousError);
    detailError.id = "detailError";
    detailError.setAttribute("role", "alert");
    detailError.hidden = !previousError;
    purchase.append(detailError);

    const detailSidebar = el("aside", "detail-sidebar");
    detailSidebar.append(purchase);
    const teacherSummary = el("section", "detail-side-card panel");
    const teacherHeading = el("div", "detail-side-heading");
    teacherHeading.append(el("h3", "", "Meet your teacher"));
    const seeProfile = el("a", "text-link", "See profile →");
    seeProfile.href = `profile.html?uid=${encodeURIComponent(course.teacherId)}`;
    teacherHeading.append(seeProfile);
    const teacherSummaryBody = el("div", "detail-side-teacher");
    const teacherCopy = el("div");
    const teacherTitle = el("div", "detail-teacher-name");
    teacherTitle.append(el("strong", "", course.teacherName));
    if (detailBadge) teacherTitle.append(detailBadge.cloneNode(true));
    teacherCopy.append(teacherTitle, el("p", "muted", detailProfile.qualification || "Independent English teacher"));
    if (teacherStats.reviews.length) teacherCopy.append(el("p", "detail-side-rating", `★ ${teacherStats.rating.toFixed(1)} · ${teacherStats.reviews.length} review${teacherStats.reviews.length === 1 ? "" : "s"}`));
    teacherSummaryBody.append(teacherAvatar(), teacherCopy);
    teacherSummary.append(teacherHeading, teacherSummaryBody);
    teacherSummary.append(el("p", "detail-copy detail-side-about", detailProfile.about
        || (detailProfile.experience > 0 ? `This teacher has ${detailProfile.experience} year${detailProfile.experience === 1 ? "" : "s"} of teaching experience.` : "This teacher has not added an introduction yet.")));
    if (!editorCourse && course.teacherId !== uid) {
        const message = el("a", "detail-message", "Message Teacher");
        message.href = `message.html?to=${encodeURIComponent(course.teacherId)}`;
        message.prepend(icon("message-circle-filled"));
        teacherSummary.append(message);
    }
    detailSidebar.append(teacherSummary);

    const reviewSummaryCard = el("section", "detail-side-card panel");
    const reviewHeading = el("div", "detail-side-heading");
    reviewHeading.append(el("h3", "", "Student reviews"));
    const seeReviews = action("See all →", "text-link", () => selectDetailTab("reviews", true, target));
    reviewHeading.append(seeReviews);
    reviewSummaryCard.append(reviewHeading, buildReviewSummary(detailId, courseStats),
        action("Read All Reviews →", "secondary detail-read-reviews", () => selectDetailTab("reviews", true, target)));
    detailSidebar.append(reviewSummaryCard, shareSection);
    detailLayout.append(detailMain, detailSidebar);
    target.append(detailLayout);
    selectDetailTab(selectedTab, false, target);
    if (focusedTab) target.querySelector(`[data-detail-tab="${focusedTab}"]`)?.focus({ preventScroll: true });
    else if (focused?.classList.contains("detail-title")) {
        const title = target.querySelector(".detail-title");
        if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
    }
    if (reviewFocus) {
        const field = target.querySelector(".review-form")?.elements.namedItem(reviewFocus.name);
        field?.focus();
        if (reviewFocus.start != null && reviewFocus.end != null) field?.setSelectionRange(reviewFocus.start, reviewFocus.end);
    }
    if (!editorCourse && course.teacherId === uid && role === "teacher" && !course.archived) {
        addCourseEditControls(target);
    }
    if (course.teacherId === uid && role === "teacher") addTeacherEditControls(target);
}
function addTeacherEditControls(target) {
    for (const selector of [".detail-side-about", ".teacher-detail-panel .detail-copy"]) {
        const description = target.querySelector(selector);
        const pencil = editIcon("Edit teacher introduction", () => {
            if ($("courseEditor").hidden) return openEditor(detailId, { name: "teacherIntroduction", teacherPanel: selector.includes("teacher-detail-panel") });
            if (target.querySelector(".inline-teacher-editor")) return;
            const editor = el("div", "inline-teacher-editor");
            const fields = {};
            for (const [name, labelText, max] of [["qualification", "Qualification", 120], ["about", "Teacher introduction", 3000]]) {
                const label = el("label", "inline-course-field", labelText);
                const input = el("textarea");
                input.value = detailProfile[name] || "";
                input.maxLength = max;
                input.rows = name === "about" ? 4 : 2;
                label.append(input);
                editor.append(label);
                fields[name] = input;
            }
            const note = el("p", "muted", "This updates your shared teacher profile across all courses.");
            const failure = el("p", "error");
            failure.setAttribute("role", "alert");
            failure.hidden = true;
            const cancel = action("Cancel introduction changes", "text-link", () => {
                teacherEditDirty = false;
                editor.remove();
                description.querySelector("button")?.focus({ preventScroll: true });
            });
            const save = action("Save introduction", "primary", async () => {
                const current = version;
                teacherEditBusy = true;
                const controls = [...editor.querySelectorAll("textarea,button")];
                controls.forEach(control => control.disabled = true);
                failure.hidden = true;
                try {
                    const input = {
                        experience: detailProfile.experience ?? 0,
                        qualification: fields.qualification.value,
                        about: fields.about.value,
                        imageURL: detailProfile.imageURL || ""
                    };
                    await saveTeachingProfile(input);
                    if (current !== version) return;
                    detailProfile = input;
                    teacherEditDirty = false;
                    target.querySelectorAll(".detail-side-about, .teacher-detail-panel .detail-copy").forEach(node => {
                        const button = node.querySelector(".course-edit-icon");
                        node.textContent = input.about || "This teacher has not added an introduction yet.";
                        if (button) node.append(button);
                    });
                    target.querySelectorAll(".detail-intro-teacher .muted, .detail-side-teacher .muted, .teacher-detail-panel > div > .muted:not(.editor-teacher-experience)").forEach(node => {
                        node.textContent = input.qualification || "Independent English teacher";
                    });
                    editor.remove();
                } catch (err) {
                    if (current === version) error(err, failure);
                } finally {
                    teacherEditBusy = false;
                    controls.forEach(control => control.disabled = false);
                }
            });
            editor.addEventListener("input", event => { teacherEditDirty = true; event.stopPropagation(); });
            editor.append(note, failure, save, cancel);
            description.after(editor);
            fields.about.focus({ preventScroll: true });
        });
        pencil.disabled = !detailProfileReady;
        description.append(pencil);
    }
}
function editIcon(label, callback, glyph = "pencil") {
    const button = el("button", "course-edit-icon");
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.append(icon(glyph));
    button.addEventListener("click", callback);
    return button;
}
function addCourseEditControls(target) {
    const edit = (name, options = {}) => openEditor(detailId, { name, ...options });
    for (const [selector, name, label] of [
        [".detail-title", "title", "course title"], [".course-kicker", "category", "category and format"],
        [".course-keywords", "keywords", "learning keywords"],
        [".detail-intro-summary", "summary", "course description"],
        [".purchase-panel > .course-price", "price", "course price"],
        ['[data-course-section="summary"] > .detail-copy', "summary", "course description"],
        ['[data-course-section="schedule"] > .detail-copy', "schedule", "schedule"],
        ['[data-course-section="agreement"]', "sessionCount", "course agreement"],
        [".detail-media", "previewFile", "course preview"]
    ]) {
        const node = target.querySelector(selector);
        node.classList.add("course-editable-display");
        node.append(editIcon(`Edit ${label}`, () => edit(name)));
    }
    for (const [field, label] of [
        ["startTime", "class time"], ["scheduleDays", "class days"], ["startDate", "first class date"],
        ["mode", "class mode"], ["maxStudents", "class capacity"]
    ]) {
        const fact = target.querySelector(`[data-course-fact="${field}"]`);
        fact?.append(editIcon(`Edit ${label}`, () => edit(field)));
    }
    for (const [selector, name, noun] of [
        [".learning-outcomes", "whatYouLearn", "outcome"],
        ['[data-detail-panel="curriculum"] .curriculum-list', "curriculum", "lesson"],
        [".curriculum-preview .curriculum-list", "curriculum", "lesson"]
    ]) {
        const list = target.querySelector(selector);
        [...list.children].forEach((item, index) => {
            const controls = el("span", "course-item-tools");
            controls.append(editIcon(`Edit ${noun} ${index + 1}`, () => edit(name, { index })),
                editIcon(`Remove ${noun} ${index + 1}`, () => edit(name, { index, remove: true }), "trash"));
            item.append(controls);
        });
        list.after(action(`Add ${noun}`, "text-link course-add-item", () => edit(name, { add: true })));
    }
    const purchase = target.querySelector(".purchase-panel");
    const faq = target.querySelector(".detail-faq");
    faq.querySelectorAll("details").forEach((item, index) => {
        const row = el("div", "faq-owner-item");
        const controls = el("div", "row-actions");
        controls.append(editIcon(`Edit FAQ ${index + 1}`, () => edit("faq", { index })),
            editIcon(`Remove FAQ ${index + 1}`, () => edit("faq", { index, remove: true }), "trash"));
        item.replaceWith(row);
        row.append(item, controls);
    });
    faq.append(action("Add FAQ", "text-link course-add-item", () => edit("faq", { add: true })));
    purchase.append(action(courses[detailId].published ? "Pause course" : "Publish course", "text-button", () => edit("published")));
    purchase.append(action("Archive course", "text-button", () => {
        archiveId = detailId;
        $("archiveCourseName").textContent = courses[detailId].title;
        $("archiveError").hidden = true;
        openDialog("archiveDialog");
    }));
}
function courseStatsFor(id) {
    const course = courses[id];
    if (!course) return courseStats();
    const courseRequests = course.teacherId === uid
        ? Object.fromEntries(Object.entries(inbox).filter(([, request]) => request.courseId === id))
        : {};
    return courseStats(reviews[id], courseRequests);
}
function buildReviewSummary(id, statistics) {
    const ratings = Object.values(reviews[id] || {}).filter(review => Number.isInteger(review.rating) && review.rating >= 1 && review.rating <= 5);
    const summary = el("div", "review-summary");
    const total = el("div", "review-total");
    const filledStars = statistics.count ? Math.round(statistics.rating) : 0;
    total.append(el("strong", "", statistics.count ? statistics.rating.toFixed(1) : "—"), el("span", `review-stars${statistics.count ? "" : " is-empty"}`, statistics.count ? "★".repeat(filledStars) + "☆".repeat(5 - filledStars) : "No ratings yet"), el("span", "muted", `${statistics.count} verified learner review${statistics.count === 1 ? "" : "s"}`));
    const breakdown = el("div", "rating-breakdown");
    for (let stars = 5; stars >= 1; stars--) {
        const count = ratings.filter(review => review.rating === stars).length;
        const row = el("div", "rating-row");
        const progress = el("span", "rating-track");
        const fill = el("span", "rating-fill");
        fill.style.width = `${ratings.length ? count / ratings.length * 100 : 0}%`;
        progress.append(fill);
        row.append(el("span", "", `${stars} star${stars === 1 ? "" : "s"}`), progress, el("span", "rating-percent", `${ratings.length ? Math.round(count / ratings.length * 100) : 0}%`));
        breakdown.append(row);
    }
    summary.append(total, breakdown);
    return summary;
}
function selectDetailTab(id, navigate = false, target = $("courseDetail")) {
    target.querySelectorAll("[data-detail-tab]").forEach(button => {
        const selected = button.dataset.detailTab === id;
        button.setAttribute("aria-selected", String(selected));
        button.tabIndex = selected ? 0 : -1;
    });
    target.querySelectorAll("[data-detail-panel]").forEach(panel => { panel.hidden = panel.dataset.detailPanel !== id; });
    if (navigate) {
        const tab = target.querySelector(`[data-detail-tab="${id}"]`);
        tab?.focus({ preventScroll: true });
        target.querySelector(".detail-tabs")?.scrollIntoView({ block: "start" });
    }
}
let editorPreviewURL = "";
function renderMediaPreview(file, course) {
    const target = $("mediaPreview");
    if (editorPreviewURL) URL.revokeObjectURL(editorPreviewURL);
    editorPreviewURL = "";
    target.replaceChildren();
    const savedURL = removedPreview ? "" : course?.previewURL || course?.coverURL || "";
    const url = file ? (editorPreviewURL = URL.createObjectURL(file)) : savedURL;
    const type = file ? (file.type.startsWith("video/") ? "video" : "image") : course?.previewType || (course?.coverURL ? "image" : "");
    target.hidden = false;
    if (!url) {
        target.append(cover({
            title: $("courseForm").elements.namedItem("title").value || "Your course title",
            category: $("editorCategory").value
        }, true));
        return;
    }
    const media = type === "video" ? el("video", "editor-preview-media") : el("img", "editor-preview-media");
    media.src = url;
    if (media instanceof HTMLVideoElement) {
        media.controls = true;
        media.muted = true;
        media.playsInline = true;
    } else {
        media.alt = "Course preview";
    }
    target.append(media, el("span", "muted", file?.name || "Current course preview"));
}
async function validatePreviewFile(file) {
    const allowed = ["image/png", "image/jpeg", "image/webp", "video/mp4", "video/webm"];
    if (!allowed.includes(file.type)) throw new Error("Choose a PNG, JPEG or WebP image, or an MP4 or WebM video.");
    if (!file.size || file.size > 20 * 1024 * 1024) throw new Error("Course preview files must be no larger than 20 MB.");
    if (!file.type.startsWith("video/")) return;
    const previewURL = URL.createObjectURL(file);
    try {
        const duration = await new Promise((resolve, reject) => {
            const video = document.createElement("video");
            video.preload = "metadata";
            video.onloadedmetadata = () => resolve(video.duration);
            video.onerror = () => reject(new Error("This video could not be read. Choose another file."));
            video.src = previewURL;
        });
        if (!Number.isFinite(duration) || duration <= 0 || duration > 60) throw new Error("Course preview videos must be 60 seconds or shorter.");
    } finally {
        URL.revokeObjectURL(previewURL);
    }
}
function openEditor(id = "", edit = { name: "title" }, draftId = "", free = false) {
    if (role !== "teacher") return error("Register as a teacher to create courses.");
    if (id && (!courses[id] || courses[id].teacherId !== uid || courses[id].archived)) {
        return error("You can only edit your own active courses. Restore archived courses first.");
    }
    if (draftId && !drafts[draftId]) return error("This draft is no longer available. Refresh to retry.");
    if (!$("courseEditor").hidden) return requestEditorExit(() => openEditor(id, edit, draftId, free));
    if (id && ($("coursePage").hidden || detailId !== id)) showCourse(id);
    const activeTab = $("courseDetail").querySelector('[aria-selected="true"]')?.dataset.detailTab || "overview";
    const url = new URL(location.href);
    url.searchParams.delete("create");
    history.replaceState(history.state, "", url);
    editorReturnCourse = !$("coursePage").hidden ? detailId : "";
    detailProfileStop();
    detailProfileStop = () => {};
    editorProfileStop();
    if (!id) { detailProfile = {}; detailProfileReady = false; }
    editingId = id;
    editingDraftId = draftId;
    const form = $("courseForm");
    $("editorFieldBank").append(...editorLabels);
    form.reset();
    const course = editorSource();
    editorFaqCustomized = course?.faqCustomized === true;
    editorFaq = courseFaq(course || {}, { draft: true });
    for (const key of ["title", "category", "type", "price", "originalPrice", "summary", "whatYouLearn", "curriculum", "schedule", "scheduleDays", "startTime", "endTime", "startDate", "mode", "maxStudents", "sessionCount", "sessionDurationMinutes", "completionDeadline", "cancellationTerms"]) {
        const value = course?.[key] ?? (key === "category" ? "ielts" : key === "type" ? "live" : key === "whatYouLearn" ? course?.curriculum || "" : "");
        form.elements.namedItem(key).value = ["maxStudents", "sessionCount", "sessionDurationMinutes"].includes(key) && Number(value) === 0 ? "" : value;
    }
    form.elements.namedItem("teacherName").value = auth.currentUser.displayName?.trim() || course?.teacherName || teacherIdentities[uid]?.displayName || "";
    form.elements.namedItem("published").checked = draftId ? courses[id]?.published ?? true : course ? course.published : true;
    form.elements.namedItem("agreementEnabled").checked = course?.agreementEnabled === true;
    form.elements.namedItem("free").checked = free || course?.price === 0;
    if (free) form.elements.namedItem("price").value = 0;
    if (draftId && course.price === 0 && course.originalPrice > 0) {
        // Drafts must store a price, so an unset one is saved as 0 with an original price.
        form.elements.namedItem("price").value = "";
        form.elements.namedItem("free").checked = false;
        if (course.originalPrice === 1) form.elements.namedItem("originalPrice").value = "";
    }
    autosaved = false;
    draftBaseline = drafts[draftId] || null;
    removedPreview = false;
    editorDirty = false;
    $("browseLayout").hidden = true;
    $("teacherStudio").hidden = true;
    $("coursePage").hidden = false;
    $("courseDetail").hidden = true;
    $("courseEditor").hidden = false;
    detailId = id;
    $("coursePageTitle").textContent = course?.title || "New course";
    const draft = Object.fromEntries(new FormData(form));
    draft.teacherId = uid;
    draft.teacherName = form.elements.namedItem("teacherName").value || "Your teacher profile";
    draft.title ||= "Your course title";
    draft.price = Number(draft.price);
    draft.originalPrice = Number(draft.originalPrice);
    draft.maxStudents = Number(draft.maxStudents || 0);
    draft.published = form.elements.namedItem("published").checked;
    renderDetail($("editorCanvas"), { ...course, ...draft });
    arrangeCourseEditor();
    selectDetailTab(activeTab, false, $("editorCanvas"));
    renderMediaPreview(null, course);
    $("editorError").hidden = true;
    if (course?.previewPath?.startsWith("tutor-drafts/")) {
        const current = version;
        // A link displays the picture without the storage permission a download needs.
        getDownloadURL(storageRef(storage, course.previewPath)).then(previewURL => {
            if (current !== version || editingDraftId !== draftId || $("courseEditor").hidden || removedPreview || form.elements.namedItem("previewFile").files?.length) return;
            renderMediaPreview(null, { ...course, previewURL });
        }).catch(failure => {
            console.error("[TutorCheck] Private draft preview could not load:", failure);
            if (current === version && editingDraftId === draftId && !$("courseEditor").hidden) error("Your draft text is here, but its picture could not load. Choose the picture again before publishing.", $("editorError"));
        });
    }
    $("editorHeading").textContent = id ? "Unsaved course changes" : "New course";
    $("archiveEditorCourse").hidden = !id;
    updateEditorSummary();
    syncMarketplaceNavigation();
    activateCourseField(edit);
    const current = version;
    editorProfileStop = watchTeachingProfile(uid, profile => {
        if (current !== version || $("courseEditor").hidden || editingId !== id) return;
        const canvas = $("editorCanvas");
        detailProfile = profile;
        detailProfileReady = true;
        canvas.querySelectorAll('[aria-label="Edit teacher introduction"]').forEach(button => button.disabled = false);
        canvas.querySelectorAll(".detail-intro-teacher .muted, .detail-side-teacher .muted, .teacher-detail-panel > div > .muted:not(.editor-teacher-experience)").forEach(node => {
            node.textContent = profile.qualification || "Independent English teacher";
        });
        canvas.querySelectorAll(".detail-side-about, .teacher-detail-panel .detail-copy").forEach(node => {
            const button = node.querySelector(".course-edit-icon");
            node.textContent = profile.about || "Add an introduction in your teacher profile.";
            if (button) node.append(button);
        });
        const imageURL = profile.imageURL || teacherIdentities[uid]?.photoURL;
        if (imageURL) {
            canvas.querySelectorAll(".teacher-profile-image").forEach(node => {
                const image = el("img", "teacher-profile-image");
                image.src = imageURL;
                image.alt = `${draft.teacherName} profile`;
                image.addEventListener("error", () => image.replaceWith(el("span", "teacher-profile-image teacher-profile-initial", draft.teacherName.charAt(0).toUpperCase())), { once: true });
                node.replaceWith(image);
            });
        }
        const experience = canvas.querySelector(".editor-teacher-experience");
        experience.hidden = !Number.isInteger(profile.experience);
        experience.textContent = experience.hidden ? "" : `${profile.experience} years of teaching experience`;
    }, err => error(`Teacher profile could not load. ${err.message}`, $("editorError")));
}
function inlineCourseControl(names, display, labelText) {
    if (!display) throw new Error(`Cannot create inline editor for ${labelText}: display element was not found.`);
    const group = el("div", "course-inline-control");
    group.dataset.editField = names[0];
    const view = el("div", "course-inline-display");
    const fields = el("div", "course-inline-inputs");
    fields.hidden = true;
    display.replaceWith(group);
    const button = editIcon(`Edit ${labelText}`, () => {
        view.hidden = true;
        fields.hidden = false;
        fields.querySelector("input,textarea,select")?.focus({ preventScroll: true });
    });
    view.append(display, button);
    for (const name of names) {
        const label = $("courseForm").elements.namedItem(name).closest("label");
        label.classList.add("inline-course-field");
        fields.append(label);
    }
    const done = action("Done", "text-link", () => {
        const field = fields.querySelector("input,textarea,select");
        if (names[0] === "price") {
            updateEditorSummary();
        } else if (names[0] === "category") {
            display.replaceChildren(...coursePills(field.value, $("editorType").value));
        } else if (names[0] === "published") {
            display.textContent = field.checked ? "Published and open for enrollment" : "Paused";
        } else if (names[0] === "startTime") {
            const start = $("courseForm").elements.namedItem("startTime").value;
            const end = $("courseForm").elements.namedItem("endTime").value;
            display.textContent = start && end ? `${start} – ${end}`
                : start ? `From ${start}` : end ? `Until ${end}` : "To be arranged";
        } else if (names[0] === "scheduleDays") {
            display.textContent = field.value || "Flexible";
        } else if (names[0] === "startDate") {
            display.textContent = field.value
                ? new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${field.value}T00:00:00`))
                : "To be arranged";
        } else if (names[0] === "mode") {
            display.textContent = field.value === "online" ? "Online" : field.value === "offline" ? "In person" : "Not specified";
            display.dataset.mode = field.value;
        } else if (names[0] === "maxStudents") {
            const capacity = Number(field.value || 0);
            display.textContent = capacity ? `${capacity} Students` : "No limit";
        } else {
            display.textContent = field.value || `Add ${labelText}`;
            if (names[0] === "summary") $("editorCanvas").querySelector(".detail-intro-summary").textContent = field.value;
        }
        fields.hidden = true;
        view.hidden = false;
        button.focus({ preventScroll: true });
    });
    fields.append(done);
    group.append(view, fields);
    return group;
}
/* Teachers pick up to three topics, from the same list learners use on Explore posts. */
function keywordControl(display, chosen) {
    const group = el("div", "course-inline-control");
    group.dataset.editField = "keywords";
    const view = el("div", "course-inline-display");
    const fields = el("fieldset", "course-inline-inputs course-keyword-inputs");
    fields.hidden = true;
    display.replaceWith(group);
    const count = el("span", "muted");
    count.setAttribute("aria-live", "polite");
    const legend = el("legend", "", "Learning keywords (optional)");
    const choices = el("div", "course-keyword-choices");
    const boxes = LEARNING_KEYWORDS.map(tag => {
        const label = el("label", "course-keyword-choice"), box = el("input");
        box.type = "checkbox";
        box.name = "keywords";
        box.value = tag;
        box.checked = chosen.includes(tag);
        label.append(box, el("span", "", tag));
        choices.append(label);
        return box;
    });
    const sync = () => {
        const picked = boxes.filter(box => box.checked).map(box => box.value);
        boxes.forEach(box => box.disabled = !box.checked && picked.length >= 3);
        count.textContent = `${picked.length} of 3 chosen`;
        showKeywords(display, picked);
    };
    choices.addEventListener("change", sync);
    const button = editIcon("Edit learning keywords", () => {
        view.hidden = true;
        fields.hidden = false;
        boxes.find(box => !box.disabled).focus({ preventScroll: true });
    });
    const done = action("Done", "text-link", () => {
        fields.hidden = true;
        view.hidden = false;
        button.focus({ preventScroll: true });
    });
    fields.append(legend, el("p", "muted", "Explore recommends your course to learners who are interested in these topics."), choices, count, done);
    view.append(display, button);
    group.append(view, fields);
    sync();
}
function activateCourseField(edit) {
    const canvas = $("editorCanvas");
    if (edit.name === "faq") {
        selectDetailTab("faq", false, canvas);
        if (edit.add) canvas.querySelector(".detail-faq .course-add-item").click();
        else canvas.querySelectorAll(".faq-editor-item")[edit.index ?? 0]?.querySelector(edit.remove ? '[data-faq-action="remove"]' : ".course-edit-icon").click();
        return;
    }
    if (["sessionCount", "sessionDurationMinutes", "completionDeadline", "cancellationTerms"].includes(edit.name)) {
        selectDetailTab("overview", false, canvas);
        const field = $("courseForm").elements.namedItem(edit.name);
        field.scrollIntoView({ block: "center" });
        field.focus({ preventScroll: true });
        return;
    }
    if (edit.name === "teacherIntroduction") {
        if (edit.teacherPanel) selectDetailTab("teacher", false, canvas);
        canvas.querySelector(`${edit.teacherPanel ? ".teacher-detail-panel .detail-copy" : ".detail-side-about"} .course-edit-icon`)?.click();
        return;
    }
    const tab = edit.name === "curriculum" ? "curriculum" : ["summary", "whatYouLearn", "schedule", "startTime", "scheduleDays", "startDate", "mode", "maxStudents"].includes(edit.name) ? "overview" : null;
    if (tab) selectDetailTab(tab, false, canvas);
    if (["whatYouLearn", "curriculum"].includes(edit.name)) {
        const section = canvas.querySelector(`.editor-${edit.name}`).closest(".editor-list");
        if (edit.add) section.querySelector(".course-add-item").click();
        else {
            const row = section.querySelectorAll("li")[edit.index ?? 0];
            row?.querySelector(edit.remove ? '[data-move="remove"]' : ".course-edit-icon").click();
            if (!row) section.querySelector(".course-add-item").focus({ preventScroll: true });
        }
    } else {
        canvas.querySelector(`[data-edit-field="${edit.name}"] .course-edit-icon`)?.click();
    }
}
function arrangeCourseEditor() {
    const canvas = $("editorCanvas"), form = $("courseForm");
    const moveField = (name, target) => {
        inlineCourseControl([name], target, name === "title" ? "course title" : name === "summary" ? "course description" : "schedule");
    };
    moveField("title", canvas.querySelector(".detail-title"));
    inlineCourseControl(["category", "type"], canvas.querySelector(".course-kicker"), "category and format");
    keywordControl(canvas.querySelector(".course-keywords"), courseKeywords(editorSource()));
    const overview = canvas.querySelector('[data-detail-panel="overview"]');
    const copy = overview.querySelectorAll(".detail-copy");
    moveField("summary", copy[0]);
    moveField("schedule", copy[1]);
    const agreement = overview.querySelector('[data-course-section="agreement"]');
    agreement.querySelector(".detail-copy").remove();
    for (const name of ["agreementEnabled", "sessionCount", "sessionDurationMinutes", "completionDeadline", "cancellationTerms"]) {
        const label = form.elements.namedItem(name).closest("label");
        label.classList.add("inline-course-field");
        agreement.append(label);
    }
    agreement.append(el("p", "muted", "Optional for existing listings and self-paced access. Enable this for an agreed set of teaching sessions. The deadline ends at 23:59 UTC."));
    for (const [fields, name, label] of [
        [["startTime", "endTime"], "startTime", "class time"],
        [["scheduleDays"], "scheduleDays", "class days"],
        [["startDate"], "startDate", "first class date"],
        [["mode"], "mode", "class mode"],
        [["maxStudents"], "maxStudents", "class capacity"]
    ]) {
        inlineCourseControl(fields, canvas.querySelector(`[data-course-fact="${name}"] .course-detail-fact-value`), label);
    }
    createEditorList("whatYouLearn", overview.querySelector(".learning-outcomes"), "outcome");
    createEditorList("curriculum", canvas.querySelector('[data-detail-panel="curriculum"] .curriculum-list'), "lesson");
    createFaqEditor(canvas.querySelector(".detail-faq"));
    const emptyOutcomes = overview.querySelector(".editor-list").previousElementSibling;
    if (emptyOutcomes?.matches(".muted")) emptyOutcomes.remove();
    const curriculumShortcut = action("Edit curriculum", "text-link", () => selectDetailTab("curriculum", false, canvas));
    overview.querySelector(".curriculum-preview").append(curriculumShortcut);
    const purchase = canvas.querySelector(".purchase-panel");
    inlineCourseControl(["price", "originalPrice", "free"], purchase.querySelector(".course-price"), "course price");
    const state = el("p", "muted", form.elements.namedItem("published").checked ? "Published and open for enrollment" : "Paused");
    purchase.append(state);
    inlineCourseControl(["published"], state, "publication status");
    const media = canvas.querySelector(".detail-media");
    const fileLabel = form.elements.namedItem("previewFile").closest("label");
    fileLabel.classList.add("inline-course-field");
    const remove = action("Remove preview", "text-button", () => {
        form.elements.namedItem("previewFile").value = "";
        removedPreview = true;
        editorDirty = true;
        renderMediaPreview(null, null);
        updateEditorSummary();
    });
    remove.id = "removeCoursePreview";
    media.replaceChildren($("mediaPreview"), fileLabel, $("editorFieldBank").querySelector("p"), remove);
    const mediaOptions = el("div", "course-media-options");
    mediaOptions.hidden = true;
    mediaOptions.append(fileLabel, media.querySelector("p"), remove);
    media.append(editIcon("Edit course preview", () => {
        mediaOptions.hidden = !mediaOptions.hidden;
        if (!mediaOptions.hidden) fileLabel.querySelector("input").focus({ preventScroll: true });
    }), mediaOptions);
    media.dataset.editField = "previewFile";
    const teacherPanel = canvas.querySelector('[data-detail-panel="teacher"]');
    const experience = el("p", "muted editor-teacher-experience");
    experience.hidden = true;
    teacherPanel.querySelector(".detail-copy").before(experience);
    teacherPanel.append(el("p", "muted", "Teacher information is shared across your courses. Reviews are written by learners and cannot be edited here."));
    const reviewForm = canvas.querySelector(".review-form");
    if (reviewForm) reviewForm.remove();
}
function createEditorList(name, target, noun) {
    const field = $("courseForm").elements.namedItem(name);
    field.required = false;
    const list = el(name === "whatYouLearn" ? "ul" : "ol", `${name === "whatYouLearn" ? "learning-outcomes" : "curriculum-list"} editor-item-list editor-${name}`);
    const section = el("div", "editor-list");
    const sync = () => {
        field.value = [...list.querySelectorAll("input")].map(input => input.value.trim()).filter(Boolean).join("\n");
        editorDirty = true;
        updateEditorSummary();
    };
    const renumber = () => {
        [...list.children].forEach((item, index) => {
            item.querySelector("input").setAttribute("aria-label", `${noun} ${index + 1}`);
            if (name !== "whatYouLearn") item.querySelector(".editor-item-number").textContent = String(index + 1).padStart(2, "0");
            item.querySelector("[data-move='up']").disabled = index === 0;
            item.querySelector("[data-move='down']").disabled = index === list.children.length - 1;
        });
    };
    const addRow = (value = "", focus = false, after = null) => {
        const item = el("li");
        const input = el("input");
        input.type = "text";
        input.value = value;
        input.maxLength = field.maxLength;
        input.placeholder = `Add a ${noun}`;
        input.hidden = !focus;
        input.addEventListener("input", sync);
        input.addEventListener("keydown", event => {
            if (event.key === "Enter" && !event.isComposing && input.value.trim()) { event.preventDefault(); addRow("", true, item); }
        });
        const text = el("span", "course-item-text", value || `Add a ${noun}`);
        text.hidden = focus;
        const edit = editIcon(`Edit ${noun}`, () => {
            text.hidden = true;
            input.hidden = false;
            input.focus({ preventScroll: true });
        });
        input.addEventListener("blur", () => {
            text.textContent = input.value || `Add a ${noun}`;
            text.hidden = false;
            input.hidden = true;
        });
        const controls = el("div", "row-actions");
        controls.append(edit);
        for (const [direction, glyph] of [["up", "arrow-up"], ["down", "arrow-down"], ["remove", "trash"]]) {
            const button = el("button", "text-button");
            button.type = "button";
            button.addEventListener("click", () => {
                if (direction === "remove") {
                    const next = item.nextElementSibling || item.previousElementSibling;
                    item.remove();
                    (next?.querySelector(".course-edit-icon") || add).focus({ preventScroll: true });
                } else if (direction === "up" && item.previousElementSibling) {
                    list.insertBefore(item, item.previousElementSibling);
                } else if (direction === "down" && item.nextElementSibling) {
                    list.insertBefore(item.nextElementSibling, item);
                }
                renumber();
                sync();
            });
            button.dataset.move = direction;
            button.setAttribute("aria-label", `${direction === "remove" ? "Remove" : `Move ${direction}`} ${noun}`);
            button.append(icon(glyph));
            controls.append(button);
        }
        const content = el("div", "course-item-content");
        content.append(text, input);
        const marker = el("span", "editor-item-number");
        if (name === "whatYouLearn") marker.append(icon("circle-check"));
        item.append(marker, content, controls);
        if (after) after.after(item);
        else list.append(item);
        renumber();
        if (focus) input.focus();
    };
    const add = action(`Add ${noun}`, "text-link course-add-item", () => { addRow("", true); sync(); });
    field.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).forEach(value => addRow(value));
    section.append(list, add);
    target.replaceWith(section);
}
function faqDisclosure(question, answer) {
    const disclosure = document.createElement("details");
    disclosure.append(el("summary", "", question || "New question"), el("p", "", answer || "Add an answer"));
    return disclosure;
}
function createFaqEditor(panel) {
    const list = el("div", "faq-editor-list");
    const sync = () => {
        editorFaqCustomized = true;
        editorDirty = true;
        updateEditorSummary();
    };
    const renumber = () => {
        [...list.children].forEach((item, index) => {
            item.querySelector("input").setAttribute("aria-label", `FAQ ${index + 1} question`);
            item.querySelector("textarea").setAttribute("aria-label", `FAQ ${index + 1} answer`);
            item.querySelector(".course-edit-icon").setAttribute("aria-label", `Edit FAQ ${index + 1}`);
            item.querySelector('[data-faq-action="remove"]').setAttribute("aria-label", `Remove FAQ ${index + 1}`);
        });
        add.disabled = editorFaq.length >= 20;
    };
    const addRow = (row, focus = false) => {
        const item = el("div", "faq-editor-item");
        const preview = faqDisclosure(row.question, row.answer);
        const fields = el("div", "faq-editor-fields course-inline-inputs");
        fields.hidden = !focus;
        preview.hidden = focus;
        for (const [name, tag, max] of [["question", "input", 200], ["answer", "textarea", 2000]]) {
            const label = el("label", "", name === "question" ? "Question" : "Answer");
            const input = el(tag);
            input.value = row[name];
            input.maxLength = max;
            input.required = true;
            if (tag === "textarea") input.rows = 4;
            input.addEventListener("input", () => { row[name] = input.value; sync(); });
            label.append(input);
            fields.append(label);
        }
        const controls = el("div", "row-actions");
        const edit = editIcon("Edit FAQ", () => {
            preview.hidden = true;
            fields.hidden = false;
            fields.querySelector("input").focus({ preventScroll: true });
        });
        const remove = editIcon("Remove FAQ", () => {
            editorFaq.splice(editorFaq.indexOf(row), 1);
            item.remove();
            renumber();
            sync();
            add.focus({ preventScroll: true });
        }, "trash");
        remove.dataset.faqAction = "remove";
        controls.append(edit, remove);
        const done = action("Done", "text-link", () => {
            for (const input of fields.querySelectorAll("input,textarea")) {
                input.setCustomValidity(input.value.trim() ? "" : "Enter a question and answer.");
                if (!input.reportValidity()) return;
            }
            preview.querySelector("summary").textContent = row.question;
            preview.querySelector("p").textContent = row.answer;
            fields.hidden = true;
            preview.hidden = false;
            edit.focus({ preventScroll: true });
        });
        fields.addEventListener("input", event => event.target.setCustomValidity(""));
        fields.append(done);
        item.append(preview, controls, fields);
        list.append(item);
        if (focus) fields.querySelector("input").focus({ preventScroll: true });
    };
    const add = action("Add FAQ", "text-link course-add-item", () => {
        const row = { question: "", answer: "" };
        editorFaq.push(row);
        addRow(row, true);
        renumber();
        sync();
    });
    editorFaq.forEach(row => addRow(row));
    panel.replaceChildren(list, add, el("p", "muted", "Add up to 20 questions. Changes are visible to learners only after you save the course."));
    renumber();
}
function updateEditorSummary() {
    const form = $("courseForm"), canvas = $("editorCanvas");
    const count = name => form.elements.namedItem(name).value.split(/\r?\n/).filter(line => line.trim()).length;
    const price = form.elements.namedItem("price").valueAsNumber;
    const original = form.elements.namedItem("originalPrice").valueAsNumber;
    const priceDisplay = canvas.querySelector('[data-edit-field="price"] .course-price');
    priceDisplay.replaceChildren(el("span", "course-price-amount", Number.isFinite(price) ? priceText(price) : "Set a price"));
    if (Number.isFinite(original) && original > price) priceDisplay.append(el("del", "", rupiah(original)));
    for (const name of ["price", "originalPrice"]) form.elements.namedItem(name).closest("label").hidden = form.elements.namedItem("free").checked;
    canvas.querySelector('[data-purchase="cart"]').hidden = price === 0;
    canvas.querySelector('[data-purchase="book"] span').textContent = price === 0 ? "Join for Free" : "Book a Class";
    if (form.elements.namedItem("published").checked) canvas.querySelector(".purchase-panel > .purchase-note").textContent = purchaseTerms(price);
    $("editorStatus").textContent = editorDirty ? "Unsaved changes" : "Edit any field below. Nothing changes for learners until you save.";
    $("saveCourseButton").textContent = form.elements.namedItem("published").checked ? editingId ? "Save changes" : "Publish course" : "Save paused course";
    if (editingId) {
        $("coursePageTitle").textContent = form.elements.namedItem("title").value || courses[editingId].title;
    }
    const previewList = canvas.querySelector(".curriculum-preview .curriculum-list");
    previewList.replaceChildren();
    form.elements.namedItem("curriculum").value.split(/\r?\n/).filter(line => line.trim()).slice(0, 3).forEach((line, index) => {
        previewList.append(curriculumItem(line, index));
    });
    canvas.querySelector(".curriculum-preview .detail-side-heading .muted").textContent = itemCount(count("curriculum"));
    canvas.querySelector('[data-detail-panel="curriculum"] > .muted').textContent = itemCount(count("curriculum"));
    if (!editorFaqCustomized) {
        const rows = canvas.querySelectorAll(".faq-editor-item");
        courseFaq({ price, schedule: form.elements.namedItem("schedule").value }).forEach(({ question, answer }, index) => {
            Object.assign(editorFaq[index], { question, answer });
            rows[index].querySelector("input").value = rows[index].querySelector("summary").textContent = question;
            rows[index].querySelector("textarea").value = rows[index].querySelector("details p").textContent = answer;
        });
    }
    $("removeCoursePreview").hidden = !form.elements.namedItem("previewFile").files?.length && (removedPreview || !(editorSource()?.previewPath || editorSource()?.coverURL));
    if (editorDirty) {
        editRevision++;
        clearTimeout(autosaveTimer);
        autosaveTimer = setTimeout(autosaveDraft, 1500);
    }
}
function closeEditor() {
    editorProfileStop();
    editorProfileStop = () => {};
    if (editorPreviewURL) URL.revokeObjectURL(editorPreviewURL);
    editorPreviewURL = "";
    clearTimeout(autosaveTimer);
    editorDirty = false;
    teacherEditDirty = false;
    $("courseEditor").hidden = true;
    $("courseDetail").hidden = false;
    $("editorFieldBank").append(...editorLabels);
    $("editorCanvas").replaceChildren();
    $("courseForm").reset();
    editingId = "";
    editingDraftId = "";
}
function requestEditorExit(callback, cancelling = false) {
    if (editorBusy || teacherEditBusy) return;
    if (!editorDirty && !teacherEditDirty && !(cancelling && autosaved)) { closeEditor(); callback(); return; }
    const ask = () => {
        pendingEditorExit = callback;
        cancellingEdits = cancelling;
        $("discardCourseText").textContent = cancelling
            ? draftBaseline ? "This puts your private draft back to how it was when you opened it." : "This also removes the private draft that was saved for you while you typed."
            : "Some changes could not be saved to your private draft. Keep editing or leave without them.";
        openDialog("discardCourseDialog");
        $("keepCourseEdit").focus();
    };
    if (cancelling || teacherEditDirty) return ask();
    // Leaving keeps the work: save what was just typed, and only ask if that fails.
    return Promise.race([autosaveDraft(), new Promise(resolve => setTimeout(resolve, 5000, false))]).then(saved => {
        if ($("courseEditor").hidden) return;
        if (!saved) return ask();
        closeEditor();
        callback();
    });
}
$("keepCourseEdit").addEventListener("click", () => $("discardCourseDialog").close());
$("discardCourseEdit").addEventListener("click", async () => {
    const next = pendingEditorExit, undo = cancellingEdits, before = draftBaseline;
    $("discardCourseDialog").close();
    clearTimeout(autosaveTimer);
    editorDirty = false;
    if (undo && autosaving) await autosaving;
    const draftId = editingDraftId, courseId = editingId, saved = autosaved;
    closeEditor();
    next?.();
    if (!undo || !saved) return;
    try {
        if (before) await saveCourseDraft(before, draftId, courseId);
        else await deleteCourseDraft(draftId);
    } catch (failure) { error(`Your changes could not be undone. ${failure.message}`); }
});
$("cancelCourseEdit").addEventListener("click", () => {
    const courseId = editorReturnCourse;
    const tab = $("editorCanvas").querySelector('[aria-selected="true"]')?.dataset.detailTab;
    requestEditorExit(() => {
        if (courseId) {
            showCourse(courseId, false);
            if (tab) selectDetailTab(tab);
        } else setStudioView(true);
    }, true);
});
$("courseForm").addEventListener("keydown", event => {
    // Enter would press "Save private draft" and close the editor.
    if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || !event.target.matches("input,select")) return;
    event.preventDefault();
    event.target.closest(".course-inline-control")?.querySelector(".course-inline-inputs > .text-link")?.click();
});
$("archiveEditorCourse").addEventListener("click", () => {
    archiveId = editingId;
    $("archiveCourseName").textContent = courses[editingId].title;
    $("archiveError").hidden = true;
    openDialog("archiveDialog");
    $("archiveCancel").focus();
});
$("courseForm").addEventListener("input", event => {
    event.target.removeAttribute("aria-invalid");
    $("editorError").hidden = true;
    if (event.target.name === "free") {
        const { price, originalPrice, free } = $("courseForm").elements;
        price.value = free.checked ? 0 : "";
        if (free.checked) originalPrice.value = "";
    }
    editorDirty = true;
    updateEditorSummary();
    if (!$("courseForm").elements.namedItem("previewFile").files?.length && (removedPreview || !(editorSource()?.previewPath || editorSource()?.coverURL))) renderMediaPreview(null, null);
});
$("courseForm").addEventListener("invalid", event => {
    const panel = event.target.closest("[data-detail-panel]");
    if (panel) selectDetailTab(panel.dataset.detailPanel, false, $("editorCanvas"));
    openCourseField(event.target);
}, true);
function openCourseField(field) {
    const control = field.closest(".course-inline-control");
    const faqFields = field.closest(".faq-editor-fields");
    if (faqFields) {
        faqFields.hidden = false;
        faqFields.parentElement.querySelector("details").hidden = true;
    }
    if (control) {
        control.querySelector(".course-inline-display").hidden = true;
        control.querySelector(".course-inline-inputs").hidden = false;
    }
}
const COURSE_FIELD_NAMES = {
    title: "course title", teacherName: "your name (set it in Profile)", summary: "about this course", whatYouLearn: "what students will learn",
    curriculum: "curriculum", schedule: "schedule or access details", price: "price", sessionCount: "number of sessions",
    sessionDurationMinutes: "minutes per session", completionDeadline: "session deadline", cancellationTerms: "cancellation terms"
};
/* Says what is missing beside the Publish button, then opens the first field that needs work. */
function showCourseProblems() {
    const { elements } = $("courseForm");
    const needed = ["title", "teacherName", "price", "summary", "whatYouLearn", "curriculum", "schedule",
        ...(elements.namedItem("agreementEnabled").checked ? ["sessionCount", "sessionDurationMinutes", "completionDeadline", "cancellationTerms"] : [])];
    const isEmpty = field => (needed.includes(field.name) || field.required) && !field.value.trim() && !field.validity.badInput;
    const problems = [...elements].filter(field => field.matches("input,textarea,select") && (isEmpty(field) || !field.validity.valid));
    const place = field => needed.includes(field.name) ? needed.indexOf(field.name) : needed.length;
    problems.sort((a, b) => place(a) - place(b));
    if (!problems.length) return false;
    const missing = [...new Set(problems.filter(isEmpty).map(field => COURSE_FIELD_NAMES[field.name] || "FAQ question and answer"))];
    const wrong = problems.filter(field => !isEmpty(field)).map(field => `Check ${COURSE_FIELD_NAMES[field.name] || field.closest("label")?.firstChild.textContent.trim().toLowerCase() || "this field"}: ${field.validationMessage}`);
    problems.forEach(field => { openCourseField(field); field.setAttribute("aria-invalid", "true"); });
    error([missing.length && `Still needed: ${missing.join(", ")}.`, ...wrong].filter(Boolean).join(" "), $("editorError"));
    const canvas = $("editorCanvas");
    const first = problems.find(field => field.name !== "teacherName");
    if (["whatYouLearn", "curriculum"].includes(first?.name)) {
        // These two are edited as lists, so open the first line, or add one.
        const section = canvas.querySelector(`.editor-${first.name}`).closest(".editor-list");
        activateCourseField({ name: first.name, add: !section.querySelector("li") });
        section.scrollIntoView({ block: "center" });
    } else if (first) {
        const panel = first.closest("[data-detail-panel]");
        if (panel) selectDetailTab(panel.dataset.detailPanel, false, canvas);
        first.scrollIntoView({ block: "center" });
        first.focus({ preventScroll: true });
    }
    return true;
}
$("courseForm").elements.namedItem("previewFile").addEventListener("change", () => {
    removedPreview = false;
    renderMediaPreview($("courseForm").elements.namedItem("previewFile").files?.[0] || null, editorSource());
    editorDirty = true;
    updateEditorSummary();
});
window.addEventListener("beforeunload", event => {
    if (!editorDirty && !editorBusy && !teacherEditDirty && !teacherEditBusy) return;
    event.preventDefault();
    event.returnValue = "";
});
document.addEventListener("click", event => {
    const link = event.target.closest("a[href]");
    if ($("courseEditor").hidden || !link || link.target === "_blank" || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
    event.preventDefault();
    requestEditorExit(() => { location.href = link.href; });
});
$("courseForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (editorBusy) return;
    const savingDraft = event.submitter?.id === "saveDraftButton";
    if (teacherEditDirty || teacherEditBusy) {
        return error("Save or cancel the teacher introduction changes before saving the course.", $("editorError"));
    }
    if (!savingDraft && showCourseProblems()) return;
    clearTimeout(autosaveTimer);
    if (autosaving) {
        editorBusy = true;
        await autosaving;
        editorBusy = false;
    }
    const form = $("courseForm"), fields = [...form.elements];
    const disabledStates = fields.map(field => field.disabled);
    const data = readCourseForm(savingDraft);
    let file = form.elements.namedItem("previewFile").files?.[0];
    const existing = editorSource();
    data.coverURL = removedPreview ? "" : existing?.coverURL || "";
    data.previewURL = removedPreview ? "" : existing?.previewURL || "";
    data.previewPath = removedPreview ? "" : existing?.previewPath || "";
    data.previewType = removedPreview ? "" : existing?.previewType || "";
    const current = version;
    const id = editingId;
    const draftId = editingDraftId;
    editorBusy = true;
    fields.forEach(field => field.disabled = true);
    $("editorError").hidden = true;
    $("editorStatus").textContent = `Saving your ${savingDraft ? "draft" : "course"}…${file || data.previewPath.startsWith("tutor-drafts/") ? " Copying the picture can take a few seconds." : ""}`;
    let uploadedRef = null;
    try {
        if (!savingDraft && !file && data.previewPath.startsWith("tutor-drafts/")) {
            try { file = await getBlob(storageRef(storage, data.previewPath), 20 * 1024 * 1024); }
            catch (failure) {
                console.error("[TutorCheck] Draft picture could not be copied:", failure);
                throw new Error("The picture saved with this draft could not be copied. Choose the picture again with the pencil on the course picture, then press Publish course.");
            }
        }
        // Private preview paths are validated as drafts until their public copy exists.
        validateCourse(data, { draft: savingDraft || data.previewPath.startsWith("tutor-drafts/") });
        if (!savingDraft) validateCourse({ ...data, previewPath: "", previewURL: "", previewType: "" });
        if (file) {
            await validatePreviewFile(file);
            if (current !== version) throw new Error("Your account changed. Reopen the course editor to continue.");
            const extension = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm" }[file.type];
            const previewPath = `${savingDraft ? "tutor-drafts" : "tutor-courses"}/${auth.currentUser.uid}/${crypto.randomUUID()}/preview.${extension}`;
            uploadedRef = storageRef(storage, previewPath);
            await uploadBytes(uploadedRef, file, { contentType: file.type });
            data.previewURL = savingDraft ? "" : await getDownloadURL(uploadedRef);
            data.previewPath = previewPath;
            data.previewType = file.type.startsWith("video/") ? "video" : "image";
        }
        validateCourse(data, { draft: savingDraft });
        if (current !== version) throw new Error("Your account changed. Reopen the course editor to continue.");
        if (savingDraft) {
            const savedDraftId = await saveCourseDraft(data, draftId, id);
            uploadedRef = null;
            if (current !== version) return;
            drafts[savedDraftId] = { ...validateCourse(data, { draft: true }), courseId: id, teacherId: uid, updatedAt: Date.now() };
            closeEditor();
            setStudioView(true);
            $("marketStatus").textContent = "Private draft saved. Resume it from your course list, including after signing in on another device.";
            if (existing?.previewPath?.startsWith("tutor-drafts/") && existing.previewPath !== data.previewPath) {
                try { await deleteObject(storageRef(storage, existing.previewPath)); }
                catch (failure) {
                    console.error("[TutorCheck] Previous draft preview cleanup failed:", failure);
                    if (current === version) error("Draft saved, but its previous private preview could not be removed from storage.");
                }
            }
            return;
        }
        const savedId = await saveCourse(data, id, draftId);
        uploadedRef = null;
        if (current !== version) return;
        courses[savedId] = { ...courses[id], ...validateCourse(data), teacherId: uid, createdAt: courses[id]?.createdAt || Date.now(), updatedAt: Date.now() };
        const selectedTab = $("editorCanvas").querySelector('[aria-selected="true"]')?.dataset.detailTab;
        closeEditor();
        showCourse(savedId, false);
        if (selectedTab) selectDetailTab(selectedTab);
        let cleanupWarning = "";
        if (existing?.previewPath && existing.previewPath !== data.previewPath) {
            try { await deleteObject(storageRef(storage, existing.previewPath)); }
            catch (cleanupError) {
                console.error("[TutorCheck] Previous course media could not be removed:", cleanupError);
                cleanupWarning = " The previous preview could not be removed from storage.";
            }
        }
        if (current === version) {
            $("marketStatus").textContent = `Course saved. Published courses appear immediately.${cleanupWarning}`;
            if (detailId === savedId) {
                const feedback = $("courseDetail").querySelector(".detail-feedback");
                if (feedback) feedback.textContent = `Course saved.${cleanupWarning}`;
            }
        }
    } catch (err) {
        if (uploadedRef) {
            try { await deleteObject(uploadedRef); }
            catch (cleanupError) { console.error("[TutorCheck] Unused course preview could not be removed:", cleanupError); }
        }
        if (current === version) {
            updateEditorSummary();
            error(err, $("editorError"));
            const missing = ["whatYouLearn", "curriculum"].find(name => !form.elements.namedItem(name).value.trim());
            if (missing) selectDetailTab(missing === "curriculum" ? "curriculum" : "overview", false, $("editorCanvas"));
        }
    }
    finally { editorBusy = false; fields.forEach((field, index) => field.disabled = disabledStates[index]); }
});
function readCourseForm(asDraft) {
    const form = $("courseForm");
    const data = Object.fromEntries(new FormData(form));
    data.keywords = [...form.querySelectorAll('[name="keywords"]:checked')].map(box => box.value);
    data.faqCustomized = editorFaqCustomized;
    data.faq = editorFaqCustomized ? editorFaq.map(row => ({ ...row })) : null;
    data.price = Number(data.price); data.originalPrice = Number(data.originalPrice || 0); data.maxStudents = Number(data.maxStudents || 0); data.published = form.elements.namedItem("published").checked;
    data.agreementEnabled = form.elements.namedItem("agreementEnabled").checked;
    if (asDraft && form.elements.namedItem("price").value === "" && !data.originalPrice) data.originalPrice = 1;
    return data;
}
/* Saves the text to a private draft shortly after typing stops. Pictures and publishing still need a button. */
async function autosaveDraft() {
    clearTimeout(autosaveTimer);
    if (autosaving) await autosaving;
    if (!editorDirty) return true;
    if (editorBusy || $("courseEditor").hidden) return false;
    autosaving = writeAutosave();
    try { return await autosaving; }
    finally { autosaving = null; }
}
async function writeAutosave() {
    const form = $("courseForm"), current = version, id = editingId, revision = editRevision;
    const data = readCourseForm(true), existing = editorSource();
    if (!existing && !["title", "summary", "whatYouLearn", "curriculum", "schedule"].some(name => data[name].trim())) return true;
    for (const key of ["coverURL", "previewURL", "previewPath", "previewType"]) data[key] = existing?.[key] || "";
    $("editorStatus").textContent = "Saving draft…";
    try {
        const checked = validateCourse(data, { draft: true });
        const savedId = await saveCourseDraft(data, editingDraftId, id);
        if (current !== version) return false;
        drafts[savedId] = { ...checked, courseId: id, teacherId: uid, createdAt: drafts[savedId]?.createdAt || Date.now(), updatedAt: Date.now() };
        editingDraftId = savedId;
        autosaved = true;
        if (revision !== editRevision) return false;
        const picture = removedPreview || form.elements.namedItem("previewFile").files?.length;
        editorDirty = Boolean(picture);
        $("editorStatus").textContent = `Draft saved at ${new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(new Date())}.${picture ? " Press Save private draft to keep the picture change." : ""}`;
        return !picture;
    } catch (failure) {
        if (current === version) $("editorStatus").textContent = `Not saved yet. ${failure.message}`;
        return false;
    }
}
$("checkoutButton").addEventListener("click", async () => {
    if (!requireLogin() || checkoutBusy) return;
    checkoutBusy = true; renderCart();
    $("cartError").hidden = true;
    $("cartStatus").textContent = "Sending enrollment requests...";
    const current = version, ids = Object.keys(library.cart || {});
    const failures = [];
    let sent = 0, joined = 0;
    for (const id of ids) {
        if (current !== version) break;
        const course = courses[id];
        if (!course?.published || course.archived || course.teacherId === uid) { failures.push("An unavailable course was left in your cart."); continue; }
        try {
            if (!requests[`${id}_${uid}`]) { if ((await sendEnrollment({ ...course, id }))?.status === "accepted") joined++; else sent++; }
            if (current !== version) break;
            await toggleLibrary("cart", id, false);
        } catch (err) { failures.push(`${course.title}: ${err.message}`); }
    }
    checkoutBusy = false;
    if (current !== version) return;
    const message = [joined && `You joined ${joined} free class${joined === 1 ? "" : "es"}.`,
        (sent || !joined) && `${sent} enrollment request${sent === 1 ? "" : "s"} sent.`, "No payment was collected."].filter(Boolean).join(" ");
    $("marketStatus").textContent = message;
    $("cartStatus").textContent = message;
    if (failures.length) error(failures.join("\n"), $("cartError"));
    renderCart();
});
TUTOR_CATEGORIES.forEach(([id, label]) => {
    const button = action("", "", () => { category = category === id ? "" : id; renderCatalog(); });
    button.dataset.category = id; button.setAttribute("aria-pressed", "false");
    const emoji = el("span", "mkt-chips__emoji", CATEGORY_EMOJI[id]); emoji.setAttribute("aria-hidden", "true");
    button.append(emoji, el("span", "", id === "ielts" ? "IELTS Prep" : label));
    $("categoryChoices").append(button);
    for (const list of ["editorCategory", "searchCategory"]) $(list).append(new Option(label, id));
});
Object.entries(TUTOR_TYPES).forEach(([id, label]) => {
    const option = el("option", "", label); option.value = id; $("editorType").append(option);
});
formatInputs().forEach(input => $("searchFormat").append(new Option(input.nextElementSibling.textContent, input.value)));
$("searchFormat").append(Object.assign(new Option("", "several"), { hidden: true, disabled: true }));
$("courseSort").addEventListener("change", renderCatalog);
$("courseSearch").addEventListener("input", renderCatalog);
$("teacherFilter").addEventListener("change", () => { selectedTeacher = $("teacherFilter").value; renderCatalog(); });
filterPanel.querySelectorAll('[type="checkbox"],[type="radio"]').forEach(input => input.addEventListener("change", renderCatalog));
for (const id of ["priceMinRange", "priceMaxRange"]) $(id).addEventListener("input", () => {
    const [low, high] = [Number($("priceMinRange").value), Number($("priceMaxRange").value)];
    // The thumbs stop at each other instead of crossing.
    if (id === "priceMinRange") setPriceRange(Math.min(low, high), high); else setPriceRange(low, Math.max(low, high));
    renderCatalog();
});
for (const id of ["priceMin", "priceMax"]) $(id).addEventListener("change", () => {
    setPriceRange(parsePrice($("priceMin").value), parsePrice($("priceMax").value));
    $(id).value = rupiah((id === "priceMin" ? minPrice : maxPrice) ?? (id === "priceMin" ? 0 : priceCeiling));
    renderCatalog();
});
$("seeAllDeals").addEventListener("click", () => {
    filterPanel.querySelector('[name="deal"]').checked = true;
    renderCatalog();
    $("catalog").scrollIntoView({ block: "start" });
    $("resultCount").focus({ preventScroll: true });
});
function openCatalog() {
    if (!classesView && !$("browseLayout").hidden) return;
    const url = new URL(location.href);
    for (const key of ["classes", "class", "course", "studio"]) url.searchParams.delete(key);
    rememberScroll();
    history.pushState({ marketplaceClasses: false }, "", url);
    showCatalog(false);
    window.scrollTo(0, 0);
}
function showResults() {
    renderCatalog();
    $("catalog").scrollIntoView({ block: "start" });
}
$("searchCategory").addEventListener("change", () => { category = $("searchCategory").value; renderCatalog(); });
// The format picker and the sidebar's format checkboxes are one filter.
$("searchFormat").addEventListener("change", () => {
    formatInputs().forEach(input => input.checked = input.value === $("searchFormat").value);
    renderCatalog();
});
$("marketSearch").addEventListener("submit", event => { event.preventDefault(); showResults(); });
const compactFilters = matchMedia("(max-width:1023px)");
function setFiltersExpanded(expanded) {
    $("filterControls").hidden = !expanded;
    $("toggleFilters").setAttribute("aria-expanded", String(expanded));
    $("toggleFilters").textContent = expanded ? "Hide filters" : "Show filters";
}
$("toggleFilters").addEventListener("click", () => setFiltersExpanded($("filterControls").hidden));
function syncFilterLayout() {
    if (compactFilters.matches && $("filterControls").contains(document.activeElement)) $("toggleFilters").focus({ preventScroll: true });
    setFiltersExpanded(!compactFilters.matches);
}
syncFilterLayout();
compactFilters.addEventListener("change", syncFilterLayout);
function resetFilters() {
    const recoverFocus = document.activeElement?.closest(".empty-state");
    const resetFocused = document.activeElement === $("resetFilters");
    category = ""; selectedTeacher = "";
    $("courseSearch").value = "";
    $("courseSort").value = "newest";
    $("teacherFilter").value = "";
    minPrice = maxPrice = null;
    facetInputs().forEach(input => input.checked = false);
    document.querySelector('[name="rating"][value=""]').checked = true;
    renderCatalog();
    if (recoverFocus) $("resultCount").focus({ preventScroll: true });
    else if (resetFocused) $("filterHeading").focus({ preventScroll: true });
}
$("resetFilters").addEventListener("click", resetFilters);
$("cartButton").addEventListener("click", () => { if (requireLogin()) { $("cartError").hidden = true; $("cartStatus").textContent = ""; renderCart(); openDialog("cartDialog"); } });
// Delegated, because the navbar redraws these links when the account role changes.
document.querySelector(".qcnav-links").addEventListener("click", event => {
    const tab = event.target.closest("#browseTab,#classesTab");
    if (!tab || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    if (tab.id === "browseTab") return openCatalog();
    if (classesView && !$("browseLayout").hidden) return;
    showClasses(true, false);
    window.scrollTo(0, 0);
});
$("manageButton").addEventListener("click", () => setStudioView($("teacherStudio").hidden));
$("newCourse").addEventListener("click", () => openEditor());
$("newFreeClass").addEventListener("click", () => openEditor("", { name: "title" }, "", true));
$("backToCatalog").addEventListener("click", () => {
    if (history.state?.marketplaceCourse) history.back();
    else {
        const url = new URL(location.href);
        url.searchParams.delete("course");
        history.replaceState(null, "", url);
        showCatalog();
    }
});
window.addEventListener("popstate", () => {
    const params = new URLSearchParams(location.search);
    const courseId = params.get("course");
    const savedY = history.state?.scrollY;
    const restore = typeof savedY === "number";
    if (courseId) showCourse(courseId, !restore);
    else if (params.get("studio") === "1" && role === "teacher") setStudioView(true, false, !restore);
    else if (params.get("classes") === "1" && params.get("class")) showClassRoom(params.get("class"), false, !restore);
    else if (params.get("classes") === "1") showClasses(false, !restore);
    else showCatalog(!restore);
    if (restore) requestAnimationFrame(() => window.scrollTo(0, savedY));
});
let catalogStop = () => {}, reviewsStop = () => {};
function updateConnectionStatus() {
    const message = [catalogFailure, reviewsFailure].filter(Boolean).join(" ");
    $("marketConnectionError").textContent = message;
    $("marketConnectionError").hidden = !message;
    $("retryMarketplace").hidden = !message;
    if (message) {
        $("courseGrid").setAttribute("aria-busy", "false");
        $("courseGrid").replaceChildren(el("p", "muted", "Courses could not load completely. Retry the connection above."));
    }
}
function connectMarketplace() {
    catalogStop();
    reviewsStop();
    catalogFailure = ""; reviewsFailure = "";
    catalogReady = false; reviewsReady = false;
    $("courseGrid").setAttribute("aria-busy", "true");
    $("courseGrid").replaceChildren(...Array.from({ length: 4 }, () => el("div", "skeleton")));
    updateConnectionStatus();
    catalogStop = watchCatalog(data => {
        courses = data; catalogReady = true; catalogFailure = "";
        updateConnectionStatus();
        syncPublicCourseData(); renderCatalog();
        if (!$("coursePage").hidden) renderDetail();
    }, err => {
        console.error("[TutorCheck] Course subscription failed:", err);
        catalogFailure = `Courses could not sync. ${err.message}`;
        updateConnectionStatus();
    });
    reviewsStop = watchReviews(data => {
        reviews = data; reviewsReady = true; reviewsFailure = "";
        updateConnectionStatus();
        renderCatalog();
        if (!$("coursePage").hidden) renderDetail();
    }, err => {
        console.error("[TutorCheck] Review subscription failed:", err);
        reviewsFailure = `Course ratings could not sync. ${err.message}`;
        updateConnectionStatus();
    });
}
$("retryMarketplace").addEventListener("click", connectMarketplace);
connectMarketplace();
const authStop = onAuthStateChanged(auth, user => {
    accountStop(); version++;
    pendingEnrollments.clear();
    authReady = true;
    uid = user?.uid || ""; role = "student"; roleReady = false; library = {}; requests = {}; requestsReady = false; inboxReady = false; inbox = {}; drafts = {};
    verificationStatus = { status: "loading" }; verificationLoading = false; verificationBusy = false; isMarketplaceModerator = false;
    $("verificationError").hidden = true;
    $("moderatorVerificationPanel").hidden = true;
    $("moderatorVerificationQueue").replaceChildren();
    document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
    if (!$("courseEditor").hidden) { closeEditor(); $("browseLayout").hidden = false; }
    $("teacherStudio").hidden = true;
    renderCatalog();
    if (!uid) return;
    const current = version;
    loadModeratorAccess(user, current);
    const guarded = callback => data => { if (current === version) { callback(data); renderCatalog(); } };
    accountStop = watchAccount(uid, {
        role: guarded(data => {
            const changed = !roleReady || role !== data;
            role = data; roleReady = true;
            if (changed && role === "teacher") loadTutorVerificationStatus(current);
            if (role !== "teacher" && !$("courseEditor").hidden) {
                closeEditor(); showCatalog(); error("Teacher access is required to edit courses.");
            } else if (!$("coursePage").hidden) renderDetail();
        }),
        library: guarded(data => { library = data; if (!$("coursePage").hidden) renderDetail(); }),
        requests: guarded(data => { requests = data; requestsReady = true; if (!$("coursePage").hidden) renderDetail(); }),
        inbox: guarded(data => { inbox = data; inboxReady = true; if (!$("coursePage").hidden) renderDetail(); }),
        drafts: guarded(data => { drafts = data; })
    }, err => { if (current === version) error(`Your Market account could not sync. Refresh to retry. ${err.message}`); });
});
window.addEventListener("pagehide", () => {
    editorProfileStop();
    if (editorPreviewURL) URL.revokeObjectURL(editorPreviewURL);
    accountStop(); catalogStop(); reviewsStop(); authStop();
    teacherIdentityStops.forEach(stop => stop());
    courseStudentStops.forEach(stop => stop());
    compactFilters.removeEventListener("change", syncFilterLayout);
}, { once: true });
