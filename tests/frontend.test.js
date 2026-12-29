import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as store from "../static/js/progressStore.js";
import { normalise, esc } from "../static/js/ui.js";
import {
  renderLiterature,
  renderText,
  renderReader,
  recallPrompts,
} from "../static/js/literature.js";
import {
  renderLibrary,
  renderLanguage,
  renderGrammar,
  renderVocabulary,
  vocabularyDeck,
  renderExercise,
  renderSearch,
  filterItems,
} from "../static/js/libraries.js";
import { renderDashboard } from "../static/js/dashboard.js";
import { questionVerses, reviewSource } from "../static/js/commentary.js";
const catalog = JSON.parse(
  readFileSync(new URL("../data/content/catalog.json", import.meta.url)),
);
function storage() {
  const s = {};
  Object.defineProperties(s, {
    getItem: { value: (k) => s[k] ?? null },
    setItem: {
      value: (k, v) => {
        s[k] = String(v);
      },
    },
  });
  return s;
}
globalThis.localStorage = storage();
const context = (c = catalog, params = "") => ({
  c,
  reader: { scope: "section", cursor: 0, revealed: false },
  params: new URLSearchParams(params),
  greekSize: 23,
});

test("Unicode search handles polytonic accents, decomposition and final sigma", () => {
  assert.equal(normalise("Ἄργος"), normalise("αργοσ"));
  assert.equal(normalise("Ὀρέστης"), normalise("ορεστης"));
  assert.equal(normalise("ἄνθρωπος".normalize("NFD")), normalise("ανθρωπος"));
  assert.ok(
    filterItems(
      catalog,
      catalog.sections,
      new URLSearchParams("q=αργος"),
      "sections",
    ).some((s) => s.id === "electra-1"),
  );
});
test("original progress is migrated once, preserving original records and key", () => {
  globalThis.localStorage = storage();
  const legacy = {
    electra: {
      1: {
        started: true,
        perfectTests: 2,
        essay12Plus: 1,
        weakSentences: ["τὸ γὰρ"],
      },
    },
    herodotus: { 207: { started: true } },
  };
  localStorage.setItem("greekRevisionProgress", JSON.stringify(legacy));
  store.migrateLegacy();
  assert.deepEqual(
    store.getEntry("sections", "electra-1").legacy,
    legacy.electra[1],
  );
  assert.equal(
    localStorage.getItem("greekRevisionProgress"),
    JSON.stringify(legacy),
  );
  store.setEntry("sections", "electra-1", { completed: true });
  store.migrateLegacy();
  assert.equal(store.getEntry("sections", "electra-1").completed, true);
  assert.equal(store.getEntry("sections", "herodotus-207").started, true);
});
test("independent text, chunk, practice and essay drafts survive updates", () => {
  globalThis.localStorage = storage();
  store.setEntry("sections", "electra-1", { plan: "Outline", draft: "Essay" });
  store.setEntry("sections", "herodotus-207", { completed: true });
  store.setEntry("units", "herodotus-207:p1", { draft: "Recall" });
  store.setEntry("unseen", "demo-unseen-001", { draft: "Translation" });
  store.setEntry("compositions", "demo-composition-001", { draft: "Greek" });
  store.toggle("sections", "electra-1", "bookmarked");
  assert.equal(store.getEntry("sections", "electra-1").draft, "Essay");
  assert.equal(store.getEntry("units", "herodotus-207:p1").draft, "Recall");
  assert.equal(
    store.getEntry("unseen", "demo-unseen-001").draft,
    "Translation",
  );
  assert.equal(
    store.getEntry("compositions", "demo-composition-001").draft,
    "Greek",
  );
});
test("progress restore is additive and older records cannot overwrite newer drafts", () => {
  globalThis.localStorage = storage();
  store.setEntry("sections", "electra-1", { draft: "Keep latest" });
  store.setEntry("grammar", "demo-cases", { completed: true });
  const backup = {
    format: "greeklabs-progress",
    version: 2,
    entries: [
      {
        kind: "sections",
        id: "electra-1",
        schema_version: 2,
        updatedAt: "2000-01-01T00:00:00Z",
        draft: "Old",
      },
      {
        kind: "sections",
        id: "herodotus-207",
        schema_version: 2,
        updatedAt: "2026-01-01T00:00:00Z",
        completed: true,
      },
    ],
  };
  assert.equal(store.importProgress(backup), 1);
  assert.equal(store.getEntry("sections", "electra-1").draft, "Keep latest");
  assert.equal(store.getEntry("grammar", "demo-cases").completed, true);
  assert.ok(store.exportProgress().recovery.length);
  const before = JSON.stringify(store.exportProgress().entries);
  assert.throws(() =>
    store.importProgress({
      ...backup,
      entries: [backup.entries[1], { id: "bad" }],
    }),
  );
  assert.equal(JSON.stringify(store.exportProgress().entries), before);
});
test("future-version records and corrupt originals are preserved", () => {
  globalThis.localStorage = storage();
  localStorage.setItem(
    "greekLabs:v2:entry:sections:electra-1",
    JSON.stringify({ schema_version: 3, draft: "Newer format" }),
  );
  store.setEntry("sections", "electra-1", { draft: "Do not overwrite" });
  assert.equal(store.getEntry("sections", "electra-1").draft, "Newer format");
  localStorage.setItem("greekLabs:v2:entry:sections:electra-2", "broken JSON");
  store.setEntry("sections", "electra-2", { started: true });
  assert.ok(
    store
      .exportProgress()
      .recovery.some((r) => r.value.includes("broken JSON")),
  );
});
test("all supplied and empty views render without fabricated content", () => {
  globalThis.localStorage = storage();
  const ctx = context();
  const outputs = [
    renderLiterature(catalog),
    ...catalog.texts.map((t) => renderText(catalog, t.id)),
    renderLanguage(ctx),
    renderGrammar(ctx, "demo-participles"),
    renderVocabulary(ctx),
    renderLibrary(ctx, "unseen"),
    renderLibrary(ctx, "compositions"),
    renderExercise(ctx, "unseen", "demo-unseen-001"),
    renderExercise(ctx, "compositions", "demo-composition-001"),
    renderDashboard(ctx),
    renderSearch(ctx),
  ];
  for (const s of catalog.sections) {
    for (const mode of ["learn", "revision", "style", "essay"])
      outputs.push(renderReader(context(), s.id, mode));
  }
  assert.ok(
    outputs.every(
      (s) => typeof s === "string" && !s.includes("[object Object]"),
    ),
  );
  const hdt8 = catalog.sections.filter((s) => s.text_id === "herodotus-8" && s.number >= 6 && s.number <= 17);
  assert.deepEqual(hdt8.map((s) => s.number).sort((a, b) => a - b),
    Array.from({length: 12}, (_, i) => i + 6));
  const hdt8Page = renderText(catalog, "herodotus-8");
  assert.match(hdt8Page, /Draft content/);
  assert.doesNotMatch(hdt8Page, /awaiting import/i);
  for (const s of hdt8) {
    assert.ok(hdt8Page.includes("#/read/" + s.id + "/learn"));
    assert.ok(hdt8Page.includes("#/read/" + s.id + "/style"));
    assert.ok(hdt8Page.includes("#/read/" + s.id + "/essay"));
    const reader = renderReader(ctx, s.id, "learn");
    for (const unit of s.units) {
      assert.ok(reader.includes(esc(unit.greek)) && reader.includes(esc(unit.translation)));
    }
  }
  // Explicit empty-text fixture: do not depend on a live text remaining empty.
  const emptyHdt8 = {...catalog,
    sections: catalog.sections.filter((s) => s.text_id !== "herodotus-8"),
    annotations: catalog.annotations.filter((a) => a.text_id !== "herodotus-8"),
    questions: catalog.questions.filter((q) => q.text_id !== "herodotus-8"),
  };
  assert.match(renderText(emptyHdt8, "herodotus-8"), /awaiting import/);
  assert.match(
    renderExercise(ctx, "unseen", "demo-unseen-001"),
    /not verified educational material/,
  );
  assert.match(renderReader(ctx, "electra-1", "learn"), /O child of Agamemnon/);
  assert.match(
    renderReader(context({ ...catalog, annotations: [] }), "electra-1", "style"),
    /have not been supplied/,
  );
});
test("Odyssey pairs individual verses in Learn, bookmarks and whole-text recall", () => {
  globalThis.localStorage = storage();
  const ctx = context();
  const section = catalog.sections.find(s => s.text_id === "odyssey-22" && s.number === 2);
  const [first, second] = section.units;
  const learn = () => renderReader(ctx, section.id, "learn");
  const html = learn();
  assert.match(html, /Literal English/);
  assert.equal((html.match(/class="verse-pair"/g) || []).length, 34);
  assert.match(html, /id="line-l34"/);
  assert.ok(html.includes(esc(first.greek)) && html.includes(esc(first.translation)));
  ctx.reader.hideEnglish = true;
  assert.ok(learn().includes(esc(first.greek)) && !learn().includes(esc(first.translation)));
  ctx.reader.hideGreek = true;
  ctx.reader.hideEnglish = false;
  assert.ok(!learn().includes(esc(first.greek)) && learn().includes(esc(first.translation)));
  store.setEntry("units", section.id + ":l34", { bookmarked: true });
  assert.ok(renderDashboard(ctx).includes(`#/read/${section.id}/learn?line=l34`));
  ctx.reader.scope = "text";
  assert.equal(recallPrompts(ctx, section).length, 238);
  ctx.reader.cursor = 33;
  const recall = () => renderReader(ctx, section.id, "revision");
  assert.ok(recall().includes(esc(first.greek)) && !recall().includes(esc(first.translation)));
  ctx.reader.revealed = true;
  assert.ok(recall().includes(esc(first.translation)) && !recall().includes(esc(second.translation)));
});
function checkLiteratureLinks(textId) {
  globalThis.localStorage = storage();
  const book = renderText(catalog, textId);
  const questions = catalog.questions.filter((q) => q.text_id === textId);
  for (const section of catalog.sections.filter((s) => s.text_id === textId)) {
    assert.ok(book.includes(`#/read/${section.id}/style`));
    const style = renderReader(context(), section.id, "style");
    const learn = renderReader(context(), section.id, "learn");
    for (const note of catalog.annotations.filter((a) => a.section_id === section.id)) {
      assert.ok(style.includes(`id="note-${note.id}"`));
      assert.ok(style.includes(esc(note.effect)));
      for (const e of note.evidence) {
        assert.ok(style.includes(`#/read/${e.section_id}/learn?line=${e.unit_id}`));
        assert.ok(style.includes(esc(e.quote)));
        if (section.id === e.section_id) assert.ok(learn.includes(`id="line-${e.unit_id}"`));
        if (e.reading_note) assert.ok(style.includes(esc(e.reading_note)));
      }
    }
    const ctx = context();
    const bank = renderReader(ctx, section.id, "essay");
    for (const q of questions) {
      assert.equal(bank.includes(`<option value="${q.id}"`), q.section_ids.includes(section.id));
      if (!q.section_ids.includes(section.id)) continue;
      assert.equal(book.split(`?question=${q.id}"`).length, 2);
      ctx.reader.questionId = q.id;
      const page = renderReader(ctx, section.id, "essay");
      assert.ok(page.includes(esc(q.question)));
      assert.ok(page.includes(`data-draft-kind="questions" data-draft-id="${q.id}"`));
      assert.ok(!page.includes("[object Object]"));
      for (const id of q.style_point_ids || []) {
        const note = catalog.annotations.find((a) => a.id === id);
        assert.ok(page.includes(`#/read/${note.section_id}/style?note=${id}`));
      }
      if (q.kind === "short") {
        assert.match(page, /<details><summary>Suggested answers/);
        assert.ok(page.includes(esc(q.points[0])));
      } else {
        assert.match(page, /<details><summary>Suggested plan/);
        assert.ok(page.includes(esc(q.suggested_plan.thesis)));
      }
      if (q.kind === "contextual") {
        for (const e of q.greek_evidence) assert.ok(page.includes(esc(e.quote)));
        for (const e of q.english_evidence) assert.ok(page.includes(esc(e.event_summary)));
        assert.equal(reviewSource(catalog, q, section), q.scope);
      } else {
        const verses = questionVerses(catalog, q);
        assert.equal(verses.length, q.excerpt_units?.length ?? q.line_end - q.line_start + 1);
        const source = reviewSource(catalog, q, section);
        for (const [i, u] of verses.entries()) {
          if (q.excerpt_units) {
            const ref = q.excerpt_units[i];
            const unit = catalog.sections.find((s) => s.id === ref.section_id)
              .units.find((v) => v.id === ref.unit_id);
            assert.equal(u.reference, unit.reference);
            assert.equal(u.greek, ref.through || unit.greek);
          } else {
            assert.equal(u.line_start, q.line_start + i);
          }
          assert.ok(page.includes(esc(u.greek)) && source.includes(u.greek));
        }
      }
    }
  }
}

for (const id of ["odyssey-22", "electra", "herodotus"]) {
  test(`${id} style and question links resolve across all sections`, () => checkLiteratureLinks(id));
}

test("Herodotus 7.224.2 practice stops at the prescribed words while Learn keeps the full chapter", () => {
  const section = catalog.sections.find((s) => s.id === "herodotus-224");
  assert.match(renderReader(context(), section.id, "learn"), /Ἀβροκόμης/);
  const relevant = catalog.questions.filter((q) =>
    q.excerpt_units?.some((r) => r.section_id === section.id && r.unit_id === "p2"));
  assert.equal(relevant.length, 2);
  for (const q of relevant) {
    const source = reviewSource(catalog, q, section);
    assert.ok(source.endsWith("Δαρείου δύο παῖδες"));
    assert.ok(!source.includes("Ἀβροκόμης"));
    assert.ok(!questionVerses(catalog, q).some((u) => u.greek.includes("Ἀβροκόμης")));
  }
});

test("a cross-section essay shares one draft and leaves personal plans accessible", () => {
  globalThis.localStorage = storage();
  const q = catalog.questions.find((q) => q.reference === "22.60–88");
  const [left, right] = q.section_ids;
  const ctx = context();
  store.setEntry("sections", left, {plan: "Old plan"});
  store.setEntry("questions", q.id, {draft: "Shared answer"});
  ctx.reader.questionId = q.id;
  for (const id of [left, right]) {
    const page = renderReader(ctx, id, "essay");
    assert.ok(page.includes("Shared answer") && !page.includes("Old plan"));
    assert.match(page, /Sections 2, 3/);
    assert.ok(page.includes(`#/read/${left}/style?note=`));
    assert.ok(page.includes(`#/read/${right}/style?note=`));
  }
  ctx.reader.questionId = "";
  const personal = renderReader(ctx, left, "essay");
  assert.ok(personal.includes("Old plan") && !personal.includes("Shared answer"));
});

test("imported annotation, question, grammar exercises and models render escaped", () => {
  const c = structuredClone(catalog);
  c.annotations.push({
    id: "fixture-note",
    section_id: "electra-1",
    status: "sample",
    quote: "<img src=x onerror=alert(1)>",
    technique: "Fixture technique",
    effect: "Fixture effect",
    context: "Fixture context",
    reference: "1",
  });
  c.questions.push({
    id: "fixture-question",
    title: "Fixture title",
    question: "Fixture question",
    text_id: "electra",
    section_ids: ["electra-1"],
    status: "sample",
    reference: "1",
    quotations: ["Fixture quote"],
    points: ["Fixture point"],
    guidance: "Fixture guidance",
  });
  c.grammar[0].examples = [
    { greek: "Fixture Greek", english: "Fixture English" },
  ];
  c.grammar[0].exercises = [
    {
      id: "stable-exercise-id",
      prompt: "Fixture prompt",
      answer: "Fixture answer",
    },
  ];
  c.unseen[0].greek = "Fixture passage";
  c.unseen[0].translation = "Fixture translation";
  c.unseen[0].glosses = [{ greek: "word", english: "meaning" }];
  c.compositions[0].english = "Fixture English";
  c.compositions[0].model_greek = "Fixture model";
  c.compositions[0].alternatives = ["Fixture alternative"];
  const ctx = context(c),
    style = renderReader(ctx, "electra-1", "style");
  assert.ok(!style.includes("<img"));
  assert.match(style, /&lt;img/);
  ctx.reader.questionId = "fixture-question";
  assert.match(renderReader(ctx, "electra-1", "essay"), /Fixture guidance/);
  assert.match(
    renderGrammar(ctx, "demo-participles"),
    /exercise_stable-exercise-id/,
  );
  assert.match(
    renderExercise(ctx, "unseen", "demo-unseen-001"),
    /Fixture translation/,
  );
  assert.match(
    renderExercise(ctx, "compositions", "demo-composition-001"),
    /Fixture alternative/,
  );
});
test("recall reveals one matching subsection, handles difficulty bank and clamps cursor", () => {
  globalThis.localStorage = storage();
  const ctx = context(),
    section = catalog.sections.find((s) => s.id === "herodotus-209");
  assert.equal(recallPrompts(ctx, section).length, 5);
  let html = renderReader(ctx, section.id, "revision");
  assert.ok(!html.includes(section.units[0].translation));
  ctx.reader.revealed = true;
  html = renderReader(ctx, section.id, "revision");
  assert.ok(html.includes(esc(section.units[0].translation)));
  assert.ok(!html.includes(esc(section.units[1].translation)));
  ctx.reader.scope = "difficult";
  assert.equal(recallPrompts(ctx, section).length, 0);
  store.setEntry("units", "herodotus-209:p2", { confidence: "difficult" });
  assert.equal(recallPrompts(ctx, section).length, 1);
  ctx.reader.cursor = 999;
  renderReader(ctx, section.id, "revision");
  assert.equal(ctx.reader.cursor, 0);
});
test("library filters and pagination scale to 200 passages per library", () => {
  globalThis.localStorage = storage();
  const c = structuredClone(catalog);
  for (const kind of ["unseen", "compositions"])
    c[kind] = Array.from({ length: 200 }, (_, i) => ({
      ...c[kind][0],
      id: `fixture-${kind}-${i + 1}`,
      number: i + 1,
      title: `Fixture ${i + 1}`,
      difficulty: i % 2 ? "advanced" : "foundation",
    }));
  for (const kind of ["unseen", "compositions"]) {
    const html = renderLibrary(context(c), kind);
    assert.equal((html.match(/class="library-row"/g) || []).length, 12);
    assert.match(html, /Page 1 of 17/);
    assert.equal(
      filterItems(c, c[kind], new URLSearchParams("difficulty=advanced"), kind)
        .length,
      100,
    );
    store.setEntry(kind, c[kind][0].id, { bookmarked: true, completed: true });
    assert.equal(
      filterItems(
        c,
        c[kind],
        new URLSearchParams("bookmarked=1&status=completed"),
        kind,
      ).length,
      1,
    );
    assert.match(renderLibrary(context(c, "page=17"), kind), /Page 17 of 17/);
  }
});
test("storage failure uses memory and remains exportable", () => {
  globalThis.localStorage = {
    getItem() {
      throw Error("blocked");
    },
    setItem() {
      throw Error("quota");
    },
  };
  store.setEntry("sections", "quota-fixture", { draft: "Do not lose this" });
  assert.equal(
    store.getEntry("sections", "quota-fixture").draft,
    "Do not lose this",
  );
  assert.ok(
    store.exportProgress().entries.some((e) => e.id === "quota-fixture"),
  );
  assert.ok(store.storageWarning());
});

test('line bookmarks make their parent section searchable, and legacy starts are not new', () => {
  globalThis.localStorage = storage();
  store.setEntry('lines', 'electra-1:l1', {bookmarked:true});
  assert.equal(filterItems(catalog, catalog.sections, new URLSearchParams('bookmarked=1'), 'sections')[0].id, 'electra-1');
  store.setEntry('sections', 'herodotus-207', {started:true});
  assert.ok(!filterItems(catalog, catalog.sections, new URLSearchParams('status=new'), 'sections').some(s=>s.id==='herodotus-207'));
});

test("literature grid and list preserve text links, statuses and saved progress", () => {
  globalThis.localStorage = storage();
  store.setPreference("theme", "dark");
  store.visit("sections", "electra-1");
  store.setEntry("sections", "electra-1", {completed: true});
  for (const view of ["grid", "list"]) {
    store.setPreference("textView", view);
    const html = renderLiterature(catalog);
    assert.match(html, new RegExp(`data-value="${view}" aria-pressed="true"`));
    assert.equal(html.includes("list-view"), view === "list");
    for (const t of catalog.texts) {
      assert.equal(html.split(`href="#/literature/${t.id}"`).length, 2);
    }
    assert.ok(html.includes(`1 of ${catalog.sections.length} sections learned`));
    assert.ok(html.includes('#/read/electra-1/learn'));
    assert.match(html, /Draft content/);
    assert.equal(store.preference("theme"), "dark");
  }
});

test("reader hides either column and keeps navigation and source notes accessible", () => {
  globalThis.localStorage = storage();
  for (const id of ["electra-1", "herodotus-207", "herodotus-8-6"]) {
    const ctx = context();
    const s = catalog.sections.find(item => item.id === id);
    const learn = () => renderReader(ctx, id, "learn");
    ctx.reader.hideGreek = true;
    const english = learn();
    assert.match(english, /class="parallel single"/);
    assert.ok(english.includes(esc(s.units[0].translation)));
    assert.doesNotMatch(english, /class="greek"/);
    ctx.reader.hideGreek = false;
    ctx.reader.hideEnglish = true;
    const greek = learn();
    assert.match(greek, /class="greek"/);
    assert.doesNotMatch(greek, /class="english"/);
    ctx.reader.hideGreek = true;
    assert.match(learn(), /Greek and English are hidden/);
    if (s.source_note) assert.ok(learn().includes(esc(s.source_note)));
    const style = renderReader(ctx, id, "style");
    assert.match(style, /id="section-jump" data-mode="style"/);
    assert.equal(style.match(/aria-current="page"/g).length, 1);
  }
});

test("practice filters disclose active counts, excluding page and search terms", () => {
  const ctx = context(catalog, "q=a&difficulty=advanced&status=new&page=1");
  for (const html of [renderSearch(ctx), renderLibrary(ctx, "unseen"), renderLibrary(ctx, "compositions")]) {
    assert.ok(html.includes('aria-controls="filter-fields"'));
    assert.ok(html.includes('id="filter-fields" hidden'));
    assert.ok(html.includes('Filters (2)'));
    assert.ok(html.includes('value="advanced" selected'));
  }
});

test("language defaults to course material and keeps old demo links available", () => {
  globalThis.localStorage = storage();
  const ctx = context();
  const home = renderLanguage(ctx);
  const lessons = catalog.grammar.filter(g => g.status !== "sample");
  assert.equal((home.match(/class="lesson-row"/g) || []).length, lessons.length);
  assert.doesNotMatch(home, /grammar\/demo-/);
  assert.match(renderLanguage(context(catalog, "content=sample")), /grammar\/demo-participles/);
  for (const g of lessons) {
    const page = renderGrammar(ctx,g.id);
    assert.ok(page.includes(esc(g.title)));
    if (g.table) assert.ok(page.includes(`<caption>${esc(g.table.caption)}</caption>`));
    for (const e of g.exercises) assert.ok(page.includes(`data-field="exercise_${e.id}"`));
  }
  const g = lessons.find(t => t.lesson === 2);
  store.visit("grammar", g.id);
  assert.match(renderLanguage(ctx), /Continue · 02/);
  store.setEntry("grammar",g.id,{["exercise_"+g.exercises[0].id]:"</textarea> ὁ φίλος",completed:true});
  const revised = {...g, exercises:g.exercises.slice().reverse(),table:{...g.table,caption:"<tag>"}};
  const page = renderGrammar(context({...catalog,grammar:[revised]}),g.id);
  assert.ok(page.includes(`data-field="exercise_${g.exercises[0].id}" rows="2" placeholder="Your answer">&lt;/textarea&gt; ὁ φίλος`));
  assert.match(page, /<caption>&lt;tag&gt;<\/caption>/);
  assert.match(renderLanguage(ctx), /1 \/ \d+ studied/);
});

test("flashcards hide the answer in either direction and link to real reading anchors", () => {
  globalThis.localStorage = storage();
  const ctx = context(catalog,"deck=Core+Greek");
  const cards = vocabularyDeck(catalog,ctx.params);
  assert.equal(cards.length,120);
  assert.equal((renderVocabulary(ctx).match(/class="word-row"/g)||[]).length,20);
  const first = cards[0];
  assert.doesNotMatch(renderVocabulary(ctx,first.id), /word-answer/);
  assert.ok(!renderVocabulary(ctx,first.id).includes(esc(first.english)));
  ctx.params.set("reverse","1");
  assert.ok(!renderVocabulary(ctx,first.id).includes(esc(first.greek)));
  ctx.reader.vocabReveal = true;
  assert.ok(renderVocabulary(ctx,first.id).includes(esc(first.greek)));
  ctx.params.set("q","ανηρ");
  assert.ok(vocabularyDeck(catalog,ctx.params).includes(first));
  const readings = new Map();
  for (const v of catalog.vocabulary.filter(w=>w.section_id)) {
    if (!readings.has(v.section_id)) readings.set(v.section_id,renderReader(context(),v.section_id,"learn"));
    const html = readings.get(v.section_id);
    assert.ok(html.includes(`id="line-${v.unit_id}"`),v.id);
    assert.ok(html.includes("vocabulary?section="+v.section_id));
  }
  const v = catalog.vocabulary.find(w=>w.section_id);
  ctx.params = new URLSearchParams("section="+v.section_id);
  assert.ok(renderVocabulary(ctx,v.id).includes(`read/${v.section_id}/learn?line=${v.unit_id}`));
});

test("shuffle order survives progress changes and filtered practice keeps next available", () => {
  globalThis.localStorage = storage();
  const ctx = context(catalog,"status=new&shuffle=267&deck=Core+Greek");
  const order = vocabularyDeck(catalog,ctx.params);
  assert.notEqual(order[0].id, catalog.vocabulary.find(v=>v.deck==="Core Greek").id);
  store.visit("vocabulary",order[0].id);
  store.setEntry("vocabulary",order[0].id,{confidence:"difficult",completed:true});
  assert.deepEqual(vocabularyDeck(catalog,ctx.params,order[0].id),order);
  assert.deepEqual(vocabularyDeck(catalog,ctx.params),order.slice(1));
  assert.deepEqual(vocabularyDeck(catalog,new URLSearchParams("confidence=difficult")),[order[0]]);
  for (const kind of ["unseen","compositions"]) {
    const items = catalog[kind].filter(i=>i.status!=="sample");
    assert.doesNotMatch(renderLibrary(context(),kind),/Demo · unverified/);
    for (const item of items) {
      const html = renderExercise(context(),kind,item.id);
      assert.ok(html.includes(esc(item.translation || item.model_greek)));
      assert.ok(html.includes("Awaiting human review"));
    }
    store.visit(kind,items[0].id);
    assert.ok(renderExercise(context(catalog,"status=new"),kind,items[0].id).includes(items[1].id+"?status=new"));
  }
  assert.match(renderLibrary(context(catalog,"format=continuous"),"compositions"),/4 exercises/);
});

test("dashboard totals include coursework but exclude demos", () => {
  globalThis.localStorage = storage();
  for (const kind of ["grammar","vocabulary","unseen","compositions"]) {
    for (const demo of [true,false]) {
      const item = catalog[kind].find(i=>(i.status==="sample")===demo);
      store.setEntry(kind,item.id,{completed:true});
    }
  }
  const dashboard = renderDashboard(context());
  assert.equal((dashboard.match(/<span class="value">1<\/span>/g)||[]).length,4);
  assert.match(dashboard,/Vocabulary cards learned/);
});

test("polytonic input composes Greek, edits selections and preserves unrelated text", async () => {
  const {greekEdit} = await import("../static/js/greekKeyboard.js");
  const append = (text,code) => {
    const edit = greekEdit(text,text.length,text.length,code);
    return text.slice(0,edit.start) + edit.value;
  };
  assert.equal(["α","\u0345","\u0342","\u0313"].reduce(append,""),"ᾆ");
  assert.equal(append("ᾆ","\u0314"),"ᾇ");
  assert.equal(append("ἄ","\u0301"),"ἀ");
  assert.equal(append("λόγος","erase"),"λόγο");
  assert.equal(append("ὁ α\u0313\u0301","erase"),"ὁ ");
  assert.equal(append("ι","\u0308"),"ϊ");
  assert.equal(greekEdit("ο",1,1,"\u0345"),null);
  assert.equal(greekEdit("English",7,7,"\u0313"),null);
  assert.deepEqual(greekEdit("λ...ω",1,4,"υ",true),{start:1,end:4,value:"Υ"});
  assert.match(renderExercise(context(),"compositions","gl-compositions-001"),/Greek keyboard/);
  assert.doesNotMatch(renderExercise(context(),"unseen","gl-unseen-001"),/Greek keyboard/);
});

test("padded lesson and library numbers match a single entry", () => {
  globalThis.localStorage = storage();
  for (const kind of ["unseen","compositions","grammar"]) {
    const matches = filterItems(catalog,catalog[kind],new URLSearchParams("q=02"),kind);
    assert.equal(matches.length,1);
    assert.equal(matches[0].lesson ?? matches[0].number,2);
  }
});
