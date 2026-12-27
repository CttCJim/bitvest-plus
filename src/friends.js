// Bitvest Plus: Friend online alerts, chosen per friend.
//
// Bitvest rebuilds #accepted_friends whenever the server sends the friend
// list: one row per friend whose class is its status (active, away, busy or
// offline), with the username on its action icons. We watch that list,
// remember each friend's last status, and alert when a watched friend goes
// from offline to online. An eye icon next to each friend's PM icon picks
// who is watched (that icon can be switched off under Settings).
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, onChange, el, switchRow, addRow, onStart } = B;

  define("friendAlerts", false); // master switch for the alerts
  define("friendEyes", true); // eye icons in the Friends list
  BVPlus.requires("friendAlerts", [["#accepted_friends", "the Friends list"]]);
  BVPlus.requires("friendEyes", [["#accepted_friends", "the Friends list"]]);
  define("friendWatch", []); // usernames to alert for

  const status = el("span", { className: "bvplus-status" });
  let root = null; // #accepted_friends
  let last = null; // Map lowercased name -> status, null until the first read
  const names = new Map(); // lowercased name -> name as Bitvest shows it

  // ------------------------------------------------------------- reading

  function readRows() {
    const now = new Map();
    names.clear();
    for (const row of root?.children ?? []) {
      const name = row.querySelector("[data-username]")?.dataset.username;
      if (!name) continue;
      const state = ["active", "away", "busy", "offline"].find((s) => row.classList.contains(s)) ?? row.className;
      now.set(name.toLowerCase(), state);
      names.set(name.toLowerCase(), name);
    }
    return now;
  }

  const isOnline = (state) => state && state !== "offline";

  function update() {
    const now = readRows();
    if (last && settings.friendAlerts) {
      for (const [key, state] of now) {
        const before = last.get(key);
        if (before === undefined || isOnline(before) || !isOnline(state)) continue;
        const name = names.get(key);
        if (!B.hasName("friendWatch", name)) continue;
        B.notify({
          key: `friend:${key}:${Math.floor(Date.now() / 120000)}`,
          slot: `friend:${key}`,
          title: `${name} is online`,
          message: state === "active" ? "Your friend just came online on Bitvest." : `Your friend is on Bitvest (${state}).`,
          feature: "Friend online alerts",
        });
      }
    }
    last = now;
    paintEyes();
    showStatus();
  }

  // ---------------------------------------------------------------- eyes

  function paintEye(eye, name) {
    const on = B.hasName("friendWatch", name);
    eye.classList.toggle("bvplus-eye-on", on);
    eye.replaceChildren(B.icon(on ? B.EYE_OPEN_SVG : B.EYE_CLOSED_SVG));
    let text = on
      ? `Watching ${name}: you'll get an alert when they come online. Click to stop.`
      : `Click to get an alert when ${name} comes online.`;
    if (!settings.friendAlerts) text += " (Friend online alerts are off in the Plus tab.)";
    B.hint(eye, text);
  }

  function paintEyes() {
    if (!root) return;
    for (const row of root.children) {
      const chat = row.querySelector('.actions [data-action="chat"]');
      const name = chat?.dataset.username;
      let eye = row.querySelector(".bvplus-eye");
      // Bitvest sizes the icons as thirds of the row; with our eye they share quarters.
      row.querySelector(".actions")?.classList.toggle("bvplus-has-eye", !!(settings.friendEyes && name));
      if (!settings.friendEyes || !name) {
        eye?.remove();
        continue;
      }
      if (!eye) {
        // Styled like the site's own icons; no data-action, and its click
        // stops here so Bitvest's friend-list handler never sees it.
        eye = el("div", { className: "action bvplus-eye" });
        eye.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          B.setName("friendWatch", name, !B.hasName("friendWatch", name));
        });
        chat.after(eye);
      }
      paintEye(eye, name);
    }
  }

  function showStatus() {
    if (!settings.friendAlerts) return status.replaceChildren();
    if (!root) return (status.textContent = "Friends list not found.");
    const n = settings.friendWatch.length;
    status.textContent = n
      ? `Watching ${n} friend${n === 1 ? "" : "s"}.`
      : "Not watching anyone yet: click the eye next to a friend in Friends.";
  }

  // ---------------------------------------------------------------- start

  onStart(() => {
    root = document.querySelector("#accepted_friends");
    if (root) {
      // The site replaces the rows wholesale; ignore our own eye changes.
      new MutationObserver((muts) => {
        const ours = (n) => n.nodeType === 1 && n.classList.contains("bvplus-eye");
        const relevant = muts.some(
          (m) =>
            !m.target.closest?.(".bvplus-eye") &&
            !(m.type === "attributes" && m.target.classList?.contains("actions")) &&
            !(m.type === "childList" && [...m.addedNodes, ...m.removedNodes].every(ours))
        );
        if (relevant) update();
      }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    }
    update();
  });

  onChange("friendWatch", () => {
    paintEyes();
    showStatus();
  });
  onChange("friendEyes", paintEyes);
  onChange("friendAlerts", () => {
    paintEyes();
    showStatus();
  });

  B.friends = {
    isFriend: (name) => names.has(name.toLowerCase()),
  };

  addRow("chat", () =>
    switchRow(
      "friendAlerts",
      "Friend online alerts",
      { short: "Know when a friend you watch comes online.", full: "Alert when a friend you're watching comes online. Click the eye next to a friend in Friends, or right-click them in chat." },
      status
    ),
    30
  );
  addRow("chat", () =>
    switchRow("friendEyes", "Eye icons in Friends list", "Click one to watch or unwatch a friend."),
    31
  );
})();
