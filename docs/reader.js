const $ = (selector) => document.querySelector(selector);
const root = document.documentElement;
const chapters = [...document.querySelectorAll(".chapter")];
const tocLinks = [...document.querySelectorAll("#toc a")];
const search = $("#search");
const empty = $("#search-empty");
let fontSize = 17;
const updateFeedUrl = new URL("./update.json", window.location.href);

function setTheme(dark) {
  document.body.classList.toggle("dark", dark);
  $("#theme").textContent = dark ? "☼" : "◐";
  $("#theme").setAttribute("aria-label", dark ? "Use light reading theme" : "Use dark reading theme");
  try { localStorage.setItem("morrow-reader-theme", dark ? "dark" : "light"); } catch {}
}
try { setTheme(localStorage.getItem("morrow-reader-theme") === "dark"); } catch { setTheme(false); }
$("#theme").addEventListener("click", () => setTheme(!document.body.classList.contains("dark")));

function setFontSize(value) {
  fontSize = Math.max(15, Math.min(21, value));
  root.style.setProperty("--article-size", fontSize + "px");
}
$("#smaller").addEventListener("click", () => setFontSize(fontSize - 1));
$("#larger").addEventListener("click", () => setFontSize(fontSize + 1));

function updateProgress() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const progress = max > 0 ? Math.min(100, Math.max(0, window.scrollY / max * 100)) : 0;
  $("#progress").style.width = progress + "%";
}
window.addEventListener("scroll", updateProgress, { passive: true });
window.addEventListener("resize", updateProgress);
updateProgress();

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting).sort((a,b) => b.intersectionRatio-a.intersectionRatio)[0];
    if (!visible) return;
    tocLinks.forEach(link => link.classList.toggle("active", link.hash === "#" + visible.target.id));
  }, { rootMargin: "-18% 0px -65% 0px", threshold: [0, .15, .35, .6] });
  chapters.forEach(chapter => observer.observe(chapter));
}

function filterChapters(query) {
  const normalized = query.trim().toLowerCase();
  let visible = 0;
  chapters.forEach(chapter => {
    const match = !normalized || (chapter.innerText + " " + chapter.dataset.search).toLowerCase().includes(normalized);
    chapter.classList.toggle("filtered-out", !match);
    const link = tocLinks.find(item => item.hash === "#" + chapter.id);
    if (link) link.hidden = !match;
    if (match) visible++;
  });
  empty.hidden = visible !== 0 || !normalized;
}
search.addEventListener("input", () => filterChapters(search.value));
$("#copy-link").addEventListener("click", async () => {
  const active = tocLinks.find(link => link.classList.contains("active"));
  const url = new URL(active?.hash || "#top", window.location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    $("#copy-link").textContent = "✓";
    setTimeout(() => $("#copy-link").textContent = "↗", 1200);
  } catch { window.location.hash = active?.hash || "#top"; }
});
window.addEventListener("keydown", event => {
  if (event.key === "/" && !["INPUT","TEXTAREA"].includes(document.activeElement.tagName)) {
    event.preventDefault(); search.focus();
  }
  if (event.key === "Escape" && document.activeElement === search) {
    search.value = ""; filterChapters(""); search.blur();
  }
  if ((event.key === "+" || event.key === "=") && !["INPUT","TEXTAREA"].includes(document.activeElement.tagName)) setFontSize(fontSize + 1);
  if (event.key === "-" && !["INPUT","TEXTAREA"].includes(document.activeElement.tagName)) setFontSize(fontSize - 1);
});

const words = document.querySelector("#article").innerText.trim().split(/\s+/).length;
$("#reading-time").textContent = Math.max(1, Math.ceil(words / 220)) + " MIN READ";

async function loadRelease() {
  try {
    const response = await fetch(updateFeedUrl, { cache: "no-store" });
    if (!response.ok) throw new Error("Release feed unavailable");
    const release = await response.json();
    const version = release.versionName || "Morrow";
    const published = release.publishedAt ? new Date(release.publishedAt).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"}) : "Release feed active";
    $("#version").textContent = version;
    $("#published").textContent = "Published " + published;
    $("#release-card-version").textContent = version;
    $("#release-card-date").textContent = "Build " + release.versionCode + " · Published " + published;
    $("#apk-status").textContent = release.apkUrl ? "Available" : "Not published";
    $("#release-dot").style.background = release.status === "degraded" ? "#d88b68" : "#a8c59e";
    if (release.status === "degraded") {
      $("#service-status").textContent = "Degraded";
      $("#service-status").style.color = "#e7a080";
    } else {
      $("#service-status").textContent = "Feed operational";
    }
    if (release.apkUrl) {
      $("#download").href = release.apkUrl;
      $("#download").textContent = "Download Android build ↗";
      $("#release-download").href = release.apkUrl;
      $("#release-download").innerHTML = 'Download APK <span>↗</span>';
      $("#release-download").setAttribute("target","_blank");
      $("#release-download").setAttribute("rel","noreferrer");
    }
  } catch {
    $("#published").textContent = "Release feed is not published yet.";
    $("#apk-status").textContent = "Unavailable";
    $("#service-status").textContent = "Unknown";
    $("#release-card-date").textContent = "No successful build has published a release feed.";
  }
}
loadRelease();
setInterval(loadRelease, 120000);