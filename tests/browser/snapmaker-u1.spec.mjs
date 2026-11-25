import {test, expect} from '@playwright/test';

test('saved U1 profile drives a T3 → T1 → T3 export', async ({page}) => {
  await page.goto('/');
  await page.waitForFunction(() => window.Pathloom);
  // The desktop Settings menu activates this button.
  await page.locator('#openSettings').evaluate(button => button.click());
  await page.selectOption('#profilePrinter', 'Snapmaker U1');
  await expect(page.locator('#profileBedWidth')).toHaveValue('270');
  await page.locator('#u1Nozzle3').fill('235');
  await page.locator('#u1Nozzle1').fill('215');
  await page.locator('#u1Bed').fill('68');
  await page.locator('#u1Standby').fill('75');
  await page.getByRole('button', {name:'Save printer profile'}).click();
  await page.click('#closeLibrary');
  await page.reload();
  await page.waitForFunction(() => window.Pathloom);
  await page.click('#modeOutput');
  await page.selectOption('#printerSelect', 'Snapmaker U1');
  await expect(page.locator('#bedTemperature')).toHaveValue('68');

  const code = await page.evaluate(() => {
    const path = (tool, z) => ({tool, points:[[0, 0, z], [10, 0, z]]});
    window.Pathloom.upsertLiveToolpath({source:'fixture', paths:[path(3,.2), path(3,.2), path(1,.2), path(1,.2), path(3,.4)]});
    return window.Pathloom.generateGcode();
  });
  const paths = code.split(/^; PATH .*$/m);
  expect(paths.map(block => block.match(/^.*; preheat .*$/gm) ?? [])).toEqual([
    [], ['M104 S215 T1 ; preheat T1 time: 35s'], [],
    ['M104 S235 T3 ; preheat T3 time: 30s'], [], [],
  ]);
  expect(code).toContain('M109 T3 S235');
  expect(code).toContain('M190 S68');
  expect(code.match(/^; Change Tool.*$/gm)).toEqual(['; Change Tool3 -> Tool1 (layer 1)', '; Change Tool1 -> Tool3 (layer 2)']);
  expect(code).toMatch(/M104 S75 T3\nG91[\s\S]+?M109 S215 T1\nM400\nT1\nSM_PRINT_PREEXTRUDE_FILAMENT INDEX=1\nG90\nM104 S215 T1\nM104 S235 T3 ; preheat T3 time: 30s\nG1 X[^\n]+\nG1 Z0.200[^\n]+\nG1 E1.5 F1800/);
  expect(code).toContain('M109 S235 T3\nM400\nT3\nSM_PRINT_PREEXTRUDE_FILAMENT INDEX=3');
  expect(code.match(/^SET_PRINT_STATS_INFO TOTAL_LAYER=2 CURRENT_LAYER=\d$/gm)).toHaveLength(3);
  expect(code).toContain('; layer 1\n; max_layer_z 0.4\n; print_sequence by layer\nPRINT_END\nTIMELAPSE_STOP\nM73 P100 R0');
  expect(code).not.toMatch(/SET_PRINT_EXTRUDER_MAP|[{}]/);
  const singleTool = await page.evaluate(() => {
    window.Pathloom.upsertLiveToolpath({source:'fixture', paths:[{tool:3, points:[[0,0,.2],[10,0,.2]]}]});
    return window.Pathloom.generateGcode();
  });
  expect(singleTool).not.toContain('; preheat');
  await page.selectOption('#printerSelect', 'Prusa CoreOne');
  await expect(page.locator('#bedTemperature')).toHaveValue('60');
});
