// Bitvest Plus: Word alerts. A desktop alert when a public chat message has one
// of your words in it, or your username. Whole words, in any case: "rain" isn't
// found in "train". chatwatch.js finds the new messages and hands them over.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, set, onChange, el, hint, switchRow, nest, addRow, modal } = B;

  define("chatWordsOn", false);
  define("chatWords", []);
  define("chatWordsName", true);
  B.requires("chatWordsOn", [[".chat-section .chat-container", "the chat"]], { loggedIn: false });

  const status = el("span", { className: "bvplus-status" });
  const me = () => document.querySelector(".self-username")?.textContent.trim() || "";
  const has = (text, word) => new RegExp(`(?<![\\p{L}\\p{N}_])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu").test(text);

  B.onChatLine(({ id, author, text, room }) => {
    if (!settings.chatWordsOn) return;
    const name = me();
    if (name && author.toLowerCase() === name.toLowerCase()) return;
    const word = settings.chatWords.find((w) => has(text, w));
    // RainBot's rains name you too, and have alerts of their own.
    const named = !word && settings.chatWordsName && name && has(text, name) && !(/^rainbot$/i.test(author) && settings.tipAlerts);
    if (!word && !named) return;
    B.notify({
      key: `chat:${id}`, // as Chat watch's, so a message alerts once
      slot: `chatword:${room}`,
      title: named ? `${author} mentioned you in ${room}` : `"${word}" in ${room}`,
      message: named ? text : `${author}: ${text}`,
      feature: "Word alerts",
    });
  });

  function showStatus() {
    const n = settings.chatWords.length;
    status.textContent = settings.chatWordsOn ? (n ? `Listening for ${n} word${n === 1 ? "" : "s"}.` : settings.chatWordsName ? "Listening for your username only." : "No words yet.") : "";
  }

  function openWords() {
    const list = el("ul", { className: "bvplus-namelist" });
    const input = el("input", { type: "text", className: "side-input bvplus-name-input", placeholder: "Word or phrase", maxLength: 40 });
    const addBtn = el("button", { type: "button", className: "side-input blue bvplus-name-add", textContent: "Add" });
    const add = () => {
      const word = input.value.replace(/\s+/g, " ").trim();
      if (!word) return;
      B.setName("chatWords", word, true);
      input.value = "";
      input.focus();
    };
    addBtn.addEventListener("click", add);
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      add();
    });
    const count = el("span", { className: "bvplus-card-sum" });
    const render = () => {
      count.textContent = B.howMany(settings.chatWords.length, "word");
      list.replaceChildren(
        ...settings.chatWords.map((word) => {
          const remove = hint(el("button", { type: "button", className: "bvplus-name-remove" }), `Remove "${word}"`);
          remove.innerHTML = '<i class="icon-x"></i>';
          remove.addEventListener("click", () => B.setName("chatWords", word, false));
          return el("li", {}, el("span", { textContent: word }), remove);
        })
      );
      if (!settings.chatWords.length) list.append(el("li", { className: "bvplus-namelist-empty", textContent: 'None yet. Try "trivia".' }));
    };
    render();
    const unsubscribe = onChange("chatWords", render);
    modal({
      title: "Word alerts",
      body: el(
        "div",
        { className: "bvplus-watch-body" },
        el("p", { textContent: "You'll get a desktop alert when a public chat message has one of these. Whole words only, in capitals or not." }),
        B.card({ name: "Listening for", sum: count }, list, el("div", { className: "bvplus-name-row" }, input, addBtn))
      ),
      okLabel: "Done",
      onClose: unsubscribe,
    });
    input.focus();
  }

  for (const k of ["chatWordsOn", "chatWords", "chatWordsName"]) onChange(k, showStatus);
  B.onStart(showStatus);

  addRow("chat", () => {
    const edit = el("button", { type: "button", className: "side-input blue input-sm bvplus-row-btn", textContent: "Edit words" });
    edit.addEventListener("click", (e) => {
      e.preventDefault();
      openWords();
    });
    return nest(
      "chatWordsOn",
      switchRow("chatWordsOn", "Word alerts", { short: "Know when chat says a word you pick, or your name.", full: 'A desktop alert when a public chat message has one of your words in it, such as "trivia", or your username.' }, status, edit),
      [switchRow("chatWordsName", "Your username", "Also when someone says your name.")]
    );
  }, 43);
})();
