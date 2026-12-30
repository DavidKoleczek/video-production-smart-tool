"""The agent providers on this computer: whether each is installed, and whether and how it is signed in."""

from concurrent.futures import ThreadPoolExecutor

from video_production.intelligence.interface import installed, signed_in_with
from video_production.schemas import (
    AGENT_PROVIDERS,
    AgentProvider,
    AgentProviders,
    AgentProviderStatus,
    VideoProductionError,
)


def list_agent_providers() -> AgentProviders:
    # At once, since each one's runtime is started to ask.
    with ThreadPoolExecutor(len(AGENT_PROVIDERS)) as pool:
        return AgentProviders(agent_providers=list(pool.map(_status, AGENT_PROVIDERS)))


def _status(agent_provider: AgentProvider) -> AgentProviderStatus:
    how, problem = None, None
    try:
        how = signed_in_with(agent_provider)
    except VideoProductionError as error:
        problem = str(error)
    return AgentProviderStatus(
        agent_provider=agent_provider,
        installed=installed(agent_provider),
        signed_in=how is not None,
        signed_in_with=how,
        problem=problem,
    )
