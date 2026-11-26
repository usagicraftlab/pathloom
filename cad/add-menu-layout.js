// Groups imported later use the same default category as the original catalogue.
const sourceId = name => 'group:' + name;
export const menuLayoutKey = 'pathloom-add-menu-layout-v1';

export function readMenuLayout(serialized, groups) {
  const state = serialized === null ? {categories: [], defaults: {}, members: {}} : JSON.parse(serialized);
  if (!Array.isArray(state?.categories) || !isMap(state.defaults) || !isMap(state.members))
    throw new Error('Invalid saved menu layout');
  const ids = new Set(['']);
  for (const category of state.categories) {
    if (typeof category.id !== 'string' || ids.has(category.id) || typeof category.name !== 'string' || !category.name.trim())
      throw new Error('Invalid saved category');
    ids.add(category.id);
  }
  if (![...Object.values(state.defaults), ...Object.values(state.members)].every(id => ids.has(id)))
    throw new Error('Invalid saved category reference');
  for (const name of groups) {
    const key = sourceId(name);
    if (Object.hasOwn(state.defaults, key)) continue;
    const existing = state.categories.find(category => category.name === name);
    if (!existing) state.categories.push({id: key, name});
    state.defaults[key] = existing?.id ?? key;
  }
  return state;
}

function isMap(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function categoryOf(state, item) {
  return state.members[item.id] ?? (item.group == null ? '' : state.defaults[sourceId(item.group)] ?? '');
}

export function editMenuLayout(state, action) {
  const next = structuredClone(state);
  const {type, id, destination} = action;
  const category = next.categories.find(row => row.id === id);
  if (type === 'create' || type === 'rename') {
    const name = action.name.trim();
    if (!name || name.length > 80) throw new Error('Enter a category name (1–80 characters)');
    if (next.categories.some(row => row.id !== id && row.name === name)) throw new Error('Category name already in use');
    if (type === 'create' && !category) next.categories.push({id, name});
    else if (type === 'rename' && category) category.name = name;
    else throw new Error('Invalid category');
  } else {
    if (destination !== '' && !next.categories.some(row => row.id === destination))
      throw new Error('Choose a destination');
    if (type === 'move') next.members[id] = destination;
    else if (type === 'delete' && category && destination !== id) {
      next.categories = next.categories.filter(row => row.id !== id);
      for (const mapping of [next.defaults, next.members])
        for (const key of Object.keys(mapping)) if (mapping[key] === id) mapping[key] = destination;
    } else throw new Error('Invalid category edit');
  }
  return next;
}
