"""How the browser is told to encode a video, whether it is recorded or exported."""

from video_production.schemas import RecordingQuality

# H.264 on a graphics card goes no larger, in either direction.
MOST_PIXELS = 4096
# The encoder's own scale, lower being better. They are as good as those of the recorder of windows and monitors.
QUANTIZERS: dict[RecordingQuality, int] = {"highest": 11, "high": 15, "smaller": 21}
# For a computer whose graphics card has no encoder, in bits for each pixel.
PIXEL_BITS: dict[RecordingQuality, float] = {"highest": 0.4, "high": 0.25, "smaller": 0.12}
