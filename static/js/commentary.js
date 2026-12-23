import { esc, icon, badge, empty, button, href } from "./ui.js";
import { getEntry } from "./progressStore.js";

const groups = [
  ["passage", "Passage essays"],
  ["contextual", "Contextual essays"],
  ["short", "Short questions"],
  [undefined, "Other questions"],
];

const reviewLabel = (items) =>
  items.some((i) => i.review_status === "ai-reviewed")
    ? '<span class="small muted">AI-reviewed draft · Awaiting human review</span>'
    : "";
const statusBadge = (item) =>
  item.status === "published" || (item.status === "draft" && item.review_status === "ai-reviewed")
    ? "" : badge(item.status);

function groupQuestions(questions) {
  return groups.map(([kind, title]) => ({
    title, items: questions.filter((q) => q.kind === kind)
      .sort((a, b) => (a.line_start || 0) - (b.line_start || 0)),
  })).filter((g) => g.items.length);
}

const label = (q) => q.marks ? `${q.marks} marks` : "";
const sectionNames = (c, q) => {
  const sections = (q.section_ids || []).map((id) =>
    c.sections.find((s) => s.id === id)).filter(Boolean);
  if (!sections.length) return "";
  const noun = sections[0].alignment === "subsection" ? "Chapter" : "Section";
  return `${q.kind === "contextual" ? "Greek evidence in " : ""}${noun}${sections.length === 1 ? "" : "s"} ${sections.map((s) => s.number).join(", ")}`;
};

export function renderQuestionIndex(c, text, firstSection) {
  const questions = c.questions.filter((q) => q.text_id === text.id);
  if (!questions.length || !firstSection) return "";
  const lists = groupQuestions(questions).map(({ title, items }) =>
    `<details class="question-list"><summary>${title} (${items.length})</summary><div>
      ${items.map((q) => href(
        `<span class="small muted">${[label(q), q.reference, sectionNames(c, q)].filter(Boolean).map(esc).join(" · ")}${getEntry("questions", q.id).completed ? " · ✓ Completed" : ""}</span>
         ${statusBadge(q)}<strong>${esc(q.question)}</strong>`,
        `read/${q.section_ids?.[0] || firstSection.id}/essay?question=${q.id}`,
      )).join("")}
    </div></details>`).join("");
  return `<div class="section-heading study-heading"><h2>Question bank</h2>${reviewLabel(questions)}</div>${lists}`;
}

function disclosure(title, body) {
  return body ? `<details><summary>${title}</summary><div>${body}</div></details>` : "";
}

function paragraph(title, text) {
  return text ? `<p>${title ? `<strong>${title}</strong> ` : ""}${esc(text)}</p>` : "";
}

function quotation(e) {
  const ref = `${e.evidence_role === "context" ? "Compare " : ""}${esc(e.reference)}`;
  const note = e.reading_note ? `<p class="caveat">${esc(e.reading_note)}</p>` : "";
  return `<div class="evidence-row">${href(ref, `read/${e.section_id}/learn?line=${e.unit_id}`, "verse-link")}
    <span class="greek" lang="grc">${esc(e.quote)}</span></div>${note}`;
}

const qualification = (e) =>
  e.qualification ? `<p class="caveat">${esc(e.qualification).replaceAll("Stage 1", '<abbr title="Source text and translation notes">Stage 1</abbr>')}</p>` : "";

export function renderStyle(c, s) {
  const notes = c.annotations.filter((a) => a.section_id === s.id);
  if (!notes.length)
    return `<div class="panel">${empty("No literary annotations", "Literary annotations have not been supplied for this section.", "pen")}</div>`;

  const cards = notes.map((a) => {
    const quotes = a.evidence?.length
      ? a.evidence.map(quotation).join("")
      : `<blockquote class="greek" lang="grc">${esc(a.quote)}</blockquote>`;
    const related = c.questions.filter((q) => q.style_point_ids?.includes(a.id));
    const analysis = `<div class="study-prose">
      ${paragraph("Technique", a.operation)}
      ${paragraph("Effect", a.effect)}
      ${paragraph("Context", a.context)}
      ${paragraph("In an essay", a.exam_relevance)}
      ${a.confidence ? `<span class="small muted">${esc(a.confidence)}</span>` : ""}
      ${qualification(a)}
      ${a.themes?.length ? `<p class="small muted">${a.themes.map(esc).join(" · ")}</p>` : ""}
      ${related.map((q) => href(esc(q.title), `read/${!q.section_ids?.length || q.section_ids.includes(s.id) ? s.id : q.section_ids[0]}/essay?question=${q.id}`, "study-link")).join("")}
    </div>`;
    return `<article class="annotation" id="note-${a.id}" tabindex="-1">
      <div class="note-heading"><span>${esc(a.reference.replaceAll(";", "; "))}</span>
      <h3>${esc(a.technique)}</h3>${statusBadge(a)}</div>
      ${quotes}${disclosure("Reveal analysis", analysis)}
    </article>`;
  });
  return `<div class="section-heading study-heading"><h2>${notes.length} style ${notes.length === 1 ? "point" : "points"}</h2>${reviewLabel(notes)}</div>
    <div class="reading-card">${cards.join("")}</div>`;
}

export function questionVerses(c, q) {
  if (!q?.section_ids?.length) return [];
  const sections = c.sections.filter((s) => s.text_id === q.text_id && q.section_ids.includes(s.id));
  if (q.excerpt_units) {
    return q.excerpt_units.map((ref) => {
      const section = sections.find((s) => s.id === ref.section_id);
      const unit = section.units.find((u) => u.id === ref.unit_id);
      return { reference: unit.reference, greek: ref.through || unit.greek };
    });
  }
  if (!q.line_start || !q.line_end) return [];
  return sections
    .flatMap((s) => s.lines?.length ? s.lines.map((line) => ({
      line_start: line.number, line_end: line.number, greek: line.text, speaker: line.speaker,
    })) : s.units)
    .filter((u) => u.line_start >= q.line_start && u.line_end <= q.line_end)
    .sort((a, b) => a.line_start - b.line_start);
}

function passageRows(c, q) {
  let speaker = "";
  return questionVerses(c, q).map((u) => {
    const change = u.speaker && u.speaker !== speaker;
    speaker = u.speaker || speaker;
    return { label: u.line_start ?? u.reference, greek: u.greek, speaker: change ? speaker : "" };
  });
}

export function reviewSource(c, q, section) {
  const verses = passageRows(c, q);
  if (verses.length)
    return `${q.reference}\n\nGreek:\n${verses.map((v) => `${v.speaker ? v.speaker + "\n" : ""}${v.label}  ${v.greek}`).join("\n")}`;
  if (q?.kind === "contextual") return q.scope || q.reference;
  return `${section.reference}\n\nGreek:\n${section.greek}`;
}

function extract(c, q) {
  const verses = passageRows(c, q);
  if (!verses.length) return "";
  return disclosure(`Greek passage · ${esc(q.reference)}`, verses.map((u) =>
    `${u.speaker ? `<div class="speaker" lang="grc">${esc(u.speaker)}</div>` : ""}
    <div class="evidence-row${q.excerpt_units ? " prose-passage" : ""}"><span class="small muted">${esc(u.label)}</span>
      <span class="greek" lang="grc">${esc(u.greek)}</span></div>`).join(""));
}

function styleLinks(c, ids = []) {
  return ids.map((id) => {
    const a = c.annotations.find((note) => note.id === id);
    return a ? href(`${esc(a.reference)} · ${esc(a.technique)}`,
      `read/${a.section_id}/style?note=${a.id}`, "study-link") : "";
  }).join("");
}

function planEvidence(q, paragraph) {
  const evidence = (key) => (paragraph[key + "_evidence_ids"] || [])
    .map((id) => q[key + "_evidence"]?.find((e) => e.id === id)).filter(Boolean);
  const greek = evidence("greek").map((e) =>
    `<div>${quotation(e)}${paragraphText(e)}</div>`).join("");
  const english = evidence("english").map((e) =>
    `<div>${paragraphHeading(e)}${paragraphText(e)}${e.scope_note ? qualification({ qualification: e.scope_note }) : ""}</div>`).join("");
  const source = english && q.english_source ? `<p class="small muted">${esc(q.english_source)}</p>` : "";
  return disclosure("Greek evidence", greek) + disclosure("Wider reading", english + source);
}

function paragraphHeading(e) {
  const ref = e.used_reference || e.reference.replace(" (source card)", "");
  return paragraph(esc(ref), e.event_summary);
}

function paragraphText(e) {
  return paragraph("", e.analysis) + (e.confidence ? `<span class="small muted">${esc(e.confidence)}</span>` : "") + qualification(e);
}

function guidance(c, q) {
  const plan = q.suggested_plan;
  const model = plan ? `<div class="study-prose">
      ${paragraph("Thesis", plan.thesis)}
      ${plan.paragraphs.map((p, i) => `<section class="plan-point">
        <h3>${i + 1}. ${esc(p.focus)}</h3>${paragraph("", p.argument)}
        ${styleLinks(c, p.style_point_ids)}${planEvidence(q, p)}
      </section>`).join("")}
      ${paragraph("Counter-reading", plan.counter_reading)}
      ${paragraph("Conclusion", plan.conclusion)}
    </div>` : "";
  return [
    disclosure("Relevant quotations", (q.quotations || []).map((v) => `<p class="greek" lang="grc">${esc(v)}</p>`).join("")),
    disclosure("Related style points", styleLinks(c, q.style_point_ids)),
    q.points?.length ? disclosure(q.kind === "short" ? "Suggested answers" : "Suggested analytical points",
      `<ul class="study-prose">${q.points.map((v) => `<li>${esc(v)}</li>`).join("")}</ul>`) : "",
    disclosure("Suggested plan", model),
    disclosure("Model plan or guidance", paragraph("", q.guidance)),
    disclosure("Assessment guidance", paragraph("", q.assessment_note)),
  ].join("");
}

function selector(bank, q) {
  return `<label class="label" for="essay-question-select">Question bank</label>
    <select id="essay-question-select">${bank.map(({ title, items }) =>
      `<optgroup label="${title}">${items.map((item) =>
        `<option value="${item.id}" ${item === q ? "selected" : ""}>${getEntry("questions", item.id).completed ? "✓ " : ""}${esc([label(item), item.title].filter(Boolean).join(" · "))}</option>`
      ).join("")}</optgroup>`
    ).join("")}<option value="" ${!q ? "selected" : ""}>Personal plan and draft</option></select>`;
}

export function renderEssay(ctx, s) {
  const bank = groupQuestions(ctx.c.questions.filter((q) =>
    q.text_id === s.text_id && (!q.section_ids?.length || q.section_ids.includes(s.id))));
  const selected = ctx.reader.questionId;
  const q = selected === "" ? null :
    bank.flatMap((g) => g.items).find((q) => q.id === selected) || bank[0]?.items[0];
  const kind = q ? "questions" : "sections", id = q?.id || s.id;
  const saved = getEntry(kind, id);
  const fields = `data-draft-kind="${kind}" data-draft-id="${id}"`;
  const prompt = q ? `<section class="panel essay-prompt">
      <div class="row-meta">${statusBadge(q)}
        ${[label(q), q.reference, sectionNames(ctx.c, q)].filter(Boolean).map(esc).join(" · ")}</div>
      <h2>${esc(q.question)}</h2>${paragraph("", q.scope)}${reviewLabel([q])}
    </section>${extract(ctx.c, q)}${guidance(ctx.c, q)}` : "";
  return `${bank.length ? selector(bank, q) : '<div class="notice">No questions have been supplied for this section.</div>'}
    ${prompt}
    <div class="panel essay-workspace">
      <label class="label" for="essay-plan">Your plan</label>
      <textarea id="essay-plan" rows="4" ${fields} data-field="plan">${esc(saved.plan)}</textarea>
      <label class="label" for="essay-draft">Your response</label>
      <textarea id="essay-draft" rows="10" ${fields}>${esc(saved.draft)}</textarea>
      <p class="save-note">Saved automatically in this browser.</p>
      <div class="reader-toolbar">
        ${button(`${icon("copy", 14)} Copy for external review`, "copy-essay", `data-kind="${kind}" data-id="${id}" data-question="${q?.id || ""}"`)}
        ${q ? button(saved.completed ? "✓ Completed" : "Mark practice complete", "complete", `data-kind="questions" data-id="${id}" aria-pressed="${!!saved.completed}"`) : ""}
      </div>
    </div>`;
}
