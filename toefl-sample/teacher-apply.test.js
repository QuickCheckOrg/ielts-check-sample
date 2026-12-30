const assert = require("node:assert/strict");
const { test } = require("node:test");
const { can, valid, NOW } = require("./test-rules.js");

const person = (uid, email_verified = true) => ({ uid, token: { email: `${uid}@example.test`, email_verified } });
const admin = { uid: "admin", token: { email: "quickcheck.edu@gmail.com", email_verified: true, role: "developer" } };
const form = (uid, extra = {}) => ({ status: "pending", name: "Ana", email: `${uid}@example.test`, qualification: "TESOL", experience: 2, subjects: "Speaking", about: "I have taught small speaking groups.", appliedAt: NOW, ...extra });
const database = () => ({
    tutor_roles: { ana: "student", tess: "teacher" },
    teacher_applications: { wes: form("wes", { appliedAt: 5 }), ray: form("ray", { status: "rejected", reviewedAt: 6, appliedAt: 5 }), amy: form("amy", { status: "approved", reviewedAt: 6, appliedAt: 5 }) }
});
/* A multi-path update succeeds only when every path is allowed. */
function writes(who, changes) {
    const before = database(), after = database(), paths = Object.keys(changes).map(path => path.split("/"));
    paths.forEach(keys => {
        let node = after;
        for (const key of keys.slice(0, -1)) node = node[key] ??= {};
        const value = changes[keys.join("/")];
        if (value === null) delete node[keys.at(-1)]; else node[keys.at(-1)] = value;
    });
    return paths.every(keys => can(".write", who, before, after, keys) && (changes[keys.join("/")] === null || valid(before, after, keys, who)));
}
const reads = (who, ...path) => can(".read", who, database(), database(), ["teacher_applications", ...path]);
const decision = (uid, status) => ({ [`teacher_applications/${uid}/status`]: status, [`teacher_applications/${uid}/reviewedAt`]: NOW, ...(status === "approved" ? { [`tutor_roles/${uid}`]: "teacher" } : {}) });

test("nobody can make themselves a teacher", () => {
    assert.equal(writes(person("new"), { "tutor_roles/new": "student" }), true);
    for (const uid of ["new", "ana", "wes", "amy"]) assert.equal(writes(person(uid), { [`tutor_roles/${uid}`]: "teacher" }), false, uid);
    assert.equal(writes(person("tess"), { "tutor_roles/ana": "teacher" }), false);
    assert.equal(writes(admin, { "tutor_roles/ana": "teacher" }), true);
    assert.equal(writes({ ...admin, token: { ...admin.token, role: undefined } }, { "tutor_roles/ana": "teacher" }), false, "the admin email alone is not enough");
    assert.equal(writes({ ...admin, token: { ...admin.token, email: "someone@example.test" } }, { "tutor_roles/ana": "teacher" }), false);
});
test("the admin account cannot become a teacher or apply", () => {
    assert.equal(writes(admin, { "tutor_roles/admin": "teacher" }), false);
    assert.equal(writes(admin, { "tutor_roles/admin": "student" }), true);
    assert.equal(writes(admin, { "teacher_applications/admin": form("admin", { email: "quickcheck.edu@gmail.com" }) }), false);
});
test("a verified student applies once at a time, with their own email", () => {
    const apply = (who, uid, extra) => writes(who, { [`teacher_applications/${uid}`]: form(uid, extra) });
    assert.equal(apply(person("ana"), "ana"), true);
    assert.equal(apply(person("ray"), "ray"), true, "may apply again after a rejection");
    assert.equal(apply(person("ana", false), "ana"), false, "unverified email");
    assert.equal(apply(person("ana"), "bob"), false);
    assert.equal(apply(person("wes"), "wes"), false, "already waiting");
    assert.equal(apply(person("amy"), "amy"), false, "already approved");
    assert.equal(apply(person("tess"), "tess"), false, "already a teacher");
    for (const extra of [{ status: "approved" }, { email: "other@example.test" }, { about: "short" }, { experience: -1 }, { link: "javascript:alert(1)" }, { reviewedAt: NOW }, { reviewerNote: "ok" }, { extra: 1 }, { appliedAt: 5 }]) {
        assert.equal(apply(person("ana"), "ana", extra), false, JSON.stringify(extra));
    }
});
test("only the admin decides, and only on waiting applications", () => {
    assert.equal(writes(admin, decision("wes", "approved")), true);
    assert.equal(writes(admin, { ...decision("wes", "rejected"), "teacher_applications/wes/reviewerNote": "Add a certificate" }), true);
    assert.equal(writes(admin, decision("ray", "approved")), false);
    assert.equal(writes(person("wes"), decision("wes", "approved")), false);
    assert.equal(writes(person("tess"), decision("wes", "approved")), false);
});
test("applications are private to the applicant and the admin", () => {
    assert.equal(reads(admin), true);
    assert.equal(reads(person("tess")), false);
    assert.equal(reads(person("wes"), "wes"), true);
    assert.equal(reads(person("ana"), "wes"), false);
    assert.equal(reads(null, "wes"), false);
});
