# Overland

How do you show people where you drove? I make travel documentaries, and I wanted those 3D map shots where the camera flies over the mountains and follows the car. Google Earth Studio can do it, but you have to set up every camera move by hand. That takes forever for a ten second transition.

So this does it for you. You put in the stops, it finds the road, and it plans the flight.

![The drive from Lhasa to Shigatse in Overland, with the route following the road past Yamdrok Lake](docs/preview.jpg)

## How to use it

**[Open it here](https://jamieli1201.github.io/overland/)** in Chrome. It works on Mac and Windows, with nothing to install and no account.

If you'd rather keep your own copy, open [`dist/index.html`](dist/index.html), press the download button on the right, and open that file in Chrome.

1. **Put in the route.** Type the stops, click them on the map, or hold and drag to draw the route. You don't have to draw carefully. It reads the real road outlines around your drawing and finds the drive that fits the whole shape. If a line isn't on the road yet, press **Snap to roads**. You can also grab the line and pull it if you took a different road.
2. **Press Preview.** Pick the length, the camera, the line color and the marker. The marker is a light trail, and there are nineteen others if you'd rather have an arrow or a dot.
3. **Press Export.** You get two choices.

| | Google Earth look | Finished video |
|---|---|---|
| What you get | An MP4 on Google's map | An MP4 |
| Picture | Google's own imagery, the sharpest | Open satellite pictures, softer when the camera is close |
| Extra steps | Render the project in Earth Studio, then drop Google's video back in | None |
| Size | Up to 4K, 24, 30 or 60 fps | Up to 4K, 24, 30 or 60 fps |

Google's video only shows the map. When you drop it back in, Overland adds the route, the names and the marker. If you'd rather layer it yourself, you can also export those as a transparent ProRes 4444 clip, which DaVinci Resolve, Premiere and Final Cut all read.

## Good to know

- **It needs the internet.** The maps, roads and terrain all load while you use it.
- **The route is only as good as the map.** It follows OpenStreetMap roads. If a road isn't there, turn off *Follow roads* and draw it. If it picks the wrong one, press *Snap to roads* again for a looser match, or pull the line over.
- **Earth Studio needs access.** It only runs in Chrome, and the first time you have to ask Google for access with a short form. The finished video doesn't need any of that.
- **Keep the credits.** Google asks for its credit to stay on screen in published videos. The satellite pictures in the finished video are free for non-commercial use, and the credit is already in the corner.
- **Shortcuts.** `C` click, `D` draw, `S` snap to roads, `Ctrl/⌘ Z` undo, `Space` play.
- **Your route stays on your computer.** It's saved in your browser. Only the map requests go out.

## Build it yourself

```
npm install
npm run build
```

That writes one file, `dist/index.html`.

## What it runs on

Satellite: [Sentinel-2 cloudless](https://cloudless.eox.at) by EOX (contains modified Copernicus Sentinel data 2024). Terrain: [Mapterhorn](https://mapterhorn.com), from Copernicus DEM. Roads: [OSRM](https://project-osrm.org). Search: [Photon](https://photon.komoot.io). Drawing map: [OpenFreeMap](https://openfreemap.org). Map data © OpenStreetMap contributors.

Libraries: [three.js](https://github.com/mrdoob/three.js), [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js), [Mediabunny](https://github.com/Vanilagy/mediabunny), [vector-tile](https://github.com/mapbox/vector-tile-js) and [pbf](https://github.com/mapbox/pbf). Font: [Inter](https://rsms.me/inter/). Their licenses are at the bottom of `dist/index.html`.

My code is under the MIT license.
