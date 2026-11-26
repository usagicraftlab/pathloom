import {parameterMode} from './cad/parameter-modes.js';
import {categoryOf, menuLayoutKey, readMenuLayout} from './cad/add-menu-layout.js';
import {openMenuEditor} from './cad/add-menu-editor.js';
import {explainOperationError} from './operation-feedback.js';
import {createCadWorker} from './cad-worker-client.js';
import {updateRhinoInput} from './gh-brep-live.js';
import {initFaceRangeSelection} from './cad-face-selection.js';
import {initCadGizmo} from './cad-gizmo.js';
import {chooseStepShape} from './step-import.js';
import {initCadChat} from './cad-chat.js';
import {validateDefinition,sectionPoints} from './cad-kernel.js';
import {cadInputUsed,addPrintOutput,printOutputNodes,removePrintOutput,migrateDefinition,emptyGeometryDefinition,newInput,resolveValue,numberParameters,stageDefinition,displayDefinition,operationSpec,recipeFingerprint,appendComponent,componentGroup,COMPONENT_GROUPS,OPERATIONS} from './cad-pipeline.js';
import {initInputUi} from './cad-input-ui.js';
import {initFaceSketchController} from './face-sketch-ui.js';
import {normalizeLibrary,searchLibrary,saveLibraryEntry,applyLibraryOperation} from './cad-library.js';
import {compactProjectGenerators,validateProject} from './pathloom-project.js';
import {createProjectRecovery,parseProjectRecovery,prepareProjectOpen,readLibraryContainer,writeLibraryContainer} from './recovery-migration.js';
import {repeatExport} from './repeat-export.js';
const clone=value=>structuredClone(value),$=id=>document.getElementById(id);
export function initCad(api){
  window.PathloomProjectRecoveryEnabled=true;
  let definition=emptyGeometryDefinition(),sourceId=null,generatorKey=`cad:${crypto.randomUUID()}`,worker=null,idleWorker=null,timer=null,timeout=null,revision=0;
  let curveDataAttributes={},drawing=false,drag=null,pointerStart=null,inputsGroup=null,library=[],history=[],historyIndex=-1,projectPath=null,pending=false,chat=null,inputUi=null,generationError=null,faceSketch=null;
  let workspaceMode='generate',gizmo=null,liveEpoch=0,definitionVersion=0,generationCompletion=null;
  const resizeHandle=document.createElement('div');resizeHandle.className='cad-width-handle';resizeHandle.tabIndex=0;resizeHandle.setAttribute('role','separator');resizeHandle.setAttribute('aria-orientation','vertical');resizeHandle.setAttribute('aria-label','Resize node panel');document.querySelector('.cad-chat-column').append(resizeHandle);
  let panelWidth=null;try{panelWidth=Number(localStorage.getItem('pathloom-node-width'))||null}catch{}
  function applyPanelWidth(value,save=false){panelWidth=Math.max(Math.min(320,innerWidth-24),Math.min(value,innerWidth-24));document.body.style.setProperty('--node-panel-width',panelWidth+'px');resizeHandle.setAttribute('aria-valuenow',Math.round(panelWidth));resizeHandle.setAttribute('aria-valuemin',Math.min(320,innerWidth-24));resizeHandle.setAttribute('aria-valuemax',innerWidth-24);if(save)try{localStorage.setItem('pathloom-node-width',String(panelWidth))}catch{}}
  if(panelWidth)applyPanelWidth(panelWidth);
  let resizing=false;resizeHandle.addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();resizing=true;resizeHandle.setPointerCapture(event.pointerId);document.body.classList.add('resizing-node-panel')});resizeHandle.addEventListener('pointermove',event=>{if(resizing)applyPanelWidth(event.clientX-document.querySelector('.cad-chat-column').getBoundingClientRect().left)});const finishResize=()=>{if(!resizing)return;resizing=false;document.body.classList.remove('resizing-node-panel');applyPanelWidth(panelWidth,true)};resizeHandle.addEventListener('pointerup',finishResize);resizeHandle.addEventListener('pointercancel',finishResize);resizeHandle.addEventListener('lostpointercapture',finishResize);resizeHandle.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();applyPanelWidth(document.querySelector('.cad-chat-column').getBoundingClientRect().width+(event.key==='ArrowRight'?20:-20),true)});window.addEventListener('resize',()=>{if(panelWidth)applyPanelWidth(panelWidth)});

  function setMode(mode,approved=false){if(!approved&&!document.dispatchEvent(new CustomEvent('pathloom:stage-will-change',{cancelable:true,detail:{mode}})))return;if(!['model','generate','parameters','output'].includes(mode))mode='generate';workspaceMode=mode;if(mode!=='generate')document.dispatchEvent(new Event('pathloom:ai-dismiss'));document.body.dataset.workspaceMode=mode;if(inputsGroup)inputsGroup.visible=mode!=='model'&&$('cadShowInputs').checked;for(const button of document.querySelectorAll('.workspace-modes button')){const active=button.dataset.workspaceMode===mode;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1}document.getElementById('cadInputInspector').hidden=true;document.querySelectorAll('.operation-context').forEach(node=>node.hidden=true);if(mode==='output'||mode==='model'){stopVisual();stageRevision++;stageWorker?.terminate();stageWorker=null;clearTimeout(stageTimer);api.clearStagePreview()}else if(selectedStep)previewStep(selectedStep);api.lockPreview(mode!=='output');gizmo?.refresh()}
  document.addEventListener('pathloom:stage-approved',event=>setMode(event.detail.mode,true));
  for(const button of document.querySelectorAll('.workspace-modes button')){button.addEventListener('click',()=>setMode(button.dataset.workspaceMode));button.addEventListener('keydown',event=>{const buttons=[...document.querySelectorAll('.workspace-modes button')];let i=buttons.indexOf(button);if(event.key==='ArrowRight')i=(i+1)%buttons.length;else if(event.key==='ArrowLeft')i=(i+buttons.length-1)%buttons.length;else if(event.key==='Home')i=0;else if(event.key==='End')i=buttons.length-1;else return;event.preventDefault();buttons[i].focus();setMode(buttons[i].dataset.workspaceMode)})}
  let stageWorker=null,stageTimer=null,stageRevision=0,selectedStep=null;
  let visualWorker=null,visualBusy=false,visualLatest=null,visualRevision=0,visualFrame=null,visualTimeout=null,lastVisualSent=0;
  function quickPreview(){if(workspaceMode==='output')return;visualLatest={revision:++visualRevision};if(visualFrame===null)visualFrame=setTimeout(()=>{visualFrame=null;sendVisual()},80)}
  function sendVisual(){if(visualBusy||!visualLatest)return;const wait=80-(performance.now()-lastVisualSent);if(wait>0){if(visualFrame===null)visualFrame=setTimeout(()=>{visualFrame=null;sendVisual()},wait);return}lastVisualSent=performance.now();const job=visualLatest;visualLatest=null;if(!visualWorker){visualWorker=createCadWorker();visualWorker.onerror=()=>{clearTimeout(visualTimeout);visualBusy=false;visualWorker?.terminate();visualWorker=null;visualLatest=null}}visualBusy=true;visualTimeout=setTimeout(()=>{visualWorker?.terminate();visualWorker=null;visualBusy=false;sendVisual()},30000);visualWorker.onmessage=event=>{clearTimeout(visualTimeout);visualBusy=false;if(job.revision===visualRevision&&event.data.ok)api.previewStage(event.data.result,true);sendVisual()};visualWorker.postMessage({kind:'cad-preview',definition,stepId:selectedStep})}
  function stopVisual(){clearTimeout(visualTimeout);visualRevision++;visualLatest=null;visualWorker?.terminate();visualWorker=null;visualBusy=false;if(visualFrame!==null)clearTimeout(visualFrame);visualFrame=null}
  function clearStage(reset=false,keepPreview=false){stageRevision++;stageWorker?.terminate();stageWorker=null;clearTimeout(stageTimer);if(reset){selectedStep=null;stopVisual()}if(!keepPreview&&(reset||!selectedStep))api.clearStagePreview();for(const node of document.querySelectorAll('.stage-toggle input'))node.checked=node.getAttribute('aria-label')===`Show through ${selectedStep}`;$('cadProcessingStatus').textContent=''}
  function previewStep(id){stopVisual();selectedStep=id||null;clearStage();if(workspaceMode==='output')return;if(!id){if(pending)try{quickPreview()}catch{}return;}for(const node of document.querySelectorAll('.operation-shell'))node.querySelector('.stage-toggle input').checked=node.dataset.stepId===id;const own=stageRevision;try{const next=stageDefinition(definition,id);stageWorker=createCadWorker();stageTimer=setTimeout(()=>{if(own===stageRevision){clearStage();$('cadProcessingStatus').textContent='Stage preview exceeded 30 seconds'}},30000);stageWorker.onerror=event=>{if(own===stageRevision){clearStage();$('cadProcessingStatus').textContent=event.message||'Preview failed'}};stageWorker.onmessage=event=>{if(own!==stageRevision)return;stageWorker.terminate();stageWorker=null;clearTimeout(stageTimer);if(!event.data.ok){$('cadProcessingStatus').textContent=event.data.error;return}api.previewStage(event.data.result,true);const value=event.data.result.previewValue;$('cadProcessingStatus').textContent=typeof value==='number'||typeof value==='boolean'?String(value):Array.isArray(value)&&value.every(v=>typeof v==='number')?value.join(', '):''};stageWorker.postMessage({kind:'cad-stage',definition:next})}catch(error){$('cadProcessingStatus').textContent=error.message}}
  $('cadShowFinal').addEventListener('click',()=>clearStage(true));
  const localErrors=document.createElement('details');localErrors.className='generation-error-details';localErrors.hidden=true;localErrors.innerHTML='<summary>エラーの詳細</summary><pre></pre><button type="button" class="generation-cad-repair">CAD履歴で修復箇所を表示</button>';$('cadStatus').after(localErrors);const repairButton=localErrors.querySelector('.generation-cad-repair');
  const status=message=>{$('cadStatus').textContent=message;if(!generationError||generationError==='Recalculating…')localErrors.hidden=true};
  const invoke=(command,args={})=>{if(!window.__TAURI__?.core?.invoke)throw new Error('This action requires Pathloom Desktop');return window.__TAURI__.core.invoke(command,args)};
  let inputDrawState=null,inputDrawFrame=null,sketchOverlay=null;
  function redrawSketch(){
    if(!sketchOverlay)return;
    for(const child of [...sketchOverlay.children]){
      child.geometry.dispose();
      child.material.dispose();
      sketchOverlay.remove(child);
    }
    const {THREE,dirty}=api.preview();
    faceSketch.draw(THREE,sketchOverlay);
    dirty();
  }
  function scheduleDrawInputs(){if(inputDrawFrame===null)inputDrawFrame=requestAnimationFrame(()=>{inputDrawFrame=null;drawInputs()})}
  function disposeInputs(){inputDrawState=null;if(!inputsGroup)return;api.preview().scene?.remove(inputsGroup);inputsGroup.traverse(node=>{node.geometry?.dispose();node.material?.dispose()});inputsGroup=null;sketchOverlay=null}
  function drawInputs(){
    const {THREE,scene,dirty}=api.preview();if(!THREE||!scene)return;
    const placement=api.placement(sourceId),state=[scene,sourceId,placement.x,placement.y,placement.rotation,$('cadShowInputs').checked,inputUi?.selectedId(),inputUi?.surfaceSelectionId(),...(faceSketch?.cacheState()||[])];
    for(const input of definition.inputs.filter(i=>i.visible&&i.exposed===true)){state.push(input.id,input.type);if(input.type==='surface')state.push(input.meshes,[...(inputUi?.selectedFaces(input.id)||[])].join(','));else if(input.type==='curve')state.push(input.curve.type,input.curve.closed,JSON.stringify(input.curve.points));else if(input.type==='point')state.push(...input.value)}
    if(inputsGroup?.parent===scene&&inputDrawState?.length===state.length&&state.every((value,index)=>value===inputDrawState[index]))return;
    disposeInputs();inputDrawState=state;inputsGroup=new THREE.Group();inputsGroup.position.set(placement.x,placement.y,0);inputsGroup.rotation.z=placement.rotation*Math.PI/180;inputsGroup.visible=workspaceMode!=='model'&&$('cadShowInputs').checked;
    for(const input of definition.inputs.filter(i=>i.visible&&i.exposed===true)){
      const selected=input.id===inputUi?.selectedId(),color=selected?0x227dc7:0x8095a4;
      if(input.type==='curve'){
        const vertices=input.curve.points.map(([x,y,z=0])=>new THREE.Vector3(x,y,z+.1));let sampled=vertices;
        if(vertices.length>=3){if(input.cadBinding&&input.curve.closed)sampled=[...vertices,vertices[0]];else if(input.curve.closed)sampled=sectionPoints(input.curve,180).map(([x,y])=>new THREE.Vector3(x,y,.1));else if(input.curve.type==='control')sampled=new THREE.CatmullRomCurve3(vertices,false).getPoints(180)}
        const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(sampled),new THREE.LineBasicMaterial({color,depthTest:false}));line.renderOrder=20;inputsGroup.add(line);
        if(selected){const handles=new THREE.Points(new THREE.BufferGeometry().setFromPoints(vertices),new THREE.PointsMaterial({color,size:9,sizeAttenuation:false,depthTest:false}));handles.renderOrder=21;inputsGroup.add(handles)}
      }else if(input.type==='surface'){for(const mesh of input.meshes){const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));geometry.setIndex(mesh.indices);geometry.computeVertexNormals();const object=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:inputUi?.surfaceSelectionId()===input.id&&!inputUi.selectedFaces(input.id)?.size?0x83b6e0:0xb8c2cf,side:THREE.DoubleSide,roughness:.65,depthTest:inputUi?.surfaceSelectionId()!==input.id||!!inputUi.selectedFaces(input.id)?.size}));object.renderOrder=18;object.userData={inputId:input.id,triangleFaces:mesh.triangleFaces};inputsGroup.add(object);const faces=inputUi?.selectedFaces(input.id);if(faces?.size&&mesh.triangleFaces){const indices=mesh.indices.filter((_,index)=>faces.has(mesh.triangleFaces[Math.floor(index/3)]));const highlight=new THREE.BufferGeometry();highlight.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));highlight.setIndex(indices);const overlay=new THREE.Mesh(highlight,new THREE.MeshBasicMaterial({color:0x62a6ef,transparent:true,opacity:.65,side:THREE.DoubleSide,depthTest:false,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));overlay.userData={inputId:input.id,selectionOverlay:true};overlay.renderOrder=21;inputsGroup.add(overlay)}}}else if(input.type==='point'){
        const point=new THREE.Points(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...input.value)]),new THREE.PointsMaterial({color,size:selected?11:7,sizeAttenuation:false,depthTest:false}));point.renderOrder=22;inputsGroup.add(point);
      }
    }
    sketchOverlay=new THREE.Group();inputsGroup.add(sketchOverlay);
    faceSketch?.draw(THREE,sketchOverlay);
    scene.add(inputsGroup);gizmo?.refresh();dirty();
  }
  function render(){ $('cadName').value=definition.name;inputUi?.refresh(); }
  const usedCadBindingIds=()=>definition.inputs.filter(input=>input.cadBinding&&cadInputUsed(definition,input.id)).map(input=>input.cadBinding.id);
  function navigateBindings(bindingIds,{kind='selection',activate=false}={}){document.dispatchEvent(new CustomEvent('pathloom:generation-navigation',{detail:{bindingIds,kind,activate,sourceId}}))}
  repairButton.addEventListener('click',()=>{const bindingIds=usedCadBindingIds();if(!bindingIds.length)return;navigateBindings(bindingIds,{kind:'error',activate:true});setMode('model')});
  let pendingEditRecorded=false;
  function markPending(message,alreadyRecorded=false){pendingEditRecorded=alreadyRecorded;generationError=message;updateUndo();if(sourceId)api.invalidate(sourceId,message);if(message==='Recalculating…'){status('モデルを再計算しています…');$('cadStatus').dataset.state='busy'}else{const error=explainOperationError(message),bindingIds=usedCadBindingIds();status(error.title+' · '+(sourceId?'前回の形状を表示しています。':'')+error.hint);$('cadStatus').dataset.state='error';localErrors.querySelector('pre').textContent=error.details;repairButton.hidden=!bindingIds.length;localErrors.open=!!bindingIds;localErrors.hidden=false}}
  function cancelJob(keepPreview=false){if(generationCompletion){generationCompletion({ok:false,cancelled:true,error:'Generation cancelled'});generationCompletion=null}if(!keepPreview)stopVisual();clearStage(false,keepPreview);revision++;worker?.terminate();worker=null;clearTimeout(timer);timer=null;clearTimeout(timeout);pending=false}
  function queueGenerate(record=true){definitionVersion++;chat?.discard();cancelJob(true);scheduleDrawInputs();markPending('Recalculating…',!record);pending=true;try{quickPreview()}catch{}timer=setTimeout(()=>generate(record),800)}
  function remember(){if(historyIndex>=0&&JSON.stringify(history[historyIndex])===JSON.stringify(definition))return;history=history.slice(0,historyIndex+1);history.push(clone(definition));if(history.length>30)history.shift();historyIndex=history.length-1;updateUndo()}
  function updateUndo(){$('cadUndo').disabled=historyIndex<=0&&(!generationError||pendingEditRecorded);$('cadRedo').disabled=historyIndex>=history.length-1}
  let parameterDrag=false;
  document.addEventListener('pointerdown',event=>{if(event.button===0&&event.target.matches('input[type=range]')&&event.target.closest('.cad-panel'))parameterDrag=true},true);
  const finishParameterDrag=()=>{if(!parameterDrag)return;parameterDrag=false;if(pending){clearTimeout(timer);timer=setTimeout(()=>generate(),120)}};
  document.addEventListener('pointerup',finishParameterDrag,true);document.addEventListener('pointercancel',finishParameterDrag,true);window.addEventListener('blur',finishParameterDrag);
  function generate(record=true){
    if(!sourceId&&printOutputNodes(definition).every(output=>output.source===null)){cancelJob();generationError=null;pending=false;$('cadStatus').dataset.state='ready';localErrors.hidden=true;if(record)remember();updateUndo();drawInputs();status('コンポーネントを追加して生成を開始します。');return Promise.resolve({ok:true,empty:true})}
    if(parameterDrag){clearTimeout(timer);timer=setTimeout(()=>generate(record),150);return Promise.resolve({ok:false,cancelled:true,error:'Parameter edit in progress'})}
    syncPrintInputs(false);stopVisual();cancelJob(true);const own=revision,valid=definition;
    const completion=new Promise(resolve=>generationCompletion=resolve);
    markPending('Recalculating…',!record);pending=true;status('モデルを再計算しています…');worker=idleWorker||createCadWorker();idleWorker=null;
    const fail=message=>{if(own!==revision)return;const complete=generationCompletion;generationCompletion=null;stopVisual();cancelJob();markPending(message,!record);complete?.({ok:false,error:message})};
    timeout=setTimeout(()=>fail('Generation exceeded 30 seconds. Reduce samples, layers or copies.'),30000);
    worker.onerror=event=>fail(event.message||'Worker failed');worker.onmessage=event=>{
      if(own!==revision)return;if(!event.data.ok){fail(event.data.error);return}const result=event.data.result,complete=generationCompletion;generationCompletion=null;idleWorker=worker;worker=null;stopVisual();cancelJob(true);
      try{if(definition.editor)result.definition.editor=clone(definition.editor);for(const step of result.definition.steps){const current=definition.steps.find(s=>s.id===step.id);for(const key of ['group','label','origin'])if(current?.[key]!==undefined)step[key]=clone(current[key])}validateDefinition(result.definition);sourceId=api.apply(result,generatorKey,sourceId)??null;curveDataAttributes=result.curveAttributes||{};generationError=null;$('cadStatus').dataset.state='ready';localErrors.hidden=true;inputUi.syncLinks();inputUi.syncResults();if(selectedStep&&definition.steps.some(step=>step.id===selectedStep))previewStep(selectedStep);else clearStage(true);if(record)remember();updateUndo();drawInputs();const paths=(result.objects||[{paths:result.paths}]).flatMap(o=>o.paths);status(`${new Set(paths.map(p=>p.points[0][2])).size} layers · ${paths.length} curves${result.objects?.length>1?' · '+result.objects.length+' objects':''}${result.warnings.length?' · '+result.warnings.join(' · '):''}`);complete?.({ok:true,result})}catch(error){markPending(error.message,!record);complete?.({ok:false,error:error.message})}
    };worker.postMessage(valid);return completion;
  }
  function replace(next,{recordImmediately=false}={}){
    const checked=validateDefinition(next);
    if(recordImmediately)remember();
    definition=checked;render();
    if(recordImmediately)remember();
    queueGenerate(!recordImmediately);
  }
  function newGenerator(){idleWorker?.terminate();idleWorker=null;document.dispatchEvent(new Event('pathloom:ai-dismiss'));chat?.cancel();cancelJob();setDrawing(false);sourceId=null;generationError=null;generatorKey=`cad:${crypto.randomUUID()}`;definition=emptyGeometryDefinition();history=[];historyIndex=-1;inputUi.restoreSelection('');render();generate()}
  function selectGenerator(id){const source=api.sources().find(s=>s.id===id);if(!source?.generator||id===sourceId)return;if((source.generatorGroup||source.liveSource)===generatorKey){sourceId=id;drawInputs();return}idleWorker?.terminate();idleWorker=null;document.dispatchEvent(new Event('pathloom:ai-dismiss'));chat?.cancel();cancelJob();clearStage(true);setDrawing(false);sourceId=id;generationError=source.generationError||null;generatorKey=source.generatorGroup||source.liveSource||`cad:${id}`;definition=migrateDefinition(source.generator);history=[];historyIndex=-1;remember();render();drawInputs();status('');if(generationError?.startsWith('CAD input ')){syncPrintInputs(false);generate(false)}else syncPrintInputs()}
  function updateEditor(editor, record=false){
    if(record)remember();
    definition.editor=editor;
    api.setEditorState(sourceId,editor);
    if(record){
      remember();
      pendingEditRecorded=true;
      updateUndo();
    }
  }
  let pointPick=null;
  inputUi=initInputUi({pickPoint(target){pointPick=target;status('生成プレビューで位置をクリック（Escで取消）')},cancelPick(){pointPick=null;faceSketch?.cancel();gizmo?.refresh()},curveAttributes:()=>pending?{}:curveDataAttributes,definition:()=>definition,saveComponent:id=>openComponentSave(id),isSavedComponent:step=>isSavedComponent(step),layoutChanged:updateEditor,navigateBindings,editWithAi:id=>{setMode('generate');chat?.editStep(id)},previewStep,previewStepId:()=>selectedStep,sourceId:()=>sourceId,replace,changed:queueGenerate,redraw:drawInputs,visibilityChanged:input=>api.setInputVisibility(sourceId,input.id,input.visible),error:message=>api.toast(message,'error'),toast:message=>api.toast(message),printSettings:api.printSettings,printLinks:api.printLinks,setPrintLink:(target,key,on)=>api.setPrintLink(target,sourceId,key,on)});
  faceSketch=initFaceSketchController({canvas:api.preview().canvas,definition:()=>definition,inputUi,
    dragView:()=>!pointPick&&workspaceMode!=='output'&&workspaceMode!=='model'&&inputsGroup?.visible
      ? {...api.preview(),group:inputsGroup} : null,
    pickFace:pickCadFace,redrawSketch,status:(message,kind)=>kind==='error'?api.toast(message,'error'):status(message),redraw:drawInputs});
  document.addEventListener('pathloom:cad-selection-navigation',event=>inputUi.highlightCadBindings(event.detail.bindingIds||[]));
  function syncPrintInputs(recalculate=true){const values=api.printSettings();let changed=false;for(const input of definition.inputs)if(input.printSetting&&Number.isFinite(values[input.printSetting])&&input.value!==values[input.printSetting]){input.value=values[input.printSetting];input.min=Math.min(input.min,input.value);input.max=Math.max(input.max,input.value);changed=true}if(changed){inputUi.syncValues();if(recalculate)queueGenerate()}return changed}
  document.addEventListener('input',event=>{if(Object.hasOwn(api.printSettings(),event.target.id))syncPrintInputs()});document.addEventListener('pathloom:print-links-changed',()=>syncPrintInputs());
  $('objectList').addEventListener('click',event=>{if(event.target.closest('.object-header'))selectGenerator(event.target.closest('.object-card').dataset.source)});
  document.addEventListener('pathloom:select-source',event=>selectGenerator(event.detail.sourceId));
  function setDrawing(value){drawing=value;const {controls}=api.preview();if(controls)controls.enabled=!value;if(value)status('Click to place curve points. Right-click finishes.');drawInputs()}
  function planePoint(event,z=0){const {THREE,camera,canvas}=api.preview();if(!THREE||!camera)return null;const rect=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1),camera);const hit=new THREE.Vector3();if(!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),-z),hit))return null;const placement=api.placement(sourceId),a=-placement.rotation*Math.PI/180,x=hit.x-placement.x,y=hit.y-placement.y;return[Number((x*Math.cos(a)-y*Math.sin(a)).toFixed(3)),Number((x*Math.sin(a)+y*Math.cos(a)).toFixed(3))]}
  const {canvas}=api.preview();let selectionStart=null;
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&pointPick){pointPick=null;status('')}});
  document.addEventListener('pointerdown',event=>{if(event.target!==canvas)pointPick=null},true);
  canvas.addEventListener('pointerdown',event=>{
    if(!pointPick||event.button!==0)return;
    const pick=pointPick;
    pointPick=null;
    if(workspaceMode!=='generate'&&workspaceMode!=='parameters'||!definition.steps.includes(pick.step))return;
    const xy=planePoint(event,pick.z);
    if(!xy){status('この視点ではXY平面に位置を指定できません。');return}
    event.preventDefault();
    event.stopImmediatePropagation();
    status('');
    pick.apply([...xy,pick.z]);
  },true);
  gizmo=initCadGizmo({preview:api.preview,error:message=>api.toast(message,'error'),selection(){if(workspaceMode==='model'||workspaceMode==='output'||!inputsGroup?.visible)return null;const ids=inputUi.surfaceSelectionIds(),items=ids.map(id=>{const input=definition.inputs.find(i=>i.id===id);return input?.brep&&!input.cadBinding&&!input.liveSource?{id,data:input.brep.data,faces:new Set(inputUi.selectedFaces(id)||[])}:null}).filter(Boolean);if(!items.length||items.length!==ids.length||items.some(item=>parameterMode(definition,'input:'+item.id,'value')==='numeric'))return null;return{items,faceSets:new Map(items.map(item=>[item.id,item.faces])),objects:inputsGroup.children.filter(n=>items.some(item=>item.id===n.userData.inputId))}},async commit(target,offset){const rotation=-api.placement(sourceId).rotation*Math.PI/180;const local=[offset[0]*Math.cos(rotation)-offset[1]*Math.sin(rotation),offset[0]*Math.sin(rotation)+offset[1]*Math.cos(rotation),offset[2]];await inputUi.transformSurface(target,local)}});
  document.addEventListener('pathloom:geometry-selection',event=>{if(event.detail.owner!=='inputs')inputUi.clearSurfaceSelection()});
  function pickCadFace(event){const {THREE,camera}=api.preview();if(!THREE||!camera||!inputsGroup?.visible)return null;const r=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2),camera);inputsGroup.updateWorldMatrix(true,true);return ray.intersectObjects(inputsGroup.children.filter(node=>node.userData.triangleFaces),false)[0]}
  initFaceRangeSelection({preview:api.preview,enabled:()=>workspaceMode!=='model'&&workspaceMode!=='output'&&inputsGroup?.visible&&!gizmo.isBusy(),objects:()=>inputsGroup?.children.filter(n=>n.userData.inputId&&definition.inputs.find(input=>input.id===n.userData.inputId)?.brep)||[],click(event){const hit=pickCadFace(event);if(hit){document.dispatchEvent(new CustomEvent('pathloom:geometry-selection',{detail:{owner:'inputs'}}));inputUi.selectFace(event,hit.object.userData.inputId,hit.object.userData.triangleFaces[hit.faceIndex])}},select(selection){document.dispatchEvent(new CustomEvent('pathloom:geometry-selection',{detail:{owner:'inputs'}}));inputUi.selectFacesInRange(selection)}});
  let facePick=null;
  canvas.addEventListener('pointerdown',event=>{facePick=event.button===0?[event.clientX,event.clientY]:null});
  canvas.addEventListener('pointerup',event=>{
    const start=facePick;facePick=null;
    if(start&&Math.hypot(event.clientX-start[0],event.clientY-start[1])<=4)handlePreviewClick(event);
  });
  function handlePreviewClick(event){
    if(workspaceMode==='model'||workspaceMode==='output'||gizmo.isBusy())return;
    const {THREE,camera}=api.preview();
    if(!THREE||!camera)return;
    if(faceSketch?.handleWorkplanePointer(event,{THREE,camera,group:inputsGroup})){selectionStart=null;return}
    if(!inputsGroup?.visible){if(faceSketch?.isActive())faceSketch.handleHit(null);return}
    const hit=pickCadFace(event);
    if(faceSketch?.handleHit(hit,event,{THREE,camera,canvas})){selectionStart=null;return}
    if(hit){
      document.dispatchEvent(new CustomEvent('pathloom:geometry-selection',{detail:{owner:'inputs'}}));
      const data=hit.object.userData;
      if(event.metaKey&&event.shiftKey)inputUi.selectFace(event,data.inputId,data.triangleFaces[hit.faceIndex]);
      else inputUi.selectSurface(data.inputId);
      selectionStart=null;drawInputs();
    }else if(!event.metaKey&&!event.shiftKey)inputUi.clearSurfaceSelection();
  }
  canvas.addEventListener('pointerdown',event=>{
    if(event.button!==0||workspaceMode==='output'||workspaceMode==='model'||!$('cadShowInputs').checked)return;const {THREE,camera}=api.preview();if(!THREE||!camera)return;const rect=canvas.getBoundingClientRect(),placement=api.placement(sourceId),a=placement.rotation*Math.PI/180;let nearest=14;drag=null;
    for(const input of definition.inputs.filter(input=>input.visible&&input.exposed===true)){
      if(input.cadBinding||parameterMode(definition,'input:'+input.id,'value')==='numeric')continue;const points=input.type==='point'?[input.value]:input.type==='curve'?input.curve.points:[];
      points.forEach(([x,y,z=.1],index)=>{const point=new THREE.Vector3(x*Math.cos(a)-y*Math.sin(a)+placement.x,x*Math.sin(a)+y*Math.cos(a)+placement.y,z).project(camera),distance=Math.hypot((point.x+1)*rect.width/2+rect.left-event.clientX,(1-point.y)*rect.height/2+rect.top-event.clientY);if(distance<nearest){nearest=distance;drag={inputId:input.id,index,z:input.type==='point'?z:0}}});
    }
    if(!drawing&&!drag)return;
    if(drag)inputUi.choose(drag.inputId);
    event.stopImmediatePropagation();event.preventDefault();if(api.preview().controls)api.preview().controls.enabled=false;pointerStart=[event.clientX,event.clientY];canvas.setPointerCapture(event.pointerId);
  },true);
  canvas.addEventListener('pointermove',event=>{if(!drag)return;const input=definition.inputs.find(i=>i.id===drag.inputId),point=planePoint(event,drag.z);if(input&&point){if(input.type==='curve')input.curve.points[drag.index]=point;else input.value=[...point,input.value[2]];drawInputs()}},true);
  function finishPointer(event){if(!pointerStart)return;
    if(drawing&&!drag&&Math.hypot(event.clientX-pointerStart[0],event.clientY-pointerStart[1])<5){const input=inputUi.selected(),point=planePoint(event);if(input?.type==='curve'&&point&&input.curve.points.length<256)input.curve.points.push(point)}
    drag=null;pointerStart=null;if(api.preview().controls)api.preview().controls.enabled=!drawing;inputUi.refresh();queueGenerate();if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
  }
  canvas.addEventListener('pointerup',finishPointer,true);canvas.addEventListener('pointercancel',finishPointer,true);
  canvas.addEventListener('pointerdown',event=>{if(!drawing&&event.button===0)selectionStart=[event.clientX,event.clientY]});
  canvas.addEventListener('pointerup',event=>{if(!drawing&&selectionStart&&Math.hypot(event.clientX-selectionStart[0],event.clientY-selectionStart[1])<4){const id=api.pickSource(event);if(id)selectGenerator(id)}selectionStart=null});
  canvas.addEventListener('contextmenu',event=>event.preventDefault(),true);
  $('cadNew').addEventListener('click',newGenerator);document.addEventListener('keydown',event=>{if(!event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||event.key.toLowerCase()!=='n'||event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])')||document.querySelector('dialog[open],.modal-backdrop:not([hidden])'))return;event.preventDefault();$('cadNew').click()});$('cadName').addEventListener('change',()=>{definition.name=$('cadName').value;queueGenerate()});$('cadShowInputs').addEventListener('change',drawInputs);
  for(const[id,delta]of [['cadUndo',-1],['cadRedo',1]])$(id).addEventListener('click',()=>{const index=generationError&&!pendingEditRecorded&&delta<0?historyIndex:historyIndex+delta;if(index<0||index>=history.length)return;historyIndex=index;definition=clone(history[index]);render();updateUndo();queueGenerate(false)});
  $('cadToggle').addEventListener('click',()=>{$('cadPanel').hidden=!$('cadPanel').hidden;api.lockPreview(!$('cadPanel').hidden);if($('cadPanel').hidden&&drawing)setDrawing(false);if(!$('cadPanel').hidden){drawInputs();chat?.refresh()}});
  async function loadLibrary(){try{const parsed=JSON.parse(await invoke('cad_library')),read=readLibraryContainer(parsed,'component');library=normalizeLibrary(read.entries);if(read.migrated)await invoke('cad_library',{content:JSON.stringify(writeLibraryContainer(library,'component'))});renderLibrary()}catch(error){status(error.message)}}
  function renderLibrary(){const host=$('cadLibrary'),previous=host.value;host.replaceChildren();const matches=searchLibrary(library,$('cadLibrarySearch').value,$('cadLibraryFilter').value);for(const entry of matches){const option=document.createElement('option');option.value=entry.id;option.textContent=entry.name;option.title=`${entry.kind==='operation'?'Component':'Legacy project'} · revision ${entry.revision}`;host.append(option)}if(matches.some(entry=>entry.id===previous))host.value=previous;$('cadLibraryInfo').textContent=matches.length?`${matches.length} saved Components`:'No matching Components';inputUi?.refresh()}
  $('cadLibrarySearch').addEventListener('input',renderLibrary);$('cadLibraryFilter').addEventListener('change',renderLibrary);
  $('cadLibrary').addEventListener('change',()=>{const entry=library.find(e=>e.id===$('cadLibrary').value);if(entry){$('cadLibraryInfo').textContent=[entry.description,...entry.tags].filter(Boolean).join(' · ');$('cadLibraryName').value=entry.name;$('cadLibraryDescription').value=entry.description;$('cadLibraryTags').value=entry.tags.join(', ')}});
  $('cadLibrarySave').addEventListener('click',async()=>{
    try{if(pending)throw new Error('Wait for generation to finish');if(generationError)throw new Error('Fix the generation error before saving a library item');const kind='operation',previous=library.find(e=>e.id===$('cadLibrary').value),name=$('cadLibraryName').value||definition.name;
      const entry=saveLibraryEntry(library,{kind,definition,stepId:$('cadLibraryStep').value,name,description:$('cadLibraryDescription').value,tags:$('cadLibraryTags').value.split(',').map(s=>s.trim()).filter(Boolean),previousId:$('cadLibraryRevision').checked&&previous?.kind===kind?previous.id:null},crypto.randomUUID(),new Date().toISOString());
      const next=normalizeLibrary([...library,entry]);await invoke('cad_library',{content:JSON.stringify(writeLibraryContainer(next,'component'))});library=next;renderLibrary();$('cadLibrary').value=entry.id;status(`Saved ${entry.name}`);
    }catch(error){status(error.message)}
  });
  let savingComponentId=null;
  function isSavedComponent(step){const spec=operationSpec(definition,step);if(!spec?.recipe)return true;return library.some(entry=>entry.kind==='operation'&&entry.step.operation===step.operation&&entry.step.version===step.version&&recipeFingerprint(entry.recipes?.find(r=>r.id===spec.id&&r.version===spec.version))===recipeFingerprint(definition.recipes?.find(r=>r.id===spec.id&&r.version===spec.version)))}
  function openComponentSave(id){const step=definition.steps.find(s=>s.id===id);if(!step)return;savingComponentId=id;const spec=operationSpec(definition,step),previous=library.find(entry=>entry.id===step.origin?.libraryId);$('componentSaveName').value=step.label||spec.label;$('componentSaveGroup').value=previous?.group||componentGroup(definition,step);$('componentRevisionRow').hidden=!previous;$('componentSaveRevision').checked=!!previous;$('componentSaveError').textContent='';$('componentGroupOptions').replaceChildren();for(const group of [...new Set([...COMPONENT_GROUPS,...library.map(e=>e.group).filter(Boolean)])]){const option=document.createElement('option');option.value=group;$('componentGroupOptions').append(option)}$('componentSaveDialog').showModal()}
  $('componentSaveClose').addEventListener('click',()=>$('componentSaveDialog').close());
  $('componentSaveForm').addEventListener('submit',async event=>{event.preventDefault();try{if(pending||generationError)throw new Error('Finish valid generation before saving a Component');const step=definition.steps.find(s=>s.id===savingComponentId);if(!step)throw new Error('Component no longer exists');const group=$('componentSaveGroup').value.trim(),name=$('componentSaveName').value.trim();if(!group||group.length>80)throw new Error('Choose a group');const previous=library.find(e=>e.id===step.origin?.libraryId);const snapshot=clone(definition),saved=snapshot.steps.find(s=>s.id===step.id);saved.group=group;saved.label=name;const entry=saveLibraryEntry(library,{kind:'operation',definition:snapshot,stepId:step.id,name,group,description:previous?.description||'',tags:previous?.tags||[],previousId:$('componentSaveRevision').checked?previous?.id:null},crypto.randomUUID(),new Date().toISOString());const next=normalizeLibrary([...library,entry]);$('componentSaveConfirm').disabled=true;await invoke('cad_library',{content:JSON.stringify(writeLibraryContainer(next,'component'))});library=next;Object.assign(step,{group,label:name,origin:{libraryId:entry.id,revision:entry.revision}});api.setComponentMetadata(sourceId,step.id,{group,label:name,origin:step.origin});renderLibrary();inputUi.refresh();$('componentSaveDialog').close();api.toast(`Saved Component · ${name}`)}catch(error){$('componentSaveError').textContent=error.message}finally{$('componentSaveConfirm').disabled=false}});
  function useLibraryEntry(id,addNode=false){try{const entry=library.find(e=>e.id===id);if(!entry)return;chat?.cancel();
    if(entry.kind==='operation')replace(applyLibraryOperation(definition,entry,{detached:true,replaceTerminal:false}));
    else{cancelJob();sourceId=null;generatorKey=`cad:${crypto.randomUUID()}`;definition=migrateDefinition(entry.definition);history=[];historyIndex=-1;render();generate()}
  }catch(error){status(error.message)}}
  $('cadLibraryLoad').addEventListener('click',()=>useLibraryEntry($('cadLibrary').value));
  const addMenu=document.createElement('div');addMenu.className='operation-context add-node-menu';addMenu.hidden=true;addMenu.setAttribute('aria-label','Add Component menu');document.body.append(addMenu);
  function closeAddMenu(){if(addMenu.querySelector('.ai-component-card'))document.dispatchEvent(new CustomEvent('pathloom:ai-dismiss'));addMenu.hidden=true}
  function createWithAi(create,host){if(!host.hidden){document.dispatchEvent(new CustomEvent('pathloom:ai-dismiss'));host.hidden=true;create.setAttribute('aria-expanded','false');return}create.setAttribute('aria-expanded','true');chat?.newComponent(undefined,host)}
  document.addEventListener('pathloom:ai-inline-close',event=>{const host=event.detail?.host;if(addMenu.contains(host))host.previousElementSibling?.setAttribute('aria-expanded','false')});
  function showAddMenu(event){
    if(workspaceMode!=='generate'||event.defaultPrevented||event.target.closest('.graph-node,.node-toolbar,.node-port,.node-wire,.operation-shell,button,input,textarea,select,summary,a,form,details'))return;
    event.preventDefault();document.getElementById('cadInputInspector').hidden=true;closeAddMenu();document.querySelectorAll('.operation-context').forEach(menu=>menu.hidden=true);renderAddMenu(event);
  }
  function renderAddMenu(event){
    addMenu.replaceChildren();
    const search=document.createElement('input');search.type='search';search.className='component-menu-search';search.placeholder='Search components…';search.setAttribute('aria-label','Search components');const root=document.createElement('details'),heading=document.createElement('summary');heading.textContent='Add Component';root.append(heading);
    const makeGroup=label=>{const detail=document.createElement('details'),summary=document.createElement('summary');summary.textContent=label;detail.append(summary);return detail};
    const savedOperations=searchLibrary(library,'','operation');
    const groups=[...new Set([...COMPONENT_GROUPS,...savedOperations.map(entry=>entry.group||'Custom')])];
    let layout;
    try{layout=readMenuLayout(localStorage.getItem(menuLayoutKey),groups)}
    catch{layout=readMenuLayout(null,groups)}
    const items=[],categories=new Map(layout.categories.map(({id,name})=>[id,makeGroup(name)]));
    function place(id,group,button,name=button.textContent){
      const item={id,group,name};items.push(item);
      (categories.get(categoryOf(layout,item))||root).append(button);
    }
    for(const[type,label]of [['point','Point'],['surface','STEP Input'],['rhino','Rhino B-rep Input']]){const button=document.createElement('button');button.type='button';button.textContent=label;button.addEventListener('click',async()=>{try{closeAddMenu();const shape=type==='surface'?await chooseStepShape():null;if(type==='surface'&&!shape)return;const next=clone(definition);if(type==='rhino'&&next.inputs.some(input=>input.liveSource==='gh-brep-1')){inputUi.restoreSelection(next.inputs.find(input=>input.liveSource==='gh-brep-1').id);return}const input=newInput(type==='rhino'?'surface':type,next.inputs);if(type==='rhino'){input.name='Rhino B-rep Input';input.liveSource='gh-brep-1'}if(shape){input.filename=shape.name;input.meshes=shape.meshes;if(shape.brep){input.brep=shape.brep;input.faces=shape.faces;input.kernel=shape.kernel}}input.exposed=true;next.inputs.push(input);replace(next);inputUi.restoreSelection(input.id);drawInputs()}catch(error){api.toast(error.message,'error')}});place('input:'+type,null,button)}
    for(const[operation,spec]of Object.entries(OPERATIONS)){if(spec.legacy)continue;const button=document.createElement('button');button.type='button';button.textContent=spec.label;button.dataset.search=[operation,spec.description||''].join(' ');button.addEventListener('click',()=>{try{closeAddMenu();const outputStep=definition.steps.find(step=>step.id===definition.output),outputType=operationSpec(definition,outputStep)?.returns,faceSketchOperation=operation==='face-polyline'||operation==='face-spline',next=appendComponent(definition,operation,{detached:faceSketchOperation||definition.output!==null&&!['curve','contours'].includes(outputType)}),created=next.steps.at(-1);replace(next);if(faceSketchOperation)queueMicrotask(()=>document.dispatchEvent(new CustomEvent('pathloom:face-sketch-start',{detail:{stepId:created.id}})))}catch(error){api.toast(error.message,'error')}});place('operation:'+operation,spec.group,button)}
    const printOutputButton=document.createElement('button');printOutputButton.type='button';printOutputButton.textContent='Print output';printOutputButton.addEventListener('click',()=>{try{closeAddMenu();replace(addPrintOutput(definition))}catch(error){api.toast(error.message,'error')}});place('action:print','Toolpath',printOutputButton);
    for(const entry of savedOperations){const button=document.createElement('button');button.type='button';button.textContent=entry.name;button.title=entry.description||entry.name;button.addEventListener('click',()=>{closeAddMenu();useLibraryEntry(entry.id,true)});place('library:'+entry.id,entry.group||'Custom',button,entry.name+' · Library r'+entry.revision)}
    for(const category of categories.values()){
      if(category.childElementCount>1)root.append(category);
    }
    const create=document.createElement('button');create.type='button';create.textContent='Create new component';create.setAttribute('aria-expanded','false');const aiHost=document.createElement('div');aiHost.className='add-node-ai-host';aiHost.hidden=true;create.addEventListener('click',()=>createWithAi(create,aiHost));const empty=document.createElement('p');empty.className='component-search-empty';empty.textContent='No matching components';empty.hidden=true;
    const edit=document.createElement('button');
    edit.type='button';
    edit.textContent='Edit categories';
    edit.addEventListener('click',()=>{
      try{
        document.dispatchEvent(new Event('pathloom:ai-dismiss'));
        openMenuEditor(addMenu,groups,items,()=>renderAddMenu(event));
      }catch(error){api.toast(error.message,'error')}
    });
    addMenu.append(search,root,empty,edit,create,aiHost);
    addMenu.hidden=false;
    const entries=[...root.querySelectorAll('button')].map(button=>{const groups=[];for(let parent=button.parentElement;parent&&parent!==addMenu;parent=parent.parentElement)if(parent.tagName==='DETAILS')groups.push(parent.querySelector(':scope > summary')?.textContent||'');return{button,text:[button.textContent,button.title,button.dataset.search,...groups].join(' ').normalize('NFKC').toLowerCase()}});
    search.addEventListener('input',()=>{const terms=search.value.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);for(const entry of entries)entry.button.hidden=!terms.every(term=>entry.text.includes(term));for(const detail of [...root.querySelectorAll('details')].reverse()){detail.hidden=![...detail.querySelectorAll('button')].some(button=>!button.hidden)&&terms.length>0;detail.open=terms.length>0&&!detail.hidden}root.open=terms.length>0;empty.hidden=!terms.length||entries.some(entry=>!entry.button.hidden)});
    search.addEventListener('keydown',key=>{if(!['Enter','ArrowDown'].includes(key.key))return;key.preventDefault();const first=entries.find(entry=>!entry.button.hidden);if(first){if(key.key==='Enter')first.button.click();else{for(let parent=first.button.parentElement;parent&&parent!==addMenu;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;first.button.focus()}}});
    const rect=addMenu.getBoundingClientRect(),anchor=$('cadSteps').getBoundingClientRect(),x=Number.isFinite(event.clientX)&&event.clientX>0?event.clientX:anchor.left+12,y=Number.isFinite(event.clientY)&&event.clientY>0?event.clientY:anchor.top+12;addMenu.style.left=Math.max(8,Math.min(x,innerWidth-rect.width-8))+'px';addMenu.style.top=Math.max(8,Math.min(y,innerHeight-Math.min(420,innerHeight-16)-8))+'px';search.focus();
  }
  document.querySelector('.node-viewport').addEventListener('dblclick',showAddMenu);
  document.addEventListener('pointerdown',event=>{if(!addMenu.contains(event.target))closeAddMenu()});document.addEventListener('keydown',event=>{if(event.key==='Escape')closeAddMenu()});
  const writeDownload=({filename,content})=>{download(filename,content);return{destination:null}};
  const exportDefinition=config=>{const source=api.sources().find(s=>s.id===config.sourceId);if(config.sourceId&&!source?.generator)return null;return config.generatorKey===generatorKey?definition:source?.generator};
  repeatExport.register('generator-json',{
    valid:config=>!!exportDefinition(config),
    prepare(config){const value=exportDefinition(config);if(!value)throw new Error('Generator no longer exists');return{filename:config.filename,content:JSON.stringify(validateDefinition(value),null,2)}},
    write:writeDownload
  });
  repeatExport.register('library-json',{
    valid:config=>library.some(entry=>entry.id===config.entryId),
    prepare(config){const entry=library.find(item=>item.id===config.entryId);if(!entry)throw new Error('Select a saved library item');return{filename:config.filename,content:JSON.stringify({format:'pathloom-library-item',version:1,entry},null,2)}},
    write:writeDownload
  });
  repeatExport.register('toolpath',{
    valid:config=>!!api.sources().find(s=>s.id===config.sourceId),
    prepare(config){const source=api.sources().find(s=>s.id===config.sourceId);if(!source||source.generationError)throw new Error('Generate a valid object first');return{filename:config.filename,content:JSON.stringify({paths:source.paths},null,2)}},
    write:writeDownload
  });
  $('cadExportDefinition').addEventListener('click',async()=>{try{await repeatExport.export('generator-json',{sourceId,generatorKey,filename:'generator.json'})}catch(error){status(error.message)}});
  $('cadExportLibraryItem').addEventListener('click',async()=>{try{const entry=library.find(item=>item.id===$('cadLibrary').value);if(!entry)throw new Error('Select a saved library item');await repeatExport.export('library-json',{entryId:entry.id,filename:'library-item.json'})}catch(error){status(error.message)}});
  $('cadImportDefinition').addEventListener('change',async event=>{const file=event.target.files[0];if(!file)return;try{
    const raw=JSON.parse(await file.text());
    if(raw.format==='pathloom-library-item'){
      if(raw.version!==1)throw new Error('Unsupported library item version');const[entry]=normalizeLibrary([raw.entry]);
      if(library.some(item=>item.id===entry.id))throw new Error('This library version is already imported');
      const next=normalizeLibrary([...library,entry]);await invoke('cad_library',{content:JSON.stringify(writeLibraryContainer(next,'component'))});library=next;renderLibrary();status(`Imported ${entry.name}`);
    }else{chat?.cancel();cancelJob();definition=migrateDefinition(validateDefinition(raw));sourceId=null;generatorKey=`cad:${crypto.randomUUID()}`;history=[];historyIndex=-1;render();generate()}
    }catch(error){status(error.message)}event.target.value=''});

  function download(name,text){const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  $('cadExportPaths').addEventListener('click',async()=>{try{const source=api.sources().find(s=>s.id===sourceId);if(!source||source.generationError)throw new Error('Generate a valid object first');await repeatExport.export('toolpath',{sourceId,filename:`${source.label}.toolpath`})}catch(error){status(error.message)}});
  let readOnlyProject=null,readOnlyFromRecovery=false,projectRecoveryReadable=false,projectRecoveryPending=false,legacyCadRecoveryPending=false,projectRecoveryStamp=null,projectRecoveryBusy=false;
  const readOnlyDialog=document.createElement('dialog');readOnlyDialog.className='model-switch-dialog';readOnlyDialog.innerHTML='<h2>読取専用で回復</h2><p data-read-only-reason></p><dl data-read-only-summary></dl><p>未知の版を含む原文は変更していません。編集・自動保存は無効です。</p><button data-read-only="copy">原文を別名保存</button><button data-read-only="close">閉じる</button>';document.body.append(readOnlyDialog);
  function enterReadOnly(candidate,name='Recovery candidate',fromRecovery=false){
    readOnlyProject=clone(candidate.raw);readOnlyFromRecovery=fromRecovery;projectRecoveryPending=true;
    readOnlyDialog.querySelector('[data-read-only-reason]').textContent=`未対応: ${candidate.compatibility}`;
    const labels={version:'Project version',sourceCount:'Objects',importedShapeCount:'Imported shapes',cadFeatureCount:'CAD features'},summary=readOnlyDialog.querySelector('[data-read-only-summary]');summary.replaceChildren();
    for(const[key,value]of Object.entries(candidate.summary)){if(value==null)continue;const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=labels[key]||key;dd.textContent=String(value);summary.append(dt,dd)}
    $('projectName').textContent=`${name} · 読取専用`;$('projectName').title='未知の版を原文保持して読取専用で開いています';document.querySelector('.app-shell').inert=true;readOnlyDialog.showModal();
  }
  readOnlyDialog.addEventListener('click',async event=>{const choice=event.target.dataset.readOnly;if(!choice)return;try{if(choice==='copy'&&readOnlyProject){const path=await invoke('save_pathloom_project',{content:JSON.stringify(readOnlyProject),currentPath:null});if(path)api.toast('読取専用の原文を変更せず別名保存しました')}if(choice==='close'){readOnlyProject=null;document.querySelector('.app-shell').inert=false;readOnlyDialog.close();$('projectName').textContent='Untitled';$('projectName').title='';if(readOnlyFromRecovery)projectRecoveryDialog.showModal();else{projectRecoveryPending=false;queueProjectRecovery()}readOnlyFromRecovery=false}}catch(error){api.toast(error.message,'error')}});
  async function buildRecoveryProject(){const base=api.captureProject({allowCadDraft:true}),cadDocument=await window.PathloomModel.snapshot();return validateProject({...base,version:2,cadDocument})}
  async function queueProjectRecovery(){
    if(!projectRecoveryReadable||projectRecoveryPending||legacyCadRecoveryPending||readOnlyProject||projectRecoveryBusy)return;
    projectRecoveryBusy=true;
    try{const project=compactProjectGenerators(await buildRecoveryProject()),stamp=JSON.stringify(project);if(stamp===projectRecoveryStamp)return;const envelope=createProjectRecovery(project);await invoke('project_recovery',{content:JSON.stringify(envelope)});projectRecoveryStamp=stamp}catch{}finally{projectRecoveryBusy=false}
  }
  const projectRecoveryDialog=document.createElement('dialog');projectRecoveryDialog.className='model-switch-dialog';projectRecoveryDialog.innerHTML='<p>前回のプロジェクト全体（CAD以外を含む）の回復データがあります。</p><button data-project-recovery="restore">プロジェクトを回復</button><button data-project-recovery="discard">回復データを破棄</button><button data-project-recovery="later">今はしない</button>';document.body.append(projectRecoveryDialog);
  let projectRecoveryCandidate=null;
  async function checkProjectRecovery(){
    try{legacyCadRecoveryPending=!!(await invoke('cad_recovery'));const raw=await invoke('project_recovery');projectRecoveryReadable=true;if(raw){projectRecoveryCandidate=parseProjectRecovery(JSON.parse(raw));projectRecoveryPending=true;if(!legacyCadRecoveryPending)projectRecoveryDialog.showModal()}}catch{projectRecoveryReadable=false}
    if(projectRecoveryReadable&&!projectRecoveryPending&&!legacyCadRecoveryPending)queueProjectRecovery();
  }
  async function saveProject(as=false){
    try{
      if(pending)throw new Error('Wait for generation to finish');
      if(generationError&&!definition.inputs.some(i=>i.cadBinding))throw new Error('Fix the generation error before saving');
      const base=api.captureProject({allowCadDraft:true}),baseStamp=JSON.stringify(base);
      const documentIdentity=window.PathloomModel.store.document,cadDocument=await window.PathloomModel.snapshot();
      const project=validateProject({...base,version:2,cadDocument});
      const path=await invoke('save_pathloom_project',{content:JSON.stringify(compactProjectGenerators(project)),currentPath:as?null:projectPath});
      if(path){
        projectPath=path;
        const current=window.PathloomModel.store.document;
        let changed=current!==documentIdentity||current.documentRevision!==cadDocument.documentRevision||JSON.stringify(current.draftSessions)!==JSON.stringify(cadDocument.draftSessions);
        if(!changed){try{changed=JSON.stringify(api.captureProject({allowCadDraft:true}))!==baseStamp}catch{changed=true}}
        api.toast(changed?'Project saved; newer changes remain unsaved':'Project saved');
        $('projectName').textContent=path.split('/').pop()+(changed?' · 未保存の変更あり':'');$('projectName').title=path;
        await invoke('project_recovery',{discard:true});projectRecoveryPending=false;projectRecoveryStamp=JSON.stringify(compactProjectGenerators(project));queueProjectRecovery();
      }
    }catch(error){api.toast(error.message,'error')}
  }
  window.__TAURI__?.event?.listen('project-menu',event=>{const id={open:'projectOpen',save:'projectSave','save-as':'projectSaveAs',settings:'openSettings'}[event.payload];if(event.payload==='ai-settings')document.dispatchEvent(new Event('pathloom:ai-settings'));if(event.payload==='cad-help')document.dispatchEvent(new Event('pathloom:cad-help'));if(event.payload==='about')document.dispatchEvent(new Event('pathloom:about'));if(id)$(id).click()});
  $('projectSave').addEventListener('click',()=>saveProject());$('projectSaveAs').addEventListener('click',()=>saveProject(true));
  async function applyProject(project,path=null){const preparedCad=project.cadDocument?await window.PathloomModel.prepareRestore(project.cadDocument):null;liveEpoch++;idleWorker?.terminate();idleWorker=null;document.dispatchEvent(new Event('pathloom:ai-dismiss'));chat?.cancel();cancelJob();clearStage(true);setDrawing(false);setMode(project.cad?.mode||(project.sources.some(source=>source.generator)?'generate':'output'),true);api.restoreProject(project);window.PathloomModel.restorePrepared(preparedCad);projectPath=path;$('projectName').textContent=path?path.split('/').pop()+(project.version===1?' · 次回保存はv2':''):'Recovered project · 未保存';$('projectName').title=path||'Recovered project';const generated=api.sources().filter(s=>s.generator),selected=!project.cad?.groupedDraft&&(generated.find(s=>s.id===project.cad?.sourceId)||generated[0]);
      if(selected){sourceId=selected.id;generatorKey=selected.generatorGroup||selected.liveSource||`cad:${sourceId}`;definition=migrateDefinition(selected.generator)}else{sourceId=null;generatorKey=`cad:${crypto.randomUUID()}`;definition=project.cad?.groupedDraft?migrateDefinition(project.cad.groupedDraft):emptyGeometryDefinition()}
      generationError=null;chat?.restore(project.cad?.chat);$('cadShowInputs').checked=project.view.showInputs;history=[];historyIndex=-1;remember();inputUi.restoreSelection(project.cad?.selectedInputId||'section');render();drawInputs();status('Project restored.');if(selected){selectedStep=definition.steps.some(step=>step.id===project.cad?.previewStepId)?project.cad.previewStepId:null;$('cadPanel').hidden=false;setMode(project.cad?.mode||'generate',true);generate(false)}else{$('cadPanel').hidden=false;setMode(project.cad?.mode||'output',true)}document.dispatchEvent(new Event('pathloom:rhino-bindings-restored'))}
  $('projectOpen').addEventListener('click',async()=>{if(!window.confirm('Open a project and replace the current workspace? Save your work first.'))return;
    try{const file=await invoke('open_pathloom_project');if(!file)return;const opened=prepareProjectOpen(JSON.parse(file.content));if(opened.mode==='read-only'){enterReadOnly(opened,file.path.split('/').pop());return}await applyProject(opened.project,file.path)
    }catch(error){api.toast(error.message,'error')}
  });
  projectRecoveryDialog.addEventListener('click',async event=>{const choice=event.target.dataset.projectRecovery;if(!choice)return;try{if(choice==='restore'){if(projectRecoveryCandidate?.kind!=='project')throw new Error('Unsupported recovery candidate');projectRecoveryDialog.close();if(projectRecoveryCandidate.candidate.mode==='read-only')enterReadOnly(projectRecoveryCandidate.candidate,'Recovery candidate',true);else{await applyProject(projectRecoveryCandidate.candidate.project);await invoke('project_recovery',{discard:true});projectRecoveryCandidate=null;projectRecoveryPending=false}}if(choice==='discard'){await invoke('project_recovery',{discard:true});projectRecoveryCandidate=null;projectRecoveryPending=false;projectRecoveryDialog.close()}if(choice==='later')projectRecoveryDialog.close();if(choice!=='later')queueProjectRecovery()}catch(error){api.toast(error.message,'error')}});
  setTimeout(checkProjectRecovery,0);setInterval(queueProjectRecovery,10000);document.addEventListener('change',queueProjectRecovery);document.addEventListener('pathloom:rhino-bindings-restored',queueProjectRecovery);document.addEventListener('pathloom:cad-recovery-state',event=>{legacyCadRecoveryPending=event.detail.pending;if(!legacyCadRecoveryPending)queueProjectRecovery()});
  document.addEventListener('pathloom:source-removed',event=>{
    const removed=event.detail;
    if((removed?.generatorGroup||removed?.liveSource)!==generatorKey)return;
    const sibling=api.sources().find(s=>s.id!==removed.sourceId&&(s.generatorGroup||s.liveSource)===generatorKey);
    if(sibling&&removed.generatorOutputId){
      const output=printOutputNodes(definition).find(o=>o.id===removed.generatorOutputId);
      sourceId=sibling.id;
      if(output){
        try{replace(removePrintOutput(definition,output.nodeId))}
        catch(error){api.toast(error.message,'error')}
      }
    }else{chat?.cancel();cancelJob();sourceId=null;disposeInputs();status('Generated object deleted')}
  });
  async function saveAiRecipes(snapshot,before){
    let next=[...library];const updates=[];
    for(const step of snapshot.steps){
      const previous=next.find(entry=>entry.id===step.origin?.libraryId),old=before.steps.find(value=>value.id===step.id);
      if(!previous||!old)continue;
      const signature=(d,item)=>recipeFingerprint({operation:item.operation,version:item.version,params:Object.fromEntries(Object.entries(item.params).map(([key,value])=>[key,resolveValue(d,value)])),recipe:operationSpec(d,item)?.recipe?d.recipes.find(r=>`recipe:${r.id}`===item.operation&&r.version===item.version):null});
      if(signature(before,old)===signature(snapshot,step))continue;
      const entry=saveLibraryEntry(next,{kind:'operation',definition:snapshot,stepId:step.id,name:previous.name,description:previous.description,tags:previous.tags,group:previous.group||componentGroup(snapshot,step),previousId:previous.id},crypto.randomUUID(),new Date().toISOString());next.push(entry);updates.push({id:step.id,group:entry.group,label:entry.name,origin:{libraryId:entry.id,revision:entry.revision}});
    }
    if(updates.length){next=normalizeLibrary(next);await invoke('cad_library',{content:JSON.stringify(writeLibraryContainer(next,'component'))});library=next;for(const update of updates){const {id,...metadata}=update,current=definition.steps.find(s=>s.id===id);if(current){Object.assign(current,metadata);api.setComponentMetadata(sourceId,id,metadata)}}renderLibrary();inputUi.refresh()}
  }
  chat=initCadChat({definition:()=>clone(definition),library:()=>library,stamp:()=>`${generatorKey}:${liveEpoch}:${sourceId}:${definitionVersion}`,async apply(proposed,{position,addedIds=[]}={}){
    const before=clone(definition),next=migrateDefinition(proposed);
    for(const step of next.steps){const old=definition.steps.find(s=>s.id===step.id);for(const key of ['group','label','origin'])if(old?.[key]!==undefined)step[key]=clone(old[key])}
    if(definition.editor)next.editor=clone(definition.editor);
    if(position&&Number.isFinite(position.x)&&Number.isFinite(position.y)){next.editor??={};next.editor.nodes??={};for(const[id,index]of addedIds.map((id,index)=>[id,index]))next.editor.nodes[id]={x:position.x,y:position.y+index*120}}
    for(const input of next.inputs){const old=definition.inputs.find(i=>i.id===input.id);input.exposed=old?.exposed===true;if(old?.printSetting&&input.type==='number')input.printSetting=old.printSetting}
    definition=next;render();const outcome=await generate();
    if(!outcome.ok){if(!outcome.cancelled){definition=before;render();await generate(false)}throw new Error(outcome.error)}
    try{await saveAiRecipes(clone(next),before)}catch(error){return {warning:`Library: ${error.message}`}}
  }});

  window.PathloomCad={
    upsertCadBinding({bindingId,status,input,connect=true}){
      api.syncCadBinding({bindingId,status,input});
      const next=clone(definition),i=next.inputs.findIndex(i=>i.cadBinding?.id===bindingId);
      if(i<0){if(input&&connect){next.inputs.push(input);replace(next)}return}
      const old=next.inputs[i],used=cadInputUsed(next,old.id);
      if(input){
        const changed=old.cadBinding.status!==status||old.cadBinding.resultHash!==input.cadBinding.resultHash;
        next.inputs[i]={...old,...input,name:old.name,visible:old.visible,exposed:old.exposed};
        if(used&&changed){replace(next);return}
      }else next.inputs[i].cadBinding.status=status;
      definition=next;api.syncCadInput(sourceId,next.inputs[i]);
      if(!input&&used){definitionVersion++;chat?.discard();cancelJob();markPending(`CAD input ${old.name}: ${status}`)}
      inputUi.refresh();if(input)drawInputs();
    },
    liveContext:()=>`${generatorKey}:${liveEpoch}`,upsertRhinoBrep(payload,shape){const next=updateRhinoInput(definition,payload,shape);inputUi.clearSurfaceSelection();replace(next)},snapshot:()=>({sourceId,...(!sourceId&&(definition.editor?.componentGroups||definition.editor?.parameterModes)?{groupedDraft:clone(definition)}:{}),selectedInputId:inputUi.selectedId(),previewStepId:selectedStep,mode:workspaceMode,chat:chat.snapshot()}),isProcessing:()=>workspaceMode!=='output'&&!$('cadPanel').hidden,refreshInputs:drawInputs,
  };
  render();updateUndo();api.lockPreview(true);loadLibrary();generate();
}
