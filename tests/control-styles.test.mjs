import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');

// Source-level regression guards, not rendered/Safari tests.
test('hover-only rules are all gated by available hover and actual pointer modality',()=>{
  const block=css.match(/@media \(any-hover: hover\) and \(any-pointer: fine\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(block,'Expected a dedicated hover media query');
  assert.doesNotMatch(css.replace(block[0],''),/:hover\b/,'No ungated :hover rule may remain');
  const selectors=block[1].match(/[^{}]+(?=\{)/g);
  assert.ok(selectors?.length);
  for(const list of selectors){
    for(const selector of list.split(',')){
      assert.match(selector.trim(),/^:where\(:root:not\(\[data-input-mode="contact"\]\)\) /);
      assert.match(selector,/:hover$/m);
    }
  }
});

test('rotation state and resume emphasis no longer depend on focus',()=>{
  const rotation=css.match(/\.drone-button\[aria-pressed=true\]\{([^}]+)\}/);
  const primary=css.match(/#resumeGame #resumeButton\{([^}]+)\}/);
  assert.match(rotation?.[1]??'',/text-decoration:underline/);
  assert.match(primary?.[1]??'',/text-decoration:underline/);
  assert.doesNotMatch(css,/\[aria-pressed=true\],\.drone-button:focus-visible/);
  assert.doesNotMatch(css,/#resumeGame #resumeButton,#resumeGame \.resume-actions \.button:focus-visible/);
  assert.match(css,/\.drone-button:focus-visible::before,\s*#resumeGame \.resume-actions \.button:focus-visible::before\{[^}]*height:2px;[^}]*background:var\(--focus\)/);
  assert.match(css,/@media \(forced-colors: active\)\{[^}]*outline:2px solid Highlight/);
});

test('core controls retain native button semantics and tap target dimensions',()=>{
  for(const id of ['droneToggle','resumeButton','freshButton','viewPlay','viewRoom','fullscreenToggle']){
    const tag=html.match(new RegExp('<button[^>]*id="'+id+'"[^>]*>'))?.[0];
    assert.ok(tag,id);
    assert.match(tag,/type="button"/);
  }
  assert.match(html,/<button[^>]*id="droneToggle"[^>]*aria-pressed="false"/);
  assert.match(html,/<canvas[^>]*id="boardCanvas"[^>]*tabindex="0"/);
  assert.match(css,/\.drone-button\{[^}]*min-height:44px/);
  assert.match(css,/#resumeGame \.resume-actions \.button\{[^}]*min-height:44px/);
  assert.match(css,/\.view-modes button\{[^}]*min-height:44px/);
  assert.match(css,/\.view-button\{[^}]*min-height:44px/);
});
