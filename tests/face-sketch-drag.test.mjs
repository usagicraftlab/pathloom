import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three/three.module.js';
import {initFaceSketchController} from '../face-sketch-ui.js';
import {faceUvToPoint,sketchPlane,surfaceFromInput} from '../face-sketch.js';
import {appendComponent,geometryDefinition,validatePipeline} from '../cad-pipeline.js';
import {connectGeometry,OUTPUT_NODE} from '../cad-graph.js';
import {DEFAULT_DEFINITION,generateCad} from '../cad-kernel.js';

function editor(t,definition,pickFace){
  const canvas=new EventTarget(),doc=new EventTarget();
  globalThis.document=doc;globalThis.window=new EventTarget();
  t.after(()=>{delete globalThis.document;delete globalThis.window});
  canvas.getBoundingClientRect=()=>({left:0,top:0,width:400,height:400});
  let capture=null,commits=0,closures=0;
  canvas.setPointerCapture=id=>{capture=id};
  canvas.hasPointerCapture=id=>id===capture;
  canvas.releasePointerCapture=()=>{capture=null};
  const group=new THREE.Group();
  group.position.set(12,-13,0);group.rotation.z=.37;
  const camera=new THREE.OrthographicCamera(-50,50,50,-50,.1,500);
  camera.position.set(70,80,90);camera.lookAt(group.position);camera.updateMatrixWorld();
  const step=definition.steps.at(-1),sketch=step.sketch;
  const input=definition.inputs.find(item=>item.id===sketch.inputId);
  const frame=sketchPlane(sketch,surfaceFromInput(input));
  const controller=initFaceSketchController({canvas,definition:()=>definition,status(){},redraw(){},
    inputUi:{faceSketch:()=>sketch,closeFaceSketch(){closures++},moveFaceSketchPoint(target,index,uv){
      assert.equal(target,step);commits++;sketch.points[index]=uv;
    }},dragView:()=>({THREE,camera,group}),pickFace:event=>pickFace(event,group,frame)});
  doc.dispatchEvent(new CustomEvent('pathloom:face-sketch-resume',{detail:{stepId:step.id}}));
  return {sketch,commits:()=>commits,closures:()=>closures,preview(){
    const overlay=new THREE.Group();controller.draw(THREE,overlay);
    return overlay.children[0].geometry.attributes.position;
  },pointer(type,uv){
    const p=group.localToWorld(new THREE.Vector3(...faceUvToPoint(uv,frame))).project(camera);
    canvas.dispatchEvent(Object.assign(new Event(type),{button:0,pointerId:1,clientX:(1+p.x)*200,clientY:(1-p.y)*200,uv}));
  }};
}

for(const [operation,plane] of [['face-polyline','YZ'],['face-spline','XZ']]){
  test(operation+' renders the dragged curve before committing the same generated path',t=>{
    let d=appendComponent(geometryDefinition(DEFAULT_DEFINITION),operation,{detached:true});
    const step=d.steps.at(-1);
    step.params.closed=true;
    step.sketch={plane,points:[[0,0],[5,3],[10,0]]};delete step.pendingInputs;
    d=connectGeometry(validatePipeline(d),step.id,OUTPUT_NODE);
    const {pointer,preview,sketch,commits}=editor(t,d);
    pointer('pointerdown',[5,3]);pointer('pointermove',[7.12345,11.56789]);
    const line=preview();
    assert.deepEqual(sketch.points[1],[5,3]);
    pointer('pointerup',[7.12345,11.56789]);
    assert.equal(commits(),1);
    assert.deepEqual(sketch.points,[[0,0],[7.123,11.568],[10,0]]);
    const path=generateCad(d,{geometryOnly:true}).paths[0].points;
    assert.deepEqual(preview().array,line.array);
    assert.equal(line.count,path.length);
    path.forEach((p,i)=>assert.ok(new THREE.Vector3().fromBufferAttribute(line,i).distanceTo(new THREE.Vector3(...p))<.001));
  });
}

test('STEP dragging accepts only the selected input and face',t=>{
  const step={id:'sketch',operation:'face-polyline',params:{},sketch:{inputId:'surface',faceIndex:0,points:[[0,0],[5,3]]}};
  const input={id:'surface',meshes:[{positions:[0,0,6,30,0,6,0,30,6],indices:[0,1,2],triangleFaces:[0]}]};
  let face=1,inputId='surface';
  const e=editor(t,{steps:[step],inputs:[input]},(event,group,frame)=>{
    group.userData={inputId,triangleFaces:[face]};
    return {object:group,faceIndex:0,point:group.localToWorld(new THREE.Vector3(...faceUvToPoint(event.uv,frame)))};
  });
  for(const [id,index,expected] of [['other',0,0],['surface',1,0],['surface',0,1]]){
    inputId=id;face=index;
    e.pointer('pointerdown',[5,3]);e.pointer('pointermove',[8,7]);e.pointer('pointerup',[8,7]);
    assert.equal(e.commits(),expected);
  }
  assert.deepEqual(step.sketch.points,[[0,0],[8,7]]);
});

function workplaneEditor(t){
  const step={id:'sketch',operation:'face-polyline',params:{},sketch:{plane:'XY',points:[[0,0],[10,0],[0,10]]}};
  const definition={inputs:[],steps:[step]};
  return {...editor(t,definition),definition,step};
}

test('clicking a control point consumes the gesture and only the start can close the sketch',t=>{
  const e=workplaneEditor(t);
  for(const uv of [[10,0],[0,0]]){
    e.pointer('pointerdown',uv);e.pointer('pointerup',uv);
  }
  assert.equal(e.commits(),0);
  assert.equal(e.closures(),1);
});

for(const reason of ['pointercancel','numeric','UV edit','point removed','step removed']){
  test('an interrupted drag cannot overwrite the sketch after '+reason,t=>{
    const e=workplaneEditor(t);
    e.pointer('pointerdown',[10,0]);e.pointer('pointermove',[16,9]);
    if(reason==='pointercancel')e.pointer('pointercancel',[16,9]);
    if(reason==='numeric')e.definition.editor={parameterModes:[{node:e.step.id,key:'sketch.points',mode:'numeric'}]};
    if(reason==='UV edit')e.sketch.points[1][0]=7;
    if(reason==='point removed')e.sketch.points.splice(1,1);
    if(reason==='step removed')e.definition.steps=[];
    const expected=structuredClone(e.sketch.points);
    e.pointer('pointerup',[16,9]);
    assert.deepEqual(e.sketch.points,expected);
    assert.equal(e.commits(),0);
  });
}
