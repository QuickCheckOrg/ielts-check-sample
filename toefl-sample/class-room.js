/* One class: attendance, materials, discussion and reviews for its teacher and accepted learners. */
import { classSessions, dateKey } from "./js/tutor-model.js?v=20261230-room";
import { watchClassRoom, checkIn, markAttendance, saveClassLink, addMaterial, removeMaterial, postDiscussion, removeDiscussion, submitReview } from "./js/tutor-service.js?v=20261230-apply";

const TABS = [["attendance", "Attendance", "circle-check"], ["materials", "Materials", "book-2"], ["discussion", "Discussion", "messages"], ["reviews", "Reviews", "star"]];
const FILTERS = [["all", "All Sessions"], ["past", "Past Sessions"], ["upcoming", "Upcoming"]];
const PARTS = { link: "meeting link", materials: "materials", discussion: "discussion", attendance: "attendance" };
const local = key => new Date(`${key}T00:00:00`);
const longDate = key => new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(local(key));
const clock = value => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(value);
const stamp = value => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(value);
const hours = course => course.startTime ? [course.startTime, course.endTime].filter(Boolean).join(" – ") : "Time to be arranged";

export function createClassRoom(ctx) {
    const { root, el, icon, action } = ctx;
    let id = "", tab = "attendance", filter = "all", opened = "", marking = "", pressed = "", editing = false, stop = () => {}, watching = "", data = {}, failed = {};
    const button = (text, className, glyph, callback) => {
        const node = action(text, className, async () => {
            pressed = node.dataset.focus || "";
            try { await callback(); }
            catch (problem) {
                console.error("[ClassRoom]", problem);
                const live = root.querySelector(".room-error");
                if (live) { live.textContent = `That was not saved. ${problem.message}`; live.hidden = false; }
            }
        });
        if (glyph) node.prepend(icon(glyph));
        return node;
    };
    const go = (text, className, glyph, href) => {
        const node = el("a", className, text);
        node.href = href;
        if (glyph) node.prepend(icon(glyph));
        if (href.startsWith("https:")) { node.target = "_blank"; node.rel = "noopener noreferrer"; }
        return node;
    };
    const empty = (glyph, title, text) => {
        const node = el("div", "room-empty");
        node.append(icon(glyph), el("h4", "", title), el("p", "", text));
        return node;
    };
    const mark = (text, tone, glyph) => { const node = el("span", `room-mark is-${tone}`, text); node.prepend(icon(glyph)); return node; };
    function panel(title, glyph, note = "") {
        const node = el("section", "class-panel room-panel"), head = el("div", "room-panel__head"), copy = el("div");
        copy.append(el("h3", "", title));
        if (note) copy.append(el("p", "", note));
        head.append(icon(glyph), copy);
        node.append(head);
        return node;
    }
    function form(className, submitText, fields, save) {
        const node = el("form", `room-form ${className}`), failure = el("p", "error"), send = el("button", "mkt-btn", submitText);
        send.type = "submit"; failure.hidden = true; failure.setAttribute("role", "alert");
        fields.forEach(([name, label, control]) => {
            const wrap = el("label", "", label);
            control.name = name; control.dataset.keep = `${className}-${name}`;
            wrap.append(control); node.append(wrap);
        });
        node.append(send, failure);
        node.addEventListener("submit", async event => {
            event.preventDefault();
            send.disabled = true; failure.hidden = true;
            const values = Object.fromEntries(new FormData(node)), course = id;
            try {
                await save(values, () => fields.forEach(([, , control]) => {
                    const live = root.querySelector(`[data-keep="${control.dataset.keep}"]`);
                    if (live) live.value = "";
                }));
            } catch (problem) {
                if (course !== id) return;
                const live = root.querySelector(`.${className} .error`) || failure;
                live.textContent = problem.message; live.hidden = false;
            } finally {
                send.disabled = false;
                root.querySelector(`.${className} [type="submit"]`)?.removeAttribute("disabled");
            }
        });
        return node;
    }
    const field = (tag, max, placeholder, value = "") => {
        const node = el(tag); node.maxLength = max; node.placeholder = placeholder; node.required = true; node.value = value;
        return node;
    };

    /* The dates a learner should attend, plus any recorded date the teacher has since moved. */
    function sessionKeys(course, requests, records) {
        const keys = new Set(records.flatMap(record => Object.keys(record || {})));
        requests.forEach(request => classSessions(course, {
            joined: request.createdAt, until: request.agreement?.completionDeadline, count: request.agreement?.sessionCount
        }).forEach(key => keys.add(key)));
        return [...keys].sort();
    }
    function studentMark(record, key, today, joined) {
        if (record?.student) return mark("Present", "ok", "circle-check-filled");
        if (key > today) return mark("Upcoming", "wait", "clock");
        if (key < joined) return mark("Before you joined", "wait", "minus");
        return mark("Not checked in", key === today ? "wait" : "bad", key === today ? "clock" : "circle-x");
    }
    function teacherMark(record, key, today, joined) {
        if (record?.teacher === "present") return mark("Verified", "ok", "circle-check-filled");
        if (record?.teacher === "absent") return mark("Absent", "bad", "circle-x");
        if (key < joined) return mark("–", "wait", "minus");
        return mark(key > today ? "Upcoming" : "Not marked yet", "wait", "clock");
    }
    function filterMenu() {
        const select = el("select", "room-filter");
        select.setAttribute("aria-label", "Choose which sessions to show");
        select.dataset.keep = "filter";
        FILTERS.forEach(([value, label]) => select.append(new Option(label, value)));
        select.value = filter;
        select.addEventListener("change", () => { filter = select.value; render(); });
        return select;
    }
    function table(caption, columns, rows) {
        const node = el("table", "room-table"), head = el("tr"), body = el("tbody"), top = el("thead");
        node.append(el("caption", "sr-only", caption));
        columns.forEach(name => { const cell = el("th", "", name); cell.scope = "col"; head.append(cell); });
        rows.forEach(({ cells, extra }) => {
            const row = el("tr");
            cells.forEach((value, index) => {
                const cell = el(index ? "td" : "th");
                if (!index) cell.scope = "row"; else cell.dataset.label = columns[index];
                cell.append(value); row.append(cell);
            });
            body.append(row);
            if (extra) { const more = el("tr", "room-more"), cell = el("td", "", extra); cell.colSpan = columns.length; more.append(cell); body.append(more); }
        });
        top.append(head); node.append(top, body);
        return node;
    }
    function attendance(view) {
        const { course, sessions, today } = view;
        const node = panel("Attendance Record", "calendar-event", view.teaching ? "Mark who joined each session" : "Your attendance history for this class");
        if (!sessions.length) {
            node.append(empty("calendar-off", "No class dates yet", view.teaching
                ? "Add class days and a start date to this course, then each session appears here." : "Sessions appear here once your teacher sets the class dates."));
            return node;
        }
        if (view.teaching) return teacherAttendance(node, view);
        node.querySelector(".room-panel__head").append(filterMenu());
        const joined = dateKey(new Date(view.request.createdAt));
        const rows = sessions.map((key, index) => ({ key, number: index + 1 }))
            .filter(({ key }) => filter === "all" || (filter === "past" ? key < today : key >= today))
            .map(({ key, number }) => {
                const record = view.records[view.uid]?.[key], date = el("div");
                date.append(el("strong", "", longDate(key)), el("span", "", hours(course)));
                let act = document.createTextNode("–"), extra = "";
                if (key === today && !record?.student) {
                    act = button("Check In", "room-act is-main", "", () => checkIn(id, key));
                    act.dataset.focus = `details-${key}`;
                }
                else if (record) {
                    act = button("View Details", "room-act", "", () => { opened = opened === key ? "" : key; render(); });
                    act.append(icon(opened === key ? "chevron-down" : "chevron-right"));
                    act.setAttribute("aria-expanded", String(opened === key));
                    act.setAttribute("aria-label", `View details of meeting ${number}`);
                    act.dataset.focus = `details-${key}`;
                    if (opened === key) extra = `${record.student ? `You checked in on ${stamp(record.student)}.` : "You did not check in."} ${record.teacher === "present" ? "Your teacher confirmed that you attended." : record.teacher === "absent" ? "Your teacher marked you absent. Message them if this looks wrong." : "Your teacher has not confirmed this session yet."}`;
                }
                return { cells: [`Meeting ${number}`, date, studentMark(record, key, today, joined), teacherMark(record, key, today, joined), act], extra };
            });
        node.append(rows.length ? table("Your attendance", ["Session", "Date & Time", "Student Status", "Teacher Status", "Action"], rows)
            : el("p", "room-note", filter === "past" ? "No sessions have finished yet." : "No more sessions are planned."));
        return node;
    }
    function teacherAttendance(node, view) {
        const { sessions, today, learners } = view;
        if (!sessions.includes(marking)) marking = sessions.filter(key => key <= today).at(-1) || sessions[0];
        const select = el("select", "room-filter");
        select.setAttribute("aria-label", "Choose a session"); select.dataset.keep = "marking";
        sessions.forEach((key, index) => select.append(new Option(`Meeting ${index + 1} · ${longDate(key)}`, key)));
        select.value = marking;
        select.addEventListener("change", () => { marking = select.value; render(); });
        node.querySelector(".room-panel__head").append(select);
        if (!learners.length) { node.append(empty("users", "No learners yet", "Learners you accept appear here so you can mark attendance.")); return node; }
        node.append(table("Learner attendance", ["Learner", "Checked In", "Teacher Status", "Action"], learners.map(request => {
            const record = view.records[request.studentId]?.[marking], joined = dateKey(new Date(request.createdAt)), acts = el("div", "room-acts");
            for (const [value, label] of [["present", "Present"], ["absent", "Absent"]]) {
                const node = button(label, `room-act${record?.teacher === value ? " is-main" : ""}`, "", () => markAttendance(id, request.studentId, marking, record?.teacher === value ? null : value));
                node.setAttribute("aria-pressed", String(record?.teacher === value));
                node.setAttribute("aria-label", `Mark ${request.studentName} ${value}`);
                node.dataset.focus = `${value}-${request.studentId}`;
                acts.append(node);
            }
            return { cells: [request.studentName || "Learner",
                record?.student ? mark(stamp(record.student), "ok", "circle-check-filled") : mark(marking > today ? "Upcoming" : "Not checked in", "wait", "clock"),
                teacherMark(record, marking, today, joined), marking > today ? "–" : acts] };
        })));
        return node;
    }
    function materials(view) {
        const node = panel("Materials", "book-2", view.teaching ? "Share links to slides, videos or worksheets" : "Links your teacher shared with this class");
        const rows = Object.entries(data.materials || {}).sort(([, a], [, b]) => b.createdAt - a.createdAt);
        if (rows.length) {
            const list = el("ul", "room-list");
            rows.forEach(([key, item]) => {
                const row = el("li"), copy = el("div");
                let host = ""; try { host = new URL(item.url).hostname; } catch { return; }
                copy.append(go(item.title, "", "", item.url), el("p", "", `${host} · added ${stamp(item.createdAt)}`));
                row.append(icon("file-text"), copy);
                if (view.teaching) {
                    const remove = button("", "room-remove", "trash", () => removeMaterial(id, key));
                    remove.setAttribute("aria-label", `Remove ${item.title}`);
                    row.append(remove);
                }
                list.append(row);
            });
            node.append(list);
        } else node.append(empty("book-2", "No materials yet", view.teaching ? "Add the first link below." : "Links your teacher shares appear here."));
        if (view.teaching) {
            const url = field("input", 2000, "https://"); url.type = "url";
            node.append(form("room-material", "Add material", [["title", "Title", field("input", 120, "Week 1 slides")], ["url", "Link", url]],
                async (values, clear) => { await addMaterial(id, values.title, values.url); clear(); }));
        }
        return node;
    }
    function discussion(view) {
        const node = panel("Discussion", "messages", "Everyone in this class can read and post here");
        const rows = Object.entries(data.discussion || {}).sort(([, a], [, b]) => a.createdAt - b.createdAt);
        const list = el("ul", "room-talk");
        rows.forEach(([key, post]) => {
            const row = el("li", post.uid === view.uid ? "is-mine" : ""), head = el("p", "room-talk__head");
            head.append(el("strong", "", post.uid === view.uid ? "You" : post.uid === view.course.teacherId ? ctx.teacherName(view.course) : post.name));
            if (post.uid === view.course.teacherId) head.append(el("span", "room-tag", "Teacher"));
            head.append(el("time", "", stamp(post.createdAt)));
            if (post.uid === view.uid || view.teaching) {
                const remove = button("", "room-remove", "trash", () => removeDiscussion(id, key));
                remove.setAttribute("aria-label", `Delete the message from ${post.uid === view.uid ? "you" : post.name}`);
                head.append(remove);
            }
            row.append(head, el("p", "room-talk__text", post.text));
            list.append(row);
        });
        node.append(rows.length ? list : empty("messages", "Start the conversation", "Ask a question or share a tip with your class."),
            form("room-post", "Post", [["text", "Your message", field("textarea", 1000, "Write to your class")]],
                async (values, clear) => { await postDiscussion(id, values.text); clear(); }));
        return node;
    }
    function reviews(view) {
        const node = panel("Reviews", "star", view.rating.count ? `${view.rating.rating.toFixed(1)} from ${view.rating.count} review${view.rating.count === 1 ? "" : "s"}` : "No reviews yet");
        const all = ctx.reviews(id), list = el("ul", "room-talk");
        Object.values(all).sort((a, b) => b.updatedAt - a.updatedAt).forEach(review => {
            const row = el("li"), head = el("p", "room-talk__head"), stars = el("span", "room-stars", "★".repeat(review.rating) + "☆".repeat(5 - review.rating));
            stars.setAttribute("role", "img"); stars.setAttribute("aria-label", `${review.rating} out of 5 stars`);
            head.append(el("strong", "", review.studentName || "Learner"), stars);
            row.append(head, el("p", "room-talk__text", review.text || ""));
            list.append(row);
        });
        node.append(list.children.length ? list : empty("star", "No reviews yet", view.teaching ? "Learners can review this class here." : "Be the first to share how this class went."));
        if (!view.teaching) {
            const mine = all[view.uid], rating = el("select");
            for (let stars = 5; stars; stars--) rating.append(new Option(`${stars} star${stars === 1 ? "" : "s"}`, stars));
            rating.value = mine?.rating || 5;
            node.append(form("room-review", mine ? "Update review" : "Save review", [["rating", "Your rating", rating], ["text", "Your review", field("textarea", 1000, "What helped you most?", mine?.text)]],
                async values => { await submitReview(id, Number(values.rating), values.text); ctx.say("Your review was saved."); }));
        }
        return node;
    }

    /* The meeting link in the class banner: the teacher adds or changes it, learners join from it. */
    function meeting(view) {
        const { course, teaching } = view, node = el("div", "room-meet"), acts = el("div", "room-acts");
        const link = data.link || ctx.meetingLink(course);
        const edit = open => { editing = open; pressed = open ? "" : "edit-link"; render(); if (open) root.querySelector('[data-keep="room-link-url"]')?.focus({ preventScroll: true }); };
        if (teaching && editing) {
            const url = field("input", 2000, "https://meet.google.com/…", data.link || ""); url.type = "url";
            const editor = form("room-link", "Save link", [["url", "Zoom, Google Meet or Teams link", url]], async values => {
                const course = id;
                await saveClassLink(course, values.url);
                if (course === id) edit(false);
                ctx.say("Meeting link saved.");
            });
            const send = editor.querySelector('[type="submit"]');
            send.replaceWith(acts);
            acts.append(send, button("Cancel", "room-act", "", () => edit(false)));
            if (data.link) acts.append(button("Remove link", "room-act", "", async () => { await saveClassLink(id, ""); edit(false); ctx.say("Meeting link removed."); }));
            node.append(editor, el("p", "room-note", "Only learners you accepted can see this link."));
            return node;
        }
        if (link) {
            acts.append(go(teaching ? "Start Class" : "Join Class", "mkt-btn", "video-filled", link));
            if (teaching) {
                const change = button("Edit link", "room-act", "pencil", () => edit(true));
                change.dataset.focus = "edit-link"; acts.append(change);
            }
            let host = ""; try { host = new URL(link).hostname; } catch { /* Shown without its site name. */ }
            node.append(acts); if (host) node.append(el("p", "room-note", `Meeting on ${host}`));
            return node;
        }
        // Nothing to say until the saved link has loaded, so it never looks missing for a moment.
        if (!("link" in data)) return null;
        if (teaching) {
            const add = button("Add meeting link", "mkt-btn", "link", () => edit(true));
            add.dataset.focus = "edit-link";
            node.append(add, el("p", "room-note", "Learners you accepted will join the class from here."));
            return node;
        }
        if (course.mode === "offline") return null;
        node.append(el("p", "room-note", "Your teacher has not added the meeting link yet."));
        return node;
    }
    function hero(view) {
        const { course, next } = view;
        const node = el("div", "room-hero"), media = ctx.media(course), copy = el("div", "room-hero__copy"), chips = el("ul", "room-chips");
        media.append(el("span", "room-badge", view.done ? "Completed" : view.teaching && !course.published ? "Paused" : "Active"));
        const by = el("p", "room-by"); by.append(ctx.avatar(course), ctx.teacherName(course));
        const title = el("h2", "", course.title); title.id = "classRoomTitle"; title.tabIndex = -1;
        const rating = el("p", "class-card-rating");
        rating.append(icon(view.rating.count ? "star-filled" : "star"), view.rating.count ? `${view.rating.rating.toFixed(1)} (${view.rating.count} review${view.rating.count === 1 ? "" : "s"})` : "No reviews yet");
        const chip = (glyph, text, small = "") => { const item = el("li"), words = el("span", "", text); if (small) words.prepend(el("small", "", small)); item.append(icon(glyph), words); chips.append(item); };
        if (next) chip("calendar-event", longDate(next), next === view.today ? "Today" : "Next Session");
        if (course.startTime) chip("clock", hours(course));
        if (course.mode) chip(course.mode === "online" ? "video" : "map-pin", course.mode === "online" ? "Online" : "In person");
        copy.append(by, title, rating, chips);
        const meet = meeting(view); if (meet) copy.append(meet);
        const art = el("img", "room-hero__art"); art.src = "../asset/course/room-hero.svg"; art.alt = "";
        node.append(media, copy, art);
        return node;
    }
    function progress(view) {
        const node = panel("Your Learning Progress", "trophy-filled"), { total, done, percent } = ctx.progress(id);
        node.classList.add("room-progress");
        const ring = el("div", "room-ring"), label = el("div");
        ring.style.setProperty("--done", percent);
        ring.setAttribute("role", "progressbar"); ring.setAttribute("aria-label", "Class progress");
        ring.setAttribute("aria-valuemin", "0"); ring.setAttribute("aria-valuemax", "100"); ring.setAttribute("aria-valuenow", String(percent));
        label.append(el("strong", "", `${percent}%`), el("span", "", "Class Progress")); ring.append(label);
        const steps = el("ul", "room-steps");
        const attended = Object.values(view.records[view.uid] || {}).some(record => record.teacher === "present" || record.student && record.teacher !== "absent");
        [["Join the Class", true], ["Attend a Session", attended], ["Complete the Class", view.done]].forEach(([text, ok]) => {
            const item = el("li", ok ? "is-done" : "", text);
            item.prepend(icon(ok ? "circle-check-filled" : "circle")); item.append(el("span", "sr-only", ok ? " (done)" : " (not done yet)"));
            steps.append(item);
        });
        node.append(ring, steps);
        if (total) {
            node.append(el("p", "room-note", `${done} of ${total} lesson${total === 1 ? "" : "s"} done. You mark these yourself, and the count stays in this browser.`));
            const acts = el("div", "room-acts");
            if (done < total) acts.append(button("Mark next lesson done", "room-act", "", () => ctx.setLessons(id, done + 1)));
            if (done) acts.append(button("Undo", "room-act", "", () => ctx.setLessons(id, done - 1)));
            node.append(acts);
        }
        return node;
    }
    function schedule(view) {
        const { course, next } = view, node = panel("Class Schedule", "calendar-event");
        if (view.sessions.length > 1) {
            const all = button("See All →", "class-link", "", () => { tab = "attendance"; filter = "all"; render(); root.querySelector(".room-tabs").scrollIntoView({ block: "nearest" }); });
            node.querySelector(".room-panel__head").append(all);
        }
        if (!next) node.append(el("p", "room-note", view.sessions.length ? "All planned sessions have finished." : "No class dates have been set yet."));
        else {
            const row = el("div", "class-session"), day = el("time", "class-session-date"), copy = el("div"), date = local(next);
            day.dateTime = next;
            day.append(el("span", "", new Intl.DateTimeFormat("en", { month: "short" }).format(date)), el("strong", "", String(date.getDate())));
            copy.append(el("h4", "", course.title), el("p", "", hours(course)));
            if (course.mode) { const mode = el("p", "", course.mode === "online" ? "Online" : "In person"); mode.prepend(icon(course.mode === "online" ? "video" : "map-pin")); copy.append(mode); }
            row.append(day, copy);
            node.append(el("span", "room-tag", next === view.today ? "Today" : "Next Session"), row);
        }
        const link = data.link || ctx.meetingLink(course);
        if (link) node.append(go(view.teaching ? "Start Class" : "Join Class", "mkt-btn room-join", "video-filled", link));
        else if (!view.teaching && course.mode !== "offline") node.append(go("Ask for Class Link", "class-join", "message-circle", `message.html?to=${encodeURIComponent(course.teacherId)}`));
        return node;
    }
    function teacher(view) {
        const { course } = view, node = panel("Meet your teacher", "school"), row = el("div", "room-teacher"), copy = el("div"), name = el("h4", "", ctx.teacherName(course));
        node.querySelector(".room-panel__head").append(go("See Profile →", "class-link", "", `profile.html?uid=${encodeURIComponent(course.teacherId)}`));
        const badge = ctx.badge(course.teacherId); if (badge) name.append(badge);
        copy.append(name, el("p", "", "English teacher"), go("Message", "class-link", "message-circle", `message.html?to=${encodeURIComponent(course.teacherId)}`));
        row.append(ctx.avatar(course), copy); node.append(row);
        return node;
    }

    function subscribe(uid, teaching) {
        const key = `${id}/${uid}/${teaching}`;
        if (key === watching) return;
        stop(); watching = key; data = {}; failed = {};
        stop = watchClassRoom(id, teaching ? "" : uid, (part, value) => { if (watching === key) { data[part] = value; delete failed[part]; render(); } },
            (part, problem) => { if (watching === key) { console.error("[ClassRoom]", part, problem); failed[part] = true; render(); } });
    }
    function render() {
        if (!id || root.hidden) return;
        const state = ctx.state();
        if (!state.ready) { root.replaceChildren(el("div", "skeleton class-skeleton"), el("div", "skeleton class-skeleton")); return; }
        const course = state.courses[id], request = state.requests[`${id}_${state.uid}`], teaching = Boolean(state.uid && course?.teacherId === state.uid);
        if (!course || !teaching && request?.status !== "accepted") {
            stop(); stop = () => {}; watching = "";
            const node = empty("lock", !state.uid ? "Sign in to open this class" : !course ? "This class is no longer available" : "You are not in this class", !state.uid ? "Class pages are for learners who joined." : "Only the teacher and accepted learners can open a class page.");
            node.append(go(state.uid ? "Back to My Class" : "Sign in", "mkt-btn", "", state.uid ? "tutor-check.html?classes=1" : "signup.html"));
            root.replaceChildren(node); return;
        }
        subscribe(state.uid, teaching);
        const keep = Object.fromEntries([...root.querySelectorAll("form [data-keep]")].map(node => [node.dataset.keep, node]));
        const active = root.contains(document.activeElement) ? document.activeElement : null;
        const focus = active && (active.dataset.keep ? `[data-keep="${active.dataset.keep}"]` : active.dataset.focus ? `[data-focus="${active.dataset.focus}"]` : active.id ? `#${active.id}` : "") || pressed && document.activeElement === document.body && `[data-focus="${pressed}"]`;
        const range = active && "selectionStart" in active && active.selectionStart !== null ? [active.selectionStart, active.selectionEnd] : null;

        const learners = Object.values(state.inbox).filter(row => row.courseId === id && row.status === "accepted").sort((a, b) => String(a.studentName).localeCompare(String(b.studentName)));
        const records = teaching ? data.attendance || {} : { [state.uid]: data.attendance || {} };
        const today = dateKey(new Date());
        const sessions = sessionKeys(course, teaching ? learners.length ? learners : [{ createdAt: course.createdAt }] : [request], Object.values(records));
        const now = clock(new Date());
        const next = sessions.find(key => key > today || key === today && (course.endTime || course.startTime || "23:59") >= now);
        const lessons = ctx.progress(id);
        const view = { course, request, teaching, uid: state.uid, learners, records, today, sessions, next, rating: ctx.rating(id), done: !teaching && lessons.total > 0 && lessons.done === lessons.total };

        const main = el("div", "class-main"), side = el("aside", "class-side"), back = el("nav", "room-back"), problem = el("p", "error room-error"), tabs = el("div", "tabs class-tabs room-tabs");
        side.setAttribute("aria-label", "Class progress, schedule and teacher"); back.setAttribute("aria-label", "Breadcrumb");
        back.append(button(teaching ? "Teacher studio" : "My Class", "class-link", "arrow-left", ctx.back));
        problem.setAttribute("role", "alert");
        const broken = Object.keys(failed);
        problem.hidden = !broken.length;
        if (broken.length) problem.textContent = `The ${broken.map(part => PARTS[part]).join(", ")} could not load. Refresh to try again.`;
        root.replaceChildren(main, side);
        main.append(back, hero(view), problem);
        tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "Choose what to show for this class");
        TABS.forEach(([key, label, glyph]) => {
            const node = button(label, key === tab ? "active" : "", glyph, () => { tab = key; render(); });
            node.setAttribute("aria-pressed", String(key === tab)); node.dataset.focus = `tab-${key}`;
            tabs.append(node);
        });
        main.append(tabs, { attendance, materials, discussion, reviews }[tab](view));
        side.append(...(teaching ? [schedule(view)] : [progress(view), schedule(view), teacher(view)]));
        root.querySelectorAll("form [data-keep]").forEach(node => {
            // Keep what is being typed when other people's changes redraw the page.
            const old = keep[node.dataset.keep];
            node.dataset.start = node.value;
            if (old && old.value !== old.dataset.start) node.value = old.value;
        });
        pressed = "";
        if (focus) {
            const node = root.querySelector(focus);
            node?.focus({ preventScroll: true });
            if (node && range && node.type !== "url") try { node.setSelectionRange(...range); } catch { /* Not a text field. */ }
        }
    }
    return {
        get id() { return id; },
        render,
        open(next) {
            if (next === id) return;
            stop(); stop = () => {}; watching = ""; id = next; tab = "attendance"; filter = "all"; opened = ""; marking = ""; editing = false; data = {}; failed = {};
            root.replaceChildren();
        }
    };
}
