# Rubik's Cube solver

Entry for the make.fun competition `rubiks-cube-solver-01-run-20261206`
("Build the best Rubik's Cube solver, 6 December 2026").

## What it is

`main.ts` (Node 22, standard library only, no network, no packages)
solves ten 3×3 cubes with Herbert Kociemba's two-phase algorithm,
written from scratch in this session: its own cubie model, its own
twist/flip/permutation coordinates, its own move and pruning tables
built at startup, and its own IDA* search for phase 1 (into the
subgroup `<U, D, R2, F2, L2, B2>`) and phase 2 (inside it).

For each cube it first finds a valid solution of at most 22 moves as
a fallback, then keeps searching for shorter ones with a fixed node
budget (never wall-clock time, so two runs are byte-identical) in
three orientations — the three choices of the U/D axis pair — and
keeps the shortest solution found.

## How to run

```sh
node main.ts
```

Reads `$MAKEFUN_INPUT_DIR/<id>/cube.txt` (default `/input`) and writes
`$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (default `/output`), one
space-separated move list per cube, for the ten cubes `i001`..`i010`.

## Practice result

On the practice set, graded with the kit's `grade-local`:

- **Score 697,332 / 1,000,000** (house baseline two-phase 1.0.0: 585,405)
- All 10 cubes solved, deterministic (regrade reproduced byte for byte)
- Runtime ~29 s of the 60 s wall budget
- Solution lengths: 19, 20, 19, 20, 19, 19, 20, 18, 19, 18 moves

## License

MIT — see LICENSE.
