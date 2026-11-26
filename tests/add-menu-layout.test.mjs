import test from 'node:test';
import assert from 'node:assert/strict';
import {readMenuLayout, editMenuLayout, categoryOf} from '../cad/add-menu-layout.js';

test('rename, move and delete survive serialization including later library imports', () => {
  const groups = ['Curve', 'Toolpath'];
  const circle = {id:'operation:circle', group:'Curve'};
  const saved = {id:'library:circle', group:'Curve'};
  let state = readMenuLayout(null, groups);
  const edit = action => { state = editMenuLayout(state, action); };
  edit({type:'create', id:'custom:1', name:'Mine'});
  edit({type:'rename', id:'group:Curve', name:'Curves'});
  for (const item of [circle, saved]) edit({type:'move', id:item.id, destination:'custom:1'});
  state = readMenuLayout(JSON.stringify(state), groups);
  assert.equal(state.categories[0].name, 'Curves');
  assert.equal(categoryOf(state, circle), 'custom:1');
  assert.equal(categoryOf(state, saved), 'custom:1');
  edit({type:'delete', id:'custom:1', destination:'group:Curve'});
  edit({type:'delete', id:'group:Curve', destination:''});
  state = readMenuLayout(JSON.stringify(state), [...groups, 'Imported']);
  assert.deepEqual(state.categories.map(row => row.name), ['Toolpath','Imported']);
  for (const item of [circle, saved, {id:'library:later',group:'Curve'}]) assert.equal(categoryOf(state,item), '');
});

test('invalid edits leave the original layout intact', () => {
  const layout = readMenuLayout(null, ['Curve', 'Pattern']);
  for (const action of [
    {type:'create', id:'custom:new', name:'  '},
    {type:'rename', id:'group:Curve', name:'Pattern'},
    {type:'move', id:'action:print', destination:'missing'},
    {type:'delete', id:'group:Curve', destination:'group:Curve'}
  ]) assert.throws(() => editMenuLayout(layout, action));
  assert.deepEqual(layout, readMenuLayout(null, ['Curve', 'Pattern']));
});
