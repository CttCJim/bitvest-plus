// Bitvest Plus: Player notes. A private note and a name colour for anyone: the
// colour shows on their name in chat, and the note when you point at it. Add
// one from the menu you get by right-clicking a name in chat, or from the
// panel. They stay on this computer; nobody else sees them.
//
// Names in chat are <b data-name="Name"> inside .chat-container; tips and the
// like carry a "[TIP] " prefix there.
(() => {
  "use strict";

  const B = BVPlus;
  const { settings, define, set, onChange, el, icon, hint, switchRow, addRow, onStart, modal } = B;

  define("playerNotesOn", true);
  define("playerNotes", {}); // lower-case name -> { name, note, color }
  B.requires("playerNotesOn", [[".chat-section .chat-container", "the chat"], [".contextMenu", "the right-click menu"]], { loggedIn: false });

  const MAX_NOTE = 300;
  // Readable on Bitvest's light and dark themes.
  const COLORS = [["", "None"], ["#e5484d", "Red"], ["#e2762b", "Orange"], ["#b8860b", "Gold"], ["#2f9e44", "Green"], ["#1c8fa8", "Teal"], ["#3b82f6", "Blue"], ["#a05bd6", "Purple"], ["#d6409f", "Pink"]];
  const NOTE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.2V21h3.8L18 9.8 14.2 6zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8L19 8.9z"/></svg>';

  const noteOf = (name) => settings.playerNotes[B.cleanName(name).toLowerCase()];

  function paintName(b) {
    const n = settings.playerNotesOn ? noteOf(b.dataset.name || "") : null;
    if (!n && !b.classList.contains("bvplus-noted")) return;
    b.classList.toggle("bvplus-noted", !!n);
    b.classList.toggle("bvplus-noted-text", !!n?.note);
    if (n?.color) b.style.setProperty("color", n.color, "important");
    else b.style.removeProperty("color");
    hint(b, n?.note || "");
  }
  const paintAll = (root = document) => root.querySelectorAll(".chat-container b[data-name]").forEach(paintName);

  function save(name, note, color) {
    const all = { ...settings.playerNotes };
    const key = name.toLowerCase();
    if (note || color) all[key] = { name, note, color };
    else delete all[key];
    set("playerNotes", all);
  }

  function openNote(name, onDone) {
    const old = noteOf(name) || { note: "", color: "" };
    const note = el("textarea", { className: "side-input bvplus-note-text", maxLength: MAX_NOTE, rows: 3, placeholder: "Your note", value: old.note });
    let color = old.color;
    const preview = el("b", { textContent: name });
    const swatches = COLORS.map(([value, label]) => {
      const b = el("button", { type: "button", className: "bvplus-swatch" });
      b.style.background = value || "transparent";
      b.dataset.color = value;
      b.setAttribute("aria-label", label);
      hint(b, label);
      b.addEventListener("click", () => {
        color = value;
        paint();
      });
      return b;
    });
    // Any other colour, from the browser's own picker. It keeps the last one
    // picked, so you can compare it with the rest.
    let own = COLORS.some(([value]) => value === color) ? "" : color;
    const picker = el("input", { type: "color", value: own || "#8a63ff" });
    picker.setAttribute("aria-label", "Custom colour");
    const custom = hint(el("label", { className: "bvplus-swatch bvplus-swatch-custom" }, picker), "Custom colour");
    const useOwn = () => {
      color = own;
      paint();
    };
    picker.addEventListener("input", () => {
      own = picker.value;
      useOwn();
    });
    picker.addEventListener("click", () => own && useOwn());
    const paint = () => {
      swatches.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.color === color)));
      custom.classList.toggle("bvplus-swatch-on", !!own && color === own);
      custom.style.background = own;
      preview.style.color = color;
    };
    paint();
    modal({
      title: "Player note",
      body: el(
        "div",
        { className: "bvplus-note" },
        B.card({ name: preview, sum: "Only you see this" }, note),
        B.card({ name: "Name colour in chat" }, el("div", { className: "bvplus-swatches" }, ...swatches, custom)),
        el("p", { className: "bvplus-assist-note", textContent: "Clear the note and colour to remove it. Notes stay on this computer." })
      ),
      okLabel: "Save",
      cancelLabel: "Cancel",
      onOk: () => save(name, note.value.trim(), color),
      onClose: () => onDone && setTimeout(onDone, 0),
    });
    note.focus();
  }

  function openList() {
    const list = el("ul", { className: "bvplus-namelist" });
    const input = el("input", { type: "text", className: "side-input bvplus-name-input", placeholder: "Username", maxLength: 40 });
    const add = el("button", { type: "button", className: "side-input blue bvplus-name-add", textContent: "Add" });
    const edit = (name) => {
      dialog.close();
      openNote(name, openList);
    };
    const go = () => {
      const name = B.cleanName(input.value);
      if (name) edit(name);
    };
    add.addEventListener("click", go);
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      go();
    });
    const all = Object.values(settings.playerNotes).sort((a, b) => a.name.localeCompare(b.name));
    list.append(
      ...all.map((n) => {
        const who = el("b", { textContent: n.name });
        who.style.color = n.color;
        const change = el("button", { type: "button", className: "bvplus-link-button", textContent: "Edit" });
        change.addEventListener("click", () => edit(n.name));
        return el("li", {}, el("span", { className: "bvplus-note-line" }, who, n.note ? ` ${n.note}` : ""), change);
      })
    );
    if (!all.length) list.append(el("li", { className: "bvplus-namelist-empty", textContent: "None yet. Right-click a name in chat, or add one below." }));
    const dialog = modal({ title: "Player notes", body: el("div", { className: "bvplus-watch-body" }, B.card({ name: "Your notes", sum: B.howMany(all.length, "player") }, list, el("div", { className: "bvplus-name-row" }, input, add))), okLabel: "Close" });
  }

  // Our item in Bitvest's right-click menu; see contextmenu.js on why its
  // click stops here.
  B.menuItem("playerNotesOn", (menu) => {
    const item = el("div", { className: "item bvplus-cm-item bvplus-cm-note" }, icon(NOTE_SVG), "Note");
    item.addEventListener("click", (e) => {
      e.stopPropagation();
      const name = B.cleanName(menu.querySelector(".title")?.textContent);
      menu.style.display = "none";
      if (name) openNote(name);
    });
    return item;
  });

  onStart(() => {
    for (const box of document.querySelectorAll(".chat-container"))
      new MutationObserver((muts) => {
        for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) n.querySelectorAll("b[data-name]").forEach(paintName);
      }).observe(box, { childList: true });
    onChange("playerNotes", () => paintAll());
    onChange("playerNotesOn", () => paintAll());
    paintAll();
  });

  addRow("chat", () => {
    const edit = el("button", { type: "button", className: "side-input blue input-sm bvplus-row-btn", textContent: "Edit notes" });
    edit.addEventListener("click", (e) => {
      e.preventDefault(); // it sits inside the switch's label
      openList();
    });
    return switchRow(
      "playerNotesOn",
      "Player notes",
      { short: "Your own note and name colour for anyone in chat.", full: "Right-click a name in chat and pick Note. The colour shows on their name, and the note when you point at it. Only you see them; they stay on this computer." },
      edit
    );
  }, 42);
})();
