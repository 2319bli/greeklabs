"""Prepare only Electra and Herodotus VII from the reviewed Stage 2 directory."""
import argparse
import json
from pathlib import Path
import re
import sys

CATALOG = Path(__file__).resolve().parents[1] / "data/content/catalog.json"
TEXTS = ("electra", "herodotus")


def base(item, text_id):
    if item["verification_status"] != "Reviewed":
        raise ValueError(f"Unreviewed record {item['id']}")
    return dict(id=item["id"], text_id=text_id, status="draft", review_status="ai-reviewed")


def quotation(entry, section, issues):
    """Anchor a citation to the exact installed words. Retain documented edition differences."""
    sid, uid = section["id"], entry["unit_id"]
    if entry.get("source_section_id", sid) != sid:
        raise ValueError(f"Wrong section for {entry['reference']}")
    if section["text_id"] == "electra":
        line, = (line for line in section["lines"] if line["id"] == uid)
        greek, ref = line["text"], f"Electra {line['number']}"
    else:
        unit, = (unit for unit in section["units"] if unit["id"] == uid)
        greek, ref = unit["greek"], unit["reference"]
    if ref != entry["reference"]:
        raise ValueError(f"Wrong location for {entry['reference']}")
    result = dict(section_id=sid, unit_id=uid, reference=ref)
    quote = entry["quote"]
    issue = issues.get((sid, uid))
    if issue and issue["legacy"] in greek:
        if issue["kind"] == "punctuation_difference" and issue["comparison"].endswith(quote):
            result["source_quote"] = quote
            result["reading_note"] = "Storr ends line 274 with a raised dot. The reader uses a full stop."
            quote = issue["legacy"][-len(quote):]
        elif issue.get("proposed_correct_reading", "") and issue["proposed_correct_reading"] in quote:
            result["source_quote"] = quote
            result["reading_note"] = "The analysis follows the Perseus correction τὸν βασιλέα. The reader retains τὴν βασιλέα."
            quote = quote.replace(issue["proposed_correct_reading"], issue["legacy"])
        elif issue["kind"] == "shared_digital_diacritic_omission" and issue["legacy"] in quote:
            result["reading_note"] = "Godley’s print reads πολλῷ μᾶλλον. The reader and the digital edition have πολλῶ μᾶλλον."
    if quote not in greek:
        quote = quote.replace("ʼ", "᾽")
    if ref == "7.209.5" and quote.endswith("λέγω.") and greek.endswith("λέγω”."):
        quote = quote[:-1] + "”."
    if not quote or quote not in greek:
        raise ValueError(f"Unmatched quotation at {ref}: {quote}")
    return dict(result, quote=quote)


def student_notes(note):
    """Keep textual cautions, without duplicating the editorial log beside the reading note."""
    fields = ("reference", "technique", "operation", "effect", "context",
              "exam_relevance", "confidence", "qualification", "themes")
    result = {k: note[k] for k in fields}
    if note["id"] == "s2-electra-254-274-sp06":
        result["qualification"] = note["qualification"].partition(" Exact digital punctuation")[0]
    elif note["id"] == "s2-hdt07-220-sp04" and "Greek fallback" in note["context"]:
        result["context"] = "The article before ‘king’ differs between Godley’s printed text and the corrected Perseus edition."
        result["qualification"] = "The wording is a reported oracle. The analysis follows the corrected article and offers no new metrical scansion."
    elif note["id"] == "s2-hdt07-223-sp03" and "fallback" in note["context"]:
        result["context"] = "The quotation follows the digital reading of the comparative phrase."
        result["qualification"] = note["qualification"].removeprefix(
            "The digital comparative wording is not silently corrected to the reported print form. ")
    return result


def passage(item, selected, points, limits, short_number=None):
    first, last = selected[0], selected[-1]
    text_id = first["text_id"]
    sid_list = [s["id"] for s in selected]
    linked = [points[key] for key in item["style_point_ids"]]
    if {a["section_id"] for a in linked} != set(sid_list):
        raise ValueError(f"Style points do not cover the stated sections in {item['id']}")
    record = dict(base(item, text_id), question=item["prompt"], section_ids=sid_list,
                  style_point_ids=item["style_point_ids"], kind="short" if short_number else "passage")
    if short_number:
        label = f"Short question {short_number}"
        record["points"] = item["answer_points"]
    else:
        label = "Passage essay"
        for key in ("marks", "assessment_note", "suggested_plan"):
            record[key] = item[key]

    if text_id == "electra":
        start, end = first["line_start"], last["line_end"]
        match = re.search(r"(\d+)–(\d+)", item["prompt"] if short_number else item["reference"])
        if match:
            start, end = map(int, match.groups())
        if not (first["line_start"] <= start <= first["line_end"] and
                last["line_start"] <= end <= last["line_end"]):
            raise ValueError(f"Invalid verse range in {item['id']}")
        ref = f"Electra {start}–{end}"
        record.update(line_start=start, line_end=end)
    else:
        # Short prompts often omit a range. Include the continuous span of their evidence.
        units = [(s["id"], u) for s in selected for u in s["units"]]
        if short_number:
            cited = {e["unit_id"] for a in linked for e in a["evidence"]}
            indices = [i for i, (_, u) in enumerate(units) if u["id"] in cited]
            units = units[min(indices):max(indices)+1]
        start, end = units[0][1]["reference"], units[-1][1]["reference"]
        ref = start if start == end else f"{start}–{end}"
        if not short_number:
            ref = item["reference"]
            chapter_range = f"{first['reference']}–{last['number']}"
            if ref.split(",")[0] not in (chapter_range, f"{start}–{end}"):
                raise ValueError(f"Unexpected prose range in {item['id']}")
        record["excerpt_units"] = []
        for sid, unit in units:
            location = dict(section_id=sid, unit_id=unit["id"])
            prefix = limits.get((sid, unit["id"]))
            if prefix:
                if not unit["greek"].startswith(prefix):
                    raise ValueError(f"Assessment boundary changed at {unit['reference']}")
                location["through"] = prefix
                if short_number:
                    ref += " (opening)"
            record["excerpt_units"].append(location)
    return dict(record, reference=ref, title=f"{label} · {ref.split(',')[0]}")


def convert(catalog, source, audit):
    if source["schema_version"] != "greeklab-stage2-working-1":
        raise ValueError("Unexpected authoring format")
    installed = {s["id"]: s for s in catalog["sections"] if s["text_id"] in TEXTS}
    reviewed = {s["section_id"]: s for s in source["sections"] if s["text_id"] in TEXTS}
    if installed.keys() != reviewed.keys() or len(installed) != 35:
        raise ValueError("Expected the 35 original Electra and Herodotus VII sections")
    issues = {(i["section_id"], i["unit_id"]): i for i in audit["source_issues"] if "legacy" in i}
    limits = {(o["section_id"], o["unit_id"]): o["included_prefix"]
              for o in source["assessment_scope"]["overrides"] if o["text_id"] in TEXTS}
    if not limits.get(("herodotus-224", "p2")):
        raise ValueError("Missing the prescribed endpoint at 7.224.2")

    annotations, questions = [], []
    for sid, section in installed.items():
        original = reviewed[sid]
        if (original["text_id"] != section["text_id"] or
                original["reference"] != section["reference"].replace("Lines ", "Electra ")):
            raise ValueError(f"Section boundary mismatch at {sid}")
        for note in original["style_points"]:
            if note["section_id"] != sid or note["text_id"] != section["text_id"]:
                raise ValueError(f"Wrong section in {note['id']}")
            evidence = [quotation(e, section, issues) for e in note["evidence"]]
            for e in evidence:
                prefix = limits.get((sid, e["unit_id"]))
                if prefix and e["quote"] not in prefix:
                    raise ValueError(f"Out-of-scope evidence in {note['id']}")
            annotations.append({**base(note, section["text_id"]), **student_notes(note),
                                "section_id": sid, "unit_id": evidence[0]["unit_id"],
                                "quote": evidence[0]["quote"], "evidence": evidence})

    points = {a["id"]: a for a in annotations}
    for sid, section in installed.items():
        for number, q in enumerate(reviewed[sid]["short_questions"], 1):
            questions.append(passage(q, [section], points, limits, number))
    for q in source["long_questions"]:
        if installed.keys() & set(q["section_ids"]):
            questions.append(passage(q, [installed[sid] for sid in q["section_ids"]], points, limits))
    return {"schema_version": 1, "annotations": annotations, "questions": questions}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage2", type=Path, help="Directory with reviewed JSON and source audit")
    args = parser.parse_args()
    source = json.loads((args.stage2 / "greeklab-stage2-reviewed.json").read_text(encoding="utf-8"))
    audit = json.loads((args.stage2 / "research/legacy-source-audit.json").read_text(encoding="utf-8"))
    patch = convert(json.loads(CATALOG.read_text(encoding="utf-8")), source, audit)
    json.dump(patch, sys.stdout, ensure_ascii=False, indent=2)
