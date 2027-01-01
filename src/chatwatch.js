// Bitvest Plus: Chat watch. Alerts when chosen users (typically non-friends,
// say a promo host) chat in General, Family or the other public rooms.
//
// Each room is a .chat-section.chat-N with a .chat-container of .msg rows;
// a row's id is chat_<increasing id> and data-chat-author names the sender.
// We watch the containers for new rows only, skipping the backlog already on
// the page. The Inbox (room 3) is left to the PM alerts.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, onChange, el, switchRow, addRow, onStart } = B;

  const INBOX_ROOM = "3";

  define("chatWatchOn", false);
  BVPlus.requires("chatWatchOn", [
    [".chat-section .chat-container", "the chat"],
    [".channel[data-channel]", "the chat room tabs"],
  ], { loggedIn: false });
  define("chatWatch", []); // usernames to alert for

  // Word alerts (chatwords.js) hears about each new public message from here.
  const listeners = [];
  B.onChatLine = (fn) => listeners.push(fn);

  const status = el("span", { className: "bvplus-status" });
  const seen = new Set(); // message ids already handled
  const recentAuthors = new Set(); // for the add-name suggestions

  const msgId = (row) => Number(/^chat_(\d+)$/.exec(row.id || "")?.[1] || 0);

  function roomLabel(room) {
    const tab = document.querySelector(`.channel[data-channel="${room}"]`);
    return tab?.textContent.trim() || "chat";
  }

  // The message text without the time stamp and the author's name.
  function messageText(row) {
    const copy = row.cloneNode(true);
    copy.querySelectorAll(".chat-time, .pm-participants, a[href^='#user,']").forEach((n) => n.remove());
    return copy.textContent.replace(/^\s*:\s*/, "").trim();
  }

  function handle(row, room) {
    const id = msgId(row);
    if (!id || seen.has(id)) return;
    seen.add(id);
    const author = B.cleanName(row.dataset.chatAuthor);
    if (!author) return;
    recentAuthors.add(author);
    watched(row, room, id, author);
    if (listeners.length) listeners.forEach((fn) => fn({ id, author, text: messageText(row), room: roomLabel(room) }));
  }

  function watched(row, room, id, author) {
    if (!settings.chatWatchOn || !B.hasName("chatWatch", author)) return;
    const me = document.querySelector(".self-username")?.textContent.trim();
    if (me && author.toLowerCase() === me.toLowerCase()) return;
    B.notify({
      key: `chat:${id}`,
      slot: `chat:${author.toLowerCase()}`,
      title: `${author} in ${roomLabel(room)}`,
      message: messageText(row),
      feature: "Chat watch",
    });
  }

  function watchRooms() {
    for (const section of document.querySelectorAll(".chat-section")) {
      const room = /chat-(\d+)/.exec(section.className)?.[1];
      const container = section.querySelector(".chat-container");
      if (!room || room === INBOX_ROOM || !container) continue;
      // Backlog: mark as seen without alerting.
      for (const row of container.querySelectorAll(".msg")) {
        seen.add(msgId(row));
        recentAuthors.add(B.cleanName(row.dataset.chatAuthor));
      }
      new MutationObserver((muts) => {
        for (const m of muts)
          for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains("msg")) handle(n, room);
      }).observe(container, { childList: true });
    }
  }

  function showStatus() {
    if (!settings.chatWatchOn) return status.replaceChildren();
    const n = settings.chatWatch.length;
    status.textContent = n ? `Watching ${n} user${n === 1 ? "" : "s"}.` : "Nobody on your watch list yet.";
  }

  // ------------------------------------------------------- watch-list popup

  function openList() {
    const list = el("ul", { className: "bvplus-namelist" });
    const input = el("input", {
      type: "text",
      className: "side-input bvplus-name-input",
      placeholder: "Username",
      maxLength: 40,
    });
    const datalist = el("datalist", { id: "bvplus-chat-authors" });
    input.setAttribute("list", datalist.id);
    datalist.append(...[...recentAuthors].filter(Boolean).sort().map((n) => el("option", { value: n })));

    const addBtn = el("button", { type: "button", className: "side-input blue bvplus-name-add", textContent: "Add" });
    const add = () => {
      const name = B.cleanName(input.value);
      if (!name) return;
      B.setName("chatWatch", name, true);
      input.value = "";
      input.focus();
    };
    addBtn.addEventListener("click", add);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        add();
      }
    });

    const count = el("span", { className: "bvplus-card-sum" });
    const render = () => {
      count.textContent = B.howMany(settings.chatWatch.length, "player");
      list.replaceChildren(
        ...settings.chatWatch.map((name) => {
          const remove = B.hint(el("button", { type: "button", className: "bvplus-name-remove" }), `Stop watching ${name}`);
          remove.innerHTML = '<i class="icon-x"></i>';
          remove.addEventListener("click", () => B.setName("chatWatch", name, false));
          return el("li", {}, el("span", { textContent: name }), remove);
        })
      );
      if (!settings.chatWatch.length)
        list.append(el("li", { className: "bvplus-namelist-empty", textContent: "Nobody yet. Add a username below." }));
    };
    render();
    const unsubscribe = onChange("chatWatch", render);

    const body = el(
      "div",
      { className: "bvplus-watch-body" },
      el("p", {
        textContent:
          "You'll get a desktop alert when anyone on this list chats in a public room. You can also right-click a name in chat to add or remove it.",
      }),
      B.card({ name: "Watching", sum: count }, list, el("div", { className: "bvplus-name-row" }, input, addBtn, datalist))
    );
    B.modal({ title: "Chat watch list", body, okLabel: "Done", onClose: unsubscribe });
    input.focus();
  }

  // ---------------------------------------------------------------- start

  onStart(() => {
    watchRooms();
    showStatus();
  });
  onChange("chatWatch", showStatus);
  onChange("chatWatchOn", showStatus);

  B.chatWatch = { openList };

  addRow("chat", () => {
    const edit = el("button", { type: "button", className: "side-input blue input-sm bvplus-row-btn", textContent: "Edit watch list" });
    edit.addEventListener("click", (e) => {
      e.preventDefault(); // it sits inside the switch's label
      openList();
    });
    return switchRow(
      "chatWatchOn",
      "Chat watch",
      { short: "Know when someone on your watch list chats.", full: "Alert when someone on your watch list chats. Right-click a name in chat to add them." },
      status,
      edit
    );
  }, 40);
})();
