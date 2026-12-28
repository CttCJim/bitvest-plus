// Bitvest Plus: feeds the toolbar dashboard (popup.html, opened by the Bitvest
// Plus button). Every so often this tab tells the background what Bitvest shows:
// quests and their timers, the faucet, unread PMs. It's kept in memory only
// (storage.session) until the browser closes. Times go as clock times, so the
// popup can count down by itself.
(() => {
  "use strict";

  const B = BVPlus;
  const { ext, settings, define, onChange, switchRow, addRow, onStart } = B;

  const KEY = "dashboard";
  const EVERY_MS = 15 * 1000;
  define(KEY, true);

  const text = (sel) => document.querySelector(sel)?.textContent.replace(/\s+/g, " ").trim() || "";
  const at = (sel) => {
    const m = /^(\d+):(\d{2})/.exec(text(sel));
    return m ? Date.now() + (Number(m[1]) * 60 + Number(m[2])) * 60000 : null;
  };

  function snapshot() {
    if (!document.body.classList.contains("logged-in")) return { at: Date.now(), loggedIn: false };
    const quests = B.questRows()
      .map((row) => {
        const n = /\bquest-(\d)\b/.exec(row.className)?.[1];
        const name = row.querySelector(`.quest-${n}-name`);
        const value = /([\d.,]+\s*[KMB]?)\s*\/\s*([\d.,]+\s*[KMB]?)/i.exec(row.querySelector(`.quest-${n}-value`)?.textContent || "");
        return {
          name: name ? [...name.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent).join("").trim() : "",
          value: value ? `${value[1].trim()} / ${value[2].trim()}` : "",
          done: row.classList.contains("complete"),
        };
      })
      .filter((q) => q.name && q.name !== "None");
    const todo = B.assist?.outlook();
    return {
      at: Date.now(),
      loggedIn: true,
      quests,
      finishBy: at(".quest-section .quest-time-remaining"),
      startBy: at(".quest-section .quest-time-break"),
      reward: text(".quest-full-reward"),
      chain: text(".quest-chain"),
      betting: todo?.ms ? B.assist.spellMs(todo.ms) : "",
      faucet: text(".faucet-available"),
      faucetSize: (/[\d.]+%/.exec(text(".faucet-next-full")) || [""])[0],
      pms: B.unreadPms?.() || 0,
    };
  }

  const send = () => {
    if (settings[KEY]) ext.runtime.sendMessage({ type: "dash", data: snapshot() }).catch(() => {});
  };

  let soon = 0;
  onStart(() => {
    setInterval(send, EVERY_MS);
    const section = document.querySelector(".quest-section");
    // Quest progress shows up within a couple of seconds, without a message for each change.
    if (section)
      new MutationObserver(() => {
        soon ||= setTimeout(() => {
          soon = 0;
          send();
        }, 2000);
      }).observe(section, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
    onChange(KEY, (on) => (on ? send() : ext.runtime.sendMessage({ type: "dash", data: null }).catch(() => {})));
    setTimeout(send, 3000);
  });

  addRow("general", () =>
    switchRow(KEY, "Toolbar dashboard", {
      short: "Click the Bitvest Plus button for a quick look.",
      full: "The Bitvest Plus button in your browser's toolbar opens a small dashboard: quest progress and time left, faucet, unread PMs and your session's profit or loss. It shows what your open Bitvest tab last showed.",
    })
  );
})();
