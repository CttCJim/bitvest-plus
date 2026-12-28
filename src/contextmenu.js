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

  // Our items in the menu, in this order: { key, make }. Signed in, Bitvest
  // sends the menu empty and fills it from the server later, replacing all
  // that is in it, so ours are made again whenever they are gone.
  const makers = [];
  let nodes = [];
  B.menuItem = (key, make) => {
    makers.push({ key, make });
    onChange(key, fill);
  };
  const host = () => menu.querySelector(".context-content") ?? menu;
  function fill() {
    if (!menu) return;
    nodes.forEach((n) => n.remove());
    nodes = makers.filter((m) => settings[m.key]).map((m) => m.make(menu));
    host().append(...nodes);
    refresh();
  }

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
    item.replaceChildren(B.icon(watching ? B.EYE_CLOSED_SVG : B.EYE_OPEN_SVG), watching ? "Unwatch" : "Watch");
    B.hint(item, watching ? t.stop : t.tip);
  }

  B.menuItem("contextMenuItems", () => {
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
    return item;
  });

  onStart(() => {
    menu = document.querySelector(".contextMenu");
    if (!menu) return; // Bitvest changed its menu; nothing to add to
    fill();
    // The site opens the menu by setting display:block; label our item then.
    new MutationObserver(() => menu.style.display !== "none" && refresh()).observe(menu, {
      attributes: true,
      attributeFilter: ["style"],
    });
    new MutationObserver(() => {
      const box = host();
      if (nodes.some((n) => n.parentNode !== box)) fill();
    }).observe(menu, { childList: true, subtree: true });
  });

  addRow("chat", () =>
    switchRow(
      "contextMenuItems",
      "Right-click menu item",
      { short: "Adds Watch when you right-click a name in chat.", full: "Add Watch / Unwatch to the menu when you right-click a name in chat." }
    ),
    41
  );
})();
