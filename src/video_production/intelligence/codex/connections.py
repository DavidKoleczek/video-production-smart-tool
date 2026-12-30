"""How Codex is signed in, which its runtime is asked."""

import asyncio
from concurrent.futures import ThreadPoolExecutor

from openai_codex import AsyncCodex, CodexConfig
from openai_codex.types import GetAccountResponse

from video_production.intelligence.codex.setup import TELEMETRY_OFF
from video_production.schemas import VideoProductionError

SIGN_IN_DOCUMENTATION = "https://developers.openai.com/codex/auth"
# What people call each kind of account that Codex reports.
ACCOUNT_KINDS = {"chatgpt": "ChatGPT", "apiKey": "API key", "amazonBedrock": "Amazon Bedrock", "gcp": "Google Cloud"}


def signed_in_with() -> str:
    """How Codex is signed in, such as with ChatGPT. Starts it to ask, and raises when it is not signed in or did not
    start."""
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


def account_sign_in(account: GetAccountResponse) -> str | None:
    """How the account that Codex reports makes requests, without whose it is; None when it cannot."""
    if account.account is None:
        # A model provider configured in config.toml in place of OpenAI's needs no sign-in.
        return None if account.requires_openai_auth else "Model provider in config.toml"
    kind = account.account.root.type
    return ACCOUNT_KINDS.get(kind, kind)


def not_signed_in() -> VideoProductionError:
    return VideoProductionError(
        "Codex is not signed in. Install the Codex CLI and run `codex login`, with ChatGPT or an API key as "
        f"{SIGN_IN_DOCUMENTATION} describes.",
        "not-signed-in",
    )


def unavailable(error: Exception) -> VideoProductionError:
    return VideoProductionError(
        f"The Codex runtime did not start: {type(error).__name__}: {error} Check that ~/.codex/config.toml is valid, "
        "and reinstall video-production with the [codex] extra, which brings the runtime.",
        "agent-unavailable",
    )


async def _account() -> GetAccountResponse:
    async with AsyncCodex(CodexConfig(config_overrides=TELEMETRY_OFF)) as codex:
        return await codex.account()
