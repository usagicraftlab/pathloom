import {test,expect} from '@playwright/test';
import {ensurePrintableGenerator} from './helpers/generator.mjs';

test('organize folders and reopen a grouped draft without a generated source',async({page})=>{
  await page.addInitScript(()=>{
    window.__TAURI__={core:{invoke:async(command,args)=>{
      if(command==='cad_library')return '[]';
      if(command==='save_pathloom_project'){window.savedProject=args.content;return 'folders.pathloom'}
      if(command==='open_pathloom_project')return {content:window.savedProject,path:'folders.pathloom'};
      return null;
    }},event:{listen:async()=>()=>{}}};
  });
  page.on('dialog',dialog=>dialog.accept());
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  const panel=page.locator('.component-outliner');
  await panel.locator(':scope > summary').click();
  const create=async name=>{
    await panel.getByRole('textbox',{name:'グループ名',exact:true}).fill(name);
    await panel.getByRole('button',{name:'作成',exact:true}).click();
  };
  const folder=name=>panel.locator('details').filter({has:page.locator('summary',{hasText:name})});
  await create('試作');
  await create('確定');
  const member=panel.getByRole('combobox');
  await member.selectOption({label:'試作'});
  await folder('試作').getByRole('textbox').fill('断面');
  await folder('試作').getByRole('button',{name:'改名'}).click();
  await expect(folder('断面').getByRole('combobox')).toHaveCount(1);
  await member.selectOption({label:'確定'});
  await page.locator('#projectSave').dispatchEvent('click');
  await expect.poll(()=>page.evaluate(()=>!!window.savedProject)).toBe(true);
  await member.selectOption({label:'未所属'});
  await folder('確定').getByRole('button',{name:'グループを削除'}).click();
  await page.locator('#projectOpen').dispatchEvent('click');
  await expect(folder('確定').getByRole('combobox')).toHaveCount(1);
  await folder('確定').getByRole('button',{name:'グループを削除'}).click();
  await expect(folder('未所属').getByRole('combobox')).toHaveCount(1);
  await expect(page.locator('.final-node')).toHaveCount(1);
});

test('move selected canvas nodes as a batch and undo the membership edit', async({page})=>{
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  const viewport=page.locator('.node-viewport');
  await ensurePrintableGenerator(page);
  await viewport.focus();
  await page.keyboard.press('Meta+a');
  const panel=page.locator('.component-outliner');
  await panel.locator(':scope > summary').click();
  await panel.getByRole('textbox',{name:'グループ名',exact:true}).fill('輪郭');
  await panel.getByRole('button',{name:'作成',exact:true}).click();
  const folder=panel.locator('details').filter({has:page.locator('summary',{hasText:'輪郭'})});
  await folder.getByRole('button',{name:'選択した 3 件をここへ移動'}).click();
  await expect(folder.getByRole('combobox')).toHaveCount(3);
  await viewport.focus();
  await page.keyboard.press('Meta+z');
  await expect(folder.getByRole('combobox')).toHaveCount(0);
  await page.keyboard.press('Meta+Shift+z');
  await expect(folder.getByRole('combobox')).toHaveCount(3);
});
