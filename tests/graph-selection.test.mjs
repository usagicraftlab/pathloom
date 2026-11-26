import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_DEFINITION,generateCad} from '../cad-kernel.js';
import {addPrintOutput,appendComponent,printOutputNodes,OPERATIONS} from '../cad-pipeline.js';
import {geometryEdges,removeGraphNodes} from '../cad-graph.js';
import {cadLinkedGeometryDefinition} from './helpers/cad-linked-curves.mjs';
const base=()=>{const d=cadLinkedGeometryDefinition(DEFAULT_DEFINITION);d.inputs.find(i=>i.id==='height').value=3;return d};
test('selection deletion removes multiple independent nodes without changing printed geometry',()=>{let d=appendComponent(base(),'rectangle');const a=d.steps.at(-1).id;d=appendComponent(d,'circle');const b=d.steps.at(-1).id;d.output='twist';const before=generateCad(d).paths;const next=removeGraphNodes(d,[a,b]);assert.ok(!next.steps.some(s=>[a,b].includes(s.id)));assert.deepEqual(generateCad(next).paths,before);assert.ok(d.steps.some(s=>s.id===a))});
test('mixed selection clears incoming and outgoing wires on every output in one edit',()=>{
  const d=addPrintOutput(base()),before=structuredClone(d);
  const deleted=['stack','twist','tools','input:pivot'];
  const next=removeGraphNodes(d,deleted);
  assert.deepEqual(d,before);
  assert.deepEqual(next,removeGraphNodes(d,deleted.toReversed()));
  assert.ok(geometryEdges(next).every(edge=>!deleted.includes(edge.from)&&!deleted.includes(edge.to)));
  for(const output of printOutputNodes(next)){
    assert.equal(output.source,null);
    assert.equal(output.toolSource,undefined);
  }
  assert.ok(generateCad(next).objects.every(output=>output.paths.length===0));
});

test('removing wired inputs preserves literal values and waits for missing geometry',()=>{
  const d=base(),next=removeGraphNodes(d,['input:section','input:pivot','input:height','input:tools']);
  const stack=next.steps.find(step=>step.id==='stack');
  assert.equal(stack.source,undefined);
  assert.equal(stack.pendingInputs,true);
  assert.equal(stack.params.height,3);
  assert.deepEqual(next.steps.find(step=>step.id==='twist').params.pivot,[0,0,0]);
  assert.deepEqual(next.steps.find(step=>step.id==='tools').params.sequence,d.inputs.find(i=>i.id==='tools').value);
  assert.deepEqual(generateCad(next).paths,[]);
});

test('curve lists distinguish explicit step references and legacy IDs from same-named inputs',()=>{
  const d=appendComponent(base(),'rectangle');
  const rectangle=d.steps.at(-1);
  const other=appendComponent(d,'circle').steps.at(-1);
  rectangle.id='section';
  d.steps.push(other,{id:'combine',operation:'curve-boolean',version:1,
    params:{...structuredClone(OPERATIONS['curve-boolean'].defaults),a:['section','step:section',other.id],b:['step:section']}});
  d.output='combine';
  const next=removeGraphNodes(d,['section',other.id]);
  assert.deepEqual(next.steps.at(-1).params.a,['section']);
  assert.deepEqual(next.steps.at(-1).params.b,[]);
  assert.deepEqual(generateCad(next).paths,[]);
});

test('bulk deletion rejects all outputs atomically but allows deleting every input and step',()=>{
  const d=addPrintOutput(base());
  const ids=[...d.steps.map(s=>s.id),...d.inputs.map(i=>'input:'+i.id)];
  const [primary,secondary]=printOutputNodes(d),before=structuredClone(d);
  assert.throws(()=>removeGraphNodes(d,[secondary.nodeId,...ids,primary.nodeId]),/Keep at least one Print output/);
  assert.deepEqual(d,before);
  const next=removeGraphNodes(d,[...ids,secondary.nodeId]);
  assert.deepEqual(next.steps,[]);
  assert.deepEqual(next.inputs,[]);
  assert.deepEqual(printOutputNodes(next).map(output=>output.id),[primary.id]);
  assert.deepEqual(generateCad(next).objects[0].paths,[]);
  assert.deepEqual(geometryEdges(next),[]);
});

test('deleting one merge branch keeps the remaining wire and waits for another path',()=>{
  const d=base();
  for(const id of ['first','second']){
    d.steps.push({id,version:1,operation:'to-toolpath',source:'stack',params:{}});
  }
  d.steps.push({id:'join',version:1,operation:'merge',sources:['first','second'],params:{}});
  d.output='join';
  const next=removeGraphNodes(d,['first']);
  assert.deepEqual(next.steps.at(-1).sources,['second']);
  assert.deepEqual(generateCad(next).paths,[]);
});

test('deleting the external input to a composite recipe disconnects its internal branches',()=>{
  const d=base();
  d.steps.push({id:'path',version:1,operation:'to-toolpath',source:'stack',params:{}});
  d.recipes=[{id:'pair',version:1,label:'Pair',accepts:'paths',params:{},defaults:{},steps:[
    {id:'move',version:1,operation:'translate',source:'$input',params:{offset:[50,0,0]}},
    {id:'merge',version:1,operation:'merge',sources:['$input','move'],params:{}}
  ],output:'merge'}];
  d.steps.push({id:'paired',operation:'recipe:pair',version:1,source:'path',params:{}});
  d.output='paired';
  const next=removeGraphNodes(d,['path']);
  assert.equal(next.steps.at(-1).source,undefined);
  assert.deepEqual(generateCad(next).paths,[]);
});

test('deleting a STEP face input frees its sketch while retaining local control points',()=>{
  const d=base(),points=[[2,3],[5,7]];
  d.inputs.push({id:'surface',name:'Face',group:'Geometry',type:'surface',visible:true,
    filename:'face.step',meshes:[],faces:[{planar:true}]});
  d.steps.push({id:'line',version:1,operation:'face-polyline',source:'input:surface',
    params:structuredClone(OPERATIONS['face-polyline'].defaults),sketch:{inputId:'surface',faceIndex:0,points}});
  d.output='line';
  const next=removeGraphNodes(d,['input:surface']);
  assert.deepEqual(next.steps.at(-1).sketch,{points});
  assert.equal(next.steps.at(-1).pendingInputs,true);
  assert.deepEqual(generateCad(next).paths,[]);
});
