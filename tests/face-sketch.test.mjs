import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SKETCH_PLANES,constrainFacePoint,executeFacePolyline,executeFaceSketch,matchFaceIndex,remapFaceSketches,validateFaceSketch} from '../face-sketch.js';
import {geometryDefinition,appendComponent,validatePipeline} from '../cad-pipeline.js';
import {DEFAULT_DEFINITION,generateCad} from '../cad-kernel.js';
import {connectGeometry,OUTPUT_NODE} from '../cad-graph.js';

const face=(index,z,normal=[0,0,1])=>({index,planar:true,area:100,bounds:[[0,0,z],[10,10,z]],normal});

test('face sketches remap by geometry when STEP face indices are reordered',()=>{
  const input={id:'step-1',faces:[face(0,0),face(1,20)]};
  const result={faces:[face(0,25),face(1,0)]};
  const definition={steps:[{operation:'face-polyline',sketch:{inputId:input.id,faceIndex:1,points:[[0,0],[1,1]]}}]};
  assert.equal(matchFaceIndex(input.faces[1],result.faces,{offset:[0,0,5]}),0);
  remapFaceSketches(definition,input,result,{offset:[0,0,5],movedFaces:new Set([1])});
  assert.equal(definition.steps[0].sketch.faceIndex,0);
});

test('face sketch remapping ignores non-planar replacement faces',()=>{
  const input={id:'step-1',faces:[face(0,0)]};
  const curved={...face(0,0),planar:false},planar=face(1,1);
  assert.equal(matchFaceIndex(input.faces[0],[curved,planar]),1);
});

test('face sketch point constraints keep the next segment horizontal or vertical',()=>{
  assert.deepEqual(constrainFacePoint([7,9],[2,3],0),[7,9]);
  assert.deepEqual(constrainFacePoint([7,9],[2,3],1),[7,3]);
  assert.deepEqual(constrainFacePoint([7,9],[2,3],2),[2,9]);
});

test('Polyline can be drawn on the default planes without a STEP input',()=>{
  const expected={XY:[[2,3,0],[5,7,0]],YZ:[[0,2,3],[0,5,7]],XZ:[[2,0,3],[5,0,7]]};
  for(const [plane,points] of Object.entries(expected)){
    let definition=appendComponent(geometryDefinition(DEFAULT_DEFINITION),'face-polyline',{detached:true});
    const step=definition.steps.at(-1);step.sketch={plane,points:[[2,3],[5,7]]};delete step.pendingInputs;
    assert.equal(validateFaceSketch(step,new Map()),true);
    assert.deepEqual(executeFacePolyline(null,step.sketch)[0].points,points);
    definition=connectGeometry(validatePipeline(definition),step.id,OUTPUT_NODE);
    assert.deepEqual(generateCad(definition,{geometryOnly:true}).paths[0].points,points);
  }
  assert.deepEqual(Object.keys(DEFAULT_SKETCH_PLANES),['XY','YZ','XZ']);
});

test('Spline workplane sketches validate known planes and reject unknown planes',()=>{
  const step={operation:'face-spline',source:null,sketch:{plane:'XY',points:[[0,0],[4,6],[8,0]]}};
  assert.equal(validateFaceSketch(step,new Map()),true);
  step.sketch.plane='AB';
  assert.equal(validateFaceSketch(step,new Map()),false);
});

test('Spline can be sampled on a default plane without a STEP input',()=>{
  const controlPoints=[[0,0],[4,6],[8,0]];
  const step={operation:'face-spline',source:null,sketch:{plane:'XY',points:controlPoints}};
  const [curve]=executeFaceSketch(null,step,{samples:12});
  assert.equal(curve.plane,'XY');
  assert.equal(curve.controlPoints,controlPoints.length);
  assert.equal(Object.hasOwn(curve,'faceIndex'),false);
  assert.equal(Object.hasOwn(curve,'inputId'),false);
  assert.ok(curve.points.length>controlPoints.length);
  assert.ok(curve.points.every(point=>Math.abs(point[2])<1e-12));
});

test('closed workplane Spline samples to a closed curve',()=>{
  const step={operation:'face-spline',source:null,params:{closed:true},sketch:{plane:'XY',points:[[0,0],[4,6],[8,0]]}};
  const [curve]=executeFaceSketch(null,step,{samples:12,closed:step.params.closed});
  assert.equal(step.params.closed,true);
  assert.deepEqual(curve.points[0],curve.points.at(-1));
});

test('pipeline generates a workplane Spline without waiting for a source',()=>{
  let definition=appendComponent(geometryDefinition(DEFAULT_DEFINITION),'face-spline',{detached:true});
  const step=definition.steps.at(-1);step.sketch={plane:'XY',points:[[0,0],[4,6],[8,0]]};delete step.pendingInputs;
  definition=connectGeometry(validatePipeline(definition),step.id,OUTPUT_NODE);
  const generated=generateCad(definition,{geometryOnly:true});
  assert.equal(generated.warnings.some(warning=>warning.startsWith('Spline: waiting for inputs')),false);
  assert.equal(generated.paths[0].plane,'XY');
  assert.equal(generated.paths[0].controlPoints,3);
  assert.ok(generated.paths[0].points.every(point=>Math.abs(point[2])<1e-12));
});

test('face-bound spline sketches remap with their STEP face',()=>{
  const input={id:'step-1',faces:[face(0,0),face(1,20)]};
  const result={faces:[face(0,20),face(1,0)]};
  const definition={steps:[{operation:'face-spline',sketch:{inputId:input.id,faceIndex:1,points:[[0,0],[1,1],[2,0]]}}]};
  remapFaceSketches(definition,input,result);
  assert.equal(definition.steps[0].sketch.faceIndex,0);
});
