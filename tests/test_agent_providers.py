"""Lists the agent providers with their runtimes faked, so it needs no sign-in and starts none."""

from typing import Any

from openai_codex.types import GetAccountResponse
import pytest
from typer.testing import CliRunner

from video_production.cli import app
from video_production.intelligence import interface
from video_production.intelligence.claude import connections as claude
from video_production.intelligence.codex import connections as codex
from video_production.schemas import AGENT_PROVIDERS, AgentProviders

runner = CliRunner()


@pytest.fixture
def accounts(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """The account each runtime reports, or what keeps it from starting, which a test sets."""
    reported: dict[str, Any] = {
        "codex": GetAccountResponse.model_validate(
            {"account": {"type": "chatgpt", "email": "me@example.com", "planType": "pro"}, "requiresOpenaiAuth": True}
        ),
        "claude": {"apiProvider": "firstParty", "subscriptionType": "max", "email": "me@example.com"},
    }

    def reports(agent_provider: str) -> Any:
        async def account() -> Any:
            if isinstance(reported[agent_provider], Exception):
                raise reported[agent_provider]
            return reported[agent_provider]

        return account

    monkeypatch.setattr(codex, "_account", reports("codex"))
    monkeypatch.setattr(claude, "_account", reports("claude"))
    return reported


def listed(*arguments: str) -> str:
    result = runner.invoke(app, ["list-agent-providers", *arguments])
    assert result.exit_code == 0
    return result.stdout


@pytest.mark.usefixtures("accounts")
def test_each_agent_provider_says_how_it_is_signed_in_and_not_as_whom() -> None:
    said, as_json = listed(), listed("--json")

    assert said.splitlines() == ["- codex: signed in with ChatGPT", "- claude: signed in with Claude account"]
    assert "me@example.com" not in as_json
    statuses = AgentProviders.model_validate_json(as_json).agent_providers
    assert tuple(each.agent_provider for each in statuses) == AGENT_PROVIDERS
    assert all(each.installed and each.signed_in and each.problem is None for each in statuses)


def test_what_keeps_an_agent_provider_from_running_is_said_with_what_to_do(
    accounts: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    accounts["codex"] = GetAccountResponse(requires_openai_auth=True)
    accounts["claude"] = OSError("No such file.")
    signed_out, broken = AgentProviders.model_validate_json(listed("--json")).agent_providers
    monkeypatch.setattr(interface, "installed", lambda agent_provider: agent_provider == "codex")
    monkeypatch.setattr(
        "video_production.capabilities.agent_providers.agent_providers.installed", lambda name: name == "codex"
    )
    said = listed()

    assert (signed_out.installed, signed_out.signed_in, signed_out.signed_in_with) == (True, False, None)
    assert "codex login" in str(signed_out.problem)
    assert (broken.installed, broken.signed_in, "No such file." in str(broken.problem)) == (True, False, True)
    assert "- codex: not signed in. " in said
    assert "- claude: not installed. " in said
    assert "video-production[claude]" in said


@pytest.mark.parametrize(
    ("account", "how"),
    [
        ({"apiProvider": "bedrock"}, "Cloud provider bedrock"),
        ({"apiKeySource": "/login managed key"}, "Anthropic Console account"),
        ({"apiKeySource": "ANTHROPIC_API_KEY", "tokenSource": "none"}, "API key from ANTHROPIC_API_KEY"),
        ({"tokenSource": "CLAUDE_CODE_OAUTH_TOKEN"}, "Token from CLAUDE_CODE_OAUTH_TOKEN"),
        ({"apiProvider": "firstParty", "tokenSource": "none"}, None),
    ],
)
def test_how_claude_is_signed_in_is_read_from_its_account(account: dict[str, Any], how: str | None) -> None:
    assert claude.account_sign_in(account) == how


def test_codex_with_a_model_provider_of_its_own_needs_no_sign_in() -> None:
    assert codex.account_sign_in(GetAccountResponse(requires_openai_auth=False)) == "Model provider in config.toml"
