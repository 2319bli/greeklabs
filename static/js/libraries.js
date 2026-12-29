import { greekKeyboard } from "./greekKeyboard.js";
import {
  esc,
  icon,
  badge,
  empty,
  button,
  href,
  options,
  normalise,
  meter,
} from "./ui.js";
import { allEntries, getEntry } from "./progressStore.js";
import { confidence } from "./literature.js";

export const routeFor = (kind, item) =>
  ({
    texts: `literature/${item.id}`,
    sections: `read/${item.id}/learn`,
    grammar: `grammar/${item.id}`,
    vocabulary: `vocabulary/${item.id}`,
    unseen: `unseen/${item.id}`,
    compositions: `composition/${item.id}`,
    annotations: `read/${item.section_id}/style?note=${item.id}`,
    questions: item.section_ids?.length
      ? `read/${item.section_ids[0]}/essay?question=${item.id}`
      : `literature/${item.text_id}`,
  })[kind];
export const topicLinks = (c, ids = []) =>
  ids
    .map((id) =>
      href(
        esc(c.grammar.find((g) => g.id === id)?.title || id),
        `grammar/${id}`,
        "topic-link",
      ),
    )
    .join("");
const statusMatches = (p, value) =>
  !value ||
  (value === "completed" && p.completed) ||
  (value === "started" &&
    (p.attempted || p.visitedAt || p.started) &&
    !p.completed) ||
  (value === "new" &&
    !p.completed &&
    !p.visitedAt &&
    !p.attempted &&
    !p.started);
export function filterItems(c, items, params, kind, activeId) {
  const query = normalise(params.get("q") || "").trim();
  const number = /^#?\d+$/.test(query) ? Number(query.replace("#", "")) : null;
  const bookmarkedSections = new Set(
    params.get("bookmarked")
      ? allEntries()
          .filter((entry) => entry.bookmarked && ["lines", "units"].includes(entry.kind))
          .map((entry) => entry.id.split(":")[0])
      : [],
  );
  const values = (value) =>
    Array.isArray(value)
      ? value.map(values).join(" ")
      : value && typeof value === "object"
        ? Object.values(value).map(values).join(" ")
        : String(value ?? "");
  return items.filter((item) => {
    const k = item._kind || kind,
      t = c.texts.find((t) => t.id === item.text_id),
      p = getEntry(k, item.id);
    const byNumber = number !== null && ["grammar", "unseen", "compositions", "sections"].includes(k);
    const searchable = query && !byNumber && normalise(
      values(item) +
        " " +
        (t ? `${t.title} ${t.author}` : "") +
        " " +
        (item.topic_ids || [])
          .map((id) => c.grammar.find((g) => g.id === id)?.title || id)
          .join(" "),
    );
    return (
      (byNumber ? (item.lesson ?? item.number) === number : !query || searchable.includes(query)) &&
      (!params.get("deck") || item.deck === params.get("deck")) &&
      (!params.get("category") || item.category === params.get("category")) &&
      (!params.get("format") || item.format === params.get("format")) &&
      (!params.get("section") || item.section_id === params.get("section")) &&
      (!params.get("difficulty") ||
        item.difficulty === params.get("difficulty")) &&
      (!params.get("author") ||
        (item.author || t?.author) === params.get("author")) &&
      (!params.get("genre") ||
        (item.genre || t?.genre) === params.get("genre")) &&
      (!params.get("topic") ||
        item.topic_ids?.includes(params.get("topic")) ||
        item.id === params.get("topic")) &&
      (!params.get("text") ||
        item.text_id === params.get("text") ||
        (k === "texts" && item.id === params.get("text"))) &&
      (!params.get("content") || item.status === params.get("content")) &&
      (item.id === activeId || (
        (!params.get("confidence") || p.confidence === params.get("confidence")) &&
        statusMatches(p, params.get("status")) &&
        (!params.get("bookmarked") || p.bookmarked || (k === "sections" && bookmarkedSections.has(item.id)))
      ))
    );
  });
}
function filters(
  c,
  items,
  params,
  {
    searchLabel = "Search title, number or Greek…",
    authors = false,
    texts = false,
    genres = false,
    difficulty = true,
    topics = true,
    categories = false,
    decks = false,
    formats = false,
  } = {},
) {
  const sel = (key, label, values) =>
    `<label>${label}<select id="filter-${key}" data-filter="${key}">${options(values, params.get(key), `All ${label.toLowerCase()}`)}</select></label>`;
  const authorList = [
    ...new Set(
      items
        .map((i) => i.author || c.texts.find((t) => t.id === i.text_id)?.author)
        .filter(Boolean),
    ),
  ].sort();
  const genreList = [
    ...new Set(
      items
        .map((i) => i.genre || c.texts.find((t) => t.id === i.text_id)?.genre)
        .filter(Boolean),
    ),
  ].sort();
  const distinct = key => [...new Set(items.map(i=>i[key]).filter(Boolean))];
  const count = ["deck", "category", "section", "confidence", "format", "text", "author", "genre", "difficulty", "topic", "status", "content", "bookmarked"]
    .filter(key => params.get(key)).length;
  return `<form class="filters" id="filters" role="search">
    <label class="search-field">
      <span class="screen-reader">Search</span>${icon("search", 18)}
      <input id="library-search" type="search" data-filter="q" value="${esc(params.get("q"))}" placeholder="${searchLabel}">
    </label>
    ${button(`${icon("filters", 16)} Filters${count ? " (" + count + ")" : ""}`, "filters",
      'aria-expanded="false" aria-controls="filter-fields"')}
    <div class="filter-fields" id="filter-fields" hidden>${
    categories && distinct("category").length ? sel("category","Categories",distinct("category")) : ""
  }${decks && distinct("deck").length ? sel("deck","Decks",distinct("deck")) : ""}
   ${decks && distinct("section_id").length ? sel("section","Passages",c.sections.filter(s=>items.some(w=>w.section_id===s.id))
      .map(s=>[s.id, (c.texts.find(t=>t.id===s.text_id)?.title||"")+" · "+s.reference])) : ""}
   ${formats ? sel("format","Formats",[["sentences","Sentences"],["continuous","Continuous prose"]]) : ""}
   ${sel("confidence","Ratings",["easy","medium","difficult"].map(s=>[s,s[0].toUpperCase()+s.slice(1)]))}
   ${texts
      ? sel(
          "text",
          "Set texts",
          c.texts.map((t) => [t.id, t.title]),
        )
      : ""
  }${authors ? sel("author", "Authors", authorList) : ""}${genres ? sel("genre", "Genres", genreList) : ""}${
    difficulty
      ? sel("difficulty", "Difficulties", [
          ["foundation", "Foundation"],
          ["developing", "Developing"],
          ["advanced", "Advanced"],
        ])
      : ""
  }${
    topics
      ? sel(
          "topic",
          "Grammar topics",
          studyItems(c.grammar,params).map((t) => [t.id, t.title]),
        )
      : ""
  }${sel("status", "Progress", [
    ["new", "Not started"],
    ["started", "In progress"],
    ["completed", "Completed"],
  ])}${sel("content", "Content states", [
    ["published", "Published"],
    ["draft", "Drafts and incomplete content"],
    ["sample", "Demonstrations"],
  ])}<label class="check-filter"><input id="filter-bookmarked" type="checkbox" data-filter="bookmarked" ${params.get("bookmarked") ? "checked" : ""}> Bookmarks</label><button type="button" class="filter-reset" data-action="reset-filters">Reset filters</button></div></form>`;
}
function pagination(items, params, size = 12) {
  const pages = Math.max(1, Math.ceil(items.length / size)),
    page = Math.min(pages, Math.max(1, Number(params.get("page")) || 1));
  return {
    items: items.slice((page - 1) * size, page * size),
    html:
      pages > 1
        ? `<nav class="pagination" aria-label="Results pages">${button(`${icon("back", 14)} Previous`, "page", `data-page="${page - 1}" ${page === 1 ? "disabled" : ""}`)}<span>Page ${page} of ${pages}</span>${button(`Next ${icon("arrow", 14)}`, "page", `data-page="${page + 1}" ${page === pages ? "disabled" : ""}`)}</nav>`
        : "",
  };
}
function sampleNotice() {
  return '<div class="notice sample">Demo entries are not verified educational material.</div>';
}
export function renderLibrary(ctx, kind) {
  const c = ctx.c,
    p = ctx.params,
    isUnseen = kind === "unseen",
    items = studyItems(c[kind],p).filter(i=>!p.get("content") || i.status===p.get("content"))
      .sort((a,b) => a.number - b.number),
    filtered = filterItems(c, items, p, kind),
    page = pagination(filtered, p),
    title = isUnseen ? "Unseen translation" : "Prose composition",
    completed = items.filter(i=>getEntry(kind,i.id).completed).length;
  return `<div class="page-heading"><div><h1>${title}</h1><p>${isUnseen ? "Greek to English" : "English to Greek · sentences and continuous prose"}</p></div><span class="tag">${icon(isUnseen ? "translate" : "pen", 14)} ${completed} / ${items.length} completed</span></div>${items.some((i) => i.status === "sample") ? sampleNotice() : items.some(i=>i.status==="draft") ? `<p class="review-note">${isUnseen && items.every(i=>i.origin==="composed") ? "Newly composed Greek · " : ""}Draft exercises awaiting human review</p>` : ""}
 ${filters(c, items, p, { authors: isUnseen, genres: isUnseen, formats: !isUnseen, searchLabel: isUnseen ? "Search passages or authors…" : "Search exercises…" })}<div class="results-heading"><span>${filtered.length} ${filtered.length === 1 ? "exercise" : "exercises"}${p.get("q") ? " matching your search" : ""}</span></div>${filtered.length ? `<div class="library-list">${page.items.map((item) => libraryRow(ctx, kind, item)).join("")}</div>${page.html}` : `<div class="panel">${empty("No exercises match", "Try a broader search or reset your filters.", isUnseen ? "translate" : "pen")}${button("Reset filters", "reset-filters")}</div>`}`;
}
function libraryRow(ctx, kind, item) {
  const p = getEntry(kind, item.id),
    query = ctx.params.toString();
  return `<div class="library-row"><span class="library-number">${String(item.number || "").padStart(2, "0")}</span><a href="#/${routeFor(kind, item)}${query ? "?" + esc(query) : ""}"><h3>${esc(item.title)}</h3><div class="row-meta">${badge(item.status)}<span>${esc(item.author || (item.format === "continuous" ? "Continuous prose" : "Sentence exercise"))}</span><span>·</span><span>${esc(item.difficulty)}</span>${p.completed ? "<span>· Completed ✓</span>" : p.attempted ? "<span>· Attempted</span>" : ""}</div></a><div class="row-tags">${
    item.topic_ids
      ?.slice(0, 1)
      .map(
        (id) =>
          `<span>${esc(ctx.c.grammar.find((t) => t.id === id)?.title)}</span>`,
      )
      .join("") || ""
  }${item.genre ? `<span class="badge">${esc(item.genre)}</span>` : ""}</div>${button(icon("bookmark", 16), "bookmark", `data-kind="${kind}" data-id="${item.id}" aria-label="Bookmark ${esc(item.title)}" aria-pressed="${Boolean(p.bookmarked)}"`, "icon-btn")}</div>`;
}
export function renderExercise(ctx, kind, id) {
  const c = ctx.c,
    item = c[kind].find((i) => i.id === id);
  if (!item)
    return empty(
      "Exercise not found",
      "Return to the library and choose another exercise.",
    );
  const p = getEntry(kind, id),
    isUnseen = kind === "unseen",
    route = isUnseen ? "unseen" : "composition",
    collection = item.status === "sample" ? c[kind].filter(i=>i.status==="sample") : studyItems(c[kind],ctx.params),
    siblings = filterItems(c, collection, ctx.params, kind, id).sort((a,b) => a.number - b.number),
    index = siblings.findIndex((i) => i.id === id),
    query = ctx.params.toString(),
    suffix = query ? "?" + esc(query) : "";
  const vocabulary = isUnseen ? item.glosses : item.vocabulary,
    model = isUnseen ? item.translation : item.model_greek;
  return `<div class="page-heading practice-header"><div><div class="eyebrow">${href(isUnseen ? "Unseen translation" : "Prose composition", route + suffix)} / Exercise ${String(item.number).padStart(2, "0")}</div><h1>${esc(item.title)}</h1><p>${isUnseen ? esc(item.author) + " · " + esc(item.genre) : item.format === "continuous" ? "Continuous prose" : "Sentence exercise"}</p></div>${badge(item.status)}</div>${item.status === "sample" ? sampleNotice() : item.status === "draft" ? '<div class="notice">Draft exercise · Awaiting human review.</div>' : ""}
 <div class="practice-layout"><div><div class="panel"><div class="section-heading" style="margin-top:0"><h2>${isUnseen ? "The Greek passage" : "English to translate"}</h2>${button(icon("bookmark", 16), "bookmark", `data-kind="${kind}" data-id="${id}" aria-label="Bookmark exercise" aria-pressed="${Boolean(p.bookmarked)}"`, "icon-btn")}</div>${(isUnseen ? item.greek : item.english) ? `<div class="${isUnseen ? "greek" : "english"}" ${isUnseen ? 'lang="grc"' : ""}>${esc(isUnseen ? item.greek : item.english)}</div>` : empty("Passage awaiting import", "The source passage and model answer have not been supplied.", isUnseen ? "translate" : "pen")}
 ${vocabulary?.length ? `<details><summary>${isUnseen ? "Vocabulary & glosses" : "Vocabulary assistance"}</summary><div><ul class="gloss-list">${vocabulary.map((v) => `<li><span lang="grc">${esc(v.greek)}</span> — ${esc(v.english)}</li>`).join("")}</ul></div></details>` : ""}${item.hints?.length ? `<details><summary>${isUnseen ? "Hints" : "Syntax hints"}</summary><div><ul>${item.hints.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></div></details>` : ""}</div>
 <div class="panel"><label class="label" for="exercise-draft" style="margin-top:0">Your ${isUnseen ? "translation" : "Greek answer"}</label><textarea id="exercise-draft" ${isUnseen ? "" : 'lang="grc"'} data-draft-kind="${kind}" data-draft-id="${id}" placeholder="${isUnseen ? "Write your translation here…" : "Compose your Greek here…"}" rows="6">${esc(p.draft)}</textarea>${isUnseen ? "" : greekKeyboard("exercise-draft")}<p class="save-note">Saved automatically in this browser.</p><details><summary>${isUnseen ? "Reveal model translation" : "Reveal model Greek"}</summary><div class="${isUnseen ? "english" : "greek"}" ${isUnseen ? "" : 'lang="grc"'}>${esc(model) || "Model answer awaiting import."}</div></details>${item.alternatives?.length ? `<details><summary>Alternative wording</summary><div>${item.alternatives.map((a) => `<p class="greek" lang="grc">${esc(a)}</p>`).join("")}</div></details>` : ""}${item.notes ? `<details><summary>Explanatory notes</summary><div class="prose">${esc(item.notes)}</div></details>` : ""}<div class="reader-toolbar">${button(`${icon("copy", 14)} Copy for review`, "copy-exercise", `data-kind="${kind}" data-id="${id}"`)}${button(`${icon("check", 14)} ${p.completed ? "Completed" : "Mark complete"}`, "complete", `data-kind="${kind}" data-id="${id}" aria-pressed="${Boolean(p.completed)}"`, "button " + (p.completed ? "primary" : ""))}</div>${confidence(kind, id)}</div>
 <nav class="reader-footer" aria-label="Exercise navigation">${index > 0 ? href(`${icon("back", 14)} Previous`, `${route}/${siblings[index - 1].id}${suffix}`, "button") : button("Previous", "noop", "disabled")}${href("Back to library", route + suffix, "text-link")}${index >= 0 && index < siblings.length - 1 ? href(`Next ${icon("arrow", 14)}`, `${route}/${siblings[index + 1].id}${suffix}`, "button") : button("Next", "noop", "disabled")}</nav></div>
 <aside class="practice-aside"><div class="panel"><h3>About this exercise</h3><dl class="facts"><div class="fact"><dt>Difficulty</dt><dd>${esc(item.difficulty)}</dd></div><div class="fact"><dt>${isUnseen ? "Text type" : "Exercise type"}</dt><dd>${isUnseen ? esc({ original: "Original ancient text", adapted: "Adapted text", composed: "Newly composed Greek" }[item.origin]) : item.format === "continuous" ? "Continuous prose" : "Short sentences"}</dd></div>${item.source ? `<div class="fact"><dt>Attribution / source</dt><dd>${esc(item.source)}</dd></div>` : ""}<div class="fact"><dt>Grammatical focus</dt><dd>${topicLinks(c, item.topic_ids) || "Topics awaiting import"}</dd></div></dl></div><div class="panel"><h3>Your practice</h3><p class="small muted" data-attempt-status>${p.completed ? "Completed" : p.attempted ? "Attempt recorded" : "Not attempted"}</p>${button(p.attempted ? "Attempt recorded ✓" : "Mark as attempted", "attempt", `data-kind="${kind}" data-id="${id}"`)}<p class="small muted" style="margin:12px 0 0">${item.status === "sample" ? "Demo activity is excluded from study totals." : "Use confidence to decide what to revisit."}</p></div></aside></div>`;
}
// Keep existing demo links and backups usable without mixing previews into the lessons.
function studyItems(items, params) {
  return params.get("content") === "sample" || items.every(i => i.status === "sample")
    ? items : items.filter(i => i.status !== "sample");
}
const numbered = n => String(n).padStart(2, "0");
const byLesson = (a, b) => (a.lesson || Infinity) - (b.lesson || Infinity);
const queryFor = params => params.size ? "?" + esc(params.toString()) : "";
function setParam(params, key, value) {
  const copy = new URLSearchParams(params);
  if (value) copy.set(key, value);
  else copy.delete(key);
  return queryFor(copy);
}
function lessonRow(g) {
  const saved = getEntry("grammar", g.id);
  const status = saved.completed ? "Studied" : saved.visitedAt || saved.started ? "In progress" : "";
  return `<a href="#/grammar/${g.id}" class="lesson-row">
    <span class="lesson-number${saved.completed ? " learned" : ""}">${saved.completed ? icon("check",16) : g.lesson ? numbered(g.lesson) : icon("book",16)}</span>
    <span>${esc(g.title)}${status ? `<small>${status}</small>` : ""}</span>
    ${saved.bookmarked ? icon("bookmark", 15) : ""}
    ${g.status !== "draft" ? badge(g.status) : ""}
    ${icon("chevron",14)}
  </a>`;
}
export function renderLanguage(ctx) {
  const {c, params} = ctx;
  const lessons = studyItems(c.grammar, params).slice().sort(byLesson);
  const shown = filterItems(c, lessons, params, "grammar");
  const groups = new Map();
  for (const g of shown) {
    if (!groups.has(g.category)) groups.set(g.category, []);
    groups.get(g.category).push(g);
  }
  const all = c.grammar.filter(g => g.status !== "sample").sort(byLesson);
  const studied = all.filter(g => getEntry("grammar",g.id).completed).length;
  const recent = all.filter(g => getEntry("grammar",g.id).visitedAt && !getEntry("grammar",g.id).completed)
    .sort((a,b) => String(getEntry("grammar",b.id).visitedAt).localeCompare(String(getEntry("grammar",a.id).visitedAt)))[0];
  const next = recent || all.find(g => !getEntry("grammar",g.id).completed) || all[0];
  const words = c.vocabulary.filter(w => w.status !== "sample");
  const known = words.filter(w => getEntry("vocabulary",w.id).completed).length;
  return `<div class="page-heading"><h1>Language</h1>
      ${all.some(g=>g.status==="draft") ? '<span class="review-note">Draft lessons · Awaiting human review</span>' : ""}
    </div>
    <div class="course-overview">
      ${next ? `<a class="course-next" href="#/grammar/${next.id}">
        <div class="card-author">${recent ? "Continue" : studied === all.length ? "Review" : "Next lesson"} ${next.lesson ? "· "+numbered(next.lesson) : ""}</div>
        <h2>${esc(next.title)}</h2>
        <div class="study-progress">${meter(studied,all.length)}<span>${studied} / ${all.length} studied</span></div>
        <span class="card-open">${icon("arrow",19)}</span>
      </a>` : ""}
      <a class="course-words" href="#/vocabulary">
        <div class="card-author">${words.length} cards</div>
        <h2>Vocabulary</h2>
        <div class="study-progress">${meter(known,words.length)}<span>${known} learned</span></div>
        <span class="card-open">${icon("arrow",19)}</span>
      </a>
    </div>
    <div class="section-heading"><h2>Grammar</h2><span class="muted">${shown.length} ${shown.length===1?"topic":"topics"}</span></div>
    ${filters(c, lessons, params, {topics:false, categories:true, searchLabel:"Search topics and examples…"})}
    ${shown.length ? `<div class="syllabus">${[...groups].map(([category, items]) =>
      `<section><h3>${esc(category)}</h3>${items.map(lessonRow).join("")}</section>`).join("")}</div>` :
        empty("No matching topics", "Try another search or reset your filters.", "language")+button("Reset filters","reset-filters")}
  `;
}
function grammarPractice(c,g) {
  const links = [["unseen","Unseen translation"], ["compositions","Prose composition"], ["vocabulary","Vocabulary"]]
    .map(([kind,label]) => {
      const count = c[kind].filter(i => i.status!=="sample" && i.topic_ids?.includes(g.id)).length;
      return count ? href(`${label} (${count}) ${icon("arrow",14)}`, `${kind==="compositions"?"composition":kind}?topic=${g.id}`, "study-link") : "";
    }).join("");
  const notes = c.sections.flatMap(s => s.units.flatMap(u => (u.grammar_notes||[])
    .filter(n=>n.topic_id===g.id)
    .map(n => `<p>${href(esc(u.reference),`read/${s.id}/learn?line=${u.id}`,"text-link")} · ${esc(n.note)}</p>`)));
  return `${links ? `<section class="panel"><h3>Related practice</h3>${links}</section>` : ""}
    ${notes.length ? `<details><summary>In the set texts (${notes.length})</summary><div class="prose">${notes.join("")}</div></details>` : ""}`;
}
function paradigm(table) {
  if (!table) return "";
  return `<div class="paradigm" tabindex="0" role="region" aria-label="${esc(table.caption)}"><table>
    <caption>${esc(table.caption)}</caption>
    <thead><tr>${table.headings.map(h=>`<th scope="col">${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${table.rows.map(([label,...cells])=>`<tr><th scope="row">${esc(label)}</th>${cells.map(cell=>`<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
  </table></div>`;
}
export function renderGrammar(ctx, id) {
  const {c} = ctx;
  const g = c.grammar.find(g => g.id===id);
  if (!g) return empty("Topic not found", "Choose a topic from Language.");
  const saved = getEntry("grammar",id);
  const sequence = c.grammar.filter(i=>i.status!=="sample").sort(byLesson);
  const at = sequence.indexOf(g);
  const prev = sequence[at-1], next = at>=0 && sequence[at+1];
  const tasks = g.exercises || [];
  const related = [...new Set([...(g.related_ids||[]), ...sequence.filter(t=>t.related_ids?.includes(id)).map(t=>t.id)])];
  return `${href(`${icon("back",16)} Language`,"language","back-link")}
    <div class="page-heading lesson-heading">
      <div><div class="eyebrow">${g.lesson ? "Lesson "+numbered(g.lesson)+" · " : ""}${esc(g.category)}</div>
      <h1>${esc(g.title)}</h1></div>
      <div class="control-group">
        ${button(icon("bookmark",17),"bookmark",`data-kind="grammar" data-id="${id}" aria-label="Bookmark topic" aria-pressed="${!!saved.bookmarked}"`,"icon-btn")}
        ${button(`${icon("check",16)} ${saved.completed?"Studied":"Mark as studied"}`,"complete",`data-kind="grammar" data-id="${id}" aria-pressed="${!!saved.completed}"`,"button "+(saved.completed?"primary":""))}
      </div>
    </div>
    ${g.status==="sample" ? sampleNotice() : ""}
    <div class="practice-layout">
      <div>
        <article class="panel lesson-notes">
          <div class="section-heading"><h2>Notes</h2>${g.status==="draft"?'<span class="review-note">Draft · Awaiting review</span>':badge(g.status)}</div>
          <div class="prose">${esc(g.explanation)||"Notes awaiting import."}</div>
          ${paradigm(g.table)}
          ${g.pitfall?`<p class="lesson-tip">${esc(g.pitfall)}</p>`:""}
          ${g.examples?.length ? `<h2>Examples</h2><div class="example-table">${g.examples.map(e =>
            `<div class="parallel"><div class="greek" lang="grc">${esc(e.greek)}</div><div class="english">${esc(e.english)}</div></div>`).join("")}</div>`:""}
        </article>
        ${tasks.length ? `<section class="panel lesson-practice"><h2>Practice</h2>
          ${tasks.map((e,i)=>`<div class="lesson-question">
            <label class="label" for="grammar-answer-${i}">${i+1}. ${esc(e.prompt)}</label>
            <textarea id="grammar-answer-${i}" data-draft-kind="grammar" data-draft-id="${id}" data-field="exercise_${e.id}" rows="2" placeholder="Your answer">${esc(saved["exercise_"+e.id])}</textarea>
            ${greekKeyboard("grammar-answer-"+i)}
            <details><summary>Reveal answer</summary><div class="prose">${esc(e.answer)}</div></details>
          </div>`).join("")}
          <p class="save-note">Answers are saved in this browser.</p>${confidence("grammar",id)}
        </section>`:confidence("grammar",id)}
        <nav class="reader-footer" aria-label="Lesson navigation">
          ${prev ? href(`${icon("back",14)} Previous`, "grammar/"+prev.id,"button"):"<span></span>"}
          ${href("All topics","language","text-link")}
          ${next ? href(`Next lesson ${icon("arrow",14)}`,"grammar/"+next.id,"button primary"):"<span></span>"}
        </nav>
      </div>
      <aside class="practice-aside">
        ${related.length ? `<section class="panel"><h3>Connected topics</h3>${topicLinks(c,related)}</section>`:""}
        ${grammarPractice(c,g)}
      </aside>
    </div>`;
}
function vocabPath(id,params) {
  return "vocabulary/"+id+queryFor(params);
}
function orderedCards(items,seed) {
  if (!seed) return items;
  const shuffled = items.slice();
  let x = Number(seed) >>> 0 || 1;
  for (let end=items.length-1; end>0; end--) {
    x = (1664525*x + 1013904223) >>> 0;
    const index = Math.floor(x / 4294967296 * (end+1));
    [shuffled[index], shuffled[end]] = [shuffled[end], shuffled[index]];
  }
  return shuffled;
}
export function vocabularyDeck(c, params, id) {
  const current = c.vocabulary.find(v => v.id === id);
  const available = current?.status === "sample"
    ? c.vocabulary.filter(v => v.status === "sample")
    : studyItems(c.vocabulary, params);
  // Shuffle first so marking a card learned cannot reshuffle the remaining cards.
  // Keep the active card visible even if a progress or bookmark filter changes.
  return filterItems(c, orderedCards(available, params.get("shuffle")), params, "vocabulary", id);
}
export function renderVocabulary(ctx,id) {
  const {c,params,reader} = ctx;
  const available = studyItems(c.vocabulary,params);
  const all = c.vocabulary.filter(w=>w.status!=="sample");
  const learned = all.filter(w=>getEntry("vocabulary",w.id).completed).length;
  const head = `${href(`${icon("back",16)} Language`,"language","back-link")}
    <div class="page-heading lesson-heading"><h1>Vocabulary</h1>
      <span class="muted">${learned} of ${all.length} cards learned</span>
    </div>`;
  if (!id) {
    const cards = filterItems(c,available,params,"vocabulary");
    const page = pagination(cards,params,20);
    const decks = [...new Set(all.map(w=>w.deck).filter(Boolean))];
    const menu = decks.map(name=>{
      const items = all.filter(w=>w.deck===name);
      const complete = items.filter(w=>getEntry("vocabulary",w.id).completed).length;
      return `<a href="#/vocabulary?deck=${encodeURIComponent(name)}" class="deck-link" ${name===params.get("deck")?'aria-current="page"':""}>
        <strong>${esc(name)}</strong>${icon("chevron",15)}
        <span>${complete} / ${items.length} learned</span>${meter(complete,items.length)}
      </a>`;
    }).join("");
    const scope = params.get("deck") || c.sections.find(s => s.id === params.get("section"))?.title ||
      c.grammar.find(g => g.id === params.get("topic"))?.title || "All decks";
    return `${head}<div class="deck-grid">${menu}</div>
      ${filters(c,available,params,{decks:true,difficulty:false,categories:true,searchLabel:"Search Greek or English…"})}
      <div class="reader-toolbar">
        <strong>${esc(scope)} · ${cards.length} ${cards.length===1?"card":"cards"}</strong>
        <div class="control-group">
          ${params.size ? button("Clear filters","reset-filters","","button subtle"):""}
          ${cards.length ? href(`Study cards ${icon("arrow",16)}`,vocabPath(cards[0].id,params),"button primary"):""}
        </div>
      </div>
      ${cards.length ? `<div class="library-list word-list">${page.items.map(w=>{
        const saved = getEntry("vocabulary",w.id);
        return `<div class="word-row"><a href="#/${vocabPath(w.id,params)}">
          <span lang="grc">${esc(w.greek)}</span><span>${esc(w.english)}</span>
          <small>${esc(w.reference || w.category || w.deck)} ${saved.completed ? "· Learned" : ""}</small></a>
          ${badge(w.status)}
          ${button(icon("bookmark",16),"bookmark",`data-kind="vocabulary" data-id="${w.id}" aria-pressed="${!!saved.bookmarked}" aria-label="Bookmark ${esc(w.greek)}"`,"icon-btn")}
        </div>`;
      }).join("")}</div>${page.html}`:empty("No words match", "Change the deck or clear the filters.", "language")}`;
  }
  const cards = vocabularyDeck(c,params,id);
  const at = cards.findIndex(v=>v.id===id);
  const v = cards[at];
  const list = new URLSearchParams(params);
  list.delete("reverse");
  list.delete("shuffle");
  if (!v) return head + empty("Card unavailable", "Choose a card from the vocabulary list.") + href("All vocabulary","vocabulary","button");
  const reverse = params.has("reverse");
  const front = `<span class="greek" lang="grc">${esc(v.greek)}</span>`;
  const back = `<span class="english">${esc(v.english)}</span>`;
  const saved = getEntry("vocabulary",id);
  if (v.status === "sample") list.set("content", "sample");
  const returnLink = href("Word list","vocabulary"+queryFor(list),"text-link");
  const reading = v.section_id ? href(`${icon("book",14)} ${esc(v.deck || "Read")} · ${esc(v.reference || v.section_id)}`, `read/${v.section_id}/learn?line=${v.unit_id}`,"text-link") : "";
  return `<div class="flash-session">
    <div class="reader-toolbar">${returnLink}
      <div class="control-group">
        ${href(reverse ? "English → Greek" : "Greek → English","vocabulary/"+id+setParam(params,"reverse",reverse?"":"1"), "button")}
        ${button(params.has("shuffle")?"Original order":"Shuffle","shuffle-cards")}
      </div>
    </div>
    <div class="panel flash-face">
      <h1 class="screen-reader">Vocabulary · Card ${at+1} of ${cards.length}</h1>
      <div class="reader-toolbar"><span>${esc(v.deck || "Vocabulary")} ${v.category ? "· "+esc(v.category) : ""}</span>
        ${button(icon("bookmark",17),"bookmark",`data-kind="vocabulary" data-id="${id}" aria-label="Bookmark card" aria-pressed="${!!saved.bookmarked}"`,"icon-btn")}</div>
      <div class="vocab-card">
        ${badge(v.status)}${reverse ? back : front}
        ${reader.vocabReveal ? `<div class="word-answer" role="status">${reverse ? front : back}
          ${v.notes?`<p>${esc(v.notes)}</p>`:""}${reading}
          <div>${topicLinks(c,v.topic_ids)}</div></div>` : ""}
        ${button(reader.vocabReveal ? "Hide answer" : reverse ? "Reveal Greek" : "Reveal meaning","reveal-vocabulary",'aria-keyshortcuts="Space"',reader.vocabReveal?"button":"button primary")}
      </div>
      <div class="flashcard-actions">
        ${confidence("vocabulary",id)}
        ${button(saved.completed?"Learned ✓":"Mark as learned","complete",`data-kind="vocabulary" data-id="${id}" aria-pressed="${!!saved.completed}"`,saved.completed?"button primary":"button")}
      </div>
      ${meter(at+1,cards.length)}
    </div>
    <nav class="reader-footer" aria-label="Vocabulary navigation">
      ${at>0 ? href(`${icon("back",14)} Previous`,vocabPath(cards[at-1].id,params),"button card-prev"):button("Previous","noop","disabled")}
      <span>${at+1} of ${cards.length}</span>
      ${at+1<cards.length ? href(`Next ${icon("arrow",14)}`,vocabPath(cards[at+1].id,params),"button card-next"):href("Finish","vocabulary"+queryFor(list),"button primary card-next")}
    </nav>
    <p class="small muted keyboard-guide">Space to reveal · Arrow keys to move</p>
  </div>`;
}
export function renderSearch(ctx) {
  const c = ctx.c,
    items = [
      "texts",
      "sections",
      "grammar",
      "vocabulary",
      "unseen",
      "compositions",
      "annotations",
      "questions",
    ].flatMap((kind) => studyItems(c[kind],ctx.params).map((i) => ({ ...i, _kind: kind }))),
    filtered = filterItems(c, items, ctx.params),
    page = pagination(filtered, ctx.params, 20);
  return `<div class="page-heading"><div><h1>Search</h1><p>Search all texts, notes and exercises in Greek or English.</p></div></div>${filters(c, items, ctx.params, { texts: true, authors: true, genres: true, searchLabel: "Search with or without accents…" })}<div class="results-heading"><span>${filtered.length} ${filtered.length === 1 ? "result" : "results"}</span></div>${filtered.length ? `<div class="library-list search-results">${page.items.map((i) => `<div class="library-row"><span class="muted">${icon(i._kind === "texts" || i._kind === "sections" ? "book" : "search", 20)}</span><a href="#/${routeFor(i._kind, i)}"><h3>${esc(i.title || i.technique || i.question || i.greek)}</h3><div class="row-meta">${i.review_status === "ai-reviewed" && i.status === "draft" ? '<span class="badge draft">AI-reviewed draft</span>' : badge(i.status)}<span>${esc({ texts: "Set text", sections: "Section", grammar: "Grammar", vocabulary: "Vocabulary", unseen: "Unseen", compositions: "Composition", annotations: "Literary style", questions: "Question" }[i._kind])}</span>${i.text_id ? `<span>· ${esc(c.texts.find(t => t.id === i.text_id)?.title)}</span>` : ""}${i.reference ? `<span>· ${esc(i.reference)}</span>` : ""}</div><p class="result-snippet">${esc((i.summary || i.description || (i._kind === "vocabulary" && i.english) || i.greek || i.english || i.explanation || i.quote || i.question || "").slice(0, 170))}${(i.greek || "").length > 170 ? "…" : ""}</p></a>${icon("chevron", 15)}</div>`).join("")}</div>${page.html}` : `<div class="panel">${empty("No matches yet", "Try fewer words, a Greek stem, or remove a filter.", "search")}</div>`}`;
}
