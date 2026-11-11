import {migrateDefinition,geometryDefinition} from '../../cad-pipeline.js';

export function linkCurveInputs(definition){
  for(const input of definition.inputs??[]){
    if(input.type==='curve'&&!input.cadBinding){
      input.cadBinding={
        id:`test-binding-${input.id}`,
        status:'ready',
        assetHash:`test-asset-${input.id}`,
        sampling:{toleranceMm:.1}
      };
    }
  }
  return definition;
}

export function cadLinkedDefinition(definition){
  return linkCurveInputs(migrateDefinition(definition));
}

export function cadLinkedGeometryDefinition(definition){
  return geometryDefinition(cadLinkedDefinition(definition));
}
