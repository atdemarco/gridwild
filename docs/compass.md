# Field check for compass alignment

Open `/?compass=debug` on the version being tested. With GPS lock on,
walk a straight stretch in both directions with the phone's top edge pointed
along the street. Check the readings while moving steadily and after a turn.
The yellow arrow stays upright in heads-up mode. A road directly ahead
should appear upright too. In full-screen Here 3D, recenter after orbiting.

- **Raw** is the selected sensor bearing before declination or smoothing.
- **Correction** is the signed WMM2025 declination applied at the physical
  GPS fix. A negative number shifts a magnetic bearing counterclockwise.
- **Adjusted** is the resulting target. **HUD** is the smoothed heading.
- **GPS travel** is the browser's course over ground, already true-north
  referenced. It can differ from phone direction. A dash means there is no
  recent usable course. It can be absent at walking speed.

Compare with `/?compass=debug&declination=off` to disable just the magnetic
correction. Remove the query string to return to normal. The close button
stops the diagnostic display timer. The display sends no data.

The app treats [WebKit compass headings](https://developer.apple.com/documentation/webkitjs/deviceorientationevent/1804777-webkitcompassheading)
and [Android Chromium absolute orientation](https://chromium.googlesource.com/chromium/src/+/main/services/device/generic_sensor/platform_sensor_provider_android.cc)
as magnetic. The latter is a platform assumption. A browser's absolute flag
alone does not identify magnetic versus true north. Other absolute readings
pass through without adjustment. Relative alpha is ignored. A recent phone
compass takes precedence over [GPS course](https://www.w3.org/TR/geolocation/#heading-attribute).

The [WMM2025 model](https://www.ncei.noaa.gov/products/world-magnetic-model)
runs on-device, cached for nearby fixes until the next UTC day. It cannot
remove nearby magnetic interference. Missing fixes, unavailable model data,
polar blackout zones and dates outside 2025–2029 leave the bearing uncorrected.
See `vendor/README.md` for the model refresh procedure.

Run `node scripts/test-compass.js` for source selection, magnetic corrections
and [NOAA reference values](https://www.ncei.noaa.gov/sites/g/files/anmtlf171/files/2025-02/WMM2025testvalues.pdf).
With Chrome and playwright-core available, run
`node scripts/test-here-3d-browser.js --compass` and repeat with `--webgl`.
The browser tests simulate Android readings and compare the 2D marker, map
bearing and 3D follow camera. They do not exercise physical phone hardware.
