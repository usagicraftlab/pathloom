// Members use graph node IDs, except outputs, which keep their persistent
// object ID even when deletion promotes an output to the primary canvas node.
export function reconcileComponentGroups(definition, outputs) {
  const groups = definition.editor?.componentGroups;
  if (groups === undefined) return;
  if (!Array.isArray(groups)) throw new Error('Invalid component groups');
  const nodes = new Set([
    ...definition.inputs.map(input => 'input:' + input.id),
    ...definition.steps.map(step => step.id),
    ...outputs.map(output => '$output:' + output.id),
  ]);
  const ids = new Set(), assigned = new Set();
  for (const group of groups) {
    if (!group || typeof group.id !== 'string' || !group.id || ids.has(group.id) ||
        typeof group.name !== 'string' || !group.name.trim() || !Array.isArray(group.members))
      throw new Error('Invalid component group');
    ids.add(group.id);
    group.members = group.members.filter(member => {
      if (typeof member !== 'string' || assigned.has(member)) throw new Error('Invalid component membership');
      assigned.add(member);
      return nodes.has(member);
    });
  }
}

export function moveComponents(groups, members, destination) {
  const moving = new Set(members);
  if (destination && !groups.some(group => group.id === destination)) throw new Error('Unknown group');
  return groups.map(group => {
    const kept = group.members.filter(id => !moving.has(id));
    return {...group, members:group.id === destination ? [...kept, ...moving] : kept};
  });
}
