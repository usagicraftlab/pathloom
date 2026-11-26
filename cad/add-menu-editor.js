import {categoryOf, editMenuLayout, menuLayoutKey, readMenuLayout} from './add-menu-layout.js';

export function openMenuEditor(host, groups, items, done) {
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  function render(selectedCategory, selectedItem) {
    const serialized = localStorage.getItem(menuLayoutKey);
    const layout = readMenuLayout(serialized, groups);
    const panel = document.createElement('div');
    panel.className = 'add-menu-editor';
    const title = document.createElement('strong');
    title.textContent = 'Edit categories';
    panel.append(title);
    function field(label, control) {
      const wrapper = document.createElement('label');
      control.setAttribute('aria-label', label);
      wrapper.append(label, control);
      panel.append(wrapper);
      return control;
    }
    function select(label, options, value) {
      const control = document.createElement('select');
      for (const {id, name} of options) control.add(new Option(name, id));
      if (options.some(row => row.id === value)) control.value = value;
      return field(label, control);
    }
    function button(label, click) {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label;
      control.addEventListener('click', click);
      panel.append(control);
      return control;
    }
    function save(action, focusCategory = category.value) {
      try {
        if (localStorage.getItem(menuLayoutKey) !== serialized) {
          render();
          throw new Error('Menu changed in another window. Review your edit and try again.');
        }
        const next = editMenuLayout(layout, action);
        localStorage.setItem(menuLayoutKey, JSON.stringify(next));
        error.textContent = '';
        render(focusCategory, component.value);
      } catch (cause) { error.textContent = cause.message; }
    }
    const category = select('Category', layout.categories, selectedCategory);
    const name = field('Category name', document.createElement('input'));
    name.maxLength = 80;
    name.value = category.selectedOptions[0]?.text ?? '';
    category.onchange = () => render(category.value, component.value);
    button('Create category', () => {
      const id = 'custom:' + crypto.randomUUID();
      save({type: 'create', id, name: name.value}, id);
    });
    button('Rename category', () => save({type: 'rename', id: category.value, name: name.value})).disabled = !category.value;
    const destinations = [{id: '', name: 'Add Component (root)'}, ...layout.categories];
    const replacement = select('Move contents on deletion to', destinations.filter(row => row.id !== category.value));
    button('Delete category', () => save({type: 'delete', id: category.value, destination: replacement.value}, replacement.value)).disabled = !category.value;
    const component = select('Component', items, selectedItem);
    const destination = select('Destination category', destinations);
    const updateDestination = () => {
      const item = items.find(row => row.id === component.value);
      if (item) destination.value = categoryOf(layout, item);
    };
    component.onchange = updateDestination;
    updateDestination();
    button('Move component', () => save({type: 'move', id: component.value, destination: destination.value})).disabled = !items.length;
    button('Done', done);
    panel.append(error);
    host.replaceChildren(panel);
    category.focus();
  }
  render();
}
