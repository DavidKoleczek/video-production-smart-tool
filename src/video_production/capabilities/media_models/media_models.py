"""What agents can make pictures and sound effects with: the models of Image Design and Audio Production, which come with
the tool. Both are imported only once they are asked, since that takes most of a second."""

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import get_args

from video_production.schemas import MediaKind, MediaModel, MediaModels, ModelsOfKind, VideoProductionError

PROVIDERS = {"chatgpt": "ChatGPT", "elevenlabs": "ElevenLabs", "openai": "OpenAI"}
SOUND_MODELS = {"eleven_text_to_sound_v3": "Text to Sound v3"}
IMAGE_SETUP = "https://github.com/DavidKoleczek/image-design-smart-tool/blob/main/docs/features/providers.md"
SOUND_SETUP = "https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md"


def list_media_models(checked: bool) -> MediaModels:
    """The models for each kind, and when `checked`, which of them are set up here."""
    listings: list[Callable[[bool], ModelsOfKind]] = [_images, _sound_effects]
    with ThreadPoolExecutor(len(listings)) as pool:
        return MediaModels(kinds=[each.result() for each in [pool.submit(listing, checked) for listing in listings]])


def command_for(kind: MediaKind, id: str) -> str:
    """The command that makes one thing of `kind` with the model `id`."""
    provider, _, model = id.partition("/")
    match kind:
        case "image":
            return f"image-design design-image --image-provider {provider}" + (
                f" --image-model {model}" if model else ""
            )
        case "sound-effect":
            return f"audio-production produce-audio --audio-provider {provider}" + (
                f" --sfx-model {model}" if model else ""
            )


def _images(checked: bool) -> ModelsOfKind:
    from image_design import lib as image_design
    from image_design.schemas import ImageDesignError

    try:
        methods = image_design.list_image_methods()
        statuses = image_design.list_image_providers().image_providers if checked else []
    except ImageDesignError as error:
        raise VideoProductionError(str(error), "bad-config") from None
    labels = {model.id: model.label for method in (methods.openai, methods.elevenlabs) for model in method.models}
    problems = {each.image_provider: each.problem for each in statuses}
    return ModelsOfKind(
        kind="image",
        models=[
            _model(each.provider, each.model, labels, problems.get(each.provider))
            for each in methods.design.image_models
        ],
        default=str(methods.design.default_image_model),
        setup=IMAGE_SETUP,
    )


def _sound_effects(checked: bool) -> ModelsOfKind:
    from audio_production import lib as audio_production
    from audio_production.schemas import AUDIO_PROVIDERS, SfxModel

    problems: dict[str, str] = {}
    for status in audio_production.list_audio_providers().audio_providers if checked else []:
        if not any(each.signed_in for each in status.agent_providers):
            first = status.agent_providers[0]
            problems[status.audio_provider] = first.problem or f"Not signed in. Run `{first.sign_in}`."
    models = [
        _model(provider, model, SOUND_MODELS, problems.get(provider))
        for provider in AUDIO_PROVIDERS
        # ChatGPT chooses its own.
        for model in (get_args(SfxModel) if provider == "elevenlabs" else [None])
    ]
    ready = next((each.id for each in models if each.problem is None), None)
    return ModelsOfKind(kind="sound-effect", models=models, default=ready if checked else None, setup=SOUND_SETUP)


def _model(provider: str, model: str | None, labels: dict[str, str], problem: str | None) -> MediaModel:
    return MediaModel(
        id=f"{provider}/{model}" if model else provider,
        provider=PROVIDERS.get(provider, provider),
        label=labels.get(model, model) if model else None,
        problem=problem,
    )
