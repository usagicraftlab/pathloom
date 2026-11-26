import {test,expect} from '@playwright/test';

async function add(page,name){
  const viewport=page.locator('.node-viewport'),box=await viewport.boundingBox();
  await page.mouse.dblclick(box.x+box.width-12,box.y+box.height-12);
  const search=page.getByRole('searchbox',{name:'Search components'});
  await search.fill(name);
  await search.press('Enter');
}
test('sketch coordinates and mode survive saving and reopening a draft',async({page})=>{
  await page.addInitScript(()=>{
    window.__TAURI__={core:{invoke:async(command,args)=>{
      if(command==='cad_library')return '[]';
      if(command==='save_pathloom_project'){window.modeProject=args.content;return 'modes.pathloom'}
      if(command==='open_pathloom_project')return {content:window.modeProject,path:'modes.pathloom'};
      return null;
    }},event:{listen:async()=>()=>{}}};
  });
  page.on('dialog',dialog=>dialog.accept());
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  await add(page,'Polyline');
  const card=page.locator('.operation-shell[data-step-id^="face-polyline"]');
  const open=()=>card.locator('.operation-heading summary').press('Enter');
  await open();
  const panel=page.locator('.component-details-panel'),controls=panel.getByRole('group',{name:'制御点 入力モード'});
  await controls.getByText('数値').click();
  await panel.getByText('XY平面',{exact:true}).click();
  await panel.getByText('座標行を追加').click();
  await panel.getByLabel('P1 U',{exact:true}).fill('12.5');
  await expect(page.locator('#cadStatus')).toHaveAttribute('data-state','ready');
  await page.locator('#projectSave').dispatchEvent('click');
  await expect.poll(()=>page.evaluate(()=>!!window.modeProject)).toBe(true);
  await controls.getByText('手操作').click();
  await expect(panel.getByLabel('P1 U')).toHaveCount(0);
  await page.locator('#projectOpen').dispatchEvent('click');
  await expect.poll(()=>page.locator('#projectName').innerText()).toContain('modes.pathloom');
  if(!await controls.isVisible())await open();
  await expect(controls.getByText('数値')).toHaveAttribute('aria-pressed','true');
  await expect(panel.getByLabel('P1 U')).toHaveValue('12.5');
  await expect(panel.locator('[data-parameter] .geometry-mode')).toHaveCount(0);
});

test('a primitive center can be placed on the canvas then edited numerically',async({page})=>{
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  await add(page,'Rectangle');
  const open=()=>page.locator('[data-step-id^="rectangle"].operation-shell summary').press('Enter');
  await open();
  const panel=page.locator('.component-details-panel'),controls=panel.getByRole('group',{name:'center 入力モード'});
  await expect(panel.locator('.geometry-mode')).toHaveCount(1);
  await controls.getByText('手操作').click();
  const canvas=page.locator('#threeCanvas'),box=await canvas.boundingBox();
  await canvas.click({position:{x:box.width*.7,y:box.height*.55}});
  if(!await controls.isVisible())await open();
  await controls.getByText('数値').click();
  const field=panel.locator('[data-parameter="center"] input');
  await expect(field).not.toHaveValue('0, 0, 0');
  await field.fill('10, 12, 0');
  await field.press('Tab');
  await controls.getByText('手操作').click();
  await controls.getByText('数値').click();
  await expect(field).toHaveValue('10, 12, 0');
});

test('Boolean A and B have separate controls, and mode is absent from its scalars',async({page})=>{
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  await add(page,'Rectangle');
  await add(page,'Curve Boolean');
  await page.locator('.operation-shell[data-step-id^="curve-boolean"] summary').press('Enter');
  const panel=page.locator('.component-details-panel');
  const a=panel.getByRole('group',{name:'a 入力モード',exact:true});
  const b=panel.getByRole('group',{name:'b 入力モード',exact:true});
  await a.getByText('手操作').click();
  await b.getByText('数値').click();
  await expect(a.getByText('手操作')).toHaveAttribute('aria-pressed','true');
  await expect(b.getByText('数値')).toHaveAttribute('aria-pressed','true');
  await expect(panel.locator('.geometry-mode')).toHaveCount(2);
});

test('STEP inspector switches between the gizmo and numeric offsets',async({page})=>{
  await page.addInitScript(()=>{
    window.__TAURI__={core:{invoke:async command=>{
      if(command==='cad_library')return '[]';
      if(command==='choose_editable_step')return {
        name:'plane.step',brep:{format:'occt-brep',version:1,data:'CASCADE Topology',original:'CASCADE Topology',history:[]},
        meshes:[{positions:[0,0,0,20,0,0,0,20,0],indices:[0,1,2],triangleFaces:[0]}],
        faces:[{index:0,planar:true,area:200,bounds:[[0,0,0],[20,20,0]]}],
      };
      return null;
    }},event:{listen:async()=>()=>{}}};
  });
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  await add(page,'STEP Input');
  await page.getByRole('button',{name:'Fit nodes'}).click();
  await page.locator('.geometry-node[data-input-id^="surface"] .operation-heading').dblclick();
  const panel=page.locator('#cadInputInspector');
  const controls=panel.getByRole('group',{name:'STEP Input 入力モード'});
  await controls.getByText('手操作').click();
  const axes=page.locator('.cad-gizmo-axis:visible');
  await expect(axes).toHaveCount(3);
  await expect(panel.getByLabel('X 移動量 mm')).toBeHidden();
  await controls.getByText('数値').click();
  await expect(axes).toHaveCount(0);
  await expect(panel.getByLabel('X 移動量 mm')).toBeVisible();
  await expect(panel.getByText('移動を適用')).toBeEnabled();
});

test('Point switches inline without opening the inspector',async({page})=>{
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  await add(page,'Point');
  const node=page.locator('.geometry-node[data-input-id^="point"]');
  await node.getByText('手操作',{exact:true}).click();
  await expect(node.getByLabel('Point X')).toHaveCount(0);
  await node.getByText('数値',{exact:true}).click();
  await expect(node.getByLabel('Point X')).toBeVisible();
});
