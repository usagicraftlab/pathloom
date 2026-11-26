import {resolveValue} from './cad-pipeline.js';
import {parameterMode} from './cad/parameter-modes.js';
import {DEFAULT_SKETCH_PLANES,executeFaceSketch,facePointToUv,faceUvToPoint,isFaceSketchOperation,sketchPlane,surfaceFromInput} from './face-sketch.js';
export const FACE_SKETCH_TUNING={doubleClickMs:400,doubleClickPx:6,autoCloseDistance:2.5,plateHalfSize:60,plateOpacity:0.16};

const button=(label,action)=>{const node=document.createElement('button');node.type='button';node.textContent=label;node.addEventListener('click',action);return node};

export function renderFaceSketchSettings({step,host,mode,setPlane,changed,refresh,close}){
  const label=step.operation==='face-spline'?'Spline':'Polyline';
  const editor=document.createElement('section');editor.className='face-sketch-settings';
  const status=document.createElement('p');status.className='hint';
  const isWorkplane=!!step.sketch?.plane;
  status.textContent=step.sketch?`${isWorkplane?step.sketch.plane+'平面':step.sketch.inputId?`STEP面 ${step.sketch.faceIndex+1}`:'面未選択'} · ${step.sketch.points.length}点`:`${label}を作成する平面を選択してください。`;
  const chooseWorkplane=plane=>{
    if(mode==='numeric'){setPlane(plane);return}
    document.dispatchEvent(new CustomEvent('pathloom:face-sketch-plane',{detail:{stepId:step.id,plane}}));
    close();
  };
  if(isFaceSketchOperation(step.operation))for(const plane of Object.keys(DEFAULT_SKETCH_PLANES))editor.append(button(`${plane}平面`,()=>chooseWorkplane(plane)));
  const start=()=>{document.dispatchEvent(new CustomEvent('pathloom:face-sketch-step',{detail:{stepId:step.id}}));close()};
  editor.append(button(isWorkplane?'STEP面に切り替え':'STEP面を選択',start));
  if(step.sketch && (isWorkplane || step.sketch.inputId)){
    const resume=()=>{document.dispatchEvent(new CustomEvent('pathloom:face-sketch-resume',{detail:{stepId:step.id}}));close()};
    const undo=button('最後の点を戻す',()=>{step.sketch.points.pop();changed();refresh()});undo.disabled=!step.sketch.points.length;
    const clear=button('点をクリア',()=>{step.sketch.points=[];changed();refresh()});clear.disabled=!step.sketch.points.length;
    if(mode!=='numeric')editor.append(button('点を追加',resume));
    if(mode==='numeric'){
      const add=button('座標行を追加',()=>{step.sketch.points.push([0,0]);changed();refresh()});
      add.disabled=step.sketch.points.length>=256;
      editor.append(add);
    }
    editor.append(undo,clear);
    if(mode==='manual'){editor.prepend(status);host.append(editor);return}
    
    // 点リスト編集UI
    const pointsContainer=document.createElement('div');
    pointsContainer.className='face-sketch-points';
    for(let i=0;i<step.sketch.points.length;i++){
      const pointRow=document.createElement('div');
      const label=document.createElement('span');
      label.textContent='P'+(i+1);
      const uInput=document.createElement('input');
      uInput.type='number';
      uInput.step='.5';
      uInput.value=step.sketch.points[i][0];
      uInput.ariaLabel='P'+(i+1)+' U';
      uInput.addEventListener('input',(event)=>{
        step.sketch.points[i][0]=Number(event.target.value);
        changed();
      });
      const vInput=document.createElement('input');
      vInput.type='number';
      vInput.step='.5';
      vInput.value=step.sketch.points[i][1];
      vInput.ariaLabel='P'+(i+1)+' V';
      vInput.addEventListener('input',(event)=>{
        step.sketch.points[i][1]=Number(event.target.value);
        changed();
      });
      const deleteButton=document.createElement('button');
      deleteButton.type='button';
      deleteButton.textContent='×';
      deleteButton.addEventListener('click',()=>{
        if(step.sketch.points.length<=(step.params?.closed?3:2))return;
        step.sketch.points.splice(i,1);
        changed();
        refresh();
      });
      deleteButton.disabled=step.sketch.points.length<=(step.params?.closed?3:2);
      pointRow.append(label,uInput,vInput,deleteButton);
      pointsContainer.append(pointRow);
    }
    editor.append(pointsContainer);
  }
  editor.prepend(status);
  host.append(editor);
}

export function initFaceSketchController({canvas,definition,inputUi,status,redraw,redrawSketch=redraw,dragView,pickFace}){
  let mode=null,drag=null,suppressDoubleClick=false;
  function releaseDrag(){
    const id=drag?.pointerId;
    drag=null;
    if(id!==undefined&&canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  }
  function checkOwner(){if(mode&&mode.definition!==definition()){releaseDrag();mode=null}}
  // ダブルクリック判定用の前回のクリック情報
  let lastClickTime = 0;
  let lastClickPosition = { x: 0, y: 0 };
  let currentClickTime = 0;
  const isDoubleClick=event=>currentClickTime-lastClickTime<FACE_SKETCH_TUNING.doubleClickMs&&Math.hypot(event.clientX-lastClickPosition.x,event.clientY-lastClickPosition.y)<FACE_SKETCH_TUNING.doubleClickPx;
  const begin=(stepId,phase)=>{abortDrag();lastClickTime=0;mode={definition:definition(),stepId,phase};const step=definition().steps.find(item=>item.id===stepId),label=step?.operation==='face-spline'?'Spline':'Polyline';status(phase==='choose'&&isFaceSketchOperation(step?.operation)?`${label}: 色付きの平面プレート、またはSTEP面をクリックしてください。`:phase==='choose'||phase==='face'?`${label}を作成するSTEPの平面をクリックしてください。`:'クリックで点を追加、既存点をドラッグで移動（Escで取消）。左ダブルクリックで終了します。');redraw()};
  document.addEventListener('pathloom:face-sketch-start',event=>begin(event.detail.stepId,'choose'));
  document.addEventListener('pathloom:face-sketch-plane',event=>{inputUi.setWorkplaneSketch(event.detail.stepId,event.detail.plane);begin(event.detail.stepId,'points')});
  document.addEventListener('pathloom:face-sketch-step',event=>begin(event.detail.stepId,'face'));
  document.addEventListener('pathloom:face-sketch-resume',event=>{if(inputUi.faceSketch(event.detail.stepId))begin(event.detail.stepId,'points')});
  canvas.addEventListener('contextmenu',event=>{if(mode)event.preventDefault()},true);
  canvas.addEventListener('dblclick',event=>{if(!mode)return;event.preventDefault();event.stopPropagation();if(suppressDoubleClick)return;mode=null;status('');redraw()},true);

  // Intercept only presses on the active sketch's visible markers, before OrbitControls.
  canvas.addEventListener('pointerdown',event=>{
    checkOwner();
    if(drag||event.button!==0||event.isPrimary===false||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    suppressDoubleClick=false;
    if(mode?.phase!=='points'||parameterMode(definition(),mode.stepId,'sketch.points')==='numeric')return;
    const view=dragView(),step=definition().steps.find(item=>item.id===mode.stepId);
    if(!view?.camera||!step?.sketch)return;
    const sketch=step.sketch,input=definition().inputs.find(item=>item.id===sketch.inputId);
    const frame=sketchPlane(sketch,surfaceFromInput(input));
    if(!frame)return;
    const rect=canvas.getBoundingClientRect();
    let nearest=8,index=-1;
    sketch.points.forEach((uv,i)=>{
      const p=view.group.localToWorld(new view.THREE.Vector3(...faceUvToPoint(uv,frame))).project(view.camera);
      if(p.z < -1||p.z > 1)return;
      const distance=Math.hypot(rect.left+(1+p.x)*rect.width/2-event.clientX,rect.top+(1-p.y)*rect.height/2-event.clientY);
      if(distance<nearest){nearest=distance;index=i}
    });
    if(index<0)return;
    drag={step,sketch,index,point:sketch.points[index],original:[...sketch.points[index]],frame,pointerId:event.pointerId,x:event.clientX,y:event.clientY,moved:false,uv:null};
    event.preventDefault();event.stopImmediatePropagation();
    canvas.setPointerCapture(event.pointerId);
  },true);

  function projectToWorkplane(event,view,frame){
    const {THREE,group,camera}=view;
    if(!group)return null;
    const rect=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2),camera);
    group.updateWorldMatrix(true,false);
    ray.ray.applyMatrix4(group.matrixWorld.clone().invert());
    const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...frame.normal),new THREE.Vector3(...frame.origin));
    return ray.ray.intersectPlane(plane,new THREE.Vector3());
  }

  function projectedUv(event,view,{sketch,frame}){
    let local;
    if(sketch.plane){
      local=projectToWorkplane(event,view,frame);
    }else{
      const hit=pickFace(event);
      if(!hit||hit.object.userData.inputId!==sketch.inputId||hit.object.userData.triangleFaces[hit.faceIndex]!==sketch.faceIndex)return null;
      local=hit.object.worldToLocal(hit.point.clone());
    }
    if(!local)return null;
    const uv=facePointToUv(local.toArray(),frame).map(value=>Number(value.toFixed(3)));
    return uv.every(value=>Number.isFinite(value)&&Math.abs(value)<=10000)?uv:null;
  }

  function trackDrag(event){
    if(!drag||drag.pointerId!==event.pointerId)return;
    event.preventDefault();event.stopImmediatePropagation();
    const view=dragView(),{step,sketch,index,point}=drag;
    if(!view||mode?.definition!==definition()||!definition().steps.includes(step)||step.sketch!==sketch||
       sketch.points[index]!==point||point.some((v,i)=>v!==drag.original[i])||parameterMode(definition(),step.id,'sketch.points')==='numeric'){
      releaseDrag();redraw();redrawSketch();return;
    }
    if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>4)drag.moved=true;
    if(drag.moved)drag.uv=projectedUv(event,view,drag);
    if(event.type==='pointerup'){
      const {moved,uv}=drag;
      const clickUv=!moved&&index===0&&sketch.points.length>=3&&projectedUv(event,view,drag);
      releaseDrag();
      if(moved){
        suppressDoubleClick=true;lastClickTime=0;
        if(uv&&uv.some((v,i)=>v!==point[i]))inputUi.moveFaceSketchPoint(step,index,uv);
      }else if(clickUv&&Math.hypot(clickUv[0]-point[0],clickUv[1]-point[1])<=FACE_SKETCH_TUNING.autoCloseDistance){
        inputUi.closeFaceSketch(step.id);
        mode=null;
        status(`閉じた${step.operation==='face-spline'?'Spline':'Polyline'}として終了しました`);
        redraw();
        return;
      }
    }
    if(drag?.moved||event.type==='pointerup')redrawSketch();
  }
  canvas.addEventListener('pointermove',trackDrag,true);
  canvas.addEventListener('pointerup',trackDrag,true);
  function abortDrag(){
    if(!drag)return;
    releaseDrag();
    lastClickTime=0;
    suppressDoubleClick=true;
    redrawSketch();
  }
  for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,event=>{
    if(drag?.pointerId===event.pointerId)abortDrag();
  },true);
  window.addEventListener('blur',abortDrag);
  document.addEventListener('keydown',event=>{if(drag&&event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();abortDrag()}},true);

  function sketchParams(step){
    return Object.fromEntries(Object.entries(step.params).map(([key,value])=>[key,resolveValue(definition(),value)]));
  }

  return{
    cancel(){releaseDrag();mode=null;lastClickTime=0;redraw()},
    isActive(){checkOwner();return !!mode},
    cacheState(){checkOwner();const step=mode&&definition().steps.find(item=>item.id===mode.stepId);return[mode?.stepId,mode?.phase,JSON.stringify(step?.sketch),step&&JSON.stringify(sketchParams(step))]},
    draw(THREE,group){
      if(mode?.phase==='choose'){
        const step=definition().steps.find(item=>item.id===mode.stepId);
        if(isFaceSketchOperation(step?.operation)){
          const half=FACE_SKETCH_TUNING.plateHalfSize,colors={XY:0x1677c8,YZ:0xd97706,XZ:0x1a9e54};
          for(const[name,frame]of Object.entries(DEFAULT_SKETCH_PLANES)){
            const corners=[[-half,-half],[half,-half],[half,half],[-half,half]].map(point=>new THREE.Vector3(...faceUvToPoint(point,frame)));
            const geometry=new THREE.BufferGeometry().setFromPoints(corners);geometry.setIndex([0,1,2,0,2,3]);geometry.computeVertexNormals();
            const plate=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:colors[name],transparent:true,opacity:FACE_SKETCH_TUNING.plateOpacity,side:THREE.DoubleSide,depthWrite:false}));plate.renderOrder=20;group.add(plate);
            const border=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(corners),new THREE.LineBasicMaterial({color:colors[name],transparent:true,opacity:0.85,depthTest:false}));border.renderOrder=21;group.add(border);
          }
        }
        return;
      }
      const step=mode&&definition().steps.find(item=>item.id===mode.stepId),sketch=step?.sketch;if(!sketch?.points.length)return;
      const input=definition().inputs.find(item=>item.id===sketch.inputId),plane=sketchPlane(sketch,surfaceFromInput(input));if(!plane)return;
      const points=sketch.points.slice();
      if(drag?.uv)points[drag.index]=drag.uv;
      const vertices=points.map(point=>new THREE.Vector3(...faceUvToPoint(point,plane)));
      let curve=vertices;
      if(points.length>=2){
        const params=sketchParams(step);
        if(!params.closed||points.length>=3){
          const previewStep={...step,sketch:{...sketch,points}};
          curve=executeFaceSketch(surfaceFromInput(input),previewStep,params)[0].points.map(p=>new THREE.Vector3(...p));
        }
      }
      const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve),new THREE.LineBasicMaterial({color:0x1677c8,depthTest:false}));line.renderOrder=24;group.add(line);
      const handles=new THREE.Points(new THREE.BufferGeometry().setFromPoints(vertices),new THREE.PointsMaterial({color:0x1677c8,size:10,sizeAttenuation:false,depthTest:false}));handles.renderOrder=25;group.add(handles);
    },
    handleWorkplanePointer(event,view){
      checkOwner();
      if(!mode||mode.phase!=='points')return false;
      const sketch=inputUi.faceSketch(mode.stepId);if(!sketch?.plane)return false;
      const now=currentClickTime=Date.now();
      if(isDoubleClick(event)){mode=null;status('');redraw();return true}
      lastClickTime=now;lastClickPosition={x:event.clientX,y:event.clientY};
      const frame=DEFAULT_SKETCH_PLANES[sketch.plane];if(!frame)return false;
      const local=projectToWorkplane(event,view,frame);
      if(!local){status('選択した平面に点を置けません。');return true}
      try{const uv=facePointToUv(local.toArray(),frame),points=inputUi.faceSketch(mode.stepId).points,step=definition().steps.find(item=>item.id===mode.stepId);if(isFaceSketchOperation(step?.operation)&&points.length>=3&&Math.hypot(uv[0]-points[0][0],uv[1]-points[0][1])<=FACE_SKETCH_TUNING.autoCloseDistance){inputUi.closeFaceSketch(mode.stepId);mode=null;const label=step.operation==='face-spline'?'Spline':'Polyline';status(`閉じた${label}として終了しました`)}else if(inputUi.appendFaceSketchPoint(mode.stepId,uv))status(`${inputUi.faceSketch(mode.stepId).points.length}点 · 続けてクリック、左ダブルクリックで終了`)}catch(error){status(error.message,'error')}
      redraw();return true;
    },
    handleHit(hit,event,pick){
      checkOwner();
      if(!mode)return false;
      if(mode.phase==='choose'&&!hit){
        if(pick&&event){
          const step=definition().steps.find(item=>item.id===mode.stepId);
          if(isFaceSketchOperation(step?.operation)){
            const rect=pick.canvas.getBoundingClientRect(),ray=new pick.THREE.Raycaster();
            ray.setFromCamera(new pick.THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2),pick.camera);
            let best=null;
            for(const[name,frame]of Object.entries(DEFAULT_SKETCH_PLANES)){
              const target=new pick.THREE.Vector3(),plane=new pick.THREE.Plane().setFromNormalAndCoplanarPoint(new pick.THREE.Vector3(...frame.normal),new pick.THREE.Vector3(...frame.origin));
              if(!ray.ray.intersectPlane(plane,target))continue;
              const uv=facePointToUv([target.x,target.y,target.z],frame);
              if(Math.abs(uv[0])<=FACE_SKETCH_TUNING.plateHalfSize&&Math.abs(uv[1])<=FACE_SKETCH_TUNING.plateHalfSize){const distance=ray.ray.origin.distanceTo(target);if(!best||distance<best.distance)best={name,distance}}
            }
            if(best){try{inputUi.setWorkplaneSketch(mode.stepId,best.name);mode.phase='points';status(`${best.name}平面: クリックして点を追加します。左ダブルクリックで終了します。`);redraw()}catch(error){status(error.message,'error')}return true}
          }
        }
        return true;
      }
      if(!hit){status('選択したSTEP面の上をクリックしてください。');return true}
      
      const data=hit.object.userData,faceIndex=data.triangleFaces[hit.faceIndex];
      try{
        if(mode.phase==='choose'||mode.phase==='face'){
          inputUi.setFaceSketch(mode.stepId,data.inputId,faceIndex);if(parameterMode(definition(),mode.stepId,'sketch.points')==='numeric'){mode=null;status('詳細でUV座標を入力してください。');redraw();return true}mode.phase='points';status('面上をクリックして点を追加します。左ダブルクリックで終了します。');
        }else{
          const sketch=inputUi.faceSketch(mode.stepId);
          if(event){const now=currentClickTime=Date.now();if(isDoubleClick(event)){mode=null;status('');redraw();return true}lastClickTime=now;lastClickPosition={x:event.clientX,y:event.clientY}}
          if(data.inputId!==sketch?.inputId||faceIndex!==sketch.faceIndex){status('選択した面の上に点を置いてください。');return true}
          const input=definition().inputs.find(item=>item.id===sketch.inputId),plane=sketchPlane(sketch,surfaceFromInput(input)),local=hit.object.worldToLocal(hit.point.clone());
          if(plane){const uv=facePointToUv([local.x,local.y,local.z],plane),points=sketch.points,step=definition().steps.find(item=>item.id===mode.stepId);if(isFaceSketchOperation(step?.operation)&&points.length>=3&&Math.hypot(uv[0]-points[0][0],uv[1]-points[0][1])<=FACE_SKETCH_TUNING.autoCloseDistance){inputUi.closeFaceSketch(mode.stepId);mode=null;const label=step.operation==='face-spline'?'Spline':'Polyline';status(`閉じた${label}として終了しました`)}else if(inputUi.appendFaceSketchPoint(mode.stepId,uv))status(`${inputUi.faceSketch(mode.stepId).points.length}点 · 続けてクリック、左ダブルクリックで終了`)}
        }
        redraw();
      }catch(error){status(error.message,'error')}
      return true;
    },
  };
}
