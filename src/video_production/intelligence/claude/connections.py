"""How Claude Code is signed in, which it says as it starts."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from claude_agent_sdk import ClaudeAgentOptions, ClaudeSDKClient

from video_production.intelligence.claude.setup import TELEMETRY_OFF
from video_production.schemas import VideoProductionError
from video_production.shared.config import local_directory

SIGN_IN_DOCUMENTATION = "https://code.claude.com/docs/en/agent-sdk/quickstart"
# What Claude Code reports as the source of the key once signed in with an Anthropic Console account.
CONSOLE_KEY_SOURCE = "/login managed key"


def signed_in_with() -> str:
    """How Claude Code is signed in, such as with an API key. Starts it to ask, and raises when it is not signed in or
    did not start."""
    try:
        # In a thread of its own, since a caller in an event loop cannot run another in its own thread.
        with ThreadPoolExecutor(max_workers=1) as pool:
            account = pool.submit(lambda: asyncio.run(_account())).result()
    except Exception as error:  # whatever keeps it from starting, what to do is the same
        raise unavailable(error) from error
    how = account_sign_in(account)
    if how is None:
        raise not_signed_in()
    return how


def account_sign_in(account: dict[str, Any]) -> str | None:
    """How the account that Claude Code found as it started makes requests, without whose it is; None when it cannot."""
    # A cloud provider signs in with that cloud's credentials, and a Claude account through Claude Code itself. Neither
    # reports a key or a token.
    provider = account.get("apiProvider", "firstParty")
    if provider != "firstParty":
        return f"Cloud provider {provider}"
    if account.get("subscriptionType"):
        return "Claude account"
    source = account.get("apiKeySource")
    if source == CONSOLE_KEY_SOURCE:
        return "Anthropic Console account"
    if source:
        return f"API key from {source}"
    token = account.get("tokenSource", "none")
    return None if token == "none" else f"Token from {token}"


def not_signed_in() -> VideoProductionError:
    return VideoProductionError(
        "Claude is not signed in. Set ANTHROPIC_API_KEY to a Claude Console API key, or sign in another way that "
        f"{SIGN_IN_DOCUMENTATION} describes.",
        "not-signed-in",
    )


def unavailable(error: Exception) -> VideoProductionError:
    return VideoProductionError(
        f"The Claude Code runtime did not start: {type(error).__name__}: {error} Check that ~/.claude/settings.json "
        "is valid, and reinstall video-production with the [claude] extra, which brings the runtime.",
        "agent-unavailable",
    )


async def _account() -> dict[str, Any]:
    # A folder with nothing in it, so the settings of whatever project this runs in do not count.
    directory = local_directory() / "agent"
    directory.mkdir(parents=True, exist_ok=True)
    options = ClaudeAgentOptions(cwd=directory, tools=[], env=dict(TELEMETRY_OFF))
    async with ClaudeSDKClient(options=options) as client:
        info = await client.get_server_info()
    return (info or {}).get("account") or {}
