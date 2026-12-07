import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectLoaf,planGptgif,inspectPngspeak,recommendContainer,makeLocalRecipe,summarizeTranscript,parseVtt,generateCreatorPack} from '../analysis.mjs';

test('LoaF checksum follows the reference ASCII-hex payload rule',()=>{const payload='deadbeef';const hash=createHash('sha256').update(payload,'ascii').digest('hex');assert.equal(inspectLoaf(`SHA256(-)=${hash} ${payload}`).checksumValid,true);assert.equal(inspectLoaf(`SHA256(-)=${'0'.repeat(64)} ${payload}`).checksumValid,false);});
test('gptgif plan uses 80x60 glyph capacity',()=>{const r=planGptgif({inputBytes:2400});assert.equal(r.charsPerFrame,4800);assert.equal(r.hexCharacters,4800);assert.equal(r.frames,1);});
test('pngspeak detects round-trip risk while recognizing the implemented decoder',()=>{assert.equal(inspectPngspeak({inputBytes:30,width:10,height:10,metadataPreserved:true}).roundTripSupportedByReference,true);assert.equal(inspectPngspeak({inputBytes:30,width:10,height:10,metadataPreserved:true}).risk,'low');assert.equal(inspectPngspeak({inputBytes:30,width:10,height:10,resized:true}).risk,'high');});
test('container chooser prefers LoaF for extractable archives',()=>{assert.equal(recommendContainer({inputBytes:100,needsExtraction:true}).recommendation,'LoaF');});
test('recipes quote paths and do not claim to execute',()=>{const r=makeLocalRecipe({format:'loaf',inputPath:"a file's.txt"});assert.match(r.commands[0],/\\'/);const png=makeLocalRecipe({format:'pngspeak',inputPath:'sample.png',outputPath:'round-trip'});assert.equal(png.commands.length,3);assert.match(png.commands[1],/-d/);});
test('transcript scorer provides deterministic hooks',()=>{const r=summarizeTranscript({text:'The short opening sentence is clear. Here is the surprising reason this project changed everything for small independent creators.'});assert.ok(r.candidates[0].score>0);});
test('VTT parser extracts cue timing and text',()=>{assert.deepEqual(parseVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello <b>world</b>!'),[{start:'00:00:01.000',end:'00:00:02.500',text:'Hello world!'}]);});
test('creator pack returns drafts and rights reminder',()=>{const p=generateCreatorPack({title:'Demo',transcript:'This is a sufficiently long sample sentence to provide a usable clip caption and edit note.'});assert.equal(p.title,'Demo');assert.ok(p.rightsReminder);});
