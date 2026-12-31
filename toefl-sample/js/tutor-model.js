export const TUTOR_CATEGORIES = [
    ["ielts", "IELTS Preparation", "rosette-discount-check"],
    ["speaking", "Speaking", "messages"], ["listening", "Listening", "headphones"],
    ["reading", "Reading", "book"], ["writing", "Writing", "pencil"],
    ["general", "General English", "school"], ["business", "Business English", "briefcase"],
    ["others", "Others", "category"]
];
export const TUTOR_TYPES = { live: "Live Classes", self: "Self-Paced", package: "Packages" };
const DAY_NAMES = [["sunday", "sun", "minggu", "ahad"], ["monday", "mon", "senin"], ["tuesday", "tues", "tue", "selasa"],
    ["wednesday", "wed", "rabu"], ["thursday", "thurs", "thur", "thu", "kamis"], ["friday", "fri", "jumat"], ["saturday", "sat", "sabtu"]];
/* Teachers type class days freely, in English or Indonesian. Returns weekday numbers, Sunday first. */
export function classDays(text) {
    const clean = String(text || "").toLowerCase().replace(/['’]/g, "");
    if (/\b(every ?day|daily|setiap hari)\b/.test(clean)) return [0, 1, 2, 3, 4, 5, 6];
    const days = new Set();
    if (/\bweekdays?\b/.test(clean)) [1, 2, 3, 4, 5].forEach(day => days.add(day));
    if (/\bweekends?\b/.test(clean)) [0, 6].forEach(day => days.add(day));
    const found = [...clean.matchAll(/[a-z]+/g)].map(match => ({
        day: DAY_NAMES.findIndex(names => names.some(name => match[0] === name || match[0] === `${name}s`)),
        start: match.index, end: match.index + match[0].length
    })).filter(item => item.day >= 0);
    found.forEach((item, index) => {
        days.add(item.day);
        const next = found[index + 1];
        if (next && /^\s*(-|–|to|until|sampai|s\/d)\s*$/.test(clean.slice(item.end, next.start))) {
            for (let day = item.day; day !== next.day; day = (day + 1) % 7) days.add(day);
        }
    });
    return [...days].sort();
}
/* Next class dates (local time) from the days and times the teacher entered. */
export function upcomingSessions(course, { now = new Date(), limit = 3, until = "" } = {}) {
    const at = (date, time, fallback) => {
        const [hours, minutes] = (time || fallback).split(":").map(Number);
        return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
    };
    const days = classDays(course.scheduleDays);
    const start = course.startDate ? new Date(`${course.startDate}T00:00:00`) : null;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const first = start && start > today ? start : today;
    const last = until ? new Date(`${until}T23:59:59`) : null;
    const sessions = [];
    for (let offset = 0; offset < (days.length ? 7 * limit + 7 : 1) && sessions.length < limit; offset++) {
        const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + offset);
        if (last && date > last) break;
        if (days.length ? !days.includes(date.getDay()) : !start || +date !== +start) continue;
        if (at(date, course.endTime || course.startTime, "23:59") >= now) sessions.push(at(date, course.startTime, "00:00"));
    }
    return sessions;
}
export const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/* Every planned class date, past and future, as YYYY-MM-DD. Without a session count, one session is planned per lesson. */
export function classSessions(course, { joined = 0, until = "", count = 0 } = {}) {
    const days = classDays(course.scheduleDays);
    if (!course.startDate && (!days.length || !joined)) return [];
    const start = course.startDate ? new Date(`${course.startDate}T00:00:00`) : new Date(joined);
    if (!days.length) return [dateKey(start)];
    const lessons = String(course.curriculum || "").split(/\r?\n/).filter(line => line.trim()).length;
    const total = Math.min(count || course.sessionCount || lessons || 1, 100);
    const keys = [];
    for (let offset = 0; keys.length < total && offset < 7 * total + 7; offset++) {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
        const key = dateKey(date);
        if (until && key > until) break;
        if (days.includes(date.getDay())) keys.push(key);
    }
    return keys;
}
/* Value of accepted enrollments for each of the last 12 months, oldest first. */
export function monthlyEarnings(requests, now = new Date()) {
    const months = Array.from({ length: 12 }, (_, index) => ({ date: new Date(now.getFullYear(), now.getMonth() - 11 + index, 1), total: 0 }));
    for (const request of requests) {
        if (request.status !== "accepted" || !Number.isFinite(request.price) || !Number.isFinite(request.createdAt)) continue;
        const at = new Date(request.createdAt);
        const index = 11 - ((now.getFullYear() - at.getFullYear()) * 12 + now.getMonth() - at.getMonth());
        if (months[index]) months[index].total += request.price;
    }
    return months;
}
export function courseFaq(input, { draft = false } = {}) {
    if (input.faqCustomized !== true) return [
        input.price === 0 ? { question: "How do I join this course?", answer: "Choose Join for Free. You are in straight away, without waiting for approval." }
            : { question: "How do I join this course?", answer: "Choose Book a Class to send an enrollment request. The teacher will follow up about the schedule." },
        input.price === 0 ? { question: "Do I need to pay?", answer: "No. This class is free." }
            : { question: "Do I pay on this page?", answer: "No. The Market does not process payments. Confirm payment and class arrangements directly with the teacher." },
        { question: "Where can I see the schedule?", answer: input.schedule || "The teacher has not added schedule details yet." }
    ];
    const source = input.faq ?? {};
    if (typeof source !== "object" || Object.keys(source).length > 20) throw new Error("Add no more than 20 FAQ entries.");
    return Object.entries(source).sort(([a], [b]) => Number(a) - Number(b)).map(([key, item], index) => {
        if (!/^(?:[0-9]|1[0-9])$/.test(key) || !item || typeof item !== "object" ||
            Object.keys(item).some(name => !["question", "answer"].includes(name))) throw new Error("Enter valid FAQ questions and answers.");
        const row = {};
        for (const [name, max] of [["question", 200], ["answer", 2000]]) {
            if (typeof item[name] !== "string") throw new Error(`Enter FAQ ${index + 1} ${name}.`);
            row[name] = item[name].trim();
            if ((!draft && !row[name]) || row[name].length > max) throw new Error(`Enter FAQ ${index + 1} ${name} (${draft ? 0 : 1}-${max} characters).`);
        }
        return row;
    });
}
export function courseAgreement(input, { draft = false } = {}) {
    if (input.agreementEnabled !== true) return null;
    const agreement = {
        version: 1,
        sessionCount: Number(input.sessionCount || 0),
        sessionDurationMinutes: Number(input.sessionDurationMinutes || 0),
        completionDeadline: String(input.completionDeadline || ""),
        cancellationTerms: String(input.cancellationTerms || "").trim()
    };
    for (const [key, max, label] of [["sessionCount", 100, "session count"], ["sessionDurationMinutes", 480, "session duration in minutes"]]) {
        if (!Number.isSafeInteger(agreement[key]) || agreement[key] < (draft ? 0 : 1) || agreement[key] > max) {
            throw new Error(`Enter ${label} from 1 to ${max}.`);
        }
    }
    const date = new Date(`${agreement.completionDeadline}T00:00:00.000Z`);
    if ((!draft || agreement.completionDeadline) && (!/^\d{4}-\d{2}-\d{2}$/.test(agreement.completionDeadline) ||
        Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== agreement.completionDeadline)) {
        throw new Error("Choose a valid course completion deadline.");
    }
    if (input.startDate && agreement.completionDeadline && agreement.completionDeadline < input.startDate) {
        throw new Error("The completion deadline cannot be before the first class date.");
    }
    if ((!draft && !agreement.cancellationTerms) || agreement.cancellationTerms.length > 2000) {
        throw new Error("Enter cancellation and rescheduling terms (1-2,000 characters).");
    }
    return agreement;
}
// The topics Explore uses to match a course with learners' interests. The database rules check each word.
export function courseKeywords(input) {
    const keywords = Object.values(input?.keywords || {});
    if (keywords.length > 3 || new Set(keywords).size !== keywords.length || keywords.some(tag => typeof tag !== "string" || !tag)) {
        throw new Error("Choose up to three different learning keywords.");
    }
    return keywords;
}
export function validateCourse(input, { draft = false } = {}) {
    const course = {};
    for (const [key, max] of [["title", 120], ["summary", 500], ["whatYouLearn", 1200], ["curriculum", 5000], ["schedule", 300], ["teacherName", 100]]) {
        course[key] = String(input[key] || "").trim();
        if ((!draft && !course[key]) || course[key].length > max) throw new Error(`Enter ${key} (${draft ? 0 : 1}-${max} characters).`);
    }
    if (!TUTOR_CATEGORIES.some(([id]) => id === input.category) || !Object.hasOwn(TUTOR_TYPES, input.type)) throw new Error("Choose a course category and type.");
    if (![input.price, input.originalPrice].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 100000000) ||
        (input.originalPrice !== 0 && input.originalPrice <= input.price)) throw new Error("Use whole-rupiah prices; the original price must exceed the current price.");
    const coverURL = String(input.coverURL || "").trim();
    if (coverURL.length > 2000) throw new Error("Cover-image URLs must be 2,000 characters or fewer.");
    if (coverURL) {
        let url;
        try { url = new URL(coverURL); } catch { throw new Error("Enter a valid HTTPS cover-image URL."); }
        if (url.protocol !== "https:") throw new Error("Cover images must use HTTPS.");
    }
    const previewURL = String(input.previewURL || "").trim();
    const previewPath = String(input.previewPath || "").trim();
    const previewType = String(input.previewType || "");
    if (previewURL.length > 2000) throw new Error("Course preview URLs must be 2,000 characters or fewer.");
    if (previewURL) {
        let url;
        try { url = new URL(previewURL); } catch { throw new Error("Enter a valid HTTPS course preview URL."); }
        if (url.protocol !== "https:") throw new Error("Course previews must use HTTPS URLs.");
    }
    const validPath = draft ? /^tutor-(courses|drafts)\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/preview\.(png|jpe?g|webp|mp4|webm)$/i : /^tutor-courses\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/preview\.(png|jpe?g|webp|mp4|webm)$/i;
    if (previewPath.length > 500 || (previewPath && !validPath.test(previewPath))) {
        throw new Error("Choose a valid uploaded course preview.");
    }
    if (!["", "image", "video"].includes(previewType) ||
        (previewType === "" && (previewURL || previewPath)) ||
        (previewType !== "" && (!previewPath || (!previewURL && !(draft && previewPath.startsWith("tutor-drafts/")))))) throw new Error("Upload an image or video preview for this course.");
    const scheduleDays = String(input.scheduleDays || "").trim();
    const startTime = String(input.startTime || "");
    const endTime = String(input.endTime || "");
    const startDate = String(input.startDate || "");
    const mode = String(input.mode || "");
    const maxStudents = input.maxStudents === "" || input.maxStudents == null ? 0 : Number(input.maxStudents);
    if (scheduleDays.length > 100) throw new Error("Class days must be 100 characters or fewer.");
    if (![startTime, endTime].every(value => !value || /^([01]\d|2[0-3]):[0-5]\d$/.test(value)) ||
        (startTime && endTime && endTime <= startTime)) throw new Error("Enter a valid class start and end time.");
    if (startDate) {
        const parsedDate = new Date(`${startDate}T00:00:00.000Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== startDate) {
            throw new Error("Choose a valid class start date.");
        }
    }
    if (mode && !["online", "offline"].includes(mode)) throw new Error("Choose online or in-person classes.");
    if (!Number.isSafeInteger(maxStudents) || maxStudents < 0 || maxStudents > 500) throw new Error("Set course capacity from 1 to 500, or leave it blank for no limit.");
    const agreement = courseAgreement(input, { draft });
    if (input.faqCustomized != null && typeof input.faqCustomized !== "boolean") throw new Error("Choose a valid FAQ configuration.");
    if (input.faq != null && input.faqCustomized !== true) throw new Error("Enable custom FAQs before saving FAQ entries.");
    const faq = courseFaq(input, { draft });
    const keywords = courseKeywords(input);
    return {
        ...course, category: input.category, keywords: keywords.length ? keywords : null, type: input.type, price: input.price, originalPrice: input.originalPrice,
        coverURL, previewURL, previewPath, previewType, scheduleDays, startTime, endTime, startDate, mode, maxStudents,
        agreementEnabled: agreement !== null,
        sessionCount: agreement?.sessionCount || 0, sessionDurationMinutes: agreement?.sessionDurationMinutes || 0,
        completionDeadline: agreement?.completionDeadline || "", cancellationTerms: agreement?.cancellationTerms || "",
        faqCustomized: input.faqCustomized === true,
        faq: input.faqCustomized === true && faq.length ? Object.fromEntries(faq.map((item, index) => [index, item])) : null,
        published: !draft && input.published === true
    };
}
export function courseStats(reviews = {}, requests = {}) {
    const ratings = Object.values(reviews).filter(row => Number.isInteger(row.rating) && row.rating >= 1 && row.rating <= 5);
    return { count: ratings.length, rating: ratings.length ? ratings.reduce((sum, row) => sum + row.rating, 0) / ratings.length : null,
        students: Object.values(requests).filter(row => row.status === "accepted").length };
}
// Live classes capped at one learner are 1-on-1; every other live class is a group.
export const courseFormat = course => course.type !== "live" ? course.type : course.maxStudents === 1 ? "private" : "group";
export const isOnSale = course => course.originalPrice > course.price;
export function selectCourses(courses, filters = {}, stats = {}) {
    const search = String(filters.search || "").trim().toLocaleLowerCase();
    return Object.entries(courses).map(([id, course]) => ({ ...course, id })).filter(course => course.published && !course.archived &&
        (!filters.teacher || course.teacherId === filters.teacher) &&
        (!filters.category || course.category === filters.category) && (!filters.type || course.type === filters.type) &&
        (!search || `${course.title} ${course.teacherName} ${course.summary} ${Object.values(course.keywords || {}).join(" ")}`.toLocaleLowerCase().includes(search)) &&
        (filters.minPrice == null || course.price >= filters.minPrice) && (filters.maxPrice == null || course.price <= filters.maxPrice) &&
        (!filters.rating || (stats[course.id]?.rating || 0) >= Number(filters.rating)))
        .sort((a, b) => filters.sort === "price-low" ? a.price - b.price : filters.sort === "price-high" ? b.price - a.price :
            filters.sort === "rating" ? (stats[b.id]?.rating || 0) - (stats[a.id]?.rating || 0) : b.createdAt - a.createdAt);
}
export const rupiah = value => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
export const priceText = value => value === 0 ? "Free" : rupiah(value);
export function validateTeachingProfile(input) {
    const result = { experience: input.experience };
    if (!Number.isInteger(result.experience) || result.experience < 0 || result.experience > 80) throw new Error("Enter teaching experience as whole years, from 0 to 80.");
    for (const [key, max] of [["qualification", 120], ["about", 3000], ["imageURL", 2000]]) {
        result[key] = String(input[key] || "").trim();
        if (result[key].length > max) throw new Error(`${key} must be ${max} characters or fewer.`);
    }
    if (result.imageURL) {
        let url;
        try { url = new URL(result.imageURL); } catch { throw new Error("Enter a valid HTTPS image URL."); }
        if (url.protocol !== "https:") throw new Error("Images must use HTTPS.");
    }
    return result;
}
export function teachingSummary(courses, reviews, uid) {
    const owned = Object.entries(courses).filter(([, course]) => course.teacherId === uid);
    const published = owned.filter(([, course]) => course.published && !course.archived).map(([id, course]) => ({ ...course, id })).sort((a, b) => b.createdAt - a.createdAt);
    const rows = owned.flatMap(([courseId, course]) => Object.entries(reviews[courseId] || {}).filter(([, review]) => Number.isInteger(review.rating) && review.rating >= 1 && review.rating <= 5)
        .map(([studentId, review]) => ({ ...review, studentId, courseId, courseTitle: course.title }))).sort((a, b) => b.updatedAt - a.updatedAt);
    return { courses: published, reviews: rows, reviewers: new Set(rows.map(row => row.studentId)).size,
        rating: rows.length ? rows.reduce((sum, row) => sum + row.rating, 0) / rows.length : null };
}
