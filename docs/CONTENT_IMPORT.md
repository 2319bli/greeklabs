# Importing educational content

GreekLabs reads `data/content/catalog.json`. All learning material is plain UTF-8 JSON, independent of templates and frontend code. No HTML, executable JavaScript, Markdown rendering or AI service is used for content. Paragraph breaks are newline characters in strings. Polytonic Greek is preserved as supplied; accent-insensitive search normalises a search copy only.

Use `docs/examples/content-bundle.json` as a structural template. It contains **bracketed placeholders, not teaching material** and is not installed in the app. It intentionally uses `draft` status. Replace placeholders and validate all educational content separately before publishing. The example uses number 101. Choose an unused number in each exercise library before import.

## Safe workflow

```sh
# Inspect the installed catalogue.
python manage.py validate_content

# Validate a partial bundle against existing content; NO writes by default.
python manage.py import_content path/to/reviewed-bundle.json

# Save a valid bundle; automatic backup, lock, and atomic replacement.
python manage.py import_content path/to/reviewed-bundle.json --apply

# Intentional replacement of records with existing IDs (first dry-run).
python manage.py import_content path/to/reviewed-bundle.json --replace-existing
python manage.py import_content path/to/reviewed-bundle.json --replace-existing --apply
```

Each bundle has `"schema_version": 1` and any of the collections below. Omitted collections and unrelated records are preserved. Existing IDs cause an error unless `--replace-existing` is explicit. That option replaces **entire matching records**, not individual fields. Include all fields you want to keep. There is no import deletion operation. A backup of the entire previous catalogue is saved in `backups/content/` before every applied import. Concurrent imports are serialised with a local file lock. Invalid imports leave the catalogue unchanged.

Reload the browser after an import. There is no frontend rebuild. To restore a content backup, copy the desired backup JSON over `data/content/catalog.json`, run validation, and reload. Browser progress is independent of content files.

## Common fields and conventions

- `id`: required, immutable, lowercase letters/digits/hyphens/underscores; starts with a letter or digit. Unique **within its collection**. Do not reuse an ID for unrelated material, because progress belongs to that ID.
- `title`: required for all records except annotations.
- `status`: required: `published`, `draft`, or `sample`. Published means content supplied for normal use; the application does not verify scholarship. Drafts are visibly labelled and count towards study totals. Samples are marked as unverified demonstrations, excluded from totals and hidden by default when other material exists. Select Demonstrations in the content filter to view them.
- `difficulty`: `foundation`, `developing`, `advanced`. Required on unseen and composition exercises, optional elsewhere.
- `topic_ids`: optional list of IDs from the `grammar` collection.
- All prose fields are strings. Lists must be arrays. References must resolve in the merged catalogue, so related records can arrive in the same bundle.
- Published literature sections and unseen passages require non-empty Greek and English; published compositions require English and a model Greek answer. Published grammar topics require an explanation. This checks structure, not authenticity or translation quality.
- Keep content and progress schemas separate: the content bundle version is **1**; browser progress export version is **2**.

## Collections

| Collection | Required fields beyond common fields | Optional fields / behaviour |
| --- | --- | --- |
| `texts` | `author`, `genre`, `scope` | `description`; existing IDs are `electra`, `herodotus` (Book 7), `odyssey-22`, `herodotus-8`. Set a new text's status to published when its material is ready. |
| `sections` | `text_id`, positive integer `number`, `reference`, `alignment`, `units` | `greek`, `translation`, `translation_type` (`literal`, `supplied`, `literary`), `source`, `topic_ids`, `alignment_note`, `source_note`, paired `line_start` and `line_end`, optional `lines`. Number unique within a text. |
| `grammar` | `category` | `lesson`, `summary`, `explanation`, `table`, `pitfall`, `examples`, `exercises`, `related_ids`, `topic_ids`, `difficulty`. Related IDs refer to other grammar topics. |
| `vocabulary` | `greek`, `english` | `deck`, `category`, `notes`, `topic_ids`, `reference`, `text_id`, `section_id`, `unit_id`. Each entry represents one flashcard. |
| `unseen` | positive integer `number`, `author`, `genre`, `difficulty`, `origin`, `source` | `greek`, `translation`, `topic_ids`, `glosses`, `hints`. Number unique within unseen. Origin is `original` (ancient source), `adapted`, or `composed` (new Greek). |
| `compositions` | positive integer `number`, `format`, `difficulty` | `english`, `model_greek`, `topic_ids`, `vocabulary`, `hints`, `alternatives`, `notes`. Format is `sentences` or `continuous`. Number unique within compositions. |
| `annotations` | `text_id`, `section_id`, `reference`, `quote`, `technique`, `effect`, `context` | Optional `unit_id` must belong to that section; `title` optional. Context holds thematic/character/dramatic relevance. |
| `questions` | `text_id`, `reference`, `question` | `section_ids`, `quotations` (strings), `points` (strings), `guidance` (string). Empty/omitted section IDs make the question available throughout its text. |

The generic `greek` and `translation` section fields retain the entire source; reading modes use `units`. **Update both if editing the text**, and have a reviewer confirm they represent the same material. The validator cannot judge semantic equivalence.

### Reading units and verse numbers

`alignment` is `line`, `sentence`, `subsection`, or `section`. Each unit has a stable `id` within its section, a `reference`, a Greek string and its matching English string. Missing translation is permitted for draft/sample units, with a clear UI fallback. Published sections need at least one unit with Greek and English.

```json
{
  "id": "lines-1-3",
  "reference": "22.1–3",
  "line_start": 1,
  "line_end": 3,
  "greek": "[Verified Greek for exactly these lines]",
  "translation": "[Matching literal translation]",
  "glosses": [{"greek": "[headword]", "english": "[meaning]"}],
  "grammar_notes": [{"topic_id": "grammar-example", "note": "[annotation]"}]
}
```

Numeric unit ranges are optional, but if present must increase without overlap and lie inside the parent section's range. A section's optional `lines` array contains `{ "id": "l1", "number": 1, "text": "[original verse]", "speaker": "[optional name]" }`. Line numbers must be consecutive and match the section start/end. Intentionally non-contiguous set-text selections belong in separate sections (as with Electra's existing gap).

Electra retains section alignment because the supplied English is not line-for-line. Its Greek verse bookmarks use stable IDs such as `electra-1:l1`. Herodotus 7 retains numbered subsection units such as `herodotus-209:p2`. Preserve these identifiers where the same material remains, to retain bookmarks and recall drafts.

Odyssey 22 uses the eight sections from the supplied Greek and Literal Translation TSV. The ranges are 1–33, 34–67, 68–98, 99–125, 126–159, 160–193, 194–210 and 211–238. Each verse is one reading unit with identical `line_start` and `line_end`, for example `gl-lit-ody22-034-067:l34`. The reader and recall mode share that bookmark. For future commentary, match by verse number and check quotations against the installed Greek. Earlier drafts use a different section plan. Keep the installed translation and identifiers when adding notes.

### Literature commentary and question banks

The basic records in the table above still work. The Odyssey 22 material uses these extensions. Set `status` to `draft` and `review_status` to `ai-reviewed` for provisional material like this. It remains visible with a review label. Structural checks do not establish academic accuracy.

- A style point may include `operation`, `exam_relevance`, `confidence`, `qualification`, `themes` (strings) and an `evidence` array. Each evidence record has a `section_id`, `unit_id`, `reference` and exact Greek `quote`. The top-level quote and unit identify a primary fragment. Use `evidence_role` of `context` for a comparison from a different section.
- A question may include `kind` (`passage`, `short` or `contextual`), `marks`, `assessment_note`, `scope` and `style_point_ids`. For verse passage and short questions, supply inclusive integer `line_start` and `line_end` and every overlapping section in `section_ids`. This requires individually numbered verses. Keep a single stable question ID so all sections share a plan, answer and completion record.
- For prose questions, use `excerpt_units` in place of line numbers. Each entry contains a `section_id` and `unit_id` in continuous reading order. The last may include `through`, the exact Greek prefix to display and copy when the extract ends within that unit. The ordered list of distinct sections must match `section_ids`.
- Contextual questions use `greek_evidence` with the same locations and quotes as style points, plus a unique `id` and `analysis`. Link only sections cited in that evidence. Record wider reading separately in `english_evidence` with `id`, `reference`, `event_summary`, `analysis` and optional `used_reference` and `scope_note`. Use `english_source` for attribution. Both sets may include confidence and qualification.
- A `suggested_plan` holds `thesis`, `paragraphs`, `counter_reading` and `conclusion`. Each paragraph has a `focus` and `argument`, with optional arrays of `style_point_ids`, `greek_evidence_ids` and `english_evidence_ids`. The evidence IDs resolve within the same question. Short questions use `points` for their suggested answers.

To rebuild the Odyssey-only patch from the original reviewed working JSON and TSV, run the following from the project root. The source files are supplied separately. The adapter compares all 238 pairs with the installed reader, maps by verse rather than the ten older section IDs and checks each quotation after matching the TSV's elision and dash punctuation. It writes only annotations and questions. The second command previews an update without applying it.

```sh
python scripts/prepare_odyssey_commentary.py path/to/greeklab-stage2-reviewed.json "path/to/Odyssey 22 - Greek and Literal Translation.tsv" > odyssey-notes.json
python manage.py import_content odyssey-notes.json --replace-existing
```

Check the patch before adding `--apply`. Existing IDs preserve learners' drafts. A question covering 22.60–88, for example, links to both sections 2 and 3. The source includes a short question on 22.116–125 but no separate passage essay for that extract.

### Electra and Herodotus 7

Electra evidence links to Greek `lines` by ID such as `l274`. The English remains aligned by section. Herodotus evidence links to numbered `units` such as `herodotus-220` and `p3`. Match `quote` to the reader exactly. A separate `source_quote` requires a `reading_note` explaining the difference. Herodotus 7.224.2 practice ends at Δαρείου δύο παῖδες while Learn retains the full subsection.

To rebuild just these two banks, use the separately supplied Stage 2 folder containing `greeklab-stage2-reviewed.json` and `research/legacy-source-audit.json`. Existing section IDs and source references must agree. For Herodotus short questions without explicit ranges, the adapter selects the continuous span of cited subsections. For an Electra short question without line numbers it uses the parent section.

```sh
python scripts/prepare_legacy_commentary.py path/to/stage2 > legacy-notes.json
python manage.py import_content legacy-notes.json --replace-existing
```

The second command checks the patch. Review it before adding `--apply`. The adapter leaves the section records and other books untouched.

### Grammar and assistance fields

- `examples`: objects with `greek` and `english` strings.
- `exercises`: objects with stable `id`, `prompt`, and `answer` strings. Exercise IDs must be unique within the topic. Draft answers use these IDs, so reordering does not move a user's answer to a different question.
- `glosses` (unseen/units) and `vocabulary` (composition): objects with `greek` and `english` strings.
- `hints`, `alternatives`, `points`, `quotations`, `section_ids`, `related_ids`, `topic_ids`: arrays of strings.

### Language course and vocabulary

Start new records at `draft` while they await review. To revise the existing material, export the relevant full objects from `data/content/catalog.json`, edit them and use the replacement workflow above. A replacement supplies the whole record. Keep the original lesson, card, exercise and task IDs when correcting the same material. Give unrelated work fresh IDs to avoid attaching old answers to new questions.

- Grammar uses an optional unique positive integer `lesson` for course order. Unnumbered topics follow the course. The `category` field groups the index. Use `related_ids` to link lessons. `pitfall` adds a short highlighted note.
- An optional `table` holds a caption, at least two headings, and one or more rows. Every cell is a non-empty plain string. The first cell is the row heading. Every row must have the same number of cells as the header.
- Use `deck` for a card collection and `category` for a theme. `greek` and `english` supply the card faces. `notes` can include a lemma, parsing or a usage note. Use `reference` for a readable label. For a link to the reader, supply `text_id`, `section_id` and `unit_id` together. The unit must belong to that section and the section to that text. Use the installed IDs even if your source file divides a work differently.
- Set `topic_ids` on cards, unseens and compositions to make them appear under related practice. For example, `["gl-grammar-participles"]` targets lesson 11. Use `origin: "composed"` for new Greek. Use the original author only when there is an actual ancient source. Existing exercises occupy numbers 1–12 per library and demos use 9001–9002. Check the current catalogue before allocating new numbers.

This optional field can be added to a grammar record.

```json
{
  "table": {
    "caption": "Present active of λύω",
    "headings": ["Person", "Indicative", "Subjunctive"],
    "rows": [["First plural", "λύομεν", "λύωμεν"]]
  }
}
```

#### Origin and review

The 28 numbered lessons follow the supplied syllabus. The new explanations, practice, 120 core cards and model answers are drafts. The six existing Herodotus topics retain their original records. Spot checks used [Goodell on participles](https://dcc.dickinson.edu/grammar/goodell/participles), [Goodell on the infinitive](https://dcc.dickinson.edu/grammar/goodell/infinitive) and the [LSJ entry for ῥιγόω](https://atlas.perseus.tufts.edu/dictionaries/entry/urn%3Acite2%3Ascaife-viewer%3Adictionaries.v1%3Alsj-n92403/). No human academic review is implied.

The Odyssey cards retain supplied vocabulary IDs, forms, contextual meanings and morphology. Matching used the verse number and a whole-word comparison ignoring case, accents and breathings. 475 of 532 entries matched. The other 57 remain in the authoring source for review. The 89 Herodotus cards use glosses in the installed Book 8 reading units. Counts represent cards, so a form may appear in more than one context.

## Prompt to give the separate content workflow

> Prepare a UTF-8 JSON import bundle for GreekLabs using the accompanying CONTENT_IMPORT.md and content-bundle.json template. Return schema_version 1 and only the collections needed. Use stable IDs; preserve existing text and section IDs when updating them. Supply exact references and source attributions. Use literal English translations and explicit Greek/English reading units. Clearly distinguish original, adapted and newly composed Greek. Set status to draft until reviewed. Do not include HTML, API credentials, frontend code or invented source quotations. Never present a placeholder as published material. Include all retained fields when intentionally replacing an existing record. Content quality and attribution must be checked separately before publication.

The validator checks structure, duplicates, foreign references, status values, required content and numbering. It does not verify ancient sources, scholarly interpretation, copyright permissions, OCR syllabus accuracy or translation quality.
