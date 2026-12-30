`list-intelligence-models` prints the models that `produce-video` can run an agent on here, with the reasoning efforts each
takes. The first is used when none is named.

```bash
video-production list-intelligence-models
```

```python
from video_production.lib import list_intelligence_models

[model.id for model in list_intelligence_models().models]
```

## Arguments

- `--json` (library: the `IntelligenceModels` returned): The models as JSON.

## Result

```
- gpt-6.3-astra: Astra 6.3, with low, medium, high, xhigh, max, ultra, persistent. High unless another is named.
```

When there are none, how to install an agent provider.
