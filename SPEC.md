# Pétale

**Date:** Dec 28, 2026  
**Owner:** @Stechkin

## Goal

Grow a flower drawn over a webcam video by pinching the thumb and index finger in front of the camera.

### Version 1 scope

- Track two hands: left-hand pinch controls overall growth; right-hand pinch controls bloom.
- Run in a desktop browser.
- Process camera frames on the device.

### Later ideas

- Add glow effects and recording.
- Support mobile browsers.

## Technology

| Part | Choice |
| --- | --- |
| Hand tracking | MediaPipe Hand Landmarker (JavaScript) |
| Drawing | p5.js camera canvas with a transparent Three.js flower viewer |
| Camera | p5 video capture |
| Hosting | Any static host with HTTPS |

## Build steps

Complete these steps in order. Keep each milestone working before moving to the next.

### 1. Show a mirrored webcam feed

- Request webcam access and show the video on screen.
- Flip the video horizontally so it behaves like a mirror.
- Handle camera startup failure with a clear on-screen message.

**Done when:** The webcam feed is visible and mirrored in a desktop browser.

### 2. Track and display both hands

- Load MediaPipe Hand Landmarker with two-hand detection.
- Read each hand's thumb and index tips and handedness.
- Draw both pairs of fingertips over the mirrored webcam feed.

**Done when:** Left-hand and right-hand pinches are identified separately.

### 3. Calculate and smooth the pinch value

For each hand, use landmark 4 for the thumb tip, landmark 8 for the index tip, and landmarks 0 and 9 to estimate palm size.

```text
d = distance(thumb tip, index tip)
palm = distance(landmark 0, landmark 9)
raw = clamp((d / palm - 0.2) / (1.2 - 0.2), 0, 1)
grow = lerp(grow, rawLeft, 0.15)
bloom = lerp(bloom, rawRight, 0.15)
```

Left-hand pinch controls overall model size (`grow`); right-hand pinch controls flower-head bloom (`bloom`). A missing hand eases only its value toward `0`.

- Show both grow and bloom percentages.
- Normalize each pinch by palm size and smooth both values.

**Done when:** Each hand independently controls its own displayed value and flower behavior.

### 4. Draw a stable flower

- Use artist-made 3D flower models from a scrollable preview gallery.
- Orbit the camera around the selected flower by dragging; zoom with the scroll wheel.
- Adjust orbit sensitivity with a GUI slider.
- Scale the selected model with pinch growth and keep the live bloom percentage visible.
- Add a toggle for decorative sprinkles.

**Done when:** The 3D flower stays stable over the camera feed and can be orbited interactively.

### 5. Drive the flower with the pinch

- Scale the overall model with `grow` and its flower-head parts with `bloom`.

**Done when:** Pinching and opening the hand changes the displayed value and flower scale smoothly.

### 6. Tune and verify performance

- Tune the pinch thresholds and smoothing value for a natural response.
- Check that a still hand produces no visible jitter.
- Check frame rate on the target Mac.

**Release criteria:**

- Runs at 30 FPS or more on your Mac.
- A full pinch-to-open motion goes from bud to bloom.
- A still hand shows no visible jitter.

## Frame loop

Process each frame in this order:

1. Read the webcam frame.
2. Detect the 21 hand landmarks.
3. Calculate and smooth `grow` from the pinch distance.
4. Draw the mirrored video, then draw the flower over it.
