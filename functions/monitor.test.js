const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { summarize, toeflAttempt, lastMonths } = require("./monitor-stats");

const NOW = Date.parse("2026-12-30T12:00:00Z"), ago = days => NOW - days * 86400000;
const input = {
    accounts: [
        { uid: "s1", createdAt: "Tue, 01 Dec 2026 03:00:00 GMT", lastSeen: ago(1) }, { uid: "s2", createdAt: ago(60), lastSeen: ago(20) },
        { uid: "s3", createdAt: ago(800), lastSeen: null }, { uid: "t1", createdAt: ago(2), lastSeen: ago(50) }
    ],
    roles: { t1: "teacher", s1: "student" }, nationalities: { s1: "ID", s2: "ID", t1: "AU" },
    toefl: ["listening", "structure", "reading"].map((sectionKey, i) => ({ uid: "s1", ...toeflAttempt({ id: `m-${sectionKey}`, mockSessionId: "m", sectionKey, testType: "mocktest", recordedAt: "2026-12-05T00:00:00Z", scaledScore: 50 + i, result: { secret: 1 } }) }))
        .concat({ uid: "s2", ...toeflAttempt({ id: "p", mockSessionId: "", sectionKey: "listening", testType: "practicetest", recordedAt: "2026-11-05T00:00:00Z", scaledScore: 0 }) }),
    ielts: [{ uid: "s1", skill: "reading", date: "2026-12-06T00:00:00Z", band: 6.5 }, { uid: "s1", skill: "writing", date: "2026-12-06T00:00:00Z", band: null }],
    requests: { a: { studentId: "s1", teacherId: "t1", status: "accepted", createdAt: ago(3) }, b: { studentId: "s1", teacherId: "t1", status: "accepted", createdAt: ago(3) }, c: { studentId: "s2", teacherId: "t1", status: "pending", createdAt: ago(3) } },
    courses: { x: { published: true }, y: { published: false }, z: { published: false, archived: true } },
    reviews: { x: { s1: { rating: 5 }, s2: { rating: 4 } } }, applications: { s2: { status: "pending", email: "private@example.test" } }, teacherNames: { t1: "Tess" }
};
test("totals split students from teachers and count a full mock test once", () => {
    const stats = summarize(input, NOW);
    assert.deepEqual(stats.totals, { students: 3, teachers: 1, newStudents: 1, newTeachers: 1, active: 2, tests: 4, enrolled: 2, learners: 1 });
    assert.deepEqual([stats.signups.students.at(-1), stats.signups.teachers.at(-1)], [1, 1]);
    assert.deepEqual(stats.lastSeen, { students: [1, 1, 0, 1], teachers: [0, 0, 1, 0] });
    assert.deepEqual([stats.tests.toefl.slice(-2), stats.tests.ielts.at(-1)], [[1, 1], 2]);
    assert.deepEqual(stats.toeflScores[1], { section: "structure", average: 51, count: 1 });
    assert.deepEqual(stats.ieltsBands[2], { skill: "writing", average: null, count: 0 });
    assert.deepEqual(stats.nationalities, { listed: [["ID", 2]], other: 0, unknown: 1 });
    assert.deepEqual(stats.requests, { accepted: 2, pending: 1, declined: 0, cancelled: 0 });
    assert.deepEqual(stats.classes, { published: 1, unpublished: 1, archived: 1 });
    assert.deepEqual(stats.topTeachers, [{ name: "Tess", learners: 1 }]);
    assert.deepEqual(stats.ratings, { average: 4.5, count: 2, stars: [1, 1, 0, 0, 0] });
    assert.doesNotMatch(JSON.stringify(stats), /private@|secret|s1|s2/);
});
test("an empty site gives zeros, and months follow Jakarta time", () => {
    assert.equal(summarize({}, NOW).totals.students, 0);
    assert.equal(lastMonths(Date.parse("2026-12-31T18:00:00Z")).at(-1), "2027-01");
    assert.deepEqual(lastMonths(NOW).slice(0, 2), ["2026-01", "2026-02"]);
});
test("only the verified Quick Check account gets statistics", async () => {
    let reads = 0;
    const exports = {};
    class HttpsError extends Error { constructor(code) { super(code); this.code = code; } }
    const modules = {
        "firebase-admin/auth": { getAuth: () => ({ listUsers: async () => { reads += 1; return { users: [{ uid: "s1", providerData: [{}], metadata: {} }, { uid: "anon", providerData: [], metadata: {} }, { uid: "admin", email: "quickcheck.edu@gmail.com", providerData: [{}], metadata: {} }] }; } }) },
        "firebase-admin/database": { getDatabase: () => ({ ref: () => ({ get: async () => ({ val: () => null }) }) }) },
        "firebase-functions/v2/https": { HttpsError, onCall: (_, handler) => handler }, "./monitor-stats": { summarize, toeflAttempt }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "monitor.js"), "utf8"), { exports, require: name => modules[name], Date, Promise });
    const admin = { role: "developer", email: "quickcheck.edu@gmail.com", email_verified: true };
    for (const token of [null, {}, { ...admin, role: undefined }, { ...admin, email: "a@example.test" }, { ...admin, email_verified: false }]) {
        await assert.rejects(exports.getMonitorStats({ auth: token && { token } }), error => ["unauthenticated", "permission-denied"].includes(error.code));
    }
    assert.equal(reads, 0);
    assert.equal((await exports.getMonitorStats({ auth: { token: admin } })).totals.students, 1);
    await exports.getMonitorStats({ auth: { token: admin } });
    assert.equal(reads, 1, "kept for a few minutes");
    await exports.getMonitorStats({ auth: { token: admin }, data: { refresh: true } });
    assert.equal(reads, 2);
});
