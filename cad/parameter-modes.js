// A missing choice preserves both entry points in existing projects.
export function parameterMode(definition, node, key) {
  return definition.editor?.parameterModes?.find(item => item.node === node && item.key === key)?.mode;
}

export function withParameterMode(definition, node, key, mode) {
  const editor = definition.editor || {nodes:{}};
  const other = (editor.parameterModes || []).filter(item => item.node !== node || item.key !== key);
  return {...editor, parameterModes:[...other, {node, key, mode}]};
}

export function isGeometryParameter(operation, key, type) {
  return type === 'curves' || type === 'point' && !(operation === 'scale-nu' && key === 'factors');
}

export function reconcileParameterModes(definition, specFor, isSketch) {
  const modes = definition.editor?.parameterModes;
  if (modes === undefined) return;
  if (!Array.isArray(modes)) throw new Error('Invalid parameter modes');
  const slots = new Map();
  for (const input of definition.inputs) {
    if (['point','surface'].includes(input.type)) slots.set('input:' + input.id, new Set(['value']));
  }
  for (const step of definition.steps) {
    const keys = Object.entries(specFor(definition, step).params)
      .filter(([key,type]) => isGeometryParameter(step.operation,key,type)).map(([key]) => key);
    if (isSketch(step.operation)) keys.push('sketch.points');
    slots.set(step.id, new Set(keys));
  }
  definition.editor.parameterModes = modes.filter(item => {
    if (!item || !['manual','numeric'].includes(item.mode)) throw new Error('Invalid parameter mode');
    return slots.get(item.node)?.delete(item.key);
  });
}
