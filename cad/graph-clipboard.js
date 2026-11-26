import {appendPrintOutput, OPERATIONS, isCurveType, operationSpec, printOutputNodes, recipeFingerprint, resolveValue, uniqueId} from '../cad-pipeline.js';

// Store only the selected subgraph. Normalize references while the source
// definition (including legacy bare curve IDs) is still available.
export function copyGraphSelection(d, selection, positions) {
  const selectedSteps = d.steps.filter(step => selection.has(step.id));
  // Scalar/list parameter links share a registry input with no canvas node.
  const references = new Map();
  for (const step of selectedSteps) {
    for (const param of Object.values(step.params)) {
      if (param?.input) references.set(param.input, (references.get(param.input) || 0) + 1);
    }
  }
  const inputs = d.inputs.filter(input => selection.has('input:' + input.id) ||
    (['number','list'].includes(input.type) && !input.printSetting && references.get(input.id) > 1));
  const copiedInputs = new Set(inputs.map(input => input.id));
  if (inputs.some(input => input.cadBinding || input.liveSource)) {
    throw new Error('CAD・Rhino 連携入力は複製できません。連携入力を選択から外してください。');
  }
  const steps = selectedSteps.map(original => {
    const step = structuredClone(original);
    const spec = operationSpec(d, original);
    if (step.source && !selection.has(step.source)) {
      if (OPERATIONS[step.operation]?.returns === 'same' && isCurveType(spec.returns)) step.pendingSourceType = spec.returns;
      delete step.source;
      if (step.sketch?.inputId) step.sketch = {points:step.sketch.points};
      step.pendingInputs = true;
    }
    if (step.sources) {
      step.sources = step.sources.filter(id => selection.has(id));
      if (step.sources.length !== original.sources.length) step.pendingInputs = true;
    }
    for (const [key, value] of Object.entries(step.params)) {
      if (spec.params[key] === 'curves') {
        const refs = value.map(id => id.startsWith('step:') ? id.slice(5)
          : d.inputs.some(input => input.id === id) ? 'input:' + id : id);
        step.params[key] = refs.filter(id => selection.has(id));
        if (step.params[key].length !== refs.length) step.pendingInputs = true;
      } else if (value?.input && !copiedInputs.has(value.input)) {
        step.params[key] = structuredClone(resolveValue(d, value));
      }
    }
    return {step, curveSlots:Object.keys(spec.params).filter(key => spec.params[key] === 'curves')};
  });
  const outputs = printOutputNodes(d).filter(output => selection.has(output.nodeId));
  if (!inputs.length && !steps.length && !outputs.length) return null;
  const registry = {};
  for (const [key, prefix] of [['recipes','recipe:'], ['programs','program:']]) {
    registry[key] = (d[key] || []).filter(entry => steps.some(({step}) =>
      step.operation === prefix + entry.id && step.version === entry.version));
  }
  return structuredClone({inputs, steps, outputs, registry,
    parameterModes:d.editor?.parameterModes?.filter(item => selection.has(item.node)),
    positions:Object.fromEntries(Object.entries(positions).filter(([id]) => selection.has(id)))});
}

export function pasteGraphSelection(definition, fragment, editor, offset) {
  const d = structuredClone(definition), ids = new Map();
  for (const [key, entries] of Object.entries(fragment.registry)) {
    for (const entry of entries) {
      const existing = d[key]?.find(item => item.id === entry.id && item.version === entry.version);
      if (existing && recipeFingerprint(existing) !== recipeFingerprint(entry)) {
        throw new Error('同じ ID・バージョンに異なるコンポーネント定義があります。');
      }
      if (!existing) (d[key] ??= []).push(structuredClone(entry));
    }
  }
  // Legacy curve references may be bare IDs, so avoid both namespaces.
  const usedIds = [...d.inputs, ...d.steps].map(item => item.id);
  for (const input of fragment.inputs) {
    const id = uniqueId(input.type, usedIds);
    usedIds.push(id);
    ids.set('input:' + input.id, 'input:' + id);
    d.inputs.push({...structuredClone(input), id});
  }
  for (const entry of fragment.steps) {
    const step = structuredClone(entry.step);
    const id = uniqueId('component', usedIds);
    usedIds.push(id);
    ids.set(step.id, id);
    step.id = id;
    if (step.source) step.source = ids.get(step.source);
    if (step.sources) step.sources = step.sources.map(source => ids.get(source));
    if (step.sketch?.inputId) step.sketch.inputId = step.source.slice(6);
    for (const slot of entry.curveSlots) {
      step.params[slot] = step.params[slot].map(ref => ref.startsWith('input:')
        ? ids.get(ref).slice(6) : 'step:' + ids.get(ref));
    }
    for (const value of Object.values(step.params)) {
      if (value?.input) value.input = ids.get('input:' + value.input).slice(6);
    }
    d.steps.push(step);
  }
  for (const output of fragment.outputs) {
    ids.set(output.nodeId, appendPrintOutput(d, {...output,
      source:ids.get(output.source) ?? null, toolSource:ids.get(output.toolSource)}));
  }
  d.editor = structuredClone({...d.editor,...editor});
  for (const item of fragment.parameterModes || []) {
    if (ids.has(item.node)) (d.editor.parameterModes ??= []).push({...item, node:ids.get(item.node)});
  }
  const selection = new Set();
  for (const [oldId, newId] of ids) {
    if (!Object.hasOwn(fragment.positions,oldId)) continue;
    selection.add(newId);
    const {x,y} = fragment.positions[oldId];
    d.editor.nodes[newId] = {x:x + offset, y:y + offset};
  }
  return {definition:d, selection};
}
