const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { summarize, toeflAttempt } = require("./monitor-stats");

const DEVELOPER_EMAIL = "quickcheck.edu@gmail.com";
const KEEP_FOR = 10 * 60000;
let kept = null;

async function eachUser(accounts, size, read) {
    for (let i = 0; i < accounts.length; i += size) await Promise.all(accounts.slice(i, i + size).map(read));
}
async function collect() {
    const db = getDatabase(), value = async path => (await db.ref(path).get()).val();
    const accounts = [];
    let page;
    do {
        const list = await getAuth().listUsers(1000, page);
        // Anonymous visitors have no sign-in method, and the admin is neither student nor teacher.
        list.users.filter(user => user.providerData.length && user.email !== DEVELOPER_EMAIL).forEach(user => accounts.push({
            uid: user.uid, createdAt: user.metadata.creationTime, lastSeen: user.metadata.lastRefreshTime || user.metadata.lastSignInTime
        }));
        page = list.pageToken;
    } while (page);
    const [roles, requests, courses, reviews, applications] = await Promise.all(
        ["tutor_roles", "tutor_requests", "tutor_courses", "tutor_reviews", "teacher_applications"].map(value));
    const nationalities = {}, toefl = [], ielts = [], teacherNames = {};
    await eachUser(accounts, 100, async ({ uid }) => { nationalities[uid] = await value(`users/${uid}/nationality`); });
    // Test records hold full answers, so read a few people at a time and keep only the scores.
    await eachUser(accounts, 10, async ({ uid }) => {
        const [history, results] = await Promise.all([value(`user_test_history/${uid}`), value(`ielts/results/${uid}`)]);
        Object.values(history || {}).forEach(row => toefl.push({ uid, ...toeflAttempt(row) }));
        Object.values(results || {}).forEach(row => ielts.push({ uid, skill: row.skill, date: row.date, band: row.band }));
    });
    await eachUser([...new Set(Object.values(requests || {}).map(row => row.teacherId))], 50, async uid => {
        teacherNames[uid] = await value(`tutor_public_teachers/${uid}/displayName`);
    });
    return { accounts, roles, nationalities, toefl, ielts, requests, courses, reviews, applications, teacherNames };
}

exports.getMonitorStats = onCall({ region: "asia-southeast1", maxInstances: 1, memory: "512MiB", timeoutSeconds: 120 }, async request => {
    const token = request.auth?.token;
    if (!token) throw new HttpsError("unauthenticated", "Sign in with the Quick Check account.");
    if (token.role !== "developer" || token.email !== DEVELOPER_EMAIL || token.email_verified !== true) {
        throw new HttpsError("permission-denied", "Only the Quick Check account can see these statistics.");
    }
    if (!kept || request.data?.refresh === true || Date.now() - kept.generatedAt > KEEP_FOR) kept = summarize(await collect());
    return kept;
});
