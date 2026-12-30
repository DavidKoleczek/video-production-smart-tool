"""The process a detached run runs in, given its request on stdin. It drives the library as a surface does."""

from video_production import lib
from video_production.capabilities.produce_video.produce import ProduceVideoRequest
from video_production.shared.runs.detach import serve
from video_production.shared.runs.runs import InProcessRun


async def start(request: str) -> InProcessRun:
    asked = ProduceVideoRequest.model_validate_json(request)
    run = await lib.produce_video(**{name: getattr(asked, name) for name in ProduceVideoRequest.model_fields})
    assert isinstance(run, InProcessRun)
    return run


if __name__ == "__main__":
    raise SystemExit(serve(start))
