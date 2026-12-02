"""Writes a small, real DNG (16-bit RGGB Bayer mosaic) of a known scene for RAW tests.

Scene (linear sRGB): left third red (0.60, 0.10, 0.08), middle 18% grey,
right third blue (0.08, 0.15, 0.70). ColorMatrix1 = XYZ→linear sRGB, so the
camera space *is* linear sRGB and a correct development reproduces the scene.
Usage: python make_dng.py <out_basename> [width height]   (requires numpy, pidng)
"""
import sys
import numpy as np
from pidng.core import RAW2DNG, DNGTags, Tag
from pidng.defs import CFAPattern, CalibrationIlluminant, DNGVersion, Orientation, PhotometricInterpretation, PreviewColorSpace

out = sys.argv[1]
w = int(sys.argv[2]) if len(sys.argv) > 2 else 600
h = int(sys.argv[3]) if len(sys.argv) > 3 else 400
bpp = 16
scene = np.zeros((h, w, 3), dtype=np.float64)
scene[:, : w // 3] = (0.60, 0.10, 0.08)
scene[:, w // 3 : 2 * w // 3] = (0.18, 0.18, 0.18)
scene[:, 2 * w // 3 :] = (0.08, 0.15, 0.70)
white = (1 << bpp) - 1
mosaic = np.zeros((h, w), dtype=np.uint16)
mosaic[0::2, 0::2] = scene[0::2, 0::2, 0] * white  # R
mosaic[0::2, 1::2] = scene[0::2, 1::2, 1] * white  # G
mosaic[1::2, 0::2] = scene[1::2, 0::2, 1] * white  # G
mosaic[1::2, 1::2] = scene[1::2, 1::2, 2] * white  # B

def rationals(m):
    return [[int(round(v * 10000)), 10000] for v in np.asarray(m).flatten()]

xyz_to_srgb = [[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]]
t = DNGTags()
t.set(Tag.ImageWidth, w)
t.set(Tag.ImageLength, h)
t.set(Tag.TileWidth, w)
t.set(Tag.TileLength, h)
t.set(Tag.Orientation, Orientation.Horizontal)
t.set(Tag.PhotometricInterpretation, PhotometricInterpretation.Color_Filter_Array)
t.set(Tag.SamplesPerPixel, 1)
t.set(Tag.BitsPerSample, bpp)
t.set(Tag.CFARepeatPatternDim, [2, 2])
t.set(Tag.CFAPattern, CFAPattern.RGGB)
t.set(Tag.BlackLevel, 0)
t.set(Tag.WhiteLevel, white)
t.set(Tag.ColorMatrix1, rationals(xyz_to_srgb))
t.set(Tag.CalibrationIlluminant1, CalibrationIlluminant.D65)
t.set(Tag.AsShotNeutral, [[1, 1], [1, 1], [1, 1]])
t.set(Tag.BaselineExposure, [[0, 100]])
t.set(Tag.Make, "FORMA")
t.set(Tag.Model, "Test Bayer")
t.set(Tag.DNGVersion, DNGVersion.V1_4)
t.set(Tag.DNGBackwardVersion, DNGVersion.V1_2)
t.set(Tag.PreviewColorSpace, PreviewColorSpace.sRGB)
r = RAW2DNG()
r.options(t, path="", compress=False)
r.convert(mosaic, filename=out)
print(out + ".dng")
