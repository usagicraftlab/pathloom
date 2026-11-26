import {parameterMode} from './cad/parameter-modes.js';
import {DEFAULT_SKETCH_PLANES,facePointToUv,faceUvToPoint,isFaceSketchOperation,sketchPlane,surfaceFromInput} from './face-sketch.js';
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

export function initFaceSketchController({canvas,definition,inputUi,status,redraw}){
  let mode=null;
  function checkOwner(){if(mode&&mode.definition!==definition())mode=null}
  // ダブルクリック判定用の前回のクリック情報
  let lastClickTime = 0;
  let lastClickPosition = { x: 0, y: 0 };
  let currentClickTime = 0;
  const isDoubleClick=event=>currentClickTime-lastClickTime<FACE_SKETCH_TUNING.doubleClickMs&&Math.hypot(event.clientX-lastClickPosition.x,event.clientY-lastClickPosition.y)<FACE_SKETCH_TUNING.doubleClickPx;
  const begin=(stepId,phase)=>{mode={definition:definition(),stepId,phase};const step=definition().steps.find(item=>item.id===stepId),label=step?.operation==='face-spline'?'Spline':'Polyline';status(phase==='choose'&&isFaceSketchOperation(step?.operation)?`${label}: 色付きの平面プレート、またはSTEP面をクリックしてください。`:phase==='choose'||phase==='face'?`${label}を作成するSTEPの平面をクリックしてください。`:'クリックして点を追加します。左ダブルクリックで終了します。');redraw()};
  document.addEventListener('pathloom:face-sketch-start',event=>begin(event.detail.stepId,'choose'));
  document.addEventListener('pathloom:face-sketch-plane',event=>{inputUi.setWorkplaneSketch(event.detail.stepId,event.detail.plane);begin(event.detail.stepId,'points')});
  document.addEventListener('pathloom:face-sketch-step',event=>begin(event.detail.stepId,'face'));
  document.addEventListener('pathloom:face-sketch-resume',event=>{if(inputUi.faceSketch(event.detail.stepId))begin(event.detail.stepId,'points')});
  canvas.addEventListener('contextmenu',event=>{if(mode)event.preventDefault()},true);
  canvas.addEventListener('dblclick',event=>{if(!mode)return;event.preventDefault();event.stopPropagation();mode=null;status('');redraw()},true);

  return{
    cancel(){mode=null;lastClickTime=0;redraw()},
    isActive(){checkOwner();return !!mode},
    cacheState(){checkOwner();const sketch=mode&&inputUi.faceSketch(mode.stepId);return[mode?.stepId,JSON.stringify(sketch?.points)]},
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
      const sketch=mode&&inputUi.faceSketch(mode.stepId);if(!sketch?.points.length)return;
      const input=definition().inputs.find(item=>item.id===sketch.inputId),plane=sketchPlane(sketch,surfaceFromInput(input));if(!plane)return;
      const vertices=sketch.points.map(point=>new THREE.Vector3(...faceUvToPoint(point,plane)));
      const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(vertices),new THREE.LineBasicMaterial({color:0x1677c8,depthTest:false}));line.renderOrder=24;group.add(line);
      const handles=new THREE.Points(new THREE.BufferGeometry().setFromPoints(vertices),new THREE.PointsMaterial({color:0x1677c8,size:10,sizeAttenuation:false,depthTest:false}));handles.renderOrder=25;group.add(handles);
    },
    handleWorkplanePointer(event,{THREE,camera,canvas:previewCanvas,placement}){
      checkOwner();
      if(!mode||mode.phase!=='points')return false;
      const sketch=inputUi.faceSketch(mode.stepId);if(!sketch?.plane)return false;
      const now=currentClickTime=Date.now();      if(isDoubleClick(event)){mode=null;status('');redraw();return true}
      lastClickTime=now;lastClickPosition={x:event.clientX,y:event.clientY};
      const frame=DEFAULT_SKETCH_PLANES[sketch.plane];if(!frame)return false;
      const rotation=placement.rotation*Math.PI/180,rotate=([x,y,z])=>[x*Math.cos(rotation)-y*Math.sin(rotation),x*Math.sin(rotation)+y*Math.cos(rotation),z];
      const origin=rotate(frame.origin).map((value,index)=>value+(index===0?placement.x:index===1?placement.y:0)),normal=rotate(frame.normal);
      const rect=previewCanvas.getBoundingClientRect(),ray=new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2),camera);
      const hit=new THREE.Vector3(),plane=new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...normal),new THREE.Vector3(...origin));
      if(!ray.ray.intersectPlane(plane,hit)){status('選択した平面に点を置けません。');return true}
      const angle=-rotation,x=hit.x-placement.x,y=hit.y-placement.y,local=[x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle),hit.z];
      try{const uv=facePointToUv(local,frame),points=inputUi.faceSketch(mode.stepId).points,step=definition().steps.find(item=>item.id===mode.stepId);if(isFaceSketchOperation(step?.operation)&&points.length>=3&&Math.hypot(uv[0]-points[0][0],uv[1]-points[0][1])<=FACE_SKETCH_TUNING.autoCloseDistance){inputUi.closeFaceSketch(mode.stepId);mode=null;const label=step.operation==='face-spline'?'Spline':'Polyline';status(`閉じた${label}として終了しました`)}else if(inputUi.appendFaceSketchPoint(mode.stepId,uv))status(`${inputUi.faceSketch(mode.stepId).points.length}点 · 続けてクリック、左ダブルクリックで終了`)}catch(error){status(error.message,'error')}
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
