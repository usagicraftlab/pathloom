// Snapmaker Orca U1 start (2026-01-28), Textured PEI, and by-layer end.
export const U1 = 'Snapmaker U1';
const bedTypes = ['Textured PEI Plate', 'High Temp Plate', 'Graphic Effect Plate', 'Smooth PEI Plate'];
export const u1Defaults = {
  secondsPerToolChange: 20, // Preheated head exchange, including pre-extrusion.
  address: '192.168.11.55', port: 7125,
  nozzleTemperatures: [220, 220, 220, 220], bedTemperature: 65,
  chamberMode: 2, standbyTemperature: 70, bedType: bedTypes[0],
};

export function validateU1Settings(settings) {
  const temperatures = settings?.nozzleTemperatures;
  if (!Array.isArray(temperatures) || temperatures.length !== 4 ||
      !Array.from(temperatures).every(t => Number.isFinite(t) && t >= 90) ||
      !bedTypes.includes(settings.bedType) || ![0, 1, 2].includes(settings.chamberMode) ||
      ![settings.bedTemperature, settings.standbyTemperature].every(t => Number.isFinite(t) && t >= 0)) {
    throw new Error('Check Snapmaker U1 temperatures and chamber mode');
  }
  const {secondsPerToolChange = u1Defaults.secondsPerToolChange} = settings;
  if (!Number.isFinite(secondsPerToolChange) || secondsPerToolChange < 0) {
    throw new Error('Check Snapmaker U1 tool change time');
  }
  return {...settings, secondsPerToolChange};
}

export const u1Templates = {
  startGcode: `PRINT_START
DEFECT_DETECTION_START
SET_PRINT_STATS_INFO TOTAL_LAYER={total_layers} CURRENT_LAYER=0
TIMELAPSE_START
M140 S{bed_temperature}
M104 T{initial_tool} S140
M204 S10000
{purifier_command}
G28 X Y
DEFECT_DETECT_NOODLE_FIRST
T{initial_tool}
G90
DEFECT_DETECTION_DETECT_BED
SM_PRINT_CHECK_SWITCH_EXTRUDER
SM_PRINT_EXTRUDER_PREHEAT EXTRUDER=1 TEMP=140
SM_PRINT_AUTO_FEED EXTRUDER=0
SM_PRINT_FLOW_CALIBRATE EXTRUDER=0
SM_PRINT_EXTRUDER_PREHEAT EXTRUDER=2 TEMP=140
SM_PRINT_AUTO_FEED EXTRUDER=1
SM_PRINT_FLOW_CALIBRATE EXTRUDER=1
SM_PRINT_EXTRUDER_PREHEAT EXTRUDER=3 TEMP=140
SM_PRINT_AUTO_FEED EXTRUDER=2
SM_PRINT_FLOW_CALIBRATE EXTRUDER=2
SM_PRINT_AUTO_FEED EXTRUDER=3
SM_PRINT_FLOW_CALIBRATE EXTRUDER=3
M104 S0 T0 A0
M104 S0 T1 A0
M104 S0 T2 A0
M104 S0 T3 A0
M104 T{initial_tool} S{initial_temperature}
T{initial_tool}
M109 T{initial_tool} S{initial_temperature}
SM_PRINT_PREEXTRUDE_FILAMENT INDEX={initial_tool}
M104 T{initial_tool} S{clean_temperature}
T{initial_tool}
M106 S255
M106 P2 S0
MOVE_TO_DISCARD_FILAMENT_POSITION
M109 T{initial_tool} S{clean_temperature}
ROUGHLY_CLEAN_NOZZLE_WITH_DISCARD
MOVE_TO_XY_IDLE_POSITION_EXTRUDER
M107
G28 Z I140 J140
M107
DETECT_BED_PLATE
M106 S255
G90
G0 Z5 F10000
MOVE_TO_DISCARD_FILAMENT_POSITION
M109 S{deep_clean_temperature}
ROUGHLY_CLEAN_NOZZLE
MOVE_TO_XY_IDLE_POSITION_EXTRUDER
FINELY_CLEAN_NOZZLE_STAGE_1
M104 S{clean_temperature}
G0 Z5 F10000
MOVE_TO_DISCARD_FILAMENT_POSITION
ROUGHLY_CLEAN_NOZZLE
MOVE_TO_XY_IDLE_POSITION_EXTRUDER
FINELY_CLEAN_NOZZLE_STAGE_2
M106 S255
M109 S{clean_temperature}
M190 S{bed_temperature}
M107 P2
G90
G0 Z5 F10000
WAIT_CHAMBER_TEMP TIMEOUT=180
M107
G28 Z{home_offset}
M107
BED_MESH_CALIBRATE PROBE_COUNT=11,11{mesh_offset}
G90
G1 Z1.5
G0 X85 Y1 Z2 F18000
M109 S{initial_temperature}
G1 Z0.2
M83
G1 X185 E15 F360
G1 Z1.5
G90
M106 S0`,
  toolChangeGcode: `; Change Tool{from_tool} -> Tool{to_tool} (layer {current_layer})
G1 E-1.5 F1800
M104 S{standby_temperature} T{from_tool}
G91
G1 Z1.5 F600
G90
G1 F21000
M109 S{next_temperature} T{to_tool}
M400
T{to_tool}
SM_PRINT_PREEXTRUDE_FILAMENT INDEX={to_tool}
G90
M104 S{next_temperature} T{to_tool}`,
  endGcode: `; layer {last_layer}
; max_layer_z {print_max_z}
; print_sequence by layer
PRINT_END
TIMELAPSE_STOP
M73 P100 R0`,
};

const purifierSettings = [
  'MODE=3 DESIRE_TEMP=45 FAN_SPEED=0.6 DELAY_OFF=600',
  'MODE=1 DESIRE_TEMP=45 ALARM_TEMP=51 FAN_SPEED=0.6 DELAY_OFF=0',
  'MODE=1 DESIRE_TEMP=42 ALARM_TEMP=48 FAN_SPEED=0.6 DELAY_OFF=0',
];

export function u1JobValues(instances, settings) {
  validateU1Settings(settings);
  let total = 0;
  for (const {paths} of instances) {
    let previousZ = null;
    for (const {tool, points} of paths) {
      if (!/^[0-3]$/.test(tool)) throw new Error('Snapmaker U1 requires output tools T0 through T3');
      const z = points[0][2];
      if (previousZ !== z) total++;
      previousZ = z;
    }
  }
  const initial = instances[0].paths[0].tool;
  const temperature = settings.nozzleTemperatures[initial];
  return {
    initial_tool: initial, initial_temperature: temperature, clean_temperature: temperature - 90,
    deep_clean_temperature: temperature - 50, total_layers: total, last_layer: total - 1,
    purifier_command: 'SET_PURIFIER_MODE ' + purifierSettings[settings.chamberMode],
    home_offset: ['High Temp Plate', 'Graphic Effect Plate'].includes(settings.bedType) ? ' Z_OFFSET -0.07' : '',
    mesh_offset: ['Smooth PEI Plate', 'Graphic Effect Plate'].includes(settings.bedType) ? ' Z_OFFSET=-0.07' : '',
    standby_temperature: settings.standbyTemperature,
  };
}

const heatingRateCelsiusPerSecond = 5.5;

export function u1PreheatCommands(instances, settings) {
  const commands = new Map();
  const usedTools = new Set();
  let runStart;
  for (const {paths} of instances) {
    for (const path of paths) {
      if (runStart?.tool === path.tool) continue;
      if (runStart) {
        const target = settings.nozzleTemperatures[path.tool];
        const from = usedTools.has(path.tool) ? settings.standbyTemperature : 25;
        const seconds = Math.ceil(Math.max(0, target - from) / heatingRateCelsiusPerSecond);
        commands.set(runStart, `M104 S${target} T${path.tool} ; preheat T${path.tool} time: ${seconds}s`);
      }
      runStart = path;
      usedTools.add(path.tool);
    }
  }
  return commands;
}

export function u1LayerCommands(total, current) {
  return [';BEFORE_LAYER_CHANGE', 'G92 E0', ';AFTER_LAYER_CHANGE',
    `SET_PRINT_STATS_INFO TOTAL_LAYER=${total} CURRENT_LAYER=${current}`];
}

// The desktop transport performs HTTP outside the webview (no LAN CORS setup).
export async function sendU1Job(job, post, report) {
  const {address, port, filename, content, tools} = job;
  const request = (path, fields) => post({address, port, path, fields});
  let stage = 'アップロード';
  try {
    const upload = await request('/server/files/upload', {file:content, filename, root:'gcodes', print:'false'});
    const uploadedName = upload?.item?.path;
    if (!uploadedName) throw new Error('アップロード名を取得できませんでした');
    stage = 'ツール設定';
    for (const tool of tools) {
      await request('/printer/gcode/script', {script:`SET_PRINT_EXTRUDER_MAP CONFIG_EXTRUDER=${tool} MAP_EXTRUDER=${tool}`});
    }
    await request('/printer/gcode/script', {script:`SET_PRINT_USED_EXTRUDERS EXTRUDERS=${tools.join(',')}`});
    stage = '印刷開始';
    await request('/printer/print/start', {filename:uploadedName});
    report('U1 が印刷開始を受け付けました');
    return true;
  } catch (error) {
    const failure = stage === '印刷開始' ? '印刷開始を確認できませんでした' : stage + 'に失敗しました';
    report(`${failure}（${address}:${port}） ${error?.message || String(error)}`);
    return false;
  }
}
