import {test,expect} from '@playwright/test';

test('canvas deletes a connected selection and restores nodes and wires in one Undo',async({page})=>{
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  const viewport=page.locator('.node-viewport');
  for(const name of ['Rectangle','Stack / loft']){
    await viewport.focus();
    await page.keyboard.press('Meta+k');
    const search=page.getByRole('searchbox',{name:'Search components'});
    await search.fill(name);
    await search.press('Enter');
  }
  await expect(page.locator('#cadStatus')).toHaveAttribute('data-state','ready');
  const nodes=viewport.locator('.graph-node'),wires=viewport.locator('.node-wire[data-from]');
  await expect(nodes).toHaveCount(3);
  const connections=()=>wires.evaluateAll(edges=>edges.map(e=>({...e.dataset})));
  const before=await connections();
  expect(before.length).toBeGreaterThan(0);
  await page.getByRole('button',{name:'Fit nodes'}).click();
  await viewport.focus();
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Backspace');
  await expect(page.getByText('Keep at least one Print output',{exact:true})).toBeVisible();
  await expect(nodes).toHaveCount(3);
  expect(await connections()).toEqual(before);
  await viewport.locator('.print-output-heading').click({modifiers:['Shift']});
  await page.keyboard.press('Backspace');
  await expect(nodes).toHaveCount(1);
  await expect(wires).toHaveCount(0);
  await page.keyboard.press('Meta+z');
  await expect(nodes).toHaveCount(3);
  await expect.poll(connections).toEqual(before);
  await page.keyboard.press('Meta+Shift+z');
  await expect(nodes).toHaveCount(1);
  await expect(page.locator('#cadStatus')).not.toHaveAttribute('data-state','busy');
  await expect(page.locator('#cadStatus')).toHaveAttribute('data-state','ready');
});

test('component actions remove the last connected component and Undo restores the output wire',async({page})=>{
  await page.goto('/');
  await page.locator('#modeGenerate').click();
  const viewport=page.locator('.node-viewport');
  await viewport.focus();
  await page.keyboard.press('Meta+k');
  const search=page.getByRole('searchbox',{name:'Search components'});
  await search.fill('Rectangle');
  await search.press('Enter');
  const cards=viewport.locator('[data-step-id].graph-node');
  const wire=viewport.locator('.node-wire[data-to="$output"]');
  await expect(wire).toHaveCount(1);
  await page.getByRole('button',{name:'Fit nodes'}).click();
  await cards.getByRole('button',{name:'Component actions'}).click();
  await page.getByRole('button',{name:'Remove Component',exact:true}).click();
  await expect(cards).toHaveCount(0);
  await expect(wire).toHaveCount(0);
  await expect(viewport.locator('.final-node')).toHaveCount(1);
  await viewport.focus();
  await page.keyboard.press('Meta+z');
  await expect(cards).toHaveCount(1);
  await expect(wire).toHaveCount(1);
});
