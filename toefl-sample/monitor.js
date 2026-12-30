import { auth } from "./js/firebase-config.js";
import { watchDeveloperAccess } from "./js/developer-access.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-functions.js";

const load = httpsCallable(getFunctions(auth.app, "asia-southeast1"), "getMonitorStats");
const $ = id => document.getElementById(id);
const el = (tag, className = "", text = "") => { const node = document.createElement(tag); node.className = className; node.textContent = text; return node; };
const number = value => new Intl.NumberFormat("en").format(value);
const plural = (n, word) => `${number(n)} ${word}${n === 1 ? "" : "s"}`;
const title = word => word[0].toUpperCase() + word.slice(1);
const monthName = (key, year) => new Intl.DateTimeFormat("en", { month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));
const country = code => { try { return /^[A-Z]{2}$/.test(code) ? new Intl.DisplayNames("en", { type: "region" }).of(code) : code; } catch { return code; } };
const ROLES = [["students", "Students", "a"], ["teachers", "Teachers", "b"]];
let version = 0;

function card(heading, note, wide = false) {
    const node = el("section", `apply-card chart-card${wide ? " chart-card--wide" : ""}`);
    node.append(el("h3", "", heading));
    if (note) node.append(el("p", "apply-hint", note));
    return node;
}
const empty = text => el("p", "chart-empty", text);

/* Stacked columns. series: [name, values, colour]. */
function columns(heading, note, labels, series, nothing, longLabels = labels) {
    const node = card(heading, note, true), sums = labels.map((_, i) => series.reduce((sum, [, values]) => sum + values[i], 0));
    if (!sums.some(Boolean)) { node.append(empty(nothing)); return node; }
    if (series.length > 1) {
        const legend = el("div", "chart-legend");
        series.forEach(([name, , color]) => { const item = el("span", `key key-${color}`, name); legend.append(item); });
        node.append(legend);
    }
    const most = Math.max(...sums), power = 10 ** Math.floor(Math.log10(most / 2 || 1));
    const step = Math.max(1, [1, 2, 5, 10].map(n => n * power).find(n => n * 2 >= most)), roof = step * Math.ceil(most / step);
    const plot = el("div", "chart-plot"), tip = el("div", "chart-tip");
    tip.hidden = true;
    for (let n = 0; n <= roof; n += step) {
        const line = el("span", "chart-line", number(n));
        line.style.bottom = `${n / roof * 100}%`; line.setAttribute("aria-hidden", "true");
        plot.append(line);
    }
    const bars = el("div", "chart-bars");
    labels.forEach((label, i) => {
        const slot = el("div", "chart-slot"), stack = el("div", "chart-stack");
        slot.tabIndex = 0; slot.setAttribute("role", "img");
        slot.setAttribute("aria-label", `${longLabels[i]}: ${series.map(([name, values]) => `${name} ${values[i]}`).join(", ")}`);
        stack.style.height = `${sums[i] / roof * 100}%`;
        [...series].reverse().forEach(([, values, color]) => {
            if (!values[i]) return;
            const part = el("span", `fill-${color}`);
            part.style.flexGrow = values[i];
            stack.append(part);
        });
        slot.append(stack, el("span", "chart-label", label));
        const show = () => {
            tip.replaceChildren(el("span", "", longLabels[i]), ...series.map(([name, values, color]) => {
                const row = el("span", `key key-${color}`); row.append(el("strong", "", number(values[i])), ` ${name}`); return row;
            }));
            tip.hidden = false;
            const middle = slot.offsetLeft + slot.offsetWidth / 2, half = tip.offsetWidth / 2;
            tip.style.left = `${Math.max(half, Math.min(bars.clientWidth - half, middle))}px`;
        };
        const hide = () => { tip.hidden = true; };
        slot.addEventListener("pointerenter", show); slot.addEventListener("focus", show);
        slot.addEventListener("pointerleave", hide); slot.addEventListener("blur", hide);
        bars.append(slot);
    });
    bars.append(tip); plot.append(bars);
    const details = el("details", "chart-table"), table = el("table"), body = el("tbody"), head = el("tr");
    [["", ""], ...series].forEach(([name]) => head.append(el("th", "", name)));
    table.append(el("thead")); table.tHead.append(head); table.append(body);
    labels.forEach((_, i) => { const row = el("tr"); row.append(el("th", "", longLabels[i]), ...series.map(([, values]) => el("td", "", number(values[i])))); body.append(row); });
    details.append(el("summary", "", "Show as table"), table);
    node.append(plot, details);
    return node;
}
/* Horizontal bars; every value is written beside its bar. rows: [name, value, shown value, detail]. */
function rows(heading, note, list, nothing, color = "c", most = Math.max(...list.map(([, value]) => value || 0))) {
    const node = card(heading, note);
    if (!list.some(([, value]) => value)) { node.append(empty(nothing)); return node; }
    const lines = el("dl", "chart-rows");
    list.forEach(([name, value, shown = number(value || 0), detail = ""]) => {
        const row = el("div"), track = el("span", "chart-track"), bar = el("span", `fill-${color}`), figure = el("dd", "", shown);
        bar.style.width = `${(value || 0) / most * 100}%`; track.append(bar);
        track.setAttribute("aria-hidden", "true");
        const term = el("dt", "", name);
        if (detail) term.append(el("small", "", detail));
        row.append(term, track, figure); lines.append(row);
    });
    node.append(lines);
    return node;
}
function tile(label, value, note, href) {
    const node = el(href ? "a" : "div", "apply-card stat-tile");
    if (href) node.href = href;
    node.append(el("span", "stat-label", label), el("strong", "", number(value)), el("span", "apply-hint", note));
    return node;
}
function group(heading, ...cards) {
    const node = el("section", "chart-group");
    node.append(el("h2", "", heading), ...cards);
    return node;
}
function render(data) {
    const t = data.totals, short = data.months.map(key => monthName(key)), long = data.months.map(key => monthName(key, true));
    const byRole = values => ROLES.map(([key, name, color]) => [name, values[key], color]);
    const score = (list, key) => list.map(row => [title(row[key]), row.average, row.average === null ? "–" : String(row.average), plural(row.count, "result")]);
    const places = data.nationalities.listed.map(([code, n]) => [country(code), n]);
    if (data.nationalities.other) places.push(["Other countries", data.nationalities.other]);
    if (data.nationalities.unknown) places.push(["Not given", data.nationalities.unknown]);
    const tiles = el("div", "stat-tiles");
    tiles.append(
        tile("Students", t.students, `${number(t.newStudents)} new this month`), tile("Teachers", t.teachers, `${number(t.newTeachers)} new this month`),
        tile("Active in the last 30 days", t.active, `of ${plural(t.students + t.teachers, "account")}`), tile("Tests taken", t.tests, "TOEFL and IELTS, all time"),
        tile("Class places accepted", t.enrolled, `for ${plural(t.learners, "student")}`), tile("Applications waiting", data.applications.pending, "Review applications", "teacher-applications.html"));
    $("monitorBody").replaceChildren(tiles,
        group("Accounts",
            columns("New accounts each month", "By the role each account has today.", short, byRole(data.signups), "No accounts in the last 12 months.", long),
            columns("When people last used Quick Check", "", ["7 days", "8–30 days", "31–90 days", "Longer"], byRole(data.lastSeen), "No accounts yet.", ["In the last 7 days", "8–30 days ago", "31–90 days ago", "More than 90 days ago"])),
        group("Students",
            columns("Tests taken each month", "A full mock test counts once.", short, [["TOEFL", data.tests.toefl, "c"], ["IELTS", data.tests.ielts, "d"]], "No tests in the last 12 months.", long),
            rows("Average TOEFL mock score", "Scaled score for each section, up to 68.", score(data.toeflScores, "section"), "No TOEFL mock scores yet.", "a", 68),
            rows("Average IELTS band", "Scored results only, up to band 9.", score(data.ieltsBands, "skill"), "No IELTS bands yet.", "a", 9),
            rows("Where students are from", "", places, "No students yet.", "a"),
            rows("Class requests", "Every request students have sent.", Object.entries(data.requests).map(([key, n]) => [{ accepted: "Accepted", pending: "Waiting for the teacher", declined: "Declined", cancelled: "Cancelled" }[key], n]), "No class requests yet.", "a")),
        group("Teachers",
            columns("Class requests each month", "", short, [["Requests", data.requestsByMonth, "b"]], "No class requests in the last 12 months.", long),
            rows("Teachers with the most students", "Accepted students, counted once per teacher.", data.topTeachers.map(row => [row.name, row.learners]), "No teacher has an accepted student yet.", "b"),
            rows("Teacher applications", "", [["Waiting", data.applications.pending], ["Approved", data.applications.approved], ["Not approved", data.applications.rejected]], "No one has applied yet.", "b"),
            rows("Classes", "", [["Published", data.classes.published], ["Not published", data.classes.unpublished], ["Archived", data.classes.archived]], "No classes yet.", "b"),
            rows("Class reviews", data.ratings.count ? `Average ${data.ratings.average} from ${plural(data.ratings.count, "review")}.` : "", data.ratings.stars.map((n, i) => [plural(5 - i, "star"), n]), "No reviews yet.", "b")));
    $("monitorUpdated").textContent = `Updated ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(data.generatedAt)}`;
}
async function show(refresh = false) {
    const current = ++version;
    $("monitorRefresh").disabled = true; $("monitorError").hidden = true;
    $("monitorBody").classList.toggle("is-loading", refresh);
    if (!refresh) $("monitorBody").replaceChildren(el("p", "apply-card apply-empty", "Loading statistics…"));
    try {
        const { data } = await load({ refresh });
        if (current === version) render(data);
    } catch (problem) {
        if (current !== version) return;
        console.error("[Monitor]", problem);
        if (!refresh) $("monitorBody").replaceChildren();
        $("monitorError").textContent = "The statistics could not load. Try Refresh, or sign out and sign in again with the Quick Check account.";
        $("monitorError").hidden = false;
    } finally {
        if (current === version) { $("monitorRefresh").disabled = false; $("monitorBody").classList.remove("is-loading"); }
    }
}
$("monitorRefresh").addEventListener("click", () => show(true));
watchDeveloperAccess(allowed => {
    version += 1;
    $("monitorTools").hidden = !allowed; $("monitorError").hidden = true;
    if (allowed) return show();
    const node = el("section", "apply-card apply-notice");
    node.append(el("h2", "", "Only the Quick Check account can open this page"), el("p", "", "Sign in with the Quick Check account to see the statistics."));
    $("monitorBody").replaceChildren(node);
});
