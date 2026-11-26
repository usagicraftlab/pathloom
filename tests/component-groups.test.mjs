import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyGeometryDefinition, appendComponent, newInput, addPrintOutput, printOutputNodes, removeGraphNodes, validatePipeline} from '../cad-pipeline.js';
import {copyGraphSelection, pasteGraphSelection} from '../cad/graph-clipboard.js';
import {moveComponents} from '../cad/component-groups.js';
import {outlineComponents} from '../cad/component-outliner.js';

test('folders distinguish numeric inputs, parametric geometry and direct editing by behavior', () => {
  let d = appendComponent(emptyGeometryDefinition(), 'rectangle');
  d = appendComponent(d, 'face-polyline', {detached:true});
  for (const type of ['number','list','point']) d.inputs.push(newInput(type, d.inputs));
  const rows = outlineComponents(d);
  assert.deepEqual(rows.map(row => row.kind), ['数値入力','数値入力','手操作','数値パラメーター付き工程','手操作','印刷出力']);
  const [a,b] = rows.map(row => row.id);
  const folders = [{id:'A',name:'同名',members:[a,b]}, {id:'B',name:'同名',members:[]}];
  const moved = moveComponents(folders,[a],'B');
  assert.deepEqual(moved.map(g => g.members), [[b],[a]]);
  assert.deepEqual(moveComponents(moved,[a,b],'').map(g => g.members), [[],[]]);
  d.editor = {nodes:{},componentGroups:[...moved,{id:'C',name:'重複',members:[a]}]};
  assert.throws(() => validatePipeline(d), /membership/);
});

test('delete cleans memberships, promotion follows output identity, paste leaves copies ungrouped', () => {
  const d = addPrintOutput(appendComponent(emptyGeometryDefinition(),'rectangle'));
  const step = d.steps[0].id, outputs = printOutputNodes(d).map(o => '$output:' + o.id);
  d.editor = {nodes:{[step]:{x:10,y:10}}, componentGroups:[{id:'A', name:'断面', members:[step,...outputs]}]};
  const fragment = copyGraphSelection(d,new Set([step]),d.editor.nodes);
  const pasted = pasteGraphSelection(d,fragment,{nodes:d.editor.nodes},32).definition;
  assert.deepEqual(validatePipeline(pasted).editor.componentGroups,d.editor.componentGroups);
  const remaining = removeGraphNodes(pasted,[step,'$output']);
  assert.deepEqual(remaining.editor.componentGroups[0].members,[outputs[1]]);
  assert.equal(outlineComponents(remaining).at(-1).id,outputs[1]);
  assert.throws(() => removeGraphNodes(remaining,['$output']), /Keep at least one Print output/);
  assert.deepEqual(remaining.editor.componentGroups[0].members,[outputs[1]]);
});
