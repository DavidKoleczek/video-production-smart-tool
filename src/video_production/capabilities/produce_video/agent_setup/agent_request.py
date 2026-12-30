"""Everything the agent that works on a video is given: what it is told, the session it goes on in, its skills, and the
commands on its PATH, in the one request that an agent provider starts an agent from.

`prompts/` has what it is told, and `prompting.py` fills it in. `skills/` has what it reads when it needs it, `commands.py`
makes the commands, and `checking.py` is what the tool does once the agent says it is done. The `setup.py` of each provider in `intelligence/` makes its SDK's own options of the request, such as which of
the SDK's tools the agent has.
"""

from collections.abc import Awaitable, Callable
from pathlib import Path

from video_production.capabilities.produce_video.agent_setup.commands import command_directory, command_environment
from video_production.capabilities.produce_video.naming import RUN_VARIABLE
from video_production.intelligence.schemas import AgentMessage, AgentRequest
from video_production.schemas import ReasoningEffort

# Has a folder for every skill in it.
SKILLS = Path(__file__).parent / "skills"


def agent_request(
    message: AgentMessage,
    session: str | None,
    model: str,
    reasoning_effort: ReasoningEffort,
    workspace: Path,
    run: str,
    follow_up: Callable[[], Awaitable[AgentMessage | None]],
) -> AgentRequest:
    return AgentRequest(
        message=message,
        session=session,
        model=model,
        reasoning_effort=reasoning_effort,
        # Not the video's folder, so its commands find the video, and it can use the rest of the project.
        workspace=workspace,
        skill_directories=[SKILLS],
        path_directories=[command_directory()],
        # So the commands it runs know whose chat and whose version they are to name.
        environment={RUN_VARIABLE: run, **command_environment()},
        follow_up=follow_up,
    )
