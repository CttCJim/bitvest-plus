// Bitvest Plus: Quest chain alarm. Warns, loudly, before the quest chain
// bonus is lost, whether or not Quest Auto-Start is on.
//
// Bitvest's rules (from its Start button): complete all five quests within
// 23 hours 59 minutes, and start a new set within 36 hours of the last.
// Its Daily Quests panel shows both clocks, kept current by its update poll:
// - "Remaining" (.quest-time-remaining, H:MM): time left to finish the set;
//   0:00 once it's over, which is also when a new set can be started.
// - "Break" (.quest-time-break, HH:MM): time left to start the next set.
// The quests themselves come from BVPlus.questRows() (core.js).
//
// So there are two ways to lose the chain, and we watch both:
// - quests still incomplete while Remaining runs low;
// - Remaining at 0:00 (next set not started) while Break runs low.
// When the time left drops under your warning time, then under 30 and 10
// minutes, you get an alert that shows even while Bitvest is in focus, with
// a sound (in one tab), and the Rewards tab glows red until it's resolved.
(() => {
  "use strict";

  const { ext, settings, define, onChange, el, switchRow, selectRow, nest, addRow, onStart, notify, playSound, playOnce, SOUNDS } =
    BVPlus;

  const KEY = "chainAlarm";
  const LAST_MARKS = [30, 10]; // minutes: warn again at these
  const POLL_MS = 30 * 1000;

  define(KEY, true);
  BVPlus.requires(KEY, [
    [".quest-section .quest-time-remaining", "the quest Remaining timer"],
    [".quest-section .quest-time-break", "the quest Break timer"],
    [BVPlus.QUEST_ROW, "the list of today's quests"],
  ]);
  define("chainAlarmLead", "120"); // minutes before the deadline
  define("chainAlarmBetting", true); // earlier, if the quests left need longer
  define("chainAlarmSound", "bell");

  const status = el("span", { className: "bvplus-status" });
  let timer = 0;
  let observer = null;
  let watched = null;

  function setStatus(text, kind = "") {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  // "H:MM" / "HH:MM" / "H:MM:SS" -> whole minutes, or null if unreadable.
  function minutes(node) {
    const m = /^(\d+):(\d{2})(?::\d{2})?$/.exec((node?.textContent || "").trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  function spell(mins) {
    if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"}`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h} hour${h === 1 ? "" : "s"}${m ? ` ${m} min` : ""}`;
  }

  // What could cost the chain right now: { kind, left (minutes), open }.
  function risk() {
    const section = document.querySelector(".quest-section");
    const remaining = minutes(section?.querySelector(".quest-time-remaining"));
    if (remaining === null) return null;
    if (remaining > 0) {
      const open = BVPlus.questRows().filter((r) => r.matches(".incomplete:not(.expired)")).length;
      return { kind: "finish", left: remaining, open };
    }
    const brk = minutes(section.querySelector(".quest-time-break"));
    return brk === null ? null : { kind: "start", left: brk, open: 0 };
  }

  BVPlus.questState = risk; // also read by questglow.js

  function chainText() {
    const c = document.querySelector(".quest-chain")?.textContent.trim();
    return c ? `your ${c}% chain bonus` : "your chain bonus";
  }

  function paintTab(on) {
    document.querySelector('.side-tabs .tab[data-tab="faucet"]')?.classList.toggle("bvplus-chain-risk", on);
  }

  async function alarm(r, stage, deadline, betting = 0) {
    // Each warning once per deadline, across tabs and page loads.
    const id = `${r.kind}:${deadline}`;
    const { chainAlarmSent = {} } = await ext.storage.local.get("chainAlarmSent");
    if ((chainAlarmSent.id === id ? chainAlarmSent.stage : 0) >= stage) return;
    await ext.storage.local.set({ chainAlarmSent: { id, stage } });

    const key = `chain:${id}:${stage}`;
    const message =
      r.kind === "start"
        ? `Start your next quests within ${spell(r.left)}, or you lose ${chainText()}.`
        : `${r.open} quest${r.open === 1 ? "" : "s"} left and ${spell(r.left)} to finish, or you lose ${chainText()}.${betting >= 10 ? ` They need ${BVPlus.assist.spellMs(betting * 60000)} of betting.` : ""}`;
    const sound = settings.chainAlarmSound;
    notify({ key, slot: "chain", title: "Quest chain at risk", message, urgent: true, feature: "Quest chain alarm", sound });
    playOnce(key, sound);
  }

  function check() {
    if (!settings[KEY]) {
      paintTab(false);
      setStatus("");
      return;
    }
    if (!document.body.classList.contains("logged-in")) {
      paintTab(false);
      setStatus("Log in to Bitvest to use this.");
      return;
    }
    watch();
    const r = risk();
    if (!r) {
      paintTab(false);
      setStatus("Waiting for the quest timers…");
      return;
    }

    // The first warning leaves room for the betting still to do: half as much
    // again as Quest assist's estimate, and 15 minutes to get to it.
    const betting = r.kind === "finish" && r.open && settings.chainAlarmBetting ? (BVPlus.assist?.outlook()?.ms || 0) / 60000 : 0;
    const lead = Math.max(Number(settings.chainAlarmLead) || 120, betting ? Math.min(23 * 60, Math.ceil(betting * 1.5) + 15) : 0);
    const marks = [lead, ...LAST_MARKS.filter((m) => m < lead)];
    const stage = r.kind === "finish" && r.open === 0 ? 0 : marks.filter((m) => r.left <= m).length;
    paintTab(stage > 0);

    if (stage === 0) {
      setStatus(
        r.kind === "finish"
          ? r.open
            ? `Chain safe. ${r.open} quest${r.open === 1 ? "" : "s"} left, ${spell(r.left)} to finish.`
            : `Chain safe. All quests done; the next set opens in ${spell(r.left)}.`
          : `Chain safe. Start your next quests within ${spell(r.left)}.`,
        "ok"
      );
      return;
    }
    setStatus(
      r.kind === "start"
        ? `Start your next quests within ${spell(r.left)}!`
        : `${r.open} quest${r.open === 1 ? "" : "s"} left, ${spell(r.left)} to finish!`,
      "error"
    );
    // The deadline as a clock time, to the quarter hour: the same deadline
    // reads the same in every tab and after a reload.
    const deadline = Math.round((Date.now() + r.left * 60000) / 900000);
    alarm(r, stage, deadline, betting).catch(() => {});
  }

  // Watch the quest panel; found again if Bitvest replaces it.
  function watch() {
    const section = document.querySelector(".quest-section");
    if (!section || (section === watched && observer)) return;
    observer?.disconnect();
    watched = section;
    observer = new MutationObserver(check);
    observer.observe(section, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  function apply() {
    clearInterval(timer);
    if (settings[KEY]) {
      timer = setInterval(check, POLL_MS);
    } else {
      observer?.disconnect();
      observer = watched = null;
    }
    check();
  }

  onStart(() => {
    apply();
    onChange(KEY, apply);
    onChange("chainAlarmLead", check);
    onChange("chainAlarmBetting", check);
    // Bitvest marks the page logged in a moment after it loads.
    new MutationObserver(() => settings[KEY] && check()).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  });

  addRow("quests", () => {
    const test = el("button", { type: "button", className: "bvplus-link-button", textContent: "Play it" });
    test.addEventListener("click", (e) => {
      e.preventDefault();
      playSound(settings.chainAlarmSound);
    });
    const soundRow = selectRow("chainAlarmSound", "Alarm sound", "Played with chain alarms, in one Bitvest tab.", SOUNDS);
    soundRow.querySelector(".bvplus-setting-text")?.append(test);
    const showTest = () => (test.hidden = settings.chainAlarmSound === "none");
    showTest();
    onChange("chainAlarmSound", showTest);
    return nest(
      KEY,
      switchRow(
        KEY,
        "Quest chain alarm",
        { short: "Warns before you lose your quest chain bonus.", full: "Warn before you lose your quest chain bonus: quests left unfinished, or the next set not started in time. Shows even while Bitvest is in focus." },
        status
      ),
      [
        () =>
          selectRow("chainAlarmLead", "Warn when under", { short: "And again at 30 and 10 minutes.", full: "First warning this long before the deadline; again at 30 and 10 minutes." }, [
            { value: "60", label: "1 hour" },
            { value: "120", label: "2 hours" },
            { value: "240", label: "4 hours" },
            { value: "480", label: "8 hours" },
          ]),
        () =>
          switchRow("chainAlarmBetting", "Earlier for long quests", {
            short: "Allows for the betting still to do.",
            full: "If the quests you have left need more betting time than that, warn sooner: by Quest assist's estimate, plus half as much again and 15 minutes.",
          }),
        soundRow,
      ]
    );
  }, 30);
})();
