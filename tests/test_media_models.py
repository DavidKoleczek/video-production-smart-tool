"""Asks Image Design and Audio Production what they can use, with what each finds set up on the computer faked."""

from audio_production import lib as audio_production
from audio_production.schemas import AudioProviders, AudioProviderSignIn, AudioProviderStatus
from image_design import lib as image_design
from image_design.schemas import ImageProviders, ImageProviderStatus
import pytest

from video_production import lib


@pytest.fixture(autouse=True)
def set_up(monkeypatch: pytest.MonkeyPatch) -> None:
    """Everything but ElevenLabs."""
    images = [
        ImageProviderStatus(image_provider="openai", ready=True, problem=None),
        ImageProviderStatus(image_provider="chatgpt", ready=True, problem=None),
        ImageProviderStatus(image_provider="elevenlabs", ready=False, problem="Sign in to ElevenLabs."),
    ]
    sounds = [
        AudioProviderStatus(
            audio_provider=provider,
            mcp_server="",
            agent_providers=[
                AudioProviderSignIn(agent_provider="codex", signed_in=signed_in, sign_in="sign in", problem=None)
            ],
        )
        for provider, signed_in in (("elevenlabs", False), ("chatgpt", True))
    ]
    monkeypatch.setattr(image_design, "list_image_providers", lambda: ImageProviders(image_providers=images))
    monkeypatch.setattr(audio_production, "list_audio_providers", lambda: AudioProviders(audio_providers=sounds))


def test_each_kind_has_the_models_of_its_tool_and_says_what_to_set_up() -> None:
    [images, sounds] = lib.list_media_models().kinds

    assert (images.kind, sounds.kind) == ("image", "sound-effect")
    problems = {model.id: model.problem for model in images.models}
    assert problems["chatgpt"] is None
    assert problems["elevenlabs/muse-image-2"] == "Sign in to ElevenLabs."
    assert images.default in problems
    [elevenlabs, chatgpt] = sounds.models
    assert elevenlabs.problem == "Not signed in. Run `sign in`."
    assert (chatgpt.label, chatgpt.problem, sounds.default) == (None, None, "chatgpt")


def test_the_models_are_there_before_it_is_known_which_are_set_up() -> None:
    [images, sounds] = lib.list_media_models(checked=False).kinds

    assert {model.problem for model in [*images.models, *sounds.models]} == {None}
    assert (images.default is None, sounds.default) == (False, None)
