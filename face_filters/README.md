# Iris: live face filters

A web app that puts filters on your face through the camera. Slide to change filter, adjust each one, then take a photo or a video. Everything runs on your own computer, and it works offline.

![The opening screen of Iris: a camera with glass filters in front of its lens](assets/screenshot.jpg)

## Start

You need Python 3 and a recent Chrome or Edge. There is nothing to install.

```bash
git clone https://github.com/cikram/computer_vision.git
cd computer_vision/face_filters
python serve.py
```

On Windows, you can also double-click **`start.bat`**. The app opens in the browser: click **Open camera**, then allow the camera. Keep the terminal window open while you use it.

To start without the camera, open `http://localhost:8765/#photo`.

## Filters

| Category | Filters | Adjustments |
|---|---|---|
| Face | Aviator, round, classic and cat eye glasses, crown, fedora, beanie, mustache, beard | Size, position, colors, style |
| Makeup | Full look, lipstick, eyeliner, eyebrows, blush | Color, intensity |
| Fun | Big eyes, doll, big mouth, tiny face, big brain, hearts when you smile | Strength, amount |
| Color | Black and white, vintage, warm, cool, cinema, Canny edges | Intensity, contrast, thresholds |
| Background | Blur, studio, color, your own image | Blur, color, light, image |

You can combine one filter from each category. The app remembers your choices.

## Controls

| Action | How |
|---|---|
| Change filter | Drag the picture, slide the thumbnails, or press the left and right arrows |
| Change category | Click it, or press 1 to 5 |
| Photo, or start and stop a video | White button, or Space |
| Before and after | Button on the picture, or C. Then drag the line |
| Names above heads | **People**: type a name, then use the current picture or a photo |
| Use a photo or a video file | **Use a photo**, or drop the file on the page |

## How it works

1. **Tracking.** MediaPipe Face Landmarker finds 478 points on each face (up to 4 faces live). A One Euro filter removes the shaking.
2. **Accessories.** The points give the position and direction of the head. Hats, crowns and glasses are real 3D shapes drawn with WebGL: metal, felt, knitted wool, gems and glass, with the reflections of a photo studio. They take the brightness of the room, and the parts behind the head are hidden. Beards, mustaches, eyebrows and eyelashes are made of separate hairs.
3. **Makeup.** Color is blended on the lips, eyebrows, eyelids and cheeks. Skin smoothing averages only pixels of a similar color, so eyes and lips stay sharp.
4. **Face shapes and colors.** WebGL shaders. Canny follows the usual steps: grayscale, Gaussian blur, Sobel gradient, non-maximum suppression, double threshold. Weak edges are kept when they touch a strong one directly, so the result differs a little from `cv2.Canny`, which follows whole chains.
5. **Background.** MediaPipe Selfie Segmentation separates the person from the background. A shader then moves the edge of this small mask to the real edges of the picture, and the head is always kept.
6. **Names.** face-api turns a face into 128 numbers, like the Python library `face_recognition`. The closest saved person is shown if the distance is below the tolerance (0.50 by default).

| File | Role |
|---|---|
| `js/app.js` | Camera, swiping, adjustments, capture |
| `js/engine.js` | Combines the filters into one picture |
| `js/filters.js` | List of the filters and their adjustments |
| `js/accessories.js`, `js/head3d.js` | Shapes of the glasses, hats and crown, hair, makeup, and the position of the head |
| `js/intro.js`, `js/opening3d.js`, `assets/camera.jpg` | Opening screen: an original camera, with some depth, and 3D glass filters that slide in front of its lens |
| `tools/camera_render.py` | Models the camera and renders `assets/camera.jpg` with Blender (`pip install bpy`). Only needed to change the camera |
| `js/scene3d.js` | 3D renderer: materials, light, hair |
| `js/gl.js` | Shaders: face shapes, colors, Canny, skin, background edges |
| `js/tracker.js`, `js/people.js` | Face tracking, background, names |
| `serve.py` | Small local server |

## Privacy

- The video never leaves your computer. The server only accepts connections from this computer.
- MediaPipe normally sends usage statistics to Google. The page blocks this with a Content Security Policy, so a "Refused to connect" message in the browser console is expected.
- Saved faces stay in this browser: the 128 numbers and a small portrait. Delete them in **People**. Ask before adding someone.
- A photo of a person can fool the recognition. Do not use it as a lock.

## Limits

- The speed depends on the computer. If the live video is too slow, the app lowers the resolution by itself.
- The background cut-out is less precise when clothes and wall have the same color.
- Videos have no sound unless you turn on the microphone button in Video mode.
- To use it on a phone, the page must be on an `https` address, because browsers refuse the camera otherwise.

## Libraries

MediaPipe Tasks Vision 1.5.0 (Apache 2.0), @vladmandic/face-api 1.7.15 (MIT), Geist and Geist Mono fonts (SIL OFL 1.1). All are in `vendor/`.
