import test from 'node:test';
import assert from 'node:assert/strict';
import {appendComponent,emptyGeometryDefinition,removeGraphNodes,validatePipeline} from '../cad-pipeline.js';
import {parameterMode,withParameterMode,isGeometryParameter} from '../cad/parameter-modes.js';
import {copyGraphSelection,pasteGraphSelection} from '../cad/graph-clipboard.js';

test('two curve collections keep independent choices through copy, paste and deletion',()=>{
  const d=appendComponent(emptyGeometryDefinition(),'curve-boolean',{detached:true});
  const {id,params}=d.steps[0];
  assert.equal(parameterMode(d,id,'a'),undefined);
  d.editor=withParameterMode(d,id,'a','manual');
  d.editor=withParameterMode(d,id,'b','numeric');
  d.editor.nodes[id]={x:0,y:0};
  const fragment=copyGraphSelection(d,new Set([id]),d.editor.nodes);
  const pasted=pasteGraphSelection(d,fragment,d.editor,20).definition;
  const copy=pasted.steps.at(-1);
  const next=removeGraphNodes(pasted,[id]);
  assert.deepEqual(copy.params,params);
  assert.equal(parameterMode(next,copy.id,'a'),'manual');
  assert.equal(parameterMode(next,copy.id,'b'),'numeric');
  assert.equal(parameterMode(next,id,'a'),undefined);
  next.editor=withParameterMode(next,copy.id,'a','numeric');
  assert.equal(parameterMode(d,id,'a'),'manual');
});

test('mode slots exclude scalar, list, boolean and scale factors',()=>{
  for(const type of ['number','list','boolean'])assert.equal(isGeometryParameter('recipe:custom','p',type),false);
  assert.equal(isGeometryParameter('scale-nu','factors','point'),false);
  const d=appendComponent(emptyGeometryDefinition(),'circle');
  d.editor=withParameterMode(d,d.steps[0].id,'radius','manual');
  assert.deepEqual(validatePipeline(d).editor.parameterModes,[]);
  d.editor=withParameterMode(d,d.steps[0].id,'center','invalid');
  assert.throws(()=>validatePipeline(d),/Invalid parameter mode/);
});
