# Phase 2 · Offline broad identification

**Try six groups with an 80% score cutoff in a phone pilot.** Show a tentative
suggestion only when requested, keep Unknown available and require a tap to
apply an answer. The cutoff is a candidate for a new test, not a calibrated
probability. The lab still uses the original 65% display rule.

## Results

The highest-scoring group matched 96 of 120 observations before filtering.
The table counts all 120 in the first three result columns. Precision is the
fraction correct among suggestions actually shown. Controls are separate.
The lab always withholds the catch-all Other class.

| Score cutoff | Correct | Wrong | Uncertain | Precision | False suggestions on 10 controls |
| --- | ---: | ---: | ---: | ---: | ---: |
| 50% | 87 | 12 | 21 | 87.9% | 4 |
| 65% | 74 | 6 | 40 | 92.5% | 2 |
| 75% | 66 | 5 | 49 | 93.0% | 1 |
| 80% | 57 | 3 | 60 | 95.0% | 0 |
| 90% | 31 | 1 | 88 | 96.9% | 0 |
| 95% | 12 | 1 | 107 | 92.3% | 0 |

Raising the cutoff from 65% to 80% cost 17 good suggestions and avoided
three wrong ones. All three remaining errors came in the August and November
half. At 80%, the first 60 photos yielded 34 correct suggestions and no
errors, the last 60 yielded 23 correct and three errors. A fresh sample is
needed before relying on this threshold. Research-grade photos may be
easier than unreviewed phone shots, and the equal group mix is artificial.

| Actual observation group | Top group correct out of 20 | Correct at 80% | Wrong at 80% | Uncertain at 80% |
| --- | ---: | ---: | ---: | ---: |
| Plants | 20 | 15 | 0 | 5 |
| Insects | 19 | 15 | 0 | 5 |
| Birds | 18 | 9 | 1 | 10 |
| Mammals | 17 | 8 | 0 | 12 |
| Fungi including lichens | 10 | 3 | 0 | 17 |
| Other animals | 12 | 7 | 2 | 11 |

Combining the four animal groups into Animals at 80% produced 86 correct
suggestions, three wrong and 31 uncertain. It also suggested an organism on
six of ten controls, including brick and gravel. Keep the six-way decision
until an independent test shows a better way to handle non-subject images.

Median time per field photo was 3.21 s and p95 was 5.39 s on this laptop.
Phone latency and battery impact remain unmeasured.

## Examples worth checking

- The [iguana on a lawn](https://www.inaturalist.org/observations/327989609)
  received a Mammals score of 95.6%, the strongest mistaken suggestion.
- The [paper wasp](https://www.inaturalist.org/observations/284794819) and
  [green lynx spider](https://www.inaturalist.org/observations/309414303)
  are small among leaves and flowers. The model favored Plants at 71% and
  89%. Let the observer frame the intended subject before requesting a guess.
- An [owl in shade](https://www.inaturalist.org/observations/309187358)
  scored 85% Mammals. A [sea star on a deck](https://www.inaturalist.org/observations/309224789)
  scored 75% Plants. Even a prominent subject can be misclassified.
- A [bobcat track](https://www.inaturalist.org/observations/262641493) got
  no suggestion. Evidence of an animal can look very different from the animal.

## Method

The lab used the [public iNaturalist Small 2 model](https://github.com/inaturalist/model-files/releases/tag/v25.01.15)
and the same single-threaded WebAssembly worker, square center crop and
299 × 299 input as Phase 1. There was no retraining, location prior or
change to the photo picker's 65% threshold.

The test includes 120 different US observations, species and observers. We took
five from each group in each of February, May, August and November 2025.
Only observations with both observation and creation dates in the sampling
window qualified. We used the first eligible records by descending observation
ID, without inspecting their pictures or rankings to choose them. We required
research grade, a species-level community ID and a CC0 first photo. The test
uses the first photo even if the observation includes multiple views, a track,
a distant subject, a lichen or more than one organism. We scored against the
observation's group. A different organism in the photo may also be recognizable.

The [iNaturalist API](https://api.inaturalist.org/v1/docs/) supplied the original
sample during setup. [iNaturalist Open Data](https://github.com/inaturalist/inaturalist-open-data)
supplied the medium JPEGs. No GridWild accounts, personal drafts, location
histories or Phase 1 test images were used. The separate negative controls are
ten unrelated images from [scikit-image v0.25.2](https://github.com/scikit-image/scikit-image/tree/v0.25.2/skimage/data).
See [source and license notes](https://scikit-image.org/docs/stable/api/skimage.data.html).
These deliberately test what happens with no intended biological subject.
They cannot estimate how often a real user will photograph an unrelated object.

For each suite the runner installed the assets on a fresh loopback origin,
closed the tab, disabled networking in that Chrome context and shut down
the test server. It reopened the cached lab offline and passed each file
through the browser photo picker. The runner checked the browser's offline
status before and after classification. One prediction per image counted.
The machine ran desktop Chrome 159 with a mobile viewport. The two suites
partly overlapped, so use Phase 1 for desktop timing comparisons.

## How to reproduce

Run from this directory. To recompute the report directly from the frozen
manifests and scores with Node alone, run `npm run field:report`. Use
`npm test` to check scoring. The files in `reference/` contain public
source references, hashes and measured scores, with no photos.

To rerun inference, use a clean lab directory with Node, Chrome and the
same setup as the [Phase 1 lab](README.md). The setup commands need a
connection. Model inference works offline.

```sh
npm ci --ignore-scripts
node prepare.js
npm run field:setup
npm run field:run
```

Setup downloads about 20 MB of test images in addition to the model and
runtime. The fixed list keeps the sample stable if the public API changes.
A changed or missing source file fails the run. Keep all files in
`data/` and `results/` local. Inference resumes completed rows after an
interruption. To force fresh predictions, move `results/field.jsonl` and
`results/controls.jsonl` aside first. No app code or production assets
depend on these files.
