"""Find the sitter: face landmarks, hair/skin/clothes classes and a whole-subject mask."""

import cv2
import mediapipe as mp
import numpy as np
from ai_edge_litert.interpreter import Interpreter
from mediapipe.tasks.python import BaseOptions, vision

import models


def _image(pixels):
    return mp.Image(
        image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(pixels)
    )


def _classes(rgb):
    options = vision.ImageSegmenterOptions(
        base_options=BaseOptions(
            model_asset_path=models.path("selfie_multiclass_256x256.tflite")
        ),
        output_confidence_masks=True,
    )
    with vision.ImageSegmenter.create_from_options(options) as segmenter:
        result = segmenter.segment(_image(rgb))
        size = (rgb.shape[1], rgb.shape[0])
        return np.stack(
            [cv2.resize(m.numpy_view().squeeze(), size) for m in result.confidence_masks]
        )


def _landmarks(rgb):
    """Widest face in the full frame, or in overlapping crops when it is small."""
    height, width = rgb.shape[:2]
    crops = [(0, 0, width, height)]
    for scale in (0.6, 0.4):
        side = int(min(width, height) * scale * 1.2)
        crops += [
            (x, y, min(width, x + side), min(height, y + side))
            for y in range(0, max(1, height - side // 2), side // 2)
            for x in range(0, max(1, width - side // 2), side // 2)
        ]
    options = vision.FaceLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=models.path("face_landmarker.task")),
        num_faces=3,
        min_face_detection_confidence=0.3,
        min_face_presence_confidence=0.3,
    )
    with vision.FaceLandmarker.create_from_options(options) as landmarker:
        for x0, y0, x1, y1 in crops:
            faces = [
                np.array([[p.x * (x1 - x0) + x0, p.y * (y1 - y0) + y0] for p in face])
                for face in landmarker.detect(
                    _image(rgb[y0:y1, x0:x1])
                ).face_landmarks
            ]
            if faces:
                return max(faces, key=lambda p: np.ptp(p[:, 0]))
    return None


def _subject(rgb, points):
    """Ask the click-prompted segmenter for "this person", from the face and down the chest."""
    model = Interpreter(models.path("magic_touch.tflite"), num_threads=2)
    model.allocate_tensors()
    source, target = model.get_input_details()[0], model.get_output_details()[0]
    n = source["shape"][1]
    height, width = rgb.shape[:2]
    small = cv2.resize(rgb, (n, n), interpolation=cv2.INTER_AREA).astype("f") / 255
    x, y = points.mean(0)
    chest = y + 1.35 * np.ptp(points[:, 1])

    def pixel(px, py):
        return int(px / width * n), int(min(py, height - 6) / height * n)

    masks = []
    for end in (y, chest):
        prompt = np.zeros((n, n), "f")
        cv2.line(prompt, pixel(x, y), pixel(x, end), 1.0, 7)
        model.set_tensor(source["index"], np.dstack([small, prompt])[None].astype("f"))
        model.invoke()
        mask = model.get_tensor(target["index"])[0][..., -1]
        masks.append(cv2.resize(mask.astype("f"), (width, height)).clip(0, 1))
    return masks


def analyse(rgb):
    points = _landmarks(rgb)
    if points is None:
        raise SystemExit("No face found")
    face, body = _subject(rgb, points)
    return {"classes": _classes(rgb), "points": points, "face": face, "body": body}
