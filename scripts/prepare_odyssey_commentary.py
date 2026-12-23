"""Convert reviewed Odyssey 22 notes into a catalogue patch, leaving source files alone."""
import argparse
import csv
import json
from pathlib import Path
import re
import sys

BOOK = "odyssey-22"
CATALOG = Path(__file__).resolve().parents[1] / "data/content/catalog.json"


def index_verses(catalog, tsv):
    verses = {}
    for section in catalog["sections"]:
        if section["text_id"] != BOOK:
            continue
        for unit in section["units"]:
            n = unit["line_start"]
            if n in verses or n != unit["line_end"]:
                raise ValueError(f"Expected one unit for 22.{n}")
            verses[n] = section, unit

    with tsv.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f, delimiter="\t"))
    if len(rows) != 238 or len(verses) != len(rows):
        raise ValueError("Expected the complete set of 238 verses")
    for n, row in enumerate(rows, 1):
        section, unit = verses[n]
        if (int(row["Line"]), int(row["Section"]), row["Greek"], row["Literal English"]) != (
            n, section["number"], unit["greek"], unit["translation"]
        ):
            raise ValueError(f"Reading catalogue differs from TSV at 22.{n}")
    if {s["number"] for s, _ in verses.values()} != set(range(1, 9)):
        raise ValueError("Expected the eight TSV sections")
    return verses


def lines(reference):
    for part in reference.split(";"):
        match = re.fullmatch(r"22\.(\d+)(?:–(\d+))?", part)
        if not match:
            raise ValueError(f"Unrecognised Odyssey reference {reference}")
        start, end = match.groups()
        yield from range(int(start), int(end or start) + 1)


def convert(source, verses):
    if source["schema_version"] != "greeklab-stage2-working-1":
        raise ValueError("Unexpected authoring format")
    sections = {s["section_id"]: s for s in source["sections"] if s["text_id"] == BOOK}

    def book_sections(numbers):
        return list(dict.fromkeys(verses[n][0]["id"] for n in sorted(numbers)))

    def evidence(entry):
        n, = lines(entry["reference"])
        section, unit = verses[n]
        # Only the elision sign and dash differ in the two transcriptions.
        quote = entry["quote"].replace("ʼ", "᾽").replace("—", "--")
        if not quote or quote not in unit["greek"]:
            raise ValueError(f"Unmatched Greek quotation at 22.{n}: {quote}")
        return {**{k: v for k, v in entry.items() if k != "source_section_id"},
                "section_id": section["id"], "unit_id": unit["id"], "quote": quote}

    def base(item):
        if item["verification_status"] != "Reviewed":
            raise ValueError(f"Unreviewed item {item['id']}")
        return dict(id=item["id"], text_id=BOOK, status="draft", review_status="ai-reviewed")

    def question(item, kind):
        return {**base(item), "kind": kind, "question": item["prompt"],
                **{k: item[k] for k in ("marks", "suggested_plan", "assessment_note",
                                        "style_point_ids", "scope") if k in item}}

    def passage(item, kind, ref):
        start, *_, end = lines(ref)
        label = "Passage essay" if kind == "passage" else "Short question"
        return {**question(item, kind), "reference": ref, "title": f"{label} · {ref}",
                "line_start": start, "line_end": end, "section_ids": book_sections(lines(ref))}

    notes, questions = [], []
    for section in sections.values():
        for note in section["style_points"]:
            section_id, = book_sections(lines(note["reference"]))
            quotes = [evidence(e) for e in note["evidence"]]
            primary = next(e for e in quotes if e.get("evidence_role") != "context")
            fields = ("reference", "technique", "operation", "effect", "context",
                      "exam_relevance", "confidence", "qualification", "themes")
            notes.append({**base(note), **{k: note[k] for k in fields}, "section_id": section_id,
                          "unit_id": primary["unit_id"], "quote": primary["quote"], "evidence": quotes})
        for q in section["short_questions"]:
            ref, = re.findall(r"22\.\d+–\d+", q["prompt"])
            questions.append({**passage(q, "short", ref), "points": q["answer_points"]})

    for q in source["long_questions"]:
        if sections.keys() & set(q["section_ids"]):
            if not sections.keys() >= set(q["section_ids"]):
                raise ValueError(f"Mixed set texts for {q['id']}")
            questions.append(passage(q, "passage", q["reference"]))

    for q in source["contextual_essays"]:
        if q["text_id"] != BOOK:
            continue
        greek = [evidence(e) for e in q["greek_evidence"]]
        if any(e["source_id"] != "gl-src-context-murray-1919" for e in q["english_evidence"]):
            raise ValueError(f"Check wider reading attribution for {q['id']}")
        numbers = [n for e in greek for n in lines(e["reference"])]
        questions.append({**question(q, "contextual"), "title": q["prompt"],
                          "reference": "Odyssey 22.1–238 and wider reading",
                          "section_ids": book_sections(numbers), "greek_evidence": greek,
                          "english_source": "Wider reading summarised from A. T. Murray, The Odyssey (1919).",
                          "english_evidence": q["english_evidence"]})

    if not notes or not questions:
        raise ValueError("Odyssey notes or questions missing from source")
    return {"schema_version": 1, "annotations": notes, "questions": questions}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Reviewed Stage 2 JSON")
    parser.add_argument("tsv", type=Path, help="Odyssey 22 Greek and Literal Translation TSV")
    args = parser.parse_args()
    index = index_verses(json.loads(CATALOG.read_text(encoding="utf-8")), args.tsv)
    patch = convert(json.loads(args.source.read_text(encoding="utf-8")), index)
    json.dump(patch, sys.stdout, ensure_ascii=False, indent=2)
