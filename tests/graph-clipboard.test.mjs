import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_DEFINITION} from '../cad-kernel.js';
import {geometryEdges} from '../cad-graph.js';
import {copyGraphSelection,pasteGraphSelection} from '../cad/graph-clipboard.js';
import {emptyGeometryDefinition,validatePipeline} from '../cad-pipeline.js';
import {cadLinkedGeometryDefinition} from './helpers/cad-linked-curves.mjs';

function copy(d,...ids) {
  const positions=Object.fromEntries(ids.map((id,i)=>[id,{x:i*100,y:20}]));
  return copyGraphSelection(d,new Set(ids),positions);
}
function paste(d,fragment,offset=32) {
  const pasted=pasteGraphSelection(d,fragment,d.editor||{nodes:{}},offset);
  return validatePipeline(pasted.definition);
}

test('clipboard snapshots literal and bound parameters and remaps only internal wires',()=>{
  const d=cadLinkedGeometryDefinition(DEFAULT_DEFINITION);
  const fragment=copy(d,'input:pivot','twist','tools','$output');
  const rotation=d.inputs.find(i=>i.id==='rotation');
  const value=rotation.value;
  rotation.value=0;
  d.steps.find(s=>s.id==='twist').params.profile.push(2);
  const result=paste(d,fragment);
  const [twist,tools]=result.steps.slice(-2),point=result.inputs.at(-1);
  assert.equal(twist.params.rotation,value);
  assert.deepEqual(twist.params.profile,[1]);
  assert.deepEqual(twist.params.pivot,{input:point.id});
  assert.equal(twist.source,undefined);
  assert.equal(twist.pendingInputs,true);
  const output=result.printOutputs[0];
  assert.deepEqual([output.source,output.toolSource],[twist.id,tools.id]);
  assert.equal(result.output,d.output);
  assert.deepEqual(result.editor.nodes[twist.id],{x:132,y:52});
  const again=paste(result,fragment,64);
  assert.deepEqual(again.editor.nodes[again.steps.at(-2).id],{x:164,y:84});
  assert.notEqual(again.steps.at(-2).id,twist.id);
});

test('external point becomes a literal and internal merge and curve references retain order',()=>{
  const step=(id,operation,params,extra={})=>({id,operation,version:1,params,...extra});
  const d=cadLinkedGeometryDefinition(DEFAULT_DEFINITION);
  d.steps.push(step('paths','build-toolpath',{seam:0,reverse:false,nearest:false},{source:'twist'}),
    step('move','translate',{offset:{input:'pivot'}},{source:'paths'}),
    step('merged','merge',{},{sources:['move','paths']}),
    step('samples','sections',{samples:12,curves:['section']}));
  const fragment=copy(validatePipeline(d),'move','merged','samples');
  const result=paste(d,fragment),[move,merged,samples]=result.steps.slice(-3);
  assert.deepEqual(move.params.offset,d.inputs.find(i=>i.id==='pivot').value);
  assert.deepEqual(merged.sources,[move.id]);
  assert.deepEqual(samples.params.curves,[]);
  assert.equal(geometryEdges(result).filter(edge=>edge.to===merged.id)[0].from,move.id);
});

test('custom component curve slots accept legacy and prefixed step references',()=>{
  const d=emptyGeometryDefinition();
  const recipe={id:'curves',version:1,label:'Curves',accepts:null,returns:'curve',
    params:{curves:'curves'},defaults:{curves:[]},code:'return []'};
  d.recipes=[recipe];
  d.steps=['a','b','c'].map(id=>({id,operation:'recipe:curves',version:1,params:{curves:[]}}));
  d.steps[2].params.curves=['step:b','a'];
  const result=paste(emptyGeometryDefinition(),copy(validatePipeline(d),'a','c'));
  assert.deepEqual(result.steps[1].params.curves,['step:'+result.steps[0].id]);
  assert.deepEqual(result.recipes,[recipe]);
});

test('face sketch keeps its UV points with or without its selected STEP input',()=>{
  const shape=JSON.parse(readFileSync(new URL('./fixtures/editable-cube.json',import.meta.url))).shape;
  const d=emptyGeometryDefinition();
  d.inputs.push({...shape,id:'cube',type:'surface',name:'Cube',filename:'cube.step',group:'Geometry',visible:true});
  const points=[[1,2],[3,4]];
  d.steps.push({id:'line',operation:'face-polyline',version:1,source:'input:cube',
    sketch:{inputId:'cube',faceIndex:0,points},params:{closed:false,constraint:0}});
  validatePipeline(d);
  assert.deepEqual(paste(d,copy(d,'line')).steps.at(-1).sketch,{points});
  const pair=paste(d,copy(d,'input:cube','line'));
  assert.equal(pair.steps.at(-1).sketch.inputId,pair.inputs.at(-1).id);
  assert.deepEqual(pair.steps.at(-1).sketch.points,points);
});

test('live input identities are guarded while downstream components can be copied alone',()=>{
  const d=cadLinkedGeometryDefinition(DEFAULT_DEFINITION);
  assert.throws(()=>copy(d,'input:section','stack'),/連携入力/);
  assert.equal(paste(d,copy(d,'stack')).steps.at(-1).source,undefined);
  assert.equal(copy(d),null);
});

test('scalar parameter links within the selection get an independent shared value',()=>{
  const d=cadLinkedGeometryDefinition(DEFAULT_DEFINITION);
  d.steps.find(s=>s.id==='twist').params.rotation={input:'height'};
  const result=paste(d,copy(d,'stack','twist'));
  const [stack,twist]=result.steps.slice(-2);
  assert.equal(twist.source,stack.id);
  assert.deepEqual(stack.params.height,twist.params.rotation);
  assert.notEqual(stack.params.height.input,'height');
  assert.equal(result.inputs.at(-1).value,d.inputs.find(i=>i.id==='height').value);
});
