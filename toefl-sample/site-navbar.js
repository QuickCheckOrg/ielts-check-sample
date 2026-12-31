/* Shared TOEFL top bar + sidebar + mobile dock. Include right after <body> opens. */
(() => {
  import("./js/partner-directory.js").catch((error) => {
    console.error("[PartnerDirectory] Could not start live partner updates:", error);
    window.dispatchEvent(new CustomEvent("toefl-partner-directory-error", {
      detail: { message: "Live partner updates could not start. Please reload this page." }
    }));
  });
  import("./js/message-notifications.js?v=20261031-post-activity").catch((error) => {
    console.error("[MessageNotifications] Could not start unread message updates:", error);
  });
  const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const marketplacePage = page === "tutor-check.html";
  const marketplaceParams = new URLSearchParams(location.search);
  const marketplaceStudioPage = marketplacePage && marketplaceParams.get("studio") === "1";
  const shellPages = {
    "index.html": "dashboard",
    "study-plan.html": "today",
    "myprogress.html": "progress",
    "history.html": "history",
    "full-test-summary.html": "history",
    "social.html": "social",
    "tutor-check.html": "tutor",
    "message.html": "message",
    "profile.html": "profile",
    "apply-teacher.html": "apply",
    "teacher-applications.html": "monitor",
    "reported-posts.html": "monitor",
    "monitor.html": "monitor",
    "developer.html": "developer"
  };
  const pageKey = shellPages[page] || "";

  const now = new Date();
  const prefs = window.QCPrefs;
  const tr = (text, vars) => (prefs ? prefs.t(text, vars) : text.replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m)));
  const formatToday = () => new Intl.DateTimeFormat(prefs ? prefs.locale() : "en", { day: "numeric", month: "short", year: "numeric" }).format(now);
  const todayLabel = formatToday();
  const calendarIcon = `<svg class="qcnav-calendar" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M4 11h16"/><text x="12" y="18" text-anchor="middle" stroke="none" fill="currentColor">${now.getDate()}</text></svg>`;
  const cls = (key) => (pageKey === key ? " active" : "");
  const cur = (key) => (pageKey === key ? ' aria-current="page"' : "");
  const roleKey = "qcnav-role";
  let navRole = (() => { try { const saved = localStorage.getItem(roleKey); return ["teacher", "admin"].includes(saved) ? saved : "student"; } catch { return "student"; } })();
  const homeIcon = `<svg class="lucide qcnav-home" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="qcnav-home-body" d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path class="qcnav-home-line" d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path class="qcnav-home-door" d="M12 14v3.5" stroke="#12465a" stroke-width="3"/></svg>`;
  const link = (href, icon, label, active, extra = "") => `<a class="qcnav-link${active ? " active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}${extra}>${icon === "house" ? homeIcon : `<i data-lucide="${icon}"></i>`}<span data-i18n>${label}</span></a>`;
  const homeHref = (role) => role === "teacher" ? "tutor-check.html?studio=1" : "index.html";
  // Monitor is only for the Quick Check admin; database rules and the server enforce the same.
  const monitorBadge = '<span class="qcnav-badge" data-monitor-badge aria-hidden="true" hidden></span>';
  // Same links on every page; the marketplace script needs the ids to switch views without reloading.
  const classesPage = marketplacePage && marketplaceParams.get("classes") === "1";
  const topLinks = (role) => link(homeHref(role), "house", "Home", role === "teacher" ? marketplaceStudioPage : pageKey === "dashboard", ' id="qcnavHomeLink"')
    + link("social.html#community", "globe", "Explore", pageKey === "social")
    + link("tutor-check.html", "graduation-cap", "Market", marketplacePage && !(role === "teacher" ? marketplaceStudioPage : classesPage), marketplacePage ? ' id="browseTab"' : "")
    + (role === "teacher" ? "" : link("tutor-check.html?classes=1", "circle-play", "My Class", classesPage, marketplacePage ? ' id="classesTab"' : ""))
    + link("monitor.html", "activity", "Monitor", pageKey === "monitor", " data-developer-only hidden").replace("</a>", `${monitorBadge}</a>`);
  // The Market catalog has no sidebar, so Messages also lives in its account menu.
  const marketplaceAccountLinks = marketplacePage
    ? `<a class="qcnav-account-item" href="message.html" data-message-link="Messages"><span class="qcnav-ico"><i data-lucide="message-circle"></i><span class="qcnav-badge" data-message-badge aria-hidden="true" hidden></span></span><span data-i18n>Messages</span></a>`
    : "";
  const marketplaceCart = marketplacePage
    ? `<button id="cartButton" class="qcnav-icon-btn mkt-cart" type="button" aria-label="Cart"><i data-lucide="shopping-cart"></i><span id="cartCount" class="qcnav-badge" hidden>0</span></button>`
    : "";
  const marketplaceActions = marketplacePage
    ? `<div class="qcnav-market-actions">
         <button id="manageButton" type="button" aria-label="Open teacher studio" hidden><i data-lucide="school"></i><span id="manageLabel" data-i18n>Teacher studio</span></button>
       </div>`
    : "";
  const sideItem = (href, icon, label, active) => `<a class="qcnav-item${active ? " active" : ""}" href="${href}"${active ? ' aria-current="page"' : ""}><span class="qcnav-ico"><i data-lucide="${icon}"></i></span><span class="qcnav-text" data-i18n>${label}</span></a>`;
  const sidePanelButton = (icon, label, opens, badge = "") => `<button type="button" class="qcnav-item" data-nav-open="${opens}" aria-haspopup="true"><span class="qcnav-ico"><i data-lucide="${icon}"></i></span><span class="qcnav-text" data-i18n>${label}</span>${badge}</button>`;
  const teacherSidebar = (id, hidden) => `<nav id="${id}" class="qcnav-teacher" aria-label="Teacher navigation"${hidden ? " hidden" : ""}>
         <div class="qcnav-teacher-id">
           <span class="qcnav-teacher-photo" aria-hidden="true"><span data-side-avatar>T</span></span>
           <strong data-side-name></strong>
           <span class="qcnav-teacher-role" data-i18n>Teacher</span>
         </div>
         ${sideItem("tutor-check.html?studio=1", "house", "Home", marketplacePage)}
         ${sideItem("tutor-check.html?studio=1#ownCourses", "graduation-cap", "My Courses", false)}
         ${sideItem("tutor-check.html?studio=1#teacherInbox", "users-round", "My Students", false)}
         ${sideItem("tutor-check.html?studio=1#studioSchedule", "calendar-days", "Schedule", false)}
         ${sideItem("tutor-check.html?studio=1#studioEarnings", "wallet", "Earnings", false)}
         <a class="qcnav-item${cls("message")}" href="message.html" data-message-link="Messages"${cur("message")}><span class="qcnav-ico"><i data-lucide="message-square-more"></i></span><span class="qcnav-text" data-i18n>Messages</span><span class="qcnav-badge" data-message-badge aria-hidden="true" hidden></span></a>
         ${sidePanelButton("bell", "Notifications", "qcnavNotifyBtn", '<span class="qcnav-badge" data-notify-badge aria-hidden="true" hidden></span>')}
         ${sideItem("profile.html", "user-round", "Profile", pageKey === "profile")}
         ${sidePanelButton("settings", "Settings", "qcnavSettingsBtn")}
         <div class="qcnav-teach-free">
           <i data-lucide="gift"></i>
           <strong data-i18n>Teach for Free</strong>
           <p data-i18n>Open a free class and meet new learners!</p>
           <a class="qcnav-promo-link" href="tutor-check.html?studio=1&create=free"><span data-i18n>Create Free Class</span> →</a>
         </div>
       </nav>`;
  // Learners switch programs from the box on top of the sidebar.
  const programSwitch = `<details class="qcnav-program" id="qcnavProgram">
      <summary><i data-lucide="book-text"></i><span>TOEFL ITP</span><svg class="qcnav-program-caret" viewBox="0 0 12 8" aria-hidden="true"><path d="M1.6 1h8.8a.8.8 0 0 1 .6 1.3L6.6 7.2a.8.8 0 0 1-1.2 0L1 2.3A.8.8 0 0 1 1.6 1z" fill="currentColor"/></svg></summary>
      <div class="qcnav-program-menu">
        <a href="index.html" aria-current="true"><span>TOEFL ITP</span><i data-lucide="check"></i></a>
        <span class="qcnav-program-off" aria-disabled="true">TOEFL iBT</span>
        <span class="qcnav-program-off" aria-disabled="true">IELTS</span>
        <span class="qcnav-program-off" aria-disabled="true">TOEIC</span>
        <span class="qcnav-program-off" aria-disabled="true">GRE</span>
        <span class="qcnav-program-off" aria-disabled="true">GMAT</span>
      </div>
    </details>`;
  const studentSidebar = `${sideItem("index.html", "house", "Home", pageKey === "dashboard").replace('<i data-lucide="house"></i>', homeIcon)}
       ${sideItem("social.html#community", "compass", "Explore", pageKey === "social")}
       <a class="qcnav-item${cls("today")}" href="study-plan.html"${cur("today")}><span class="qcnav-ico">${calendarIcon}</span><span class="qcnav-text" data-i18n>Today</span><span class="qcnav-date" data-qcnav-today>${todayLabel}</span></a>
       ${sideItem("tutor-check.html", "store", "Market", false)}
       ${sideItem("tutor-check.html?classes=1", "library-big", "MyClass", classesPage)}
       <div class="qcnav-divider"></div>
       <div class="qcnav-label" data-i18n>Study Progress</div>
       ${sideItem("MyProgress.html", "chart-line", "My Progress", pageKey === "progress")}
       ${sideItem("history.html", "history", "Test History", pageKey === "history")}
       <div class="qcnav-divider"></div>
       <div class="qcnav-label" data-i18n>Social</div>
       <a class="qcnav-item${cls("message")}" href="message.html" data-message-link="Message"${cur("message")}><span class="qcnav-ico"><i data-lucide="message-circle"></i><span class="qcnav-badge" data-message-badge aria-hidden="true" hidden></span></span><span class="qcnav-text" data-i18n>Message</span></a>
       ${sideItem("profile.html", "user-round", "Profile", pageKey === "profile")}
       <div class="qcnav-divider"></div>
       <div class="qcnav-label" data-i18n>Switch Program</div>
       <a class="qcnav-item" href="../ielts/calendar.html"><span class="qcnav-ico"><i data-lucide="clipboard-check"></i></span><span class="qcnav-text">IELTS Mock Test</span></a>
       <a class="qcnav-item" href="../index.html"><span class="qcnav-ico"><i data-lucide="undo-2"></i></span><span class="qcnav-text" data-i18n>Switch to IELTS</span><span class="qcnav-pill" aria-hidden="true">IELTS</span></a>`;
  const sidebarTitle = (role) => role === "admin" ? "Admin" : role === "teacher" ? "Quick Check" : "TOEFL ITP";
  const adminSidebar = `<a class="qcnav-item${cls("monitor")}" href="monitor.html"${cur("monitor")} data-developer-only hidden><span class="qcnav-ico"><i data-lucide="activity"></i></span><span class="qcnav-text" data-i18n>Monitor</span></a>
       <a class="qcnav-item${cls("developer")}" href="developer.html"${cur("developer")} data-developer-only hidden><span class="qcnav-ico"><i data-lucide="book-open"></i></span><span class="qcnav-text">Developer</span></a>
       <div class="qcnav-divider"></div>
       ${sideItem("index.html", "house", "Home", pageKey === "dashboard")}
       ${sideItem("tutor-check.html", "shopping-bag", "Market", false)}
       ${sideItem("social.html#community", "globe", "Explore", pageKey === "social")}
       <a class="qcnav-item${cls("message")}" href="message.html" data-message-link="Message"${cur("message")}><span class="qcnav-ico"><i data-lucide="message-circle"></i><span class="qcnav-badge" data-message-badge aria-hidden="true" hidden></span></span><span class="qcnav-text" data-i18n>Message</span></a>
       ${sideItem("profile.html", "user-round", "Profile", pageKey === "profile")}`;
  const promoCard = `<div class="qcnav-promo">
           <img src="../asset/course/rocket.svg" alt="">
           <p data-i18n>Chat, learn, and grow together!</p>
           <a class="qcnav-promo-link" href="social.html#community"><span data-i18n>Explore More</span> →</a>
         </div>`;
  const marketplaceSidebar = marketplacePage
    ? `<nav id="qcnavMarketplaceStudentSidebar" aria-label="Student navigation">
         ${navRole === "admin" ? adminSidebar : studentSidebar + promoCard}
       </nav>
       ${teacherSidebar("qcnavMarketplaceTeacherSidebar", true)}`
    : "";
  const sidebarFor = (role) => marketplacePage ? marketplaceSidebar : role === "admin" ? adminSidebar : role === "teacher" ? teacherSidebar("qcnavTeacherSidebar", false) : studentSidebar + (pageKey === "message" ? promoCard : "");

  const renderIcons = () => { if (window.lucide && window.lucide.createIcons) window.lucide.createIcons(); };
  const ensureIcons = () => {
    if (window.lucide && window.lucide.createIcons) {
      renderIcons();
    } else {
      const s = doc.createElement("script");
      s.src = "vendor/lucide/lucide.min.js";
      s.onload = renderIcons;
      doc.head.appendChild(s);
    }
  };

  const quickGroups = {
    progress: { label: "Study progress", items: [
      { label: "Study Progress", icon: "chart-line", href: "MyProgress.html" },
      { label: "Test History", icon: "history", href: "history.html" }
    ] },
    social: { label: "Social", items: [
      { label: "Messages", icon: "message-circle", href: "message.html" },
      { label: "Explore", icon: "globe", href: "social.html#community" },
      { label: "Market", icon: "shopping-bag", href: "tutor-check.html" }
    ] }
  };
  const R = 120;
  const dockLink = (href, icon, label, active, extra = "", className = "") => `<a class="${[className, active ? "active" : ""].filter(Boolean).join(" ")}" href="${href}"${active ? ' aria-current="page"' : ""}${extra}><i data-lucide="${icon}"></i><em data-i18n>${label}</em></a>`;
  const dockFor = (role) => role === "admin"
    ? `<nav class="qcnav-dock" aria-label="Admin navigation">
  ${dockLink("index.html", "house", "Home", pageKey === "dashboard")}
  ${dockLink("social.html#community", "globe", "Explore", pageKey === "social")}
  ${dockLink("monitor.html", "activity", "Monitor", pageKey === "monitor")}
  ${dockLink("tutor-check.html", "shopping-bag", "Market", marketplacePage)}
  ${dockLink("profile.html", "user", "Profile", pageKey === "profile")}
</nav>`
    : role === "teacher"
    ? `<nav class="qcnav-dock qcnav-dock-teacher" aria-label="Tutor navigation" data-i18n-attr="aria-label">
  ${dockLink("tutor-check.html?studio=1", "house", "Home", false)}
  ${dockLink("tutor-check.html?studio=1#ownCourses", "book-open", "Courses", false)}
  ${dockLink("tutor-check.html?studio=1&create=1", "plus", "Create", false, ' aria-label="Create a course"', "qcnav-dock-create")}
  ${dockLink("tutor-check.html?studio=1#teacherInbox", "users-round", "Students", false)}
  ${dockLink("social.html#community", "globe", "Explore", pageKey === "social")}
  ${dockLink("profile.html", "user", "Profile", pageKey === "profile")}
</nav>`
    : `<nav class="qcnav-dock" aria-label="Primary" data-i18n-attr="aria-label">
  <a class="${cls("dashboard").trim()}" href="index.html" aria-label="Dashboard" data-i18n-attr="aria-label"><i data-lucide="house"></i><em data-i18n>Home</em></a>
  <button type="button" class="${cls("progress").trim() || (pageKey === "history" ? "active" : "")}" data-tab="progress" aria-haspopup="menu" aria-expanded="false" aria-label="Progress menu" data-i18n-attr="aria-label"><i data-lucide="chart-line"></i><em data-i18n>Progress</em></button>
  <a class="qcnav-today${cls("today")}" href="study-plan.html" aria-label="Today" data-i18n-attr="aria-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M16 3v4M8 3v4M4 11h16"/><text x="12" y="18.2" text-anchor="middle" stroke="none" fill="currentColor">${now.getDate()}</text></svg><em data-i18n>Today</em></a>
  <button type="button" class="${cls("social").trim() || cls("tutor").trim() || (pageKey === "message" ? "active" : "")}" data-tab="social" aria-haspopup="menu" aria-expanded="false" aria-label="Social menu" data-i18n-attr="aria-label" data-message-link="Social menu"><span class="qcnav-dock-ico"><i data-lucide="messages-square"></i><span class="qcnav-badge" data-message-badge aria-hidden="true" hidden></span></span><em data-i18n>Social</em></button>
  <button type="button" id="qcnavProfileBtn" aria-label="Profile" data-i18n-attr="aria-label"><i data-lucide="user"></i><em data-i18n>Profile</em></button>
</nav>`;
  const html = `
<header class="qcnav-topbar">
  <button class="qcnav-icon-btn qcnav-menu-btn" id="qcnavMenuBtn" type="button" aria-label="Open menu" data-i18n-attr="aria-label"><i data-lucide="menu"></i></button>
  <a class="qcnav-brand" href="${homeHref(navRole)}" aria-label="Quick Check dashboard" data-i18n-attr="aria-label"><img src="../asset/icon/logo.png" alt="Quick Check"></a>
  <nav class="qcnav-links" aria-label="Main navigation" data-i18n-attr="aria-label">
    ${topLinks(navRole)}
  </nav>
  <div class="qcnav-actions">
    ${marketplaceActions}
    <a class="qcnav-upgrade" href="index.html#upgrade">${marketplacePage || pageKey === "message" ? '<i data-lucide="crown"></i>' : ""}<span data-i18n>Upgrade</span></a>
    <a class="qcnav-icon-btn qcnav-notify-btn qcnav-message-btn${cls("message")}" href="message.html" data-message-link="Messages" aria-label="Messages"${cur("message")}><i data-lucide="message-circle"></i><span class="qcnav-badge" data-message-badge aria-hidden="true" hidden></span></a>
    <div class="qcnav-settings-menu">
      <button class="qcnav-icon-btn qcnav-settings-btn" id="qcnavSettingsBtn" type="button" aria-label="Settings" data-i18n-attr="aria-label" aria-haspopup="true" aria-expanded="false" aria-controls="qcnavSettingsPanel"><i data-lucide="settings"></i></button>
      <section class="qcnav-account-panel qcnav-settings-panel" id="qcnavSettingsPanel" aria-label="Settings" data-i18n-attr="aria-label" hidden>
        <div class="qcnav-account-head">
          <span class="qcnav-account-avatar" aria-hidden="true"><i data-lucide="sliders-horizontal"></i></span>
          <div class="qcnav-account-id"><p class="qcnav-account-name" data-i18n>Preferences</p><p class="qcnav-account-email" data-i18n>Saved on this device</p></div>
        </div>
        <div class="qcnav-account-sep" role="presentation"></div>
        <p class="qcnav-settings-label" id="qcnavThemeLabel" data-i18n>Appearance</p>
        <div class="qcnav-settings-group" role="radiogroup" aria-labelledby="qcnavThemeLabel" data-settings-group="theme">
          <button class="qcnav-account-item" type="button" role="radio" aria-checked="false" data-theme-option="light"><i data-lucide="sun"></i><span data-i18n>Light</span><i class="qcnav-settings-check" data-lucide="check"></i></button>
          <button class="qcnav-account-item" type="button" role="radio" aria-checked="false" data-theme-option="dark"><i data-lucide="moon"></i><span data-i18n>Dark</span><i class="qcnav-settings-check" data-lucide="check"></i></button>
          <button class="qcnav-account-item" type="button" role="radio" aria-checked="false" data-theme-option="system"><i data-lucide="monitor"></i><span data-i18n>System</span><i class="qcnav-settings-check" data-lucide="check"></i></button>
        </div>
        <div class="qcnav-account-sep" role="presentation"></div>
        <p class="qcnav-settings-label" id="qcnavLangLabel" data-i18n>Language</p>
        <div class="qcnav-settings-group" role="radiogroup" aria-labelledby="qcnavLangLabel" data-settings-group="lang">
          <button class="qcnav-account-item" type="button" role="radio" aria-checked="false" data-lang-option="en" lang="en"><span class="qcnav-settings-code" aria-hidden="true">EN</span><span>English</span><i class="qcnav-settings-check" data-lucide="check"></i></button>
          <button class="qcnav-account-item" type="button" role="radio" aria-checked="false" data-lang-option="id" lang="id"><span class="qcnav-settings-code" aria-hidden="true">ID</span><span>Bahasa Indonesia</span><i class="qcnav-settings-check" data-lucide="check"></i></button>
        </div>
      </section>
    </div>
    <div class="qcnav-notify">
      <button class="qcnav-icon-btn qcnav-notify-btn" id="qcnavNotifyBtn" type="button" aria-label="Notifications" data-i18n-attr="aria-label" aria-haspopup="true" aria-expanded="false" aria-controls="qcnavNotifyPanel"><i data-lucide="bell"></i><span class="qcnav-badge" data-notify-badge aria-hidden="true" hidden></span></button>
      <section class="qcnav-notify-panel" id="qcnavNotifyPanel" aria-label="Notifications" data-i18n-attr="aria-label" hidden>
        <h2 class="qcnav-notify-title" data-i18n>Notifications</h2>
        <div class="qcnav-notify-list" id="qcnavNotifyList" aria-live="polite"><p class="qcnav-notify-empty" data-i18n>Sign in to see notifications.</p></div>
      </section>
    </div>
    ${marketplaceCart}
    <div class="qcnav-account-menu">
      <button class="qcnav-account-btn" id="qcnavAccountBtn" type="button" aria-label="Account menu" aria-haspopup="true" aria-expanded="false" aria-controls="qcnavAccountPanel"><span class="qcnav-avatar" aria-hidden="true">U</span>${marketplacePage ? '<span class="mkt-user-name" data-account-button-name hidden></span><i data-lucide="chevron-down"></i>' : ""}</button>
      <section class="qcnav-account-panel" id="qcnavAccountPanel" aria-label="Account" data-i18n-attr="aria-label" hidden>
        <div class="qcnav-account-head" data-account-signed-in hidden>
          <span class="qcnav-account-avatar" data-account-avatar aria-hidden="true">U</span>
          <div class="qcnav-account-id">
            <p class="qcnav-account-name" data-account-name>Student</p>
            <p class="qcnav-account-email" data-account-email></p>
          </div>
          <span class="qcnav-account-plan" data-account-plan>Free</span>
        </div>
        <div class="qcnav-account-head" data-account-signed-out>
          <div class="qcnav-account-id"><p class="qcnav-account-name" data-i18n>You are not signed in</p><p class="qcnav-account-email" data-i18n>Sign in to manage your profile.</p></div>
        </div>
        <div class="qcnav-account-sep" role="presentation"></div>
        <a class="qcnav-account-item" href="profile.html" data-account-signed-in hidden><i data-lucide="user-round"></i><span data-i18n>Profile</span></a>
        ${marketplaceAccountLinks}
        <a class="qcnav-account-item" href="mailto:support@quickcheck.id"><i data-lucide="headset"></i><span data-i18n>Support</span></a>
        <div class="qcnav-account-sep" role="presentation"></div>
        <button class="qcnav-account-item" type="button" data-account-logout data-account-signed-in hidden><i data-lucide="log-out"></i><span data-i18n>Log out</span></button>
        <a class="qcnav-account-item" href="signup.html" data-account-signed-out><i data-lucide="log-in"></i><span data-i18n>Sign in</span></a>
      </section>
    </div>
  </div>
</header>
<div class="qcnav-scrim" id="qcnavScrim"></div>
<aside class="qcnav-sidebar${navRole === "student" ? " is-student" : ""}" id="qcnavSidebar" aria-label="${marketplacePage || navRole !== "student" ? "Quick Check navigation" : "TOEFL navigation"}" data-i18n-attr="aria-label">
  <div class="qcnav-sidebar-top">
    ${programSwitch}
    <span class="qcnav-label" id="qcnavSidebarLabel">${sidebarTitle(navRole)}</span>
    <button class="qcnav-collapse" id="qcnavCollapse" type="button" aria-label="Collapse sidebar" title="Collapse sidebar"><i data-lucide="panel-left-close"></i></button>
  </div>
  ${sidebarFor(navRole)}
</aside>
<div class="qcnav-quick" id="qcnavQuick">
  ${Object.entries(quickGroups).map(([g, grp]) => `<div class="qcnav-fan" data-group="${g}" role="menu" aria-label="${grp.label}" data-i18n-attr="aria-label">${grp.items.map((q, i) => {
    const a = (125 - 70 * i / (grp.items.length - 1)) * Math.PI / 180;
    const isMessages = q.href === "message.html";
    return `<a role="menuitem" href="${q.href}" tabindex="-1"${isMessages ? ` data-message-link="${q.label}"` : ""} style="--i:${i};--x:${Math.round(R * Math.cos(a))}px;--y:${-Math.round(R * Math.sin(a))}px"><i data-lucide="${q.icon}"></i><span data-i18n>${q.label}</span>${isMessages ? '<b class="qcnav-badge" data-message-badge aria-hidden="true" hidden></b>' : ""}</a>`;
  }).join("")}</div>`).join("")}
</div>
${dockFor(navRole)}</div>`;


  const doc = document;
  const body = doc.body;
  // Only pages that render this shell opt in to cross-document view transitions.
  window.addEventListener("pageswap", (event) => {
    const transition = event.viewTransition;
    if (!transition) return;
    transition.ready.catch(() => {});
    transition.updateCallbackDone.catch(() => {});
    const destination = event.activation?.entry?.url ? new URL(event.activation.entry.url) : null;
    const sameFolder = destination && destination.pathname.replace(/[^/]*$/, "") === location.pathname.replace(/[^/]*$/, "");
    const destPage = destination ? (destination.pathname.split("/").pop() || "index.html").toLowerCase() : "";
    if (!sameFolder || !(destPage in shellPages)) transition.skipTransition();
  });
  const collapsedKey = "qcnav-collapsed";
  const storedCollapsed = (() => { try { return localStorage.getItem(collapsedKey) === "1"; } catch { return false; } })();
  body.classList.add("qcnav");
  body.classList.toggle("qcnav-collapsed", storedCollapsed);
  body.dataset.qcRole = navRole;
  body.insertAdjacentHTML("afterbegin", html);

  ensureIcons();

  // The Monitor tab counts everything waiting for the admin; each page inside it has its own count.
  let developerAccess = false, waitingStops = [];
  const waiting = { application: 0, report: 0 };
  const paintWaiting = () => {
    const counts = { ...waiting, monitor: waiting.application + waiting.report };
    Object.entries(counts).forEach(([key, count]) => doc.querySelectorAll(`[data-${key}-badge]`).forEach((el) => {
      el.hidden = !count;
      el.textContent = count > 99 ? "99+" : count;
      const target = el.closest("a"), name = key === "monitor" ? tr("Monitor") : target.firstChild.textContent.trim();
      target.setAttribute("aria-label", name + (count ? `, ${count} waiting` : ""));
    }));
  };
  const watchWaiting = (isDeveloper) => {
    waitingStops.forEach((stop) => stop()); waitingStops = []; waiting.application = waiting.report = 0; paintWaiting();
    if (!isDeveloper) return;
    const problem = (error) => console.error("[Monitor] Could not count what is waiting:", error);
    const count = (key, total) => (rows) => { waiting[key] = total(rows); paintWaiting(); };
    import("./js/tutor-service.js?v=20261230-apply").then(({ watchTeacherApplications }) => {
      if (developerAccess) waitingStops.push(watchTeacherApplications(count("application", (rows) => Object.values(rows).filter((row) => row.status === "pending").length), problem));
    }).catch(problem);
    import("./js/community-reports.js?v=20261230-admin").then(({ watchOpenReports, groupReports }) => {
      if (developerAccess) waitingStops.push(watchOpenReports(count("report", (rows) => groupReports(rows).length), problem));
    }).catch(problem);
  };
  import("./js/developer-access.js").then(({ watchDeveloperAccess }) => {
    watchDeveloperAccess((isDeveloper) => {
      developerAccess = isDeveloper;
      doc.querySelectorAll("[data-developer-only]").forEach((el) => { el.hidden = !isDeveloper; });
      watchWaiting(isDeveloper);
    });
  }).catch((error) => {
    console.error("[DeveloperAccess] Could not check developer access:", error);
  });
  import("./js/account-menu.js?v=20261230-dash").then(({ initAccountMenu }) => initAccountMenu()).catch((error) => {
    console.error("[AccountMenu] Could not load account menu:", error);
  });
  const setCollapsed = (value, persist = false) => {
    body.classList.toggle("qcnav-collapsed", value);
    if (persist) { try { localStorage.setItem(collapsedKey, value ? "1" : "0"); } catch {} }
    const btn = doc.getElementById("qcnavCollapse");
    btn.innerHTML = `<i data-lucide="${value ? "panel-left-open" : "panel-left-close"}"></i>`;
    const label = tr(value ? "Expand sidebar" : "Collapse sidebar");
    btn.setAttribute("aria-label", label);
    btn.title = label;
    renderIcons();
  };

  const closeAll = () => {
    body.classList.remove("qcnav-menu-open", "qcnav-quick-open");
    delete body.dataset.quick;
    doc.getElementById("qcnavSidebar").classList.remove("open");
    doc.querySelectorAll(".qcnav-dock [data-tab]").forEach((b) => b.setAttribute("aria-expanded", "false"));
    doc.querySelectorAll(".qcnav-fan a").forEach((a) => { a.tabIndex = -1; });
  };
  const positionQuick = (group, trigger) => {
    const fan = doc.querySelector(`.qcnav-fan[data-group="${group}"]`);
    if (!fan || !trigger) return;

    const triggerRect = trigger.getBoundingClientRect();
    const anchorX = triggerRect.left + triggerRect.width / 2;
    fan.style.left = `${anchorX}px`;
    fan.querySelectorAll("a").forEach((link) => {
      const originalX = Number(link.dataset.offsetX || parseFloat(link.style.getPropertyValue("--x"))) || 0;
      link.dataset.offsetX = String(originalX);
      const minCenter = 44;
      const maxCenter = Math.max(minCenter, window.innerWidth - minCenter);
      const centerX = Math.min(maxCenter, Math.max(minCenter, anchorX + originalX));
      link.style.setProperty("--x", `${centerX - anchorX}px`);
    });
  };
  const toggleQuick = (group, trigger) => {
    const open = body.dataset.quick !== group;
    closeAll();
    if (!open) return;
    positionQuick(group, trigger);
    body.classList.add("qcnav-quick-open");
    body.dataset.quick = group;
    doc.querySelectorAll(".qcnav-dock [data-tab]").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.tab === group)));
    doc.querySelectorAll(`.qcnav-fan[data-group="${group}"] a`).forEach((a) => { a.tabIndex = 0; });
  };
  if (storedCollapsed) setCollapsed(true);
  doc.getElementById("qcnavCollapse").addEventListener("click", () => setCollapsed(!body.classList.contains("qcnav-collapsed"), true));
  doc.getElementById("qcnavMenuBtn").addEventListener("click", () => {
    const open = !doc.getElementById("qcnavSidebar").classList.contains("open");
    closeAll();
    doc.getElementById("qcnavSidebar").classList.toggle("open", open);
    body.classList.toggle("qcnav-menu-open", open);
  });
  doc.getElementById("qcnavScrim").addEventListener("click", closeAll);
  const program = doc.getElementById("qcnavProgram");
  doc.addEventListener("click", (e) => { if (!program.contains(e.target)) program.open = false; });
  program.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !program.open) return;
    program.open = false;
    program.querySelector("summary").focus();
  });
  // Notifications and Settings in the teacher sidebar open the same panels as the top bar.
  doc.getElementById("qcnavSidebar").addEventListener("click", (e) => {
    const opener = e.target.closest("[data-nav-open]");
    if (!opener) return;
    e.stopPropagation();
    const target = doc.getElementById(opener.dataset.navOpen);
    target.click();
    target.focus({ preventScroll: true });
  });
  const bindDock = () => {
    doc.querySelectorAll(".qcnav-dock [data-tab]").forEach((b) => b.addEventListener("click", () => toggleQuick(b.dataset.tab, b)));
    doc.getElementById("qcnavProfileBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      doc.getElementById("qcnavAccountBtn").click();
    });
  };
  bindDock();
  window.addEventListener("resize", () => {
    const group = body.dataset.quick;
    if (!group) return;
    const trigger = doc.querySelector(`.qcnav-dock [data-tab="${group}"]`);
    positionQuick(group, trigger);
  });
  const applyRole = (role) => {
    try { localStorage.setItem(roleKey, role); } catch {}
    if (role === navRole) return;
    navRole = role;
    body.dataset.qcRole = role;
    closeAll();
    const quickChrome = marketplacePage || role !== "student";
    doc.querySelector(".qcnav-brand").href = homeHref(role);
    doc.querySelector(".qcnav-links").innerHTML = topLinks(role);
    if (marketplacePage) {
      doc.getElementById("qcnavMarketplaceStudentSidebar").innerHTML = role === "admin" ? adminSidebar : studentSidebar + promoCard;
    } else {
      const sidebar = doc.getElementById("qcnavSidebar");
      const top = sidebar.querySelector(".qcnav-sidebar-top");
      while (top.nextSibling) top.nextSibling.remove();
      top.insertAdjacentHTML("afterend", sidebarFor(role));
      sidebar.setAttribute("aria-label", tr(quickChrome ? "Quick Check navigation" : "TOEFL navigation"));
    }
    doc.getElementById("qcnavSidebar").classList.toggle("is-student", role === "student");
    doc.getElementById("qcnavSidebarLabel").textContent = tr(sidebarTitle(role));
    doc.querySelector(".qcnav-dock").outerHTML = dockFor(role);
    bindDock();
    doc.querySelectorAll("[data-developer-only]").forEach((el) => { el.hidden = !developerAccess; });
    paintWaiting();
    renderIcons();
    window.dispatchEvent(new CustomEvent("qcnav:rolechange", { detail: { role } }));
  };
  import("./js/nav-role.js?v=20261230-admin").then(({ watchNavRole }) => watchNavRole(applyRole)).catch((error) => {
    console.error("[NavRole] Could not load account role:", error);
  });
  doc.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });

  const notifyBtn = doc.getElementById("qcnavNotifyBtn");
  const notifyPanel = doc.getElementById("qcnavNotifyPanel");
  const setNotifyOpen = (open, restoreFocus = false) => {
    if (notifyPanel.hidden === !open) return;
    notifyPanel.hidden = !open;
    notifyBtn.setAttribute("aria-expanded", String(open));
    if (open) window.dispatchEvent(new CustomEvent("toefl-notifications-opened"));
    if (!open && restoreFocus) notifyBtn.focus();
  };
  const accountBtn = doc.getElementById("qcnavAccountBtn");
  const accountPanel = doc.getElementById("qcnavAccountPanel");
  const setAccountOpen = (open, restoreFocus = false) => {
    if (accountPanel.hidden === !open) return;
    accountPanel.hidden = !open;
    accountBtn.setAttribute("aria-expanded", String(open));
    if (!open && restoreFocus) accountBtn.focus();
  };
  const settingsBtn = doc.getElementById("qcnavSettingsBtn");
  const settingsPanel = doc.getElementById("qcnavSettingsPanel");
  const setSettingsOpen = (open, restoreFocus = false) => {
    if (settingsPanel.hidden === !open) return;
    settingsPanel.hidden = !open;
    settingsBtn.setAttribute("aria-expanded", String(open));
    if (open) syncSettings();
    if (!open && restoreFocus) settingsBtn.focus();
  };
  const syncSettings = () => {
    const theme = prefs ? prefs.getTheme() : "light";
    const lang = prefs ? prefs.getLang() : "en";
    settingsPanel.querySelectorAll("[data-theme-option]").forEach((b) => {
      const on = b.dataset.themeOption === theme;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    settingsPanel.querySelectorAll("[data-lang-option]").forEach((b) => {
      const on = b.dataset.langOption === lang;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    });
  };
  syncSettings();
  settingsPanel.addEventListener("click", (e) => {
    const option = e.target.closest("[role='radio']");
    if (!option || !prefs) return;
    if (option.dataset.themeOption) prefs.setTheme(option.dataset.themeOption);
    if (option.dataset.langOption) prefs.setLang(option.dataset.langOption);
    syncSettings();
  });
  settingsPanel.addEventListener("keydown", (e) => {
    const option = e.target.closest("[role='radio']");
    if (!option) return;
    const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    if (!(e.key in keys) && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const items = [...option.parentElement.querySelectorAll("[role='radio']")];
    const i = items.indexOf(option);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + keys[e.key] + items.length) % items.length;
    items[next].focus();
    items[next].click();
  });
  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeAll();
    setNotifyOpen(false);
    setAccountOpen(false);
    setSettingsOpen(settingsPanel.hidden);
  });
  doc.addEventListener("click", (e) => {
    if (!settingsPanel.hidden && !e.target.closest(".qcnav-settings-menu")) setSettingsOpen(false);
  });
  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !settingsPanel.hidden) setSettingsOpen(false, true);
  });
  window.addEventListener("qc:themechange", syncSettings);
  window.addEventListener("qc:langchange", () => {
    syncSettings();
    const today = doc.querySelector("[data-qcnav-today]");
    if (today) today.textContent = formatToday();
    setCollapsed(body.classList.contains("qcnav-collapsed"));
  });

  accountBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeAll();
    setNotifyOpen(false);
    setSettingsOpen(false);
    setAccountOpen(accountPanel.hidden);
  });
  doc.addEventListener("click", (e) => {
    if (!accountPanel.hidden && !e.target.closest(".qcnav-account-menu")) setAccountOpen(false);
  });
  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !accountPanel.hidden) setAccountOpen(false, true);
  });
  notifyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeAll();
    setAccountOpen(false);
    setSettingsOpen(false);
    setNotifyOpen(notifyPanel.hidden);
  });
  doc.addEventListener("click", (e) => {
    if (!notifyPanel.hidden && !e.target.closest(".qcnav-notify")) setNotifyOpen(false);
  });
  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !notifyPanel.hidden) setNotifyOpen(false, true);
  });

})();
