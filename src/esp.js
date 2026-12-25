// Writes a Google Earth Studio project (.esp): a JSON file with the camera and its target keyframed.
import { FOV } from './flight.js';

const ALT_SPAN = 65130844.36517137, ALT_BASE = 0.5924511869714024;
const LINEAR = { x: 0, y: 0, type: 'linear' };
const conv = { lng: (v) => ((((v + 180) % 360) + 360) % 360) / 360, lat: (v) => (v + 90) / 180, alt: (v) => (v - ALT_BASE) / ALT_SPAN };

export function earthStudio(fl, { name, width, height }) {
  const total = fl.frames;
  const track = (type, pick, extra = {}) => {
    const keyframes = [];
    fl.cams.forEach((c, k) => { const f = k * fl.KEY; if (f <= total) keyframes.push({ time: f / total, value: pick(c), transitionIn: LINEAR, transitionOut: LINEAR }); });
    return { type, value: { relative: keyframes[0].value, ...extra }, keyframes, visible: true, inTimeline: true };
  };
  const flat = (type, value = {}) => ({ type, value });
  return JSON.stringify({
    type: 'quickstart', modelVersion: 17,
    settings: { name, frameRate: fl.fps, dimensions: { width, height }, duration: total, timeFormat: 'frames' },
    scenes: [{
      animationModel: { roving: false, logarithmic: false, groupedPosition: true },
      duration: total,
      attributes: [
        { type: 'cameraGroup', inTimeline: true, attributes: [
          { type: 'cameraPositionGroup', inTimeline: true, attributes: [
            { type: 'position', inTimeline: true, attributes: [
              track('longitude', (c) => conv.lng(c.from[0])),
              track('latitude', (c) => conv.lat(c.from[1])),
              track('altitude', (c) => conv.alt(c.from[2]), { logarithmic: false }),
            ] },
          ] },
          { type: 'cameraTargetEffect', inTimeline: true, attributes: [
            { type: 'enabled', value: { relative: 1 }, inTimeline: true },
            { type: 'poi', inTimeline: true, attributes: [
              track('longitudePOI', (c) => conv.lng(c.aim[0])),
              track('latitudePOI', (c) => conv.lat(c.aim[1])),
              track('altitudePOI', (c) => conv.alt(c.aim[2]), { logarithmic: false }),
            ] },
            { type: 'influence', value: {}, inTimeline: true },
          ] },
          { type: 'cameraRotationGroup', inTimeline: true, attributes: [flat('rotationX'), flat('rotationY'), flat('rotationZ')] },
          { type: 'cameraLensGroup', inTimeline: true, attributes: [
            { type: 'fov', value: { relative: (FOV - 1) / 178 }, inTimeline: true }, flat('exposure'), flat('aperture'), flat('minFocusLength'),
          ] },
        ] },
        { type: 'environmentGroup', attributes: [
          { type: 'sunGroup', attributes: [flat('sunVisibility'), flat('worldTime', { relative: 0.5 })] },
          { type: 'cloudGroup', attributes: [flat('cloudVisibility'), flat('cloudopacity'), flat('cloudheight')] },
          { type: 'starsPlanetsGroup', attributes: [flat('starsEnabled')] },
          { type: 'seawaterGroup', attributes: [flat('seawater'), flat('influence', { relative: 1 })] },
          flat('buildingsEnabled'),
        ] },
      ],
      cameraExport: { trackPoints: [], logarithmic: false, modelVersion: 2 },
    }],
    has_started: false, has_finished: false,
    playbackManager: { range: { start: 0, end: total } },
  });
}
