"""Versioned, data-only content catalogue and strict import validation."""
import copy
import json
import re
from pathlib import Path
from django.conf import settings

COLLECTIONS = ('texts','sections','grammar','vocabulary','unseen','compositions','annotations','questions')
STATUSES = ('published','draft','sample')
DIFFICULTIES = ('foundation','developing','advanced')
IDENTIFIER = re.compile(r'^[a-z0-9][a-z0-9_-]*$')

class ContentError(ValueError):
    pass

def catalog_path():
    return Path(getattr(settings, 'CONTENT_CATALOG', settings.BASE_DIR / 'data/content/catalog.json'))

def read_json(path):
    def unique(pairs):
        out = {}
        for k,v in pairs:
            if k in out: raise ContentError(f'Duplicate JSON key: {k}')
            out[k]=v
        return out
    try:
        return json.loads(Path(path).read_text(encoding='utf-8'),object_pairs_hook=unique)
    except (ValueError,OSError) as exc:
        raise ContentError(f'Cannot read content: {exc}') from exc

def validate(c):
    errors=[]
    def err(path,message): errors.append(f'{path}: {message}')
    def string(obj,key,path,required=False):
        if key not in obj:
            if required: err(path+'.'+key,'required')
        elif not isinstance(obj[key],str) or (required and not obj[key].strip()): err(path+'.'+key,'must be a non-empty string' if required else 'must be a string')
    def strings(obj,key,path):
        if key in obj and (not isinstance(obj[key],list) or any(not isinstance(v,str) for v in obj[key])): err(path+'.'+key,'must be an array of strings')
    def enum(obj,key,values,path,required=False):
        if key in obj or required:
            if obj.get(key) not in values: err(path+'.'+key,'must be one of '+', '.join(values))
    def positive(obj,key,path,required=False):
        if key in obj or required:
            if type(obj.get(key)) is not int or obj[key]<1: err(path+'.'+key,'must be a positive integer')
    if not isinstance(c,dict): return ['Catalogue must be an object']
    if type(c.get('schema_version')) is not int or c['schema_version'] != 1: err('schema_version','must be 1')
    for k in c:
        if k not in (*COLLECTIONS,'schema_version'): err(k,'unknown collection')
    maps={}
    for group in COLLECTIONS:
        items=c.get(group)
        if not isinstance(items,list): err(group,'must be an array'); items=[]
        maps[group]={}
        for i,item in enumerate(items):
            path=f'{group}[{i}]'
            if not isinstance(item,dict): err(path,'must be an object'); continue
            string(item,'id',path,True); string(item,'title',path,group!='annotations')
            ident=item.get('id')
            if not isinstance(ident,str) or not IDENTIFIER.fullmatch(ident): err(path+'.id','use lowercase letters, digits, hyphens or underscores')
            elif ident in maps[group]: err(path+'.id',f'duplicate identifier {ident}')
            else: maps[group][ident]=item
            enum(item,'status',STATUSES,path,True)
            enum(item,'difficulty',DIFFICULTIES,path,group in ('unseen','compositions'))
            for key in ('author','genre','scope','description','reference','greek','translation','source','summary','explanation','category','english','model_greek','notes','format','quote','technique','effect','context','guidance','question','alignment_note','source_note'):
                string(item,key,path)
            for key in ('topic_ids','related_ids','hints','alternatives','points','quotations','section_ids'): strings(item,key,path)
            if group=='texts':
                for k in ('author','genre','scope'): string(item,k,path,True)
            if group in ('sections','unseen','compositions'): positive(item,'number',path,True)
            if group=='sections':
                string(item,'text_id',path,True);string(item,'reference',path,True)
                enum(item,'alignment',('line','sentence','subsection','section'),path,True)
                enum(item,'translation_type',('literal','supplied','literary'),path)
                for key in ('greek','translation'): string(item,key,path,item.get('status')=='published')
                for key in ('line_start','line_end'): positive(item,key,path)
                if ('line_start' in item) != ('line_end' in item): err(path,'line_start and line_end must be supplied together')
                if type(item.get('line_start')) is int and type(item.get('line_end')) is int and item['line_end']<item['line_start']: err(path,'line_end precedes line_start')
                units=item.get('units')
                if not isinstance(units,list): err(path+'.units','must be an array'); units=[]
                if item.get('status')=='published' and not units: err(path+'.units','published sections need at least one reading unit')
                ids=set(); last_end=0
                for j,u in enumerate(units):
                    up=f'{path}.units[{j}]'
                    if not isinstance(u,dict): err(up,'must be an object'); continue
                    for k in ('id','reference','greek','translation'): string(u,k,up,k in ('id','reference') or item.get('status')=='published')
                    uid=u.get('id')
                    if not isinstance(uid,str) or not IDENTIFIER.fullmatch(uid): err(up+'.id','invalid identifier')
                    elif uid in ids: err(up+'.id','duplicate unit identifier')
                    else: ids.add(uid)
                    for k in ('line_start','line_end'): positive(u,k,up)
                    if ('line_start' in u)!=('line_end' in u): err(up,'supply both line_start and line_end')
                    if type(u.get('line_start')) is int and type(u.get('line_end')) is int:
                        if u['line_start']<=last_end or u['line_end']<u['line_start']: err(up,'line ranges must increase without overlap')
                        if type(item.get('line_start')) is int and type(item.get('line_end')) is int and not item['line_start']<=u['line_start']<=u['line_end']<=item['line_end']: err(up,'line range outside section')
                        last_end=u['line_end']
                    validate_pairs(u,'glosses',('greek','english'),up,err)
                    validate_pairs(u,'grammar_notes',('topic_id','note'),up,err)
                lines=item.get('lines',[])
                if not isinstance(lines,list): err(path+'.lines','must be an array'); lines=[]
                previous=0; line_ids=set()
                for j,line in enumerate(lines):
                    lp=f'{path}.lines[{j}]'
                    if not isinstance(line,dict): err(lp,'must be an object');continue
                    for k in ('id','text'): string(line,k,lp,True)
                    string(line,'speaker',lp); positive(line,'number',lp,True)
                    n=line.get('number'); lid=line.get('id')
                    if not isinstance(lid,str) or not IDENTIFIER.fullmatch(lid) or lid in line_ids: err(lp+'.id','invalid or duplicate line identifier')
                    else: line_ids.add(lid)
                    if type(n) is int:
                        if n<=previous or (previous and n!=previous+1): err(lp+'.number','line numbers must be consecutive and increasing')
                        previous=n
                if lines and type(item.get('line_start')) is int and isinstance(lines[0],dict) and isinstance(lines[-1],dict):
                    if lines[0].get('number')!=item['line_start'] or lines[-1].get('number')!=item['line_end']: err(path+'.lines','numbers must match the section range')
            if group=='grammar':
                positive(item,'lesson',path)
                string(item,'pitfall',path)
                if 'table' in item:
                    table=item['table']
                    tp=path+'.table'
                    if not isinstance(table,dict):
                        err(tp,'must be an object')
                    else:
                        string(table,'caption',tp,True)
                        headings=table.get('headings')
                        rows=table.get('rows')
                        def filled(cells):
                            return isinstance(cells,list) and all(isinstance(v,str) and v.strip() for v in cells)
                        if not filled(headings) or len(headings)<2:
                            err(tp+'.headings','provide at least two non-empty column headings')
                        elif not isinstance(rows,list) or not rows:
                            err(tp+'.rows','provide at least one row')
                        else:
                            for n,row in enumerate(rows):
                                if not filled(row) or len(row)!=len(headings):
                                    err(f'{tp}.rows[{n}]','provide one non-empty string per column')
                string(item,'category',path,True);string(item,'explanation',path,item.get('status')=='published')
                validate_pairs(item,'examples',('greek','english'),path,err)
                validate_pairs(item,'exercises',('id','prompt','answer'),path,err)
                exercise_ids=set()
                for exercise in item.get('exercises',[]) if isinstance(item.get('exercises',[]),list) else []:
                    eid=exercise.get('id') if isinstance(exercise,dict) else None
                    if not isinstance(eid,str) or not IDENTIFIER.fullmatch(eid) or eid in exercise_ids: err(path+'.exercises','invalid or duplicate exercise id')
                    else: exercise_ids.add(eid)
            if group=='vocabulary':
                for k in ('category','deck','unit_id','section_id','text_id'): string(item,k,path)
                if any(k in item for k in ('section_id','unit_id','text_id')):
                    for k in ('section_id','text_id','unit_id'): string(item,k,path,True)
                for k in ('greek','english'): string(item,k,path,True)
            if group=='unseen':
                for k in ('author','genre','source'): string(item,k,path,True)
                enum(item,'origin',('original','adapted','composed'),path,True)
                for k in ('greek','translation'): string(item,k,path,item.get('status')=='published')
                validate_pairs(item,'glosses',('greek','english'),path,err)
            if group=='compositions':
                enum(item,'format',('sentences','continuous'),path,True)
                for k in ('english','model_greek'): string(item,k,path,item.get('status')=='published')
                validate_pairs(item,'vocabulary',('greek','english'),path,err)
            if group in ('annotations','questions'):
                string(item,'text_id',path,True)
                string(item,'review_status',path)
                if group=='annotations':
                    for k in ('section_id','reference','quote','technique','effect','context'): string(item,k,path,True)
                    string(item,'unit_id',path)
                    strings(item,'themes',path)
                    for k in ('operation','exam_relevance','confidence','qualification'): string(item,k,path)
                else:
                    string(item,'question',path,True);string(item,'reference',path,True)
                    enum(item,'kind',('passage','short','contextual'),path)
                    positive(item,'marks',path)
                    string(item,'assessment_note',path)
                    string(item,'english_source',path)
                    if item.get('kind') in ('passage','short') and 'excerpt_units' not in item:
                        for k in ('line_start','line_end'): positive(item,k,path,True)
    # Reference checks run after every index has been built.
    for group in COLLECTIONS:
        numbers=set()
        for ident,item in maps[group].items():
            path=f'{group}.{ident}'
            if group in ('sections','annotations','questions') and (not isinstance(item.get('text_id'),str) or item.get('text_id') not in maps['texts']): err(path+'.text_id','unknown set text')
            if group=='vocabulary' and 'section_id' in item:
                section_id = item.get('section_id')
                sec = maps['sections'].get(section_id) if isinstance(section_id,str) else None
                if not sec or item.get('text_id') != sec.get('text_id'):
                    err(path, 'vocabulary points to an invalid section or wrong text')
                elif not isinstance(sec.get('units'), list) or not any(
                    isinstance(u,dict) and u.get('id') == item.get('unit_id') for u in sec['units']
                ):
                    err(path, 'vocabulary references an unknown reading unit')
            if group=='grammar' and type(item.get('lesson')) is int:
                if item['lesson'] in numbers: err(path+'.lesson','duplicate lesson number')
                numbers.add(item['lesson'])
            if group in ('sections','unseen','compositions'):
                key=(str(item.get('text_id','')),str(item.get('number')))
                if key in numbers: err(path+'.number','duplicate number in collection/text')
                numbers.add(key)
            for field in ('topic_ids','related_ids'):
                for ref in item.get(field,[]) if isinstance(item.get(field,[]),list) else []:
                    if not isinstance(ref,str) or ref not in maps['grammar']: err(path+'.'+field,f'unknown grammar topic {ref}')
            refs=item.get('section_ids',[]) if group=='questions' else [item.get('section_id')] if group=='annotations' else []
            for ref in refs if isinstance(refs,list) else []:
                sec=maps['sections'].get(ref) if isinstance(ref,str) else None
                if not sec or sec.get('text_id')!=item.get('text_id'): err(path,'invalid section reference or wrong set text')
                elif group=='annotations' and item.get('unit_id'):
                    ids = [u.get('id') for key in ('units','lines')
                           if isinstance(sec.get(key), list) for u in sec[key] if isinstance(u,dict)]
                    if item['unit_id'] not in ids: err(path+'.unit_id','unknown reading unit')
            if group=='sections':
                for u in item.get('units',[]) if isinstance(item.get('units'),list) else []:
                    if not isinstance(u,dict): continue
                    for note in u.get('grammar_notes',[]) if isinstance(u.get('grammar_notes',[]),list) else []:
                        if isinstance(note,dict) and (not isinstance(note.get('topic_id'),str) or note.get('topic_id') not in maps['grammar']): err(path,'grammar annotation references an unknown topic')
    if not errors:
        validate_commentary(maps, err)
    return errors


def validate_commentary(maps, err):
    """Check richer question/annotation links after basic types and IDs are valid."""
    sections = maps['sections']
    units = {(s['id'], u['id']): u for s in sections.values() for u in s.get('units', [])}
    lines = {(s['id'], line['id']): line for s in sections.values() for line in s.get('lines', [])}

    def records(item, field, path, required):
        values = item.get(field, [])
        if not isinstance(values, list):
            err(path, f'{field} must be an array')
            return
        for record in values:
            if not isinstance(record, dict) or not all(
                isinstance(record.get(k), str) and record[k].strip() for k in required
            ):
                err(path, f'{field} requires ' + ', '.join(required))
                continue
            yield record

    def check_links(row, field, targets, path):
        ids = row.get(field, [])
        if not isinstance(ids, list) or any(not isinstance(i, str) or i not in targets for i in ids):
            err(path, f'unknown reference in {field}')

    def check_quote(e, parent, path):
        key = e['section_id'], e['unit_id']
        line = lines.get(key)
        greek = line['text'] if line else units.get(key, {}).get('greek', '')
        if (key not in units and key not in lines) or sections[e['section_id']]['text_id'] != parent['text_id']:
            err(path, 'invalid Greek evidence location')
        elif e['quote'] not in greek:
            err(path, 'quotation missing from referenced Greek unit')
        for k in ('source_quote', 'reading_note'):
            if k in e and not isinstance(e[k], str):
                err(path, f'{k} must be a string')
        if e.get('source_quote') and not e.get('reading_note'):
            err(path, 'source quotation difference requires a reading note')

    def check_prose(q, path):
        if q.get('kind') not in ('passage', 'short') or 'line_start' in q or 'line_end' in q:
            err(path, 'use either a verse range or a prose excerpt')
        refs = list(records(q, 'excerpt_units', path, ('section_id', 'unit_id')))
        sequence = [(s['id'], u['id']) for s in sorted(
            (s for s in sections.values() if s['text_id'] == q['text_id']), key=lambda s: s['number']
        ) for u in s['units']]
        keys = [(r['section_id'], r['unit_id']) for r in refs]
        first = sequence.index(keys[0]) if keys and keys[0] in sequence else -1
        if (first < 0 or list(dict.fromkeys(sid for sid, uid in keys)) != q.get('section_ids')
                or sequence[first:first+len(keys)] != keys):
            err(path, 'excerpt must match consecutive units in the linked sections')
            return
        for index, ref in enumerate(refs):
            if 'through' in ref:
                prefix = ref['through']
                if (index != len(keys)-1 or not isinstance(prefix, str) or not prefix.strip()
                        or not units[keys[index]].get('greek', '').startswith(prefix)):
                    err(path, 'invalid final Greek excerpt prefix')

    location = ('section_id', 'unit_id', 'quote', 'reference')
    for ident, note in maps['annotations'].items():
        path = 'annotations.' + ident
        primary = []
        for e in records(note, 'evidence', path, location):
            check_quote(e, note, path)
            if e.get('evidence_role') != 'context':
                primary.append(e)
                if e['section_id'] != note['section_id']:
                    err(path, 'primary evidence outside annotation section')
        if 'evidence' in note and not any(
            e['quote'] == note['quote'] and e['unit_id'] == note.get('unit_id') for e in primary
        ):
            err(path, 'missing primary quotation')

    for ident, q in maps['questions'].items():
        path = 'questions.' + ident
        linked = set(q.get('section_ids', []))
        if 'excerpt_units' in q:
            check_prose(q, path)
        elif q.get('kind') in ('passage', 'short'):
            start, end = q['line_start'], q['line_end']
            matches = []
            for s in sections.values():
                if s['text_id'] != q['text_id']:
                    continue
                if s.get('lines'):
                    numbers = [line['number'] for line in s['lines']]
                else:
                    numbers = [u['line_start'] for u in s['units']
                               if 'line_start' in u and u['line_start'] == u['line_end']]
                matches.extend((s['id'], n) for n in numbers if start <= n <= end)
            if (end < start or {s for s, n in matches} != linked or len(matches) != end-start+1
                    or len({n for s, n in matches}) != len(matches)):
                err(path, 'question range does not match its sections and verses')

        notes = {i for i, a in maps['annotations'].items() if a['text_id'] == q['text_id']}
        check_links(q, 'style_point_ids', notes, path)
        targets = {'style_point_ids': notes}
        cited = set()
        for key, fields in [('greek', location), ('english', ('reference', 'event_summary'))]:
            ids = set()
            for e in records(q, key+'_evidence', path, ('id', 'analysis', *fields)):
                if e['id'] in ids:
                    err(path, 'duplicate evidence identifier')
                ids.add(e['id'])
                if key == 'greek':
                    check_quote(e, q, path)
                    cited.add(e['section_id'])
            targets[key+'_evidence_ids'] = ids
        if q.get('kind') == 'contextual' and (not cited or cited != linked):
            err(path, 'section links must match contextual Greek evidence')

        if 'suggested_plan' in q:
            plan = q['suggested_plan']
            if not isinstance(plan, dict) or not plan.get('paragraphs'):
                err(path, 'suggested plan requires paragraphs')
                continue
            for p in records(plan, 'paragraphs', path, ('focus', 'argument')):
                for field, ids in targets.items():
                    check_links(p, field, ids, path)

def validate_pairs(item,key,fields,path,err):
    values=item.get(key,[])
    if not isinstance(values,list): err(path+'.'+key,'must be an array'); return
    for i,value in enumerate(values):
        if not isinstance(value,dict) or any(not isinstance(value.get(k),str) or not value[k].strip() for k in fields): err(f'{path}.{key}[{i}]','requires string fields: '+', '.join(fields))

def load_catalog():
    data=read_json(catalog_path())
    errors=validate(data)
    if errors: raise ContentError('\n'.join(errors))
    return data

def merge_catalog(current,incoming,replace=False):
    if not isinstance(incoming,dict) or incoming.get('schema_version')!=1: raise ContentError('Import must have schema_version 1')
    unknown=set(incoming)-set(COLLECTIONS)-{'schema_version'}
    if unknown: raise ContentError('Unknown collections: '+', '.join(sorted(unknown)))
    merged=copy.deepcopy(current)
    for group in COLLECTIONS:
        values=incoming.get(group,[])
        if not isinstance(values,list): raise ContentError(f'{group} must be an array')
        seen=set(); existing={item['id']:i for i,item in enumerate(merged[group])}
        for item in values:
            if not isinstance(item,dict) or not isinstance(item.get('id'),str): raise ContentError(f'{group}: every entry requires an id')
            ident=item['id']
            if ident in seen: raise ContentError(f'{group}: duplicate imported id {ident}')
            seen.add(ident)
            if ident in existing:
                if not replace: raise ContentError(f'{group}.{ident} already exists; use --replace-existing for intentional updates')
                merged[group][existing[ident]]=copy.deepcopy(item)
            else: merged[group].append(copy.deepcopy(item))
    errors=validate(merged)
    if errors: raise ContentError('\n'.join(errors))
    return merged
