const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { pathToFileURL } = require("node:url");

const { rules } = JSON.parse(fs.readFileSync(path.join(__dirname, "../database.rules.json"), "utf8"));

/* A small evaluator for the rule features used by class pages; the Firebase emulator remains the full check. */
const at = (value, keys) => keys.reduce((node, key) => node?.[key], value);
const snap = (root, keys) => {
    const value = at(root, keys) ?? null;
    return {
        val: () => value, exists: () => value !== null, isString: () => typeof value === "string", isNumber: () => typeof value === "number",
        isBoolean: () => typeof value === "boolean", hasChildren: names => value !== null && typeof value === "object" && (names || Object.keys(value)).every(name => value[name] !== undefined),
        child: name => snap(root, [...keys, ...String(name).split("/")]), parent: () => snap(root, keys.slice(0, -1))
    };
};
function evaluate(rule, vars, before, after, keys, auth, now) {
    const source = rule.replace(/\.val\(\)\.length/g, ".val().length").replace(/\.matches\((\/.*?\/)\)/g, ".match($1) !== null").replace(/beginsWith/g, "startsWith");
    const scope = { ...vars, auth, now, root: snap(before, []), data: snap(before, keys), newData: snap(after, keys) };
    try { return Boolean(new Function(...Object.keys(scope), `return (${source});`)(...Object.values(scope))); } catch { return false; }
}
function walk(keys) {
    const steps = [{ node: rules, vars: {}, keys: [] }];
    for (const key of keys) {
        const { node, vars, keys: done } = steps.at(-1);
        const wild = Object.keys(node).find(name => name.startsWith("$"));
        const next = node[key] ?? (wild && node[wild]);
        if (!next) break;
        steps.push({ node: next, vars: node[key] ? vars : { ...vars, [wild]: key }, keys: [...done, key] });
    }
    return steps;
}
const can = (kind, uid, before, after, target) => walk(target).some(step => step.node[kind] &&
    evaluate(step.node[kind], step.vars, before, after, step.keys, uid ? { uid } : null, NOW));
function valid(before, after, keys) {
    for (const step of walk(keys)) if (step.keys.length < keys.length && step.node[".validate"] && at(after, step.keys) !== undefined
        && !evaluate(step.node[".validate"], step.vars, before, after, step.keys, {}, NOW)) return false;
    const check = path => {
        const step = walk(path).at(-1), value = at(after, path);
        if (value === undefined || value === null) return true;
        if (step.keys.length !== path.length) return true;
        const rule = step.node[".validate"];
        if (rule === false || rule && !evaluate(rule, step.vars, before, after, path, {}, NOW)) return false;
        return typeof value !== "object" || Object.keys(value).every(key => check([...path, key]));
    };
    return check(keys);
}
const NOW = 1000;
const database = () => ({
    tutor_courses: { c1: { teacherId: "teacher" }, c2: { teacherId: "other" } },
    tutor_requests: { c1_ana: { status: "accepted" }, c1_ben: { status: "accepted" }, c1_pat: { status: "pending" } },
    tutor_classrooms: { c1: { link: "https://meet.example/x", discussion: { p1: { uid: "ana", name: "Ana", text: "Hi", createdAt: 1 } }, attendance: { ana: { "2027-01-05": { student: 5 } } } } }
});
const reads = (uid, where) => can(".read", uid, database(), database(), ["tutor_classrooms", ...where.split("/")]);
function writes(uid, where, value) {
    const before = database(), after = database(), keys = ["tutor_classrooms", ...where.split("/")];
    let node = after;
    for (const key of keys.slice(0, -1)) node = node[key] ??= {};
    if (value === null) delete node[keys.at(-1)]; else node[keys.at(-1)] = value;
    return can(".write", uid, before, after, keys) && (value === null || valid(before, after, keys));
}

test("only the teacher and accepted learners can read a class", () => {
    for (const part of ["link", "materials", "discussion"]) {
        for (const uid of ["teacher", "ana"]) assert.equal(reads(uid, `c1/${part}`), true, `${uid} ${part}`);
        for (const uid of ["pat", "other", "stranger", ""]) assert.equal(reads(uid, `c1/${part}`), false, `${uid} ${part}`);
    }
    assert.equal(reads("teacher", "c1/attendance"), true);
    assert.equal(reads("ana", "c1/attendance"), false);
    assert.equal(reads("ana", "c1/attendance/ana"), true);
    assert.equal(reads("ben", "c1/attendance/ana"), false);
});
test("learners check themselves in once and cannot confirm their own attendance", () => {
    assert.equal(writes("ben", "c1/attendance/ben/2027-01-05/student", NOW), true);
    assert.equal(writes("ben", "c1/attendance/ben/2027-01-05/student", 5), false, "only the server time");
    assert.equal(writes("ana", "c1/attendance/ana/2027-01-05/student", NOW), false, "a check-in cannot be changed");
    assert.equal(writes("ana", "c1/attendance/ana/2027-01-05/student", null), false);
    assert.equal(writes("ben", "c1/attendance/ana/2027-01-06/student", NOW), false);
    assert.equal(writes("ben", "c1/attendance/ben/2027-01-05/teacher", "present"), false);
    assert.equal(writes("ben", "c1/attendance/ben/tomorrow/student", NOW), false);
    assert.equal(writes("pat", "c1/attendance/pat/2027-01-05/student", NOW), false);
});
test("only the class teacher marks attendance, for accepted learners", () => {
    assert.equal(writes("teacher", "c1/attendance/ana/2027-01-05/teacher", "present"), true);
    assert.equal(writes("teacher", "c1/attendance/ana/2027-01-05/teacher", null), true);
    assert.equal(writes("teacher", "c1/attendance/ana/2027-01-05/teacher", "late"), false);
    assert.equal(writes("teacher", "c1/attendance/ana/2027-01-05/student", NOW), false);
    assert.equal(writes("teacher", "c1/attendance/pat/2027-01-05/teacher", "present"), false);
    assert.equal(writes("other", "c1/attendance/ana/2027-01-05/teacher", "present"), false);
});
test("the teacher controls the link and materials, and members own their posts", () => {
    const material = { title: "Slides", url: "https://example.com/a", createdAt: NOW };
    const post = uid => ({ uid, name: "Name", text: "Hello", createdAt: NOW });
    assert.equal(writes("teacher", "c1/link", "https://meet.example/y"), true);
    assert.equal(writes("teacher", "c1/link", "javascript:alert(1)"), false);
    assert.equal(writes("ana", "c1/link", "https://evil.example"), false);
    assert.equal(writes("teacher", "c1/materials/m1", material), true);
    assert.equal(writes("teacher", "c1/materials/m1", { ...material, url: "http://example.com" }), false);
    assert.equal(writes("teacher", "c1/materials/m1", { ...material, extra: 1 }), false);
    assert.equal(writes("ana", "c1/materials/m1", material), false);
    assert.equal(writes("ben", "c1/discussion/p2", post("ben")), true);
    assert.equal(writes("ben", "c1/discussion/p2", post("ana")), false, "no posting as someone else");
    assert.equal(writes("pat", "c1/discussion/p2", post("pat")), false);
    assert.equal(writes("ana", "c1/discussion/p1", post("ana")), false, "posts cannot be edited");
    assert.equal(writes("ana", "c1/discussion/p1", null), true);
    assert.equal(writes("ben", "c1/discussion/p1", null), false);
    assert.equal(writes("teacher", "c1/discussion/p1", null), true);
});
test("class sessions list past and future dates from the course", async () => {
    const { classSessions } = await import(pathToFileURL(path.join(__dirname, "js/tutor-model.js")));
    const course = { startDate: "2026-12-28", scheduleDays: "Mon, Wed", curriculum: "One\nTwo\nThree" };
    assert.deepEqual(classSessions(course), ["2026-12-28", "2026-12-30", "2027-01-04"]);
    assert.deepEqual(classSessions(course, { count: 2 }), ["2026-12-28", "2026-12-30"]);
    assert.deepEqual(classSessions(course, { until: "2026-12-29" }), ["2026-12-28"]);
    assert.deepEqual(classSessions({ ...course, scheduleDays: "" }), ["2026-12-28"]);
    assert.deepEqual(classSessions({ ...course, startDate: "" }, { joined: +new Date(2026, 11, 29, 9), count: 1 }), ["2026-12-30"]);
    assert.deepEqual(classSessions({ curriculum: "One", scheduleDays: "Flexible" }, { joined: 1 }), []);
});
