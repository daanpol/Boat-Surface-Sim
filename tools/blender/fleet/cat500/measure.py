"""Solves the photo cameras of cat500 from marks.json and writes cameras.json."""
import hz
from kf import photos

hz.parser('cat500 measure').parse()
photos.calibrate('cat500')
