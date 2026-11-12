# Spline auto-close report

## Changes by file

- `cad-input-ui.js`
  - Generalized `closeFaceSketch(stepId)` from `face-polyline` only to every operation accepted by `isFaceSketchOperation`, so both Polyline and Spline set `step.params.closed = true` and trigger the normal change/refresh flow.
- `face-sketch-ui.js`
  - Generalized the auto-close gate in both point-placement paths (default workplane and STEP face) to `isFaceSketchOperation(step?.operation)`.
  - Kept the existing 2.5 mm threshold and minimum of three placed points unchanged.
  - Made the completion status use the active operation label, producing `閉じたSplineとして終了しました` for Spline and retaining `閉じたPolylineとして終了しました` for Polyline.
- `tests/face-sketch.test.mjs`
  - Added `closed workplane Spline samples to a closed curve`, which executes a three-control-point XY workplane Spline with `params.closed = true` and verifies that the first and last sampled points are equal.
  - Did not duplicate STEP-face closed-Spline execution coverage: `tests/step-component.test.mjs` already contains `Spline samples smooth face-local control points and supports a closed curve`, including the same first-point/last-point closure assertion after setting `params.closed = true`.
- `desktop-dist/`
  - Regenerated with `npm run desktop:prepare` after the full test suite passed.

## Test results

- Focused test: `node --test tests/face-sketch.test.mjs`
  - 9 tests passed, 0 failed.
- Full suite: `npm test`
  - 271 tests passed, 0 failed, 0 skipped, 0 cancelled.
  - The count increased from the 270-test baseline by the new closed workplane Spline test.

## Desktop distribution verification

- `cmp -s cad-input-ui.js desktop-dist/cad-input-ui.js`: byte-identical.
- `cmp -s face-sketch-ui.js desktop-dist/face-sketch-ui.js`: byte-identical.
- `tauri build` was not run, as required.

## Judgment calls

- `closeFaceSketch` is a closure inside the DOM-heavy `initInputUi` setup and is not directly exported to the Node test harness. I therefore covered the requested execution behavior at the face-sketch execution level and retained the existing pipeline-level STEP-face Spline closure test instead of adding a browser/DOM shim solely to reach the nested UI method.
- The actual code structure matched the brief; no contradictory implementation detail required deviation.
