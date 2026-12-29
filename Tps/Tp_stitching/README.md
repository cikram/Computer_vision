# Image stitching

Assembles several overlapping pieces of an image into one panorama with OpenCV.
Two approaches are compared: a **manual pipeline** (SIFT + RANSAC + blending, written by hand)
and OpenCV's built-in **`cv2.Stitcher`**.

## Files
| file | role |
|---|---|
| `stitch.py` | the stitching script |
| `parts/part_1.jpg` … `part_5.jpg` | the 5 input pieces |
| `pano_manual.jpg` | result of the manual pipeline |
| `pano_stitcher.jpg` | result of `cv2.Stitcher` |

## Run
```bash
pip install opencv-python numpy
python stitch.py parts/ -o pano.jpg                        # auto: tries manual, then scans, then panorama
python stitch.py parts/ --method manual --scale 1 -o pano_manual.jpg
python stitch.py parts/ --method stitcher --scale 2 -o pano_stitcher.jpg
```

| option | default | meaning |
|---|---|---|
| `--method` | `auto` | `manual`, `scans`, `panorama`, `stitcher` (scans then panorama) or `auto` |
| `--model` | `homography` | transformation of the manual method: `homography` or `affine` |
| `--scale` | 3 | upscale factor applied to the pieces (they are small) |
| `--timeout` | 30 | seconds before a `cv2.Stitcher` run is abandoned |
| `--conf` | 0.6 | confidence threshold of `cv2.Stitcher` |
| `--good` | 0.9 | `auto`/`stitcher`: stop at the first result with at least this fidelity |

The order of the files does not matter.

## Manual pipeline
1. **Start** from the piece with the most SIFT keypoints.
2. **Keypoints:** SIFT on a CLAHE-equalized grayscale image.
3. **Matching:** brute-force matcher + Lowe's ratio test (0.75).
4. **Transformation:** homography (or partial affine) estimated with **RANSAC** (threshold 3 px, at least 12 inliers).
5. **Greedy assembly:** at each step, the remaining piece with the most inliers against the current mosaic is added.
6. **Blending:** feathering weighted by the distance transform, so seams are invisible.
7. **Cropping:** the largest rectangle without black pixels is kept.

## Built-in Stitcher
`cv2.Stitcher` in **SCANS** mode (flat surface, camera translation) or **PANORAMA** mode (camera rotating in place).
Each run happens in a separate process, so a hang or crash cannot freeze the script.

## Fidelity score
Each input piece is searched in the final panorama with normalized cross-correlation (`cv2.matchTemplate`).
The score is the value of the worst piece: close to 1 means every piece appears almost unchanged;
ghosting, distortion or a missing piece lower it.

On `parts/`, the manual pipeline places all 5 pieces (more than 2000 inliers per pair) with a fidelity of **0.955** at the default `--scale 3`.
