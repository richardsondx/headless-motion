# Walk reference set (SV-2)

External walk references for the self-verification loop. Built from the
CMU Graphics Lab Motion Capture Database: 17 trials whose CMU index
description is plain "walk", across subjects 7, 8, and 16.

- `manifest.json`: one entry per trial with its source URL, the URL the
  measurement was taken from, its licence, and its split.
- `numbers/<id>.json`: per-frame joint positions only, at 24 fps, in
  the capture's own length units. Neither CMU nor the BVH conversion
  states a metric scale, so this set claims none: every bar the loop
  derives from these references is a ratio, per the design. Source
  frame 0 is the converter's added T-pose and is excluded. The joint
  set is the SV-1 telemetry set
  (`src/rig/telemetry.mjs` REQUIRED_JOINTS), in 3D because the source is
  motion capture. Heels use the SV-1 foot convention, stated in each
  file.
- Splits: 12 `killtest` entries feed the SV-4 kill test. 5 `heldout`
  entries are reserved for the SV-5 rule gates and are never tuned on.

## Licence

CMU states on http://mocap.cs.cmu.edu/ that the dataset is "free for
all uses", free for research, and may be included in commercially-sold
products, but the data itself may not be resold, even in converted
form. This set keeps only extracted joint numbers and provenance, and
never redistributes the source files. BVH conversions are by Bruce
Hahne (cgspeed), mirrored at github.com/una-dinosauria/cmu-mocap.

Acknowledgement, as CMU requests: The data used in this project was
obtained from mocap.cs.cmu.edu. The database was created with funding
from NSF EIA-0196217.

## How it was measured, and what was deleted

`tools/measure-walk-refs.mjs` reads each BVH file, runs forward
kinematics, downsamples 120 fps to 24 fps, and writes the numbers
files. The downloaded BVH files were deleted right after measurement;
the test in `tests/character/refset.test.mjs` proves only numbers and
provenance remain in this folder, and that every numbers file matches
the hash in the manifest.

To rebuild: download the files listed as `measuredFromUrl` in the
manifest into a folder, run
`node tools/measure-walk-refs.mjs <folder>`, then delete the folder.
