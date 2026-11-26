import {isGeometryParameter,parameterMode,withParameterMode} from './cad/parameter-modes.js';
import {printIntroSettings} from './print-intro.js';
import {validateCodeDefinition} from './cad-worker-client.js';
import {chooseStepShape,moveStepFaces,restoreStepShape} from './step-import.js';
import {initNodeEditor} from './cad-node-editor.js';
import {printOutputNodes,isPrintOutputNode,updatePrintOutput,addPrintOutput,removePrintOutput,reviseComponentCode,newInput,OPERATIONS,appendOperation,removeOperation,componentGroup,operationSpec,resolveValue,linkParameter,unlinkParameter,PRINT_PARAMETERS} from './cad-pipeline.js';
import {DEFAULT_SKETCH_PLANES,constrainFacePoint,isFaceSketchOperation,matchFaceIndex,remapFaceSketches} from './face-sketch.js';
import {renderFaceSketchSettings} from './face-sketch-ui.js';
const $=id=>document.getElementById(id);

function unboundSketchPoints(step){
  return step.sketch && !step.sketch.plane && !step.sketch.inputId ? step.sketch.points : [];
}
export function parseNumbers(text){const values=text.replace(/[\[\]]/g,'').split(/[\s,;]+/).filter(Boolean).map(Number);if(!values.length||values.length>256||values.some(v=>!Number.isFinite(v)))throw new Error('Enter a finite number list, separated by commas');return values}
function option(value,text){const node=document.createElement('option');node.value=value;node.textContent=text;return node}
export function initInputUi(api){
  const nodeEditor=initNodeEditor($('cadSteps'),{pointModeSwitch:input=>modeSwitch('input:'+input.id,'value',input.name),definition:api.definition,replace:api.replace,error:api.error,layoutChanged:api.layoutChanged,navigateBindings:api.navigateBindings,inspectInput:(event,id)=>context(event,id),inspectOutput,undo:direction=>$(direction<0?'cadUndo':'cadRedo').click()});
  const faceSelection=new Map();let surfaceId=null;
  let selectedId='section';const parameterCards=new Map();const groupOpen=new Map(),stepOpen=new Map();
  const componentDetails=document.createElement('aside');componentDetails.className='cad-panel component-details-panel';componentDetails.hidden=true;let outputOpen=false;componentDetails.setAttribute('aria-label','Component parameters');document.body.append(componentDetails);
  function closeComponentDetails(){outputOpen=false;componentDetails.hidden=true;for(const key of stepOpen.keys())stepOpen.set(key,false);document.querySelectorAll('.operation-heading summary[aria-expanded=true]').forEach(summary=>summary.setAttribute('aria-expanded','false'))}
  new MutationObserver(closeComponentDetails).observe(document.body,{attributes:true,attributeFilter:['data-workspace-mode']});
  function showComponentDetails(step,title,details){outputOpen=false;componentDetails.replaceChildren();const header=document.createElement('div');header.className='component-details-heading';const name=document.createElement('strong');name.textContent=title;const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Close component parameters');close.addEventListener('click',closeComponentDetails);header.append(name,close);componentDetails.append(header,details);componentDetails.dataset.stepId=step.id;componentDetails.hidden=false;details.hidden=false;details.open=true;details.setAttribute('open','');requestAnimationFrame(()=>{const card=isPrintOutputNode(step.id)?[...document.querySelectorAll('.final-node')].find(n=>n.dataset.outputId===step.id):document.querySelector(`.operation-shell[data-step-id="${step.id}"]`),rect=card?.getBoundingClientRect();if(!rect)return;const width=componentDetails.offsetWidth,left=rect.right+12+width<innerWidth?rect.right+12:Math.max(8,rect.left-width-12);componentDetails.style.left=left+'px';componentDetails.style.top=Math.max(8,Math.min(rect.top,innerHeight-componentDetails.offsetHeight-12))+'px'})}
  document.addEventListener('pointerdown',event=>{if(!componentDetails.hidden&&!componentDetails.contains(event.target)&&!event.target.closest('.operation-heading summary,.operation-context,#cadInputInspector'))closeComponentDetails()});document.addEventListener('keydown',event=>{if(event.key==='Escape')closeComponentDetails()});

  function showOutputDetails(nodeId=outputOpen||'$output'){
    const descriptor=printOutputNodes(api.definition()).find(o=>o.nodeId===nodeId);if(!descriptor){closeComponentDetails();return}
    const current=printIntroSettings(descriptor),details=document.createElement('div');details.className='operation-card';
    const objectLabel=document.createElement('label');objectLabel.textContent='Object name';const objectName=document.createElement('input');objectName.type='text';objectName.maxLength=120;objectName.value=descriptor.name;objectName.setAttribute('aria-label','Object name');objectName.addEventListener('change',()=>{try{api.replace(updatePrintOutput(api.definition(),nodeId,{name:objectName.value.trim()}))}catch(error){api.error(error.message)}});objectLabel.append(objectName);details.append(objectLabel);
    const heading=document.createElement('label');heading.className='cad-checkbox';const enabled=document.createElement('input');enabled.type='checkbox';enabled.checked=current.enabled;enabled.setAttribute('aria-label','Enable intro line');heading.append(enabled,document.createTextNode('Intro line'));details.append(heading);
    const fields=[];
    function update(key,value){const d=api.definition(),target=nodeId==='$output'?(d.printOutput??={}):d.printOutputs.find(o=>`$output:${o.id}`===nodeId);target.intro={...printIntroSettings(target),[key]:value};api.changed()}
    enabled.addEventListener('change',()=>{for(const field of fields)field.disabled=!enabled.checked;update('enabled',enabled.checked)});
    for(const[key,label,min,max,step,unit]of [['gap','Gap',.1,200,.1,'mm'],['length','Length',.1,200,.1,'mm'],['angle','Direction',-360,360,1,'°']]){
      const row=document.createElement('label');row.className='step-parameter';const title=document.createElement('span');title.textContent=label;const number=document.createElement('input'),slider=document.createElement('input'),suffix=document.createElement('small');number.type='number';slider.type='range';suffix.textContent=unit;
      for(const field of [number,slider]){field.min=min;field.max=max;field.step=step;field.value=current[key];field.disabled=!current.enabled;field.setAttribute('aria-label',`Intro ${key} ${field===number?'value':'slider'}`);fields.push(field)}
      if(key==='angle')row.title='Direction from the start toward the intro: 0° = +X, 90° = +Y. Prints toward the start.';
      function edit(field,other){const value=Number(field.value);if(field.value===''||!Number.isFinite(value)||value<min||value>max)return;other.value=value;update(key,value)}
      number.addEventListener('input',()=>edit(number,slider));slider.addEventListener('input',()=>edit(slider,number));row.append(title,slider,number,suffix);details.append(row);
    }
    showComponentDetails({id:nodeId},'Print output',details);outputOpen=nodeId;
  }
  const outputMenu=document.createElement('div');outputMenu.className='operation-context';outputMenu.hidden=true;document.body.append(outputMenu);
  document.addEventListener('pointerdown',event=>{if(!outputMenu.contains(event.target))outputMenu.hidden=true});document.addEventListener('keydown',event=>{if(event.key==='Escape')outputMenu.hidden=true});
  function inspectOutput(event,nodeId='$output'){
    event.preventDefault();event.stopPropagation();
    if(event.type==='contextmenu'){
      closeComponentDetails();outputMenu.replaceChildren();
      for(const[label,action]of [['Settings',()=>showOutputDetails(nodeId)],['Duplicate Print output',()=>api.replace(addPrintOutput(api.definition(),nodeId))],['Remove Print output',()=>api.replace(removePrintOutput(api.definition(),nodeId),{recordImmediately:true})]]){const button=document.createElement('button');button.textContent=label;button.type='button';button.addEventListener('click',()=>{outputMenu.hidden=true;try{action()}catch(error){api.error(error.message)}});outputMenu.append(button)}
      outputMenu.hidden=false;outputMenu.style.left=Math.max(8,Math.min(event.clientX,innerWidth-outputMenu.offsetWidth-8))+'px';outputMenu.style.top=Math.max(8,Math.min(event.clientY,innerHeight-outputMenu.offsetHeight-8))+'px';return;
    }
    if(outputOpen===nodeId&&!componentDetails.hidden){closeComponentDetails();return}closeComponentDetails();showOutputDetails(nodeId)
  }

  const selected=()=>api.definition().inputs.find(input=>input.id===selectedId)||null;
  function choose(id){selectedId=id;renderInspector();renderList();api.redraw()}
  const inspector=$('cadInputInspector');document.body.append(inspector);const links=document.createElement('div');links.className='parameter-links';inspector.prepend(links);
  const inspectorClose=document.createElement('button');inspectorClose.type='button';inspectorClose.className='input-inspector-close';inspectorClose.textContent='×';inspectorClose.setAttribute('aria-label','Close input settings');inspector.prepend(inspectorClose);
  function closeMenu(){inspector.hidden=true;inspector.classList.remove('step-editor')}
  inspectorClose.addEventListener('click',closeMenu);
  document.addEventListener('pointerdown',event=>{if(!inspector.contains(event.target)&&!inspector.classList.contains('step-editor'))closeMenu()});document.addEventListener('keydown',event=>{if(event.key==='Escape')closeMenu()});
  function openSurfaceEditor(id){links.replaceChildren();choose(id);inspector.hidden=false;inspector.classList.add('step-editor');inspector.style.left='';inspector.style.top='';inspector.style.maxHeight='';for(const detail of inspector.querySelectorAll('details'))detail.open=true}
  function context(event,id){links.replaceChildren();event.preventDefault();choose(id);if(selected()?.type==='surface'){openSurfaceEditor(id);return}inspector.classList.remove('step-editor');inspector.hidden=false;inspector.style.left=Math.max(8,Math.min(event.clientX,innerWidth-300))+'px';inspector.style.top=Math.max(8,Math.min(event.clientY,innerHeight-400))+'px';inspector.style.maxHeight=(innerHeight-parseFloat(inspector.style.top)-12)+'px';for(const detail of inspector.querySelectorAll('details'))detail.open=true}
  function modeSwitch(node,key,label,onManual){
    const group=document.createElement('div'),d=api.definition();
    group.className='geometry-mode';
    group.setAttribute('role','group');
    group.setAttribute('aria-label',label+' 入力モード');
    for(const [mode,text] of [['manual','手操作'],['numeric','数値']]){
      const button=document.createElement('button');
      button.type='button';
      button.textContent=text;
      button.setAttribute('aria-pressed',String(parameterMode(d,node,key)===mode));
      button.onclick=()=>{
        api.layoutChanged(withParameterMode(d,node,key,mode),true);
        api.cancelPick();
        refresh();
        api.redraw();
        if(mode==='manual')onManual?.();
      };
      group.append(button);
    }
    return group;
  }
  function renderList(){
    const host=$('cadInputList'),d=api.definition();host.replaceChildren();
    const shown=d.inputs.filter(input=>['number','list'].includes(input.type)&&input.exposed===true);const groups=[...new Set(shown.map(input=>input.group||'Inputs'))];
    for(const group of groups){const details=document.createElement('details');details.open=groupOpen.get(group)!==false;details.addEventListener('toggle',()=>groupOpen.set(group,details.open));details.className='input-group';const summary=document.createElement('summary');summary.textContent=group;details.append(summary);
      for(const input of shown.filter(input=>(input.group||'Inputs')===group)){
        const row=document.createElement('div');row.className='input-row';row.classList.toggle('selected',input.id===selectedId);row.dataset.inputId=input.id;row.addEventListener('contextmenu',event=>context(event,input.id));
        const button=document.createElement('button');button.type='button';button.className='input-select';button.textContent=input.name;button.title=`${input.type} · ${input.id}`;button.addEventListener('click',()=>choose(input.id));
        const value=document.createElement('span');value.className='input-value';value.textContent=input.type==='number'?`${input.value}${input.unit?' '+input.unit:''}`:input.type==='list'?`[${input.value.slice(0,4).join(', ')}${input.value.length>4?'…':''}]`:input.type;
        const visible=document.createElement('input');visible.type='checkbox';visible.checked=input.visible;visible.setAttribute('aria-label',`Show ${input.name}`);visible.title='Show input';visible.addEventListener('change',()=>{input.visible=visible.checked;api.visibilityChanged(input);api.redraw()});row.append(button);if(input.type==='number'){const controls=document.createElement('div');controls.className='inline-parameter';for(const type of ['range','number']){const node=document.createElement('input');node.type=type;node.disabled=!!input.printSetting;node.min=input.min;node.max=input.max;node.step=input.step;node.value=input.value;node.setAttribute('aria-label',input.name+(type==='range'?' slider':' value'));node.addEventListener('input',()=>{input.value=Number(node.value);for(const sibling of controls.querySelectorAll('input'))sibling.value=input.value;syncValues(false);api.changed()});controls.append(node)}row.append(controls)}else if(input.type==='list'){const node=document.createElement('input');node.value=input.value.join(', ');node.setAttribute('aria-label',input.name);node.addEventListener('change',()=>{try{input.value=parseNumbers(node.value);api.changed()}catch(error){api.error(error.message)}});node.disabled=!!input.cadBinding;row.append(node)}else row.append(value);if(input.type==='point'||input.type==='curve'&&!!input.cadBinding)row.append(visible);details.append(row);
      }
      host.append(details);
    }
  }
  const stepSettings=document.createElement('div');stepSettings.hidden=true;const stepFilename=document.createElement('p'),chooseStep=document.createElement('button');chooseStep.type='button';chooseStep.textContent='Choose STEP…';stepSettings.append(stepFilename,chooseStep);inspector.append(stepSettings);chooseStep.addEventListener('click',async()=>{const id=selected()?.id;chooseStep.disabled=true;try{const shape=await chooseStepShape();if(!shape)return;const next=structuredClone(api.definition()),input=next.inputs.find(i=>i.id===id);if(input?.type!=='surface')return;input.filename=shape.name;input.meshes=shape.meshes;if(shape.brep){input.brep=shape.brep;input.faces=shape.faces;input.kernel=shape.kernel}else{delete input.brep;delete input.faces;delete input.kernel}faceSelection.delete(id);api.replace(next)}catch(error){api.error(error.message)}finally{chooseStep.disabled=false}});
  const liveField=document.createElement('label');liveField.className='field-row';liveField.textContent='Grasshopper source';const liveSource=document.createElement('input');liveSource.maxLength=120;liveSource.setAttribute('aria-label','Grasshopper B-rep source');liveField.append(liveSource);stepSettings.append(liveField);liveSource.addEventListener('change',()=>{const input=selected(),value=liveSource.value.trim();if(!input?.liveSource||!value)return;try{const next=structuredClone(api.definition());if(next.inputs.some(other=>other.id!==input.id&&other.liveSource===value))throw new Error('This source is already connected');const current=next.inputs.find(other=>other.id===input.id);current.liveSource=value;current.meshes=[];delete current.brep;delete current.faces;delete current.kernel;api.replace(next)}catch(error){api.error(error.message)}});
  const faceEditor=document.createElement('div');faceEditor.className='cad-face-editor';stepSettings.append(faceEditor);
  function renderFaceEditor(input){
    faceEditor.replaceChildren();if(input.type!=='surface')return;
    const mode=parameterMode(api.definition(),'input:'+input.id,'value');
    const title=document.createElement('strong');title.textContent='STEP編集';faceEditor.append(title);
    const selectedFaces=faceSelection.get(input.id)||new Set(),info=document.createElement('p');info.className='step-edit-target';info.textContent=selectedFaces.size?`${selectedFaces.size}面を編集`:'形状全体を編集';faceEditor.append(info);
    const summary=document.createElement('p');summary.className='hint';summary.textContent=input.brep?`${input.faces.length}面 · 編集 ${input.brep.history.length}件 · 元のSTEPを保持`:'表示用メッシュのみ · 編集可能なSTEPを再読込してください';faceEditor.append(summary);
    const hint=document.createElement('p');hint.className='hint';hint.textContent=(input.liveSource?'Rhino更新時はローカル編集が置き換わります。 ':'')+'形状をクリックすると全体、⌘⇧クリックで面を選択。'+(mode==='manual'?'XYZ矢印をドラッグして移動。':mode==='numeric'?'XYZの移動量を入力。':'XYZ矢印のドラッグ、または数値で移動できます。');faceEditor.append(hint);
    const fields=document.createElement('div');fields.className='step-offset-fields';const offsets=[];
    for(const axis of ['X','Y','Z']){const label=document.createElement('label'),name=document.createElement('span'),field=document.createElement('input');name.textContent=axis;field.type='number';field.step='.1';field.value='0';field.setAttribute('aria-label',`${axis} 移動量 mm`);label.append(name,field);fields.append(label);offsets.push(field)}if(mode!=='manual')faceEditor.append(fields);
    const status=document.createElement('p');status.className='hint';status.setAttribute('role','status');faceEditor.append(status);
    const actions=document.createElement('div');actions.className='step-edit-actions';
    const apply=document.createElement('button');apply.type='button';apply.className='primary';apply.textContent='移動を適用';
    const clear=document.createElement('button');clear.type='button';clear.textContent='面選択を解除';clear.disabled=!selectedFaces.size;
    const undo=document.createElement('button');undo.type='button';undo.textContent='最後の編集を取り消す';undo.disabled=!input.brep?.history?.length;
    const reset=document.createElement('button');reset.type='button';reset.textContent='元のSTEPに戻す';reset.disabled=!input.brep?.history?.length;
    const editable=!!input.brep&&!input.liveSource&&!input.cadBinding;for(const node of [apply,clear,undo,reset])node.disabled=node.disabled||!editable;
    apply.addEventListener('click',async()=>{const offset=offsets.map(field=>Number(field.value));if(offset.some(value=>!Number.isFinite(value))||Math.hypot(...offset)<.001){status.textContent='X・Y・Zの移動量を入力してください。';return}apply.disabled=true;status.textContent='STEPを更新しています…';try{await transformSurface({id:input.id,data:input.brep.data,faces:new Set(selectedFaces)},offset);status.textContent='移動を適用しました。'}catch(error){status.textContent=error.message;api.error(error.message)}finally{apply.disabled=false}});
    clear.addEventListener('click',()=>{faceSelection.delete(input.id);surfaceId=input.id;renderInspector();api.redraw()});
    async function restore(count,message){for(const node of [apply,clear,undo,reset])node.disabled=true;status.textContent='元のSTEPから再構築しています…';try{const result=await restoreStepShape(input,count),next=structuredClone(api.definition()),current=next.inputs.find(item=>item.id===input.id);remapFaceSketches(next,input,result);Object.assign(current,{brep:result.brep,faces:result.faces,meshes:result.meshes,kernel:result.kernel});faceSelection.delete(input.id);surfaceId=input.id;api.replace(next);status.textContent=message}catch(error){status.textContent=error.message;api.error(error.message)}}
    undo.addEventListener('click',()=>restore(input.brep.history.length-1,'最後の編集を取り消しました。'));
    reset.addEventListener('click',()=>restore(0,'元のSTEPに戻しました。'));
    if(mode!=='manual')actions.append(apply);
    actions.append(clear,undo,reset);faceEditor.append(actions);
  }
  async function transformSurface(target,offset){
    const items=target.items||[target],results=await Promise.all(items.map(async item=>{const input=api.definition().inputs.find(i=>i.id===item.id);if(input?.cadBinding)throw new Error('CADに接続した形状はCAD工程で編集してください');if(!input?.brep||input.brep.data!==item.data)throw new Error('CAD input changed; select it again');return{item,input,result:await moveStepFaces(input,[...item.faces],offset,!item.faces.size||item.faces.size===input.faces.length)}}));
    const next=structuredClone(api.definition()),selection=new Map();
    for(const {item,input,result} of results){
      const current=next.inputs.find(i=>i.id===item.id);
      if(current?.brep?.data!==item.data)throw new Error('CAD input changed during the edit; result was not applied');
      const remapped=new Set([...item.faces].map(index=>matchFaceIndex(input.faces[index],result.faces,{offset})).filter(index=>index!==null));
      remapFaceSketches(next,input,result,{offset,movedFaces:item.faces});
      Object.assign(current,{brep:result.brep,faces:result.faces,meshes:result.meshes,kernel:result.kernel});
      if(remapped.size)selection.set(item.id,remapped);
    }
    faceSelection.clear();for(const [id,faces]of selection)faceSelection.set(id,faces);surfaceId=items[0].id;api.replace(next);
  }
  function renderInspector(){
    const input=selected();if(!input){inspector.hidden=true;return;}
    $('cadExposeInput').checked=input.exposed===true;$('cadExposeInput').closest('label').hidden=false;const exposeLabel=$('cadExposeInput').closest('label');for(const node of [...exposeLabel.childNodes])if(node.nodeType===3)node.remove();exposeLabel.append(document.createTextNode(['number','list'].includes(input.type)?'Show in Parameters':'Show in 3D')); $('cadInputName').value=input.name;
    $('cadPointSettings').hidden=input.type!=='point';$('cadListSettings').hidden=input.type!=='list';$('cadNumberRange').hidden=input.type!=='number';
    liveField.hidden=!input.liveSource;liveSource.value=input.liveSource||'';chooseStep.hidden=!!input.liveSource;stepSettings.hidden=input.type!=='surface';stepFilename.textContent=input.type==='surface'?input.filename:'';renderFaceEditor(input);
    $('cadParameters').replaceChildren();
    const editablePoint=input.type==='point'&&!input.cadBinding;
    const editableSurface=input.type==='surface'&&input.brep&&!input.liveSource&&!input.cadBinding;
    if(editablePoint||editableSurface){
      const node='input:'+input.id;
      $('cadParameters').append(modeSwitch(node,'value',input.name,()=>{
        if(editableSurface){if(surfaceId!==input.id)faceSelection.clear();surfaceId=input.id;api.redraw()}
      }));
      if(editablePoint&&parameterMode(api.definition(),node,'value')==='manual'){
        $('cadPointSettings').hidden=true;
        const hint=document.createElement('small');
        hint.textContent='3D表示をオンにして、生成プレビューの点をドラッグ';
        $('cadParameters').append(hint);
      }
    }
    if(input.type==='number'){
      for(const key of ['min','max','step','unit'])$('cadNumber'+key).value=input[key]||'';
    }

    if(input.type==='point')for(let axis=0;axis<3;axis++)$('cadPoint'+axis).value=input.value[axis];
    if(input.type==='list')$('cadListValues').value=input.value.join(', ');
    chooseStep.disabled=!!input.cadBinding;syncLinks();for(const detail of inspector.querySelectorAll('details'))detail.open=true;
  }
  inspector.addEventListener('click',event=>{if(event.target.closest('summary')&&!event.target.closest('.parameter-links'))event.preventDefault()});
  $('cadExposeInput').addEventListener('change',()=>{const input=selected();if(input){input.exposed=$('cadExposeInput').checked;if(['point','surface'].includes(input.type)||input.cadBinding)input.visible=input.exposed;renderList();api.changed()}});
  function syncLinks(){const bindings=api.printLinks();for(const node of $('cadParameters').querySelectorAll('[data-link-target]')){const binding=bindings[node.dataset.linkTarget];node.checked=binding?.sourceId===api.sourceId()&&binding?.key===node.dataset.parameter;node.disabled=!api.sourceId()||!!selected()?.printSetting}for(const menu of $('cadParameters').querySelectorAll('.parameter-link-menu'))menu.classList.toggle('has-link',!!menu.querySelector('input:checked'))}
  function refresh(){const d=api.definition();if(!d.inputs.some(input=>input.id===selectedId))selectedId=d.inputs[0]?.id;renderList();renderInspector();renderSteps()}
  $('cadAddInput').addEventListener('click',()=>{const d=api.definition(),input=newInput($('cadAddInputType').value,d.inputs);d.inputs.push(input);selectedId=input.id;refresh();api.changed()});
  $('cadInputName').addEventListener('change',()=>{const input=selected();if(!input)return;input.name=$('cadInputName').value.trim()||input.name;refresh();api.changed()});
  for(const key of ['min','max','step','unit'])$('cadNumber'+key).addEventListener('change',()=>{const input=selected();if(input?.type!=='number')return;input[key]=key==='unit'?$('cadNumber'+key).value:Number($('cadNumber'+key).value);refresh();api.changed()});
  for(let axis=0;axis<3;axis++)$('cadPoint'+axis).addEventListener('input',()=>{const input=selected();if(input?.type==='point'){input.value[axis]=Number($('cadPoint'+axis).value);renderList();api.changed()}});
  $('cadListValues').addEventListener('change',()=>{try{const input=selected();if(input?.type==='list'){input.value=parseNumbers($('cadListValues').value);renderList();api.changed()}}catch(error){api.error(error.message)}});
  document.addEventListener('pathloom:print-links-changed',syncLinks);
  function parameterContext(event,step,key,type){
    if(!['number','point','list'].includes(type))return;
    let input=api.definition().inputs.find(input=>input.id===step.params[key]?.input);
    if(!input){input=newInput(type,api.definition().inputs);const value=structuredClone(resolveValue(api.definition(),step.params[key]));input.name=key;input.value=value;input.exposed=false;if(type==='number'){input.min=Math.min(0,value-1);input.max=Math.min(10000,Math.max(100,value*2));input.step=['samples','count','waves','layers'].includes(key)?1:.01}api.definition().inputs.push(input);step.params[key]={input:input.id};api.changed()}
    context(event,input.id);renderLinkMenu(step,key,type);
  }
  function renderLinkMenu(step,key,type){
    const root=document.createElement('details');root.className='link-root';const title=document.createElement('summary');title.textContent='Parameter Link';root.append(title);links.append(root);
    const addGroup=(label,candidates,sourceId)=>{const group=document.createElement('details');const heading=document.createElement('summary');heading.textContent=label;group.append(heading);for(const candidate of candidates){const button=document.createElement('button');button.type='button';button.textContent=candidate.label;button.addEventListener('click',()=>{try{if(sourceId==='print-settings'&&api.printLinks()[candidate.key])throw new Error('Unlink this print setting from its driving parameter first');api.replace(linkParameter(api.definition(),step.id,key,sourceId,candidate.key,api.printSettings()));closeMenu()}catch(error){api.error(error.message)}});group.append(button)}root.append(group)};
    if(type==='number')addGroup('Print Settings',Object.entries(PRINT_PARAMETERS).map(([key,label])=>({key,label})),'print-settings');
    for(const source of api.definition().steps){const candidates=Object.entries(operationSpec(api.definition(),source).params).filter(([param,t])=>t===type&&!(source.id===step.id&&param===key)).map(([key])=>({key,label:key}));if(candidates.length)addGroup(`${api.definition().steps.indexOf(source)+1}. ${operationSpec(api.definition(),source).label}`,candidates,source.id)}
    const unlink=document.createElement('button');unlink.type='button';unlink.textContent='Unlink · keep current value';unlink.addEventListener('click',()=>{api.replace(unlinkParameter(api.definition(),step.id,key));closeMenu()});root.append(unlink);
  }
  function renderSteps(){
    parameterCards.clear();
    const host=$('cadSteps'),selector=$('cadLibraryStep'),previous=selector.value,cards=[];selector.replaceChildren();componentDetails.hidden=true;
    for(const[index,step]of api.definition().steps.entries()){
      const spec=operationSpec(api.definition(),step),card=document.createElement('article');card.className='operation-shell';card.dataset.stepId=step.id;card.dataset.componentGroup=componentGroup(api.definition(),step);card.classList.toggle('component-custom',!!spec.recipe&&!api.isSavedComponent(step));card.classList.toggle('component-saved',!spec.recipe||api.isSavedComponent(step));card.title=componentGroup(api.definition(),step);
      const heading=document.createElement('div');heading.className='operation-heading';const title=document.createElement('span');title.textContent=step.label||spec.label;
      const label=document.createElement('label');label.className='stage-toggle';label.title='Show through this Component';const check=document.createElement('input');check.type='checkbox';check.checked=api.previewStepId?.()===step.id;check.setAttribute('aria-label',`Show through ${step.id}`);check.addEventListener('change',()=>api.previewStep(check.checked?step.id:null));label.append(check);const actions=document.createElement('button');actions.type='button';actions.textContent='⋯';actions.title='Component actions';actions.setAttribute('aria-label','Component actions');actions.addEventListener('click',event=>showOperationMenu(step,event));heading.append(title,label,actions);card.append(heading);
      const details=document.createElement('div');parameterCards.set(step.id,details);details.className='operation-card';details.open=stepOpen.get(step.id)===true;details.hidden=!details.open;details.toggleAttribute('open',details.open);const summary=document.createElement('summary');summary.setAttribute('aria-label',`Parameters for ${step.id}`);summary.title='Double-click to edit parameters';details.append(summary);summary.append(title);heading.prepend(summary);card.append(details);const toggle=()=>{const open=componentDetails.hidden||componentDetails.dataset.stepId!==step.id;closeComponentDetails();if(open){stepOpen.set(step.id,true);showComponentDetails(step,title.textContent,details)}summary.setAttribute('aria-expanded',String(open))};summary.setAttribute('role','button');summary.tabIndex=0;summary.addEventListener('click',event=>event.preventDefault());card.addEventListener('dblclick',event=>{if(event.target.closest('input,button,textarea,select,.node-port,.stage-toggle'))return;event.preventDefault();event.stopPropagation();toggle()});summary.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();toggle()}});summary.setAttribute('aria-expanded',String(details.open));
      const attributes=api.curveAttributes?.()[step.id];if(attributes){const info=document.createElement('p');info.className='curve-data-summary';info.textContent=`Curve · ${attributes.count} ${attributes.count===1?'curve':'curves'} · ${attributes.closed?'Closed':'Open'} · ${attributes.planar?'Planar':'Non-planar'} · Z ${attributes.minZ.toFixed(2)}–${attributes.maxZ.toFixed(2)} mm`;details.append(info)}
      if(isFaceSketchOperation(step.operation)){
        const start=()=>document.dispatchEvent(new CustomEvent(step.sketch?.plane||step.sketch?.inputId?'pathloom:face-sketch-resume':'pathloom:face-sketch-start',{detail:{stepId:step.id}}));
        details.append(modeSwitch(step.id,'sketch.points','制御点',start));
        renderFaceSketchSettings({step,host:details,mode:parameterMode(api.definition(),step.id,'sketch.points'),setPlane:plane=>setWorkplaneSketch(step.id,plane),changed:api.changed,refresh,close:closeComponentDetails});
      }
      if(spec.recipe&&spec.code===undefined){const internals=document.createElement('div');internals.className='recipe-internals';internals.textContent='Internal components · '+spec.steps.map(inner=>OPERATIONS[inner.operation].label).join(' → ');details.append(internals)}
      if(spec)selector.append(option(step.id,step.label||spec.label));
      for(const[key,type]of Object.entries(spec.params)){
        const row=document.createElement('div');row.className='step-parameter';row.dataset.parameter=key;if(!spec.choices?.[key])row.addEventListener('contextmenu',event=>{event.stopPropagation();parameterContext(event,step,key,type)});const name=document.createElement('span');name.textContent=key;row.append(name);
        const resolved=resolveValue(api.definition(),step.params[key]),ref=api.definition().inputs.find(input=>input.id===step.params[key]?.input);
        if(ref){const shared=document.createElement('small');shared.className='parameter-reference';const owners=api.definition().steps.flatMap(owner=>Object.entries(owner.params).filter(([param,value])=>value?.input===ref.id&&!(owner.id===step.id&&param===key)).map(([param])=>`${api.definition().steps.indexOf(owner)+1}. ${operationSpec(api.definition(),owner).label} · ${param}`));shared.textContent=ref.printSetting?'↗ Print Settings · '+PRINT_PARAMETERS[ref.printSetting]:'↗ '+(owners.length?owners.join(', '):ref.name);row.append(shared)}
        if(isGeometryParameter(step.operation,key,type)){
          const pick=()=>api.pickPoint({step,z:resolveValue(api.definition(),step.params[key])[2],apply(value){
            if(ref)ref.value=value;
            else step.params[key]=value;
            syncValues();
            api.changed();
          }});
          row.append(modeSwitch(step.id,key,key,type==='point'?pick:null));
          if(type==='curves')for(const source of api.definition().steps.slice(0,index)){
            if(!step.params[key].some(id=>id==='step:'+source.id||id===source.id&&!api.definition().inputs.some(input=>input.id===id)))continue;
            const edit=document.createElement('button');
            edit.type='button';
            edit.textContent=(source.label||source.id)+' のパラメータ';
            edit.onclick=()=>{closeComponentDetails();stepOpen.set(source.id,true);renderSteps()};
            row.append(edit);
          }
          if(parameterMode(api.definition(),step.id,key)==='manual'){
            const hint=document.createElement('small');
            hint.textContent=type==='point'?'手操作を押し、生成プレビューでXY位置を指定（Zを保持）':'グラフで曲線出力を '+key+' に接続';
            row.append(hint);
            details.append(row);
            continue;
          }
        }
        if(type==='curves'){const curveInputs=[...api.definition().inputs.filter(i=>i.type==='curve'&&(spec.curveSelection==='any'||i.curve.closed)),...api.definition().steps.slice(0,index).filter(source=>['curve','contours','layers','paths'].includes(operationSpec(api.definition(),source)?.returns)).map(source=>({id:`step:${source.id}`,name:source.label||operationSpec(api.definition(),source).label,computed:true}))];for(const input of curveInputs){const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=step.params[key].includes(input.id);check.addEventListener('change',()=>{step.params[key]=check.checked?[...step.params[key],input.id]:step.params[key].filter(id=>id!==input.id);api.changed()});label.append(check,document.createTextNode(input.name));if(!input.computed)label.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();context(event,input.id)});row.append(label)}}
        else if(type==='boolean'){const check=document.createElement('input');check.type='checkbox';check.checked=resolved;check.addEventListener('change',()=>{step.params[key]=check.checked;api.changed()});row.append(check)}
        else if(spec.choices?.[key]){const select=document.createElement('select');select.setAttribute('aria-label',`${step.id} ${key}`);for(const choice of spec.choices[key]){const option=document.createElement('option');option.value=choice.value;option.textContent=choice.label;option.selected=choice.value===resolved;select.append(option)}select.addEventListener('change',()=>{step.params[key]=Number(select.value);api.changed()});row.append(select)}
        else{
          const value=document.createElement('input');value.type=type==='number'?'number':'text';value.step='any';value.disabled=!!ref?.printSetting;value.value=Array.isArray(resolved)?resolved.join(', '):resolved;value.setAttribute('aria-label',`${step.id} ${key} value`);
          const update=parsed=>{const current=api.definition().inputs.find(input=>input.id===step.params[key]?.input);if(current)current.value=parsed;else step.params[key]=parsed;syncValues(false);api.changed()};
          value.addEventListener('change',()=>{try{const parsed=type==='number'?Number(value.value):parseNumbers(value.value);if(type==='number'&&!Number.isFinite(parsed)||type==='point'&&parsed.length!==3)throw new Error('Invalid parameter');update(parsed);if(range)range.value=parsed}catch(error){api.error(error.message)}});row.append(value);
          let range=null;if(type==='number'){range=document.createElement('input');range.type='range';range.disabled=!!ref?.printSetting;range.min=spec.constraints?.[key]?.min??ref?.min??({rotation:-360,phase:-360,drift:-360,amplitude:-20,samples:12,count:1,waves:1,height:.1,layerHeight:.05,layers:1}[key]??.01);range.max=spec.constraints?.[key]?.max??ref?.max??({samples:720,count:8,waves:64,height:220,layerHeight:5,layers:20,spacing:20,amplitude:20,topScale:3}[key]??360);range.step=ref?.step??(['samples','count','waves','layers'].includes(key)?1:.01);range.value=resolved;range.setAttribute('aria-label',`${step.id} ${key} slider`);range.addEventListener('input',()=>{value.value=range.value;update(Number(range.value))});row.append(range)}
        }
        details.append(row);
      }
      if(spec.code!==undefined){
        const codeDetails=document.createElement('details'),codeSummary=document.createElement('summary');codeSummary.textContent='Code · JavaScript';codeDetails.append(codeSummary);
        const editor=document.createElement('textarea');editor.className='component-code-editor';editor.value=spec.code;editor.spellcheck=false;editor.setAttribute('aria-label','Component code');editor.rows=10;
        const check=document.createElement('button');check.type='button';check.textContent='Validate & apply';const message=document.createElement('p');message.className='hint';message.setAttribute('role','status');
        check.addEventListener('click',async()=>{check.disabled=true;message.textContent='Validating…';const baseline=JSON.stringify(api.definition());try{const next=reviseComponentCode(api.definition(),step.id,editor.value);await validateCodeDefinition(next);if(JSON.stringify(api.definition())!==baseline)throw new Error('The graph changed during validation; try again');api.replace(next)}catch(error){message.textContent=error.message||String(error)}finally{check.disabled=false}});
        codeDetails.append(editor,check,message);details.append(codeDetails);
      }
      details.remove();if(stepOpen.get(step.id))showComponentDetails(step,title.textContent,details);
      cards.push(card);
    }
    nodeEditor.render(cards,api.definition());if(outputOpen)showOutputDetails(outputOpen);
    if([...selector.options].some(option=>option.value===previous))selector.value=previous;
  }
  const operationMenu=document.createElement('div');operationMenu.className='operation-context';operationMenu.hidden=true;document.body.append(operationMenu);document.addEventListener('pointerdown',event=>{if(!operationMenu.contains(event.target))operationMenu.hidden=true});document.addEventListener('keydown',event=>{if(event.key==='Escape')operationMenu.hidden=true});
  function showOperationMenu(step,event){event.preventDefault();event.stopPropagation();closeMenu();operationMenu.replaceChildren();const edit=document.createElement('button');edit.type='button';edit.textContent='Edit with AI…';edit.addEventListener('click',()=>{operationMenu.hidden=true;api.editWithAi(step.id)});operationMenu.append(edit);const save=document.createElement('button');save.type='button';save.textContent='Save Component…';save.addEventListener('click',()=>{operationMenu.hidden=true;api.saveComponent(step.id)});operationMenu.append(save);const remove=document.createElement('button');remove.type='button';remove.textContent='Remove Component';remove.addEventListener('click',()=>{try{api.replace(removeOperation(api.definition(),step.id),{recordImmediately:true});operationMenu.hidden=true}catch(error){api.error(error.message)}});operationMenu.append(remove);operationMenu.hidden=false;const bounds=operationMenu.getBoundingClientRect();operationMenu.style.left=Math.max(8,Math.min(event.clientX,innerWidth-bounds.width-8))+'px';operationMenu.style.top=Math.max(8,Math.min(event.clientY,innerHeight-bounds.height-8))+'px'}
  for(const[operation,spec]of Object.entries(OPERATIONS))if(spec.accepts==='paths')$('cadAddOperationType').append(option(operation,spec.label));
  $('cadAddOperation').addEventListener('click',()=>{try{api.replace(appendOperation(api.definition(),$('cadAddOperationType').value))}catch(error){api.error(error.message)}});
  function syncResults(){
    for(const node of document.querySelectorAll('.final-node')){const output=printOutputNodes(api.definition()).find(o=>o.nodeId===node.dataset.outputId);if(output)node.querySelector('.print-object-name').textContent=output.name}
    syncValues();for(const[id,details]of parameterCards){const a=api.curveAttributes?.()[id];let info=details.querySelector('.curve-data-summary');if(!a){info?.remove();continue}if(!info){info=document.createElement('p');info.className='curve-data-summary';details.prepend(info)}info.textContent=`Curve · ${a.count} ${a.count===1?'curve':'curves'} · ${a.closed?'Closed':'Open'} · ${a.planar?'Planar':'Non-planar'} · Z ${a.minZ.toFixed(2)}–${a.maxZ.toFixed(2)} mm`}
  }
  function syncValues(refreshList=false){
    const d=api.definition(),values=new Map();for(const step of d.steps)for(const[key,value]of Object.entries(step.params)){const resolved=resolveValue(d,value),text=Array.isArray(resolved)?resolved.join(', '):resolved;values.set(`${step.id} ${key} value`,text);values.set(`${step.id} ${key} slider`,text)}
    for(const input of d.inputs)if(input.type==='number'){values.set(`${input.name} value`,input.value);values.set(`${input.name} slider`,input.value)}
    for(const node of document.querySelectorAll('#cadSteps input,.component-details-panel input,#cadInputList input')){const value=values.get(node.getAttribute('aria-label'));if(value!==undefined&&node.type!=='checkbox'&&node!==document.activeElement&&String(node.value)!==String(value))node.value=value}
    if(refreshList)renderList();
  }

  function setWorkplaneSketch(stepId,plane){
    const step=api.definition().steps.find(item=>item.id===stepId);
    if(!step||!isFaceSketchOperation(step.operation)||!Object.hasOwn(DEFAULT_SKETCH_PLANES,plane))
      throw new Error('Choose XY, YZ or XZ for this sketch');
    if(step.sketch?.plane===plane)return;
    delete step.source;
    delete step.pendingInputs;
    step.sketch={plane,points:unboundSketchPoints(step)};
    api.changed();
    refresh();
  }
  function moveFaceSketchPoint(step,index,uv){
    step.sketch.points[index]=uv;
    api.changed();
    refresh();
  }
  return{surfaceSelectionId:()=>surfaceId,surfaceSelectionIds:()=>faceSelection.size?[...faceSelection].filter(([,faces])=>faces.size).map(([id])=>id):surfaceId?[surfaceId]:[],selectFacesInRange(selection){for(const [id,faces]of selection){const current=faceSelection.get(id)||new Set();for(const face of faces)current.add(face);faceSelection.set(id,current)}surfaceId=[...faceSelection].find(([,faces])=>faces.size)?.[0]||null;if(surfaceId)openSurfaceEditor(surfaceId);else api.redraw()},transformSurface,clearSurfaceSelection(){surfaceId=null;faceSelection.clear();api.redraw()},selectSurface(id){surfaceId=id;faceSelection.clear();openSurfaceEditor(id)},selectedFaces:id=>faceSelection.get(id),selectFace(event,id,index){const input=api.definition().inputs.find(i=>i.id===id);if(!input?.brep||!Number.isInteger(index))return;const selected=faceSelection.get(id)||new Set();if(selected.has(index))selected.delete(index);else selected.add(index);if(selected.size)faceSelection.set(id,selected);else faceSelection.delete(id);surfaceId=id;openSurfaceEditor(id)},moveFaceSketchPoint,faceSketch:id=>api.definition().steps.find(step=>step.id===id)?.sketch,setWorkplaneSketch,setFaceSketch(stepId,inputId,faceIndex){const input=api.definition().inputs.find(item=>item.id===inputId),step=api.definition().steps.find(item=>item.id===stepId);if(!step||!isFaceSketchOperation(step.operation)||!input?.brep)throw new Error('Select a STEP face for this sketch');if(input.faces?.[faceIndex]?.planar===false)throw new Error('Sketch components currently support planar STEP faces');step.source=`input:${inputId}`;step.sketch={inputId,faceIndex,points:unboundSketchPoints(step)};delete step.pendingInputs;api.changed();refresh()},appendFaceSketchPoint(stepId,point){const step=api.definition().steps.find(item=>item.id===stepId);if(!step?.sketch||step.sketch.points.length>=256)return false;const previous=step.sketch.points.at(-1),next=constrainFacePoint(point,previous,step.params.constraint);step.sketch.points.push(next.map(value=>Number(value.toFixed(3))));api.changed();refresh();return true},closeFaceSketch(stepId){const step=api.definition().steps.find(item=>item.id===stepId);if(!step?.sketch||!isFaceSketchOperation(step.operation))return false;step.params.closed=true;api.changed();refresh();return true},syncResults,syncValues,refresh,selected,choose,syncLinks,selectedId:()=>selectedId,highlightCadBindings:nodeEditor.highlightCadBindings,restoreSelection(id){selectedId=id;refresh()}};
}
