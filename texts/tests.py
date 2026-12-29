import copy
import hashlib
import io
import json
import re
import tempfile
from pathlib import Path
from urllib.parse import urljoin
from django.conf import settings
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, override_settings
from texts.catalog import load_catalog, validate, merge_catalog, read_json, ContentError
from scripts.migrate_legacy_content import split_sections

class CatalogueTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass();cls.catalog=load_catalog()

    def test_catalogue_and_all_35_original_sections(self):
        self.assertEqual(validate(self.catalog),[])
        self.assertEqual(len(self.catalog['texts']),4)
        for text_id,gfile,efile in [('electra','electragr.txt','electratrans.txt'),('herodotus','herodgr.txt','herodtrans.txt')]:
            greek=split_sections((settings.BASE_DIR/gfile).read_text())
            english=split_sections((settings.BASE_DIR/efile).read_text())
            sections = [s for s in self.catalog['sections'] if s['text_id']==text_id]
            self.assertEqual({str(s['number']) for s in sections}, set(greek))
            for section in sections:
                number=str(section['number'])
                self.assertEqual(section['greek'],greek[number]['body'])
                self.assertEqual(section['translation'],english[number]['body'])
                self.assertTrue(section['translation'])

    def test_source_files_unchanged(self):
        manifest=json.loads((settings.BASE_DIR/'data/source-checksums.json').read_text())
        for path,digest in manifest.items():
            self.assertEqual(hashlib.sha256((settings.BASE_DIR/path).read_bytes()).hexdigest(),digest,path)

    def test_alignment_and_verse_ranges(self):
        for s in self.catalog['sections']:
            if s['text_id']=='electra':
                self.assertEqual(s['alignment'],'section')
                self.assertEqual([l['number'] for l in s['lines']],list(range(s['line_start'],s['line_end']+1)))
            elif s['text_id']=='herodotus':
                self.assertEqual(s['alignment'],'subsection')
                self.assertTrue(all(u['greek'] and u['translation'] for u in s['units']))
        s=next(s for s in self.catalog['sections'] if s['id']=='herodotus-209')
        self.assertEqual(len(s['units']),5)
        self.assertIn('While you have heard',s['units'][1]['translation'])

    def test_odyssey_literal_verse_pairs(self):
        book = self.client.get('/api/texts/odyssey-22/').json()
        self.assertEqual(book['status'], 'published')
        sections = sorted(book['sections'], key=lambda s: s['number'])
        self.assertEqual([s['number'] for s in sections], list(range(1, 9)))
        self.assertEqual([s['line_start'] for s in sections], [1, 34, 68, 99, 126, 160, 194, 211])
        verses = []
        for section in sections:
            self.assertEqual(section['alignment'], 'line')
            self.assertEqual(section['translation_type'], 'literal')
            units = section['units']
            self.assertEqual(section['greek'], '\n'.join(u['greek'] for u in units))
            self.assertEqual(section['translation'], '\n'.join(u['translation'] for u in units))
            self.assertEqual([u['line_start'] for u in units],
                             list(range(section['line_start'], section['line_end'] + 1)))
            verses.extend(units)
        self.assertEqual([u['line_end'] for u in verses], list(range(1, 239)))
        self.assertEqual([u['id'] for u in verses], [f'l{n}' for n in range(1, 239)])
        self.assertTrue(verses[4]['greek'].startswith('"οὗτος'))
        self.assertEqual(verses[-1]['translation'], 'both of Odysseus and of his glorious son.')

    def test_odyssey_commentary_matches_the_eight_reading_sections(self):
        sections = sorted((s for s in self.catalog['sections'] if s['text_id'] == 'odyssey-22'),
                          key=lambda s: s['number'])
        notes = [a for a in self.catalog['annotations'] if a['text_id'] == 'odyssey-22']
        questions = [q for q in self.catalog['questions'] if q['text_id'] == 'odyssey-22']
        verses = {u['line_start']: (s['id'], u) for s in sections for u in s['units']}
        self.assertEqual([sum(a['section_id'] == s['id'] for a in notes) for s in sections],
                         [10, 12, 10, 8, 13, 12, 8, 13])
        for a in notes:
            for part in a['reference'].split(';'):
                bounds = part.removeprefix('22.').split('–')
                for line in range(int(bounds[0]), int(bounds[-1]) + 1):
                    self.assertEqual(a['section_id'], verses[line][0])
        quotes = [e for a in notes for e in a['evidence']]
        self.assertEqual(len(quotes), 274)
        quotes.extend(e for q in questions for e in q.get('greek_evidence', []))
        self.assertEqual(len(quotes), 313)
        for e in quotes:
            section, unit = verses[int(e['reference'].removeprefix('22.'))]
            self.assertEqual((e['section_id'], e['unit_id']), (section, unit['id']))
            self.assertIn(e['quote'], unit['greek'])
        self.assertEqual([sum(q['kind'] == kind for q in questions)
                          for kind in ('passage', 'contextual', 'short')], [9, 4, 20])
        for q in questions:
            if q['kind'] == 'contextual':
                self.assertEqual(q['marks'], 20)
                self.assertEqual(set(q['section_ids']), {e['section_id'] for e in q['greek_evidence']})
                continue
            start, end = map(int, q['reference'].removeprefix('22.').split('–'))
            self.assertIn(q['reference'], q['question'])
            self.assertEqual((start, end), (q['line_start'], q['line_end']))
            self.assertEqual(q['section_ids'], list(dict.fromkeys(verses[i][0] for i in range(start, end+1))))
        self.assertEqual([q['reference'] for q in questions
                          if q.get('marks') == 15 and len(q['section_ids']) > 1],
                         ['22.60–88', '22.89–115', '22.178–204', '22.205–223'])

    def test_invalid_evidence_and_plan_links_fail_import(self):
        c = copy.deepcopy(self.catalog)
        a = next(a for a in c['annotations'] if a['text_id'] == 'odyssey-22')
        a['evidence'][0]['quote'] = 'unmatched'
        q = next(q for q in c['questions'] if q['reference'] == '22.60–88')
        q['section_ids'].pop()
        q['suggested_plan']['paragraphs'][0]['style_point_ids'] = ['missing']
        essay = next(q for q in c['questions'] if q.get('kind') == 'contextual')
        essay['suggested_plan']['paragraphs'][0]['greek_evidence_ids'] = [{}]
        essay['english_evidence'] = None
        errors = '\n'.join(validate(c))
        for message in ('quotation missing', 'question range', 'unknown reference in style_point_ids',
                        'unknown reference in greek_evidence_ids', 'english_evidence must be an array'):
            self.assertIn(message, errors)

    def test_original_sections_have_matched_style_points_and_questions(self):
        for book, counts, citations in [
            ('electra', [6, 7, 7, 7, 8, 7, 8, 6, 8, 6, 6, 7, 6, 7, 7], 322),
            ('herodotus', [4, 5, 7, 4, 6, 5, 4, 5, 4, 3, 4, 7, 4, 7, 4, 4, 6, 4, 6, 4], 259),
        ]:
            sections = sorted((s for s in self.catalog['sections'] if s['text_id'] == book),
                              key=lambda s: s['number'])
            notes = {a['id']: a for a in self.catalog['annotations'] if a['text_id'] == book}
            questions = [q for q in self.catalog['questions'] if q['text_id'] == book]
            self.assertEqual(len(sections), len(counts))
            self.assertEqual(sum(len(a['evidence']) for a in notes.values()), citations)
            self.assertEqual(sum(q.get('marks') == 15 for q in questions), 9)
            for s, count in zip(sections, counts):
                linked = [q for q in questions if s['id'] in q['section_ids']]
                self.assertEqual(sorted(q['kind'] for q in linked), ['passage', 'short', 'short'])
                for q in linked:
                    self.assertEqual({notes[key]['section_id'] for key in q['style_point_ids']},
                                     set(q['section_ids']))
                local = [a for a in notes.values() if a['section_id'] == s['id']]
                self.assertEqual(len(local), count)
                if book == 'electra':
                    locations = {l['id']: (f"Electra {l['number']}", l['text']) for l in s['lines']}
                else:
                    locations = {u['id']: (u['reference'], u['greek']) for u in s['units']}
                for a in local:
                    for e in a['evidence']:
                        ref, greek = locations[e['unit_id']]
                        self.assertEqual(e['section_id'], s['id'])
                        self.assertEqual(e['reference'], ref)
                        self.assertIn(e['quote'], greek)

    def test_reject_bad_prose_ranges_and_wrong_verse(self):
        c = copy.deepcopy(self.catalog)
        notes = [a for a in c['annotations'] if a['section_id'] == 'electra-1']
        notes[0]['evidence'][0]['unit_id'] = 'l14'
        excerpts = [q['excerpt_units'] for q in c['questions']
                    if q.get('excerpt_units') and q['kind'] == 'passage']
        excerpts[0].pop(1)
        excerpts[1][-1]['through'] = 'wrong endpoint'
        excerpts[2][0]['unit_id'] = 'p100'
        errors = '\n'.join(validate(c))
        self.assertIn('quotation missing', errors)
        self.assertIn('invalid final Greek excerpt prefix', errors)
        self.assertEqual(errors.count('excerpt must match consecutive units'), 2)

    def test_missing_and_duplicate_identifiers(self):
        c=copy.deepcopy(self.catalog);c['unseen'].append(copy.deepcopy(c['unseen'][0]))
        self.assertIn('duplicate identifier','\n'.join(validate(c)))
        c=copy.deepcopy(self.catalog);del c['texts'][0]['title']
        self.assertIn('title: required','\n'.join(validate(c)))

    def test_invalid_references_and_line_numbers(self):
        c=copy.deepcopy(self.catalog);c['sections'][0]['text_id']='missing'
        self.assertIn('unknown set text','\n'.join(validate(c)))
        c=copy.deepcopy(self.catalog);c['sections'][0]['lines'][1]['number']=1
        self.assertIn('consecutive and increasing','\n'.join(validate(c)))
        c=copy.deepcopy(self.catalog);c['sections'][0]['units'][0].update(line_start=20,line_end=21)
        self.assertIn('outside section','\n'.join(validate(c)))
        c=copy.deepcopy(self.catalog);c['unseen'][0]['topic_ids']=['unknown']
        self.assertIn('unknown grammar topic','\n'.join(validate(c)))

    def test_malformed_fields_report_errors_instead_of_crashing(self):
        for group,field,values in [('sections','text_id',[[],{},None,8]),('sections','units',[{},None,'x']),('sections','lines',[{},None,'x']),('unseen','number',[True,-1,'2']),('grammar','examples',['x',{}]),('grammar','related_ids',[True,{}]),('annotations','text_id',[[]])]:
            for value in values:
                c=copy.deepcopy(self.catalog)
                if not c[group]:c[group]=[{'id':'invalid','status':'draft'}]
                c[group][0][field]=value
                self.assertTrue(validate(c),(group,field,value))

    def test_annotations_and_questions_reference_correct_text(self):
        c=copy.deepcopy(self.catalog)
        c['annotations']=[dict(id='test-note',status='sample',text_id='herodotus',section_id='electra-1',reference='1',quote='fixture',technique='fixture',effect='fixture',context='fixture')]
        self.assertIn('wrong set text','\n'.join(validate(c)))
        c['annotations'][0]['text_id']='electra';c['annotations'][0]['unit_id']='missing'
        self.assertIn('unknown reading unit','\n'.join(validate(c)))
        c['questions']=[dict(id='test-question',title='Fixture',status='sample',text_id='electra',reference='1',question='Fixture',section_ids=['herodotus-207'])]
        self.assertIn('wrong set text','\n'.join(validate(c)))

    def test_published_requires_real_content(self):
        c=copy.deepcopy(self.catalog);c['unseen'][0]['status']='published'
        errors='\n'.join(validate(c));self.assertIn('greek',errors);self.assertIn('translation',errors)

    def test_merge_does_not_overwrite_unrelated_content(self):
        count=len(self.catalog['unseen'])
        next_number=max(i['number'] for i in self.catalog['unseen'])+1
        patch={'schema_version':1,'unseen':[dict(self.catalog['unseen'][0],id='new-unseen',number=next_number)]}
        merged=merge_catalog(self.catalog,patch)
        self.assertEqual(merged['sections'],self.catalog['sections'])
        self.assertEqual(merged['unseen'][:-1],self.catalog['unseen'])
        self.assertEqual(len(merged['unseen']),count+1)
        self.assertEqual(len(self.catalog['unseen']),count)
        with self.assertRaises(ContentError):merge_catalog(self.catalog,{'schema_version':1,'unseen':[self.catalog['unseen'][0]]})
        with self.assertRaises(ContentError):merge_catalog(self.catalog,{'schema_version':1,'unseen':[patch['unseen'][0]]*2})

    def test_400_exercises_validate_without_frontend_changes(self):
        patch={'schema_version':1,'unseen':[],'compositions':[]}
        for group in ('unseen','compositions'):
            start=max(i['number'] for i in self.catalog[group])+1
            for n in range(start,start+200):patch[group].append(dict(self.catalog[group][0],id=f'fixture-{group}-{n}',number=n))
        merged=merge_catalog(self.catalog,patch)
        self.assertEqual(validate(merged),[])
        for group in patch.keys()-{'schema_version'}:
            self.assertEqual(len(merged[group]),len(self.catalog[group])+200)

    def test_language_import_checks_lessons_tables_and_card_links(self):
        first,second=[g for g in self.catalog['grammar'] if 'table' in g][:2]
        word=next(v for v in self.catalog['vocabulary'] if 'unit_id' in v)
        for group,record,message in [
            ('grammar',dict(second,lesson=first['lesson']),'duplicate lesson'),
            ('grammar',dict(first,table=None),'must be an object'),
            ('grammar',dict(first,table=dict(first['table'],rows=[['missing cells']])),'per column'),
            ('grammar',dict(first,table=dict(first['table'],headings=['',[]])),'column headings'),
            ('vocabulary',dict(word,unit_id='missing'),'unknown reading unit'),
            ('vocabulary',dict(word,text_id='missing'),'wrong text'),
        ]:
            with self.subTest(message=message), self.assertRaisesRegex(ContentError,message):
                merge_catalog(self.catalog,{'schema_version':1,group:[record]},replace=True)

    def test_draft_course_coverage(self):
        lessons=[g for g in self.catalog['grammar'] if 'lesson' in g]
        self.assertTrue(set(range(1,29)).issubset({g['lesson'] for g in lessons}))
        for g in lessons:
            self.assertTrue(g['explanation'] and g['examples'] and g['exercises'],g['id'])
        for group in ('unseen','compositions'):
            entries=[i for i in self.catalog[group] if i['id'].startswith('gl-')]
            self.assertGreaterEqual(len(entries),12)
            for item in entries:
                self.assertTrue(item['topic_ids'] and item['hints'] and item['notes'])
                if group=='unseen':
                    self.assertEqual(item['origin'],'composed')
                    self.assertTrue(item['greek'] and item['translation'])
                else:
                    self.assertTrue(item['english'] and item['model_greek'] and item['alternatives'])
        self.assertEqual({i['format'] for i in entries},{'sentences','continuous'})

    def test_import_is_dry_run_and_apply_is_backed_up(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);target=root/'catalog.json';target.write_text(json.dumps(self.catalog))
            patch=root/'patch.json';patch.write_text(json.dumps({'schema_version':1,'grammar':[dict(self.catalog['grammar'][0],id='new-topic')]}))
            original=target.read_bytes()
            with override_settings(CONTENT_CATALOG=target,BASE_DIR=root):
                call_command('import_content',str(patch),stdout=io.StringIO())
                self.assertEqual(target.read_bytes(),original)
                call_command('import_content',str(patch),apply=True,stdout=io.StringIO())
                self.assertEqual(load_catalog()['grammar'], self.catalog['grammar'] + [dict(self.catalog['grammar'][0], id='new-topic')])
                backups=list((root/'backups/content').glob('*.json'));self.assertEqual(len(backups),1)
                self.assertEqual(backups[0].read_bytes(),original)
                after=target.read_bytes()
                with self.assertRaises(CommandError):call_command('import_content',str(patch),apply=True,stdout=io.StringIO())
                self.assertEqual(target.read_bytes(),after)
                call_command('import_content',str(patch),apply=True,replace_existing=True,stdout=io.StringIO())
                self.assertEqual(load_catalog()['grammar'], self.catalog['grammar'] + [dict(self.catalog['grammar'][0], id='new-topic')])

    def test_herodotus_8_mock_content_is_aligned_and_linked(self):
        book = self.client.get('/api/texts/herodotus-8/').json()
        sections = sorted((s for s in book['sections'] if 6 <= s['number'] <= 17),
                          key=lambda s: s['number'])
        self.assertEqual([s['number'] for s in sections], list(range(6, 18)))
        counts = [2, 2, 3, 1, 3, 3, 2, 1, 2, 2, 3, 1]
        units = {}
        for section, count in zip(sections, counts):
            n = section['number']
            self.assertEqual(section['id'], f'herodotus-8-{n}')
            self.assertEqual(section['alignment'], 'subsection')
            self.assertEqual(section['translation_type'], 'literal')
            self.assertEqual([u['id'] for u in section['units']], [f'p{i}' for i in range(1, count + 1)])
            self.assertEqual([u['reference'] for u in section['units']],
                             [f'8.{n}.{i}' for i in range(1, count + 1)])
            self.assertEqual(section['greek'], '\n\n'.join(u['greek'] for u in section['units']))
            self.assertEqual(section['translation'], '\n\n'.join(u['translation'] for u in section['units']))
            for unit in section['units']:
                self.assertTrue(unit['greek'] and unit['translation'] and unit['grammar_notes'] and unit['glosses'])
                units[(section['id'], unit['id'])] = unit

        annotated = set()
        for note in self.catalog['annotations']:
            key = (note['section_id'], note.get('unit_id'))
            if note['text_id'] == 'herodotus-8' and key in units:
                self.assertIn(note['quote'], units[key]['greek'])
                annotated.add(key)
        self.assertEqual(annotated, set(units))

        short_units, essay_units = set(), set()
        for question in self.catalog['questions']:
            if question['text_id'] != 'herodotus-8':
                continue
            excerpt = {(ref['section_id'], ref['unit_id']) for ref in question.get('excerpt_units', [])}
            excerpt &= units.keys()
            if not excerpt:
                continue
            if question['kind'] == 'short':
                self.assertTrue(question['points'])
                short_units.update(excerpt)
            elif question['kind'] == 'passage' and question.get('marks') == 15:
                self.assertGreaterEqual(len(question['suggested_plan']['paragraphs']), 3)
                essay_units.update(excerpt)
        self.assertEqual(short_units, set(units))
        self.assertEqual(essay_units, set(units))

    def test_duplicate_json_properties_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'bad.json';path.write_text('{"schema_version":1,"schema_version":1}')
            with self.assertRaises(ContentError):read_json(path)

    def test_web_routes_and_retired_markers(self):
        self.assertRedirects(self.client.get('/'),'/revision/')
        self.assertContains(self.client.get('/revision/'),'GreekLabs')
        self.assertEqual(self.client.get('/api/catalog/').status_code,200)
        self.assertEqual(len(self.client.get('/api/texts/').json()),4)
        book = self.client.get('/api/texts/herodotus-8/').json()
        self.assertEqual(book['id'], 'herodotus-8')
        self.assertEqual(book['sections'], [s for s in self.catalog['sections']
                                            if s['text_id'] == 'herodotus-8'])
        self.assertEqual(self.client.get('/api/texts/missing/').status_code,404)
        for path in ['/api/mark-translation','/api/mark-essay']:
            self.assertEqual(self.client.post(path,data='{}',content_type='application/json').status_code,404)
        self.assertEqual(self.client.post('/api/catalog/').status_code,405)

    def test_bad_catalogue_yields_safe_error(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'bad.json';path.write_text('not json')
            with override_settings(CONTENT_CATALOG=path):
                response=self.client.get('/api/catalog/')
                self.assertEqual(response.status_code,503)
                self.assertNotIn(temp,response.content.decode())

    def test_pages_export_preserves_content_and_uses_project_relative_urls(self):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / 'greeklabs'
            call_command('export_pages', output=target, stdout=io.StringIO())
            self.assertEqual(json.loads((target / 'data/catalog.json').read_text()), self.catalog)
            html = (target / 'index.html').read_text()
            self.assertIn('content="./data/catalog.json"', html)
            self.assertNotIn('/api/catalog/', html)
            version = re.search(r'src="static/([0-9a-f]{16})/js/main.js"', html).group(1)
            for url in re.findall(r'(?:href|src)="([^"]+)"', html):
                if url.startswith('#'):
                    continue
                self.assertTrue(url.startswith(f'static/{version}/'), url)
                resolved = urljoin('https://example.github.io/greeklabs/', url)
                self.assertTrue(resolved.startswith('https://example.github.io/greeklabs/'), resolved)
                self.assertTrue((target / url).is_file(), url)
            for file in (settings.BASE_DIR / 'static').rglob('*'):
                if file.is_file():
                    relative = file.relative_to(settings.BASE_DIR / 'static')
                    for assets in (target / 'static', target / 'static' / version):
                        self.assertEqual((assets / relative).read_bytes(), file.read_bytes())
            self.assertEqual({p.name for p in target.iterdir()}, {'index.html','static','data','.nojekyll','.greeklabs-export'})
            call_command('export_pages', output=target, stdout=io.StringIO())
            self.assertEqual((target / 'index.html').read_text(), html)
            # The export's storage settings must not change the local Django shell.
            self.assertContains(self.client.get('/revision/'), 'href="/static/css/app.css"')
            self.assertContains(self.client.get('/revision/'), 'content="/api/catalog/"')

    def test_invalid_content_does_not_replace_previous_pages_export(self):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / 'site'
            call_command('export_pages', output=target, stdout=io.StringIO())
            previous = (target / 'data/catalog.json').read_bytes()
            invalid = Path(temp) / 'invalid.json'
            invalid.write_text('{"schema_version": 999}')
            with override_settings(CONTENT_CATALOG=invalid), self.assertRaises(CommandError):
                call_command('export_pages', output=target, stdout=io.StringIO())
            self.assertEqual((target / 'data/catalog.json').read_bytes(), previous)

    def test_pages_export_refuses_source_or_unmanaged_directories(self):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp)
            existing = target / 'keep.txt'
            existing.write_text('Do not delete')
            with self.assertRaises(CommandError):
                call_command('export_pages', output=target, stdout=io.StringIO())
            self.assertEqual(existing.read_text(), 'Do not delete')
        for path in (settings.BASE_DIR, settings.BASE_DIR / 'static' / 'export'):
            with self.assertRaises(CommandError):
                call_command('export_pages', output=path, stdout=io.StringIO())
