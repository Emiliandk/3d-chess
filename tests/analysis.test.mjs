import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLine} from '../analysis-rules.js';
import {readScore,comparison,formatScore} from '../analysis.js';
test('scores use white perspective and discard bounds or missing PV',()=>{
  const line='info depth 11 seldepth 18 multipv 1 score cp -41 nodes 2123 pv e7e5 g1f3';
  const s=readScore(line,1);
  assert.equal(formatScore(s),'+0,41');
  assert.equal(comparison(s,readScore(line,2)),'Ændring for hvid: -0,82 bønder.');
  assert.equal(readScore(line.replace('nodes','upperbound nodes'),1),null);
  assert.equal(readScore('info depth 20 score cp 30',0),null);
  assert.equal(formatScore(readScore(line.replace('cp -41','mate 4'),1)),'Sort har mat i 4');
});
test('review validates every displayed move without changing the transcript',()=>{
  const history=['e2e4'];
  assert.equal(validateLine(history,['e7e5','g1f3']).line,'1… e7–e5 2. Ng1–f3');
  assert.equal(validateLine(history,['e7e5','g1g5']).ok,false);
  assert.deepEqual(history,['e2e4']);
  assert.equal(validateLine(['f2f3','e7e5','g2g4'],['d8h4']).terminal,'Sort vinder');
  assert.equal(validateLine(['e2e4','a7a6','e4e5','d7d5'],['e5d6']).line,'3. e5×d6');
});
