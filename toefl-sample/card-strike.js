/**
 * card-strike.js
 * Renders the weekly "Daily Streak" cards (Mon-Sun) inside .wc-streak.
 * A strike is a completed study-plan section for that day; counts come from
 * getDayData() (defined by the dashboard page) so they stay in sync with the calendar.
 */
(() => {
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DAILY_GOAL = 3;

  function strikesFor(date) {
    if (typeof getDayData !== "function") return 0;
    try {
      const sections = getDayData(date.getFullYear(), date.getMonth(), date.getDate()).sections || {};
      return Object.values(sections).filter((section) => section && section.completed).length;
    } catch (_error) {
      return 0;
    }
  }

  function weekDates(today) {
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return DAYS.map((_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
  }

  function dayCard(date, index, today) {
    const count = strikesFor(date);
    const active = count > 0;
    const isToday = date.toDateString() === today.toDateString();
    const state = active ? "active" : "inactive";
    const status = active ? "Completed strikes today" : "No strike today";
    return `
      <div class="day-card-strike card-${state}${isToday ? " is-today" : ""}" data-count="${count}" aria-label="${DAYS[index]} ${date.getDate()} ${MONTHS[date.getMonth()]}: ${count} strikes"${isToday ? ' aria-current="date"' : ""}>
        <div class="day-text">${DAYS[index]}</div>
        <div class="date-text">${date.getDate()} ${MONTHS[date.getMonth()]}</div>
        <i class="ti ti-star-filled strike-star" aria-hidden="true"></i>
        <div class="strike-status" title="${status}">${active ? "Done" : "None"}</div>
      </div>`;
  }

  function render() {
    const grid = document.getElementById("strike-days");
    if (!grid) return;
    const today = new Date();
    grid.innerHTML = weekDates(today).map((date, i) => dayCard(date, i, today)).join("");
    const progress = document.getElementById("strike-progress");
    if (progress) progress.textContent = `${Math.min(strikesFor(today), DAILY_GOAL)} / ${DAILY_GOAL}`;
  }

  window.cardStrike = { render };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render, { once: true });
  else render();
})();
