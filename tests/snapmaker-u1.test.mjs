import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {profileGcodeDefaults, renderGcodeTemplate} from '../printer-profiles.js';
import {U1, u1Defaults, u1JobValues, u1LayerCommands, u1PreheatCommands} from '../snapmaker-u1.js';

const templates = profileGcodeDefaults(U1);
const path = (tool, z) => ({tool, points:[[0, 0, z], [10, 0, z]]});
const single = [{paths:[path('3', .25), path('3', .45), path('3', .65)]}];

test('T3 single-colour start matches the executable lines from line_test.py', () => {
  const values = u1JobValues(single, u1Defaults);
  const start = renderGcodeTemplate(templates.startGcode, {...values, bed_temperature:u1Defaults.bedTemperature});
  const golden = readFileSync(new URL('./fixtures/u1-line-start.gcode', import.meta.url), 'utf8');
  assert.equal(start, golden.trimEnd());
  assert.equal(renderGcodeTemplate(templates.endGcode, {...values, print_max_z:.65}),
    '; layer 2\n; max_layer_z 0.65\n; print_sequence by layer\nPRINT_END\nTIMELAPSE_STOP\nM73 P100 R0');
});

test('U1 layer progress follows each instance’s consecutive path-start heights', () => {
  const instances = [{paths:[path('2', .2), path('0', .2), path('2', .4)]}, {paths:[path('1', .4)]}];
  const values = u1JobValues(instances, u1Defaults);
  assert.equal(values.initial_tool, '2');
  assert.equal(values.total_layers, 3);
  assert.deepEqual(u1LayerCommands(values.total_layers, 2), [';BEFORE_LAYER_CHANGE', 'G92 E0',
    ';AFTER_LAYER_CHANGE', 'SET_PRINT_STATS_INFO TOTAL_LAYER=3 CURRENT_LAYER=2']);
});

test('exchange back to the initial tool waits before selection and primes it', () => {
  const change = renderGcodeTemplate(templates.toolChangeGcode, {
    from_tool:'1', to_tool:'3', current_layer:2, standby_temperature:75, next_temperature:235,
  });
  assert.equal(change, `; Change Tool1 -> Tool3 (layer 2)
G1 E-1.5 F1800
M104 S75 T1
G91
G1 Z1.5 F600
G90
G1 F21000
M109 S235 T3
M400
T3
SM_PRINT_PREEXTRUDE_FILAMENT INDEX=3
G90
M104 S235 T3`);
});

test('per-tool cleaning temperatures, chamber modes and bed offsets follow the start template', () => {
  for (const [bedType, home, mesh] of [
    ['Textured PEI Plate', false, false], ['High Temp Plate', true, false],
    ['Smooth PEI Plate', false, true], ['Graphic Effect Plate', true, true],
  ]) {
    for (const [chamberMode, purifier] of [
      [0,'MODE=3 DESIRE_TEMP=45 FAN_SPEED=0.6 DELAY_OFF=600'],
      [1,'MODE=1 DESIRE_TEMP=45 ALARM_TEMP=51 FAN_SPEED=0.6 DELAY_OFF=0'],
      [2,'MODE=1 DESIRE_TEMP=42 ALARM_TEMP=48 FAN_SPEED=0.6 DELAY_OFF=0'],
    ]) {
      const values = u1JobValues(single, {...u1Defaults, nozzleTemperatures:[220,221,222,235], bedType, chamberMode});
      const lines = renderGcodeTemplate(templates.startGcode, {...values, bed_temperature:68}).split('\n');
      for (const line of ['M109 T3 S235', 'M109 T3 S145', 'M109 S185', 'M190 S68',
        'SET_PURIFIER_MODE ' + purifier, home ? 'G28 Z Z_OFFSET -0.07' : 'G28 Z',
        'BED_MESH_CALIBRATE PROBE_COUNT=11,11' + (mesh ? ' Z_OFFSET=-0.07' : '')]) assert.ok(lines.includes(line), line);
    }
  }
  assert.throws(() => u1JobValues([{paths:[path('4', .2)]}], u1Defaults), /T0 through T3/);
});

test('preheat each next tool at the first path of the preceding run across instances', () => {
  const first = [path('3', .2), path('3', .4)];
  const second = [path('3', .2), path('1', .2), path('1', .4), path('3', .4)];
  const settings = {...u1Defaults, nozzleTemperatures:[220,215,220,235], standbyTemperature:75};
  const commands = u1PreheatCommands([{paths:first}, {paths:second}], settings);
  assert.deepEqual([...commands], [
    [first[0], 'M104 S215 T1 ; preheat T1 time: 35s'],
    [second[1], 'M104 S235 T3 ; preheat T3 time: 30s'],
  ]);
  assert.equal(u1PreheatCommands(single, settings).size, 0);
});
