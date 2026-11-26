import {test,expect} from '@playwright/test';

for(const name of ['Polyline','Spline']){
  test(name+' control points move in manual mode and Esc discards the next drag',async({page})=>{
    await page.goto('/');
    await page.locator('#modeGenerate').click();
    const graph=await page.locator('.node-viewport').boundingBox();
    await page.mouse.dblclick(graph.x+graph.width-12,graph.y+graph.height-12);
    const search=page.getByRole('searchbox',{name:'Search components'});
    await search.fill(name);
    await search.press('Enter');
    const heading=page.locator('.operation-shell[data-step-id^="face-'+name.toLowerCase()+'"] summary');
    const panel=page.locator('.component-details-panel');
    const controls=panel.getByRole('group',{name:'制御点 入力モード'});
    await heading.press('Enter');
    await controls.getByText('手操作').click();
    await panel.getByText('XY平面',{exact:true}).click();
    const box=await page.locator('#threeCanvas').boundingBox();
    const x=Math.round(box.x+box.width*.7),y=Math.round(box.y+box.height*.55);
    await page.mouse.click(x-60,y);
    await page.mouse.click(x,y+35);
    await page.mouse.click(x+60,y);
    async function coordinates(){
      if(!await controls.isVisible())await heading.press('Enter');
      await controls.getByText('数値').click();
      const fields=panel.locator('.face-sketch-points input');
      await expect(fields).toHaveCount(6);
      return fields.evaluateAll(nodes=>nodes.map(node=>Number(node.value)));
    }
    const before=await coordinates();
    await controls.getByText('手操作').click();
    async function move(fromX,fromY,toX,toY,cancel=false){
      await page.mouse.move(fromX,fromY);
      await page.mouse.down();
      await page.mouse.move(toX,toY,{steps:6});
      if(cancel)await page.keyboard.press('Escape');
      await page.mouse.up();
    }
    await move(x,y+35,x+30,y+70);
    await move(x+30,y+70,x+65,y+55,true);
    const after=await coordinates();
    expect(after.slice(0,2)).toEqual(before.slice(0,2));
    expect(after.slice(4)).toEqual(before.slice(4));
    expect(after.slice(2,4)).not.toEqual(before.slice(2,4));
    // The cancelled gesture left the handle at the committed screen position.
    await controls.getByText('手操作').click();
    await move(x+30,y+70,x,y+35);
    expect(await coordinates()).toEqual(before);
  });
}
