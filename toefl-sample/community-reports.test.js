const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function load(calls = [], fail = "") {
    const source = fs.readFileSync(path.join(__dirname, "js", "community-reports.js"), "utf8").replace(/^import .*;\r?\n/gm, "").replace(/^export (const|async|function)/gm, "$1")
        + "\nthis.groupReports = groupReports; this.resolveReports = resolveReports; this.isPrivate = isPrivate; this.loadPost = loadPost;";
    const context = vm.createContext({ auth: { app: {} }, db: {}, getFunctions: () => ({}), ref: (_, at) => at, get: async at => { calls.push(at); return { val: () => ({ title: "T" }) }; },
        httpsCallable: (_, name) => async input => { if (input.reportId === fail) throw new Error("no"); calls.push([name, input.reportId, input.action]); } });
    vm.runInContext(source, context);
    return context;
}
const row = extra => ({ status: "open", postLocation: "community_posts/p1", postId: "p1", targetType: "post", targetId: "p1", reason: "spam", reporterId: "a", createdAt: 10, ...extra });
test("reports of the same content are reviewed together, by separate people and status", () => {
    const groups = load().groupReports({ r1: row(), r2: row({ reporterId: "b", reason: "scam", createdAt: 5 }), r3: row({ reporterId: "a", createdAt: 20 }),
        r4: row({ targetType: "comment", targetId: "c1" }), r5: row({ status: "dismissed", reviewedAt: 30 }) });
    assert.equal(groups.length, 3);
    assert.deepEqual([...groups[0].ids], ["r1", "r2", "r3"]);
    assert.equal(groups[0].reporters.size, 2);
    assert.deepEqual({ ...groups[0].reasons }, { spam: 2, scam: 1 });
    assert.equal(groups[0].firstAt, 5);
});
test("one decision closes every report, and friends-only posts are never opened", async () => {
    const calls = [], context = load(calls);
    await context.resolveReports(["r1", "r2"], "remove");
    assert.deepEqual(calls, [["moderateCommunityReport", "r1", "remove"], ["moderateCommunityReport", "r2", "remove"]]);
    assert.equal(await context.loadPost({ postLocation: "community_private_posts/a/p" }), null);
    assert.equal(calls.length, 2);
    await assert.rejects(load([], "r2").resolveReports(["r1", "r2"], "dismiss"));
});
