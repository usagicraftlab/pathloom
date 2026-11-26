import {operationSpec, printOutputNodes} from '../cad-pipeline.js';
import {isFaceSketchOperation} from '../face-sketch.js';
import {moveComponents} from './component-groups.js';

export function outlineComponents(d) {
  return [
    ...d.inputs.map(input => ({
      id:'input:' + input.id, name:input.name,
      kind:['number', 'list'].includes(input.type) ? '数値入力' :
        input.type === 'point' && !input.cadBinding ? '手操作' : '形状入力',
    })),
    ...d.steps.map(step => {
      const spec = operationSpec(d, step);
      const kind = isFaceSketchOperation(step.operation) ? '手操作' :
        Object.values(spec.params).includes('number') ? '数値パラメーター付き工程' : 'その他の工程';
      return {id:step.id, name:step.label || spec.label, kind};
    }),
    ...printOutputNodes(d).map(output => ({id:'$output:' + output.id, canvasId:output.nodeId, name:output.name, kind:'印刷出力'})),
  ];
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function nameForm(name, action, submit) {
  const form = element('form'), input = element('input'), button = element('button', action);
  input.value = name;
  input.placeholder = 'グループ名';
  input.setAttribute('aria-label', name ? '新しい名前' : 'グループ名');
  input.required = true;
  form.append(input, button);
  form.onsubmit = event => {
    event.preventDefault();
    const value = input.value.trim();
    if (value) submit(value);
  };
  return form;
}

export function createComponentOutliner(getDefinition, getSelection, apply) {
  const panel = element('details'), tree = element('div');
  panel.className = 'component-outliner';
  panel.append(element('summary', 'コンポーネントのグループ'), tree);
  function selectionChanged() {
    const count = getSelection().size;
    for (const button of tree.querySelectorAll('[data-move-selection]')) {
      button.disabled = !count;
      button.textContent = count ? '選択した ' + count + ' 件をここへ移動' : '選択をここへ移動';
    }
  }
  function render() {
    const d = getDefinition(), groups = d.editor?.componentGroups || [];
    const entries = outlineComponents(d);
    const selectedIds = () => entries.filter(row => getSelection().has(row.canvasId || row.id)).map(row => row.id);
    const closed = new Set([...tree.querySelectorAll('details:not([open])')].map(folder => folder.dataset.group));
    tree.replaceChildren(nameForm('', '作成', name => {
      const id = crypto.randomUUID();
      apply([...groups, {id, name, members:[]}]);
    }));
    const membership = new Map(groups.flatMap(group => group.members.map(id => [id, group.id])));
    const folders = [...groups, {id:'', name:'未所属'}];
    const names = new Set(), duplicates = new Set();
    for (const folder of folders) {
      if (names.has(folder.name)) duplicates.add(folder.name);
      names.add(folder.name);
    }
    const folderNames = folders.map((folder, index) => duplicates.has(folder.name)
      ? folder.name + ' (' + (index + 1) + ')' : folder.name);
    for (const [index, group] of folders.entries()) {
      const folder = element('details'), header = element('summary', folderNames[index]);
      folder.dataset.group = group.id;
      folder.open = !closed.has(group.id);
      folder.append(header);
      if (group.id) {
        const controls = nameForm(group.name, '改名', name =>
          apply(groups.map(item => item.id === group.id ? {...item, name} : item)));
        const remove = element('button', 'グループを削除');
        remove.type = 'button';
        remove.onclick = () => apply(groups.filter(item => item.id !== group.id));
        controls.append(remove);
        folder.append(controls);
      }
      const move = element('button');
      move.type = 'button';
      move.dataset.moveSelection = '';
      move.onclick = () => apply(moveComponents(groups, selectedIds(), group.id));
      folder.append(move);
      const members = entries.filter(row => (membership.get(row.id) || '') === group.id);
      for (const kind of new Set(members.map(row => row.kind))) {
        const section = element('fieldset');
        section.append(element('legend', kind));
        for (const row of members.filter(item => item.kind === kind)) {
          const label = element('label'), select = element('select');
          const duplicate = entries.some(other => other.id !== row.id && other.name === row.name);
          label.append(element('span', duplicate ? row.name + ' · ' + row.id : row.name), select);
          select.setAttribute('aria-label', row.name + ' の移動先');
          for (const [index, target] of folders.entries()) {
            select.add(new Option(folderNames[index], target.id));
          }
          select.value = group.id;
          select.onchange = () => apply(moveComponents(groups, [row.id], select.value));
          section.append(label);
        }
        folder.append(section);
      }
      tree.append(folder);
    }
    selectionChanged();
  }
  // Keep large graphs cheap to pan and edit while the outliner is folded.
  panel.ontoggle = () => { if (panel.open) render(); };
  return {panel, selectionChanged, refresh() { if (panel.open) render(); }};
}
