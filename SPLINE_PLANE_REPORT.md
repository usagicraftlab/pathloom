# Spline default-plane implementation report

## Changes by file

- `face-sketch.js`
  - Updated the Spline description to advertise XY, YZ, XZ, and planar STEP-face selection.
  - Made Spline execution resolve either a default workplane or a STEP-face plane through `sketchPlane`.
  - Changed the invalid-plane error to `Spline needs a valid sketch plane`.
  - Made workplane Spline results return `plane` and `controlPoints` without `faceIndex` or `inputId`, while preserving the existing STEP-face result shape.
  - Allowed both face-sketch operations in workplane validation while retaining plane-name, source, point-count, and coordinate validation.
- `cad-input-ui.js`
  - Allowed `setWorkplaneSketch` for both Polyline and Spline and generalized its invalid-selection error.
  - Left `closeFaceSketch` Polyline-only.
- `cad-pipeline.js`
  - Generalized both workplane flags from Polyline-only to any face-sketch operation with a valid default plane.
  - Workplane Splines therefore bypass the upstream-surface requirement during validation and are not skipped as waiting for a source during execution.
- `face-sketch-ui.js`
  - Added XY/YZ/XZ settings buttons, choose-phase plate status, plate drawing, and plate raycast selection for Spline through the same paths used by Polyline.
  - Preserved STEP-face hit priority because plate picking still runs only when there is no mesh hit.
  - Restricted near-first-point auto-close behavior and its Polyline completion message to Polyline in both workplane and STEP-face point placement. Spline instead appends the point normally.
- `tests/face-sketch.test.mjs`
  - Added three tests covering workplane Spline validation, direct workplane sampling/result metadata, and pipeline generation without an upstream source/waiting warning.
- `desktop-dist/`
  - Regenerated the desktop assets after the source tests passed.

## Test results

Final `npm test` result:

- 270 tests
- 270 passed
- 0 failed, skipped, cancelled, or todo

The baseline was 267 tests. The three added tests are:

1. `Spline workplane sketches validate known planes and reject unknown planes`
2. `Spline can be sampled on a default plane without a STEP input`
3. `pipeline generates a workplane Spline without waiting for a source`

## Desktop distribution verification

Ran `npm run desktop:prepare` after the full suite passed. Verified byte-for-byte equality with `cmp -s` for:

- `face-sketch.js` and `desktop-dist/face-sketch.js`
- `cad-input-ui.js` and `desktop-dist/cad-input-ui.js`
- `cad-pipeline.js` and `desktop-dist/cad-pipeline.js`
- `face-sketch-ui.js` and `desktop-dist/face-sketch-ui.js`

All four comparisons succeeded. `tauri build` was not run, as required.

## Discrepancies and judgment calls

- No implementation discrepancy with the brief was found.
- The pipeline fixture inherited two unrelated legacy warnings (`Stack / loft` and `Twist / scale`) from `geometryDefinition(DEFAULT_DEFINITION)`. The new pipeline test therefore asserts specifically that Spline is not reported as waiting, and also verifies that the Spline path is generated with the expected plane metadata, control-point count, and XY-plane coordinates.
- The pre-existing untracked files `TEST_FIX_BRIEF.md` and `face-sketch-ui.js.backup` were left untouched.
