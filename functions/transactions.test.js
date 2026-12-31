const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

/* A new function instance starts with an empty cache: the first transaction call always sees null,
   an undefined answer stops there, and any other answer is retried with the server's record. */
function load(file, data) {
    const parts = location => location.split("/").filter(Boolean);
    const read = location => parts(location).reduce((value, key) => value?.[key], data) ?? null;
    const write = (location, value) => {
        const keys = parts(location), last = keys.pop(), parent = keys.reduce((node, key) => node[key] ||= {}, data);
        if (value === null) delete parent[last]; else parent[last] = value;
    };
    const snap = value => ({ val: () => structuredClone(value), exists: () => value !== null });
    const database = { ref: location => ({
        get: async () => snap(read(location)),
        remove: async () => write(location, null),
        update: async values => Object.entries(values).forEach(([key, value]) => write(`${location}/${key}`, value)),
        async transaction(change) {
            if (change(null) === undefined) return { committed: false, snapshot: snap(null) };
            const next = change(structuredClone(read(location)));
            if (next !== undefined) write(location, next);
            return { committed: next !== undefined, snapshot: snap(read(location)) };
        }
    }) };
    class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
    const context = vm.createContext({ exports: {}, console, structuredClone, require(name) {
        if (name === "firebase-admin/database") return { getDatabase: () => database, ServerValue: { TIMESTAMP: 1 } };
        if (name === "firebase-functions/v2/https") return { onCall: (_, callback) => callback, HttpsError };
        return require(name);
    } });
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), "utf8"), context);
    return context.exports;
}
const caller = (uid, token = {}) => ({ uid, token: { email_verified: true, firebase: { sign_in_provider: "password" }, ...token } });

for (const [action, status] of [["remove", "removed"], ["dismiss", "dismissed"]]) {
    test(`a new instance closes a report with ${action}`, async () => {
        const data = { community_posts: { post1: { authorId: "a" } }, community_reports: { r1: {
            status: "open", targetType: "post", targetId: "post1", postId: "post1", postLocation: "community_posts/post1" } } };
        const result = await load("community-moderation.js", data).moderateCommunityReport({
            auth: caller("admin", { role: "developer", email: "quickcheck.edu@gmail.com" }), data: { reportId: "r1", action } });
        assert.equal(result.status, status);
        assert.equal(data.community_reports.r1.status, status);
        assert.equal(Boolean(data.community_posts.post1.deletedAt), action === "remove");
    });
}
for (const [uid, status] of [["teacher", "accepted"], ["teacher", "declined"], ["student", "cancelled"]]) {
    test(`a new instance saves an enrollment request as ${status}`, async () => {
        const data = { tutor_courses: { c1: { maxStudents: 0 } }, tutor_course_stats: {}, tutor_requests: { c1_student: {
            courseId: "c1", studentId: "student", teacherId: "teacher", status: "pending" } } };
        await load("marketplace-enrollment.js", data).changeEnrollmentRequest({ auth: caller(uid), data: { requestId: "c1_student", status } });
        assert.equal(data.tutor_requests.c1_student.status, status);
    });
}
