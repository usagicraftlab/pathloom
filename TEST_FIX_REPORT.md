# Test Fix Report

## Final result

- Command: `npm test`
- Tests: 267
- Pass: 267
- Fail: 0
- Suspected production bugs left failing: none

## Test-only fixture support

- `tests/helpers/cad-linked-curves.mjs`: added helpers that migrate legacy definitions and attach valid, ready `cadBinding` metadata to Curve inputs. This gives affected tests the same local geometry through the supported CAD-linked Curve route without changing production behavior.

## Changes by test file

- `tests/cad.test.mjs`: rebuilt the migrated generator used by the project round-trip/preview-stage test as a CAD-linked Curve fixture.
- `tests/code-components.test.mjs`: rebuilt the shared geometry fixture and Library target fixtures through the CAD-linked Curve route; retained all code execution, serialization, preview, typing, and Library assertions.
- `tests/components.test.mjs`: rebuilt the shared migrated fixture as CAD-linked geometry. Cloned Curve inputs inherit their valid CAD bindings, preserving primitive, boolean, join, divide, and evaluation assertions.
- `tests/free-curve-preview.test.mjs`: rebuilt the source geometry as CAD-linked before testing generated vertical, spatial, crossing, and invalid construction curves.
- `tests/geometry-stages.test.mjs`: rebuilt geometry and legacy-comparison fixtures as CAD-linked Curves. Updated the former exact legacy point comparison to compare the still-supported layer count, tool assignment, and layer heights because direct CAD-linked Curve stacking preserves the CAD polyline rather than applying the removed manual-Curve sampling path.
- `tests/graph-selection.test.mjs`: rebuilt the graph fixture as CAD-linked geometry while retaining deletion protection and atomicity assertions.
- `tests/graph.test.mjs`: rebuilt the graph fixture as CAD-linked geometry. Replaced the removed manual `newInput('curve')` setup with a second independently identified CAD-linked Curve cloned from the fixture; retained wiring, disconnect, merge, layout, and typed-input assertions.
- `tests/multiple-print-outputs.test.mjs`: rebuilt the shared geometry fixture as CAD-linked while retaining independent output naming, wiring, tools, intro, persistence, and AI patch assertions.
- `tests/open-print-output.test.mjs`: rebuilt the base geometry as CAD-linked and bound the additional open Curve fixture before testing endpoint preservation, reversal, and output validation.
- `tests/pipeline.test.mjs`: rebuilt ordinary geometry fixtures as CAD-linked Curves and replaced the removed manual Curve creation fixture with a distinct CAD-linked clone. Updated the v1 migration test to the intentional new specification: after migration/open validation, `section` is stripped, the referencing `sections` step is pending with no Curve references, output is empty, and the original v1 definition remains immutable.
- `tests/print-intro.test.mjs`: rebuilt generated-body fixtures as CAD-linked Curves while retaining intro ordering, tool, geometry, serialization, and collision assertions.
- `tests/recipes.test.mjs`: rebuilt recipe source and Library target fixtures as CAD-linked Curves while retaining expansion, reuse, upgrade, revision, and scoped-edit assertions.
- `tests/step-component.test.mjs`: rebuilt the background/default generator geometry as CAD-linked so the editable B-rep persistence test continues to verify its original 100-path output alongside STEP behavior.
- `tests/unified-curves.test.mjs`: rebuilt the base and open Curve fixtures through the CAD-linked route. Updated the removed-manual-input wording/expectation to assert that a CAD-linked Curve connects directly to Stack, while preserving public type, attributes, wiring, resampling, generated Curve, and Library assertions.

## Deleted tests

None.

## Suspected production bugs

None. Every baseline failure was resolved by rebuilding unsupported manual Curve fixtures or updating the v1 migration expectation to the confirmed specification.
