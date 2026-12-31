import { watchDeveloperAccess } from "./js/developer-access.js";
import { groupReports, isPrivate, loadName, loadPost, resolveReports, watchReports } from "./js/community-reports.js?v=20261230-admin";

const $ = id => document.getElementById(id);
const TABS = [["open", "Waiting"], ["removed", "Taken down"], ["dismissed", "Kept"]];
const EMPTY = { open: "No reports are waiting for review.", removed: "Nothing has been taken down.", dismissed: "No reported posts have been kept." };
const REASONS = { spam: "Spam", harassment: "Harassment or bullying", inappropriate: "Inappropriate content", scam: "Scam or misleading content", other: "Other" };
let tab = "open", groups = null, stop = () => {}, busy = "", confirming = "", posts = new Map(), names = new Map();
const el = (tag, className = "", text = "") => { const node = document.createElement(tag); node.className = className; node.textContent = text; return node; };
const when = value => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(value);
const kind = group => group.targetType === "comment" ? "comment" : "post";

function notice(title, text) {
    $("reviewTabs").hidden = true;
    const node = el("section", "apply-card apply-notice");
    node.append(el("h2", "", title), el("p", "", text));
    $("reviewList").replaceChildren(node);
}
/* Each post and name is read once, then the list is drawn again. */
function cached(map, key, load) {
    if (!map.has(key)) {
        map.set(key, undefined);
        load().then(value => map.set(key, value), problem => { console.error("[ReportedPosts]", problem); map.set(key, null); }).then(() => { if (groups) render(); });
    }
    return map.get(key);
}
function media(post) {
    if (!/^https:\/\//.test(post.mediaURL || "")) return null;
    const type = post.mediaType;
    if (!["image", "video", "audio"].includes(type)) {
        const link = el("a", "review-link", "Open the attachment");
        link.href = post.mediaURL; link.target = "_blank"; link.rel = "noopener noreferrer";
        return link;
    }
    const node = document.createElement(type === "image" ? "img" : type);
    node.className = "report-media"; node.src = post.mediaURL;
    if (type === "image") { node.alt = "Picture attached to the post"; node.loading = "lazy"; } else { node.controls = true; node.preload = "none"; }
    return node;
}
function content(group) {
    const box = el("div", "report-content");
    const post = isPrivate(group) ? null : cached(posts, group.postLocation, () => loadPost(group));
    if (group.targetType === "comment") {
        box.append(el("p", "", group.excerpt));
        if (post) box.append(el("p", "apply-hint", `On the post: ${post.title}`));
        return box;
    }
    if (!post) {
        box.append(el("p", "", group.excerpt), el("p", "apply-hint", isPrivate(group)
            ? "This post is shared with friends only, so you see just the start of the text."
            : post === undefined ? "Loading the full post…" : "The full post could not load. This is the text from the report."));
        return box;
    }
    box.append(el("h3", "", post.title), el("p", "", post.body));
    const attached = media(post);
    if (attached) box.append(attached);
    if (group.excerpt && !String(post.body).startsWith(group.excerpt)) box.append(el("p", "apply-hint", `The post was edited after the report. It said: ${group.excerpt}`));
    if (group.status === "open" && post.deletedAt) box.append(el("p", "apply-hint", "This post is already down, so nobody can see it in Explore. Close the report to finish."));
    return box;
}
async function decide(group, action) {
    busy = group.key; confirming = "";
    $("reviewError").hidden = true;
    render();
    try {
        await resolveReports(group.ids, action);
        $("reviewStatus").textContent = action === "remove" ? `The ${kind(group)} was taken down.` : `The ${kind(group)} stays up. The report is closed.`;
    } catch (problem) {
        console.error("[ReportedPosts]", problem);
        $("reviewError").textContent = `That decision was not saved for every report. ${problem.message}`;
        $("reviewError").hidden = false;
    } finally {
        busy = ""; posts.delete(group.postLocation);
        render();
    }
}
function report(group) {
    const node = el("article", "apply-card review-card"), head = el("div"), tags = el("div", "report-tags");
    const author = cached(names, group.targetAuthorId, () => loadName(group.targetAuthorId));
    node.dataset.key = group.key;
    head.append(el("h2", "", `${kind(group) === "comment" ? "Comment" : "Post"} by ${author ?? "Quick Check user"}`),
        el("p", "apply-hint", `Reported by ${group.reporters.size} ${group.reporters.size === 1 ? "person" : "people"} · first on ${when(group.firstAt)}`));
    Object.entries(group.reasons).forEach(([reason, count]) => tags.append(el("span", "report-tag", `${REASONS[reason] || "Other"}${count > 1 ? ` × ${count}` : ""}`)));
    node.append(head, tags, content(group));
    if (group.status !== "open") {
        node.append(el("p", "apply-hint", `${group.status === "removed" ? "Taken down" : "Kept"} ${when(group.reviewedAt)}`));
        return node;
    }
    const actions = el("div", "review-actions"), button = (text, className, run) => {
        const item = el("button", className, text);
        item.type = "button"; item.disabled = Boolean(busy);
        item.addEventListener("click", run);
        actions.append(item);
        return item;
    };
    const redraw = key => { confirming = key; render(); [...$("reviewList").children].find(item => item.dataset.key === group.key)?.querySelector(".review-actions button")?.focus(); };
    if (confirming === group.key) {
        node.append(el("p", "report-confirm", kind(group) === "comment"
            ? "Take this comment down? It is deleted for everyone and cannot be put back."
            : "Take this post down? Everyone stops seeing it, and it cannot be put back from here."));
        button("Yes, take it down", "mkt-btn report-remove", () => decide(group, "remove"));
        button("Cancel", "mkt-btn mkt-btn--outline", () => redraw(""));
    } else if (kind(group) === "post" && !isPrivate(group) && posts.get(group.postLocation)?.deletedAt) {
        button(busy === group.key ? "Saving…" : "Close the report", "mkt-btn", () => decide(group, "remove"));
    } else {
        button(busy === group.key ? "Saving…" : `Take the ${kind(group)} down`, "mkt-btn report-remove", () => redraw(group.key));
        button("Keep it", "mkt-btn mkt-btn--outline", () => decide(group, "dismiss"));
    }
    node.append(actions);
    return node;
}
function render() {
    $("reviewTabs").hidden = false;
    $("reviewTabs").replaceChildren(...TABS.map(([id, label]) => {
        const button = el("button", "apply-tab", `${label} (${groups.filter(group => group.status === id).length})`);
        button.type = "button"; button.setAttribute("aria-pressed", String(id === tab));
        button.addEventListener("click", () => { tab = id; confirming = ""; render(); $("reviewTabs").querySelector('[aria-pressed="true"]').focus(); });
        return button;
    }));
    // Most reported first, then the oldest.
    const shown = groups.filter(group => group.status === tab)
        .sort((a, b) => tab === "open" ? b.reporters.size - a.reporters.size || a.firstAt - b.firstAt : b.reviewedAt - a.reviewedAt).slice(0, 100);
    $("reviewList").replaceChildren(...shown.map(report));
    if (!shown.length) $("reviewList").append(el("p", "apply-card apply-empty", EMPTY[tab]));
}
watchDeveloperAccess(allowed => {
    stop(); stop = () => {}; groups = null; posts = new Map(); names = new Map(); confirming = "";
    if (!allowed) return notice("Only the Quick Check account can open this page", "Sign in with the Quick Check account to review reported posts.");
    $("reviewList").replaceChildren(el("p", "apply-card apply-empty", "Loading reports…"));
    stop = watchReports(data => { groups = groupReports(data); if (!busy) render(); }, problem => {
        console.error("[ReportedPosts]", problem);
        notice("Reports could not load", "Log out, sign in again with the Quick Check account, then reopen this page.");
    });
});
