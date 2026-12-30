"""How loud sound is, as it is shown to a person."""

# The quietest a level is shown at.
QUIETEST_DECIBELS = 60


def level_of(decibels: float) -> float:
    """From 0 to 1, for a peak in decibels below the loudest there can be."""
    return round(min(1.0, max(0.0, 1 + decibels / QUIETEST_DECIBELS)), 3)
