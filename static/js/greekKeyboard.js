import { button, esc } from "./ui.js";

// In each group a new mark replaces the previous mark. Keep breathings before
// accents in decomposed Greek and the iota subscript last.
const groups = ["\u0313\u0314\u0308", "\u0301\u0300\u0342", "\u0345"];
const marks = [
  ["\u0313", "Smooth breathing", "ἀ"],
  ["\u0314", "Rough breathing", "ἁ"],
  ["\u0301", "Acute", "ά"],
  ["\u0300", "Grave", "ὰ"],
  ["\u0342", "Circumflex", "ᾶ"],
  ["\u0345", "Iota subscript", "ᾳ"],
  ["\u0308", "Diaeresis", "ϊ"],
];
const letters = "αβγδεζηθικλμνξοπρσςτυφχψω";
const controls = [["shift", "Α / α", "Upper case"], ["space", "Space", "Space"], ["erase", "⌫", "Backspace"]];
const key = (value, label, desc) => button(esc(label), "type-greek",
  `data-key="${esc(value)}"${desc ? ` title="${desc}" aria-label="${desc}"` : ""}${value === "shift" ? ' aria-pressed="false"' : ""}`, "greek-key");

export function greekKeyboard(target) {
  return `<details class="greek-keyboard" data-target="${esc(target)}">
    <summary>Greek keyboard</summary>
    <div><p class="small muted">Choose a letter, then add its marks. Tap a mark again to remove it.</p>
      <div class="letter-keys" lang="grc">${[...letters + ".,·;’"].map(ch=>key(ch,ch)).join("")}</div>
      <div class="mark-keys">${marks.map(([ch,name,sample])=>key(ch,sample,name)).join("")}</div>
      <div class="edit-keys">${controls.map(c=>key(...c)).join("")}</div>
    </div></details>`;
}

function lastCharacter(text) {
  // Include any trailing combining marks and preserve surrogate pairs when deleting.
  return text.match(/\P{M}\p{M}*$/u)?.[0] || text.slice(-1);
}

export function greekEdit(text, start, end, code, upper = false) {
  if (code === "erase") {
    if (start === end) start -= lastCharacter(text.slice(0,start)).length;
    return { start, end, value: "" };
  }
  const group = groups.find(g => g.includes(code));
  if (!group) {
    const value = code === "space" ? " " : upper ? code.toUpperCase() : code;
    return { start, end, value };
  }
  if (start === end) start -= lastCharacter(text.slice(0,start)).length;
  const decomposed = text.slice(start,end).normalize("NFD");
  if (!/^[αεηιουωρ]\p{M}*$/iu.test(decomposed)) return null;
  const base = decomposed[0].toLowerCase();
  if ((base === "ρ" && !"\u0313\u0314".includes(code)) ||
      (code === "\u0345" && !"αηω".includes(base)) ||
      (code === "\u0308" && !"ιυ".includes(base)) ||
      (code === "\u0342" && "εο".includes(base))) return null;
  const kept = groups.map(g => [...decomposed].find(mark => g.includes(mark)) || "");
  const slot = groups.indexOf(group);
  kept[slot] = kept[slot] === code ? "" : code;
  return { start, end, value: (decomposed[0] + kept.join("")).normalize("NFC") };
}

export function typeGreek(el) {
  const panel = el.closest(".greek-keyboard");
  const field = document.getElementById(panel.dataset.target);
  const shift = panel.querySelector('[data-key="shift"]');
  const upper = shift.getAttribute("aria-pressed") === "true";
  const code = el.dataset.key;
  if (code === "shift") {
    shift.setAttribute("aria-pressed", String(!upper));
    for (const key of panel.querySelectorAll(".letter-keys button")) {
      key.textContent = upper ? key.dataset.key : key.dataset.key.toUpperCase();
    }
    return;
  }
  const edit = greekEdit(field.value, field.selectionStart, field.selectionEnd, code, upper);
  if (!edit) throw Error("Place the cursor after one Greek letter that takes this mark.");
  field.setRangeText(edit.value, edit.start, edit.end, "end");
  field.dispatchEvent(new Event("input", {bubbles:true}));
  if (edit.end >= field.value.length-1) field.scrollTop = field.scrollHeight;
}
