// The feature cards' popup: a short video, the steps to do it yourself, and
// arrows to the next feature. The cards are generated from features.json; the
// videos come from scripts/demos. Without this script, the links play the
// video on its own. #demo-<id> in the address opens one straight away.
(() => {
  "use strict";

  const links = [...document.querySelectorAll(".see[data-demo]")];
  const dialog = document.createElement("dialog");
  if (!links.length || !dialog.showModal) return;

  dialog.className = "demo";
  dialog.setAttribute("aria-labelledby", "demo-title");
  dialog.innerHTML = `
    <button type="button" class="demo-x" aria-label="Close">×</button>
    <div class="demo-film">
      <video muted loop playsinline preload="none" width="960" height="960"></video>
      <button type="button" class="demo-play"><span aria-hidden="true"></span></button>
      <p class="demo-failed" hidden>This video couldn't be played here, but the steps tell you the same.</p>
    </div>
    <div class="demo-text">
      <h2 id="demo-title"></h2>
      <p class="demo-about"></p>
      <h3>How to use it</h3>
      <div class="demo-steps"></div>
      <div class="demo-nav">
        <button type="button" class="btn btn-ghost" data-go="-1"><span aria-hidden="true">←</span> Previous</button>
        <span class="demo-count"></span>
        <button type="button" class="btn btn-ghost" data-go="1">Next <span aria-hidden="true">→</span></button>
      </div>
    </div>`;
  document.body.append(dialog);

  const $ = (s) => dialog.querySelector(s);
  const video = $("video");
  const play = $(".demo-play");
  const calm = matchMedia("(prefers-reduced-motion: reduce)"); // then it waits for you to press play
  let at = 0;

  const paint = () => {
    dialog.classList.toggle("paused", video.paused);
    play.setAttribute("aria-label", video.paused ? "Play the video" : "Pause the video");
  };
  const start = () => video.play().catch(paint);
  const toggle = () => (video.paused ? start() : video.pause());
  const address = (hash) => history.replaceState(null, "", hash || location.pathname + location.search);

  function show(i) {
    at = (i + links.length) % links.length;
    const card = links[at].closest(".card");
    const id = links[at].dataset.demo;
    $("#demo-title").textContent = card.querySelector("h3").textContent;
    $(".demo-about").textContent = card.querySelector("p").textContent;
    const steps = card.querySelector(".how").cloneNode(true);
    steps.hidden = false;
    $(".demo-steps").replaceChildren(steps);
    $(".demo-count").textContent = `${at + 1} of ${links.length}`;
    $(".demo-failed").hidden = true;
    play.hidden = false;
    video.poster = `demos/${id}.jpg`;
    video.src = links[at].getAttribute("href");
    address(`#demo-${id}`);
    if (!dialog.open) {
      dialog.showModal();
      document.documentElement.classList.add("demo-open");
    }
    dialog.scrollTop = 0;
    $(".demo-text").scrollTop = 0;
    paint();
    if (!calm.matches) start();
  }

  dialog.addEventListener("close", () => {
    video.pause();
    video.removeAttribute("src");
    video.load(); // stops a download still going
    document.documentElement.classList.remove("demo-open");
    address("");
    links[at].focus({ preventScroll: true });
    links[at].closest(".card").scrollIntoView({ block: "nearest" });
  });
  dialog.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) show(at + Number(go.dataset.go));
    else if (e.target === dialog || e.target.closest(".demo-x")) dialog.close();
  });
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      show(at + (e.key === "ArrowRight" ? 1 : -1));
    }
  });
  play.addEventListener("click", toggle);
  for (const type of ["play", "pause"]) video.addEventListener(type, paint);
  video.addEventListener("error", () => {
    if (!video.hasAttribute("src")) return; // just closed
    play.hidden = true;
    $(".demo-failed").hidden = false;
  });

  links.forEach((link, i) =>
    link.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return; // a new tab, as asked
      e.preventDefault();
      show(i);
    })
  );
  const fromAddress = () => {
    const i = links.findIndex((l) => `#demo-${l.dataset.demo}` === location.hash);
    if (i >= 0) show(i);
  };
  addEventListener("hashchange", fromAddress);
  fromAddress();
})();
