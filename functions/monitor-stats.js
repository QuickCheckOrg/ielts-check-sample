/* Totals for the admin Monitor page. Takes raw records, returns counts only: no emails, no student names. */
const DAY = 86400000;
const WIB = 7 * 3600000;
const SECTIONS = ["listening", "structure", "reading"];
const SKILLS = ["listening", "reading", "writing", "speaking"];
const values = object => Object.values(object || {}).filter(Boolean);
const time = value => typeof value === "number" ? value : Date.parse(value);
const month = value => Number.isFinite(time(value)) ? new Date(time(value) + WIB).toISOString().slice(0, 7) : "";
const count = (rows, key) => rows.reduce((totals, row) => { const name = key(row); if (name) totals[name] = (totals[name] || 0) + 1; return totals; }, {});
const average = numbers => numbers.length ? { average: Math.round(numbers.reduce((sum, n) => sum + n, 0) / numbers.length * 10) / 10, count: numbers.length } : { average: null, count: 0 };
const top = (totals, limit) => Object.entries(totals).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);

function lastMonths(now, size = 12) {
    const [year, current] = month(now).split("-").map(Number);
    return Array.from({ length: size }, (_, i) => new Date(Date.UTC(year, current - size + i, 1)).toISOString().slice(0, 7));
}

/* One attempt with only the fields the totals need, so full answers are never kept. */
const toeflAttempt = row => ({ test: row.mockSessionId || row.id, section: row.sectionKey, mock: row.testType === "mocktest", at: row.recordedAt || row.submittedAt, score: Number(row.scaledScore) || 0 });

function summarize({ accounts = [], roles, nationalities = {}, toefl = [], ielts = [], requests, courses, reviews, applications, teacherNames = {} }, now = Date.now()) {
    const role = uid => roles?.[uid] === "teacher" ? "teachers" : "students";
    const split = (rows, keys, bucket) => {
        const made = { students: keys.map(() => 0), teachers: keys.map(() => 0) };
        rows.forEach(row => { const at = keys.indexOf(bucket(row)); if (at >= 0) made[role(row.uid)][at] += 1; });
        return made;
    };
    const months = lastMonths(now), thisMonth = months.at(-1);
    const seen = row => {
        const days = (now - time(row.lastSeen)) / DAY;
        return !Number.isFinite(days) ? "older" : days <= 7 ? "week" : days <= 30 ? "month" : days <= 90 ? "quarter" : "older";
    };
    // The three sections of one full mock test count as one test.
    const toeflTests = [...new Map(toefl.map(row => [`${row.uid}/${row.test}`, row])).values()];
    const perMonth = (rows, at) => { const totals = count(rows, row => month(at(row))); return months.map(key => totals[key] || 0); };
    const classes = values(courses), asked = values(requests), accepted = asked.filter(row => row.status === "accepted");
    const learners = {};
    accepted.forEach(row => (learners[row.teacherId] ||= new Set()).add(row.studentId));
    const roleTotals = count(accounts, row => role(row.uid)), newTotals = count(accounts.filter(row => month(row.createdAt) === thisMonth), row => role(row.uid));
    const applied = count(values(applications), row => row.status), requested = count(asked, row => row.status);
    const ratings = values(reviews).flatMap(values).map(row => Number(row.rating)).filter(n => n >= 1 && n <= 5);
    const people = accounts.filter(row => role(row.uid) === "students");
    const countries = count(people, row => String(nationalities[row.uid] || "").trim());
    const listed = top(countries, 7), known = Object.values(countries).reduce((sum, n) => sum + n, 0);
    return {
        generatedAt: now, months,
        totals: {
            students: roleTotals.students || 0, teachers: roleTotals.teachers || 0,
            newStudents: newTotals.students || 0, newTeachers: newTotals.teachers || 0,
            active: accounts.filter(row => ["week", "month"].includes(seen(row))).length,
            tests: toeflTests.length + ielts.length, enrolled: accepted.length, learners: new Set(accepted.map(row => row.studentId)).size
        },
        signups: split(accounts, months, row => month(row.createdAt)),
        lastSeen: split(accounts, ["week", "month", "quarter", "older"], seen),
        tests: { toefl: perMonth(toeflTests, row => row.at), ielts: perMonth(ielts, row => row.date) },
        toeflScores: SECTIONS.map(section => ({ section, ...average(toefl.filter(row => row.mock && row.section === section && row.score > 0).map(row => row.score)) })),
        ieltsBands: SKILLS.map(skill => ({ skill, ...average(ielts.filter(row => row.skill === skill && row.band > 0).map(row => Number(row.band))) })),
        nationalities: { listed, other: known - listed.reduce((sum, [, n]) => sum + n, 0), unknown: people.length - known },
        requestsByMonth: perMonth(asked, row => row.createdAt),
        requests: Object.fromEntries(["accepted", "pending", "declined", "cancelled"].map(key => [key, requested[key] || 0])),
        classes: { published: classes.filter(row => row.published && !row.archived).length, unpublished: classes.filter(row => !row.published && !row.archived).length, archived: classes.filter(row => row.archived).length },
        applications: Object.fromEntries(["pending", "approved", "rejected"].map(key => [key, applied[key] || 0])),
        topTeachers: top(Object.fromEntries(Object.entries(learners).map(([uid, set]) => [uid, set.size])), 5).map(([uid, n]) => ({ name: String(teacherNames[uid] || "Teacher").slice(0, 100), learners: n })),
        ratings: { ...average(ratings), stars: [5, 4, 3, 2, 1].map(star => ratings.filter(n => Math.round(n) === star).length) }
    };
}
module.exports = { summarize, toeflAttempt, lastMonths };
