# GridWild offline ID lab

The standalone feasibility lab and GridWild’s Observation Editor share
the same worker. The app never imports this directory directly.
The server binds to IPv4 loopback only, accepts GET requests for a fixed set
of assets, and has no photo or account endpoint. The lab never posts a photo,
saves an observation or contacts iNaturalist during classification.

See [Phase 2 field results](FIELD-RESULTS.md) for a separate 120-observation test
and ten negative controls. The seven examples below are the original smoke test.

## Phase 3 · Editor pilot

With Node, Chrome and the lab dependencies installed, run these from here.

```sh
npm ci --ignore-scripts
node prepare.js --samples
npm run pilot:test
npm run pilot
```

Open [the local app](http://127.0.0.1:8895/). The pilot serves the public
app shell and model on loopback. Use a guest session and disposable test
photos. Account services, server sync and submissions are unavailable on
this preview server. The rest of the app may still load map data. Use the
camera, select a photo and open **Details & notes → Suggest ID**. Confirm
the approximately 34 MB download while connected. Try switching to airplane
mode, reopening the same URL and classifying another photo. The small timer
includes worker startup, photo preparation and prediction, excluding download.

For an Android trial, connect Chrome over USB and use
[port forwarding](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/)
from device port 8895 to 127.0.0.1:8895 on the computer. Open
[localhost on the phone](http://localhost:8895/) in regular Chrome.
Once the pack and shell are ready, disconnect USB before testing offline.
For a battery comparison, keep brightness and GPS settings steady and compare
two similar walks with and without suggestions. Record time, starting and
ending battery percentage, number of attempts, failures and response times.
Desktop mobile emulation cannot measure this.

The editor marks supported groups scoring at least 0.60 and below 0.80 as
**Tentative**. Higher scores get the standard suggestion. Lower scores and
the catch-all Other class show **Uncertain**. These scores are uncalibrated.
Only Use changes the existing manual selector. Save and Submit retain their
normal behavior. The editor sends only the selected local photo to a dedicated
worker and terminates it on completion, cancellation or editor replacement.
Unsaved edits share the existing draft rendering code. The worker then takes
a square center crop. Keep small subjects close to the center.

**Remove model** clears only the model cache for the current browser origin.
The app shell, drafts and previous choices remain. Cache eviction can require
a new opt-in download. An interrupted download reuses verified files. Bump
the pack version across the builder, editor module, service worker and server
before changing any of the seven assets. For rollback, remove the
`gw-photo-id.js` script tag and rebuild the offline shell. The hook is optional.
Only the versioned pack in `assets/offline-id/v1` ships with GridWild. Its
worker includes the upstream license notices. The lab, sample photos and
local results are excluded from Netlify uploads. Commit the whole pack
including its integrity manifest together when publishing a new version.

## Standalone lab

From this folder with Node 25 and desktop Chrome installed, run

```sh
npm ci --ignore-scripts
node prepare.js --samples
npm run bench
npm start
```

Set `CHROME_PATH` to the local Chrome executable if it isn't at the Windows
default used in benchmark.js. Omit `--samples` and skip the benchmark if you
only want the photo picker. The first setup downloads the public release and
optional test photos. Model files, samples and generated results stay out of Git.

Open [the lab](http://127.0.0.1:8894/) in a normal browser window. Wait for
**Ready offline** before disconnecting. Choose a photo with the subject in
the middle. The browser caches the lab, model, runtime and labels. Selected
photos stay in the page and worker's memory. Browser storage can be cleared
or evicted. This preview uses the same origin and port on each run.

To roll back, stop the lab server, clear site data for that localhost origin,
and remove this standalone folder. The main app's startup cache is independent.

## Implementation

- The [iNaturalist public model](https://github.com/inaturalist/model-files/releases/tag/v25.01.15)
  is the 8-bit Small 2 TFLite vision model, under the repository's
  [MIT license](https://github.com/inaturalist/model-files/blob/main/LICENSE).
  This is a local test. Retain license notices for any future distribution.
- LiteRT.js 2.6.0 rejected the original dynamic input batch. The server checks
  the model hash and concrete shapes, then changes only the input and output
  batch signatures from -1 to 1 in a copy. The original file, trained weights,
  operators and labels are unchanged. This helper targets that release only.
- The server reduces the taxonomy to 507 indexed labels. A classic worker
  loads the WebAssembly CPU backend with one thread. The model receives
  299 × 299 RGB values on the 0–255 scale. See iNaturalist's
  [Android implementation](https://github.com/inaturalist/vision-camera-plugin-inatvision/blob/main/android/src/main/java/com/visioncameraplugininatvision/ImageClassifier.java).
- Each leaf contributes its score to the nearest matching group. Birds,
  mammals and insects do not also count toward Other animals. No location,
  geographic model or network lookup influences ranking. The 65% display
  cutoff is illustrative and uncalibrated. An unrelated object can still
  receive a high score. Do not use these scores for automatic submissions.

## Benchmark

The runner starts a fresh mobile-sized Chrome context on a random loopback
port, installs the cache, tests one photo, closes that page, disables networking
in the context and shuts down its server. It then opens a new page on the
same origin and checks that the first ranking is identical offline. It times
five passes over seven local files. `npm run smoke` uses one pass. JSON results
go to `results/latest.json` or `results/smoke.json`. Only the public cardinal
fixture is used for the generated UI preview.

The initial 35-run test used desktop Chrome 159 on an Intel Core i7-1185G7.
Cache-backed worker startup took 945 ms. The first offline photo took 3.47 s.
Median inference took 3.36 s. Median total time was 3.59 s, p95 was 4.94 s
and the slowest photo took 5.78 s. Total time includes worker messaging, decode,
center crop, resize, tensor creation, inference and grouping. It excludes
choosing the file and painting the results. Localhost setup time cannot predict
a mobile network download. Assets total about 33.7 MB before compression.
These measurements do not establish phone latency, memory or battery use.

| Photo | Leading group | Score | Display |
| --- | --- | ---: | --- |
| Bleeding heart | Plants | 72% | Plants? |
| Fly agaric | Fungi | 93% | Fungi? |
| Northern cardinal | Birds | 95% | Birds? |
| Eastern box turtle | Other animals | 58% | Uncertain |
| Monarch butterfly | Insects | 92% | Insects? |
| Fox | Mammals | 87% | Mammals? |
| Coffee | Insects | 64% | Uncertain |

Six distinct organism photos and one negative control only test the pipeline.
Repeat runs measure latency and consistency, not additional accuracy samples.
Before integration, test on a physical phone with representative field images,
off-center subjects, distant wildlife and blank scenes. Check false suggestions,
abstentions, time to result, memory pressure and UI responsiveness alongside the map.

## Fixture credits

Original URLs are in samples.json. The benchmark uses local copies for inference
and a temporary center crop. No photos are distributed in the repository.

- Bleeding heart from [iNaturalist's vision API test fixtures](https://github.com/inaturalist/inatVisionAPI/tree/38b2090ada3cb19c699bf571fd5d8a9d008a1cb4/tests/fixtures).
- [Fly agaric](https://commons.wikimedia.org/wiki/File:Amanita_muscaria_mushroom.jpg) by Paolo Neo, public domain.
- [Northern cardinal](https://commons.wikimedia.org/wiki/File:Northern_cardinal_%2849984793468%29.jpg) and [Monarch](https://commons.wikimedia.org/wiki/File:Monarch_butterfly_%2854720586540%29.jpg) by U.S. Fish and Wildlife Service Midwest Region, public domain.
- [Eastern box turtle](https://commons.wikimedia.org/wiki/File:Eastern_Box_Turtle_%2818494053319%29.jpg) by Danielle Brigida, USFWS, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).
- Fox and coffee from [TensorFlow image classification examples](https://github.com/tensorflow/examples/tree/2cd83cb865498a4d5edda2d2bdbd827d21c272fd/lite/examples/image_classification).
