# Florida Severe Weather Workstation

A Florida severe weather dashboard with a 14-site East Central Florida forecast desk. Built from [FloridaSevereWeather](https://github.com/cyclonecizek/FloridaSevereWeather) with Vite, React, TypeScript/JavaScript, Leaflet, Turf and a Python REFS pipeline.

[Open the deployed site](https://cyclonecizek.github.io/FloridaSevereWeather-v2/) · [Official NWS warnings](https://www.weather.gov/alerts/fl) · [SPC outlooks](https://www.spc.noaa.gov/products/outlook/)

Experimental forecast analysis only. Always check official warnings. Missing feeds, contours and members do not establish absence of a hazard.

## Create a video briefing

1. Let the dashboard feeds load and choose **Create briefing** in the header. Choose a site. The editor takes a snapshot of available workstation guidance and requests recent IEM NEXRAD frames and the NWS point rainfall forecast. **New snapshot** replaces the draft with the current feed values and requests new radar and rain data. Use Refresh all on the dashboard first to reload the underlying feeds.
2. Check the times, missing-data flags and text before presenting. Review SPC probabilities within 25 miles, the separate regional NWS alert snapshot and the selected model's available gust samples. The rainfall chart uses successive complete six-hour periods, starting with the next period, up to 48 hours. Radar is observed and frame ages are approximate.
3. Choose slides, move them, edit takeaways and adjust the suggested narration. Use the optional forecaster notes slide for your coordination plan. To add simulated reflectivity, flood outlooks or other graphics, add a slide and select one PNG/JPEG or up to 24 images in filename order. Enter the source and forecast valid times. Edits and images remain in this tab until you reload or replace the draft.
4. Preview a slide, play the deck or export a 1280 × 720 video. Kokoro generates speech locally in a worker. First use downloads approximately 115 MB of runtime and model assets from Hugging Face and jsDelivr. Select No voice for timed silent clips. Keep the tab visible during recording. Video format depends on browser support for MediaRecorder (MP4 or WebM). Individual PNGs and the narration script can be saved separately.

### Fronts and individual cells

The observed radar slide uses the [WPC high-resolution surface analysis](https://www.wpc.ncep.noaa.gov/html/read_coded_bull_hr.shtml) and [NEXRAD storm attributes](https://mesonet.agron.iastate.edu/geojson/nexrad_attr.py?help) via Iowa Environmental Mesonet. The WPC overlay is a single analysis, up to six hours old, with its own time. Review front positions and symbol orientation against the latest surface chart. The editor selects up to three separated echoes per frame with a reported peak of at least 35 dBZ within six minutes of the approximate frame time. Selection favors higher peaks. Rings and peak values do not establish rotation, storm severity or a forecast track. A missing ring does not rule out a storm.

Choose **Annotate map** to pause the loop. Select a frame, trace a front, tap a pressure center, drag an arrow or drag from a cell center to size its ring. **Flip front** switches the last front’s symbol side. **This frame** keeps the new marks local to one frame. **All frames** repeats them at fixed positions. For a simulated radar loop, upload frames on a separate slide, enter each frame’s valid time and draw the forecast features there. Automatic observed layers never carry over to uploaded graphics. Review your narration after editing.

## Deploy

1. In [Settings → Pages](https://github.com/cyclonecizek/FloridaSevereWeather-v2/settings/pages), choose **GitHub Actions** under Build and deployment → Source. There is no need to add a suggested starter workflow.
2. In [Publish workstation](https://github.com/cyclonecizek/FloridaSevereWeather-v2/actions/workflows/pages.yml), select **Run workflow** on main. If the first automatic deployment failed before Pages was enabled, this also retries it.
3. In [Update REFS](https://github.com/cyclonecizek/FloridaSevereWeather-v2/actions/workflows/refs.yml), select **Run workflow** on main to build the first full ensemble. The other feeds work independently. This job also runs hourly at minute 23. The Pages workflow rebuilds following successful data jobs and pushes to main. The first data build can take tens of minutes and downloads several GB. Use a public repository or check your Actions allowance.
4. After publication, open Sources and check the retrieval times. Verify the run, available counts and valid times in Models. Inspect the Actions log for missing NOAA fields or data fetch failures.

No personal access token or external API key is needed. Each workflow requests its own permissions. If a push is denied, check Actions policy and any branch rules for the bot. The site deploys from the generated dist directory. Branch-based Pages publishing of the source will not compile the app.

## Development

Use Node 24. Run `npm ci`, `npm test`, `npm run dev` or `npm run build`. The build generates Florida county boundaries from the US Atlas 10m Census county dataset. The application uses relative paths so project Pages works under a subdirectory.

For local data updates use Python 3.12 and run `pip install -r pipeline/requirements.txt`, then `python pipeline/refs.py --inspect` for inventories, `python pipeline/refs.py` for a build, and `python pipeline/archive.py` to append records. Avoid running a full download on a metered connection.

## What is included

- Overview with statewide regional point selection and custom coordinates. Regional counts, the risk matrix and detailed model analysis remain scoped to East Central Florida. The eight-day ribbon uses county polygon intersections for Volusia, Lake, Seminole, Orange, Osceola, Brevard, Indian River, Okeechobee, St. Lucie and Martin. Map outlooks and warnings can have different valid times.
- Live operations with radar loops, echo tops, GOES options, IEM ASOS reports, alerts, storm reports, SPC layers, distance measurement, opacity and saved map view. Sources include NOAA, NWS, Iowa Environmental Mesonet, CARTO and OpenStreetMap. Remote tiles and external graphics may be unavailable or restricted by the provider.
- Environment and Models with a pressure profile, time–height data, hodographs, hourly cross-model comparison, REFS member traces, counts, range and exceedance fractions. Open-Meteo supplies deterministic point guidance and GEFS. Some models or hours lack required fields. Times for these feeds show retrieval, not model initialization. Diagnostics use the CAPE field returned by the provider. STP and SCP are approximations using fixed layers. Profiles without 10 m wind or coverage through 6 km are excluded.
- REFS from NOAA RRFS ensemble GRIB, sampled at nearest points. The workflow keeps four or five members with at least 90% of requested files each, retries incomplete cycles and refuses to replace a run with a less complete copy of the same cycle. Runs older than 18 hours are suppressed. New installations start with an empty run, plus a historical seed from V1’s December 12, 2026 18Z run paired with IEM reports.
- Florida diagnostics, links to observed soundings, machine learning graphics, similarity search, and verification. The rolling archive stores 90 days of six-hourly forecast samples, not all hourly fields. It matches available METAR observations within 30 minutes and retries recent gaps for four days. Use verification for exploration. Forecast records are correlated and missing gust reports can bias scores. Thresholds are not warning criteria.
- Presentation, browser print to PDF, saved notes and dark/light modes. Site preferences and notes are stored in this browser.

## Remaining research and integration

This release does not implement full parcel analysis, independently validated effective-layer parameters, objective sea-breeze collision forecasts, tracks or neighborhood UH, GLM, MESH, rotation tracks, ProbSevere, LightningCast, HREF, calibrated AI consensus or a historical severe-event replay. External ML products remain provider graphics and links. Current verification targets 35 kt station wind only. Analog results compare CAPE and gusts, and run differences compare mean REFS CAPE at matching archived times. Overview compares the last two distinct SPC issuances observed in this browser for the selected layer, station and expiration time. It requires both issue and expiration metadata. There is no central SPC change archive yet. The detailed map and charts use Leaflet and SVG.
