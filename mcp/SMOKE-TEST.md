# Smoke test record

Server: headless-motion 0.1.0, via @modelcontextprotocol/sdk client over stdio.
Run on: 2026-12-08T03:05:50.468Z (wall clock of the test harness, not the engine).

## tools/list

- list_characters: List characters
- render_character: Render a character
- run_checks: Run drawing checks
- list_library: List library assets
- render_scene: Render a scene poster frame

## tools/call list_characters (8 ms)

Arguments:

```json
{}
```

Result:

```json
{
  "characters": [
    {
      "name": "pip",
      "family": "milo",
      "clothing": "vest",
      "age": "young",
      "markings": "spots",
      "identityHash": "4e9248a2ddbce381b5b0978c6b3ff5c270a57f038b1dd4d87a7aee7e2b6ae565",
      "spec": "name=pip family=milo head=1.85 trunk=1.38 limb=0.25 tail=0.78 muzzle=0.90 ear=triangle fur=#2f6fd0 belly=#dff1ff outline=#10233f nose=#e88a7a accent=#ffd23f clothing=vest age=young markings=spots"
    },
    {
      "name": "bruno",
      "family": "heavy",
      "clothing": "overalls",
      "age": "adult",
      "markings": "patches",
      "identityHash": "715b97feb5608e5fb4840256055193c55db918bada730bdb8c316d34d9eece91",
      "spec": "name=bruno family=heavy head=1.60 trunk=1.41 limb=0.23 tail=0.60 muzzle=1.42 ear=round fur=#7a4a21 belly=#f3dfba outline=#2a1808 nose=#c96f5a accent=#3f7a3a clothing=overalls age=adult markings=patches"
    },
    {
      "name": "fern",
      "family": "milo",
      "clothing": "scarf",
      "age": "elder",
      "markings": "stripes",
      "identityHash": "31581b0104f921b1bc33f7f5ed3b9e900473a42d709f6933f33b1310c6fb7c9d",
      "spec": "name=fern family=milo head=1.52 trunk=1.66 limb=0.32 tail=1.04 muzzle=1.10 ear=triangle fur=#7b4fd0 belly=#e9defc outline=#241243 nose=#f0a0b8 accent=#2ec4b6 clothing=scarf age=elder markings=stripes"
    }
  ],
  "families": {
    "milo": {
      "headRatio": {
        "def": 1.7,
        "min": 1.5,
        "max": 1.9
      },
      "trunkAspect": {
        "def": 1.52,
        "min": 1.3,
        "max": 1.7
      },
      "limbToTrunk": {
        "def": 0.28,
        "min": 0.24,
        "max": 0.32
      },
      "tailToTrunk": {
        "def": 0.875,
        "min": 0.7,
        "max": 1.05
      },
      "muzzleLength": {
        "def": 1,
        "min": 0.85,
        "max": 1.15
      },
      "earShapes": [
        "triangle"
      ]
    },
    "heavy": {
      "headRatio": {
        "def": 1.55,
        "min": 1.5,
        "max": 1.65
      },
      "trunkAspect": {
        "def": 1.32,
        "min": 1.3,
        "max": 1.42
      },
      "limbToTrunk": {
        "def": 0.22,
        "min": 0.19,
        "max": 0.25
      },
      "tailToTrunk": {
        "def": 0.7,
        "min": 0.55,
        "max": 0.85
      },
      "muzzleLength": {
        "def": 1.3,
        "min": 1.15,
        "max": 1.45
      },
      "earShapes": [
        "round"
      ]
    }
  },
  "poses": [
    "stand",
    "walk",
    "hop",
    "sit",
    "sleepy",
    "wave",
    "reach",
    "carry",
    "run"
  ],
  "expressions": [
    "neutral",
    "happy",
    "surprised",
    "sleepy",
    "sad",
    "angry",
    "scared",
    "thinking",
    "proud",
    "embarrassed"
  ]
}
```

Fixture characters: pip, bruno, fern. Poses: stand, walk, hop, sit, sleepy, wave, reach, carry, run. Expressions: neutral, happy, surprised, sleepy, sad, angry, scared, thinking, proud, embarrassed.

## tools/call render_character (15 ms)

Arguments:

```json
{"name":"pip","pose":"walk","expression":"happy"}
```

Result:

```json
{
  "name": "pip",
  "identityHash": "4e9248a2ddbce381b5b0978c6b3ff5c270a57f038b1dd4d87a7aee7e2b6ae565",
  "pose": "walk",
  "bbox": {
    "x": -156,
    "y": -431,
    "w": 263,
    "h": 441
  },
  "svgFile": "/home/hatch/workspace/headless-motion-mcp-build/repo/mcp/out/pip-walk.svg",
  "svgBytes": 12121,
  "svg": "<12121 bytes of SVG markup, omitted from this record; full markup is in the tool result and the file below>"
}
```

SVG file on disk: /home/hatch/workspace/headless-motion-mcp-build/repo/mcp/out/pip-walk.svg (12121 bytes). Identity hash: 4e9248a2ddbce381b5b0978c6b3ff5c270a57f038b1dd4d87a7aee7e2b6ae565.

## tools/call run_checks (118 ms)

Arguments:

```json
{"name":"pip"}
```

Result:

```json
{
  "name": "pip",
  "identityHash": "4e9248a2ddbce381b5b0978c6b3ff5c270a57f038b1dd4d87a7aee7e2b6ae565",
  "ok": false,
  "characterChecks": {
    "ok": true,
    "findings": []
  },
  "familyCheck": {
    "ok": false,
    "findings": [
      {
        "fault": "FAMILY_DISTINCT",
        "family": "milo/heavy",
        "detail": "trunkAspect differs by 0.060, bar 0.15"
      },
      {
        "fault": "FAMILY_DISTINCT",
        "family": "milo/heavy",
        "detail": "limbToTrunk differs by 0.030, bar 0.04"
      },
      {
        "fault": "FAMILY_DISTINCT",
        "family": "milo/heavy",
        "detail": "tailToTrunk differs by 0.080, bar 0.1"
      }
    ],
    "perFamily": {
      "milo": {
        "checkerPass": true,
        "dv1": 0,
        "dv2": 0,
        "dv3": 0,
        "dv4": 0
      },
      "heavy": {
        "checkerPass": true,
        "dv1": 0,
        "dv2": 0,
        "dv3": 0,
        "dv4": 0
      }
    }
  }
}
```

run_checks verdict for pip: ok=false, character findings=0, family findings=3.

## tools/call list_library (8 ms)

Arguments:

```json
{}
```

Result:

```json
{
  "locations": [
    {
      "id": "house-room",
      "name": "House room",
      "width": 854,
      "height": 480,
      "floorY": 392,
      "layers": 4,
      "palette": 8,
      "hash": "c0cc8f0b8f44d23968390cf5ad2965b404b9fc5cef27594c26ff1cc3dfb78223"
    },
    {
      "id": "house-exterior",
      "name": "House exterior",
      "width": 854,
      "height": 480,
      "floorY": 404,
      "layers": 4,
      "palette": 8,
      "hash": "ed92e8ba87f93e3675c3dad7fa32f4d520f27597c3c2f124dada87c3da66aec0"
    },
    {
      "id": "street",
      "name": "Street",
      "width": 854,
      "height": 480,
      "floorY": 398,
      "layers": 4,
      "palette": 8,
      "hash": "37d1b17184b894b3a0e8da47c9bc212b935c304248d9118466ae66e1a650d341"
    },
    {
      "id": "park",
      "name": "Park",
      "width": 854,
      "height": 480,
      "floorY": 388,
      "layers": 4,
      "palette": 8,
      "hash": "a80af1b8a10544994549f659fadfcdb96709b2fc93723641e7f2f0f3183b844d"
    },
    {
      "id": "classroom",
      "name": "Classroom",
      "width": 854,
      "height": 480,
      "floorY": 396,
      "layers": 4,
      "palette": 8,
      "hash": "390397c02f7b52ffd34905b4fd79ee465c5787e170c85ef97b2275a623dea331"
    },
    {
      "id": "shop",
      "name": "Shop",
      "width": 854,
      "height": 480,
      "floorY": 394,
      "layers": 4,
      "palette": 8,
      "hash": "eef588be405ccf1cdca275fbce714f2f310e9e72fe94099108746409e0215f06"
    }
  ],
  "props": [
    {
      "id": "ball",
      "name": "Ball",
      "size": {
        "w": 48,
        "h": 48
      },
      "grasp": {
        "x": 24,
        "y": 24
      },
      "paletteSlot": "primary",
      "hash": "ccc266b3844c67e35bcbe45cb349276675972928950c05829402bec3defca437"
    },
    {
      "id": "book",
      "name": "Book",
      "size": {
        "w": 56,
        "h": 40
      },
      "grasp": {
        "x": 28,
        "y": 8
      },
      "paletteSlot": "primary",
      "hash": "934ba7109df9285a2ba67e904cbea60afe04327090560df515f32edfa36e2af4"
    },
    {
      "id": "cup",
      "name": "Cup",
      "size": {
        "w": 40,
        "h": 40
      },
      "grasp": {
        "x": 36,
        "y": 20
      },
      "paletteSlot": "primary",
      "hash": "953a65a6e9190ccc4b178bd3889254d937133f6c2d6e5d57c133a2e8afef044d"
    },
    {
      "id": "bag",
      "name": "Shopping bag",
      "size": {
        "w": 44,
        "h": 48
      },
      "grasp": {
        "x": 22,
        "y": 6
      },
      "paletteSlot": "primary",
      "hash": "0166d655e9113cf43892a6ea24a3abede8e55b9caee576e6005dbe5522af63dc"
    },
    {
      "id": "backpack",
      "name": "Backpack",
      "size": {
        "w": 52,
        "h": 60
      },
      "grasp": {
        "x": 26,
        "y": 6
      },
      "paletteSlot": "primary",
      "hash": "5f04a1394641f7026fff66bd2c62f571efd79946df1840b9d387b5ae7d6a8082"
    },
    {
      "id": "alarm-clock",
      "name": "Alarm clock",
      "size": {
        "w": 48,
        "h": 48
      },
      "grasp": {
        "x": 24,
        "y": 5
      },
      "paletteSlot": "primary",
      "hash": "9bfaa772e2bc586e94149a315ed0055e7c1d40761e9af4f17da05008643701bc"
    },
    {
      "id": "bucket",
      "name": "Bucket",
      "size": {
        "w": 48,
        "h": 44
      },
      "grasp": {
        "x": 24,
        "y": 4
      },
      "paletteSlot": "primary",
      "hash": "2701f76230a750db0a8cb873a0f4749a17e449cfa197b8492649be42b016d3ec"
    },
    {
      "id": "shovel",
      "name": "Shovel",
      "size": {
        "w": 20,
        "h": 64
      },
      "grasp": {
        "x": 10,
        "y": 20
      },
      "paletteSlot": "primary",
      "hash": "933a1618b0ec12ae8a4b2416157682da14deb4448e69f0d5f1ecf3c80430f811"
    },
    {
      "id": "kite",
      "name": "Kite",
      "size": {
        "w": 52,
        "h": 64
      },
      "grasp": {
        "x": 26,
        "y": 58
      },
      "paletteSlot": "primary",
      "hash": "f63c21527347b1d26dd99f49109ae2b977a23a78e4dedd5854467531776a1f4c"
    },
    {
      "id": "umbrella",
      "name": "Umbrella",
      "size": {
        "w": 64,
        "h": 56
      },
      "grasp": {
        "x": 32,
        "y": 50
      },
      "paletteSlot": "primary",
      "hash": "87d796b88882d172f3edf765ca028e67210d5a0137708574069caaaaf7052413"
    },
    {
      "id": "key",
      "name": "Key",
      "size": {
        "w": 56,
        "h": 20
      },
      "grasp": {
        "x": 10,
        "y": 10
      },
      "paletteSlot": "primary",
      "hash": "7091a304686754d89829424cd2e98bfa46873852f5bc8cdcdfe85e14d582371f"
    },
    {
      "id": "pencil",
      "name": "Pencil",
      "size": {
        "w": 56,
        "h": 12
      },
      "grasp": {
        "x": 28,
        "y": 6
      },
      "paletteSlot": "primary",
      "hash": "a17c941f979779a4e1a072f23f4015ad189af3edd1d85923be034f00baf0fc14"
    },
    {
      "id": "apple",
      "name": "Apple",
      "size": {
        "w": 40,
        "h": 44
      },
      "grasp": {
        "x": 20,
        "y": 6
      },
      "paletteSlot": "primary",
      "hash": "460b33f8fb73e74481461357cecbc0563811ff88bc0a0f8cce0877647e7eb24a"
    },
    {
      "id": "banana",
      "name": "Banana",
      "size": {
        "w": 52,
        "h": 28
      },
      "grasp": {
        "x": 47,
        "y": 6
      },
      "paletteSlot": "primary",
      "hash": "2801740c532265ff56382814617af8975f67e8e05bf56fd66d7a44057b1bf00a"
    },
    {
      "id": "flower",
      "name": "Flower",
      "size": {
        "w": 28,
        "h": 56
      },
      "grasp": {
        "x": 14,
        "y": 36
      },
      "paletteSlot": "primary",
      "hash": "e1a8bc4941b81fcd0e27f2c827fe0a9e65680707c427acc2fc798081c7728c26"
    },
    {
      "id": "watering-can",
      "name": "Watering can",
      "size": {
        "w": 60,
        "h": 44
      },
      "grasp": {
        "x": 14,
        "y": 14
      },
      "paletteSlot": "primary",
      "hash": "70bdcb7e0da87cb5341cc61b60edd4a4899f1b9a280beb362ee5b3569de49c51"
    },
    {
      "id": "lantern",
      "name": "Lantern",
      "size": {
        "w": 36,
        "h": 52
      },
      "grasp": {
        "x": 18,
        "y": 6
      },
      "paletteSlot": "primary",
      "hash": "fc3169f9fdc6e3faa9d1fc9bf680bcfb009ba1d601917d163c1e2c9d0ba1a441"
    },
    {
      "id": "basket",
      "name": "Basket",
      "size": {
        "w": 56,
        "h": 40
      },
      "grasp": {
        "x": 28,
        "y": 4
      },
      "paletteSlot": "primary",
      "hash": "3b5b7912db688b59b79fdb3cf84e39779db72264b2c3163c527c007bffc30a01"
    },
    {
      "id": "toy-boat",
      "name": "Toy boat",
      "size": {
        "w": 60,
        "h": 36
      },
      "grasp": {
        "x": 30,
        "y": 14
      },
      "paletteSlot": "primary",
      "hash": "efebb2d3268b6f2fecbf4d9ccab339d3670ad53813f04e7c5d0a9bd68fcf2094"
    },
    {
      "id": "drum",
      "name": "Drum",
      "size": {
        "w": 52,
        "h": 40
      },
      "grasp": {
        "x": 26,
        "y": 4
      },
      "paletteSlot": "primary",
      "hash": "e3758168e47741791db3dad99022d47a76659dbd26ab16a062d96c548e48ea01"
    },
    {
      "id": "broom",
      "name": "Broom",
      "size": {
        "w": 24,
        "h": 72
      },
      "grasp": {
        "x": 12,
        "y": 20
      },
      "paletteSlot": "primary",
      "hash": "452e03eecf0dbba5e428a00422992f2667052f98d14e31d4a2efb7bf7ee0eb7d"
    },
    {
      "id": "hat",
      "name": "Hat",
      "size": {
        "w": 56,
        "h": 32
      },
      "grasp": {
        "x": 28,
        "y": 12
      },
      "paletteSlot": "primary",
      "hash": "2c35de7fc2f8b6562c10af51868603531da1e2b7b94564eddb4710988d36b4f8"
    },
    {
      "id": "magnifier",
      "name": "Magnifying glass",
      "size": {
        "w": 36,
        "h": 56
      },
      "grasp": {
        "x": 25,
        "y": 44
      },
      "paletteSlot": "primary",
      "hash": "b759441f058d3304d20c3f837ebb1b4f728d0f3d4b0373025fa9fa5b84641dc1"
    },
    {
      "id": "fishing-rod",
      "name": "Fishing rod",
      "size": {
        "w": 76,
        "h": 32
      },
      "grasp": {
        "x": 10,
        "y": 22
      },
      "paletteSlot": "primary",
      "hash": "2092a29fbbb53ba25bb6d235be570b67c79bc452772a19efd94b2535124cdfaa"
    }
  ],
  "clips": [
    {
      "id": "walk",
      "frames": 24
    },
    {
      "id": "run",
      "frames": 16
    },
    {
      "id": "sit",
      "frames": 24
    },
    {
      "id": "stand",
      "frames": 1
    },
    {
      "id": "turn",
      "frames": 24
    },
    {
      "id": "laugh",
      "frames": 36
    },
    {
      "id": "cry",
      "frames": 48
    },
    {
      "id": "surprise",
      "frames": 12
    },
    {
      "id": "point",
      "frames": 24
    },
    {
      "id": "idle",
      "frames": 48
    },
    {
      "id": "breathe",
      "frames": 72
    },
    {
      "id": "carry",
      "frames": 48
    },
    {
      "id": "push",
      "frames": 24
    },
    {
      "id": "pull",
      "frames": 24
    },
    {
      "id": "climb",
      "frames": 32
    },
    {
      "id": "jump",
      "frames": 24
    },
    {
      "id": "fall",
      "frames": 24
    },
    {
      "id": "dance",
      "frames": 32
    },
    {
      "id": "wave",
      "frames": 24
    },
    {
      "id": "look",
      "frames": 48
    },
    {
      "id": "react",
      "frames": 18
    }
  ],
  "combinations": [
    {
      "id": "walk-wave",
      "clips": [
        "walk",
        "wave"
      ]
    },
    {
      "id": "walk-carry",
      "clips": [
        "walk",
        "carry"
      ]
    },
    {
      "id": "run-point",
      "clips": [
        "run",
        "point"
      ]
    },
    {
      "id": "idle-look",
      "clips": [
        "idle",
        "look"
      ]
    },
    {
      "id": "walk-look",
      "clips": [
        "walk",
        "look"
      ]
    }
  ]
}
```

Library: 6 locations, 24 props, 21 clips, 5 combinations.

## tools/call render_scene (9351 ms)

Arguments:

```json
{"scenePath":"tests/fixtures/box-size.json","frame":0}
```

Result:

```json
{
  "scene": "/home/hatch/workspace/headless-motion-mcp-build/repo/tests/fixtures/box-size.json",
  "sceneId": "box-size",
  "frame": 0,
  "profile": "draft",
  "status": "ok",
  "framesCaptured": 1,
  "posterFile": "/home/hatch/workspace/headless-motion-mcp-build/repo/mcp/out/scene-box-size-f0/frames/000000.png",
  "videoFile": "/home/hatch/workspace/headless-motion-mcp-build/repo/mcp/out/scene-box-size-f0/video.mp4",
  "reportFile": "/home/hatch/workspace/headless-motion-mcp-build/repo/mcp/out/scene-box-size-f0/render-report.json",
  "outDir": "/home/hatch/workspace/headless-motion-mcp-build/repo/mcp/out/scene-box-size-f0"
}
```

Poster PNG on disk: /home/hatch/workspace/headless-motion-mcp-build/repo/mcp/out/scene-box-size-f0/frames/000000.png (36963 bytes). Status: ok.


## Notes on this record (written after the run)

- All five tools answered. Timings are this machine's wall clock.
- render_character: pip in the walk pose with a happy expression.
  The identity hash matches list_characters for pip
  (4e9248a2ddbce381b5b0978c6b3ff5c270a57f038b1dd4d87a7aee7e2b6ae565).
- run_checks: pip's own character checks (DV-1 face, DV-2 hand,
  DV-3 foot, DV-4 markings) pass with 0 findings. The family
  checker returns 3 FAMILY_DISTINCT findings: with pip's plan in
  the milo slot, pip's trunk, limb, and tail proportions sit
  closer to the heavy family's default plan than the
  distinctness bars require (the bar is a minimum difference
  between families). That is the checker grading as designed,
  recorded as returned; the same call with default family plans
  returns 0 findings.
- render_scene: frame 0 of tests/fixtures/box-size.json at the
  draft profile, status ok, 1 frame captured. The poster PNG is
  36,963 bytes, the same size as a direct renderScene call on
  the same scene made while building this server.
