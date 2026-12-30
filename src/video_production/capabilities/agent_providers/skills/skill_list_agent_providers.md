`list-agent-providers` prints which agent providers `produce-video` can run an agent through here: whether each is
installed, whether it is signed in, and how. It starts each one's runtime to ask, which takes a second or two.

```bash
video-production list-agent-providers
```

```python
from video_production.lib import list_agent_providers

[each.agent_provider for each in list_agent_providers().agent_providers if each.signed_in]
```

Use it before the first `produce-video` on a computer, or when one fails because its agent provider is not signed in.

## Arguments

- `--json` (library: the `AgentProviders` returned): The agent providers as JSON.

## Result

How each is signed in, without whose account it is, or what keeps it from running and what to do.

```
- codex: signed in with ChatGPT
- claude: not signed in. Claude is not signed in. Set ANTHROPIC_API_KEY to a Claude Console API key, or ...
```
