import {test, expect} from '@playwright/test';
import {appendComponent, emptyGeometryDefinition} from '../../cad-pipeline.js';
import {saveLibraryEntry} from '../../cad-library.js';

test('palette edits survive restart and project reopen and keep both kinds of component usable', async ({playwright,baseURL}, testInfo) => {
  const definition = appendComponent(emptyGeometryDefinition(), 'circle');
  const saved = saveLibraryEntry([], {kind:'operation', definition, stepId:definition.steps.at(-1).id, name:'Saved circle'}, 'test-circle', '2026-11-26');
  const launch = async () => {
    const context = await playwright.chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      ...testInfo.project.use.launchOptions, headless:true, baseURL
    });
    await context.addInitScript(entry => {
      window.__TAURI__ = {core:{invoke:async (command,args) => {
        if (command === 'cad_library') return JSON.stringify({format:'pathloom-library',schemaVersion:1,libraryType:'component',entries:[entry]});
        if (command === 'save_pathloom_project') { localStorage.setItem('test-project',args.content); return 'menu.pathloom'; }
        if (command === 'open_pathloom_project') return {content:localStorage.getItem('test-project'),path:'menu.pathloom'};
        return null;
      }},event:{listen:async()=>()=>{}}};
    },saved);
    return context;
  };
  const setup = async context => {
    const page = context.pages()[0];
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/');
    await page.locator('#modeGenerate').click();
    const menu = page.getByLabel('Add Component menu',{exact:true});
    const open = async () => {
      const bounds = await page.locator('.node-viewport').boundingBox();
      await page.mouse.dblclick(bounds.x+bounds.width-12,bounds.y+bounds.height-12);
      await expect(menu).toBeVisible();
    };
    return {page,menu,open};
  };
  let context = await launch();
  try {
    let {page,menu,open} = await setup(context);
    await page.locator('#projectSave').dispatchEvent('click');
    await expect.poll(()=>page.evaluate(()=>!!localStorage.getItem('test-project'))).toBe(true);
    await open();
    await menu.getByText('Edit categories',{exact:true}).click();
    const name = menu.getByLabel('Category name',{exact:true});
    await name.fill('Workshop');
    await menu.getByText('Create category',{exact:true}).click();
    for (const id of ['operation:circle','library:test-circle','action:print']) {
      await menu.getByLabel('Component',{exact:true}).selectOption(id);
      await menu.getByLabel('Destination category').selectOption({label:'Workshop'});
      await menu.getByText('Move component',{exact:true}).click();
    }
    await name.fill('Workshop tools');
    await menu.getByText('Rename category',{exact:true}).click();
    await name.fill('Empty shelf');
    await menu.getByText('Create category',{exact:true}).click();
    await context.close();
    context = await launch();
    ({page,menu,open} = await setup(context));
    await page.locator('#projectOpen').dispatchEvent('click');
    await expect(page.locator('#projectName')).toContainText('menu.pathloom');
    await page.locator('#modeGenerate').click();
    await open();
    const search = menu.getByRole('searchbox');
    await expect(menu.locator('summary').filter({hasText:'Empty shelf'})).toHaveCount(0);
    await search.fill('workshop tools');
    for (const label of ['Circle','Saved circle','Print output'])
      await expect(menu.getByRole('button',{name:label,exact:true})).toBeVisible();
    await menu.getByText('Edit categories',{exact:true}).click();
    await expect(menu.getByLabel('Category',{exact:true}).locator('option').filter({hasText:'Empty shelf'})).toHaveCount(1);
    await menu.getByLabel('Category',{exact:true}).selectOption({label:'Workshop tools'});
    await menu.getByLabel('Move contents on deletion to').selectOption({label:'Utility'});
    await menu.getByText('Delete category',{exact:true}).click();
    await menu.getByText('Done',{exact:true}).click();
    await search.fill('workshop');
    await expect(menu.getByText('No matching components')).toBeVisible();
    await search.fill('utility saved circle');
    await search.press('Enter');
    await expect(page.locator('.graph-node[data-step-id]')).toHaveCount(1);
    await open();
    await search.fill('utility circle');
    await menu.getByRole('button',{name:'Circle',exact:true}).click();
    await expect(page.locator('.graph-node[data-step-id]')).toHaveCount(2);
    const outputs = page.locator('.final-node');
    const before = await outputs.count();
    await open();
    await search.fill('utility print output');
    await search.press('Enter');
    await expect(outputs).toHaveCount(before + 1);
  } finally { await context.close(); }
});
