// Bitvest Plus: a Watch / Unwatch item in Bitvest's right-click user menu in
// chat, to start or stop alerts for that user. Friends get online alerts; anyone else goes
// on the chat watch list. Can be switched off under Friends & chat.
//
// The site shows one shared .contextMenu, writing the username into its
// .title. Its own click handler (delegated on <body>) treats any unknown
// .item as a chat command, so our item stops its click from reaching it.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, onChange, el, switchRow, addRow, onStart } = B;

  define("contextMenuItems", true);
  BVPlus.requires("contextMenuItems", [[".contextMenu", "the right-click menu"]], { loggedIn: false });

  let menu = null;
  let item = null;

  const currentName = () => B.cleanName(menu?.querySelector(".title")?.textContent);

  // Which list a user belongs on: friends get online alerts, others chat watch.
  // Labels are short to fit the menu's fixed width; the tooltip says more.
  function target(name) {
    return B.friends?.isFriend(name)
      ? { key: "friendWatch", tip: `Alert me when ${name} comes online`, stop: `Stop online alerts for ${name}` }
      : { key: "chatWatch", tip: `Alert me when ${name} chats`, stop: `Stop chat alerts for ${name}` };
  }

  function refresh() {
    if (!item) return;
    const name = currentName();
    if (!name) return;
    const t = target(name);
    const watching = B.hasName(t.key, name);
    item.innerHTML = watching ? B.EYE_CLOSED_SVG : B.EYE_OPEN_SVG;
    item.append(watching ? "Unwatch" : "Watch");
    B.hint(item, watching ? t.stop : t.tip);
  }

  function add() {
    if (item || !menu) return;
    item = el("div", { className: "item bvplus-cm-item" });
    item.addEventListener("click", (e) => {
      e.stopPropagation(); // keep Bitvest's menu handler out of it
      const name = currentName();
      if (name) {
        const t = target(name);
        B.setName(t.key, name, !B.hasName(t.key, name));
      }
      menu.style.display = "none";
    });
    (menu.querySelector(".context-content") ?? menu).append(item);
    refresh();
  }

  function remove() {
    item?.remove();
    item = null;
  }

  const apply = () => (settings.contextMenuItems ? add() : remove());

  onStart(() => {
    menu = document.querySelector(".contextMenu");
    if (!menu) return; // Bitvest changed its menu; nothing to add to
    // The site opens the menu by setting display:block; label our item then.
    new MutationObserver(() => menu.style.display !== "none" && refresh()).observe(menu, {
      attributes: true,
      attributeFilter: ["style"],
    });
    apply();
  });
  onChange("contextMenuItems", apply);

  addRow("chat", () =>
    switchRow(
      "contextMenuItems",
      "Right-click menu item",
      { short: "Adds Watch when you right-click a name in chat.", full: "Add Watch / Unwatch to the menu when you right-click a name in chat." }
    ),
    41
  );
})();
