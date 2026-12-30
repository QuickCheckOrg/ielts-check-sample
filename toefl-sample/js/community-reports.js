import { auth, db } from "./firebase-config.js";
import { equalTo, get, onValue, orderByChild, query, ref } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js";

/* Admin only: database rules and the moderateCommunityReport function refuse every other account. */
export const watchReports = (callback, error) => onValue(ref(db, "community_reports"), snap => callback(snap.val() || {}), error);
export const watchOpenReports = (callback, error) => onValue(query(ref(db, "community_reports"), orderByChild("status"), equalTo("open")), snap => callback(snap.val() || {}), error);

/* Several people can report the same post or comment, so they are reviewed together. */
export function groupReports(reports) {
    const groups = new Map();
    for (const [id, report] of Object.entries(reports || {})) {
        if (!report) continue;
        const key = `${report.status === "open" ? "open" : report.status}|${report.postLocation}|${report.targetType}|${report.targetId}`;
        if (!groups.has(key)) groups.set(key, { ...report, key, ids: [], reporters: new Set(), reasons: {}, firstAt: report.createdAt, reviewedAt: 0 });
        const group = groups.get(key);
        group.ids.push(id);
        group.reporters.add(report.reporterId);
        group.reasons[report.reason] = (group.reasons[report.reason] || 0) + 1;
        group.firstAt = Math.min(group.firstAt, report.createdAt);
        group.reviewedAt = Math.max(group.reviewedAt, report.reviewedAt || 0);
    }
    return [...groups.values()];
}
export const isPrivate = report => String(report.postLocation).startsWith("community_private_posts/");
export const loadPost = async report => isPrivate(report) ? null : (await get(ref(db, report.postLocation))).val();
export async function loadName(uid) {
    const user = (await get(ref(db, `users/${uid}`))).val() || {};
    return `${user.first_name || ""} ${user.last_name || ""}`.trim() || "Quick Check user";
}
export async function resolveReports(ids, action) {
    const moderate = httpsCallable(getFunctions(auth.app, "asia-southeast1"), "moderateCommunityReport");
    for (const reportId of ids) await moderate({ reportId, action });
}
