import { renderStyle, renderEssay, renderQuestionIndex } from "./commentary.js";
import { esc, icon, badge, empty, button, href, meter } from "./ui.js";
import { getEntry, preference } from "./progressStore.js";

const modes = [
  ["learn", "Learn"],
  ["revision", "Revision"],
  ["style", "Literary style"],
  ["essay", "Essay practice"],
];
const sectionState = (s) => getEntry("sections", s.id);
export const sectionsFor = (c, id) =>
  c.sections
    .filter((s) => s.text_id === id)
    .sort((a, b) => a.number - b.number);
const textBadge = (text, sections) =>
  text.status === "draft"
    ? `<span class="badge draft">${sections.length ? "Draft content" : "Awaiting content"}</span>`
    : badge(text.status);
const done = (sections) =>
  sections.filter((s) => sectionState(s).completed).length;
function sectionStatus(s) {
  const p = sectionState(s);
  if (p.confidence === "difficult") return "difficult";
  if (p.completed) return "completed";
  return p.started || p.visitedAt ? "started" : "";
}
export function progressGrid(sections, active = "") {
  return `<div class="progress-grid">${sections
    .map((s) => {
      const status = sectionStatus(s);
      return href(
        esc(s.number),
        `read/${s.id}/learn`,
        `progress-tile ${status} ${active === s.id ? "active" : ""}`,
      ).replace(
        "<a ",
        `<a aria-label="${esc(s.title)}, ${esc(s.reference)}, ${status || "not started"}" title="${esc(s.reference)} · ${status || "Not started"}" `,
      );
    })
    .join("")}</div>`;
}
export const legend = () =>
  '<div class="legend"><span>Not started</span><span class="started">In progress</span><span class="completed">Learned</span><span class="difficult">Difficult</span></div>';
export function renderLiterature(c) {
  const count = done(c.sections);
  const recent = c.sections
    .filter((s) => sectionState(s).visitedAt)
    .sort((a, b) => String(sectionState(b).visitedAt).localeCompare(String(sectionState(a).visitedAt)))[0];
  const text = c.texts.find((t) => t.id === recent?.text_id);
  const list = preference("textView") === "list";
  const views = ["grid", "list"].map(view => button(
    icon(view, 17), "text-view",
    `data-value="${view}" aria-pressed="${list === (view === "list")}" aria-label="${view === "list" ? "List" : "Grid"} view"`,
    "icon-btn",
  )).join("");
  return `<div class="page-heading library-heading">
    <div><h1>Literature</h1><p>OCR A-level Classical Greek</p></div>
    <div class="collection-tools">
      <span class="overall"><span class="progress-ring" style="--percent:${100 * count / (c.sections.length || 1)}%" aria-hidden="true"></span>
        ${count} of ${c.sections.length} sections learned</span>
      <div class="view-switch" role="group" aria-label="Set text layout">${views}</div>
    </div>
  </div>
  ${recent && text ? href(`${icon("clock", 18)}<span><strong>Continue reading</strong> ${esc(text.title)} · ${esc(recent.reference)}</span>${icon("arrow", 17)}`, `read/${recent.id}/learn`, "resume-reading") : ""}
  <section class="text-grid${list ? " list-view" : ""}" aria-label="Set texts">
    ${c.texts.map(t => textCard(c, t)).join("")}
  </section>`;
}

// Only the four existing texts have artwork. Imported texts use the same layout without a plate.
function illustration(t) {
  return ["electra", "herodotus", "odyssey-22", "herodotus-8"].includes(t.id)
    ? '<span class="plate" aria-hidden="true"></span>' : "";
}
function textCard(c, t) {
  const sections = sectionsFor(c, t.id);
  const completed = done(sections);
  return `<a class="text-card" data-text="${esc(t.id)}" href="#/literature/${t.id}">
    ${illustration(t)}
    <div class="card-copy">
      <span class="card-author">${esc(t.author)} <span>·</span> ${esc(t.genre)}</span>
      <h2>${esc(t.title)}</h2>
      <span class="card-meta">${esc(t.scope)}</span> ${t.status !== "published" ? textBadge(t, sections) : ""}
    </div>
    <div class="card-progress">
      ${sections.length ? `<span>${completed} / ${sections.length} sections learned</span>${meter(completed, sections.length)}` : ""}
    </div>
    <span class="card-open">${icon("arrow", 19)}</span>
  </a>`;
}
export function renderText(c, id) {
  const t = c.texts.find((t) => t.id === id);
  if (!t) return empty("Text not found", "Choose a collection from Literature.");
  const sections = sectionsFor(c, id);
  const count = done(sections);
  const index = renderQuestionIndex(c, t, sections[0]);
  return `${href(`${icon("back", 16)} Literature`, "literature", "back-link")}
    <div class="book-heading" data-text="${esc(t.id)}">
      ${illustration(t)}
      <span class="card-author">${esc(t.author)} · ${esc(t.genre)}</span>
      <h1>${esc(t.title)}</h1>
      <span>${esc(t.scope)}</span> ${t.status !== "published" ? textBadge(t, sections) : ""}
    </div>
    ${t.description ? `<p>${esc(t.description)}</p>` : ""}
    ${sections.length ? `<div class="section-heading">
      <h2>Sections <span class="small muted">${count} of ${sections.length} learned</span></h2>
      ${index ? button("Question bank " + icon("down", 14), "question-bank", 'aria-controls="question-bank"', "text-link") : ""}
    </div>
    <div class="section-list">${sections.map(s => renderSectionCard(c, s)).join("")}</div>
    ${legend()}
    ${index ? `<section id="question-bank" tabindex="-1">${index}</section>` : ""}`
    : `<section class="panel">${empty("Content not yet available", "Greek passages, translations and study notes are awaiting import.")}</section>`}`;
}
function renderSectionCard(c, s) {
  const count = c.annotations.filter((a) => a.section_id === s.id).length;
  const questions = c.questions.some((q) => q.text_id === s.text_id &&
    (!q.section_ids?.length || q.section_ids.includes(s.id)));
  const status = sectionStatus(s);
  return `<div class="study-card">
    <a class="section-item" href="#/read/${s.id}/learn">
      <span class="progress-tile ${status}" aria-hidden="true">${esc(s.number)}</span>
      <span><strong>${esc(s.title)}</strong><span class="muted">${esc(s.reference)}</span>
      <span class="screen-reader">${status || "Not started"}</span></span>
      ${icon("chevron", 15)}
    </a>
    <div class="section-actions">
      ${href("Revise", `read/${s.id}/revision`)}
      ${count ? href(`${count} style ${count === 1 ? "point" : "points"}`, `read/${s.id}/style`) : ""}
      ${questions ? href("Essay practice", `read/${s.id}/essay`) : ""}
    </div>
  </div>`;
}
function bookmark(kind, id, label = "Bookmark") {
  const on = getEntry(kind, id).bookmarked;
  return button(
    icon("bookmark", 17),
    "bookmark",
    `data-kind="${kind}" data-id="${id}" aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="${Boolean(on)}"`,
    "icon-btn",
  );
}
export function confidence(kind, id) {
  const value = getEntry(kind, id).confidence;
  return `<div class="confidence"><span>Difficulty</span>${["easy", "medium", "difficult"].map((v) => button(v[0].toUpperCase() + v.slice(1), "confidence", `data-kind="${kind}" data-id="${id}" data-value="${v}" aria-pressed="${value === v}"`)).join("")}</div>`;
}
function greekLines(section) {
  let previous = "";
  return section.lines
    .map((line) => {
      const speaker =
        line.speaker && line.speaker !== previous
          ? `<div class="speaker">${esc(line.speaker)}</div>`
          : "";
      previous = line.speaker;
      return `${speaker}<div class="verse" id="line-${line.id}"><span class="number">${line.number}</span><span>${esc(line.text)}</span><button class="line-bookmark" data-action="bookmark" data-kind="lines" data-id="${section.id}:${line.id}" aria-label="Bookmark line ${line.number}" aria-pressed="${Boolean(getEntry("lines", `${section.id}:${line.id}`).bookmarked)}">${icon("bookmark", 13)}</button></div>`;
    })
    .join("");
}
function glosses(units) {
  return units
    .map(
      (u) =>
        `${u.glosses?.length ? `<details><summary>Vocabulary · ${esc(u.reference)}</summary><div><ul class="gloss-list">${u.glosses.map((v) => `<li><span lang="grc">${esc(v.greek)}</span> — ${esc(v.english)}</li>`).join("")}</ul></div></details>` : ""}${u.grammar_notes?.length ? `<details><summary>Grammar annotations · ${esc(u.reference)}</summary><div>${u.grammar_notes.map((n) => `<p>${esc(n.note)} ${href("Study topic", `grammar/${n.topic_id}`, "topic-link")}</p>`).join("")}</div></details>` : ""}`,
    )
    .join("");
}
export function renderReader(ctx, id, mode = "learn") {
  const c = ctx.c,
    s = c.sections.find((s) => s.id === id);
  if (!s)
    return empty(
      "Section not found",
      "This section may not have been imported yet.",
    );
  const t = c.texts.find((t) => t.id === s.text_id),
    sections = sectionsFor(c, t.id),
    index = sections.findIndex((x) => x.id === id),
    p = sectionState(s);
  if (!modes.some((m) => m[0] === mode)) mode = "learn";
  const jump = `<select id="section-jump" data-mode="${mode}" aria-label="Jump to section">
    ${sections.map((sec) => `<option value="${sec.id}" ${sec.id === s.id ? "selected" : ""}>${esc(sec.title)} · ${esc(sec.reference)}</option>`).join("")}
  </select>`;
  const tabs = modes.map(([key, label]) =>
    `<a href="#/read/${s.id}/${key}" class="mode-tab" ${mode === key ? 'aria-current="page"' : ""}>${label}</a>`
  ).join("");
  return `<div class="reader-workspace">
    ${href(`${icon("back", 16)} ${esc(t.author)} · ${esc(t.title)}`, `literature/${t.id}`, "back-link")}
    <div class="page-heading reader-heading">
      <div class="section-jump" title="Jump to section">
        <h1>${esc(s.title)} · ${esc(s.reference)} ${icon("down", 19)}</h1>
        ${jump}
      </div>
      <div class="control-group">
        ${bookmark("sections", s.id, "Bookmark section")}
        ${button(`${icon("check", 16)} ${p.completed ? "Learned" : "Mark as learned"}`, "complete", `data-kind="sections" data-id="${s.id}" aria-pressed="${Boolean(p.completed)}"`, "button " + (p.completed ? "primary" : ""))}
      </div>
    </div>
    <nav class="mode-tabs" aria-label="Revision modes">${tabs}</nav>
 ${s.status !== "published" ? `<div class="notice sample">${s.status === "sample" ? "Demonstration content · not verified educational material." : "Draft content · Awaiting human review."}</div>` : ""}
 ${mode === "learn" ? renderLearn(ctx, s) : mode === "revision" ? renderRecall(ctx, s) : mode === "style" ? renderStyle(c, s) : renderEssay(ctx, s)}
 <div class="reader-footer">${index ? href(`${icon("back", 14)} Previous`, `read/${sections[index - 1].id}/${mode}`, "button") : button(`${icon("back", 14)} Previous`, "noop", "disabled")}<span class="muted small">${index + 1} of ${sections.length}</span>${index < sections.length - 1 ? href(`Next section ${icon("arrow", 14)}`, `read/${sections[index + 1].id}/${mode}`, "button") : button(`Next section ${icon("arrow", 14)}`, "noop", "disabled")}</div></div>`;
}
function parallelVerses(s, ui, englishLabel) {
  if (ui.hideGreek && ui.hideEnglish)
    return '<div class="reading-card hidden-text">Greek and English are hidden</div>';
  const columns = ui.hideGreek || ui.hideEnglish ? " single" : "";
  const headings = `${ui.hideGreek ? "" : "<span>Original Greek</span>"}${ui.hideEnglish ? "" : `<span>${englishLabel}</span>`}`;
  const rows = s.units.map((u) => {
    const n = u.line_start;
    return `<section id="line-l${n}" class="verse-pair${columns}" aria-label="Line ${n}">
      <span class="verse-number">${n}</span>
      ${ui.hideGreek ? "" : `<div class="greek" lang="grc">${esc(u.greek) || "Greek awaiting import."}</div>`}
      ${ui.hideEnglish ? "" : `<div class="english">${esc(u.translation) || "Translation awaiting import."}</div>`}
      ${bookmark("units", `${s.id}:${u.id}`, `Bookmark line ${n}`)}
    </section>`;
  });
  return `<div class="reading-card"><div class="reading-labels verse-headings${columns}">${headings}</div>${rows.join("")}</div>`;
}
function parallelUnits(s, ui, englishLabel) {
  if (ui.hideGreek && ui.hideEnglish)
    return '<div class="reading-card hidden-text">Greek and English are hidden</div>';
  if (!s.units.length)
    return empty("Reading units awaiting import", "This section has no aligned reading units yet.");
  const columns = ui.hideGreek || ui.hideEnglish ? " single" : "";
  const rows = s.units.map(u => {
    const greek = s.lines?.length && s.alignment === "section"
      ? greekLines(s) : esc(u.greek) || "Greek awaiting import.";
    return `<section id="line-${u.id}" class="unit">
      <div class="unit-meta">
        <span>${esc(u.reference)}</span>${bookmark("units", `${s.id}:${u.id}`, "Bookmark reading unit")}
      </div>
      <div class="parallel${columns}">
        ${ui.hideGreek ? "" : `<div class="greek" lang="grc">${greek}</div>`}
        ${ui.hideEnglish ? "" : `<div class="english">${esc(u.translation) || "Translation awaiting import."}</div>`}
      </div>
    </section>`;
  });
  return `<div class="reading-card">
    <div class="reading-labels${columns}">
      ${ui.hideGreek ? "" : "<span>Original Greek</span>"}
      ${ui.hideEnglish ? "" : `<span>${englishLabel}</span>`}
    </div>${rows.join("")}
  </div>`;
}
function renderLearn(ctx, s) {
  const ui = ctx.reader;
  const englishLabel = s.translation_type === "literal" ? "Literal English" : "Supplied English translation";
  const verses = s.alignment === "line" && s.units.length &&
    s.units.every((u) => u.line_start && u.line_start === u.line_end);
  return `<div class="reader-toolbar"><div class="control-group">${button(`${icon("eye", 14)} ${ui.hideGreek ? "Show" : "Hide"} Greek`, "hide-greek", `aria-pressed="${Boolean(ui.hideGreek)}"`)}${button(`${icon("eye", 14)} ${ui.hideEnglish ? "Show" : "Hide"} English`, "hide-english", `aria-pressed="${Boolean(ui.hideEnglish)}"`)}</div><div class="control-group"><label for="greek-size">Greek size <input type="range" id="greek-size" min="18" max="34" step="1" value="${ctx.greekSize}" aria-label="Greek text size"></label></div></div>
 ${s.alignment_note || s.source_note ? `<details class="source-notes"><summary>Source and translation notes</summary>
   <div>${[s.alignment_note, s.source_note].filter(Boolean).map(note => `<p>${esc(note)}</p>`).join("")}</div>
 </details>` : ""}
 ${verses ? parallelVerses(s, ui, englishLabel) : parallelUnits(s, ui, englishLabel)}
 ${ctx.c.vocabulary.some(v=>v.section_id===s.id) ? href(`${icon("book",15)} Study vocabulary for this section`, `vocabulary?section=${s.id}`,"button section-vocab") : ""}
 ${glosses(s.units)}<div class="reader-toolbar">${confidence("sections", s.id)}${button(`${icon("copy", 14)} Copy section`, "copy-section", `data-id="${s.id}"`)}</div>`;
}
export function recallPrompts(ctx, s) {
  const scope = ctx.reader.scope || "section";
  const secs = scope === "section" ? [s] : sectionsFor(ctx.c, s.text_id);
  return secs
    .flatMap((sec) => sec.units.map((u) => ({ section: sec, unit: u })))
    .filter(({ section, unit }) => {
      if (scope !== "difficult") return true;
      const legacy = sectionState(section).legacy?.weakSentences || [];
      return (
        getEntry("units", `${section.id}:${unit.id}`).confidence ===
          "difficult" ||
        sectionState(section).confidence === "difficult" ||
        legacy.some((line) => unit.greek.includes(line))
      );
    });
}
function renderRecall(ctx, s) {
  const ui = ctx.reader,
    prompts = recallPrompts(ctx, s);
  ui.cursor = Math.max(0, Math.min(ui.cursor || 0, prompts.length - 1));
  const item = prompts[ui.cursor];
  const controls = `<div class="reader-toolbar"><label class="small muted" for="recall-scope">Practice scope <select id="recall-scope">${[
    ["section", "This section"],
    ["text", "Whole text"],
    ["difficult", "Difficult passages"],
  ]
    .map(
      ([v, l]) =>
        `<option value="${v}" ${(ui.scope || "section") === v ? "selected" : ""}>${l}</option>`,
    )
    .join(
      "",
    )}</select></label><span class="small muted">Self-assessment</span></div>`;
  if (!item)
    return (
      controls +
      `<div class="panel">${empty("Nothing to revisit here yet", "Mark a passage Difficult to add it to this practice bank.")} </div>`
    );
  const { section, unit } = item,
    key = `${section.id}:${unit.id}`,
    p = getEntry("units", key);
  return (
    controls +
    `<div class="panel recall-card"><div class="recall-counter"><span>${esc(unit.reference)}</span><span>Chunk ${ui.cursor + 1} / ${prompts.length}</span></div>${section.alignment === "section" ? '<p class="save-note">Section-sized recall: the supplied translation is not aligned to individual verses.</p>' : ""}<div class="greek" lang="grc">${esc(unit.greek)}</div><label for="recall-draft" class="label">Your translation or notes</label><textarea id="recall-draft" data-draft-kind="units" data-draft-id="${key}" placeholder="Recall the meaning before revealing the English…">${esc(p.draft)}</textarea><p class="save-note">Saved in this browser as you type.</p><div class="recall-actions">${button(`${icon("eye", 15)} ${ui.revealed ? "Hide" : "Reveal"} translation`, "reveal-recall", "", "button primary")}${bookmark("units", key, "Bookmark recall chunk")}</div>${ui.revealed ? `<div class="english">${esc(unit.translation) || "Translation awaiting import."}</div><div style="margin-top:20px">${confidence("units", key)}</div>` : ""}</div><div class="recall-actions">${button(`${icon("back", 14)} Previous chunk`, "prev-chunk", ui.cursor === 0 ? "disabled" : "")}${button(`${icon("copy", 14)} Copy for review`, "copy-recall")}${button(`Next chunk ${icon("arrow", 14)}`, "next-chunk", ui.cursor === prompts.length - 1 ? "disabled" : "")}</div>`
  );
}
