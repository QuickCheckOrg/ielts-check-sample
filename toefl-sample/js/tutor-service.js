import { auth, db } from "./firebase-config.js";
import { ref, get, set, update, push, onValue, query, orderByChild, equalTo, limitToLast, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js";
import { validateCourse, validateTeachingProfile, courseAgreement } from "./tutor-model.js?v=20270101-keywords";

const marketplaceFunctions = getFunctions(auth.app, "asia-southeast1");
const callMarketplace = name => httpsCallable(marketplaceFunctions, name);

function user() {
    if (!auth.currentUser) throw new Error("Sign in to continue.");
    return auth.currentUser;
}
export async function registerMarketplaceRole(role) {
    if (!["student", "teacher"].includes(role)) throw new Error("Choose Student or Teacher.");
    const target = ref(db, `tutor_roles/${user().uid}`);
    const existing = await get(target);
    // Only an approved application makes someone a teacher.
    if (existing.val() === "teacher" || existing.val() === "student") return existing.val();
    await set(target, "student");
    return "student";
}
export const watchCatalog = (callback, error) => onValue(ref(db, "tutor_courses"), snap => callback(snap.val() || {}), error);
export const watchReviews = (callback, error) => onValue(ref(db, "tutor_reviews"), snap => callback(snap.val() || {}), error);
export function watchCourseStats(id, callback, error) {
    const stats = {};
    const stops = ["students", "reserved"].map(key => onValue(ref(db, `tutor_course_stats/${id}/${key}`), snap => {
        stats[key] = snap.val();
        callback({ ...stats });
    }, error));
    return () => stops.forEach(stop => stop());
}
export const watchTeacherIdentity = (uid, callback, error) => onValue(ref(db, `tutor_public_teachers/${uid}`), snap => callback(snap.val() || {}), error);
export const watchTeachingRole = (uid, callback, error) => onValue(ref(db, `tutor_roles/${uid}`), snap => callback(snap.val() === "teacher"), error);
export const watchTeachingProfile = (uid, callback, error) => onValue(ref(db, `tutor_profiles/${uid}`), snap => callback(snap.val() || {}), error);
export const requestTutorVerification = async () => (await callMarketplace("requestTutorVerification")()).data;
export const getTutorVerificationStatus = async () => (await callMarketplace("getTutorVerificationStatus")()).data;
export const listTutorVerificationRequests = async () => (await callMarketplace("listTutorVerificationRequests")()).data.requests;
export const reviewTutorVerification = async (uid, status, reviewerNote) =>
    (await callMarketplace("reviewTutorVerification")({ uid, status, reviewerNote })).data;
export async function saveTeachingProfile(input) {
    const current = user();
    if ((await get(ref(db, `tutor_roles/${current.uid}`))).val() !== "teacher") throw new Error("Only teachers can edit a teaching profile.");
    await set(ref(db, `tutor_profiles/${current.uid}`), { ...validateTeachingProfile(input), updatedAt: serverTimestamp() });
}
export async function clearTeachingProfile() {
    const current = user();
    if ((await get(ref(db, `tutor_roles/${current.uid}`))).val() !== "teacher") throw new Error("Only teachers can clear a teaching profile.");
    await set(ref(db, `tutor_profiles/${current.uid}`), null);
}
export async function setCourseState(id, state) {
    if (!["published", "paused", "archived"].includes(state)) throw new Error("Invalid course state.");
    const current = user();
    if ((await get(ref(db, `tutor_roles/${current.uid}`))).val() !== "teacher") throw new Error("Only teachers can manage courses.");
    const target = ref(db, `tutor_courses/${id}`);
    const course = (await get(target)).val();
    if (!course || course.teacherId !== current.uid) throw new Error("You can only manage your own courses.");
    if (course.archived && state === "published") throw new Error("Restore this archived course before publishing.");
    await update(target, { published: state === "published", archived: state === "archived", updatedAt: serverTimestamp() });
}
export function watchAccount(uid, callbacks, error) {
    const stops = [
        onValue(ref(db, `tutor_roles/${uid}`), snap => callbacks.role(snap.val() || "student"), error),
        onValue(ref(db, `tutor_library/${uid}`), snap => callbacks.library(snap.val() || {}), error),
        ...(callbacks.drafts ? [onValue(ref(db, `tutor_drafts/${uid}`), snap => callbacks.drafts(snap.val() || {}), error)] : []),
        onValue(query(ref(db, "tutor_requests"), orderByChild("studentId"), equalTo(uid)), snap => callbacks.requests(snap.val() || {}), error),
        onValue(query(ref(db, "tutor_requests"), orderByChild("teacherId"), equalTo(uid)), snap => callbacks.inbox(snap.val() || {}), error)
    ];
    return () => stops.forEach(stop => stop());
}
export async function saveCourse(input, id, draftId = "") {
    const current = user();
    if ((await get(ref(db, `tutor_roles/${current.uid}`))).val() !== "teacher") throw new Error("Register as a teacher before publishing.");
    const course = validateCourse(input);
    if (draftId) {
        const draft = (await get(ref(db, `tutor_drafts/${current.uid}/${draftId}`))).val();
        if (!draft || draft.courseId !== (id || "")) throw new Error("This draft changed or was deleted. Reopen it before publishing.");
    }
    if (id) {
        const target = ref(db, `tutor_courses/${id}`);
        const existing = (await get(target)).val();
        if (!existing || existing.teacherId !== current.uid) throw new Error("You can only edit your own courses.");
        if (existing.archived) throw new Error("Restore this archived course before editing.");
        if (draftId) {
            await update(ref(db), {
                [`tutor_courses/${id}`]: { ...existing, ...course, updatedAt: serverTimestamp() },
                [`tutor_drafts/${current.uid}/${draftId}`]: null
            });
        } else await update(target, { ...course, updatedAt: serverTimestamp() });
        return id;
    }
    const target = push(ref(db, "tutor_courses"));
    const value = { ...course, teacherId: current.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    if (draftId) {
        await update(ref(db), { [`tutor_courses/${target.key}`]: value, [`tutor_drafts/${current.uid}/${draftId}`]: null });
    } else await set(target, value);
    return target.key;
}
export async function saveCourseDraft(input, id = "", courseId = "") {
    const current = user();
    if ((await get(ref(db, `tutor_roles/${current.uid}`))).val() !== "teacher") throw new Error("Only teachers can save course drafts.");
    if (courseId) {
        const course = (await get(ref(db, `tutor_courses/${courseId}`))).val();
        if (!course || course.teacherId !== current.uid || course.archived) throw new Error("You can only draft changes to your own active courses.");
    }
    const data = validateCourse(input, { draft: true });
    const target = id ? ref(db, `tutor_drafts/${current.uid}/${id}`) : push(ref(db, `tutor_drafts/${current.uid}`));
    const existing = id ? (await get(target)).val() : null;
    await set(target, {
        ...data, courseId, teacherId: current.uid,
        createdAt: existing?.createdAt || serverTimestamp(), updatedAt: serverTimestamp()
    });
    return id || target.key;
}
export async function deleteCourseDraft(id) {
    await set(ref(db, `tutor_drafts/${user().uid}/${id}`), null);
}
export async function toggleLibrary(kind, id, enabled) {
    if (!["cart", "favorites"].includes(kind)) throw new Error("Invalid library action.");
    await set(ref(db, `tutor_library/${user().uid}/${kind}/${id}`), enabled ? true : null);
}
export async function requestEnrollment(course) {
    user();
    const agreement = courseAgreement(course);
    return (await callMarketplace("createEnrollmentRequest")({
        courseId: course.id,
        agreement: agreement ? { ...agreement, courseTitle: course.title, teacherId: course.teacherId, price: course.price } : null
    })).data;
}
export async function changeRequest(id, status) {
    user();
    if (!["accepted", "declined", "cancelled"].includes(status)) throw new Error("Invalid request status.");
    return (await callMarketplace("changeEnrollmentRequest")({ requestId: id, status })).data;
}
export async function submitReview(courseId, rating, text) {
    const current = user();
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !text.trim() || text.trim().length > 1000) throw new Error("Choose 1-5 stars and write a review up to 1,000 characters.");
    await set(ref(db, `tutor_reviews/${courseId}/${current.uid}`), {
        rating, text: text.trim(), studentName: (current.displayName || "Learner").slice(0, 100), updatedAt: serverTimestamp()
    });
}

/* Class pages. Database rules allow only the course's teacher and its accepted learners. */
const room = (courseId, path) => ref(db, `tutor_classrooms/${courseId}/${path}`);
const httpsLink = value => {
    let link;
    try { link = new URL(String(value).trim()); } catch { throw new Error("Paste a full link that starts with https://"); }
    if (link.protocol !== "https:" || link.href.length > 2000) throw new Error("Paste a full link that starts with https://");
    return link.href;
};
/* Pass a learner's id to read only their attendance; the teacher reads everyone's. */
export function watchClassRoom(courseId, studentId, callback, error) {
    const watch = (part, target, fallback) => onValue(target, snap => callback(part, snap.val() || fallback), problem => error(part, problem));
    const stops = [
        watch("link", room(courseId, "link"), ""),
        watch("materials", room(courseId, "materials"), {}),
        watch("discussion", query(room(courseId, "discussion"), orderByChild("createdAt"), limitToLast(100)), {}),
        watch("attendance", room(courseId, studentId ? `attendance/${studentId}` : "attendance"), {})
    ];
    return () => stops.forEach(stop => stop());
}
export const checkIn = (courseId, session) => set(room(courseId, `attendance/${user().uid}/${session}/student`), serverTimestamp());
export const markAttendance = (courseId, studentId, session, status) => set(room(courseId, `attendance/${studentId}/${session}/teacher`), status);
export const saveClassLink = async (courseId, link) => set(room(courseId, "link"), link.trim() ? httpsLink(link) : null);
export async function addMaterial(courseId, title, url) {
    if (!title.trim() || title.trim().length > 120) throw new Error("Give this material a title of up to 120 characters.");
    await set(push(room(courseId, "materials")), { title: title.trim(), url: httpsLink(url), createdAt: serverTimestamp() });
}
export const removeMaterial = (courseId, id) => set(room(courseId, `materials/${id}`), null);
export async function postDiscussion(courseId, text) {
    const current = user();
    if (!text.trim() || text.trim().length > 1000) throw new Error("Write a message of up to 1,000 characters.");
    await set(push(room(courseId, "discussion")), { uid: current.uid, name: (current.displayName || "Learner").slice(0, 100), text: text.trim(), createdAt: serverTimestamp() });
}
export const removeDiscussion = (courseId, id) => set(room(courseId, `discussion/${id}`), null);

/* Teacher applications. Database rules let only the Quick Check admin read them all or decide. */
export const watchTeacherApplication = (uid, callback, error) => onValue(ref(db, `teacher_applications/${uid}`), snap => callback(snap.val()), error);
export const watchTeacherApplications = (callback, error) => onValue(ref(db, "teacher_applications"), snap => callback(snap.val() || {}), error);
export async function applyToTeach(input) {
    const current = user(), value = { status: "pending", email: current.email, appliedAt: serverTimestamp() };
    for (const [key, min, max, label] of [["name", 1, 100, "your name"], ["qualification", 1, 200, "your qualification"], ["subjects", 1, 200, "what you would like to teach"], ["about", 30, 1500, "at least 30 characters about your teaching"]]) {
        value[key] = String(input[key] || "").trim();
        if (value[key].length < min || value[key].length > max) throw new Error(`Enter ${label}.`);
    }
    value.experience = Number(input.experience);
    if (String(input.experience ?? "").trim() === "" || !Number.isInteger(value.experience) || value.experience < 0 || value.experience > 80) throw new Error("Enter your years of experience as a whole number.");
    if (String(input.link || "").trim()) value.link = httpsLink(input.link);
    // The admin check reads the email in the sign-in token, so make sure it is current.
    await current.getIdToken?.(true);
    await set(ref(db, `teacher_applications/${current.uid}`), value);
}
export async function reviewTeacherApplication(uid, status, note = "") {
    if (!["approved", "rejected"].includes(status)) throw new Error("Choose approve or do not approve.");
    const base = `teacher_applications/${uid}`;
    await update(ref(db), {
        [`${base}/status`]: status, [`${base}/reviewedAt`]: serverTimestamp(), [`${base}/reviewerNote`]: note.trim().slice(0, 500) || null,
        ...(status === "approved" ? { [`tutor_roles/${uid}`]: "teacher" } : {})
    });
}
